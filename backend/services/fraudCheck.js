/**
 * fraudCheck.js — Buyer fraud / delivery-success check (EliteMart-style).
 *
 * What it does
 * -------------
 * 1. INTERNAL HISTORY FIRST: looks up the buyer's previous OpenBazar orders
 *    by phone number and computes delivered / cancelled / success rate.
 *    This is the only source that is live today.
 * 2. OPTIONAL COURIER CHECKS: SteadFast / Pathao / RedX / PaperFly fraud-check
 *    APIs are attempted ONLY when their API keys are configured via env vars.
 *    Every connector is env-gated, has a 5s timeout, never throws, and returns
 *    { available: false } when unconfigured, down, or returning an
 *    unrecognised payload. A courier failure NEVER fails the order — the
 *    result simply falls back to internal-only (source: 'internal-only').
 *
 * What it does NOT do
 * -------------------
 * - It never blocks, cancels, or auto-rejects an order. A low score only
 *   flags the order (risk: 'high'); a human (admin/seller) decides.
 * - No courier integration here is live or tested: there are no keys in any
 *   environment, the courier endpoint URLs below are UNVERIFIED against the
 *   couriers' live docs, and no courier call has ever been made. Until Firoz
 *   supplies keys AND the endpoint/response shape is verified against the
 *   courier's own documentation, every check runs internal-only.
 * - It never scrapes EliteMart and never calls EliteMart's site or API.
 *   The only inspiration taken from EliteMart is the advice wording shown
 *   to sellers (see FraudBadge.jsx).
 *
 * Visibility: the stored fraudCheck is visible ONLY to admin and sellers.
 * It is stripped server-side from every buyer-facing response (see
 * orderController.stripFraudCheckFromOrder).
 */

const Order = require('../models/Order');
const User = require('../models/User');

const COURIER_TIMEOUT_MS = 5000;

// ── Phone normalisation ─────────────────────────────────────────────────────
// Normalise a Bangladesh mobile to 01XXXXXXXXX.
// Accepts: 01XXXXXXXXX, +8801XXXXXXXXX, 8801XXXXXXXXX (spaces/dashes ignored).
// Anything else returns null (invalid) — the caller must NOT crash the order.
function normalizeBdMobile(phone) {
  if (phone == null) return null;
  const clean = String(phone).replace(/[\s\-()]/g, '').trim();
  let digits = clean;
  if (digits.startsWith('+880')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('880')) digits = `0${digits.slice(3)}`;
  // Valid BD mobile: 01 + [3-9] + 8 digits (11 digits total).
  if (!/^01[3-9]\d{8}$/.test(digits)) return null;
  return digits;
}

// All stored spellings of one normalised number, so history matches orders
// placed with +880..., 880... or 01... spellings.
function phoneVariants(normalized) {
  if (!normalized) return [];
  return [normalized, `+88${normalized}`, `88${normalized}`];
}

function riskFromSuccessRate(successRate, totalOrders) {
  if (!totalOrders) return 'no-history';
  if (successRate == null) return 'no-history';
  if (successRate >= 80) return 'low';
  if (successRate >= 50) return 'medium';
  return 'high';
}

function fallbackFraudCheck(phone) {
  const normalized = normalizeBdMobile(phone);
  return {
    phone: normalized || String(phone || '').trim(),
    totalOrders: 0,
    delivered: 0,
    cancelled: 0,
    successRate: null,
    risk: 'no-history',
    perCourier: [],
    source: 'internal-only',
    checkedAt: new Date()
  };
}

// ── Small fetch helper: timeout, never throws ───────────────────────────────
async function fetchWithTimeout(url, options = {}, timeoutMs = COURIER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Parse a courier fraud-check response defensively. Only a payload with
// recognisable numeric fields counts as usable; anything else is treated as
// unavailable so an unverified endpoint can never inject invented numbers.
function parseCourierResult(data) {
  if (!data || typeof data !== 'object') return null;
  const body = data.data && typeof data.data === 'object' ? data.data : data;
  const successRate = Number(
    body.success_rate ?? body.successRate ?? body.delivery_rate ?? body.deliveryRate
  );
  const totalOrders = Number(body.total_orders ?? body.totalOrders ?? body.total ?? body.orders);
  const delivered = Number(body.delivered ?? body.delivered_orders ?? body.success);
  const cancelled = Number(
    body.cancelled ?? body.cancelled_orders ?? body.returned ?? body.failed
  );
  if (!Number.isFinite(successRate) && !Number.isFinite(totalOrders)) return null;
  return {
    successRate: Number.isFinite(successRate) ? Math.round(successRate) : null,
    totalOrders: Number.isFinite(totalOrders) ? totalOrders : 0,
    delivered: Number.isFinite(delivered) ? delivered : 0,
    cancelled: Number.isFinite(cancelled) ? cancelled : 0
  };
}

// ── Courier connectors ──────────────────────────────────────────────────────
// Each returns { available: false, reason } when unconfigured / down /
// unparsable, and { available: true, courier, ...numbers } on a parsed hit.
// None of them ever throws. None of the endpoint URLs below has been verified
// against the courier's live API docs or tested with real keys — they are
// best-effort placeholders that must be confirmed before keys are trusted.

async function checkSteadfast(normalizedPhone) {
  const apiKey = process.env.STEADFAST_API_KEY;
  const secretKey = process.env.STEADFAST_SECRET_KEY;
  if (!apiKey || !secretKey) return { available: false, reason: 'not-configured' };
  try {
    const res = await fetchWithTimeout('https://portal.packzy.com/api/v1/fraud_check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
        'secret-key': secretKey
      },
      body: JSON.stringify({ phone: normalizedPhone })
    });
    if (!res.ok) return { available: false, reason: `http-${res.status}` };
    const parsed = parseCourierResult(await res.json().catch(() => null));
    if (!parsed) return { available: false, reason: 'unrecognised-response' };
    return { available: true, courier: 'Steadfast', ...parsed };
  } catch {
    return { available: false, reason: 'request-failed' };
  }
}

async function checkPathao(normalizedPhone) {
  const clientId = process.env.PATHAO_CLIENT_ID;
  const clientSecret = process.env.PATHAO_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { available: false, reason: 'not-configured' };
  try {
    const tokenRes = await fetchWithTimeout(
      'https://api-hermes.pathao.com/aladdin/api/v1/issue-token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'client_credentials'
        })
      }
    );
    if (!tokenRes.ok) return { available: false, reason: `token-http-${tokenRes.status}` };
    const tokenData = await tokenRes.json().catch(() => null);
    const token = tokenData?.access_token;
    if (!token) return { available: false, reason: 'no-access-token' };
    const res = await fetchWithTimeout(
      `https://api-hermes.pathao.com/courier/v1/fraud-check?phone=${encodeURIComponent(normalizedPhone)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return { available: false, reason: `http-${res.status}` };
    const parsed = parseCourierResult(await res.json().catch(() => null));
    if (!parsed) return { available: false, reason: 'unrecognised-response' };
    return { available: true, courier: 'Pathao', ...parsed };
  } catch {
    return { available: false, reason: 'request-failed' };
  }
}

async function checkRedX(normalizedPhone) {
  const apiKey = process.env.REDX_API_KEY;
  if (!apiKey) return { available: false, reason: 'not-configured' };
  try {
    const res = await fetchWithTimeout('https://openapi.redx.com.bd/v1.0.0-beta/fraud-check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'API-ACCESS-TOKEN': `Bearer ${apiKey}`
      },
      body: JSON.stringify({ phone: normalizedPhone })
    });
    if (!res.ok) return { available: false, reason: `http-${res.status}` };
    const parsed = parseCourierResult(await res.json().catch(() => null));
    if (!parsed) return { available: false, reason: 'unrecognised-response' };
    return { available: true, courier: 'RedX', ...parsed };
  } catch {
    return { available: false, reason: 'request-failed' };
  }
}

async function checkPaperFly(normalizedPhone) {
  const apiKey = process.env.PAPERFLY_API_KEY;
  if (!apiKey) return { available: false, reason: 'not-configured' };
  try {
    const res = await fetchWithTimeout('https://api.paperfly.com.bd/api/v1/fraud-check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ phone: normalizedPhone })
    });
    if (!res.ok) return { available: false, reason: `http-${res.status}` };
    const parsed = parseCourierResult(await res.json().catch(() => null));
    if (!parsed) return { available: false, reason: 'unrecognised-response' };
    return { available: true, courier: 'PaperFly', ...parsed };
  } catch {
    return { available: false, reason: 'request-failed' };
  }
}

const COURIER_CHECKERS = [checkSteadfast, checkPathao, checkRedX, checkPaperFly];

// ── Internal history ────────────────────────────────────────────────────────
// NOTE on couriers: Order has NO dedicated courier field. The only courier
// stored on an order is tracking.courierService, set by admin/seller AFTER
// dispatch. So perCourier groups history by tracking.courierService when
// present; for orders never dispatched (or never given a courier) there is
// nothing to group by, and perCourier is []. No courier data is invented.
function buildPerCourier(orders) {
  const byCourier = new Map();
  for (const order of orders) {
    const courier = String(order.tracking?.courierService || '').trim();
    if (!courier) continue;
    const entry = byCourier.get(courier) || {
      courier,
      orders: 0,
      delivered: 0,
      cancelled: 0,
      successRate: null
    };
    entry.orders += 1;
    if (order.status === 'delivered') entry.delivered += 1;
    if (order.status === 'cancelled' || order.status === 'returned') entry.cancelled += 1;
    byCourier.set(courier, entry);
  }
  for (const entry of byCourier.values()) {
    entry.successRate = entry.orders
      ? Math.round((entry.delivered / entry.orders) * 100)
      : null;
  }
  return [...byCourier.values()];
}

/**
 * Run the fraud check for a phone number.
 * Never throws and never fails the caller: on ANY error it returns the
 * internal-only 'no-history' fallback so the order can always proceed.
 *
 * @param {string} phone - raw buyer phone (+8801..., 8801... or 01...)
 * @param {object} [opts]
 * @param {string} [opts.orderId] - exclude this order from its own history
 *   (used by the Re-check endpoint so an order never counts itself).
 * @returns {object} fraudCheck document matching Order.fraudCheck.
 */
async function runFraudCheck(phone, { orderId } = {}) {
  try {
    const normalized = normalizeBdMobile(phone);
    if (!normalized) return fallbackFraudCheck(phone);

    const variants = phoneVariants(normalized);

    // Previous orders by this phone: guest orders (guestCustomer.phone) or
    // orders placed by a registered user whose saved phone matches.
    const usersWithPhone = await User.find({ phone: { $in: variants } })
      .select('_id')
      .lean();
    const userIds = usersWithPhone.map((u) => u._id);

    const historyFilter = {
      $or: [
        { 'guestCustomer.phone': { $in: variants } },
        ...(userIds.length ? [{ user: { $in: userIds } }] : [])
      ]
    };
    if (orderId) historyFilter._id = { $ne: orderId };

    const history = await Order.find(historyFilter)
      .select('status tracking.courierService')
      .sort({ createdAt: -1 })
      .lean();

    const totalOrders = history.length;
    const delivered = history.filter((o) => o.status === 'delivered').length;
    const cancelled = history.filter(
      (o) => o.status === 'cancelled' || o.status === 'returned'
    ).length;
    const successRate = totalOrders
      ? Math.round((delivered / totalOrders) * 100)
      : null;

    const perCourier = buildPerCourier(history);

    // Optional courier APIs — only attempted when keys are configured, each
    // independently guarded. A parsed hit adds a per-courier row ONLY when
    // that courier has no internal-history row already (internal data wins).
    let source = 'internal-only';
    try {
      const courierResults = await Promise.all(
        COURIER_CHECKERS.map((check) => check(normalized))
      );
      for (const result of courierResults) {
        if (!result.available) continue;
        const alreadyListed = perCourier.some(
          (entry) => entry.courier.toLowerCase() === result.courier.toLowerCase()
        );
        if (alreadyListed) continue;
        perCourier.push({
          courier: result.courier,
          orders: result.totalOrders,
          delivered: result.delivered,
          cancelled: result.cancelled,
          successRate: result.successRate
        });
        source = 'internal+courier';
      }
    } catch {
      // Courier enrichment is best-effort only; internal result stands.
      source = 'internal-only';
    }

    return {
      phone: normalized,
      totalOrders,
      delivered,
      cancelled,
      successRate,
      risk: riskFromSuccessRate(successRate, totalOrders),
      perCourier,
      source,
      checkedAt: new Date()
    };
  } catch {
    return fallbackFraudCheck(phone);
  }
}

module.exports = {
  normalizeBdMobile,
  riskFromSuccessRate,
  fallbackFraudCheck,
  runFraudCheck
};
