const jwt = require('jsonwebtoken');
const Coupon = require('../models/Coupon');
const Order = require('../models/Order');
const VoucherCollection = require('../models/VoucherCollection');

// ─── Helpers ────────────────────────────────────────────────────────────────

function nullableInt(val, fallback = null) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeCouponPayload(body = {}) {
  return {
    ...body,
    code: String(body.code || '').trim().toUpperCase(),
    type: body.type,
    value: Number(body.value),
    minOrderAmount: nullableInt(body.minOrderAmount, 0),
    maxDiscount: nullableInt(body.maxDiscount, null),
    usageLimit: nullableInt(body.usageLimit, null),
    minItemCount: nullableInt(body.minItemCount, 0),
    // Per-user and max-users limits
    perUserLimit: nullableInt(body.perUserLimit, null),
    maxUsers: nullableInt(body.maxUsers, null),
    // Phase 4 — voucher kind / scope. Admin creates platform vouchers
    // (seller forced to null); sellers create seller vouchers for their
    // own products only (see createSellerCoupon).
    kind: body.kind === 'seller' ? 'seller' : 'platform',
    seller: body.seller || null,
    collectible: Boolean(body.collectible),
    // Dates are optional — model defaults apply if omitted
    startsAt: body.startsAt || undefined,
    expiresAt: body.expiresAt || undefined,
    isActive: body.isActive === undefined ? true : Boolean(body.isActive),
    isFeatured: Boolean(body.isFeatured),
    featuredTitle: body.featuredTitle !== undefined ? String(body.featuredTitle).trim() : 'VIP Promo Code',
    featuredSubtitle: body.featuredSubtitle !== undefined ? String(body.featuredSubtitle).trim() : 'Use promo code below at checkout to unlock instant discounts.'
  };
}

function calculateDiscount(coupon, subtotal) {
  let discount = 0;
  if (coupon.type === 'percentage') {
    discount = (subtotal * coupon.value) / 100;
    if (coupon.maxDiscount !== null && coupon.maxDiscount !== undefined) {
      discount = Math.min(discount, coupon.maxDiscount);
    }
  } else {
    discount = coupon.value;
  }
  return Math.max(0, Math.min(discount, subtotal));
}

// How many non-cancelled orders this user already used this code on.
// Checks BOTH the legacy appliedCoupon field and the Phase 4
// appliedCoupons array, so a voucher is never double-counted or missed.
async function countUserCouponUses(userId, code) {
  if (!userId) return 0;
  return Order.countDocuments({
    user: userId,
    status: { $nin: ['cancelled'] },
    $or: [{ 'appliedCoupon.code': code }, { 'appliedCoupons.code': code }]
  });
}

/**
 * Synchronous basic validation (no DB queries).
 * User-specific checks are done separately in validateCoupon endpoint.
 *
 * opts (Phase 4, seller vouchers):
 *   eligibleSubtotal — the part of the order total the voucher may
 *     discount (seller vouchers: only that seller's items). Defaults to
 *     the full subtotal (platform vouchers).
 *   itemSellerIds — seller ids present in the order; a seller voucher
 *     is invalid when its seller has no items in the order.
 */
function validateCouponDoc(coupon, subtotal, totalItems = 0, opts = {}) {
  const now = new Date();

  if (!coupon || !coupon.isActive) return { ok: false, message: 'Coupon is not active' };
  if (now < coupon.startsAt) return { ok: false, message: 'Coupon has not started yet' };
  if (now > coupon.expiresAt) return { ok: false, message: 'Coupon has expired' };
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
    return { ok: false, message: 'Coupon total usage limit reached' };
  }
  if (coupon.maxUsers && coupon.usersUsedCount >= coupon.maxUsers) {
    return { ok: false, message: 'This coupon has reached its maximum user limit' };
  }
  if (subtotal < (coupon.minOrderAmount || 0)) {
    return { ok: false, message: `Minimum order amount is ৳${coupon.minOrderAmount}` };
  }
  if (coupon.minItemCount > 0 && Number(totalItems) < coupon.minItemCount) {
    return {
      ok: false,
      message: `This coupon requires at least ${coupon.minItemCount} item${coupon.minItemCount === 1 ? '' : 's'} in your cart`
    };
  }

  // Phase 4 — seller voucher scope: it only discounts its own seller's
  // items, and it is invalid when the order has none of them.
  const kind = coupon.kind || 'platform';
  let eligibleSubtotal = Number(opts.eligibleSubtotal ?? subtotal);
  if (kind === 'seller') {
    const sellerId = String(coupon.seller || '');
    const itemSellerIds = (opts.itemSellerIds || []).map(String);
    if (!sellerId || !itemSellerIds.includes(sellerId)) {
      return { ok: false, message: 'This seller voucher does not apply to any item in your order' };
    }
    if (eligibleSubtotal <= 0) {
      return { ok: false, message: 'This seller voucher does not apply to any item in your order' };
    }
  }

  const discount = calculateDiscount(coupon, eligibleSubtotal);
  return {
    ok: true,
    discount,
    finalTotal: Math.max(0, subtotal - discount),
    coupon: {
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      maxDiscount: coupon.maxDiscount,
      minOrderAmount: coupon.minOrderAmount,
      minItemCount: coupon.minItemCount || 0,
      perUserLimit: coupon.perUserLimit || null,
      maxUsers: coupon.maxUsers || null,
      kind,
      seller: coupon.seller ? String(coupon.seller) : null,
      collectible: Boolean(coupon.collectible),
      eligibleSubtotal
    }
  };
}

// ─── Multi-voucher order-time validation (Phase 4) ──────────────────────────
// Validates 1 platform + at most 1 seller voucher against the real order
// lines (server-side, never trusting a client-side discount). `items` are
// order line shapes { product, seller, price, quantity } already priced
// with the effective (sale-window-checked) price. Returns
// { ok, discounts: [{ coupon, discount }], totalDiscount, message }.
async function validateCouponsForOrder({ codes = [], items = [], subtotal = 0, totalItems = 0, buyerId = null }) {
  const normalized = [...new Set((codes || []).map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))];
  if (!normalized.length) return { ok: true, discounts: [], totalDiscount: 0 };
  if (normalized.length > 2) {
    return { ok: false, message: 'At most 2 vouchers per order: 1 platform + 1 seller voucher' };
  }

  const itemSellerIds = (items || []).map((i) => String(i.seller || ''));
  const discounts = [];

  for (const code of normalized) {
    const couponDoc = await Coupon.findOne({ code });
    const sellerSubtotal = (items || [])
      .filter((i) => String(i.seller || '') === String(couponDoc?.seller || ''))
      .reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 1), 0);
    const result = validateCouponDoc(couponDoc, subtotal, totalItems, {
      eligibleSubtotal: (couponDoc?.kind || 'platform') === 'seller' ? sellerSubtotal : subtotal,
      itemSellerIds
    });
    if (!result.ok) return { ok: false, message: result.message || 'Invalid coupon' };

    if (buyerId && couponDoc.perUserLimit) {
      const userUsed = await countUserCouponUses(buyerId, code);
      if (userUsed >= couponDoc.perUserLimit) {
        return {
          ok: false,
          message: `You can only use this coupon ${couponDoc.perUserLimit} time${couponDoc.perUserLimit === 1 ? '' : 's'}`
        };
      }
    }
    discounts.push({ coupon: couponDoc, discount: result.discount });
  }

  const kinds = discounts.map((d) => d.coupon.kind || 'platform');
  if (kinds.filter((k) => k === 'platform').length > 1) {
    return { ok: false, message: 'Only 1 platform voucher can be used per order' };
  }
  if (kinds.filter((k) => k === 'seller').length > 1) {
    return { ok: false, message: 'Only 1 seller voucher can be used per order' };
  }

  const totalDiscount = Math.min(
    discounts.reduce((sum, d) => sum + Number(d.discount || 0), 0),
    subtotal
  );
  return { ok: true, discounts, totalDiscount };
}

// ─── Extract optional userId from Authorization header ───────────────────────
function extractUserId(req) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    return decoded.id || decoded._id || null;
  } catch {
    return null;
  }
}

// ─── Endpoints ───────────────────────────────────────────────────────────────

exports.validateCoupon = async (req, res) => {
  try {
    // Single code (legacy) or codes[] (Phase 4: 1 platform + 1 seller).
    // Optional items: [{ product, quantity }] — the server loads the
    // products itself so a seller voucher's eligible subtotal is computed
    // from the DB, never from client-supplied prices. This is a preview
    // only; placeOrder re-validates everything at order time.
    const codes = Array.isArray(req.body.codes)
      ? req.body.codes
      : [req.body.code];
    const codeList = [...new Set(codes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))];
    if (!codeList.length) return res.status(400).json({ ok: false, message: 'Coupon code is required' });

    const subtotal = Number(req.body.subtotal || 0);
    const totalItems = Number(req.body.totalItems || 0);
    const userId = req.user?._id || extractUserId(req);

    let items = [];
    let serverSubtotal = subtotal;
    let serverTotalItems = totalItems;
    if (Array.isArray(req.body.items) && req.body.items.length) {
      const Product = require('../models/Product');
      const { effectivePrice } = require('../utils/effectivePrice');
      const priced = await Promise.all(req.body.items.map(async (item) => {
        const product = await Product.findById(item.product).lean();
        if (!product) return null;
        const qty = Math.max(1, Number(item.quantity || 1));
        return { product: product._id, seller: product.seller, price: effectivePrice(product), quantity: qty };
      }));
      items = priced.filter(Boolean);
      serverSubtotal = items.reduce((sum, i) => sum + Number(i.price) * Number(i.quantity), 0);
      serverTotalItems = items.reduce((sum, i) => sum + Number(i.quantity), 0);
    }

    const result = await validateCouponsForOrder({
      codes: codeList, items, subtotal: serverSubtotal, totalItems: serverTotalItems, buyerId: userId
    });
    if (!result.ok) return res.status(400).json({ ok: false, message: result.message });

    // Legacy single-code shape: keep the old response fields so existing
    // clients keep working; add `coupons` + `totalDiscount` for the new
    // multi-voucher flow.
    const first = result.discounts[0];
    const firstDoc = first?.coupon;
    const firstCheck = firstDoc
      ? validateCouponDoc(firstDoc, serverSubtotal, serverTotalItems, {
          eligibleSubtotal: (firstDoc.kind || 'platform') === 'seller'
            ? items.filter((i) => String(i.seller || '') === String(firstDoc.seller || '')).reduce((s, i) => s + Number(i.price) * Number(i.quantity), 0)
            : serverSubtotal,
          itemSellerIds: items.map((i) => String(i.seller || ''))
        })
      : null;

    return res.json({
      ok: true,
      discount: firstCheck?.discount ?? 0,
      totalDiscount: result.totalDiscount,
      finalTotal: Math.max(0, serverSubtotal - result.totalDiscount),
      coupon: firstCheck?.coupon || null,
      coupons: result.discounts.map((d) => ({
        code: d.coupon.code,
        type: d.coupon.type,
        value: d.coupon.value,
        maxDiscount: d.coupon.maxDiscount,
        minOrderAmount: d.coupon.minOrderAmount,
        minItemCount: d.coupon.minItemCount || 0,
        perUserLimit: d.coupon.perUserLimit || null,
        maxUsers: d.coupon.maxUsers || null,
        kind: d.coupon.kind || 'platform',
        seller: d.coupon.seller ? String(d.coupon.seller) : null,
        collectible: Boolean(d.coupon.collectible),
        discount: d.discount
      }))
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: 'Server error' });
  }
};

exports.createCoupon = async (req, res) => {
  try {
    const payload = normalizeCouponPayload(req.body);
    // Admin creates PLATFORM vouchers only — a platform voucher must
    // never carry a seller scope.
    payload.kind = 'platform';
    payload.seller = null;

    if (!payload.code) return res.status(400).json({ message: 'Coupon code is required' });
    if (!['percentage', 'fixed'].includes(payload.type)) {
      return res.status(400).json({ message: 'Coupon type must be percentage or fixed' });
    }
    if (payload.expiresAt && payload.startsAt && new Date(payload.expiresAt) <= new Date(payload.startsAt)) {
      return res.status(400).json({ message: 'Expiry date must be after start date' });
    }

    const exists = await Coupon.findOne({ code: payload.code });
    if (exists) return res.status(400).json({ message: 'Coupon code already exists' });

    const coupon = await Coupon.create(payload);
    res.status(201).json({ message: 'Coupon created', coupon });
  } catch (err) {
    res.status(400).json({ message: err.message || 'Invalid coupon data' });
  }
};

// ── Seller: create a voucher for their OWN products only (Phase 4) ──────────
// kind is forced to 'seller' and seller to the logged-in seller; the code
// must be unique across all vouchers. Sellers cannot create platform
// vouchers and cannot scope a voucher to another seller.
exports.createSellerCoupon = async (req, res) => {
  try {
    const payload = normalizeCouponPayload(req.body);
    payload.kind = 'seller';
    payload.seller = req.user._id;

    if (!payload.code) return res.status(400).json({ message: 'Coupon code is required' });
    if (!['percentage', 'fixed'].includes(payload.type)) {
      return res.status(400).json({ message: 'Coupon type must be percentage or fixed' });
    }
    if (payload.expiresAt && payload.startsAt && new Date(payload.expiresAt) <= new Date(payload.startsAt)) {
      return res.status(400).json({ message: 'Expiry date must be after start date' });
    }

    const exists = await Coupon.findOne({ code: payload.code });
    if (exists) return res.status(400).json({ message: 'Coupon code already exists' });

    const coupon = await Coupon.create(payload);
    res.status(201).json({ message: 'Seller voucher created', coupon });
  } catch (err) {
    res.status(400).json({ message: err.message || 'Invalid coupon data' });
  }
};

// Seller: list only their own vouchers.
exports.listSellerCoupons = async (req, res) => {
  try {
    const coupons = await Coupon.find({ kind: 'seller', seller: req.user._id }).sort({ createdAt: -1 });
    res.json(coupons);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Seller: update/delete only their own vouchers (reuse of the admin
// update/delete logic is deliberately NOT shared: the seller filter is
// part of the query so another seller's voucher can never be touched).
exports.updateSellerCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findOne({ _id: req.params.id, kind: 'seller', seller: req.user._id });
    if (!coupon) return res.status(404).json({ message: 'Voucher not found' });
    const payload = normalizeCouponPayload({ ...coupon.toObject(), ...req.body });
    payload.kind = 'seller';
    payload.seller = req.user._id;
    if (!payload.code) return res.status(400).json({ message: 'Coupon code is required' });
    if (!['percentage', 'fixed'].includes(payload.type)) {
      return res.status(400).json({ message: 'Coupon type must be percentage or fixed' });
    }
    const duplicate = await Coupon.findOne({ code: payload.code, _id: { $ne: coupon._id } });
    if (duplicate) return res.status(400).json({ message: 'Coupon code already exists' });
    Object.assign(coupon, {
      code: payload.code, type: payload.type, value: payload.value,
      minOrderAmount: payload.minOrderAmount, maxDiscount: payload.maxDiscount,
      usageLimit: payload.usageLimit, minItemCount: payload.minItemCount ?? 0,
      perUserLimit: payload.perUserLimit, maxUsers: payload.maxUsers,
      collectible: payload.collectible, isActive: payload.isActive
    });
    if (payload.startsAt) coupon.startsAt = payload.startsAt;
    if (payload.expiresAt) coupon.expiresAt = payload.expiresAt;
    await coupon.save();
    res.json({ message: 'Voucher updated', coupon });
  } catch (err) {
    res.status(400).json({ message: err.message || 'Invalid coupon data' });
  }
};

exports.deleteSellerCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findOneAndDelete({ _id: req.params.id, kind: 'seller', seller: req.user._id });
    if (!coupon) return res.status(404).json({ message: 'Voucher not found' });
    res.json({ message: 'Voucher deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.listCoupons = async (req, res) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 });
    res.json(coupons);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.toggleCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findById(req.params.id);
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });
    coupon.isActive = Boolean(req.body.isActive);
    await coupon.save();
    res.json({ message: 'Coupon status updated', coupon });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.updateCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findById(req.params.id);
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });

    const payload = normalizeCouponPayload({ ...coupon.toObject(), ...req.body });

    if (!payload.code) return res.status(400).json({ message: 'Coupon code is required' });
    if (!['percentage', 'fixed'].includes(payload.type)) {
      return res.status(400).json({ message: 'Coupon type must be percentage or fixed' });
    }
    if (payload.expiresAt && payload.startsAt && new Date(payload.expiresAt) <= new Date(payload.startsAt)) {
      return res.status(400).json({ message: 'Expiry date must be after start date' });
    }

    const duplicate = await Coupon.findOne({ code: payload.code, _id: { $ne: coupon._id } });
    if (duplicate) return res.status(400).json({ message: 'Coupon code already exists' });

    coupon.code = payload.code;
    coupon.type = payload.type;
    coupon.value = payload.value;
    coupon.minOrderAmount = payload.minOrderAmount;
    coupon.maxDiscount = payload.maxDiscount;
    if (payload.startsAt) coupon.startsAt = payload.startsAt;
    if (payload.expiresAt) coupon.expiresAt = payload.expiresAt;
    coupon.usageLimit = payload.usageLimit;
    coupon.minItemCount = payload.minItemCount ?? 0;
    coupon.perUserLimit = payload.perUserLimit;
    coupon.maxUsers = payload.maxUsers;
    coupon.isActive = payload.isActive;
    coupon.collectible = payload.collectible;
    // Admin edits never change a voucher's kind/seller scope: a platform
    // voucher stays platform (seller null); a seller voucher keeps its
    // original seller. Kind changes are not offered in the admin UI.
    if ((coupon.kind || 'platform') === 'platform') coupon.seller = null;
    coupon.isFeatured = payload.isFeatured;
    coupon.featuredTitle = payload.featuredTitle || 'VIP Promo Code';
    coupon.featuredSubtitle = payload.featuredSubtitle || 'Use promo code below at checkout to unlock instant discounts.';

    if (payload.isFeatured) {
      await Coupon.updateMany({ _id: { $ne: coupon._id } }, { $set: { isFeatured: false } });
    }

    await coupon.save();
    res.json({ message: 'Coupon updated', coupon });
  } catch (err) {
    res.status(400).json({ message: err.message || 'Invalid coupon data' });
  }
};

exports.deleteCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findByIdAndDelete(req.params.id);
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });
    res.json({ message: 'Coupon deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * Admin endpoint to toggle or set a coupon as the featured homepage banner promo
 */
exports.setFeaturedCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findById(req.params.id);
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });

    const isFeatured = req.body.isFeatured !== undefined ? Boolean(req.body.isFeatured) : !coupon.isFeatured;

    if (isFeatured) {
      // Unset all other featured coupons so only one is featured at a time
      await Coupon.updateMany({ _id: { $ne: coupon._id } }, { $set: { isFeatured: false } });
    }

    coupon.isFeatured = isFeatured;
    if (req.body.featuredTitle) coupon.featuredTitle = String(req.body.featuredTitle).trim();
    if (req.body.featuredSubtitle) coupon.featuredSubtitle = String(req.body.featuredSubtitle).trim();

    await coupon.save();
    res.json({ message: isFeatured ? 'Coupon set as featured banner promo' : 'Coupon removed from featured banner', coupon });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * Public endpoint — gets the currently featured promo code for the homepage banner.
 * Falls back to the highest value active coupon or a default.
 */
exports.getFeaturedCoupon = async (req, res) => {
  try {
    const now = new Date();

    // 1. Look for explicitly featured active coupon
    let coupon = await Coupon.findOne({
      isFeatured: true,
      isActive: true,
      $or: [{ startsAt: { $exists: false } }, { startsAt: null }, { startsAt: { $lte: now } }],
      $and: [
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gte: now } }] }
      ]
    }).lean();

    // 2. If no featured coupon, pick the latest active coupon
    if (!coupon) {
      coupon = await Coupon.findOne({
        isActive: true,
        $or: [{ startsAt: { $exists: false } }, { startsAt: null }, { startsAt: { $lte: now } }],
        $and: [
          { $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gte: now } }] }
        ]
      }).sort({ value: -1, createdAt: -1 }).lean();
    }

    if (!coupon) {
      return res.json({
        code: 'OPEN100',
        title: 'VIP Promo Code',
        subtitle: 'Use promo code below at checkout to unlock instant discounts.',
        type: 'fixed',
        value: 100,
        minOrderAmount: 0
      });
    }

    return res.json({
      code: coupon.code,
      title: coupon.featuredTitle || 'VIP Promo Code',
      subtitle: coupon.featuredSubtitle || 'Use promo code below at checkout to unlock instant discounts.',
      type: coupon.type,
      value: coupon.value,
      minOrderAmount: coupon.minOrderAmount || 0,
      maxDiscount: coupon.maxDiscount || null
    });
  } catch (err) {
    return res.status(500).json({
      code: 'OPEN100',
      title: 'VIP Promo Code',
      subtitle: 'Use promo code below at checkout to unlock instant discounts.',
      type: 'fixed',
      value: 100
    });
  }
};

/**
 * Public endpoint — safe fields only, no admin data.
 * Returns active, not-yet-expired coupons for the cart eligibility UI.
 */
exports.listPublicCoupons = async (req, res) => {
  try {
    const now = new Date();
    const allCoupons = await Coupon.find({
      $or: [{ isActive: true }, { isActive: { $exists: false } }],
    })
      .select('code type value maxDiscount minOrderAmount minItemCount startsAt expiresAt isActive isFeatured featuredTitle featuredSubtitle kind seller collectible')
      .populate('seller', 'sellerApplication.storeName name')
      .sort({ minOrderAmount: 1 })
      .lean();

    const publicCoupons = allCoupons.filter((c) => {
      const start = c.startsAt ? new Date(c.startsAt) : null;
      const expire = c.expiresAt ? new Date(c.expiresAt) : null;
      if (start && start > now) return false;
      if (expire && expire <= now) return false;
      return true;
    });

    return res.json(publicCoupons);
  } catch (err) {
    return res.status(500).json({ message: 'Server error' });
  }
};

module.exports.validateCouponDoc = validateCouponDoc;
module.exports.validateCouponsForOrder = validateCouponsForOrder;
module.exports.countUserCouponUses = countUserCouponUses;

// ─── Voucher Centre (Phase 4) ────────────────────────────────────────────────

// Public: collectible, currently-live vouchers (platform + seller).
// Optional ?seller=<id> narrows to one seller's vouchers (product page).
exports.listVoucherCentre = async (req, res) => {
  try {
    const now = new Date();
    const filter = {
      collectible: true,
      isActive: true,
      startsAt: { $lte: now },
      expiresAt: { $gte: now }
    };
    if (req.query.seller) filter.seller = req.query.seller;
    if (req.query.kind === 'platform' || req.query.kind === 'seller') filter.kind = req.query.kind;
    const vouchers = await Coupon.find(filter)
      .select('code type value maxDiscount minOrderAmount minItemCount startsAt expiresAt kind seller collectible usageLimit usedCount')
      .populate('seller', 'sellerApplication.storeName name')
      .sort({ kind: 1, value: -1 })
      .lean();
    const open = vouchers.filter((v) => v.usageLimit == null || (v.usedCount || 0) < v.usageLimit);
    res.json(open);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Buyer collects a voucher into My Vouchers. Collecting is not redeeming:
// usage limits are still enforced at order time.
exports.collectVoucher = async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    const coupon = await Coupon.findOne({ code });
    if (!coupon) return res.status(404).json({ message: 'Voucher not found' });
    if (!coupon.collectible) return res.status(400).json({ message: 'This voucher cannot be collected — type its code at checkout instead' });
    if (!coupon.isActive) return res.status(400).json({ message: 'Voucher is not active' });
    const now = new Date();
    if (now < coupon.startsAt || now > coupon.expiresAt) {
      return res.status(400).json({ message: 'Voucher is not currently valid' });
    }
    const existing = await VoucherCollection.findOne({ user: req.user._id, coupon: coupon._id });
    if (existing) return res.json({ message: 'Voucher already in your collection', alreadyCollected: true });
    await VoucherCollection.create({ user: req.user._id, coupon: coupon._id });
    res.status(201).json({ message: 'Voucher collected', code: coupon.code });
  } catch (err) {
    if (err?.code === 11000) return res.json({ message: 'Voucher already in your collection', alreadyCollected: true });
    res.status(500).json({ message: 'Server error' });
  }
};

// Buyer: their collected vouchers, with live validity + remaining uses.
exports.listMyVouchers = async (req, res) => {
  try {
    const now = new Date();
    const collected = await VoucherCollection.find({ user: req.user._id })
      .populate({
        path: 'coupon',
        select: 'code type value maxDiscount minOrderAmount minItemCount startsAt expiresAt kind seller collectible isActive usageLimit usedCount perUserLimit',
        populate: { path: 'seller', select: 'sellerApplication.storeName name' }
      })
      .sort({ collectedAt: -1 })
      .lean();
    const result = await Promise.all(collected.map(async (row) => {
      const c = row.coupon;
      if (!c) return null;
      const usedByMe = await countUserCouponUses(req.user._id, c.code);
      const expired = now > new Date(c.expiresAt) || now < new Date(c.startsAt);
      const exhausted = c.usageLimit != null && (c.usedCount || 0) >= c.usageLimit;
      const perUserDone = c.perUserLimit != null && usedByMe >= c.perUserLimit;
      return {
        ...c,
        collectedAt: row.collectedAt,
        usedByMe,
        status: !c.isActive ? 'inactive' : expired ? 'expired' : exhausted ? 'fully-redeemed' : perUserDone ? 'usage-limit-reached' : 'valid'
      };
    }));
    res.json(result.filter(Boolean));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};
