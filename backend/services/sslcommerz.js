// SSLCommerz payment integration (fail-closed).
//
// NOTE: This integration has NOT been live-tested against SSLCommerz.
// It follows the documented SSLCommerz init + server-side validation API
// flow, but no real transaction has been run through it. Do not treat it
// as verified until it has been exercised against the SSLCommerz sandbox
// with real credentials.
//
// Design:
// - Everything is env-driven. If any required env var is missing, every
//   function returns { ok: false, ... } with a "not configured" error
//   instead of simulating a payment.
// - initiate() POSTs a form-encoded request to the SSLCommerz init URL
//   and returns the GatewayPageURL. A missing GatewayPageURL is a failure.
// - validate() calls the SSLCommerz server-side validation API with the
//   val_id from the IPN/success callback and checks status, amount and
//   currency against the order. The amount posted in the IPN itself is
//   never trusted on its own.
// - IPN handling lives in controllers/paymentController.js
//   (handleSslcommerzWebhook) and uses validate() as the source of truth.
const SSLCOMMERZ_TIMEOUT_MS = 15000;

function getConfig() {
  return {
    storeId: process.env.SSLCOMMERZ_STORE_ID || '',
    storePasswd: process.env.SSLCOMMERZ_STORE_PASSWORD || '',
    isSandbox: String(process.env.SSLCOMMERZ_IS_SANDBOX || 'true').toLowerCase() === 'true',
    initUrl: process.env.SSLCOMMERZ_INIT_URL || '',
    validationUrl: process.env.SSLCOMMERZ_VALIDATION_URL || '',
    successUrl: process.env.SSLCOMMERZ_SUCCESS_URL || '',
    failUrl: process.env.SSLCOMMERZ_FAIL_URL || '',
    cancelUrl: process.env.SSLCOMMERZ_CANCEL_URL || '',
    ipnUrl: process.env.SSLCOMMERZ_IPN_URL || ''
  };
}

function isSslcommerzConfigured(cfg = getConfig()) {
  return Boolean(cfg.storeId && cfg.storePasswd && cfg.initUrl && cfg.validationUrl);
}

function notConfigured() {
  return {
    ok: false,
    statusCode: 503,
    message: 'SSLCommerz payment provider is not configured'
  };
}

async function fetchWithTimeout(url, options, timeoutMs = SSLCOMMERZ_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isValidStatus(status) {
  const value = String(status || '').toUpperCase();
  return value === 'VALID' || value === 'VALIDATED';
}

/**
 * Initiate an SSLCommerz payment for an order.
 * Returns { ok, externalPaymentId (tran_id), paymentUrl (GatewayPageURL),
 *   sessionkey, raw } or { ok: false, message, ... } when not configured
 * or the provider does not return a payment URL.
 */
async function initiateSslcommerzPayment({ order, customer = {}, idempotencyKey, callbackUrl }) {
  const cfg = getConfig();
  if (!isSslcommerzConfigured(cfg)) return notConfigured();

  const tranId = `SSLCZ_${order._id}_${Date.now()}`;
  const totalAmount = Number(order.total || 0).toFixed(2);

  const params = new URLSearchParams({
    store_id: cfg.storeId,
    store_passwd: cfg.storePasswd,
    total_amount: totalAmount,
    currency: 'BDT',
    tran_id: tranId,
    success_url: cfg.successUrl,
    fail_url: cfg.failUrl,
    cancel_url: cfg.cancelUrl,
    ipn_url: cfg.ipnUrl || callbackUrl || '',
    emi_option: '0',
    cus_name: String(customer.name || 'OpenBazar Customer').slice(0, 100),
    cus_email: String(customer.email || 'customer@openbazar.local').slice(0, 100),
    cus_phone: String(customer.phone || '').slice(0, 20),
    cus_add1: String(customer.address || '').slice(0, 200),
    cus_city: String(customer.city || '').slice(0, 100),
    cus_country: 'Bangladesh',
    shipping_method: 'NO',
    product_name: 'OpenBazar order',
    product_category: 'General',
    product_profile: 'general'
  });
  if (idempotencyKey) params.set('value_a', String(idempotencyKey).slice(0, 255));

  let res;
  try {
    res = await fetchWithTimeout(cfg.initUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });
  } catch (err) {
    const timedOut = err && err.name === 'AbortError';
    return {
      ok: false,
      statusCode: 504,
      message: timedOut
        ? 'SSLCommerz payment initiation timed out'
        : `SSLCommerz payment initiation failed: ${err.message || 'network error'}`,
      raw: null
    };
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      message: data.failedreason || 'SSLCommerz initiation failed',
      raw: data
    };
  }

  const paymentUrl = data.GatewayPageURL || null;
  if (!paymentUrl) {
    return {
      ok: false,
      message: data.failedreason || 'SSLCommerz did not return a payment URL',
      raw: data
    };
  }

  return {
    ok: true,
    externalPaymentId: tranId,
    paymentUrl,
    sessionkey: data.sessionkey || null,
    raw: data
  };
}

/**
 * Server-side validation of an SSLCommerz payment using the val_id from
 * the IPN / success callback.
 *
 * Returns { ok: true, valid, status, tranId, amount, currency, raw } when
 * the validation API answered, or { ok: false, message, ... } when it
 * could not be verified (not configured, network error, amount/currency
 * mismatch against the expected values). `valid` is true only when the
 * provider reports status VALID/VALIDATED; a non-VALID status is still
 * ok:true so the caller can mark the transaction failed.
 */
async function validateSslcommerzPayment({ valId, expectedAmount, expectedCurrency = 'BDT' }) {
  const cfg = getConfig();
  if (!isSslcommerzConfigured(cfg)) return notConfigured();
  if (!valId) {
    return { ok: false, message: 'val_id is required for SSLCommerz validation' };
  }

  const query = new URLSearchParams({
    val_id: String(valId),
    store_id: cfg.storeId,
    store_passwd: cfg.storePasswd,
    format: 'json'
  });

  let res;
  try {
    res = await fetchWithTimeout(`${cfg.validationUrl}?${query.toString()}`, { method: 'GET' });
  } catch (err) {
    const timedOut = err && err.name === 'AbortError';
    return {
      ok: false,
      statusCode: 504,
      message: timedOut
        ? 'SSLCommerz validation timed out'
        : `SSLCommerz validation failed: ${err.message || 'network error'}`,
      raw: null
    };
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      message: 'SSLCommerz validation request failed',
      raw: data
    };
  }

  const status = String(data.status || '').toUpperCase();
  const amount = Number(data.amount || 0);
  const currency = String(data.currency || '');

  if (expectedAmount != null && amount !== Number(expectedAmount)) {
    return {
      ok: false,
      message: 'SSLCommerz amount does not match order total',
      status,
      tranId: data.tran_id || null,
      amount,
      currency,
      raw: data
    };
  }

  if (expectedCurrency && currency && currency !== expectedCurrency) {
    return {
      ok: false,
      message: 'SSLCommerz currency does not match order currency',
      status,
      tranId: data.tran_id || null,
      amount,
      currency,
      raw: data
    };
  }

  return {
    ok: true,
    valid: isValidStatus(status),
    status,
    tranId: data.tran_id || null,
    amount,
    currency,
    raw: data
  };
}

/**
 * Extract the fields paymentController needs from a raw SSLCommerz IPN
 * (or success/fail/cancel redirect) payload. Amount/currency here are
 * informational only — validateSslcommerzPayment() is authoritative.
 */
function extractSslcommerzIpnData(payload = {}) {
  return {
    valId: payload.val_id || null,
    tranId: payload.tran_id || null,
    amount: Number(payload.amount || 0),
    currency: payload.currency || null,
    status: String(payload.status || '').toUpperCase()
  };
}

module.exports = {
  getConfig,
  isSslcommerzConfigured,
  initiateSslcommerzPayment,
  validateSslcommerzPayment,
  extractSslcommerzIpnData
};
