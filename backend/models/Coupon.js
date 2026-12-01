const mongoose = require('mongoose');

const CouponSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  type: { type: String, enum: ['percentage', 'fixed'], required: true },
  value: { type: Number, required: true, min: 0 },
  // Phase 4 — voucher kind. 'platform' vouchers are created by admin and
  // apply to the whole order; 'seller' vouchers are created by a seller
  // and apply ONLY to that seller's items in the order. At most one of
  // each kind can be applied per order (see couponController).
  kind: { type: String, enum: ['platform', 'seller'], default: 'platform' },
  // Seller who owns this voucher. Null for platform vouchers. A seller
  // voucher's seller must match the seller of the items it discounts.
  seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  // Collectible vouchers appear in the Voucher Centre and can be saved
  // to a buyer's My Vouchers. Non-collectible vouchers still work when
  // the buyer types the code at checkout.
  collectible: { type: Boolean, default: false },
  minOrderAmount: { type: Number, default: 0, min: 0 },
  maxDiscount: { type: Number, default: null, min: 0 },
  // Optional: if not provided, defaults to immediately active / no expiry
  startsAt: { type: Date, default: () => new Date() },
  expiresAt: { type: Date, default: () => new Date('2099-12-31T23:59:59Z') },
  // Total redemption limit across all users (null = unlimited)
  usageLimit: { type: Number, default: null, min: 1 },
  usedCount: { type: Number, default: 0, min: 0 },
  // Minimum cart items required (0 = no restriction, 4 = needs >= 4 items)
  minItemCount: { type: Number, default: 0, min: 0 },
  // Max times a single user can redeem this coupon (null = unlimited)
  perUserLimit: { type: Number, default: null, min: 1 },
  // Max distinct users who can redeem this coupon (null = unlimited)
  maxUsers: { type: Number, default: null, min: 1 },
  // Auto-tracked: number of distinct users who have used this coupon
  usersUsedCount: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
  isFeatured: { type: Boolean, default: false },
  featuredTitle: { type: String, default: 'VIP Promo Code' },
  featuredSubtitle: { type: String, default: 'Use promo code below at checkout to unlock instant discounts.' },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Coupon', CouponSchema);
