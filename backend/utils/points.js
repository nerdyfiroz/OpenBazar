// OpenBazar Coins — loyalty points. Rules (Phase 4, plain and fixed):
//   Earn:  1 point per ৳1 spent, credited ONLY when an order is
//          delivered AND paid. Never at placement.
//   Redeem: 100 points = ৳1 at checkout, on participating products
//          (all products participate unless an order is a guest order —
//          guests have no account, so no points).
//   Expiry: points expire 12 months after they are earned (recorded on
//          each ledger entry). Expired points never count toward the
//          balance and can never be redeemed.
//   Points are never cash and never transferable.
// Rates are admin-configurable via SystemSetting keys
// (pointsEarnRate, pointsRedeemRate, pointsExpiryMonths) with the
// defaults above. The User.pointsBalance cache is the spendable
// balance; PointLedger is the source of truth.
const User = require('../models/User');
const Order = require('../models/Order');
const PointLedger = require('../models/PointLedger');
const SystemSetting = require('../models/SystemSetting');

const DEFAULT_EARN_RATE = 1; // points per ৳1 spent
const DEFAULT_REDEEM_RATE = 100; // points per ৳1 redeemed
const DEFAULT_EXPIRY_MONTHS = 12;

async function getPointsSettings() {
  const [earn, redeem, expiry] = await Promise.all([
    SystemSetting.findOne({ key: 'pointsEarnRate' }).lean(),
    SystemSetting.findOne({ key: 'pointsRedeemRate' }).lean(),
    SystemSetting.findOne({ key: 'pointsExpiryMonths' }).lean()
  ]);
  return {
    earnRate: earn && Number(earn.valueNumber) > 0 ? Number(earn.valueNumber) : DEFAULT_EARN_RATE,
    redeemRate: redeem && Number(redeem.valueNumber) > 0 ? Number(redeem.valueNumber) : DEFAULT_REDEEM_RATE,
    expiryMonths: expiry && Number(expiry.valueNumber) > 0 ? Number(expiry.valueNumber) : DEFAULT_EXPIRY_MONTHS
  };
}

// Spendable balance: cached balance minus points in earn entries that
// have passed their expiry. The sweep is lazy (computed on read) so an
// expired balance can never be spent even before a cleanup job runs.
async function getSpendableBalance(userId) {
  const user = await User.findById(userId).select('pointsBalance').lean();
  if (!user) return 0;
  const now = new Date();
  const expired = await PointLedger.aggregate([
    { $match: { user: user._id, type: 'earn', expiresAt: { $ne: null, $lt: now } } },
    { $group: { _id: null, total: { $sum: '$points' } } }
  ]);
  // Redeem/refund/expire rows already moved the cached balance; only
  // un-expired earns still count. Expired earns were never deducted, so
  // subtract them here — and only the portion not already swept.
  const swept = await PointLedger.aggregate([
    { $match: { user: user._id, type: 'expire' } },
    { $group: { _id: null, total: { $sum: '$points' } } } // negative rows
  ]);
  const expiredTotal = (expired[0]?.total || 0) + (swept[0]?.total || 0);
  return Math.max(0, Number(user.pointsBalance || 0) - Math.max(0, expiredTotal));
}

// Sweep expired earn entries for one user: book 'expire' rows and drop
// the cached balance. Safe to run repeatedly (idempotent per entry via
// the swept flag on the ledger row's note marker — we mark swept rows by
// writing an 'expire' row that references the same order + points).
async function sweepExpiredPoints(userId) {
  const now = new Date();
  const user = await User.findById(userId);
  if (!user) return 0;
  const expiredEarns = await PointLedger.find({
    user: user._id, type: 'earn', expiresAt: { $ne: null, $lt: now }
  }).lean();
  if (!expiredEarns.length) return 0;
  // Only sweep earns not already covered by an expire row for the same order.
  const alreadySwept = await PointLedger.find({
    user: user._id, type: 'expire'
  }).select('order points').lean();
  const sweptKeys = new Set(alreadySwept.map((r) => `${String(r.order)}:${r.points}`));
  let swept = 0;
  for (const earn of expiredEarns) {
    const key = `${String(earn.order)}:${earn.points}`;
    if (sweptKeys.has(key)) continue;
    await PointLedger.create({
      user: user._id, order: earn.order, type: 'expire',
      points: -Number(earn.points || 0),
      note: `Points earned ${earn.createdAt.toISOString().slice(0, 10)} expired after 12 months`
    });
    swept += Number(earn.points || 0);
  }
  if (swept > 0) {
    // Clamp at zero: a buyer may already have spent some of the
    // expiring points, so the cached balance can be smaller than the
    // swept amount — it must never go negative.
    const fresh = await User.findById(user._id).select('pointsBalance').lean();
    await User.findByIdAndUpdate(user._id, {
      $set: { pointsBalance: Math.max(0, Number(fresh?.pointsBalance || 0) - swept) }
    });
  }
  return swept;
}

// Credit earn points for an order that has just become delivered AND
// paid. Idempotent: a second call for the same order credits nothing.
// Returns the points credited (0 when not eligible or already credited).
async function creditPointsForOrder(order) {
  if (!order || !order.user) return 0;
  if (order.status !== 'delivered' || !order.isPaid) return 0;
  if (Number(order.pointsEarned?.points || 0) > 0) return 0;
  const existing = await PointLedger.findOne({ order: order._id, type: 'earn' }).lean();
  if (existing) return 0;

  const settings = await getPointsSettings();
  // Spend = goods total after voucher discounts and points redeemed.
  const spend = Math.max(0,
    Number(order.subtotal || 0)
    - Number(order.discountTotal || 0)
    - Number(order.pointsRedeemed?.amountTaka || 0));
  const points = Math.floor(spend * settings.earnRate);
  if (points <= 0) return 0;

  const expiresAt = new Date();
  expiresAt.setMonth(expiresAt.getMonth() + settings.expiryMonths);
  await PointLedger.create({
    user: order.user, order: order._id, type: 'earn', points,
    expiresAt, note: `Earned on delivered order ${order._id}`
  });
  await User.findByIdAndUpdate(order.user, { $inc: { pointsBalance: points } });
  await Order.findByIdAndUpdate(order._id, {
    $set: { 'pointsEarned.points': points, 'pointsEarned.creditedAt': new Date() }
  });
  return points;
}

// Atomically deduct points for a checkout. Returns { ok, amountTaka }
// — amountTaka is the taka value (points / redeem rate). The caller must
// restore the points (restorePointsForOrder) if the order then fails.
async function redeemPointsAtomic(userId, pointsRequested, orderId, maxAmountTaka) {
  const settings = await getPointsSettings();
  const points = Math.floor(Number(pointsRequested || 0));
  if (!Number.isInteger(points) || points <= 0) {
    return { ok: false, message: 'Points to redeem must be a whole number above 0' };
  }
  // Never redeem more than the goods amount allows.
  const maxPoints = Math.floor(Number(maxAmountTaka || 0) * settings.redeemRate);
  if (points > maxPoints) {
    return { ok: false, message: `You can redeem at most ${maxPoints} points on this order (100 points = ৳1)` };
  }
  const spendable = await getSpendableBalance(userId);
  if (points > spendable) {
    return { ok: false, message: `You only have ${spendable} spendable OpenBazar Coins` };
  }
  // Atomic guard: the decrement only succeeds if the cached balance
  // still covers it, so two concurrent checkouts cannot overspend.
  const updated = await User.findOneAndUpdate(
    { _id: userId, pointsBalance: { $gte: points } },
    { $inc: { pointsBalance: -points } },
    { new: true }
  );
  if (!updated) {
    return { ok: false, message: 'Not enough OpenBazar Coins' };
  }
  const amountTaka = Number((points / settings.redeemRate).toFixed(2));
  await PointLedger.create({
    user: userId, order: orderId || null, type: 'redeem', points: -points,
    amountTaka, note: orderId ? `Redeemed on order ${orderId}` : 'Redeemed at checkout'
  });
  return { ok: true, points, amountTaka, redeemRate: settings.redeemRate };
}

// Return redeemed points when an order is cancelled/refunded.
// Idempotent via Order.pointsRestored.
async function restorePointsForOrder(order) {
  if (!order || !order.user) return 0;
  const points = Number(order.pointsRedeemed?.points || 0);
  if (points <= 0 || order.pointsRestored) return 0;
  await PointLedger.create({
    user: order.user, order: order._id, type: 'refund', points,
    amountTaka: Number(order.pointsRedeemed?.amountTaka || 0),
    note: `Points restored — order ${order._id} cancelled/refunded`
  });
  await User.findByIdAndUpdate(order.user, { $inc: { pointsBalance: points } });
  await Order.findByIdAndUpdate(order._id, { $set: { pointsRestored: true } });
  return points;
}

module.exports = {
  DEFAULT_EARN_RATE,
  DEFAULT_REDEEM_RATE,
  DEFAULT_EXPIRY_MONTHS,
  getPointsSettings,
  getSpendableBalance,
  sweepExpiredPoints,
  creditPointsForOrder,
  redeemPointsAtomic,
  restorePointsForOrder
};
