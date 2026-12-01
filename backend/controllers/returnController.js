// Returns / refunds — Phase 3.
//
// Status flow: requested -> approved -> refunded
//              requested -> rejected   (terminal; a fresh request may follow)
// 'received' exists in the enum for a future "return parcel received"
// step; nothing sets it yet — approval does NOT imply receipt, and a
// refund is recorded only by an admin with a real refund record.
//
// Return window: 7 DAYS from delivery (terms.jsx §7). The window is read
// from the order's delivered statusHistory entry — Order has no
// deliveredAt field. Do NOT change this to 14 days without a decision.
//
// Stock: restoreStockForReturn below REPLICATES the atomic $inc from
// orderController.restoreStock (+qty stock, -qty soldCount). That helper
// is not exported from orderController, so it is copied here rather than
// re-wiring orderController. Stock is restored ONCE, on approval, and
// only for the returned items. Stock is NEVER decremented here.
//
// Refunds: admin-only, and NEVER auto-marked paid. Recording a refund
// requires method + amount + transactionRef. For gateway-paid orders
// (SSLCommerz / Card) the money itself must be refunded in the gateway
// dashboard or via the SSLCommerz refund API when configured — this
// endpoint only records that a human did so (or did a manual
// bKash / Nagad / bank refund).
const mongoose = require('mongoose');
const Return = require('../models/Return');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { verifyOrderAccessToken } = require('../utils/signature');

const RETURN_WINDOW_DAYS = 7;
const RETURN_WINDOW_MS = RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
// A return blocks a fresh request for the same order while it is open or
// already refunded. Only a rejected return frees the slot.
const BLOCKING_STATUSES = ['requested', 'approved', 'received', 'refunded'];

const round2 = (n) => Number(Number(n || 0).toFixed(2));

// Delivered date = last 'delivered' entry in statusHistory. Orders have no
// deliveredAt field. If the order is marked delivered but has no history
// entry (legacy data), fall back to updatedAt; otherwise null = never delivered.
function getDeliveredAt(order) {
  const entries = (order.statusHistory || []).filter((h) => h.status === 'delivered');
  if (entries.length) return new Date(entries[entries.length - 1].changedAt);
  if (order.status === 'delivered') return order.updatedAt ? new Date(order.updatedAt) : null;
  return null;
}

// Restore stock for returned items. Atomic $inc per product, mirroring
// orderController.restoreStock: +qty stock, -qty soldCount. Never decrements.
async function restoreStockForReturn(items = []) {
  if (!items.length) return;
  await Promise.all(items.map((item) => {
    const productId = item.product?._id || item.product;
    const qty = Number(item.qty || item.quantity || 0);
    if (!productId || !qty) return null;
    return Product.findByIdAndUpdate(productId, { $inc: { stock: qty, soldCount: -qty } });
  }));
}

// Total refundable for the returned items, from the order's own line prices.
function returnedItemsTotal(order, returnItems = []) {
  const lines = new Map((order.products || []).map((p) => [String(p.product), p]));
  return round2(returnItems.reduce((sum, item) => {
    const line = lines.get(String(item.product));
    if (!line) return sum;
    return sum + Number(line.price || 0) * Number(item.qty || 0);
  }, 0));
}

function isWholeOrder(order, returnItems = []) {
  const wanted = new Map(returnItems.map((i) => [String(i.product), Number(i.qty || 0)]));
  return (order.products || []).every((line) => {
    const qty = wanted.get(String(line.product));
    return qty !== undefined && qty >= Number(line.quantity || 0);
  });
}

function orderHasSeller(order, sellerId) {
  return (order.products || []).some((item) => String(item.seller || '') === String(sellerId));
}

function isCastError(err) {
  return err && err.name === 'CastError';
}

// Buyer contact must never leak to other buyers. Admin and the owning
// seller see the buyer contact for their own order (same as the existing
// seller order endpoints, which return guestCustomer); anyone else gets
// the buyer name only, and no email/phone at all.
function sanitizeReturn(ret, viewer) {
  const obj = typeof ret.toObject === 'function' ? ret.toObject() : { ...ret };
  const isAdmin = viewer && viewer.role === 'admin';
  const isOwnerBuyer = viewer && ret.buyer && String(ret.buyer?._id || ret.buyer) === String(viewer._id);
  const isOwningSeller = viewer && ret.seller && String(ret.seller?._id || ret.seller) === String(viewer._id);
  if (!isAdmin && !isOwnerBuyer && !isOwningSeller) {
    if (obj.guestContact) obj.guestContact = { name: obj.guestContact.name || '', email: '', phone: '' };
    if (obj.buyer && typeof obj.buyer === 'object') obj.buyer = { _id: obj.buyer._id, name: obj.buyer.name || '' };
  }
  return obj;
}

const populateForList = (query) => query
  .populate('order', 'total status paymentMethod createdAt')
  .populate('items.product', 'name')
  .populate('buyer', 'name')
  .populate('seller', 'name')
  .sort({ createdAt: -1 });

/**
 * POST /api/returns
 * Logged-in buyer, or guest with the order id + the phone on the order
 * (same proof as the guest review check in productController).
 * Only within 7 days of delivery; only one open return per order.
 */
exports.createReturn = async (req, res) => {
  try {
    const { orderId, items, reason, condition, photos, phone, email } = req.body;

    const order = await Order.findById(orderId);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // ── Who may request ──
    let buyerId = null;
    let guestContact = { name: '', email: '', phone: '' };
    if (req.user) {
      if (!order.user || String(order.user) !== String(req.user._id)) {
        return res.status(403).json({ message: 'You can only request a return for your own order' });
      }
      buyerId = req.user._id;
      guestContact = {
        name: order.guestCustomer?.name || req.user.name || '',
        email: order.guestCustomer?.email || req.user.email || '',
        phone: order.guestCustomer?.phone || req.user.phone || ''
      };
    } else {
      // Guest: the phone on the order must match. If an email is supplied
      // and the order has one, it must match too (guest review check).
      const suppliedPhone = String(phone || '').trim();
      const orderPhone = String(order.guestCustomer?.phone || '').trim();
      if (!suppliedPhone || !orderPhone || suppliedPhone !== orderPhone) {
        return res.status(403).json({ message: 'Phone number does not match this order' });
      }
      const orderEmail = String(order.guestCustomer?.email || '').toLowerCase();
      if (email && orderEmail && String(email).toLowerCase() !== orderEmail) {
        return res.status(403).json({ message: 'Email does not match this order' });
      }
      guestContact = {
        name: order.guestCustomer?.name || '',
        email: order.guestCustomer?.email || '',
        phone: order.guestCustomer?.phone || ''
      };
    }

    // ── Delivery + 7-day window ──
    if (order.status !== 'delivered') {
      return res.status(400).json({ message: 'Only delivered orders can be returned' });
    }
    const deliveredAt = getDeliveredAt(order);
    if (!deliveredAt) {
      return res.status(400).json({ message: 'This order has no delivery date, so a return cannot be checked' });
    }
    if (Date.now() - deliveredAt.getTime() > RETURN_WINDOW_MS) {
      return res.status(400).json({
        message: `Return window has expired. Returns are accepted within ${RETURN_WINDOW_DAYS} days of delivery.`
      });
    }

    // ── One open return per order ──
    const existing = await Return.findOne({ order: order._id, status: { $in: BLOCKING_STATUSES } });
    if (existing) {
      return res.status(400).json({ message: `A return for this order already exists (status: ${existing.status})` });
    }

    // ── Items must be order lines, qty within what was ordered ──
    const lines = new Map((order.products || []).map((p) => [String(p.product), p]));
    const returnItems = [];
    for (const item of items || []) {
      const line = lines.get(String(item.product));
      if (!line) {
        return res.status(400).json({ message: 'One of the returned items is not part of this order' });
      }
      const qty = Number(item.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > Number(line.quantity || 0)) {
        return res.status(400).json({
          message: `Invalid quantity for "${line.name || 'item'}": at most ${line.quantity} can be returned`
        });
      }
      returnItems.push({
        product: line.product,
        qty,
        name: line.name || '',
        price: Number(line.price || 0)
      });
    }
    if (!returnItems.length) {
      return res.status(400).json({ message: 'Select at least one item to return' });
    }

    const ret = new Return({
      order: order._id,
      buyer: buyerId,
      guestContact,
      seller: (order.products || []).find((p) => String(p.product) === String(returnItems[0].product))?.seller || null,
      items: returnItems,
      reason,
      condition: String(condition || '').trim(),
      photos: Array.isArray(photos) ? photos.map((p) => String(p).trim()).filter(Boolean).slice(0, 5) : [],
      status: 'requested',
      requestedAt: new Date()
    });
    await ret.save();

    res.status(201).json({
      message: 'Return requested. The seller will review it within 7 days of delivery.',
      return: sanitizeReturn(ret, req.user)
    });
  } catch (err) {
    if (isCastError(err)) return res.status(404).json({ message: 'Order not found' });
    res.status(500).json({ message: 'Server error' });
  }
};

/** GET /api/returns/my — the logged-in buyer's own returns. */
exports.getMyReturns = async (req, res) => {
  try {
    const returns = await populateForList(Return.find({ buyer: req.user._id }));
    res.json({ returns: returns.map((r) => sanitizeReturn(r, req.user)) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/** GET /api/returns/seller — returns for orders containing the seller's products. */
exports.getSellerReturns = async (req, res) => {
  try {
    const orders = await Order.find({ 'products.seller': req.user._id }).select('_id');
    const returns = await populateForList(
      Return.find({ order: { $in: orders.map((o) => o._id) } })
    );
    res.json({ returns: returns.map((r) => sanitizeReturn(r, req.user)) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/** GET /api/returns/admin/all — admin sees every return. */
exports.getAdminReturns = async (req, res) => {
  try {
    const returns = await populateForList(Return.find());
    res.json({ returns: returns.map((r) => sanitizeReturn(r, req.user)) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * GET /api/returns/order/:orderId — returns for one order.
 * Same access proof as order tracking: the owner (JWT), a seller of the
 * order, an admin, or a guest with a valid per-order access token (?token=).
 */
exports.getReturnsForOrder = async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId).select('user guestCustomer products');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    let allowed = false;
    if (req.user) {
      const isOwner = order.user && String(order.user) === String(req.user._id);
      const isAdmin = req.user.role === 'admin';
      const isSeller = orderHasSeller(order, req.user._id);
      allowed = isOwner || isAdmin || isSeller;
    } else {
      const token = String(req.query.token || '');
      const phone = order.guestCustomer?.phone || '';
      if (token && phone && verifyOrderAccessToken({ orderId: order._id, phone, token })) allowed = true;
    }
    if (!allowed) return res.status(401).json({ message: 'Access token required to view returns for this order' });

    const returns = await populateForList(Return.find({ order: order._id }));
    res.json({ returns: returns.map((r) => sanitizeReturn(r, req.user)) });
  } catch (err) {
    if (isCastError(err)) return res.status(404).json({ message: 'Order not found' });
    res.status(500).json({ message: 'Server error' });
  }
};

/** GET /api/returns/:id — owner buyer, owning seller, or admin only. */
exports.getReturnById = async (req, res) => {
  try {
    const ret = await Return.findById(req.params.id)
      .populate('order')
      .populate('items.product', 'name')
      .populate('buyer', 'name')
      .populate('seller', 'name');
    if (!ret) return res.status(404).json({ message: 'Return not found' });

    const order = ret.order;
    let allowed = false;
    if (req.user) {
      const isOwner = ret.buyer && String(ret.buyer?._id || ret.buyer) === String(req.user._id);
      const isAdmin = req.user.role === 'admin';
      const isSeller = order && orderHasSeller(order, req.user._id);
      allowed = isOwner || isAdmin || isSeller;
    } else {
      const token = String(req.query.token || '');
      const phone = order?.guestCustomer?.phone || '';
      if (token && phone && verifyOrderAccessToken({ orderId: order._id, phone, token })) allowed = true;
    }
    if (!allowed) return res.status(403).json({ message: 'You do not have permission to view this return' });

    res.json({ return: sanitizeReturn(ret, req.user) });
  } catch (err) {
    if (isCastError(err)) return res.status(404).json({ message: 'Return not found' });
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/returns/:id/approve — seller of the order or admin, from
 * 'requested' only. Restores stock for the returned items (once — the
 * status guard makes a second approval impossible). A WHOLE-order return
 * also sets the order status to 'returned'; a partial return leaves the
 * order status untouched.
 */
exports.approveReturn = async (req, res) => {
  try {
    const ret = await Return.findById(req.params.id).populate('order');
    if (!ret) return res.status(404).json({ message: 'Return not found' });
    const order = ret.order;
    if (!order) return res.status(400).json({ message: 'The order for this return no longer exists' });

    if (req.user.role !== 'admin' && !orderHasSeller(order, req.user._id)) {
      return res.status(403).json({ message: 'Not authorized for this return' });
    }
    if (ret.status !== 'requested') {
      return res.status(400).json({ message: `Only a requested return can be approved (current status: ${ret.status})` });
    }

    ret.status = 'approved';
    ret.decidedBy = req.user._id;
    ret.decidedAt = new Date();
    await ret.save();

    // Restore stock for the returned items only (never decrement here).
    await restoreStockForReturn(ret.items || []);

    if (isWholeOrder(order, ret.items || [])) {
      order.status = 'returned';
      order.statusHistory.push({
        status: 'returned',
        note: 'Return approved — full order',
        changedBy: req.user._id
      });
      order.updatedAt = new Date();
      await order.save();
    }

    res.json({ message: 'Return approved', return: sanitizeReturn(ret, req.user) });
  } catch (err) {
    if (isCastError(err)) return res.status(404).json({ message: 'Return not found' });
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/returns/:id/reject — seller of the order or admin, from
 * 'requested' only. rejectReason is required.
 */
exports.rejectReturn = async (req, res) => {
  try {
    const ret = await Return.findById(req.params.id).populate('order');
    if (!ret) return res.status(404).json({ message: 'Return not found' });
    const order = ret.order;
    if (!order) return res.status(400).json({ message: 'The order for this return no longer exists' });

    if (req.user.role !== 'admin' && !orderHasSeller(order, req.user._id)) {
      return res.status(403).json({ message: 'Not authorized for this return' });
    }
    if (ret.status !== 'requested') {
      return res.status(400).json({ message: `Only a requested return can be rejected (current status: ${ret.status})` });
    }

    ret.status = 'rejected';
    ret.decidedBy = req.user._id;
    ret.decidedAt = new Date();
    ret.rejectReason = String(req.body.rejectReason || '').trim();
    await ret.save();

    res.json({ message: 'Return rejected', return: sanitizeReturn(ret, req.user) });
  } catch (err) {
    if (isCastError(err)) return res.status(404).json({ message: 'Return not found' });
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * PUT /api/returns/:id/refund — ADMIN ONLY, from 'approved' only.
 * Records a real refund: method + amount + transactionRef. The amount
 * must equal the returned items' total (from the order's line prices)
 * and never exceed the order total. The return becomes 'refunded' only
 * after this record is saved. This does NOT call any gateway: for
 * gateway-paid orders the refund must first be done in the gateway
 * dashboard / via the SSLCommerz refund API when configured, and the
 * transactionRef recorded here is the proof. Never auto-mark paid.
 */
exports.recordRefund = async (req, res) => {
  try {
    const ret = await Return.findById(req.params.id).populate('order');
    if (!ret) return res.status(404).json({ message: 'Return not found' });
    const order = ret.order;
    if (!order) return res.status(400).json({ message: 'The order for this return no longer exists' });

    if (ret.status !== 'approved') {
      return res.status(400).json({ message: `Only an approved return can be refunded (current status: ${ret.status})` });
    }

    const expectedAmount = returnedItemsTotal(order, ret.items || []);
    const amount = round2(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Refund amount must be greater than 0' });
    }
    if (amount !== expectedAmount) {
      return res.status(400).json({
        message: `Refund amount must equal the returned items total of ৳${expectedAmount.toFixed(2)}`
      });
    }
    if (amount > round2(Number(order.total || 0))) {
      return res.status(400).json({ message: 'Refund amount cannot exceed the order total' });
    }

    ret.refund = {
      method: req.body.method,
      amount,
      status: 'recorded',
      transactionRef: String(req.body.transactionRef || '').trim(),
      recordedAt: new Date(),
      recordedBy: req.user._id
    };
    ret.status = 'refunded';
    await ret.save();

    res.json({ message: 'Refund recorded', return: sanitizeReturn(ret, req.user) });
  } catch (err) {
    if (isCastError(err)) return res.status(404).json({ message: 'Return not found' });
    res.status(500).json({ message: 'Server error' });
  }
};

exports.RETURN_WINDOW_DAYS = RETURN_WINDOW_DAYS;
exports.getDeliveredAt = getDeliveredAt;
