// Order routes: user, seller, admin
const express = require('express');
const { authenticate, optionalAuthenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/orderController');
const Order = require('../models/Order');
const { verifyOrderAccessToken } = require('../utils/signature');

const router = express.Router();

// GET /orders/track/:id — the order is never public by ID. The access check
// lives here (not in orderController.getOrderById, owned by Worker A):
// - Authenticated: only the order owner, a seller of an item in it, or an admin.
// - Unauthenticated: only with a valid per-order access token (?token=), i.e.
//   HMAC-SHA256 of "<orderId>.<phone on the order>" keyed by JWT_SECRET,
//   issued to the buyer at order creation (see utils/signature.js).
//   A valid token proves knowledge of the phone on the order.
// Unauthenticated callers without a valid token get 401, never the order;
// authenticated callers who are not a party get 403.
async function requireOrderAccess(req, res, next) {
  try {
    const order = await Order.findById(req.params.id).select('user guestCustomer products');
    if (!order) return res.status(404).json({ message: 'Order not found' });

    if (req.user) {
      const isOwner = order.user && String(order.user) === String(req.user._id);
      const isAdmin = req.user.role === 'admin';
      const isSeller = (order.products || []).some((p) => String(p.seller) === String(req.user._id));
      if (isOwner || isAdmin || isSeller) return next();
      return res.status(403).json({ message: 'You do not have permission to view this order' });
    }

    const token = String(req.query.token || '');
    const phone = order.guestCustomer?.phone || '';
    if (token && verifyOrderAccessToken({ orderId: order._id, phone, token })) return next();
    return res.status(401).json({ message: 'Access token required to view this order' });
  } catch (err) {
    if (err?.name === 'CastError') return res.status(404).json({ message: 'Order not found' });
    return res.status(500).json({ message: 'Server error' });
  }
}

// User
router.post('/', optionalAuthenticate, ctrl.placeOrder);
router.get('/my', authenticate, authorize(['user']), ctrl.getMyOrders);
router.get('/track/:id', optionalAuthenticate, requireOrderAccess, ctrl.getOrderById);
router.put('/my/:id/cancel', authenticate, authorize(['user']), ctrl.cancelOrder); // Buyer cancel

// Seller
router.get('/seller', authenticate, authorize(['seller', 'admin']), ctrl.getSellerOrders);
router.put('/seller/:id/status', authenticate, authorize(['seller', 'admin']), ctrl.updateOrderStatusSeller);
router.put('/seller/:id/tracking', authenticate, authorize(['seller', 'admin']), ctrl.updateTracking);
// Assign a courier + waybill (manual, or booked via the courier API when
// COURIER_API_ENABLED + keys are configured — see services/courier.js).
router.put('/seller/:id/courier', authenticate, authorize(['seller', 'admin']), ctrl.updateCourier);
// Fraud re-check (admin, or the seller who owns this order). Re-runs
// runFraudCheck for the order's buyer phone and stores the result.
router.post('/:id/fraud-check', authenticate, authorize(['seller', 'admin']), ctrl.recheckFraudCheck);

// Admin
router.get('/admin/all', authenticate, authorize(['admin']), ctrl.getAllOrdersAdmin);
router.put('/admin/:id/status', authenticate, authorize(['admin']), ctrl.updateOrderStatusAdmin);
// Manual payment confirmation — the ONLY admin path to set an order paid
// outside the provider webhook. updateOrderStatusAdmin still rejects 'paid'.
router.post('/admin/:id/confirm-payment', authenticate, authorize(['admin']), ctrl.confirmPaymentAdmin);
router.put('/admin/:id/tracking', authenticate, authorize(['admin']), ctrl.updateTracking);
router.put('/admin/:id/courier', authenticate, authorize(['admin']), ctrl.updateCourier);

module.exports = router;
