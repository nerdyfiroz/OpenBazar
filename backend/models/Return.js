// Return / Refund Schema — Phase 3 (returns & refunds)
//
// One return per order while a return is open (see returnController.js):
// a new request is rejected while another return for the same order is
// requested / approved / received / refunded; only a rejected return frees
// the slot for a fresh request.
//
// Return window is 7 DAYS from delivery (see terms.jsx §7 "Returns &
// Refunds"). The window is enforced in the controller from the order's
// delivered statusHistory entry — Order has no deliveredAt field.
// Do NOT change the window to 14 days without a product decision.
const mongoose = require('mongoose');

const RETURN_REASONS = ['damaged', 'defective', 'wrong-item', 'not-as-described', 'change-of-mind', 'other'];
const RETURN_STATUSES = ['requested', 'approved', 'rejected', 'received', 'refunded'];
const REFUND_METHODS = ['bKash', 'Nagad', 'bank', 'gateway'];
const REFUND_STATUSES = ['pending', 'recorded', 'failed'];

const ReturnItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  qty: { type: Number, required: true, min: 1 },
  // Reason is per-return (field `reason` below); kept per item only as a
  // snapshot of the product name/price at request time for the refund total.
  name: { type: String, default: '' },
  price: { type: Number, default: 0 }
}, { _id: false });

const ReturnSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
  // Logged-in buyer, or null for a guest return. Guest contact is stored
  // on the return itself so a guest request is traceable without an account.
  buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  guestContact: {
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' }
  },
  // Seller of the returned items. A return is per-order for now, so for a
  // multi-seller order this is the seller of the first returned item; the
  // seller list endpoint additionally matches any order containing the
  // seller's products, so every involved seller sees the request.
  seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  items: { type: [ReturnItemSchema], required: true, validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one item is required'] },
  reason: { type: String, enum: RETURN_REASONS, required: true },
  condition: { type: String, default: '' },
  photos: [{ type: String }],
  status: { type: String, enum: RETURN_STATUSES, default: 'requested' },
  requestedAt: { type: Date, default: Date.now },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decidedAt: { type: Date, default: null },
  rejectReason: { type: String, default: '' },
  // Refund: recorded by ADMIN ONLY, after the return is approved, and only
  // once a real refund record (method + amount + transactionRef) exists.
  // The return status becomes 'refunded' only when this record is saved.
  // For gateway-paid orders the gateway refund itself must be done in the
  // gateway dashboard / via the SSLCommerz refund API when configured —
  // this record is proof of a manual refund, never an auto-paid marker.
  refund: {
    method: { type: String, enum: REFUND_METHODS, default: null },
    amount: { type: Number, default: null },
    status: { type: String, enum: REFUND_STATUSES, default: 'pending' },
    transactionRef: { type: String, default: '' },
    recordedAt: { type: Date, default: null },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  }
}, { timestamps: true });

module.exports = mongoose.model('Return', ReturnSchema);
module.exports.RETURN_REASONS = RETURN_REASONS;
module.exports.RETURN_STATUSES = RETURN_STATUSES;
module.exports.REFUND_METHODS = REFUND_METHODS;
