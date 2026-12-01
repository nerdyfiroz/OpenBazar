const crypto = require('crypto');

function signPayload({ payload, timestamp, secret }) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return crypto
    .createHmac('sha256', String(secret || ''))
    .update(`${timestamp}.${body}`)
    .digest('hex');
}

function safeEqualHex(a, b) {
  try {
    const left = Buffer.from(String(a || ''), 'hex');
    const right = Buffer.from(String(b || ''), 'hex');
    if (left.length !== right.length) return false;
    return crypto.timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

// ── Per-order access token (guest order tracking / invoice) ───────────────────
// Stateless token: HMAC-SHA256 of "<orderId>.<phone>" keyed by JWT_SECRET.
// The buyer proves they know the phone number on the order. The token is
// generated at order creation and returned ONLY to the buyer at that moment
// (see orderController.placeOrder). It is never stored in the DB and never
// logged. Verification is constant-time via safeEqualHex.
function signOrderAccessToken({ orderId, phone, secret }) {
  const key = String(secret || process.env.JWT_SECRET || '');
  return crypto
    .createHmac('sha256', key)
    .update(`${String(orderId)}.${String(phone || '').trim()}`)
    .digest('hex');
}

function verifyOrderAccessToken({ orderId, phone, token, secret }) {
  if (!token || !orderId) return false;
  if (!secret && !process.env.JWT_SECRET) return false; // fail closed: no secret, no access
  const expected = signOrderAccessToken({ orderId, phone, secret });
  return safeEqualHex(expected, token);
}

function verifySignedPayload({ payload, timestamp, signature, secret, toleranceSeconds = 300 }) {
  if (!timestamp || !signature || !secret) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > toleranceSeconds) return false;

  const expected = signPayload({ payload, timestamp: String(timestamp), secret });
  return safeEqualHex(expected, signature);
}

module.exports = {
  signPayload,
  verifySignedPayload,
  safeEqualHex,
  signOrderAccessToken,
  verifyOrderAccessToken
};
