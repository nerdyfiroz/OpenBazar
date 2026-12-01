import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import { resolveImageSrc } from '../../utils/resolveImageSrc';
import SmartImage from '../../components/SmartImage';
import { getApiBase } from '../../utils/apiBase';
import { DELIVERY_SUMMARY } from '../../utils/delivery';
import { useStore } from '../../components/StoreProvider';
import SEO from '../../components/SEO';
import { getLang, t } from '../../utils/i18n';
import ReturnRequestForm, { ReturnStatusBadge, deliveredInfo } from '../../components/ReturnForm';

const API_BASE = getApiBase();

const STATUS_STEPS = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'];

const STATUS_COLOR = {
  pending: 'bg-yellow-100 text-yellow-700',
  paid: 'bg-brand-100 text-brand-700',
  confirmed: 'bg-brand-100 text-brand-700',
  processing: 'bg-purple-100 text-purple-700',
  shipped: 'bg-cyan-100 text-cyan-700',
  delivered: 'bg-green-100 text-green-700',
  returned: 'bg-orange-100 text-orange-700',
  cancelled: 'bg-red-100 text-red-700'
};

// Translated status labels (badge + progress steps). Descriptions in
// STATUS_INFO below remain English — see i18n coverage note.
const STATUS_LABEL_KEY = {
  pending: 'statusPending', paid: 'statusPaid', confirmed: 'statusConfirmed',
  processing: 'statusProcessing', shipped: 'statusShipped',
  delivered: 'statusDelivered', cancelled: 'statusCancelled', returned: 'statusReturned',
};

const STATUS_INFO = {
  pending: { icon: '🕐', label: 'Order Placed', desc: 'Your order has been placed and is waiting for confirmation.' },
  paid: { icon: '💳', label: 'Payment Received', desc: 'Payment has been verified.' },
  confirmed: { icon: '✅', label: 'Confirmed', desc: 'Seller has confirmed your order and is preparing it.' },
  processing: { icon: '📦', label: 'Processing', desc: 'Your order is being packed and prepared for shipment.' },
  shipped: { icon: '🚚', label: 'Shipped', desc: 'Your parcel is on its way! Check courier tracking below.' },
  delivered: { icon: '🎉', label: 'Delivered', desc: 'Your order has been delivered. Enjoy your purchase!' },
  returned: { icon: '↩', label: 'Returned', desc: 'This order was returned.' },
  cancelled: { icon: '❌', label: 'Cancelled', desc: 'This order has been cancelled.' }
};

function ProgressBar({ status, lang }) {
  const currentIdx = STATUS_STEPS.indexOf(status);
  if (status === 'cancelled' || status === 'returned') return null;
  return (
    <div className="mt-6">
      <div className="flex items-center">
        {STATUS_STEPS.map((step, i) => {
          const done = i <= currentIdx;
          const active = i === currentIdx;
          const info = STATUS_INFO[step] || {};
          return (
            <div key={step} className="flex flex-1 flex-col items-center">
              <div className="flex w-full items-center">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-bold shadow transition-all
                  ${done ? 'bg-mango-500 text-white' : 'bg-slate-200 text-slate-400'}
                  ${active ? 'ring-4 ring-mango-500/30' : ''}`}>
                  {done ? info.icon || '✓' : i + 1}
                </div>
                {i < STATUS_STEPS.length - 1 && (
                  <div className={`h-1.5 flex-1 rounded-full transition-all ${i < currentIdx ? 'bg-mango-500' : 'bg-slate-200'}`} />
                )}
              </div>
              <p className={`mt-1.5 text-center text-[10px] font-semibold capitalize ${done ? 'text-mango-600' : 'text-slate-400'}`}>
                {t(STATUS_LABEL_KEY[step] || 'statusPending', lang)}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function TrackOrder() {
  const router = useRouter();
  const { id, token: queryToken } = router.query;
  const { token: userToken } = useStore();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [orderReturns, setOrderReturns] = useState([]);
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [waybillCopied, setWaybillCopied] = useState(false);
  // Guest per-order access token (never displayed in the UI).
  const [guestToken, setGuestToken] = useState('');
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);

  // Resolve the guest token: ?token= first, then the per-order
  // sessionStorage key checkout stored (ob_order_token_<orderId>).
  useEffect(() => {
    if (!id) return;
    const qt = typeof queryToken === 'string' ? queryToken : '';
    let tok = qt;
    if (!tok) {
      try { tok = sessionStorage.getItem(`ob_order_token_${id}`) || ''; } catch { /* ignore */ }
    }
    if (qt) {
      try { sessionStorage.setItem(`ob_order_token_${id}`, qt); } catch { /* ignore */ }
    }
    setGuestToken(tok);
  }, [id, queryToken]);

  useEffect(() => {
    if (!id) return;
    // Phase 2: append ?token= for guests — without it the backend
    // requireOrderAccess middleware returns 401. Signed-in owners send
    // their JWT instead; either proof is enough.
    const qs = guestToken ? `?token=${encodeURIComponent(guestToken)}` : '';
    fetch(`${API_BASE}/orders/track/${id}${qs}`, {
      headers: userToken ? { Authorization: `Bearer ${userToken}` } : {},
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.message && !data._id) throw new Error(data.message);
        setOrder(data);
      })
      .catch((e) => setError(e.message || t('orderNotFound', lang)))
      .finally(() => setLoading(false));
  }, [id, guestToken, userToken]);

  const tokenQs = guestToken ? `?token=${encodeURIComponent(guestToken)}` : '';
  const statusInfo = STATUS_INFO[order?.status] || STATUS_INFO.pending;
  const statusLabel = t(STATUS_LABEL_KEY[order?.status] || 'statusPending', lang);
  const tracking = order?.tracking || {};

  const copyWaybill = async () => {
    const waybill = tracking.trackingId || '';
    if (!waybill) return;
    try {
      await navigator.clipboard.writeText(waybill);
      setWaybillCopied(true);
      setTimeout(() => setWaybillCopied(false), 2000);
    } catch { /* clipboard unavailable — the waybill text is still visible */ }
  };
  const myReturn = orderReturns[0] || null;
  const returnInfo = order ? deliveredInfo(order) : { daysLeft: 0, withinWindow: false };
  const canRequestReturn = order?.status === 'delivered' && returnInfo.withinWindow && !myReturn;

  // Returns for this order — same access proof as tracking itself
  // (signed-in owner JWT, or the guest per-order access token).
  useEffect(() => {
    if (!id) return;
    const qs = guestToken ? `?token=${encodeURIComponent(guestToken)}` : '';
    fetch(`${API_BASE}/returns/order/${id}${qs}`, {
      headers: userToken ? { Authorization: `Bearer ${userToken}` } : {},
    })
      .then((r) => r.json())
      .then((data) => setOrderReturns(Array.isArray(data?.returns) ? data.returns : []))
      .catch(() => setOrderReturns([]));
  }, [id, guestToken, userToken]);

  return (
    <MarketplaceLayout>
      <SEO title={t('trackOrderTitle', lang)} description="Track your OpenBazar order." canonical={`/track/${id || ''}`} noindex />
      <main className="mx-auto max-w-3xl px-4 py-10">
        <div className="mb-4">
          <Link href="/user/orders" className="text-sm text-mango-600 hover:underline">← {t('myOrders', lang)}</Link>
        </div>

        <h1 className="text-3xl font-black">{t('trackOrderTitle', lang)}</h1>

        {loading && <p className="mt-8 text-center text-slate-500 animate-pulse">{t('loadingTracking', lang)}</p>}

        {error && (
          <div className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-600">
            <p className="text-3xl">❌</p>
            <p className="mt-2 font-semibold">{error}</p>
            <p className="mt-1 text-sm text-slate-500">Make sure the order ID is correct.</p>
          </div>
        )}

        {order && (
          <div className="mt-4 space-y-4">
            {/* Status card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-xs text-slate-400">Order #{String(order._id).slice(-8).toUpperCase()}</p>
                  <p className="text-xs text-slate-500">{new Date(order.createdAt).toLocaleString('en-BD')}</p>
                </div>
                <span className={`rounded-full px-4 py-1.5 text-sm font-bold ${STATUS_COLOR[order.status] || 'bg-slate-100 text-slate-600'}`}>
                  {statusInfo.icon} {statusLabel}
                </span>
              </div>

              <ProgressBar status={order.status} lang={lang} />

              <p className="mt-4 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">
                {statusInfo.desc}
              </p>

              {/* Returns — within 7 days of delivery; same access proof as tracking */}
              {myReturn && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-slate-700">Return request</p>
                    <ReturnStatusBadge ret={myReturn} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">Reason: {myReturn.reason} · Requested {new Date(myReturn.requestedAt || myReturn.createdAt).toLocaleString('en-BD')}</p>
                  {myReturn.status === 'rejected' && myReturn.rejectReason && (
                    <p className="mt-1 text-xs text-red-600">Seller note: {myReturn.rejectReason}</p>
                  )}
                  {myReturn.status === 'refunded' && myReturn.refund?.amount != null && (
                    <p className="mt-1 text-xs text-green-700">Refunded ৳{Number(myReturn.refund.amount).toFixed(0)} via {myReturn.refund.method}{myReturn.refund.transactionRef ? ` · Ref: ${myReturn.refund.transactionRef}` : ''}</p>
                  )}
                </div>
              )}
              {canRequestReturn && !showReturnForm && (
                <button
                  onClick={() => setShowReturnForm(true)}
                  className="mt-4 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-bold text-brand-700 hover:bg-brand-100"
                >
                  ↩ Request return ({returnInfo.daysLeft} day{returnInfo.daysLeft === 1 ? '' : 's'} left — within 7 days of delivery)
                </button>
              )}
              {canRequestReturn && showReturnForm && (
                <ReturnRequestForm
                  order={order}
                  token={userToken}
                  guestPhone={order.guestCustomer?.phone || ''}
                  onCancel={() => setShowReturnForm(false)}
                  onSubmitted={(created) => {
                    setOrderReturns([created]);
                    setShowReturnForm(false);
                  }}
                />
              )}
            </div>

            {/* Courier tracking — courier + waybill as stored on the order
                (seller-assigned, or booked via the courier API). The
                tracking link is shown ONLY when the courier returned one or
                the seller pasted one; otherwise the buyer follows the
                waybill on the courier's own site — no link is invented. */}
            {(tracking.courierService || tracking.trackingId) ? (
              <div className="rounded-2xl border border-brand-200 bg-brand-50 p-5 shadow-sm">
                <h2 className="mb-3 text-lg font-bold">🚚 {t('courierTracking', lang)}</h2>
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">Courier Service</p>
                    <p className="mt-0.5 text-base font-bold">{tracking.courierService || 'N/A'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">Parcel / Waybill ID</p>
                    {tracking.trackingId ? (
                      <div className="mt-0.5 flex items-center gap-2">
                        <p className="font-mono text-base font-bold text-brand-700">{tracking.trackingId}</p>
                        <button
                          type="button"
                          onClick={copyWaybill}
                          className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100"
                        >
                          {waybillCopied ? '✓ Copied' : '⧉ Copy'}
                        </button>
                      </div>
                    ) : (
                      <p className="mt-0.5 text-sm font-semibold text-slate-500">Waybill not recorded yet</p>
                    )}
                  </div>
                </div>
                {tracking.trackingUrl ? (
                  <a href={tracking.trackingUrl} target="_blank" rel="noreferrer"
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-bold text-white hover:bg-brand-800">
                    🔍 Track on Courier Website
                  </a>
                ) : tracking.trackingId ? (
                  <p className="mt-4 rounded-xl bg-white/70 px-4 py-2.5 text-xs text-slate-600">
                    Track this waybill on {tracking.courierService || 'the courier'}&apos;s website.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
                <p className="text-2xl">📦</p>
                <p className="mt-1">Courier tracking info will appear here once your order is shipped.</p>
              </div>
            )}

            {/* Order details */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-lg font-bold">{t('orderDetails', lang)}</h2>
              <ul className="space-y-3">
                {(order.products || []).map((item, i) => {
                  const prod = item.product || {};
                  const name = item.name || prod.name || 'Product';
                  const qty = Number(item.quantity || 1);
                  const price = Number(item.price || 0);
                  const img = resolveImageSrc(prod.images?.[0] || prod.photos?.[0]);
                  return (
                    <li key={i} className="flex items-center gap-3">
                      <div className="relative h-14 w-14 overflow-hidden rounded-lg bg-slate-100">
                        <SmartImage
                          src={img}
                          alt={name}
                          fill
                          sizes="56px"
                          className="object-cover"
                        />
                      </div>
                      <div className="flex-1">
                        <p className="font-semibold">{name}</p>
                        <p className="text-xs text-slate-500">× {qty}</p>
                      </div>
                      <p className="font-bold">৳{(price * qty).toFixed(0)}</p>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm">
                <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>৳{Number(order.subtotal || 0).toFixed(0)}</span></div>
                {Number(order.discountTotal || 0) > 0 && (
                  <div className="flex justify-between text-green-600"><span>Discount</span><span>-৳{Number(order.discountTotal).toFixed(0)}</span></div>
                )}
                <div className="flex justify-between text-slate-500">
                  <span>Delivery</span>
                  <span>{Number(order.deliveryCharge || 0) === 0 ? '🎁 Free' : `৳${Number(order.deliveryCharge).toFixed(0)}`}</span>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2 font-black"><span>Total</span><span>৳{Number(order.total || 0).toFixed(0)}</span></div>
              </div>
              <p className="mt-3 text-xs text-slate-500">{DELIVERY_SUMMARY}</p>

              {order.shippingAddress?.fullAddress && (
                <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm">
                  <p className="font-semibold text-slate-600">📍 {t('shippingTo', lang)}</p>
                  <p className="text-slate-600">{order.shippingAddress.fullAddress}</p>
                  {order.shippingAddress.upazila && (
                    <p className="text-slate-500">{order.shippingAddress.upazila}, {order.shippingAddress.district}, {order.shippingAddress.division}</p>
                  )}
                </div>
              )}

              <div className="mt-3 flex gap-2">
                <Link
                  href={`/invoice/${order._id}${tokenQs}`}
                  target="_blank"
                  className="flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-xs font-black text-brand-700 hover:bg-brand-100 transition shadow-xs"
                >
                  <span>📄</span>
                  <span>{t('viewInvoice', lang)}</span>
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>
    </MarketplaceLayout>
  );
}
