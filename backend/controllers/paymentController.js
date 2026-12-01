const crypto = require('crypto');
const Order = require('../models/Order');
const PaymentTransaction = require('../models/PaymentTransaction');
const PaymentWebhookEvent = require('../models/PaymentWebhookEvent');
const { initiateProviderPayment, extractWebhookData } = require('../services/providerConnectors');
const {
  initiateSslcommerzPayment,
  validateSslcommerzPayment,
  extractSslcommerzIpnData
} = require('../services/sslcommerz');
const { verifySignedPayload } = require('../utils/signature');

const SUPPORTED_PROVIDERS = ['bKash', 'Nagad', 'Card', 'SSLCommerz'];

function requestHash(input) {
  return crypto.createHash('sha256').update(JSON.stringify(input || {})).digest('hex');
}

function providerSecret(provider) {
  if (provider === 'bKash') return process.env.BKASH_WEBHOOK_SECRET;
  if (provider === 'Nagad') return process.env.NAGAD_WEBHOOK_SECRET;
  if (provider === 'SSLCommerz') return null; // SSLCommerz IPNs are verified server-side via validate(), not HMAC.
  return process.env.CARD_WEBHOOK_SECRET;
}

function providerFromPath(pathProvider) {
  const normalized = String(pathProvider || '').toLowerCase();
  if (normalized === 'bkash') return 'bKash';
  if (normalized === 'nagad') return 'Nagad';
  if (normalized === 'card') return 'Card';
  if (normalized === 'sslcommerz') return 'SSLCommerz';
  return null;
}

exports.initiatePayment = async (req, res) => {
  try {
    const { orderId, provider } = req.body;
    const normalizedProvider = providerFromPath(provider);

    if (!normalizedProvider || !SUPPORTED_PROVIDERS.includes(normalizedProvider)) {
      return res.status(400).json({ message: 'Unsupported payment provider' });
    }

    const idempotencyKey = String(req.header('Idempotency-Key') || req.body.idempotencyKey || '').trim();
    if (!idempotencyKey) {
      return res.status(400).json({ message: 'Idempotency-Key is required' });
    }

    const order = await Order.findOne({ _id: orderId, user: req.user._id });
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (order.isPaid) {
      return res.json({
        message: 'Order is already paid',
        alreadyPaid: true,
        orderId: order._id,
        paymentReference: order.paymentInfo?.paymentReference || null
      });
    }

    const reqHash = requestHash({ orderId: String(order._id), provider: normalizedProvider });

    const existing = await PaymentTransaction.findOne({ user: req.user._id, idempotencyKey });
    if (existing) {
      if (String(existing.order) !== String(order._id) || existing.provider !== normalizedProvider) {
        return res.status(409).json({ message: 'Idempotency key conflict for different request payload' });
      }

      return res.json({
        idempotentReplay: true,
        transactionId: existing._id,
        ...existing.responseSnapshot
      });
    }

    const apiBase = process.env.API_BASE_URL || 'http://localhost:5000';
    const callbackUrl = `${apiBase}/api/payments/webhook/${normalizedProvider.toLowerCase()}`;

    let initResult;
    if (normalizedProvider === 'SSLCommerz') {
      initResult = await initiateSslcommerzPayment({
        order,
        customer: order.guestCustomer || {},
        idempotencyKey,
        callbackUrl
      });
    } else {
      initResult = await initiateProviderPayment({
        provider: normalizedProvider,
        order,
        idempotencyKey,
        callbackUrl
      });
    }

    if (!initResult.ok) {
      return res.status(initResult.statusCode || 400).json({ message: initResult.message || 'Payment initiation failed', details: initResult.raw });
    }

    const responseSnapshot = {
      message: 'Payment initiated',
      orderId: order._id,
      provider: normalizedProvider,
      externalPaymentId: initResult.externalPaymentId,
      paymentUrl: initResult.paymentUrl,
      amount: order.total
    };

    const tx = await PaymentTransaction.create({
      order: order._id,
      user: req.user._id,
      provider: normalizedProvider,
      idempotencyKey,
      requestHash: reqHash,
      externalPaymentId: initResult.externalPaymentId,
      amount: order.total,
      status: 'pending',
      paymentUrl: initResult.paymentUrl,
      responseSnapshot,
      updatedAt: new Date()
    });

    order.paymentMethod = normalizedProvider;
    order.paymentInfo = {
      ...(order.paymentInfo || {}),
      provider: normalizedProvider,
      paymentReference: initResult.externalPaymentId,
      paymentStatus: 'pending'
    };
    order.statusHistory.push({
      status: order.status,
      note: `Payment initiated via ${normalizedProvider}`,
      changedBy: req.user._id
    });
    await order.save();

    return res.status(201).json({ transactionId: tx._id, ...responseSnapshot });
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Server error' });
  }
};

// Only a pending, unpaid order may transition to paid, and only from a
// verified webhook that confirmed the exact amount. Orders already
// processing/shipped/delivered/cancelled are never (re-)marked paid here.
function canTransitionToPaid(order) {
  return order && order.status === 'pending' && !order.isPaid;
}

async function markEventError(event, message) {
  event.processError = message;
  event.processed = true;
  event.processedAt = new Date();
  await event.save();
}

// SSLCommerz IPN / success callback. SSLCommerz does not sign callbacks
// with the custom HMAC scheme used for bKash/Nagad/Card, so this path
// skips HMAC and instead validates the payment server-side with the
// val_id via the SSLCommerz validation API (amount + currency checked
// against the transaction/order). Nothing is marked paid unless that
// server-side validation succeeds for the exact amount.
async function handleSslcommerzWebhook(req, res) {
  try {
    const extracted = extractSslcommerzIpnData(req.body);

    // Reject webhooks with no event ID instead of synthesising one:
    // without a stable ID, dedup (unique provider+eventId) is defeated.
    const eventId = String(extracted.valId || extracted.tranId || '');
    if (!eventId) {
      return res.status(400).json({ message: 'Missing SSLCommerz event ID (val_id/tran_id)' });
    }

    const existingEvent = await PaymentWebhookEvent.findOne({ provider: 'SSLCommerz', eventId });
    if (existingEvent) {
      return res.json({ message: 'Duplicate webhook ignored', duplicate: true });
    }

    const event = await PaymentWebhookEvent.create({
      provider: 'SSLCommerz',
      eventId,
      externalPaymentId: extracted.tranId,
      payload: req.body,
      signature: '',
      processed: false
    });

    let tx = null;
    if (extracted.tranId) {
      tx = await PaymentTransaction.findOne({ externalPaymentId: extracted.tranId });
    }
    if (!tx && req.body.orderId) {
      tx = await PaymentTransaction.findOne({ order: req.body.orderId, provider: 'SSLCommerz' }).sort({ createdAt: -1 });
    }

    if (!tx) {
      await markEventError(event, 'Transaction not found');
      return res.status(202).json({ message: 'Webhook accepted but transaction not found' });
    }

    const order = await Order.findById(tx.order);
    if (!order) {
      await markEventError(event, 'Order not found');
      return res.status(202).json({ message: 'Webhook accepted but order not found' });
    }

    const validation = await validateSslcommerzPayment({
      valId: extracted.valId,
      expectedAmount: tx.amount,
      expectedCurrency: tx.currency || 'BDT'
    });

    if (!validation.ok) {
      await markEventError(event, validation.message || 'SSLCommerz validation failed');
      return res.status(400).json({ message: validation.message || 'SSLCommerz validation failed' });
    }

    // Cross-check the validated amount against the order total as well
    // (tx.amount should equal it, but check both — tolerate no difference).
    if (Number(validation.amount) !== Number(order.total)) {
      await markEventError(event, 'SSLCommerz amount does not match order total');
      return res.status(400).json({ message: 'SSLCommerz amount does not match order total' });
    }

    if (validation.valid) {
      tx.status = 'succeeded';
      tx.paidAt = new Date();
      tx.lastWebhookEventId = eventId;
      tx.updatedAt = new Date();

      if (canTransitionToPaid(order)) {
        order.isPaid = true;
        order.status = 'paid';
        order.paymentInfo = {
          ...(order.paymentInfo || {}),
          provider: 'SSLCommerz',
          paymentReference: extracted.tranId || tx.externalPaymentId,
          paymentStatus: 'verified'
        };
        order.statusHistory.push({
          status: 'paid',
          note: 'SSLCommerz IPN validated payment as succeeded',
          changedBy: null
        });
      } else {
        order.paymentInfo = {
          ...(order.paymentInfo || {}),
          provider: 'SSLCommerz',
          paymentReference: extracted.tranId || tx.externalPaymentId,
          paymentStatus: order.isPaid ? 'verified' : 'pending'
        };
        order.statusHistory.push({
          status: order.status,
          note: `SSLCommerz IPN validated payment, but order was already ${order.status}; not transitioned to paid`,
          changedBy: null
        });
      }
    } else {
      tx.status = 'failed';
      tx.lastWebhookEventId = eventId;
      tx.updatedAt = new Date();

      order.paymentInfo = {
        ...(order.paymentInfo || {}),
        provider: 'SSLCommerz',
        paymentReference: extracted.tranId || tx.externalPaymentId,
        paymentStatus: 'failed'
      };
      order.statusHistory.push({
        status: order.status,
        note: `SSLCommerz IPN reported payment status ${validation.status}`,
        changedBy: null
      });
    }

    await Promise.all([tx.save(), order.save()]);

    event.processed = true;
    event.processedAt = new Date();
    await event.save();

    return res.json({ message: 'SSLCommerz IPN processed', status: validation.status });
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Server error' });
  }
}

exports.handleWebhook = async (req, res) => {
  try {
    const provider = providerFromPath(req.params.provider);
    if (!provider) return res.status(400).json({ message: 'Unsupported provider' });

    // SSLCommerz IPNs use server-side val_id validation, not HMAC.
    if (provider === 'SSLCommerz') {
      return handleSslcommerzWebhook(req, res);
    }

    const timestamp = String(req.header('x-timestamp') || req.body.timestamp || '');
    const signature = String(
      req.header('x-signature')
      || req.header('x-bkash-signature')
      || req.header('x-nagad-signature')
      || req.header('x-card-signature')
      || req.body.signature
      || ''
    );

    const secret = providerSecret(provider);
    const verified = verifySignedPayload({
      payload: req.body,
      timestamp,
      signature,
      secret
    });

    if (!verified) {
      return res.status(401).json({ message: 'Invalid webhook signature' });
    }

    const extracted = extractWebhookData(req.body, provider);

    // Reject webhooks with no event ID instead of synthesising one with
    // Date.now(): a synthesised ID is unique every time, so dedup via the
    // unique (provider, eventId) index would be defeated and a replayed
    // webhook could be processed twice.
    const eventId = String(req.header('x-event-id') || extracted.eventId || '');
    if (!eventId) {
      return res.status(400).json({ message: 'Missing webhook event ID' });
    }

    const existingEvent = await PaymentWebhookEvent.findOne({ provider, eventId });
    if (existingEvent) {
      return res.json({ message: 'Duplicate webhook ignored', duplicate: true });
    }

    const event = await PaymentWebhookEvent.create({
      provider,
      eventId,
      externalPaymentId: extracted.externalPaymentId,
      payload: req.body,
      signature,
      processed: false
    });

    let tx = null;
    if (extracted.externalPaymentId) {
      tx = await PaymentTransaction.findOne({ externalPaymentId: extracted.externalPaymentId });
    }

    if (!tx && req.body.orderId) {
      tx = await PaymentTransaction.findOne({ order: req.body.orderId, provider }).sort({ createdAt: -1 });
    }

    if (!tx) {
      await markEventError(event, 'Transaction not found');
      return res.status(202).json({ message: 'Webhook accepted but transaction not found' });
    }

    const order = await Order.findById(tx.order);
    if (!order) {
      await markEventError(event, 'Order not found');
      return res.status(202).json({ message: 'Webhook accepted but order not found' });
    }

    // Amount check (tolerate no difference): a 'succeeded' webhook for a
    // smaller — or any different — amount must never mark the order paid.
    // A missing amount field is also rejected when the transaction amount
    // is non-zero, so an omitted amount cannot read as 0 and slip through.
    if (extracted.status === 'succeeded') {
      const expectedTx = Number(tx.amount);
      const expectedOrder = Number(order.total);
      if (!extracted.hasAmount && expectedTx !== 0) {
        await markEventError(event, 'Webhook amount missing');
        return res.status(400).json({ message: 'Webhook amount is missing' });
      }
      if (Number(extracted.amount) !== expectedTx || Number(extracted.amount) !== expectedOrder) {
        await markEventError(event, 'Webhook amount does not match transaction/order total');
        return res.status(400).json({ message: 'Webhook amount does not match transaction/order total' });
      }
    }

    if (extracted.status === 'succeeded') {
      tx.status = 'succeeded';
      tx.paidAt = new Date();
      tx.lastWebhookEventId = eventId;
      tx.updatedAt = new Date();

      if (canTransitionToPaid(order)) {
        order.isPaid = true;
        order.status = 'paid';
        order.paymentInfo = {
          ...(order.paymentInfo || {}),
          provider,
          paymentReference: extracted.reference || tx.externalPaymentId,
          paymentStatus: 'verified'
        };
        order.statusHistory.push({
          status: 'paid',
          note: `${provider} webhook marked payment as succeeded`,
          changedBy: null
        });
      } else {
        order.paymentInfo = {
          ...(order.paymentInfo || {}),
          provider,
          paymentReference: extracted.reference || tx.externalPaymentId,
          paymentStatus: order.isPaid ? 'verified' : 'pending'
        };
        order.statusHistory.push({
          status: order.status,
          note: `${provider} webhook reported succeeded, but order was already ${order.status}; not transitioned to paid`,
          changedBy: null
        });
      }
    } else if (extracted.status === 'failed') {
      tx.status = 'failed';
      tx.lastWebhookEventId = eventId;
      tx.updatedAt = new Date();

      order.paymentInfo = {
        ...(order.paymentInfo || {}),
        provider,
        paymentReference: extracted.reference || tx.externalPaymentId,
        paymentStatus: 'failed'
      };
      order.statusHistory.push({
        status: order.status,
        note: `${provider} webhook marked payment as failed`,
        changedBy: null
      });
    } else {
      tx.status = 'pending';
      tx.lastWebhookEventId = eventId;
      tx.updatedAt = new Date();

      order.paymentInfo = {
        ...(order.paymentInfo || {}),
        provider,
        paymentReference: extracted.reference || tx.externalPaymentId,
        paymentStatus: 'pending'
      };
    }

    await Promise.all([tx.save(), order.save()]);

    event.processed = true;
    event.processedAt = new Date();
    await event.save();

    return res.json({ message: 'Webhook processed', status: extracted.status });
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Server error' });
  }
};
