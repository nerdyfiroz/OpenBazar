import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import SEO from '../../components/SEO';
import { getLang, t } from '../../utils/i18n';

// Guest order lookup: order ID + optional per-order access token.
// Routes to /track/[id], carrying ?token= when the shopper has one
// (from their order-confirmation link). Signed-in owners do not need
// a token — /track/[id] sends their JWT instead. The token is never
// displayed back in the UI.
export default function TrackLookup() {
  const router = useRouter();
  const [orderId, setOrderId] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);

  const submit = (e) => {
    e.preventDefault();
    const id = orderId.trim();
    if (!id) { setError(t('orderIdLabel', lang)); return; }
    const qs = token.trim() ? `?token=${encodeURIComponent(token.trim())}` : '';
    router.push(`/track/${encodeURIComponent(id)}${qs}`);
  };

  return (
    <MarketplaceLayout>
      <SEO title={t('trackOrderTitle', lang)} description="Track your OpenBazar order by order ID." canonical="/track" noindex />
      <main className="mx-auto max-w-xl px-4 py-12">
        <h1 className="text-3xl font-black text-slate-900">{t('trackLookupTitle', lang)}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">{t('trackLookupDesc', lang)}</p>

        <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <label htmlFor="track-order-id" className="mb-1 block text-sm font-semibold text-slate-700">
              {t('orderIdLabel', lang)}
            </label>
            <input
              id="track-order-id"
              required
              className="input font-mono"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="e.g. 691234567890abcdef12345"
              autoComplete="off"
            />
          </div>

          <div>
            <label htmlFor="track-token" className="mb-1 block text-sm font-semibold text-slate-700">
              {t('accessTokenLabel', lang)}
            </label>
            <input
              id="track-token"
              type="password"
              autoComplete="off"
              className="input font-mono"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="••••••••"
            />
            <p className="mt-1 text-xs text-slate-500">{t('accessTokenHint', lang)}</p>
          </div>

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">{error}</p>
          )}

          <button type="submit" className="btn-primary w-full py-3">
            🔍 {t('trackButton', lang)}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">
          <Link href="/user/orders" className="text-mango-600 hover:underline">{t('myOrders', lang)}</Link>
          {' · '}
          <Link href="/contact" className="text-mango-600 hover:underline">{t('contactUs', lang)}</Link>
        </p>
      </main>
    </MarketplaceLayout>
  );
}
