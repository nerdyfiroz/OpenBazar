import Link from 'next/link';
import { useEffect, useState } from 'react';
import MarketplaceLayout from '../components/MarketplaceLayout';
import ProductCard from '../components/ProductCard';
import { resolveImageSrc } from '../utils/resolveImageSrc';
import SmartImage from '../components/SmartImage';
import SEO from '../components/SEO';
import { getApiBase } from '../utils/apiBase';
import { DELIVERY, DELIVERY_SUMMARY } from '../utils/delivery';
import { effectivePriceOf } from '../utils/price';
import { getLang, t } from '../utils/i18n';

const API_BASE = getApiBase();

function getSiteUrl() {
  const base = process.env.NEXT_PUBLIC_FRONTEND_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://open-bazar.me';
  return base.replace(/\/$/, '');
}

const SHOP_CATEGORIES = [
  { label: 'Electronics', emoji: '📱' },
  { label: 'Fashion', emoji: '👗' },
  { label: 'Beauty', emoji: '💄' },
  { label: 'Home & Living', emoji: '🏠' },
  { label: 'Sports', emoji: '⚽' },
  { label: 'Toys', emoji: '🧸' },
  { label: 'Grocery', emoji: '🛒' },
  { label: 'Food', emoji: '🍔' },
];

// Single static hero — one offer, one CTA, no rotation.
function HeroBanner({ lang }) {
  return (
    <div className="relative flex min-h-[380px] flex-col justify-center overflow-hidden rounded-3xl bg-brand-700 p-8 text-white shadow-xl md:p-12">
      <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl pointer-events-none" />

      <div className="relative z-10 max-w-xl">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3.5 py-1 text-xs font-black tracking-wider uppercase backdrop-blur-md border border-white/20">
          🛍️ OpenBazar — Bangladesh
        </span>
        <h1 className="mt-4 text-3xl font-black tracking-tight md:text-5xl leading-tight">
          {t('heroTitle', lang)}
        </h1>
        <p className="mt-3 text-sm md:text-base text-white/90 leading-relaxed font-medium">
          {t('heroSubtitle', lang)} {DELIVERY_SUMMARY}
        </p>
        <Link
          href="/category"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-mango-500 px-6 py-3 text-xs md:text-sm font-extrabold text-white shadow-lg hover:bg-mango-600 active:scale-95 transition-all duration-200"
        >
          <span>{t('exploreCollection', lang)}</span>
          <span>→</span>
        </Link>
      </div>
    </div>
  );
}

export default function Home({
  initialProducts = [],
  initialFlashSale = { status: 'inactive', count: 0, nextEndsAt: null },
  initialSalesAndPreorders = [],
  initialFeaturedPromo = { code: 'OPEN100', title: 'VIP Promo Code', subtitle: 'Use promo code below at checkout to unlock instant discounts.', type: 'fixed', value: 100 },
}) {
  const [products, setProducts] = useState(initialProducts);
  const [flashSale, setFlashSale] = useState(initialFlashSale);
  const [flashSaleEndsIn, setFlashSaleEndsIn] = useState('00:00:00');
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [salesAndPreorders, setSalesAndPreorders] = useState(initialSalesAndPreorders);
  // Phase 4 — OpenBazar Choice (curated collection).
  const [choiceProducts, setChoiceProducts] = useState([]);
  const [featuredPromo, setFeaturedPromo] = useState(initialFeaturedPromo);
  const [copiedCoupon, setCopiedCoupon] = useState(false);
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);

  useEffect(() => {
    fetch(`${API_BASE}/dashboard/visit`, { method: 'POST' }).catch(() => {});

    if (!initialProducts?.length) {
      fetch(`${API_BASE}/products?limit=24`)
        .then((r) => r.json())
        .then((data) => setProducts(Array.isArray(data.products) ? data.products : (Array.isArray(data) ? data : [])))
        .catch(() => setProducts([]));
    }

    if (!initialFlashSale?.nextEndsAt && initialFlashSale?.status !== 'active') {
      fetch(`${API_BASE}/dashboard/flash-sale`)
        .then((r) => r.json())
        .then((data) => setFlashSale({ status: data?.status || 'inactive', count: Number(data?.count || 0), nextEndsAt: data?.nextEndsAt || null }))
        .catch(() => {});
    }

    if (!initialSalesAndPreorders?.length) {
      fetch(`${API_BASE}/products?saleType=sale,preorder&limit=8`)
        .then((r) => r.json())
        .then((data) => setSalesAndPreorders(Array.isArray(data.products) ? data.products : []))
        .catch(() => setSalesAndPreorders([]));
    }

    // Phase 4 — Choice collection (only products an admin marked Choice).
    fetch(`${API_BASE}/products?choice=true&limit=8`)
      .then((r) => r.json())
      .then((data) => setChoiceProducts(Array.isArray(data.products) ? data.products : []))
      .catch(() => setChoiceProducts([]));

    fetch(`${API_BASE}/coupons/featured`)
      .then((r) => r.json())
      .then((data) => {
        if (data?.code) {
          setFeaturedPromo(data);
        }
      })
      .catch(() => {});

    try {
      const rv = JSON.parse(localStorage.getItem('ob_recently_viewed') || '[]');
      setRecentlyViewed(Array.isArray(rv) ? rv.slice(0, 6) : []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const update = () => {
      if (!flashSale.nextEndsAt) { setFlashSaleEndsIn('00:00:00'); return; }
      const diff = Math.max(0, new Date(flashSale.nextEndsAt).getTime() - Date.now());
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setFlashSaleEndsIn(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    };
    update();
    const iv = setInterval(update, 1000);
    return () => clearInterval(iv);
  }, [flashSale.nextEndsAt]);

  const featured = products.slice(0, 8);
  const trending = products.slice(8, 16);

  const copyCoupon = (code) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      setCopiedCoupon(true);
      setTimeout(() => setCopiedCoupon(false), 2000);
    }
  };

  const siteUrl = getSiteUrl();
  const homeJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'OpenBazar',
      url: siteUrl,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'OpenBazar',
      url: siteUrl,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${siteUrl}/category?q={search_term_string}`,
        'query-input': 'required name=search_term_string'
      }
    }
  ];

  return (
    <MarketplaceLayout>
      <SEO
        title="OpenBazar — Online Shopping Marketplace in Bangladesh"
        description="Shop electronics, fashion, beauty, home & groceries from sellers on OpenBazar. Cash on Delivery, bKash, Nagad & Rocket, with delivery across Bangladesh."
        canonical="/"
        jsonLd={homeJsonLd}
      />

      {/* ── Top Hero Bento Showcase ── */}
      <section className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <div className="grid gap-4 lg:grid-cols-[1fr_310px] items-stretch">
          <HeroBanner lang={lang} />

          {/* Bento Side Cards */}
          <div className="flex flex-col gap-4">
            {/* Flash Sale Spotlight Card */}
            <div className="flex-1 flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 rounded-full bg-mango-50 px-3 py-1 text-[11px] font-black text-mango-600 uppercase tracking-wider">
                    <span className="h-2 w-2 rounded-full bg-mango-500 animate-ping" />
                    ⚡ {t('flashDrops', lang)}
                  </span>
                  {flashSale.status === 'active' && <span className="text-xs font-bold text-mango-600">LIVE</span>}
                </div>

                <div className="mt-4">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{t('campaignEndsIn', lang)}</p>
                  <p className="mt-1 text-3xl font-black tracking-widest text-slate-900 font-mono">
                    {flashSaleEndsIn}
                  </p>
                </div>

                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  {flashSale.status === 'active'
                    ? `🔥 Limited stocks with direct price drops across ${flashSale.count} items.`
                    : 'Exclusive daily flash drops with limited stock discounts in Bangladesh.'}
                </p>
              </div>

              <Link
                href="/category?saleType=sale,preorder"
                className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-mango-500 py-3 text-xs font-black text-white shadow-md shadow-mango-500/20 hover:bg-mango-600 hover:scale-[1.02] active:scale-[0.98] transition duration-200"
              >
                <span>{t('viewFlashDeals', lang)}</span>
                <span>→</span>
              </Link>
            </div>

            {/* Free Delivery Benefit Card */}
            <div className="rounded-3xl bg-brand-700 p-5 text-white shadow-sm flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-white/80">
                  <span>🎁</span>
                  <span>Super Saver Offer</span>
                </div>
                <h4 className="mt-0.5 text-lg font-black leading-tight">{t('freeDeliveryTitle', lang)}</h4>
                <p className="text-xs text-white/80 mt-0.5">{t('freeDeliveryDesc', lang)}</p>
              </div>
              <Link
                href="/category"
                className="flex-shrink-0 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-brand-700 shadow hover:bg-brand-50 transition"
              >
                {t('shopNow', lang)}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── Trust Strip — honest claims only ── */}
      <div className="border-y border-slate-200/80 bg-white/80 backdrop-blur-sm py-3 text-xs font-bold text-slate-700">
        <div className="mx-auto max-w-7xl px-4 flex flex-wrap items-center justify-around gap-4 md:px-6">
          <div className="flex items-center gap-2">
            <span className="text-base">🚚</span>
            <span>{DELIVERY_SUMMARY}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base">💳</span>
            <span>Cash on Delivery, bKash, Nagad &amp; Rocket</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base">↩️</span>
            <span>{t('returnsDesc', lang)}</span>
          </div>
        </div>
      </div>

      {/* ── Categories Grid ── */}
      <section className="mx-auto max-w-7xl px-4 py-8 md:px-6">
        <div className="mb-5 flex items-end justify-between">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-brand-700">Curated Collections</span>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">{t('exploreCategories', lang)}</h2>
          </div>
          <Link href="/category" className="text-xs font-extrabold text-mango-600 hover:text-mango-700 transition flex items-center gap-1">
            <span>{t('viewAll', lang)}</span>
            <span>→</span>
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {SHOP_CATEGORIES.map((cat) => (
            <Link
              key={cat.label}
              href={`/category?category=${encodeURIComponent(cat.label)}`}
              className="group relative flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-4 text-center shadow-[0_2px_8px_rgba(0,0,0,0.02)] transition-all duration-300 hover:-translate-y-1 hover:border-brand-700/40 hover:shadow-[0_12px_24px_rgba(20,83,45,0.12)]"
            >
              <div className="mt-2 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-2xl text-white shadow-md transition-transform duration-300 group-hover:scale-110">
                {cat.emoji}
              </div>
              <p className="mt-2.5 text-xs font-black text-slate-800 group-hover:text-brand-700 transition-colors">
                {cat.label}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Flash Sales & Pre-orders ── */}
      {salesAndPreorders.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-4 md:px-6">
          <div className="mb-5 flex items-center justify-between rounded-2xl bg-mango-50 p-4 border border-mango-100">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mango-500 text-lg text-white shadow-md shadow-mango-500/20">
                ⚡
              </span>
              <div>
                <h2 className="text-lg md:text-xl font-black text-slate-900">{t('flashDealsTitle', lang)}</h2>
                <p className="text-xs text-slate-500">{t('flashDealsDesc', lang)}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/vouchers"
                className="rounded-full bg-brand-700 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-brand-800 transition"
              >
                🎟️ Voucher Centre
              </Link>
              <Link
                href="/category?saleType=sale,preorder"
                className="rounded-full bg-white px-4 py-2 text-xs font-black text-mango-600 shadow-sm border border-mango-100 hover:bg-mango-50 transition"
              >
                {t('seeAllDrops', lang)} →
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {salesAndPreorders.map((p) => <ProductCard key={p._id} product={p} />)}
          </div>
        </section>
      )}

      {/* ── Featured Products ── */}
      <section className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        <div className="mb-5 flex items-end justify-between">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-brand-700">Hand-Picked Picks</span>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">{t('featuredProducts', lang)}</h2>
          </div>
          <Link href="/category" className="text-xs font-extrabold text-mango-600 hover:text-mango-700 transition flex items-center gap-1">
            <span>{t('browseAll', lang)}</span>
            <span>→</span>
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map((p) => <ProductCard key={p._id} product={p} />)}
        </div>
      </section>

      {/* ── Promo Tri-Banner ── */}
      <section className="mx-auto max-w-7xl px-4 py-4 md:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="group relative overflow-hidden rounded-3xl bg-brand-700 p-6 text-white shadow-md">
            <span className="text-3xl">🚚</span>
            <h3 className="mt-3 text-xl font-black">{t('deliveryTitle', lang)}</h3>
            <p className="mt-1 text-xs text-white/80 leading-relaxed">{DELIVERY_SUMMARY}</p>
            <Link href="/category" className="mt-4 inline-flex items-center gap-1 text-xs font-black text-white underline hover:text-white/80 transition">
              <span>{t('orderNow', lang)}</span>
              <span>→</span>
            </Link>
          </div>

          <div className="group relative overflow-hidden rounded-3xl bg-mango-500 p-6 text-white shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-3xl">✨</span>
              {featuredPromo?.value && (
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-black text-white backdrop-blur-xs">
                  {featuredPromo.type === 'percentage' ? `${featuredPromo.value}% OFF` : `৳${featuredPromo.value} OFF`}
                </span>
              )}
            </div>
            <h3 className="mt-3 text-xl font-black">{featuredPromo?.title || 'VIP Promo Code'}</h3>
            <p className="mt-1 text-xs text-white/80 leading-relaxed">
              {featuredPromo?.subtitle || 'Use promo code below at checkout to unlock instant discounts.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <span className="rounded-xl bg-white/20 px-3.5 py-1.5 text-xs font-mono font-black tracking-wider text-white border border-white/20">
                {featuredPromo?.code || 'OPEN100'}
              </span>
              <button
                type="button"
                onClick={() => copyCoupon(featuredPromo?.code || 'OPEN100')}
                className="rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-brand-700 shadow hover:bg-slate-100 hover:scale-105 active:scale-95 transition duration-150"
              >
                {copiedCoupon ? 'Copied! ✓' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="group relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-md">
            <span className="text-3xl">🏪</span>
            <h3 className="mt-3 text-xl font-black">{t('becomeSellerTitle', lang)}</h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">{t('becomeSellerDesc', lang)}</p>
            <Link href="/become-seller" className="mt-4 inline-flex items-center gap-1 rounded-xl bg-mango-500 px-4 py-1.5 text-xs font-black text-white hover:bg-mango-600 transition shadow">
              <span>{t('startSelling', lang)}</span>
              <span>→</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── Trending Deals ── */}
      {trending.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-6 md:px-6">
          <div className="mb-5 flex items-end justify-between">
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-mango-600">Popular Demands</span>
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">🔥 {t('trendingNow', lang)}</h2>
            </div>
            <Link href="/category?sort=popular" className="text-xs font-extrabold text-mango-600 hover:text-mango-700 transition flex items-center gap-1">
              <span>{t('viewAll', lang)}</span>
              <span>→</span>
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {trending.map((p) => <ProductCard key={p._id} product={p} />)}
          </div>
        </section>
      )}

      {/* ── OpenBazar Choice (Phase 4) ── */}
      {choiceProducts.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-6 md:px-6">
          <div className="mb-5 flex items-end justify-between flex-wrap gap-3">
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-brand-700">Curated by OpenBazar</span>
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">✓ OpenBazar Choice</h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-500 leading-relaxed">
                Hand-picked products from verified sellers. Free delivery on 3+ Choice items in one order.
                1–3 day delivery applies only to Choice items marked “1–3 day delivery” — not to every Choice product.
              </p>
            </div>
            <Link href="/category?choice=true" className="text-xs font-extrabold text-mango-600 hover:text-mango-700 transition flex items-center gap-1">
              <span>{t('viewAll', lang)}</span>
              <span>→</span>
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {choiceProducts.map((p) => <ProductCard key={p._id} product={p} />)}
          </div>
        </section>
      )}

      {/* ── Recently Viewed ── */}
      {recentlyViewed.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-6 md:px-6">
          <h2 className="mb-4 text-lg font-extrabold text-slate-800 flex items-center gap-2">
            <span>👁️</span>
            <span>{t('recentlyViewed', lang)}</span>
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {recentlyViewed.map((p) => (
              <Link
                key={p._id}
                href={`/product/${p._id}`}
                className="group rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md hover:border-brand-700/40"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-slate-50">
                  <SmartImage
                    src={resolveImageSrc(p.images?.[0] || p.photos?.[0] || p.image || p.thumbnail)}
                    alt={p.name}
                    fill
                    sizes="(max-width: 640px) 50vw, 16vw"
                    className="object-cover group-hover:scale-105 transition duration-300"
                  />
                </div>
                <p className="mt-2 line-clamp-1 text-xs font-bold text-slate-700 group-hover:text-brand-700 transition">
                  {p.name}
                </p>
                <p className="mt-0.5 text-xs font-black text-slate-900">
                  ৳{Number(effectivePriceOf(p)).toFixed(0)}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── Why OpenBazar ── */}
      <section className="mx-auto max-w-7xl px-4 py-12 md:px-6">
        <div className="text-center mb-8">
          <span className="text-xs font-black uppercase tracking-wider text-brand-700">The OpenBazar Difference</span>
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight mt-1">{t('whyShop', lang)}</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: '🚚', title: t('deliveryTitle', lang), desc: DELIVERY_SUMMARY },
            { icon: '💳', title: t('codTitle', lang), desc: t('codDesc', lang) },
            { icon: '↩️', title: t('returnsTitle', lang), desc: t('returnsDesc', lang) },
            { icon: '🎖️', title: t('verifiedSellersTitle', lang), desc: t('verifiedSellersDesc', lang) },
          ].map((f) => (
            <div
              key={f.title}
              className="rounded-3xl border border-slate-200/80 bg-white p-6 text-center shadow-sm transition hover:shadow-md hover:border-brand-700/40"
            >
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-2xl">
                {f.icon}
              </div>
              <h3 className="font-extrabold text-sm text-slate-900">{f.title}</h3>
              <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </MarketplaceLayout>
  );
}

export async function getServerSideProps() {
  const API_BASE = process.env.NEXT_PUBLIC_API_BASE || process.env.API_BASE || 'https://openbazar.onrender.com/api';

  const fetchJson = async (url) => {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  const [productsRes, flashSaleRes, salesRes, promoRes] = await Promise.all([
    fetchJson(`${API_BASE}/products?limit=24`),
    fetchJson(`${API_BASE}/dashboard/flash-sale`),
    fetchJson(`${API_BASE}/products?saleType=sale,preorder&limit=8`),
    fetchJson(`${API_BASE}/coupons/featured`),
  ]);

  const initialProducts = Array.isArray(productsRes?.products)
    ? productsRes.products
    : (Array.isArray(productsRes) ? productsRes : []);

  const initialFlashSale = flashSaleRes
    ? { status: flashSaleRes?.status || 'inactive', count: Number(flashSaleRes?.count || 0), nextEndsAt: flashSaleRes?.nextEndsAt || null }
    : { status: 'inactive', count: 0, nextEndsAt: null };

  const initialSalesAndPreorders = Array.isArray(salesRes?.products) ? salesRes.products : [];

  const initialFeaturedPromo = promoRes?.code ? promoRes : {
    code: 'OPEN100',
    title: 'VIP Promo Code',
    subtitle: 'Use promo code below at checkout to unlock instant discounts.',
    type: 'fixed',
    value: 100
  };

  return {
    props: {
      initialProducts,
      initialFlashSale,
      initialSalesAndPreorders,
      initialFeaturedPromo,
    },
  };
}
