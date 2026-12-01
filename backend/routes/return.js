// Return / refund routes — Phase 3.
// POST is open to guests (order id + phone on the order, like the guest
// review check); every other route needs a JWT. Reads are rate-limited
// per IP; creation and decisions are tighter, like the contact form.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, param, validationResult } = require('express-validator');
const { authenticate, optionalAuthenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/returnController');
const { RETURN_REASONS, REFUND_METHODS } = require('../models/Return');

const router = express.Router();

const rateLimitHandler = (message) => (req, res) => {
  res.status(429).json({ message });
};

// 10 return requests per 15 minutes per IP — enough for a real buyer
// retrying a failed submit, tight enough to stop request spam.
const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler('Too many return requests. Please try again later.')
});

// 30 approve / reject / refund decisions per 15 minutes per IP.
const decisionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler('Too many requests. Please try again later.')
});

// 60 return reads per minute per IP.
const readLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler('Too many requests. Please try again later.')
});

const handleValidation = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
  }
  return next();
};

const idParam = (name) => param(name).isMongoId().withMessage(`${name} must be a valid id`);

const createValidation = [
  body('orderId').isMongoId().withMessage('orderId must be a valid order id'),
  body('items').isArray({ min: 1 }).withMessage('Select at least one item to return'),
  body('items.*.product').isMongoId().withMessage('Each returned item needs a valid product id'),
  body('items.*.qty').isInt({ min: 1, max: 999 }).withMessage('Each returned quantity must be at least 1'),
  body('reason').isIn(RETURN_REASONS).withMessage(`Reason must be one of: ${RETURN_REASONS.join(', ')}`),
  body('condition').optional().trim().isLength({ max: 500 }).withMessage('Condition must be at most 500 characters'),
  body('photos').optional().isArray({ max: 5 }).withMessage('At most 5 photos'),
  body('photos.*').optional().trim().isLength({ max: 500 }).withMessage('Each photo link must be at most 500 characters'),
  body('phone').optional().trim().isLength({ max: 20 }).withMessage('Phone must be at most 20 characters'),
  body('email').optional().trim().isEmail().withMessage('Email must be a valid email address')
];

const rejectValidation = [
  body('rejectReason').trim().notEmpty().withMessage('A reason is required to reject a return')
    .isLength({ max: 500 }).withMessage('Reject reason must be at most 500 characters')
];

const refundValidation = [
  body('method').isIn(REFUND_METHODS).withMessage(`Refund method must be one of: ${REFUND_METHODS.join(', ')}`),
  body('amount').isFloat({ gt: 0 }).withMessage('Refund amount must be greater than 0'),
  body('transactionRef').trim().notEmpty().withMessage('Transaction reference is required to record a refund')
    .isLength({ max: 100 }).withMessage('Transaction reference must be at most 100 characters')
];

// Create: logged-in buyer or guest (order id + phone on the order).
router.post('/', optionalAuthenticate, createLimiter, createValidation, handleValidation, ctrl.createReturn);

// Buyer / seller / admin lists. NOTE: /order/:orderId must come before /:id.
router.get('/my', readLimiter, authenticate, authorize(['user', 'admin']), ctrl.getMyReturns);
router.get('/seller', readLimiter, authenticate, authorize(['seller', 'admin']), ctrl.getSellerReturns);
router.get('/admin/all', readLimiter, authenticate, authorize(['admin']), ctrl.getAdminReturns);
router.get('/order/:orderId', readLimiter, optionalAuthenticate, idParam('orderId'), handleValidation, ctrl.getReturnsForOrder);
router.get('/:id', readLimiter, optionalAuthenticate, idParam('id'), handleValidation, ctrl.getReturnById);

// Decisions: seller of the order or admin. Refund is admin only.
router.put('/:id/approve', decisionLimiter, authenticate, authorize(['seller', 'admin']), idParam('id'), handleValidation, ctrl.approveReturn);
router.put('/:id/reject', decisionLimiter, authenticate, authorize(['seller', 'admin']), idParam('id'), handleValidation, rejectValidation, ctrl.rejectReturn);
router.put('/:id/refund', decisionLimiter, authenticate, authorize(['admin']), idParam('id'), handleValidation, refundValidation, ctrl.recordRefund);

module.exports = router;
