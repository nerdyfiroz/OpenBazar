// Order Schema: Multi-vendor, manual payment
// Upgrade: Add delivery info, courier API, payment API, order status history, etc.
const mongoose = require('mongoose');

const OrderStatusHistorySchema = new mongoose.Schema({
  status: { type: String, required: true },
  note: { type: String, default: '' },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  changedAt: { type: Date, default: Date.now }
}, { _id: true });

const OrderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  guestCustomer: {
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' }
  },
  shippingAddress: {
    division: { type: String, default: '' },
    district: { type: String, default: '' },
    upazila: { type: String, default: '' },
    ward: { type: String, default: '' },
    area: { type: String, default: '' },
    fullAddress: { type: String, default: '' }
  },
  products: [
    {
      product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
      quantity: Number,
      selectedWeight: { type: String, default: '' },
      seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      price: Number
    }
  ],
  subtotal: { type: Number, default: 0 },
  discountTotal: { type: Number, default: 0 },
  deliveryCharge: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  appliedCoupon: {
    code: String,
    discountAmount: { type: Number, default: 0 }
  },
  // Phase 4 - up to 1 platform + 1 seller voucher per order. appliedCoupon
  // (above) is kept as the first/primary voucher for backward compat
  // with older clients and the legacy per-user coupon counts.
  appliedCoupons: [{
    code: String,
    kind: { type: String, enum: ['platform', 'seller'], default: 'platform' },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    discountAmount: { type: Number, default: 0 }
  }],
  // Phase 4 - OpenBazar Coins redeemed on this order (100 points = 1 Taka).
  // Restored (pointsRestored) when the order is cancelled/refunded.
  pointsRedeemed: {
    points: { type: Number, default: 0, min: 0 },
    amountTaka: { type: Number, default: 0, min: 0 }
  },
  pointsRestored: { type: Boolean, default: false },
  // Phase 4 - points earned on this order, credited ONLY when the order
  // is delivered AND paid (see utils/points.js creditPointsForOrder).
  pointsEarned: {
    points: { type: Number, default: 0, min: 0 },
    creditedAt: { type: Date, default: null }
  },
  paymentMethod: { type: String, enum: ['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'SSLCommerz'], default: 'COD' },
  paymentInfo: {
    transactionId: String,
    screenshot: String, // URL or path
    provider: String,
    paymentReference: String,
    paymentStatus: { type: String, enum: ['pending', 'verified', 'failed', 'manual-verification'], default: 'pending' }
  },
  // Admin manual payment confirmation (POST /api/orders/admin/:id/confirm-payment).
  // The ONLY admin path that marks an order paid outside the provider webhook:
  // an admin checks the buyer's claimed transaction against the order and
  // confirms it by hand. updateOrderStatusAdmin still rejects status 'paid'.
  paymentConfirmation: {
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },
    transactionId: { type: String, default: '' },
    amount: { type: Number, default: null },
    note: { type: String, default: '' }
  },
  status: {
    type: String,
    // 'returned' is set ONLY by the returns flow (returnController.approveReturn)
    // when a whole delivered order is returned; it is not a reachable
    // transition in orderController.STATUS_TRANSITIONS.
    enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'paid', 'returned'],
    default: 'pending'
  },
  statusHistory: [OrderStatusHistorySchema],
  isPaid: { type: Boolean, default: false },
  commission: Number,
  // Fraud / delivery-success check (see services/fraudCheck.js). Flag only:
  // a low score never blocks or cancels an order. Visible ONLY to admin and
  // sellers - stripped server-side from every buyer-facing response.
  // perCourier groups INTERNAL history by tracking.courierService; Order has
  // no dedicated courier field, so it is [] when no past order was ever
  // assigned a courier. Risk: no history = 'no-history' (NOT high).
  fraudCheck: {
    phone: { type: String, default: '' },
    totalOrders: { type: Number, default: 0 },
    delivered: { type: Number, default: 0 },
    cancelled: { type: Number, default: 0 },
    successRate: { type: Number, default: null },
    risk: {
      type: String,
      enum: ['low', 'medium', 'high', 'no-history'],
      default: 'no-history'
    },
    perCourier: [{
      courier: { type: String, default: '' },
      orders: { type: Number, default: 0 },
      delivered: { type: Number, default: 0 },
      cancelled: { type: Number, default: 0 },
      successRate: { type: Number, default: null }
    }],
    source: { type: String, default: 'internal-only' },
    checkedAt: { type: Date, default: null }
  },
  // Courier tracking — set by admin or seller after shipping
  tracking: {
    courierService: { type: String, default: '' },  // e.g. "Pathao", "Steadfast", "RedX"
    trackingId: { type: String, default: '' },       // Parcel/waybill ID
    trackingUrl: { type: String, default: '' }       // Optional direct tracking link
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Order', OrderSchema);
