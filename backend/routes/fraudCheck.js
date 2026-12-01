// Fraud-check tool route: admin / seller only.
// POST /api/fraud-check { phone } — runs the same check as placeOrder
// (internal OpenBazar history first, courier APIs only if keys are
// configured) WITHOUT creating an order. The result is never shown to
// buyers: this router is mounted behind authenticate + authorize(['admin',
// 'seller']) only. There is no buyer-facing fraud-check endpoint.
const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { runFraudCheck, fallbackFraudCheck, normalizeBdMobile } = require('../services/fraudCheck');

const router = express.Router();

router.post('/', authenticate, authorize(['admin', 'seller']), async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    if (!phone) {
      return res.status(400).json({ message: 'Phone number is required' });
    }
    if (!normalizeBdMobile(phone)) {
      return res.status(400).json({
        message: 'Please enter a valid Bangladesh mobile number (01XXXXXXXXX, +8801XXXXXXXXX or 8801XXXXXXXXX).'
      });
    }

    // runFraudCheck never throws; the fallback is belt-and-braces so a
    // service failure still returns a usable internal-only result.
    let fraudCheck;
    try {
      fraudCheck = await runFraudCheck(phone);
    } catch {
      fraudCheck = fallbackFraudCheck(phone);
    }

    res.json({ fraudCheck });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
