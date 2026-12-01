// Shared payout maths — single source of truth for seller earnings.
// Used by payoutController, dashboardController (seller earnings) and
// orderController (per-order gross / commission / net). Nothing here moves
// money: payouts are manual records of payments the admin already made
// outside the system (bKash / bank transfer).
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Payout = require('../models/Payout');
const SystemSetting = require('../models/SystemSetting');

const COMMISSION_RATE_KEY = 'commissionRate';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Commission rate (percent) from SystemSetting. Default 0% until an admin
// sets it — no rate is invented here.
async function getCommissionRate() {
  const setting = await SystemSetting.findOne({ key: COMMISSION_RATE_KEY });
  const rate = Number(setting?.valueNumber || 0);
  if (!Number.isFinite(rate)) return 0;
  return Math.min(100, Math.max(0, rate));
}

async function setCommissionRate(rate) {
  const clean = Math.min(100, Math.max(0, Number(rate) || 0));
  const setting = await SystemSetting.findOneAndUpdate(
    { key: COMMISSION_RATE_KEY },
    { valueNumber: clean, updatedAt: new Date() },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return Number(setting.valueNumber || 0);
}

// This seller's share of one order: ONLY their own line items
// (price x quantity). Never the order total, never delivery charges, never
// another seller's items.
function sellerOrderGross(order, sellerId) {
  if (!order || !Array.isArray(order.products)) return 0;
  const id = String(sellerId || '');
  return round2(order.products.reduce((sum, item) => {
    if (String(item.seller || '') !== id) return sum;
    return sum + Number(item.price || 0) * Number(item.quantity || 1);
  }, 0));
}

function splitAmounts(gross, rate) {
  const grossAmount = round2(gross);
  const commissionAmount = round2((grossAmount * Number(rate || 0)) / 100);
  return {
    gross: grossAmount,
    grossAmount,
    commission: commissionAmount,
    commissionAmount,
    net: round2(grossAmount - commissionAmount),
    netAmount: round2(grossAmount - commissionAmount)
  };
}

// An order counts towards seller earnings only once it is paid AND
// delivered, or is paid and awaiting delivery. Delivered-but-unpaid
// (e.g. COD never confirmed), cancelled and returned orders never count.
function isPayoutEligibleOrder(order) {
  if (!order) return false;
  if (order.status === 'paid') return true;
  return order.status === 'delivered' && order.isPaid === true;
}

// Eligible earnings for one seller, with a per-order breakdown.
async function computeSellerEarnings(sellerId, rate) {
  const orders = await Order.find({ 'products.seller': sellerId })
    .select('_id status isPaid createdAt products')
    .sort({ createdAt: -1 });
  const eligibleOrders = [];
  let gross = 0;
  let commission = 0;
  let net = 0;
  for (const order of orders) {
    if (!isPayoutEligibleOrder(order)) continue;
    const split = splitAmounts(sellerOrderGross(order, sellerId), rate);
    if (split.gross <= 0) continue;
    gross = round2(gross + split.gross);
    commission = round2(commission + split.commission);
    net = round2(net + split.net);
    eligibleOrders.push({
      _id: order._id,
      status: order.status,
      isPaid: Boolean(order.isPaid),
      createdAt: order.createdAt,
      gross: split.gross,
      commission: split.commission,
      net: split.net
    });
  }
  return { gross, commission, net, eligibleOrders };
}

// Pending balance = eligible net earnings minus payouts already marked
// paid. Pending (recorded but unpaid) payouts do NOT reduce the balance —
// instead their orders are blocked from being covered again (see
// payoutController.createPayout), so the same order can never be paid twice.
async function computePendingBalance(sellerId, rate) {
  const earnings = await computeSellerEarnings(sellerId, rate);
  const sellerObjectId = mongoose.Types.ObjectId.isValid(sellerId)
    ? new mongoose.Types.ObjectId(sellerId)
    : sellerId;
  const paidOutAgg = await Payout.aggregate([
    { $match: { seller: sellerObjectId, status: 'paid' } },
    { $group: { _id: null, total: { $sum: '$netAmount' } } }
  ]);
  const paidOut = round2(paidOutAgg[0]?.total || 0);
  return {
    ...earnings,
    paidOut,
    pendingBalance: round2(Math.max(0, earnings.net - paidOut))
  };
}

module.exports = {
  COMMISSION_RATE_KEY,
  round2,
  getCommissionRate,
  setCommissionRate,
  sellerOrderGross,
  splitAmounts,
  isPayoutEligibleOrder,
  computeSellerEarnings,
  computePendingBalance
};
