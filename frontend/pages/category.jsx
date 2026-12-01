import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import MarketplaceLayout from '../components/MarketplaceLayout';
import ProductCard from '../components/ProductCard';
import SEO from '../components/SEO';
import { getApiBase } from '../utils/apiBase';
import { getLang, t } from '../utils/i18n';

const API_BASE = getApiBase();
// Phase 2: server-side pagination — never fetch the whole catalogue.
const PAGE_SIZE = 24;

function buildParams(query) {
  const params = new URLSearchParams();
  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== '' && value !== undefined && value !== null) params.set(key, value);
  });
  return params;
}

function toStringOrEmpty(v) {
  return typeof v === 'string' ? v : (v == null ? '' : String(v));
}

function getSiteUrl() {
  const base = process.env.NEXT_PUBLIC_FRONTEND_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://open-bazar.me';
  return base.replace(/\/$/, '');
}

export default function Category({ initialProducts = [], initialLoading = true, initialQuery = null, initialTotal = 0, initialTotalPages = 1 }) {
  const router = useRouter();
  const [products, setProducts] = useState(initialProducts);
  const [loading, setLoading] = useState(initialLoading);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [lang, setLangState] = useState('en');
  useEffect(() => { setLangState(getLang()); }, []);

  const query = useMemo(() => {
    // When SSR provides initialQuery, prefer it on first render to avoid hydration mismatch.
    const source = (router.isReady ? router.query : initialQuery) || {};
    return {
      category: toStringOrEmpty(source.category),
      brand: toStringOrEmpty(source.brand),
      minPrice: toStringOrEmpty(source.minPrice),
      maxPrice: toStringOrEmpty(source.maxPrice),
      rating: toStringOrEmpty(source.rating),
      saleType: toStringOrEmpty(source.saleType),
      trustedSeller: toStringOrEmpty(source.trustedSeller),
      // Phase 4 — OpenBazar Choice filter (?choice=true).
      choice: toStringOrEmpty(source.choice),
      sort: toStringOrEmpty(source.sort) || 'newest',
      q: toStringOrEmpty(source.q),
      page: Math.max(Number(source.page) || 1, 1),
    };
  }, [router.isReady, router.query, initialQuery]);

  useEffect(() => {
    const params = buildParams({ ...query, page: query.page, limit: PAGE_SIZE });

    setLoading(true);
    fetch(`${API_BASE}/products?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        setProducts(Array.isArray(data.products) ? data.products : (Array.isArray(data) ? data : []));
        // Total + page count come from the API (getAllProducts returns
        // { products, total, page, totalPages }) — never inferred locally.
        setTotal(Number(data.total ?? 0));
        setTotalPages(Math.max(Number(data.totalPages ?? 1), 1));
      })
      .catch(() => { setProducts([]); setTotal(0); setTotalPages(1); })
      .finally(() => setLoading(false));
  }, [query]);

  const updateFilter = (field, value) => {
    const next = { ...router.query, [field]: value };
    if (!value) delete next[field];
    // Any filter change restarts at page 1.
    delete next.page;
    router.push({ pathname: '/category', query: next });
  };

  const goToPage = (page) => {
    const next = { ...router.query, page: String(Math.min(Math.max(page, 1), totalPages)) };
    if (Number(next.page) <= 1) delete next.page;
    router.push({ pathname: '/category', query: next });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Numbered-page window (max 7 buttons) around the current page.
  const pageNumbers = (() => {
    const pages = [];
    const start = Math.max(1, Math.min(query.page - 3, totalPages - 6));
    const end = Math.min(totalPages, start + 6);
    for (let n = Math.max(1, start); n <= end; n++) pages.push(n);
    return pages;
  })();

  const siteUrl = getSiteUrl();
  const canonicalBase = `${siteUrl}/category`;

  const hasAnyFilter = Boolean(query.brand || query.minPrice || query.maxPrice || query.rating || query.saleType || query.trustedSeller);
  const noindex = hasAnyFilter;

  const pageLabel = query.q
    ? `Search: ${query.q}`
    : (query.category ? query.category : 'All Products');

  const seoTitle = pageLabel;
  const seoDescription = query.q
    ? `Search results for "${query.q}" on OpenBazar. Browse verified sellers and fast delivery across Bangladesh.`
    : query.category
      ? `Buy ${query.category} products from verified sellers on OpenBazar. Secure payments and fast delivery.`
      : 'Browse all products on OpenBazar. Shop from verified sellers with secure payments and fast delivery.';
  const seoKeywords = undefined;

  const canonicalUrl = query.category
    ? `${canonicalBase}?category=${encodeURIComponent(query.category)}`
    : query.q
      ? `${canonicalBase}?q=${encodeURIComponent(query.q)}`
      : canonicalBase;

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: siteUrl },
        { '@type': 'ListItem', position: 2, name: 'Shop', item: canonicalBase },
        ...(query.category ? [{ '@type': 'ListItem', position: 3, name: query.category, item: canonicalUrl }] : []),
        ...(query.q ? [{
          '@type': 'ListItem',
          position: query.category ? 4 : 3,
          name: `Search: ${query.q}`,
          item: `${canonicalBase}?q=${encodeURIComponent(query.q)}`
        }] : [])
      ]
    }
  ];

  return (
    <MarketplaceLayout>
      <SEO
        title={seoTitle}
        description={seoDescription}
        canonical={canonicalUrl}
        noindex={noindex}
        jsonLd={jsonLd}
        keywords={seoKeywords}
      />
      <div className="mx-auto grid max-w-7xl gap-4 px-4 py-6 md:grid-cols-[280px_1fr] md:px-6">
        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="mb-4 text-lg font-bold text-brand-700">{t('filters', lang)}</h2>

          <FilterField label={t('category', lang)}>
            <select value={query.category} onChange={(e) => updateFilter('category', e.target.value)} className="input">
              <option value="">{t('allCategories', lang)}</option>
              <option value="Electronics">Electronics</option>
              <option value="Fashion">Fashion</option>
              <option value="Beauty">Beauty</option>
              <option value="Home & Living">Home & Living</option>
              <option value="Sports">Sports</option>
              <option value="Toys">Toys</option>
              <option value="Grocery">Grocery</option>
              <option value="Food">Food</option>
            </select>
          </FilterField>

          <FilterField label={t('brand', lang)}>
            <input value={query.brand} onChange={(e) => updateFilter('brand', e.target.value)} className="input" placeholder="e.g. Samsung" />
          </FilterField>

          <FilterField label={t('priceRange', lang)}>
            <div className="grid grid-cols-2 gap-2">
              <input value={query.minPrice} onChange={(e) => updateFilter('minPrice', e.target.value)} className="input" placeholder="Min" type="number" />
              <input value={query.maxPrice} onChange={(e) => updateFilter('maxPrice', e.target.value)} className="input" placeholder="Max" type="number" />
            </div>
          </FilterField>

          <FilterField label={t('minRating', lang)}>
            <select value={query.rating} onChange={(e) => updateFilter('rating', e.target.value)} className="input">
              <option value="">{t('anyRating', lang)}</option>
              <option value="4">4★ & above</option>
              <option value="3">3★ & above</option>
              <option value="2">2★ & above</option>
            </select>
          </FilterField>

          <FilterField label={t('saleType', lang)}>
            <select value={query.saleType} onChange={(e) => updateFilter('saleType', e.target.value)} className="input">
              <option value="">{t('allSaleTypes', lang)}</option>
              <option value="sale">{t('flashSaleDiscounts', lang)}</option>
              <option value="preorder">{t('preorder', lang)}</option>
              <option value="sale,preorder">{t('saleAndPreorder', lang)}</option>
              <option value="regular">{t('regular', lang)}</option>
            </select>
          </FilterField>

          <FilterField label={t('sellerType', lang)}>
            <select value={query.trustedSeller} onChange={(e) => updateFilter('trustedSeller', e.target.value)} className="input">
              <option value="">{t('allSellers', lang)}</option>
              <option value="true">{t('trustedSellers', lang)}</option>
            </select>
          </FilterField>
        </aside>

        <section>
          {/* Phase 4 — collect vouchers from the category page too. */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-700/20 bg-brand-50 p-4">
            <p className="text-sm font-bold text-brand-700">
              🎟️ Collect vouchers — apply up to 1 platform + 1 seller voucher per order at checkout.
            </p>
            <Link href="/vouchers" className="rounded-full bg-brand-700 px-4 py-2 text-xs font-black text-white hover:bg-brand-800 transition">
              Voucher Centre →
            </Link>
          </div>
          {query.choice === 'true' && (
            <div className="mb-4 rounded-2xl border border-mango-200 bg-mango-50 p-4">
              <p className="text-sm font-black text-slate-900">✓ OpenBazar Choice</p>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Curated picks from verified sellers. Free delivery on 3+ Choice items in one order.
                1–3 day delivery applies only to Choice items marked “1–3 day delivery”.
              </p>
            </div>
          )}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-600">{t('showing', lang)} <span className="font-bold text-brand-700">{products.length}</span> {t('of', lang)} <span className="font-bold text-brand-700">{total}</span> {t('products', lang)}</p>
            <select value={query.sort} onChange={(e) => updateFilter('sort', e.target.value)} className="input w-[220px]">
              <option value="newest">{t('sortNewest', lang)}</option>
              <option value="price_asc">{t('sortPriceAsc', lang)}</option>
              <option value="price_desc">{t('sortPriceDesc', lang)}</option>
              <option value="top_rating">{t('sortTopRating', lang)}</option>
              <option value="top_sale">{t('sortTopSale', lang)}</option>
              <option value="popular">{t('sortPopular', lang)}</option>
            </select>
          </div>

          {loading ? (
            <p>{t('loadingProducts', lang)}</p>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <p className="text-lg font-bold text-ink">{t('noProductsMatch', lang)}</p>
              <p className="mt-1 text-sm text-slate-500">{t('tryDifferentOrClear', lang)}</p>
              <Link href="/category" className="mt-4 inline-block rounded-xl bg-mango-500 px-4 py-2 text-xs font-bold text-white hover:bg-mango-600 transition">
                {t('clearFilters', lang)}
              </Link>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((product) => <ProductCard key={product._id} product={product} />)}
              </div>

              {/* Server-side pagination: numbered pages + Prev/Next. */}
              {totalPages > 1 && (
                <nav className="mt-6 flex flex-wrap items-center justify-center gap-1.5" aria-label="Pagination">
                  <button
                    type="button"
                    onClick={() => goToPage(query.page - 1)}
                    disabled={query.page <= 1}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    ← Prev
                  </button>
                  {pageNumbers.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => goToPage(n)}
                      aria-current={n === query.page ? 'page' : undefined}
                      className={`rounded-lg border px-3 py-2 text-xs font-bold ${n === query.page ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => goToPage(query.page + 1)}
                    disabled={query.page >= totalPages}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next →
                  </button>
                </nav>
              )}
            </>
          )}
        </section>
      </div>
    </MarketplaceLayout>
  );
}

export async function getServerSideProps(ctx) {
  const query = ctx.query || {};
  const page = Math.max(Number(query.page) || 1, 1);
  const params = buildParams({
    category: toStringOrEmpty(query.category),
    brand: toStringOrEmpty(query.brand),
    minPrice: toStringOrEmpty(query.minPrice),
    maxPrice: toStringOrEmpty(query.maxPrice),
    rating: toStringOrEmpty(query.rating),
    saleType: toStringOrEmpty(query.saleType),
    trustedSeller: toStringOrEmpty(query.trustedSeller),
    choice: toStringOrEmpty(query.choice),
    sort: toStringOrEmpty(query.sort) || 'newest',
    q: toStringOrEmpty(query.q),
    page,
    limit: PAGE_SIZE,
  });

  let initialProducts = [];
  let initialLoading = true;
  let initialTotal = 0;
  let initialTotalPages = 1;
  try {
    const res = await fetch(`${API_BASE}/products?${params.toString()}`);
    const data = await res.json();
    initialProducts = Array.isArray(data?.products) ? data.products : (Array.isArray(data) ? data : []);
    initialTotal = Number(data?.total ?? 0);
    initialTotalPages = Math.max(Number(data?.totalPages ?? 1), 1);
    initialLoading = false;
  } catch {
    initialProducts = [];
    initialLoading = false;
  }

  return {
    props: {
      initialProducts,
      initialLoading,
      initialTotal,
      initialTotalPages,
      initialQuery: {
        category: toStringOrEmpty(query.category),
        brand: toStringOrEmpty(query.brand),
        minPrice: toStringOrEmpty(query.minPrice),
        maxPrice: toStringOrEmpty(query.maxPrice),
        rating: toStringOrEmpty(query.rating),
        saleType: toStringOrEmpty(query.saleType),
        trustedSeller: toStringOrEmpty(query.trustedSeller),
        sort: toStringOrEmpty(query.sort) || 'newest',
        q: toStringOrEmpty(query.q),
        page,
      }
    }
  };
}

function FilterField({ label, children }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
