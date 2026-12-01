const Order = require('../models/Order');
const Product = require('../models/Product');
const Coupon = require('../models/Coupon');
const User = require('../models/User');
const { verifyPayment } = require('../services/paymentGateway');
const { validateCouponDoc, validateCouponsForOrder } = require('./couponController');
const { effectivePrice } = require('../utils/effectivePrice');
const PointLedger = require('../models/PointLedger');
const { creditPointsForOrder, redeemPointsAtomic, restorePointsForOrder } = require('../utils/points');
const { runFraudCheck, fallbackFraudCheck } = require('../services/fraudCheck');
const { createConsignment, isCourierApiEnabled } = require('../services/courier');
const { getCommissionRate, sellerOrderGross, splitAmounts, isPayoutEligibleOrder } = require('../utils/payoutMath');
const { signOrderAccessToken } = require('../utils/signature');
const { isValidBdPhone } = require('../utils/smsSender');

const PAID_STATUSES = ['paid', 'confirmed', 'processing', 'shipped', 'delivered'];

// -- fraudCheck visibility -------------------------------------------------------
// fraudCheck is visible ONLY to admin and sellers, NEVER to the buyer. Every
// buyer-facing response below passes its order through this helper, which
// returns a plain object with fraudCheck deleted (stripped server-side, not
// just hidden in the UI). Admin/seller endpoints return the order as-is.
function stripFraudCheckFromOrder(order) {
  if (!order) return order;
  const obj = typeof order.toObject === 'function' ? order.toObject() : { ...order };
  delete obj.fraudCheck;
  return obj;
}
exports.stripFraudCheckFromOrder = stripFraudCheckFromOrder;

const buildGuestCustomer = (paymentInfo = {}) => ({
  name: String(paymentInfo.customerName || '').trim(),
  email: String(paymentInfo.email || '').trim().toLowerCase(),
  phone: String(paymentInfo.phone || '').trim()
});

const buildShippingAddress = (paymentInfo = {}) => ({
  division: String(paymentInfo.division || '').trim(),
  district: String(paymentInfo.district || '').trim(),
  upazila: String(paymentInfo.upazila || '').trim(),
  ward: String(paymentInfo.ward || '').trim(),
  area: String(paymentInfo.area || '').trim(),
  fullAddress: String(paymentInfo.fullAddress || paymentInfo.address || '').trim()
});

const calculateDeliveryCharge = ({ division, totalItems, choiceItems = 0 }) => {
  const normalizedDivision = String(division || '').trim().toLowerCase();
  const isDhaka = normalizedDivision === 'dhaka';
  const baseCharge = isDhaka ? 70 : 120;

  // Phase 4 — OpenBazar Choice: free delivery on 3+ Choice items in the
  // same order. The general rule is unchanged: free on 4+ items.
  if (Number(totalItems || 0) >= 4 || Number(choiceItems || 0) >= 3) return 0;
  if (Number(totalItems || 0) >= 3) return Math.max(0, Number((baseCharge * 0.3).toFixed(2)));
  return baseCharge;
};

const productWasPurchasedByOrders = (orders = [], productId) => orders.some((order) =>
  PAID_STATUSES.includes(order.status)
  && Array.isArray(order.products)
  && order.products.some((item) => item.product && item.product.toString() === productId.toString())
);

// 'paid' is deliberately NOT a reachable transition: only the verified
// provider webhook path (controllers/paymentController.js handleWebhook)
// and the admin manual-confirmation path (confirmPaymentAdmin, which
// requires the transaction ID / amount to match the order) may mark an
// order paid, so isPaid and status stay consistent.
const STATUS_TRANSITIONS = {
  pending: ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
  paid: ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
  confirmed: ['processing', 'shipped', 'delivered', 'cancelled'],
  processing: ['shipped', 'delivered', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: []
};

// Couriers a seller/admin may assign to an order (see updateCourier).
// Pathao / Steadfast / RedX have API connectors (services/courier.js);
// the rest are manual-only — the waybill is always entered by hand.
const COURIER_ALLOWLIST = [
  'Pathao', 'Steadfast', 'RedX',
  'eCourier', 'Sundarban', 'SA Paribahan', 'Janani', 'Other'
];

// Restore stock reserved for an order (used on every cancellation path
// and to roll back a failed placeOrder). Mirrors the atomic reservation
// in placeOrder: +qty stock, -qty soldCount per line item.
async function restoreStock(items = []) {
  if (!items.length) return;
  await Promise.all(items.map((item) => {
    const productId = item.product?._id || item.product;
    const qty = Number(item.quantity || 0);
    if (!productId || !qty) return null;
    return Product.findByIdAndUpdate(productId, { $inc: { stock: qty, soldCount: -qty } });
  }));
}

// Reserve stock with ONE atomic update per item: only succeeds when the
// product still has at least qty units. If any item cannot be reserved
// the whole reservation is aborted and any stock already reserved in
// this call is restored.
async function reserveStock(items = []) {
  const reserved = [];
  try {
    for (const item of items) {
      const updated = await Product.findOneAndUpdate(
        { _id: item.product, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity, soldCount: item.quantity } }
      );
      if (!updated) {
        throw new Error(`"${item.name}" is no longer available in the requested quantity`);
      }
      reserved.push(item);
    }
  } catch (err) {
    await restoreStock(reserved);
    throw err;
  }
  return reserved;
}

exports.placeOrder = async (req, res) => {
  // Declared outside the try so the catch block can restore redeemed
  // points when the order fails after they were deducted.
  let pointsRedeemed = { points: 0, amountTaka: 0 };
  let orderPlaced = false;
  try {
    const { products, paymentMethod, paymentInfo = {} } = req.body;
    const buyer = req.user || null;

    if (!Array.isArray(products) || !products.length) {
      return res.status(400).json({ message: 'No products found in the order' });
    }

    if (!['COD', 'bKash', 'Nagad', 'Rocket'].includes(paymentMethod)) {
      return res.status(400).json({
        message: 'Choose COD or mobile banking send money (bKash, Nagad, Rocket).'
      });
    }

    const guestCustomer = buildGuestCustomer(paymentInfo);
    const shippingAddress = buildShippingAddress(paymentInfo);

    // Mobile phone number is strictly mandatory for all orders (cart/checkout)
    const customerPhone = String(paymentInfo.phone || guestCustomer.phone || (buyer && buyer.phone) || '').replace(/\s+/g, '').trim();
    if (!customerPhone) {
      return res.status(400).json({ message: 'Mobile phone number is required to place an order.' });
    }

    // Guest checkout: name + phone + address only; email is optional.
    // Phone format is validated (Bangladesh 11-digit mobile) and the
    // fraud check below still runs for guest orders. NOTE: guest phone
    // OTP verification is NOT wired in — the phone OTP endpoints
    // (routes/auth.js phone/send-otp + phone/verify) require a user
    // account (setupToken or Bearer auth) and cannot verify a guest.
    // See the Phase 2 report for the gap; do not fake it here.
    if (!buyer) {
      if (!guestCustomer.name) {
        return res.status(400).json({ message: 'Guest checkout requires name and phone number' });
      }
      if (!isValidBdPhone(customerPhone)) {
        return res.status(400).json({ message: 'Please enter a valid 11-digit Bangladesh mobile number (e.g. 01712345678).' });
      }
    }

    if (!shippingAddress.division || !shippingAddress.district || !shippingAddress.upazila || !shippingAddress.fullAddress) {  // ward is optional in checkout ('if applicable')
      return res.status(400).json({ message: 'Please provide your division, district, upazila, and full address' });
    }

    if (paymentMethod !== 'COD' && !String(paymentInfo.transactionId || '').trim()) {
      return res.status(400).json({ message: 'Transaction ID is required for mobile banking send money orders' });
    }

    // Validate products, check stock, and calculate subtotal
    let subtotal = 0;
    let totalItems = 0;
    let choiceItems = 0;

    const orderProducts = await Promise.all(products.map(async (item) => {
      const product = await Product.findById(item.product);
      if (!product || !product.isApproved) throw new Error('Invalid product');
      if (product.stock < Number(item.quantity || 1)) {
        throw new Error(`"${product.name}" only has ${product.stock} unit(s) left in stock`);
      }

      const qty = Number(item.quantity || 1);
      if (!Number.isInteger(qty) || qty < 1) {
        throw new Error(`Invalid quantity for "${product.name}"`);
      }
      totalItems += qty;
      if (product.isChoice) choiceItems += qty;

      // Phase 4 — the effective price checks the sale window: after
      // saleEndAt the discount is gone and the base price applies.
      const unitPrice = effectivePrice(product);

      subtotal += unitPrice * qty;
      return {
        product: product._id,
        name: product.name,
        quantity: qty,
        seller: product.seller,
        price: unitPrice,
        selectedWeight: item.selectedWeight || undefined,
        // Memory-only (stripped before the order is saved): flash-sale
        // per-user limit enforcement below.
        _flashSalePerUserLimit: product.flashSalePerUserLimit || null,
        _saleActive: unitPrice < Number(product.price || 0)
      };
    }));

    // Phase 4 — flash-sale per-user purchase limit: a logged-in buyer may
    // not buy more than flashSalePerUserLimit units of a flash-sale
    // product across all their non-cancelled orders (this order included).
    if (buyer?._id) {
      for (const line of orderProducts) {
        const limit = line._flashSalePerUserLimit;
        if (!limit || !line._saleActive) continue;
        const prior = await Order.find({
          user: buyer._id,
          status: { $nin: ['cancelled'] },
          'products.product': line.product
        }).select('products').lean();
        const priorQty = prior.reduce((sum, o) =>
          sum + (o.products || [])
            .filter((pi) => String(pi.product) === String(line.product))
            .reduce((a, pi) => a + Number(pi.quantity || 0), 0), 0);
        if (priorQty + Number(line.quantity || 0) > limit) {
          throw new Error(`You can buy at most ${limit} unit${limit === 1 ? '' : 's'} of "${line.name}" at the flash sale price`);
        }
      }
    }

    const deliveryCharge = calculateDeliveryCharge({
      division: shippingAddress.division,
      totalItems,
      choiceItems
    });

    // Phase 4 — vouchers: at most 1 platform + 1 seller voucher per
    // order. Every code is re-validated here, server-side, against the
    // real order lines (expiry, usage limit, per-user limit, minimum
    // order, eligible products/sellers) — the client-side preview and
    // the public /coupons/validate endpoint are never trusted.
    // Legacy single couponCode still works: it is treated as one entry.
    let discountTotal = 0;
    let appliedCoupon = null;
    let appliedCoupons = [];
    let couponDocs = [];

    const couponCodes = [...new Set([
      ...(Array.isArray(paymentInfo?.couponCodes) ? paymentInfo.couponCodes : []),
      paymentInfo?.couponCode || ''
    ].map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))];

    if (couponCodes.length) {
      const couponCheck = await validateCouponsForOrder({
        codes: couponCodes,
        items: orderProducts,
        subtotal,
        totalItems,
        buyerId: buyer?._id || null
      });
      if (!couponCheck.ok) {
        return res.status(400).json({ message: couponCheck.message || 'Invalid coupon' });
      }
      discountTotal = couponCheck.totalDiscount;
      couponDocs = couponCheck.discounts.map((d) => d.coupon);
      appliedCoupons = couponCheck.discounts.map((d) => ({
        code: d.coupon.code,
        kind: d.coupon.kind || 'platform',
        seller: d.coupon.seller || null,
        discountAmount: d.discount
      }));
      // Legacy field: first voucher, for older clients / counts.
      appliedCoupon = appliedCoupons.length
        ? { code: appliedCoupons[0].code, discountAmount: appliedCoupons[0].discountAmount }
        : null;
    }

    // Phase 4 — OpenBazar Coins redemption helper. Points are deducted
    // atomically after the payment details check out (below) and restored
    // by this helper if the order then fails. Guests cannot redeem.
    pointsRedeemed = { points: 0, amountTaka: 0 };
    const refundRedeemedPoints = async () => {
      if (!pointsRedeemed.points || !buyer?._id) return;
      await User.findByIdAndUpdate(buyer._id, { $inc: { pointsBalance: pointsRedeemed.points } });
      await PointLedger.create({
        user: buyer._id, order: null, type: 'refund',
        points: pointsRedeemed.points, amountTaka: pointsRedeemed.amountTaka,
        note: 'Points restored — order could not be placed'
      });
      pointsRedeemed = { points: 0, amountTaka: 0 };
    };

    const total = Math.max(0, subtotal - discountTotal + deliveryCharge);

    const paymentVerification = verifyPayment({
      paymentMethod,
      paymentInfo,
      orderTotal: total
    });

    if (!paymentVerification.ok) {
      return res.status(400).json({ message: paymentVerification.message || 'Payment validation failed' });
    }

    // Points are redeemed AFTER payment details check out, so a rejected
    // payment never touches the balance. The redeemable amount is capped
    // by the goods total after voucher discounts (100 points = ৳1).
    const pointsToRedeem = Math.floor(Number(paymentInfo?.pointsToRedeem || 0));
    if (pointsToRedeem > 0) {
      if (!buyer?._id) {
        return res.status(400).json({ message: 'Log in to redeem OpenBazar Coins' });
      }
      const redeem = await redeemPointsAtomic(
        buyer._id, pointsToRedeem, null, Math.max(0, subtotal - discountTotal)
      );
      if (!redeem.ok) {
        return res.status(400).json({ message: redeem.message });
      }
      pointsRedeemed = { points: redeem.points, amountTaka: redeem.amountTaka };
    }
    // The points value lowers what the buyer pays. (The verifyPayment
    // check above used the pre-points total, the conservative figure for
    // the mobile-banking amount the buyer was shown.)
    const finalTotal = Math.max(0, total - pointsRedeemed.amountTaka);

    // Reserve stock atomically BEFORE creating the order. If any item can
    // no longer be reserved, the whole order is aborted (outer catch
    // returns 400) and reserveStock restores what it already reserved.
    // No stock is decremented outside this step.
    await reserveStock(orderProducts);

    // Redeem each voucher with a conditional $inc guarded by usageLimit,
    // so a race between two orders cannot over-redeem it. If any guard
    // fails the voucher was exhausted between validation and redemption:
    // abort the order and restore the reserved stock and the points.
    const couponsRedeemed = [];
    for (const entry of appliedCoupons) {
      const doc = couponDocs.find((d) => d.code === entry.code);
      const couponFilter = { code: entry.code };
      if (doc?.usageLimit != null) {
        couponFilter.usedCount = { $lt: doc.usageLimit };
      }
      const redeemed = await Coupon.findOneAndUpdate(couponFilter, { $inc: { usedCount: 1 } });
      if (!redeemed) {
        await restoreStock(orderProducts);
        await refundRedeemedPoints();
        return res.status(400).json({ message: 'Coupon total usage limit reached' });
      }
      couponsRedeemed.push(entry.code);
    }

    // Fraud check (flag only - never blocks the order). Runs BEFORE the order
    // is created so the new order is not counted in its own history. Any
    // failure falls back to an internal-only 'no-history' result and the
    // order still proceeds.
    let fraudCheckResult;
    try {
      fraudCheckResult = await runFraudCheck(customerPhone);
    } catch {
      fraudCheckResult = fallbackFraudCheck(customerPhone);
    }

    const order = new Order({
      user: buyer?._id || null,
      guestCustomer: {
        name: buyer ? (buyer.name || paymentInfo.customerName || '') : guestCustomer.name,
        email: buyer ? (buyer.email || paymentInfo.email || '') : guestCustomer.email,
        phone: customerPhone
      },
      shippingAddress,
      products: orderProducts.map(({ _flashSalePerUserLimit, _saleActive, ...line }) => line),
      subtotal,
      discountTotal,
      deliveryCharge,
      total: finalTotal,
      appliedCoupon,
      appliedCoupons,
      pointsRedeemed,
      paymentMethod,
      paymentInfo: {
        ...paymentInfo,
        phone: customerPhone,
        provider: paymentVerification.provider,
        paymentReference: paymentVerification.reference,
        paymentStatus: paymentVerification.paymentStatus
      },
      // New orders always start unpaid. Only the verified provider
      // webhook path and the admin manual-confirmation path
      // (confirmPaymentAdmin) may set isPaid / status 'paid' (see
      // paymentController.handleWebhook and STATUS_TRANSITIONS).
      status: 'pending',
      statusHistory: [
        {
          status: 'pending',
          note: paymentVerification.message,
          changedBy: buyer?._id || null
        }
      ],
      isPaid: false,
      commission: 0, // Calculated later
      fraudCheck: fraudCheckResult
    });


    try {
      await order.save();
      orderPlaced = true;
    } catch (err) {
      // Roll back the reservation, the voucher redemptions and the
      // points if the order itself could not be created.
      await restoreStock(orderProducts);
      for (const code of couponsRedeemed) {
        await Coupon.findOneAndUpdate({ code }, { $inc: { usedCount: -1 } });
      }
      await refundRedeemedPoints();
      throw err;
    }

    // Link the redeem ledger entry (created with order: null at checkout)
    // to this order now that it exists.
    if (pointsRedeemed.points > 0 && buyer?._id) {
      await PointLedger.findOneAndUpdate(
        { user: buyer._id, type: 'redeem', order: null, points: -pointsRedeemed.points },
        { $set: { order: order._id, note: `Redeemed on order ${order._id}` } },
        { sort: { createdAt: -1 } }
      );
    }

    // If logged in buyer profile doesn't have phone saved, save it now
    if (buyer?._id && (!buyer.phone || !buyer.phone.trim())) {
      await User.findByIdAndUpdate(buyer._id, { phone: customerPhone });
    }

    if (appliedCoupons.length && buyer?._id) {
      // Increment distinct-user count per voucher, if this buyer hasn't
      // used that voucher before (checks both coupon fields).
      for (const entry of appliedCoupons) {
        const doc = couponDocs.find((d) => d.code === entry.code);
        const prevOrdersWithCoupon = await Order.countDocuments({
          user: buyer._id,
          _id: { $ne: order._id },
          $or: [{ 'appliedCoupon.code': entry.code }, { 'appliedCoupons.code': entry.code }]
        });
        if (prevOrdersWithCoupon === 0) {
          const usersFilter = { code: entry.code };
          if (doc && doc.maxUsers != null) {
            usersFilter.usersUsedCount = { $lt: doc.maxUsers };
          }
          await Coupon.findOneAndUpdate(usersFilter, { $inc: { usersUsedCount: 1 } });
        }
      }
    }

    // Worker C close-out: per-order access token, returned ONLY to the buyer
    // in this response (never stored in the DB, never logged). The buyer needs
    // it to open /track/:id and the invoice without signing in.
    const accessToken = signOrderAccessToken({ orderId: order._id, phone: customerPhone });

    res.json({ message: 'Order placed', accessToken, order: stripFraudCheckFromOrder(order) });
  } catch (err) {
    // The order was never created (e.g. stock reservation failed after
    // points were deducted): give the points back. Inline here because
    // refundRedeemedPoints is scoped to the try block.
    try {
      if (!orderPlaced && pointsRedeemed.points > 0 && req.user?._id) {
        await User.findByIdAndUpdate(req.user._id, { $inc: { pointsBalance: pointsRedeemed.points } });
        await PointLedger.create({
          user: req.user._id, order: null, type: 'refund',
          points: pointsRedeemed.points, amountTaka: pointsRedeemed.amountTaka,
          note: 'Points restored — order could not be placed'
        });
      }
    } catch { /* never mask the original order error */ }
    res.status(400).json({ message: err.message || 'Order error' });
  }
};

exports.getMyOrders = async (req, res) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const parsedPage = Math.max(Number(page) || 1, 1);
    const parsedLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);

    const [orders, total] = await Promise.all([
      Order.find({ user: req.user._id })
        .populate('products.product')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit),
      Order.countDocuments({ user: req.user._id })
    ]);

    res.json({
      orders: orders.map(stripFraudCheckFromOrder),
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getAllOrdersAdmin = async (req, res) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const parsedPage = Math.max(Number(page) || 1, 1);
    const parsedLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);

    const [orders, total] = await Promise.all([
      Order.find()
        .populate('user', 'name email phone')
        .populate('products.product', 'name')
        .sort({ createdAt: -1 })
        .skip((parsedPage - 1) * parsedLimit)
        .limit(parsedLimit),
      Order.countDocuments()
    ]);
    
    res.json({
      orders,
      total,
      page: parsedPage,
      totalPages: Math.ceil(total / parsedLimit)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.updateOrderStatusAdmin = async (req, res) => {
  try {
    const { status, note } = req.body;
    // 'paid' is not settable here: only the verified provider webhook path
    // may mark an order paid (see STATUS_TRANSITIONS).
    if (!['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const current = order.status;
    const allowedNext = STATUS_TRANSITIONS[current] || [];
    if (!allowedNext.includes(status) && current !== status) {
      return res.status(400).json({ message: `Invalid transition: ${current} -> ${status}` });
    }

    const wasCancelled = current === 'cancelled';
    order.status = status;
    // isPaid is never set here: only the verified webhook path sets it.
    order.statusHistory.push({
      status,
      note: note || '',
      changedBy: req.user._id
    });
    await order.save();

    // Restore stock on cancellation (only on a real transition into
    // 'cancelled', so a repeated cancel cannot restore stock twice).
    if (status === 'cancelled' && !wasCancelled) {
      await restoreStock(order.products || []);
      // Phase 4 — give back any OpenBazar Coins redeemed on this order.
      await restorePointsForOrder(order);
    }

    // Phase 4 — credit Coins when the order becomes delivered AND paid.
    // creditPointsForOrder is idempotent and no-ops otherwise.
    if (status === 'delivered') {
      await creditPointsForOrder(order);
    }

    res.json({ message: 'Order status updated', order });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * POST /api/orders/admin/:id/confirm-payment
 * Admin only (route enforces authenticate + authorize(['admin'])).
 *
 * Manual payment confirmation — the ONLY admin path that marks an order
 * paid outside the verified provider webhook. updateOrderStatusAdmin
 * still rejects status 'paid' (see STATUS_TRANSITIONS). There is no
 * auto-paid branch anywhere: the admin must supply proof that matches
 * what the buyer claimed at checkout.
 *
 * bKash / Nagad / Rocket: the supplied transactionId must match
 * order.paymentInfo.transactionId exactly, and a supplied amount must
 * equal order.total (compared to 2 decimal places).
 * COD: no transaction ID is needed, but the supplied amount must equal
 * order.total AND a confirmation note is required.
 * Already-paid and cancelled orders are rejected, as are delivered
 * non-COD orders. A delivered COD order CAN be confirmed (it stays
 * 'delivered'; only isPaid flips) — otherwise a COD order delivered
 * without prior confirmation could never become payout-eligible.
 */
exports.confirmPaymentAdmin = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    if (order.isPaid || order.status === 'paid') {
      return res.status(400).json({ message: 'Order is already paid' });
    }
    if (order.status === 'cancelled') {
      return res.status(400).json({ message: 'Cannot confirm payment for a cancelled order' });
    }
    // Delivered non-COD orders are still rejected: a mobile-banking payment
    // must be confirmed before delivery. Delivered COD orders are the
    // exception (see below): a COD order is paid by the buyer at the door,
    // so it can reach 'delivered' while still unpaid, and without this
    // branch it could never become isPaid / payout-eligible.
    if (order.status === 'delivered' && order.paymentMethod !== 'COD') {
      return res.status(400).json({ message: 'Cannot confirm payment for a delivered order' });
    }

    const suppliedTxId = String(req.body.transactionId || '').trim();
    const suppliedAmount = req.body.amount === undefined || req.body.amount === null || req.body.amount === ''
      ? null
      : Number(req.body.amount);
    const note = String(req.body.note || '').trim();
    const amountsEqual = (a, b) => Number(Number(a).toFixed(2)) === Number(Number(b).toFixed(2));

    if (order.paymentMethod === 'COD') {
      // COD: no transaction ID needed, but amount must match the total
      // exactly and a confirmation note is required.
      if (suppliedAmount === null || Number.isNaN(suppliedAmount)) {
        return res.status(400).json({ message: 'Amount is required to confirm a COD payment' });
      }
      if (!amountsEqual(suppliedAmount, order.total)) {
        return res.status(400).json({ message: 'Amount does not match the order total' });
      }
      if (!note) {
        return res.status(400).json({ message: 'A confirmation note is required to confirm a COD payment' });
      }
    } else {
      // bKash / Nagad / Rocket (and any other non-COD method): the
      // transaction ID must match what the buyer submitted at checkout.
      const recordedTxId = String(order.paymentInfo?.transactionId || '').trim();
      if (!suppliedTxId) {
        return res.status(400).json({ message: 'Transaction ID is required to confirm this payment' });
      }
      if (!recordedTxId || suppliedTxId !== recordedTxId) {
        return res.status(400).json({ message: 'Transaction ID does not match the one submitted with the order' });
      }
      if (suppliedAmount !== null && !Number.isNaN(suppliedAmount) && !amountsEqual(suppliedAmount, order.total)) {
        return res.status(400).json({ message: 'Amount does not match the order total' });
      }
    }

    // A delivered COD order stays 'delivered' — flipping it to 'paid'
    // would break the returns flow (delivered-only) and hide a delivered
    // order from the seller. Only isPaid flips, which is exactly what
    // payout eligibility checks (delivered && isPaid). The COD branch
    // below already requires the amount to match the total exactly and a
    // confirmation note (the delivery proof) to be recorded.
    const wasDeliveredCod = order.status === 'delivered' && order.paymentMethod === 'COD';
    if (!wasDeliveredCod) order.status = 'paid';
    order.isPaid = true;
    order.paymentInfo.paymentStatus = 'verified';
    order.paymentConfirmation = {
      confirmedBy: req.user._id,
      confirmedAt: new Date(),
      transactionId: suppliedTxId,
      amount: suppliedAmount === null ? Number(order.total) : suppliedAmount,
      note
    };
    order.statusHistory.push({
      status: wasDeliveredCod ? 'delivered' : 'paid',
      note: wasDeliveredCod
        ? `COD payment confirmed by admin after delivery${note ? ` — ${note}` : ''}`
        : (note || 'Payment confirmed by admin'),
      changedBy: req.user._id
    });
    order.updatedAt = new Date();
    await order.save();

    // Phase 4 — a delivered COD order confirmed paid here is now
    // delivered AND paid, so its Coins are credited (idempotent no-op
    // for orders that are not delivered yet).
    await creditPointsForOrder(order);

    res.json({ message: 'Payment confirmed', order });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/orders/seller/:id/status
 * Seller updates status for an order containing their product listings.
 */
exports.updateOrderStatusSeller = async (req, res) => {
  try {
    const { status, note } = req.body;
    if (!['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // Validate that this seller has products in this order (or is admin)
    if (req.user.role !== 'admin') {
      const sellerProducts = await Product.find({ seller: req.user._id }).select('_id');
      const sellerIds = sellerProducts.map((p) => p._id.toString());
      const hasProduct = (order.products || []).some((item) => sellerIds.includes(item.product?.toString()));
      if (!hasProduct) {
        return res.status(403).json({ message: 'Not authorized for this order' });
      }
    }

    // Same allowed-transition enforcement as the admin endpoint: a seller
    // must not cancel a delivered order or jump to an arbitrary status.
    // Stock restore on cancel below is unchanged (only on a real
    // transition into 'cancelled').
    const current = order.status;
    const allowedNext = STATUS_TRANSITIONS[current] || [];
    if (!allowedNext.includes(status) && current !== status) {
      return res.status(400).json({ message: `Invalid transition: ${current} -> ${status}` });
    }

    const wasCancelled = current === 'cancelled';
    order.status = status;
    order.statusHistory.push({
      status,
      note: note || `Updated by seller ${req.user.name || ''}`,
      changedBy: req.user._id
    });
    order.updatedAt = new Date();
    await order.save();

    // Restore stock on cancellation (only on a real transition into
    // 'cancelled', so a repeated cancel cannot restore stock twice).
    if (status === 'cancelled' && !wasCancelled) {
      await restoreStock(order.products || []);
      // Phase 4 — give back any OpenBazar Coins redeemed on this order.
      await restorePointsForOrder(order);
    }

    // Phase 4 — credit Coins when the order becomes delivered AND paid.
    if (status === 'delivered') {
      await creditPointsForOrder(order);
    }

    res.json({ message: `Order status updated to ${status}`, order });
  } catch (err) {
    res.status(500).json({ message: err.message || 'Server error' });
  }
};

// Upgrade: Commission calculation, payout logic

exports.getSellerOrders = async (req, res) => {
  try {
    const sellerProducts = await Product.find({ seller: req.user._id }).select('_id name');
    const sellerProductIds = sellerProducts.map((p) => p._id.toString());

    const orders = await Order.find({
      'products.product': { $in: sellerProducts.map((p) => p._id) }
    }).sort({ createdAt: -1 });

    // Phase 3: show the seller their gross / commission / net per order,
    // split from their OWN line items only (see utils/payoutMath).
    const commissionRate = await getCommissionRate();
    const enriched = orders.map((order) => {
      const myItems = (order.products || []).filter((item) =>
        sellerProductIds.includes(item.product?.toString())
      );
      const myRevenue = myItems.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0);
      const split = splitAmounts(sellerOrderGross(order, req.user._id), commissionRate);
      return {
        _id: order._id,
        status: order.status,
        isPaid: Boolean(order.isPaid),
        paymentMethod: order.paymentMethod,
        tracking: order.tracking || { courierService: '', trackingId: '', trackingUrl: '' },
        fraudCheck: order.fraudCheck || null,
        createdAt: order.createdAt,
        customer: order.guestCustomer || { name: 'Registered User' },
        shippingAddress: order.shippingAddress,
        myItems,
        myRevenue,
        gross: split.gross,
        commission: split.commission,
        net: split.net,
        commissionRate,
        isPayoutEligible: isPayoutEligibleOrder(order)
      };
    });

    const paidOrders = enriched.filter((o) =>
      ['delivered', 'shipped', 'paid', 'confirmed', 'processing'].includes(o.status)
    );
    const totalRevenue = paidOrders.reduce((sum, o) => sum + o.myRevenue, 0);
    const totalSold = paidOrders.reduce((sum, o) => sum + o.myItems.reduce((s, i) => s + Number(i.quantity || 1), 0), 0);
    const totalCommission = Math.round(paidOrders.reduce((sum, o) => sum + (o.commission || 0), 0) * 100) / 100;
    const totalNet = Math.round(paidOrders.reduce((sum, o) => sum + (o.net || 0), 0) * 100) / 100;

    res.json({
      orders: enriched,
      stats: { totalOrders: enriched.length, totalRevenue, totalSold, totalCommission, totalNet, commissionRate }
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * GET /api/orders/track/:id
 * Public: Returns safe order info (no private payment data) for buyer tracking.
 */
exports.getOrderById = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('products.product', 'name images photos')
      .select('-paymentInfo.screenshot -__v');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // Allow access to: the owner, or guest who matches the order (no extra check for guest — ID is secret enough)
    // fraudCheck is NEVER included here, even for admin/seller callers:
    // this is the public track response. Admin/seller see fraudCheck via
    // the admin/seller list endpoints instead.
    res.json(stripFraudCheckFromOrder(order));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/orders/admin/:id/tracking  OR  /api/orders/seller/:id/tracking
 * Admin or Seller: Set courier service name, tracking ID, and optional tracking URL.
 */
exports.updateTracking = async (req, res) => {
  try {
    const { courierService, trackingId, trackingUrl } = req.body;

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // Sellers can only update tracking for orders containing their products
    if (req.user.role === 'seller') {
      const sellerProducts = await Product.find({ seller: req.user._id }).select('_id');
      const sellerIds = sellerProducts.map((p) => p._id.toString());
      const hasProduct = (order.products || []).some((item) => sellerIds.includes(item.product?.toString()));
      if (!hasProduct) return res.status(403).json({ message: 'Not your order' });
    }

    order.tracking = {
      courierService: String(courierService || '').trim(),
      trackingId: String(trackingId || '').trim(),
      trackingUrl: String(trackingUrl || '').trim()
    };
    order.updatedAt = new Date();
    await order.save();

    res.json({ message: 'Tracking info updated', tracking: order.tracking });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/orders/seller/:id/courier  OR  /api/orders/admin/:id/courier
 * Seller of the order, or admin: assign a courier and record a waybill.
 *
 * Manual flow (always works): the seller picks a courier from the
 * allowlist and types the waybill from the courier's dashboard. The
 * waybill + courier are stored on order.tracking and the assignment is
 * recorded in statusHistory. A tracking URL is stored ONLY when the
 * courier API returned one or the seller pasted one — no tracking-URL
 * template is invented (see services/courier.js).
 *
 * API flow (only when the waybill is left blank): if COURIER_API_ENABLED
 * is true and the courier's keys are configured, a consignment is booked
 * via services/courier.js and the returned waybill / tracking URL are
 * stored. If the booking is unavailable or fails, the endpoint returns
 * 400 asking for a manual waybill — shipping is never blocked on a
 * missing key or a courier outage.
 */
exports.updateCourier = async (req, res) => {
  try {
    const courierInput = String(req.body.courier || '').trim();
    const courier = COURIER_ALLOWLIST.find(
      (c) => c.toLowerCase() === courierInput.toLowerCase()
    );
    if (!courier) {
      return res.status(400).json({ message: `Courier must be one of: ${COURIER_ALLOWLIST.join(', ')}` });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // Sellers can only assign a courier for orders containing their products.
    if (req.user.role === 'seller') {
      const sellerProducts = await Product.find({ seller: req.user._id }).select('_id');
      const sellerIds = sellerProducts.map((p) => p._id.toString());
      const hasProduct = (order.products || []).some((item) => sellerIds.includes(item.product?.toString()));
      if (!hasProduct) return res.status(403).json({ message: 'Not your order' });
    }

    let waybill = String(req.body.waybill || '').trim().slice(0, 100);
    let trackingUrl = String(req.body.trackingUrl || '').trim().slice(0, 500);
    if (trackingUrl && !/^https?:\/\//i.test(trackingUrl)) {
      return res.status(400).json({ message: 'Tracking URL must start with http:// or https://' });
    }

    // No waybill typed: try to book the parcel with the courier (only
    // attempted when the API is enabled and configured — see
    // services/courier.js). Any failure falls through to the manual
    // waybill requirement below; it never blocks the seller.
    let apiResult = null;
    if (!waybill) {
      apiResult = await createConsignment(courier, order);
      if (apiResult.available) {
        waybill = String(apiResult.waybill || '').trim();
        if (apiResult.trackingUrl) trackingUrl = String(apiResult.trackingUrl).trim();
      }
    }

    if (!waybill) {
      return res.status(400).json({
        message: apiResult && apiResult.reason && apiResult.reason !== 'api-disabled' && apiResult.reason !== 'not-configured'
          ? `Could not book a ${courier} parcel automatically (${apiResult.reason}). Enter the waybill from the courier dashboard instead.`
          : 'Waybill is required — enter the waybill from the courier dashboard, or enable courier API booking (COURIER_API_ENABLED + courier keys).'
      });
    }

    order.tracking = {
      courierService: courier,
      trackingId: waybill,
      trackingUrl
    };
    order.statusHistory.push({
      status: order.status,
      note: `Courier assigned: ${courier} — waybill ${waybill}${apiResult?.available ? ' (booked via courier API)' : ' (manual waybill)'}`,
      changedBy: req.user._id
    });
    order.updatedAt = new Date();
    await order.save();

    res.json({
      message: apiResult?.available
        ? `Parcel booked with ${courier} — waybill ${waybill}`
        : 'Courier assigned',
      tracking: order.tracking,
      courierBookedViaApi: Boolean(apiResult?.available)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/orders/my/:id/cancel
 * Buyer cancels their own order (only if status is 'pending').
 * Restores product stock.
 */
exports.cancelOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (!order.user || order.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not your order' });
    }
    if (!['pending', 'confirmed'].includes(order.status)) {
      return res.status(400).json({ message: `Cannot cancel an order with status: ${order.status}` });
    }

    order.status = 'cancelled';
    order.statusHistory.push({ status: 'cancelled', note: 'Cancelled by buyer', changedBy: req.user._id });
    order.updatedAt = new Date();
    await order.save();

    // Restore stock (buyer cancel only allows pending/confirmed orders,
    // so stock was reserved at placement and not yet restored).
    await restoreStock(order.products || []);

    // Phase 4 — give back any OpenBazar Coins redeemed on this order.
    await restorePointsForOrder(order);

    res.json({ message: 'Order cancelled successfully', order: stripFraudCheckFromOrder(order) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * POST /api/orders/:id/fraud-check
 * Admin, or the seller who owns (part of) this order: re-run the fraud check
 * for the order's buyer phone and store the updated result on the order.
 * Admin/seller only — the route enforces authorize(['seller', 'admin']).
 * The re-check never blocks anything; it only refreshes the flag.
 */
exports.recheckFraudCheck = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // Sellers only for orders containing their products (admin: any order).
    if (req.user.role !== 'admin') {
      const ownsLineItem = (order.products || []).some(
        (item) => String(item.seller || '') === String(req.user._id)
      );
      if (!ownsLineItem) {
        const sellerProducts = await Product.find({ seller: req.user._id }).select('_id');
        const sellerIds = sellerProducts.map((p) => p._id.toString());
        const hasProduct = (order.products || []).some((item) =>
          sellerIds.includes(item.product?.toString())
        );
        if (!hasProduct) {
          return res.status(403).json({ message: 'Not authorized for this order' });
        }
      }
    }

    const phone = order.guestCustomer?.phone || order.paymentInfo?.phone || '';
    if (!phone) {
      return res.status(400).json({ message: 'This order has no buyer phone number to check' });
    }

    // Exclude the order itself from its own history.
    let fraudCheckResult;
    try {
      fraudCheckResult = await runFraudCheck(phone, { orderId: order._id });
    } catch {
      fraudCheckResult = fallbackFraudCheck(phone);
    }

    order.fraudCheck = fraudCheckResult;
    order.updatedAt = new Date();
    await order.save();

    res.json({ message: 'Fraud check updated', fraudCheck: order.fraudCheck });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};
