/**
 * courier.js — Courier consignment booking (Phase 3).
 *
 * What it does
 * -------------
 * Creates a parcel (consignment) with a courier for an OpenBazar order and
 * returns the waybill / tracking code the courier assigns, so the seller
 * does not have to type it in by hand. It is used ONLY by
 * orderController.updateCourier, and ONLY when the seller leaves the
 * waybill blank. A failed or unavailable booking NEVER blocks shipping:
 * the seller just enters the waybill manually (see updateCourier).
 *
 * Verification status — read before trusting any of this
 * -----------------------------------------------------
 * - Steadfast — DOCUMENTED, NOT LIVE-TESTED. Endpoint, request fields and
 *   response fields below match Steadfast's own published API guide
 *   ("Steadfast Courier Limited — API Documentation V1",
 *   base https://portal.packzy.com/api/v1, POST /create_order) and are
 *   corroborated by several independent SDKs. No call has ever been made
 *   with real keys, and Steadfast has no sandbox — every booking on a live
 *   key is a real parcel. All required fields (invoice, recipient name /
 *   phone / address, COD amount) exist on an OpenBazar order, so this is
 *   the only connector that can actually attempt a booking today.
 * - Pathao — UNVERIFIED, DISABLED. The create-order endpoint
 *   (POST /aladdin/api/v1/orders on api-hermes.pathao.com) appears only in
 *   third-party SDKs / guides; it was NOT read in Pathao's official docs.
 *   It also needs a merchant store_id plus recipient city / zone / area
 *   IDs, which OpenBazar does not collect or store. Until PATHAO_STORE_ID
 *   is set AND the order carries resolvable Pathao location IDs, this
 *   connector returns { available: false } without calling anything.
 * - RedX — DOCUMENTED ENDPOINT, NOT LIVE-TESTED, DISABLED. RedX's own
 *   developer page (redx.com.bd/developer-api) documents
 *   POST /parcel on https://openapi.redx.com.bd/v1.0.0-beta, but creating a
 *   parcel needs a delivery_area_id and a pickup_store_id, which OpenBazar
 *   does not have. Until REDX_PICKUP_STORE_ID is set AND the delivery area
 *   can be resolved to a RedX area id, this connector returns
 *   { available: false } without calling anything.
 *
 * Master switch: no booking is attempted at all unless
 * COURIER_API_ENABLED=true AND the courier's own keys are configured.
 * With the switch off (the default) every courier assignment is manual.
 *
 * Tracking URLs: NO per-courier tracking-URL template is known or
 * verified, so none is invented here. A tracking URL is stored ONLY when
 * the courier's API returns one (Steadfast returns tracking_link) or the
 * seller pastes one by hand. Otherwise the buyer follows the waybill on
 * the courier's own site.
 *
 * Every function here never throws and returns { available: false, reason }
 * when unconfigured, disabled, down, or returning an unrecognised payload.
 */

const { normalizeBdMobile } = require('./fraudCheck');

const COURIER_TIMEOUT_MS = 5000;

function isCourierApiEnabled() {
  return process.env.COURIER_API_ENABLED === 'true';
}

// Canonical courier names. The allowlist in orderController.updateCourier
// accepts these plus the manual-only couriers (eCourier, Sundarban,
// SA Paribahan, Janani, Other), which have no API connector at all.
const API_COURIERS = ['Pathao', 'Steadfast', 'RedX'];

// Per-connector verification status (see header). Surfaced for
// debugging/reporting only — never shown to buyers.
const COURIER_VERIFICATION = {
  Pathao: {
    status: 'UNVERIFIED',
    note: 'Create-order endpoint seen only in third-party SDKs, not in Pathao official docs; needs store_id + city/zone/area IDs OpenBazar does not store.'
  },
  Steadfast: {
    status: 'DOCUMENTED_NOT_TESTED',
    note: 'POST /create_order matches Steadfast published API guide V1; corroborated by independent SDKs; never called with real keys (no sandbox).'
  },
  RedX: {
    status: 'DOCUMENTED_NOT_TESTED',
    note: 'POST /parcel documented on RedX developer page; needs delivery_area_id + pickup_store_id OpenBazar does not store.'
  }
};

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

// Parse a courier booking response defensively. Only a payload with a
// recognisable non-empty waybill / tracking code counts; anything else is
// treated as unavailable so an unverified endpoint can never inject an
// invented waybill.
function parseBookingResult(data) {
  if (!data || typeof data !== 'object') return null;
  const body = data.data && typeof data.data === 'object' ? data.data : data;
  const consignment = body.consignment && typeof body.consignment === 'object'
    ? body.consignment
    : body;
  const waybill = String(
    consignment.tracking_code
    ?? consignment.consignment_id
    ?? consignment.tracking_id
    ?? body.tracking_code
    ?? body.consignment_id
    ?? body.tracking_id
    ?? ''
  ).trim();
  if (!waybill) return null;
  const trackingUrl = String(
    consignment.tracking_link
    ?? consignment.tracking_url
    ?? body.tracking_link
    ?? body.tracking_url
    ?? ''
  ).trim();
  return { waybill, trackingUrl: trackingUrl || '' };
}

function orderAddress(order) {
  const a = order.shippingAddress || {};
  return [a.fullAddress, a.upazila, a.district, a.division]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');
}

function orderCustomerName(order) {
  return String(
    order.guestCustomer?.name
    || order.shippingAddress?.fullName
    || 'Customer'
  ).trim();
}

function orderCustomerPhone(order) {
  const raw = order.guestCustomer?.phone || order.paymentInfo?.phone || '';
  return normalizeBdMobile(raw) || String(raw).trim();
}

// ── Steadfast ───────────────────────────────────────────────────────────────
// POST https://portal.packzy.com/api/v1/create_order — see header:
// documented in Steadfast's published API guide, NOT live-tested.
async function createSteadfastConsignment(order) {
  const apiKey = process.env.STEADFAST_API_KEY;
  const secretKey = process.env.STEADFAST_SECRET_KEY;
  if (!apiKey || !secretKey) return { available: false, reason: 'not-configured' };
  try {
    const codAmount = order.paymentMethod === 'COD' ? Math.round(Number(order.total || 0)) : 0;
    const itemDescription = (order.products || [])
      .map((item) => item.name || '')
      .filter(Boolean)
      .join(', ')
      .slice(0, 255);
    const res = await fetchWithTimeout('https://portal.packzy.com/api/v1/create_order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-key': apiKey,
        'secret-key': secretKey
      },
      body: JSON.stringify({
        invoice: String(order._id),
        recipient_name: orderCustomerName(order).slice(0, 100),
        recipient_phone: orderCustomerPhone(order),
        recipient_address: orderAddress(order).slice(0, 250),
        cod_amount: codAmount,
        item_description: itemDescription,
        total_lot: (order.products || []).reduce((sum, item) => sum + Number(item.quantity || 1), 0),
        delivery_type: 0
      })
    });
    if (!res.ok) return { available: false, reason: `http-${res.status}` };
    const parsed = parseBookingResult(await res.json().catch(() => null));
    if (!parsed) return { available: false, reason: 'unrecognised-response' };
    return { available: true, courier: 'Steadfast', ...parsed };
  } catch {
    return { available: false, reason: 'request-failed' };
  }
}

// ── Pathao ──────────────────────────────────────────────────────────────────
// UNVERIFIED (see header). Order creation needs a merchant store and
// recipient city/zone/area IDs that OpenBazar does not collect, so this
// connector is disabled until PATHAO_STORE_ID is set AND the caller can
// supply resolvable Pathao location IDs. It performs no HTTP call today.
async function createPathaoConsignment(order) {
  const clientId = process.env.PATHAO_CLIENT_ID;
  const clientSecret = process.env.PATHAO_CLIENT_SECRET;
  const storeId = process.env.PATHAO_STORE_ID;
  if (!clientId || !clientSecret) return { available: false, reason: 'not-configured' };
  if (!storeId) return { available: false, reason: 'needs-store-id' };
  // Order carries no Pathao city/zone/area IDs (division/district/upazila
  // are free text, not Pathao location IDs) — booking cannot be built.
  return { available: false, reason: 'needs-location-mapping' };
}

// ── RedX ────────────────────────────────────────────────────────────────────
// Endpoint documented on RedX's own developer page (see header), but parcel
// creation needs a delivery_area_id and a pickup_store_id that OpenBazar
// does not store, so this connector is disabled until REDX_PICKUP_STORE_ID
// is set AND the delivery area can be resolved. No HTTP call is made today.
async function createRedXConsignment(order) {
  const apiKey = process.env.REDX_API_KEY;
  const pickupStoreId = process.env.REDX_PICKUP_STORE_ID;
  if (!apiKey) return { available: false, reason: 'not-configured' };
  if (!pickupStoreId) return { available: false, reason: 'needs-pickup-store-id' };
  return { available: false, reason: 'needs-delivery-area-id' };
}

const CONSIGNMENT_CREATORS = {
  Pathao: createPathaoConsignment,
  Steadfast: createSteadfastConsignment,
  RedX: createRedXConsignment
};

/**
 * Attempt to book a parcel with the courier for this order.
 * Never throws. Returns { available: false, reason } when the API is
 * disabled, the courier is unconfigured, its prerequisites are missing,
 * the call fails, or the response cannot be parsed — the caller must fall
 * back to a manual waybill. On success returns
 * { available: true, courier, waybill, trackingUrl }.
 *
 * @param {string} courier - one of API_COURIERS ('Pathao' | 'Steadfast' | 'RedX')
 * @param {object} order - the OpenBazar order document
 */
async function createConsignment(courier, order) {
  try {
    if (!isCourierApiEnabled()) return { available: false, reason: 'api-disabled' };
    const create = CONSIGNMENT_CREATORS[courier];
    if (!create) return { available: false, reason: 'no-connector' };
    return await create(order);
  } catch {
    return { available: false, reason: 'request-failed' };
  }
}

module.exports = {
  API_COURIERS,
  COURIER_VERIFICATION,
  isCourierApiEnabled,
  createConsignment
};
