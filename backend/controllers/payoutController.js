// Payout Controller — Phase 3.
// Payouts are MANUAL RECORDS ONLY. No money moves through OpenBazar:
// an admin pays the seller outside the system (bKash / bank transfer)
// and records it here with the transaction reference. Amounts are always
// computed server-side from the covered orders' seller line items minus
// commission — never trusted from the client.
const mongoose = require('mongoose');
const Payout = require('../models/Payout');
const Order = require('../models/Order');
const User = require('../models/User');
const {
  getCommissionRate,
  setCommissionRate,
  sellerOrderGross,
  splitAmounts,
  isPayoutEligibleOrder,
  computePendingBalance
} = require('../utils/payoutMath');

const payoutDTO = (p) => {
  const obj = typeof p.toObject === 'function' ? p.toObject() : { ...p };
  return obj;
};

// GET /api/payouts/seller — own payouts + pending balance + per-order split.
exports.getSellerPayouts = async (req, res) => {
  try {
    const rate = await getCommissionRate();
    const balance = await computePendingBalance(req.user._id, rate);
    const payouts = await Payout.find({ seller: req.user._id })
      .populate('orders', '_id status isPaid total createdAt')
      .sort({ createdAt: -1 });
    res.json({
      commissionRate: rate,
      pendingBalance: balance.pendingBalance,
      grossEarnings: balance.gross,
      commissionTotal: balance.commission,
      netEarnings: balance.net,
      paidOut: balance.paidOut,
      eligibleOrders: balance.eligibleOrders,
      payouts: payouts.map(payoutDTO)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/payouts/admin/all — every payout + every seller's pending balance.
exports.getAdminPayouts = async (req, res) => {
  try {
    const rate = await getCommissionRate();
    const payouts = await Payout.find()
      .populate('seller', 'name email sellerApplication.storeName')
      .populate('orders', '_id status isPaid total createdAt')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 });

    const sellers = await User.find({ role: 'seller' })
      .select('_id name email sellerApplication.storeName')
      .sort({ name: 1 });
    const pendingBalances = [];
    for (const seller of sellers) {
      const balance = await computePendingBalance(seller._id, rate);
      if (balance.gross <= 0 && balance.paidOut <= 0) continue;
      pendingBalances.push({
        seller: {
          _id: seller._id,
          name: seller.name,
          email: seller.email,
          storeName: seller.sellerApplication?.storeName || ''
        },
        grossEarnings: balance.gross,
        commissionTotal: balance.commission,
        netEarnings: balance.net,
        paidOut: balance.paidOut,
        pendingBalance: balance.pendingBalance,
        eligibleOrders: balance.eligibleOrders
      });
    }

    res.json({ commissionRate: rate, payouts: payouts.map(payoutDTO), pendingBalances });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/payouts/admin — admin only. Record a payout the admin has
// already paid outside the system. Amounts are computed server-side from
// the named orders; any amounts sent by the client are ignored.
exports.createPayout = async (req, res) => {
  try {
    const { seller, orderIds, method, transactionRef, notes } = req.body;

    if (!seller || !mongoose.Types.ObjectId.isValid(seller)) {
      return res.status(400).json({ message: 'A valid seller id is required' });
    }
    if (!Array.isArray(orderIds) || !orderIds.length) {
      return res.status(400).json({ message: 'Select at least one order to cover' });
    }
    if (!['bKash', 'bank'].includes(method)) {
      return res.status(400).json({ message: 'Method must be bKash or bank' });
    }

    const sellerUser = await User.findById(seller);
    if (!sellerUser || sellerUser.role !== 'seller') {
      return res.status(400).json({ message: 'Target user is not a seller' });
    }

    const uniqueIds = [...new Set(orderIds.map(String))];
    if (uniqueIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({ message: 'Every order id must be valid' });
    }

    const orders = await Order.find({ _id: { $in: uniqueIds } });
    if (orders.length !== uniqueIds.length) {
      return res.status(404).json({ message: 'One or more orders were not found' });
    }

    // Every covered order must be payout-eligible and must contain this
    // seller's items — otherwise the payout would pay for undelivered,
    // unpaid, cancelled/returned, or another seller's goods.
    for (const order of orders) {
      if (!isPayoutEligibleOrder(order)) {
        return res.status(400).json({
          message: `Order ${order._id} is not eligible for payout (must be paid and delivered, or paid and awaiting delivery)`
        });
      }
      if (sellerOrderGross(order, seller) <= 0) {
        return res.status(400).json({
          message: `Order ${order._id} contains no items from this seller`
        });
      }
    }

    // An order may be covered by at most one non-failed payout, so the
    // same earnings can never be paid (or promised) twice.
    const alreadyCovered = await Payout.findOne({
      orders: { $in: uniqueIds },
      status: { $ne: 'failed' }
    }).select('_id orders');
    if (alreadyCovered) {
      const clash = alreadyCovered.orders.map(String).find((id) => uniqueIds.includes(id));
      return res.status(400).json({
        message: `Order ${clash} is already covered by another payout (${alreadyCovered._id})`
      });
    }

    const rate = await getCommissionRate();
    let gross = 0;
    let commission = 0;
    let net = 0;
    for (const order of orders) {
      const split = splitAmounts(sellerOrderGross(order, seller), rate);
      gross = Math.round((gross + split.gross) * 100) / 100;
      commission = Math.round((commission + split.commission) * 100) / 100;
      net = Math.round((net + split.net) * 100) / 100;
    }

    const payout = new Payout({
      seller,
      orders: uniqueIds,
      grossAmount: gross,
      commissionAmount: commission,
      netAmount: net,
      commissionRate: rate,
      method,
      transactionRef: String(transactionRef || '').trim(),
      status: 'pending',
      requestedAt: new Date(),
      createdBy: req.user._id,
      notes: String(notes || '').trim()
    });
    await payout.save();
    await payout.populate('seller', 'name email sellerApplication.storeName');
    await payout.populate('orders', '_id status isPaid total createdAt');

    res.status(201).json({
      message: 'Payout recorded. This is a record only — pay the seller outside the system (bKash / bank) and mark it paid once the money is sent.',
      payout: payoutDTO(payout)
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/payouts/:id/paid — admin only. Records that the money was
// actually sent: transaction reference + date. Only a pending payout can
// be marked paid; a failed payout stays failed (record a new one instead).
exports.markPayoutPaid = async (req, res) => {
  try {
    const payout = await Payout.findById(req.params.id);
    if (!payout) return res.status(404).json({ message: 'Payout not found' });
    if (payout.status === 'paid') {
      return res.status(400).json({ message: 'Payout is already marked paid' });
    }
    if (payout.status !== 'pending') {
      return res.status(400).json({ message: `A ${payout.status} payout cannot be marked paid` });
    }

    const transactionRef = String(req.body.transactionRef || '').trim();
    if (!transactionRef) {
      return res.status(400).json({ message: 'Transaction reference is required to mark a payout paid' });
    }

    payout.status = 'paid';
    payout.transactionRef = transactionRef;
    payout.paidAt = new Date();
    if (req.body.notes !== undefined) payout.notes = String(req.body.notes || '').trim();
    await payout.save();
    await payout.populate('seller', 'name email sellerApplication.storeName');
    await payout.populate('orders', '_id status isPaid total createdAt');

    res.json({ message: 'Payout marked as paid', payout: payoutDTO(payout) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/payouts/admin/commission — current rate (default 0%).
exports.getCommission = async (req, res) => {
  try {
    const rate = await getCommissionRate();
    res.json({ commissionRate: rate });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/payouts/admin/commission — admin only. Percent 0–100.
exports.setCommission = async (req, res) => {
  try {
    const rate = Number(req.body.commissionRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return res.status(400).json({ message: 'Commission rate must be a percent between 0 and 100' });
    }
    const saved = await setCommissionRate(rate);
    res.json({ message: 'Commission rate updated', commissionRate: saved });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};
