// PointLedger: every OpenBazar Coins movement, one row per event.
// Points are NEVER cash and NEVER transferable. They expire 12 months
// after they are earned — expiresAt is recorded on each earn entry and
// expired points are excluded from the balance (see utils/points.js).
//   type 'earn'   — credited when an order is delivered AND paid.
//   type 'redeem' — spent at checkout (100 points = ৳1).
//   type 'refund' — points returned when an order is cancelled/refunded.
//   type 'expire' — bookkeeping row when expired points are swept.
const mongoose = require('mongoose');

const PointLedgerSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
  type: { type: String, enum: ['earn', 'redeem', 'refund', 'expire'], required: true },
  // Positive for earn/refund, negative for redeem/expire.
  points: { type: Number, required: true },
  // Taka value of a redeem (points / redeem rate). 0 for earn/refund.
  amountTaka: { type: Number, default: 0, min: 0 },
  // Earn entries expire 12 months after credit; redeem/refund rows do not.
  expiresAt: { type: Date, default: null },
  note: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

PointLedgerSchema.index({ user: 1, createdAt: -1 });
PointLedgerSchema.index({ order: 1, type: 1 });

module.exports = mongoose.model('PointLedger', PointLedgerSchema);
