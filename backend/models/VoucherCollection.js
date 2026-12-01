// VoucherCollection: a buyer "collecting" a collectible voucher.
// Collecting is NOT redeeming — it only saves the voucher to the
// buyer's My Vouchers list so they can apply it at checkout. Usage
// limits are still enforced at order time (see couponController).
const mongoose = require('mongoose');

const VoucherCollectionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  coupon: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true },
  collectedAt: { type: Date, default: Date.now }
});

// One collection per buyer per voucher.
VoucherCollectionSchema.index({ user: 1, coupon: 1 }, { unique: true });

module.exports = mongoose.model('VoucherCollection', VoucherCollectionSchema);
