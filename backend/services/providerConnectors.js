const PROVIDER_INIT_TIMEOUT_MS = 15000;

function mapProvider(provider) {
  if (provider === 'bKash') {
    return {
      key: process.env.BKASH_API_KEY,
      secret: process.env.BKASH_API_SECRET,
      endpoint: process.env.BKASH_PAYMENT_URL,
      returnUrl: process.env.BKASH_RETURN_URL
    };
  }

  if (provider === 'Nagad') {
    return {
      key: process.env.NAGAD_API_KEY,
      secret: process.env.NAGAD_API_SECRET,
      endpoint: process.env.NAGAD_PAYMENT_URL,
      returnUrl: process.env.NAGAD_RETURN_URL
    };
  }

  return {
    key: process.env.CARD_API_KEY,
    secret: process.env.CARD_API_SECRET,
    endpoint: process.env.CARD_PAYMENT_URL,
    returnUrl: process.env.CARD_RETURN_URL
  };
}

function normalizeStatus(raw) {
  const value = String(raw || '').toLowerCase();
  if (['success', 'succeeded', 'completed', 'paid', 'verified'].includes(value)) return 'succeeded';
  if (['failed', 'cancelled', 'canceled', 'declined'].includes(value)) return 'failed';
  return 'pending';
}

async function fetchWithTimeout(url, options, timeoutMs = PROVIDER_INIT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function initiateProviderPayment({ provider, order, idempotencyKey, callbackUrl }) {
  const cfg = mapProvider(provider);
  const externalPaymentId = `${provider.toLowerCase()}_${order._id}_${Date.now()}`;

  const payload = {
    amount: Number(order.total || 0),
    currency: 'BDT',
    orderId: String(order._id),
    reference: externalPaymentId,
    callbackUrl,
    returnUrl: cfg.returnUrl || null,
    idempotencyKey
  };

  // Fail closed: without credentials/endpoint there is no real provider to
  // call, so initiation must fail instead of returning a fake payment URL.
  // (A previous version returned ok:true with a sandbox URL that does not
  // exist; that fake-URL branch has been removed entirely.)
  if (!cfg.endpoint || !cfg.key || !cfg.secret) {
    return {
      ok: false,
      statusCode: 503,
      message: `${provider} payment provider is not configured`,
      raw: { provider, configured: false }
    };
  }

  let res;
  try {
    res = await fetchWithTimeout(cfg.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.key}`
      },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    const timedOut = err && err.name === 'AbortError';
    return {
      ok: false,
      statusCode: 504,
      message: timedOut
        ? `${provider} payment initiation timed out`
        : `${provider} payment initiation failed: ${err.message || 'network error'}`,
      raw: null
    };
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      message: data.message || `${provider} initiation failed`,
      raw: data
    };
  }

  // A null payment URL is not a successful initiation.
  const paymentUrl = data.paymentUrl || data.redirectUrl || null;
  if (!paymentUrl) {
    return {
      ok: false,
      message: `${provider} did not return a payment URL`,
      raw: data
    };
  }

  return {
    ok: true,
    externalPaymentId: data.paymentId || data.reference || externalPaymentId,
    paymentUrl,
    raw: data
  };
}

function extractWebhookData(payload = {}, provider) {
  const externalPaymentId = payload.paymentId
    || payload.reference
    || payload.transactionId
    || payload.trxID
    || payload?.data?.paymentId
    || null;

  const eventId = payload.eventId
    || payload.id
    || payload.webhookId
    || payload.callbackId
    || null;

  const status = normalizeStatus(payload.status || payload.paymentStatus || payload.transactionStatus);

  return {
    provider,
    eventId,
    externalPaymentId,
    status,
    amount: Number(payload.amount || payload?.data?.amount || 0),
    // True only when the provider actually sent an amount field. A missing
    // amount must not silently read as 0 (see handleWebhook amount check).
    hasAmount: payload.amount != null || payload?.data?.amount != null,
    reference: payload.reference || payload.transactionId || payload.trxID || externalPaymentId || null
  };
}

module.exports = {
  initiateProviderPayment,
  extractWebhookData
};
