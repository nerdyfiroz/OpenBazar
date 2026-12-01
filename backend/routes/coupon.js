const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/couponController');

const router = express.Router();

router.post('/validate', ctrl.validateCoupon);

// Public: get featured promo code for homepage banner
router.get('/featured', ctrl.getFeaturedCoupon);

// Public: list active coupons for cart eligibility UI (safe fields only)
router.get('/public', ctrl.listPublicCoupons);

// Phase 4 — Voucher Centre (collectible vouchers, platform + seller)
router.get('/voucher-centre', ctrl.listVoucherCentre);

// Phase 4 — buyer collects / lists their vouchers (auth required)
router.post('/:code/collect', authenticate, authorize(['user', 'seller', 'admin']), ctrl.collectVoucher);
router.get('/my-vouchers', authenticate, authorize(['user', 'seller', 'admin']), ctrl.listMyVouchers);

// Phase 4 — sellers create vouchers for their own products only
router.get('/seller/mine', authenticate, authorize(['seller']), ctrl.listSellerCoupons);
router.post('/seller', authenticate, authorize(['seller']), ctrl.createSellerCoupon);
router.put('/seller/:id', authenticate, authorize(['seller']), ctrl.updateSellerCoupon);
router.delete('/seller/:id', authenticate, authorize(['seller']), ctrl.deleteSellerCoupon);

router.get('/admin/all', authenticate, authorize(['admin']), ctrl.listCoupons);
router.post('/admin', authenticate, authorize(['admin']), ctrl.createCoupon);
router.put('/admin/:id', authenticate, authorize(['admin']), ctrl.updateCoupon);
router.put('/admin/:id/status', authenticate, authorize(['admin']), ctrl.toggleCoupon);
router.put('/admin/:id/feature', authenticate, authorize(['admin']), ctrl.setFeaturedCoupon);
router.delete('/admin/:id', authenticate, authorize(['admin']), ctrl.deleteCoupon);

module.exports = router;
