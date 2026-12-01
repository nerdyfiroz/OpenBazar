// Payout Schema — Phase 3 (revived).
// Payouts are MANUAL RECORDS ONLY. No money moves through OpenBazar here:
// an admin pays the seller outside the system (bKash / bank transfer) and
// then records the payout here with the transaction reference, so the
// seller can see what was paid, for which orders, and what is still pending.
// Amounts are always computed server-side from the covered orders'
// seller line items minus commission — never trusted from the client.
const mongoose = require('mongoose');

const PayoutSchema = new mongoose.Schema({
  seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  // Orders this payout covers. An order may appear in at most one
  // non-failed payout (enforced in payoutController.createPayout).
  orders: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true }],
  grossAmount: { type: Number, required: true, default: 0 },
  commissionAmount: { type: Number, required: true, default: 0 },
  netAmount: { type: Number, required: true, default: 0 },
  // Commission percent applied when this payout was created (snapshot —
  // the live rate may change later, but a recorded payout never changes).
  commissionRate: { type: Number, default: 0 },
  method: { type: String, enum: ['bKash', 'bank'], required: true },
  transactionRef: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'paid', 'failed'], default: 'pending', index: true },
  requestedAt: { type: Date, default: Date.now },
  paidAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  notes: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('Payout', PayoutSchema);
