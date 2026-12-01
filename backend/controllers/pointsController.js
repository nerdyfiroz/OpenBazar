// OpenBazar Coins — balance, ledger history, and admin rate settings.
// Points are never cash and never transferable; they expire 12 months
// after they are earned. See utils/points.js for the rules.
const PointLedger = require('../models/PointLedger');
const User = require('../models/User');
const SystemSetting = require('../models/SystemSetting');
const { getPointsSettings, getSpendableBalance, sweepExpiredPoints } = require('../utils/points');

// GET /api/points/balance — logged-in buyer: spendable balance + rates.
exports.getBalance = async (req, res) => {
  try {
    // Lazy sweep first so the balance shown is the balance that can
    // actually be spent (expired points never count).
    await sweepExpiredPoints(req.user._id);
    const [balance, settings] = await Promise.all([
      getSpendableBalance(req.user._id),
      getPointsSettings()
    ]);
    res.json({
      balance,
      earnRate: settings.earnRate,
      redeemRate: settings.redeemRate,
      expiryMonths: settings.expiryMonths,
      // Plain-language rates, shown verbatim in the UI:
      earnText: `Earn ${settings.earnRate} point${settings.earnRate === 1 ? '' : 's'} per ৳1 spent on delivered & paid orders`,
      redeemText: `${settings.redeemRate} points = ৳1 at checkout`,
      expiryText: `Points expire after ${settings.expiryMonths} months and are never cash or transferable`
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/points/ledger — paged history for the logged-in buyer.
exports.getLedger = async (req, res) => {
  try {
    const page = Math.max(Number(req.query.page || 1), 1);
    const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 100);
    const [entries, total] = await Promise.all([
      PointLedger.find({ user: req.user._id })
        .populate('order', '_id status total createdAt')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      PointLedger.countDocuments({ user: req.user._id })
    ]);
    res.json({ entries, total, page, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/points/settings — public rates (used by checkout copy).
exports.getSettings = async (req, res) => {
  try {
    const settings = await getPointsSettings();
    res.json(settings);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/points/admin/settings — admin sets earn/redeem rates.
exports.updateSettings = async (req, res) => {
  try {
    const earnRate = Number(req.body.earnRate);
    const redeemRate = Number(req.body.redeemRate);
    const expiryMonths = Number(req.body.expiryMonths);
    if (earnRate !== undefined && (!Number.isFinite(earnRate) || earnRate <= 0)) {
      return res.status(400).json({ message: 'earnRate must be a number above 0' });
    }
    if (redeemRate !== undefined && (!Number.isFinite(redeemRate) || redeemRate <= 0)) {
      return res.status(400).json({ message: 'redeemRate must be a number above 0' });
    }
    if (expiryMonths !== undefined && (!Number.isFinite(expiryMonths) || expiryMonths <= 0)) {
      return res.status(400).json({ message: 'expiryMonths must be a number above 0' });
    }
    const updates = [];
    if (Number.isFinite(earnRate)) {
      updates.push(SystemSetting.findOneAndUpdate(
        { key: 'pointsEarnRate' },
        { valueNumber: earnRate, updatedAt: new Date() },
        { upsert: true, new: true }));
    }
    if (Number.isFinite(redeemRate)) {
      updates.push(SystemSetting.findOneAndUpdate(
        { key: 'pointsRedeemRate' },
        { valueNumber: redeemRate, updatedAt: new Date() },
        { upsert: true, new: true }));
    }
    if (Number.isFinite(expiryMonths)) {
      updates.push(SystemSetting.findOneAndUpdate(
        { key: 'pointsExpiryMonths' },
        { valueNumber: expiryMonths, updatedAt: new Date() },
        { upsert: true, new: true }));
    }
    await Promise.all(updates);
    const settings = await getPointsSettings();
    res.json({ message: 'Points settings updated', settings });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};
