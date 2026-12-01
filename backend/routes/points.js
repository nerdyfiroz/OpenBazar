const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/pointsController');

const router = express.Router();

// Public rates (checkout copy)
router.get('/settings', ctrl.getSettings);

// Buyer
router.get('/balance', authenticate, ctrl.getBalance);
router.get('/ledger', authenticate, ctrl.getLedger);

// Admin
router.put('/admin/settings', authenticate, authorize(['admin']), ctrl.updateSettings);

module.exports = router;
