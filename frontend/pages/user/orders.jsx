import Link from 'next/link';
import { useEffect, useState } from 'react';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import SEO from '../../components/SEO';
import { useStore } from '../../components/StoreProvider';
import { resolveImageSrc } from '../../utils/resolveImageSrc';
import SmartImage from '../../components/SmartImage';
import { getApiBase } from '../../utils/apiBase';
import ReturnRequestForm, { ReturnStatusBadge, deliveredInfo } from '../../components/ReturnForm';

const API_BASE = getApiBase();

const STATUS_STEPS = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'];

const STATUS_COLOR = {
  pending: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  paid: 'bg-brand-100 text-brand-700 border-brand-200',
  confirmed: 'bg-brand-100 text-brand-700 border-brand-200',
  processing: 'bg-purple-100 text-purple-700 border-purple-200',
  shipped: 'bg-cyan-100 text-cyan-700 border-cyan-200',
  delivered: 'bg-green-100 text-green-700 border-green-200',
  returned: 'bg-orange-100 text-orange-700 border-orange-200',
  cancelled: 'bg-red-100 text-red-700 border-red-200'
};

const STATUS_LABEL = {
  pending: '🕐 Order Placed',
  paid: '💳 Payment Received',
  confirmed: '✅ Confirmed',
  processing: '📦 Processing',
  shipped: '🚚 Shipped',
  delivered: '🎉 Delivered',
  returned: '↩ Returned',
  cancelled: '❌ Cancelled'
};

function TrackingProgress({ status }) {
  const currentIdx = STATUS_STEPS.indexOf(status);
  if (status === 'returned') {
    return (
      <div className="mt-4 rounded-xl bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-700">
        ↩ This order was returned.
      </div>
    );
  }
  if (status === 'cancelled') {
    return (
      <div className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">
        ❌ This order was cancelled.
      </div>
    );
  }
  return (
    <div className="mt-4">
      <div className="flex items-center">
        {STATUS_STEPS.map((step, i) => {
          const done = i <= currentIdx;
          const active = i === currentIdx;
          return (
            <div key={step} className="flex flex-1 items-center">
              <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all
                ${done ? 'bg-mango-500 text-white' : 'bg-slate-200 text-slate-400'}
                ${active ? 'ring-2 ring-mango-500 ring-offset-1' : ''}`}>
                {done ? '✓' : i + 1}
              </div>
              {i < STATUS_STEPS.length - 1 && (
                <div className={`h-1 flex-1 transition-all ${i < currentIdx ? 'bg-mango-500' : 'bg-slate-200'}`} />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        {STATUS_STEPS.map((step) => (
          <span key={step} className="text-center capitalize">{step}</span>
        ))}
      </div>
    </div>
  );
}

export default function UserOrders() {
  const { token } = useStore();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [myReturns, setMyReturns] = useState({});
  const [returnFormOrderId, setReturnFormOrderId] = useState(null);

  const cancelOrder = async (orderId) => {
    if (!confirm('Are you sure you want to cancel this order?')) return;
    setCancelling(orderId);
    try {
      const res = await fetch(`${API_BASE}/orders/my/${orderId}/cancel`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setOrders((prev) => prev.map((o) => o._id === orderId ? { ...o, status: 'cancelled' } : o));
      setMessage('✅ Order cancelled successfully.');
    } catch (err) {
      setMessage(err.message || 'Failed to cancel order');
    } finally {
      setCancelling(null);
    }
  };

  useEffect(() => {
    if (!token) {
      setMessage('Please login to view your orders.');
      setLoading(false);
      return;
    }
    fetch(`${API_BASE}/orders/my`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : (Array.isArray(data?.orders) ? data.orders : []);
        setOrders(list);
        if (!list.length) setMessage('No orders yet. Start shopping!');
      })
      .catch(() => setMessage('Failed to load orders. Try again.'))
      .finally(() => setLoading(false));
    // Returns for these orders (own returns only — never another buyer's).
    fetch(`${API_BASE}/returns/my`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((data) => {
        const map = {};
        (Array.isArray(data?.returns) ? data.returns : []).forEach((ret) => {
          const oid = typeof ret.order === 'object' ? ret.order?._id : ret.order;
          if (oid) map[oid] = ret;
        });
        setMyReturns(map);
      })
      .catch(() => {});
  }, [token]);

  return (
    <MarketplaceLayout>
      <SEO title="My Orders" description="Track and manage your OpenBazar orders." canonical="/user/orders" noindex />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="mb-6 flex items-center justify-between gap-3">
          <h1 className="text-3xl font-black">My Orders</h1>
          <Link href="/category" className="rounded-xl bg-mango-500 px-4 py-2 text-sm font-semibold text-white hover:bg-mango-600">
            + Shop More
          </Link>
        </div>

        {loading && (
          <div className="flex items-center gap-2 py-10 text-center text-sm text-slate-500">
            <span className="mx-auto animate-pulse text-2xl">⏳</span>
          </div>
        )}

        {!loading && message && !orders.length && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 py-16 text-center">
            <p className="text-4xl">🛍️</p>
            <p className="mt-3 font-semibold text-slate-700">{message}</p>
            {!token && (
              <Link href="/login" className="mt-4 inline-block rounded-xl bg-mango-500 px-6 py-2 text-sm font-semibold text-white hover:bg-mango-600">
                Login
              </Link>
            )}
            <Link href="/category" className="mt-3 inline-block rounded-xl border border-slate-300 px-6 py-2 text-sm font-semibold hover:bg-slate-100">
              Browse Products
            </Link>
          </div>
        )}

        {!loading && orders.length > 0 && (
          <div className="space-y-4">
            {orders.map((order) => {
              const items = order.products || [];
              const subtotal = Number(order.subtotal ?? 0);
              const discount = Number(order.discountTotal ?? order.discount ?? order.appliedCoupon?.discountAmount ?? 0);
              const delivery = Number(order.deliveryCharge ?? 0);
              const total = Number(order.total ?? 0);
              const tracking = order.tracking || {};
              const isOpen = expanded === order._id;
              const ret = myReturns[order._id];
              const returnInfo = deliveredInfo(order);
              const canRequestReturn = order.status === 'delivered' && returnInfo.withinWindow && !ret;

              return (
                <article key={order._id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  {/* ── Header ── */}
                  <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
                    <div>
                      <p className="font-mono text-xs text-slate-400">#{String(order._id).slice(-8).toUpperCase()}</p>
                      <p className="text-sm font-semibold text-slate-700">{new Date(order.createdAt).toLocaleString('en-BD')}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full border px-3 py-1 text-xs font-bold ${STATUS_COLOR[order.status] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                        {STATUS_LABEL[order.status] || order.status}
                      </span>
                      {ret && <ReturnStatusBadge ret={ret} />}
                      <span className="text-lg font-black text-mango-600">৳{total.toFixed(0)}</span>
                    </div>
                  </div>

                  {/* ── Progress bar ── */}
                  <div className="px-5 pb-2">
                    <TrackingProgress status={order.status} />
                  </div>

                  {/* ── Courier tracking banner (if set) ── */}
                  {tracking.trackingId && (
                    <div className="mx-5 mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-mango-50 px-4 py-3 text-sm">
                      <span className="text-xl">🚚</span>
                      <div className="flex-1">
                        <p className="font-semibold text-mango-700">{tracking.courierService || 'Courier'} — Parcel ID: <span className="font-mono">{tracking.trackingId}</span></p>
                        {tracking.trackingUrl && (
                          <a href={tracking.trackingUrl} target="_blank" rel="noreferrer" className="text-xs text-mango-600 underline hover:text-mango-700">
                            Track on courier website →
                          </a>
                        )}
                      </div>
                      {tracking.trackingUrl && (
                        <a href={tracking.trackingUrl} target="_blank" rel="noreferrer"
                          className="rounded-lg bg-mango-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-mango-600">
                          Track Now
                        </a>
                      )}
                    </div>
                  )}

                  {/* ── Toggle details ── */}
                  <button
                    onClick={() => setExpanded(isOpen ? null : order._id)}
                    className="flex w-full items-center justify-between px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <span>{items.length} item{items.length !== 1 ? 's' : ''} · {order.paymentMethod}</span>
                    <span className="text-mango-600">{isOpen ? '▲ Hide details' : '▼ View details'}</span>
                  </button>

                  {/* ── Expanded details ── */}
                  {isOpen && (
                    <div className="border-t border-slate-100 px-5 pb-5 pt-4">
                      {/* Item list */}
                      <ul className="space-y-3">
                        {items.map((item, i) => {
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
                                <p className="text-sm font-semibold">{name}</p>
                                <p className="text-xs text-slate-500">Qty: {qty}</p>
                              </div>
                              <p className="font-bold">৳{(price * qty).toFixed(0)}</p>
                            </li>
                          );
                        })}
                      </ul>

                      {/* Price breakdown */}
                      <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-sm">
                        <div className="flex justify-between text-slate-500">
                          <span>Subtotal</span><span>৳{subtotal.toFixed(0)}</span>
                        </div>
                        {discount > 0 && (
                          <div className="flex justify-between text-green-600">
                            <span>Coupon {order.appliedCoupon?.code ? `(${order.appliedCoupon.code})` : 'Discount'}</span>
                            <span>-৳{discount.toFixed(0)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-slate-500">
                          <span>Delivery</span>
                          <span>{delivery === 0 ? '🎁 Free' : `৳${delivery.toFixed(0)}`}</span>
                        </div>
                        <div className="flex justify-between border-t border-slate-100 pt-2 font-black text-slate-800">
                          <span>Total</span><span>৳{total.toFixed(0)}</span>
                        </div>
                      </div>

                      {/* Shipping & payment */}
                      <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-2">
                        {order.shippingAddress?.fullAddress && (
                          <div className="rounded-lg bg-slate-50 p-2">
                            <p className="font-semibold text-slate-600">📍 Shipping Address</p>
                            <p>{order.shippingAddress.fullAddress}</p>
                            {order.shippingAddress.upazila && <p>{order.shippingAddress.upazila}, {order.shippingAddress.district}</p>}
                          </div>
                        )}
                        <div className="rounded-lg bg-slate-50 p-2">
                          <p className="font-semibold text-slate-600">💳 Payment</p>
                          <p>{order.paymentMethod}</p>
                          {order.paymentInfo?.transactionId && <p className="font-mono">TX: {order.paymentInfo.transactionId}</p>}
                        </div>
                      </div>

                      {/* Invoice */}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Link
                          href={`/invoice/${order._id}`}
                          target="_blank"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50/80 px-3.5 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-100 transition"
                        >
                          📄 View / Print Invoice
                        </Link>
                        <Link href={`/track/${order._id}`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition">
                          🔍 Track Order
                        </Link>
                        {['pending', 'confirmed'].includes(order.status) && (
                          <button
                            onClick={() => cancelOrder(order._id)}
                            disabled={cancelling === order._id}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
                            {cancelling === order._id ? '⏳ Cancelling...' : '❌ Cancel Order'}
                          </button>
                        )}
                        {canRequestReturn && (
                          <button
                            onClick={() => setReturnFormOrderId(returnFormOrderId === order._id ? null : order._id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100">
                            ↩ Request return ({returnInfo.daysLeft} day{returnInfo.daysLeft === 1 ? '' : 's'} left)
                          </button>
                        )}
                      </div>

                      {/* Return status / form — returns within 7 days of delivery */}
                      {ret && (
                        <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                          <p className="font-semibold text-slate-700">Return: {ret.status}</p>
                          <p className="mt-0.5">Reason: {ret.reason} · Requested {new Date(ret.requestedAt || ret.createdAt).toLocaleString('en-BD')}</p>
                          {ret.status === 'rejected' && ret.rejectReason && <p className="mt-0.5 text-red-600">Seller note: {ret.rejectReason}</p>}
                          {ret.status === 'refunded' && ret.refund?.amount != null && (
                            <p className="mt-0.5 text-green-700">Refunded ৳{Number(ret.refund.amount).toFixed(0)} via {ret.refund.method}{ret.refund.transactionRef ? ` · Ref: ${ret.refund.transactionRef}` : ''}</p>
                          )}
                        </div>
                      )}
                      {returnFormOrderId === order._id && canRequestReturn && (
                        <ReturnRequestForm
                          order={order}
                          token={token}
                          onCancel={() => setReturnFormOrderId(null)}
                          onSubmitted={(created) => {
                            setMyReturns((prev) => ({ ...prev, [order._id]: created }));
                            setReturnFormOrderId(null);
                            setMessage('✅ Return requested. The seller will review it.');
                          }}
                        />
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </MarketplaceLayout>
  );
}
