import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import MarketplaceLayout from '../components/MarketplaceLayout';
import { useStore } from '../components/StoreProvider';
import SEO from '../components/SEO';
import { getApiBase } from '../utils/apiBase';
import { getLang, t } from '../utils/i18n';

const API_BASE = getApiBase();

export default function OrderSuccess() {
  const router = useRouter();
  const { clearCoupon, clearCart, token: userToken, user } = useStore();
  const { orderId, token: queryToken } = router.query;
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  // Guest per-order access token (never displayed in the UI).
  const [guestToken, setGuestToken] = useState('');
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);

  useEffect(() => {
    // Clear coupon and cart on success arrival (Phase 2: clearCart()).
    clearCoupon?.();
    clearCart?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolve the guest access token: ?token= from checkout first,
  // falling back to the per-order sessionStorage key checkout stored.
  useEffect(() => {
    if (!orderId) return;
    const qt = typeof queryToken === 'string' ? queryToken : '';
    let tok = qt;
    if (!tok) {
      try { tok = sessionStorage.getItem(`ob_order_token_${orderId}`) || ''; } catch { /* ignore */ }
    }
    if (qt) {
      try { sessionStorage.setItem(`ob_order_token_${orderId}`, qt); } catch { /* ignore */ }
    }
    setGuestToken(tok);
  }, [orderId, queryToken]);

  useEffect(() => {
    if (!orderId) return;
    const qs = guestToken ? `?token=${encodeURIComponent(guestToken)}` : '';
    fetch(`${API_BASE}/orders/track/${orderId}${qs}`, {
      headers: userToken ? { Authorization: `Bearer ${userToken}` } : {},
    })
      .then((r) => r.json())
      .then((data) => { if (data._id) setOrder(data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [orderId, guestToken, userToken]);

  const tokenQs = guestToken ? `?token=${encodeURIComponent(guestToken)}` : '';
  const trackHref = orderId ? `/track/${orderId}${tokenQs}` : '/track';
  const invoiceHref = orderId ? `/invoice/${orderId}${tokenQs}` : '/';

  return (
    <MarketplaceLayout>
      <SEO title={t('orderPlacedTitle', lang)} description="Your order was placed successfully." canonical="/order-success" noindex />
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        {/* Animated checkmark */}
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-green-100">
          <svg className="h-12 w-12 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>

        <h1 className="mt-6 text-3xl font-black text-slate-800">{t('orderPlacedTitle', lang)}</h1>
        <p className="mt-2 text-slate-500">{t('orderPlacedThanks', lang)}</p>

        {orderId && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm">
            <p className="text-xs text-slate-400">{t('orderIdLabel', lang)}</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-slate-700">{orderId}</p>

            {!loading && order && (
              <>
                <div className="mt-4 space-y-1 text-sm">
                  {(order.products || []).map((item, i) => (
                    <div key={i} className="flex justify-between">
                      <span className="text-slate-600">{item.name || item.product?.name || 'Product'} × {item.quantity || 1}</span>
                      <span className="font-semibold">৳{(Number(item.price || 0) * Number(item.quantity || 1)).toFixed(0)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 border-t border-slate-100 pt-3 text-sm">
                  <div className="flex justify-between font-black text-slate-800">
                    <span>{t('totalPaid', lang)}</span>
                    <span className="text-mango-600">৳{Number(order.total || 0).toFixed(0)}</span>
                  </div>
                </div>
                <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  💳 Payment: <strong>{order.paymentMethod}</strong>
                  {order.paymentMethod !== 'COD' && ` — ${t('awaitingVerification', lang)}`}
                </div>
              </>
            )}
          </div>
        )}

        <div className="mt-8 flex flex-wrap gap-3 justify-center">
          {orderId && (
            <>
              <Link href={trackHref}
                className="btn-primary px-6 py-3 shadow-sm">
                🔍 {t('trackOrder', lang)}
              </Link>
              <Link href={invoiceHref} target="_blank"
                className="btn-brand px-6 py-3 shadow-sm">
                📄 {t('viewInvoice', lang)}
              </Link>
            </>
          )}
          <Link href="/user/orders"
            className="rounded-xl border border-slate-300 px-6 py-3 text-sm font-semibold hover:bg-slate-50">
            📦 {t('myOrders', lang)}
          </Link>
          <Link href="/category"
            className="rounded-xl border border-slate-300 px-6 py-3 text-sm font-semibold hover:bg-slate-50">
            🛍️ {t('continueShopping', lang)}
          </Link>
        </div>

        {/* Optional create-account offer for guests (Phase 2). The order is
            already placed — this is never forced. Login stays only for
            My Orders history. */}
        {!user && orderId && (
          <div className="mt-8 rounded-2xl border border-brand-200 bg-brand-50 p-5 text-left">
            <p className="text-sm font-bold text-brand-700">{t('createAccountTitle', lang)}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{t('createAccountDesc', lang)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/login?redirect=/user/orders"
                className="rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white hover:bg-brand-800">
                {t('createAccountBtn', lang)}
              </Link>
              <Link href="/login?redirect=/user/orders"
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                {t('signInBtn', lang)}
              </Link>
            </div>
          </div>
        )}

        <p className="mt-8 text-xs text-slate-400">
          A confirmation will be sent to your email. Questions? <Link href="/contact" className="text-mango-600 hover:underline">{t('contactUs', lang)}</Link>
        </p>
      </main>
    </MarketplaceLayout>
  );
}
