// Payout routes — Phase 3.
// Payouts are MANUAL RECORDS ONLY: the admin pays the seller outside the
// system (bKash / bank transfer) and records it here. No money moves
// through OpenBazar, and no real payment integration is built here.
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, param, validationResult } = require('express-validator');
const { authenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/payoutController');

const router = express.Router();

const rateLimitHandler = (message) => (req, res) => {
  res.status(429).json({ message });
};

// 60 payout reads per minute per IP.
const readLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler('Too many requests. Please try again later.')
});

// 30 payout writes per 15 minutes per IP.
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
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
  body('seller').isMongoId().withMessage('seller must be a valid id'),
  body('orderIds').isArray({ min: 1 }).withMessage('Select at least one order to cover'),
  body('orderIds.*').isMongoId().withMessage('Every order id must be valid'),
  body('method').isIn(['bKash', 'bank']).withMessage('Method must be bKash or bank'),
  body('transactionRef').optional().trim().isLength({ max: 100 }).withMessage('Transaction reference must be at most 100 characters'),
  body('notes').optional().trim().isLength({ max: 500 }).withMessage('Notes must be at most 500 characters')
];

const markPaidValidation = [
  body('transactionRef').trim().notEmpty().withMessage('Transaction reference is required to mark a payout paid')
    .isLength({ max: 100 }).withMessage('Transaction reference must be at most 100 characters'),
  body('notes').optional().trim().isLength({ max: 500 }).withMessage('Notes must be at most 500 characters')
];

const commissionValidation = [
  body('commissionRate').isFloat({ min: 0, max: 100 }).withMessage('Commission rate must be a percent between 0 and 100')
];

// Seller: own payouts + pending balance.
router.get('/seller', readLimiter, authenticate, authorize(['seller']), ctrl.getSellerPayouts);

// Admin: all payouts + every seller's pending balance.
router.get('/admin/all', readLimiter, authenticate, authorize(['admin']), ctrl.getAdminPayouts);

// Admin: commission rate (default 0% until set — no rate is invented).
router.get('/admin/commission', readLimiter, authenticate, authorize(['admin']), ctrl.getCommission);
router.put('/admin/commission', writeLimiter, authenticate, authorize(['admin']), commissionValidation, handleValidation, ctrl.setCommission);

// Admin: record a payout already paid outside the system.
router.post('/admin', writeLimiter, authenticate, authorize(['admin']), createValidation, handleValidation, ctrl.createPayout);

// Admin: mark a recorded payout as paid (transaction ref + date).
router.put('/:id/paid', writeLimiter, authenticate, authorize(['admin']), idParam('id'), markPaidValidation, handleValidation, ctrl.markPayoutPaid);

module.exports = router;
