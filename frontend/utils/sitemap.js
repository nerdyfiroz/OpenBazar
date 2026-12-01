// Sitemap helpers — pure functions, no Next.js dependency, so they can
// be unit-tested with plain node (see the verification in seo-build.log).
//
// Rules:
// - Only URLs that really exist: static pages, the app's 8 categories,
//   approved+active products (the public /products endpoint already
//   filters isApproved + isActive) and approved seller storefronts.
// - lastmod comes from updatedAt wherever the record has one.
// - One sitemap file holds at most MAX_URLS (50,000) URLs. Above that,
//   sitemap.xml becomes a sitemap INDEX pointing at per-chunk files
//   (sitemap-main.xml + sitemap-products.xml?page=N, PRODUCT_CHUNK ids
//   each). The chunk route is a plain page file with a query param — an
//   earlier sitemap-products-[page].xml.js dynamic route was listed in
//   the build table but 404'd live, so it was replaced.

export const MAX_URLS = 50000;
export const PRODUCT_CHUNK = 1000;

// Per-request cap for every backend call in the sitemap path. The
// backend /api/products hangs (Mongoose buffering) when MongoDB is
// down, so without this the sitemap waited ~20s; with it a dead/slow
// API degrades to the static/category URLs within ~5s.
export const FETCH_TIMEOUT_MS = 5000;

// Must mirror SHOP_CATEGORIES in frontend/pages/index.jsx — the app has
// no categories API, so this list is the single source for the sitemap.
// If a category is added to the shop, add it here too.
export const CATEGORIES = [
  'Electronics',
  'Fashion',
  'Beauty',
  'Home & Living',
  'Sports',
  'Toys',
  'Grocery',
  'Food',
];

export const STATIC_PAGES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/category', changefreq: 'daily', priority: '0.9' },
  { path: '/vouchers', changefreq: 'daily', priority: '0.7' },
  { path: '/track', changefreq: 'weekly', priority: '0.5' },
  { path: '/become-seller', changefreq: 'weekly', priority: '0.7' },
  { path: '/about', changefreq: 'monthly', priority: '0.5' },
  { path: '/contact', changefreq: 'monthly', priority: '0.5' },
  { path: '/terms', changefreq: 'monthly', priority: '0.4' },
  { path: '/privacy-policy', changefreq: 'monthly', priority: '0.4' },
];

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function toDate(updatedAt, fallback) {
  if (!updatedAt) return fallback;
  const d = new Date(updatedAt);
  return Number.isNaN(d.getTime()) ? fallback : d.toISOString().split('T')[0];
}

export function urlTag({ loc, lastmod, changefreq, priority }) {
  return `
  <url>
    <loc>${escapeXml(loc)}</loc>
    ${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

export function staticUrls(frontendUrl, today) {
  return STATIC_PAGES.map((p) => urlTag({
    loc: `${frontendUrl}${p.path}`,
    lastmod: today,
    changefreq: p.changefreq,
    priority: p.priority,
  }));
}

export function categoryUrls(frontendUrl, today) {
  return CATEGORIES.map((cat) => urlTag({
    loc: `${frontendUrl}/category?category=${encodeURIComponent(cat)}`,
    lastmod: today,
    changefreq: 'daily',
    priority: '0.75',
  }));
}

export function productUrls(frontendUrl, products, today) {
  return products.map(({ _id, updatedAt }) => urlTag({
    loc: `${frontendUrl}/product/${_id}`,
    lastmod: toDate(updatedAt, today),
    changefreq: 'weekly',
    priority: '0.85',
  }));
}

export function sellerUrls(frontendUrl, sellers, today) {
  return sellers.map(({ _id, updatedAt }) => urlTag({
    loc: `${frontendUrl}/seller/${_id}`,
    lastmod: toDate(updatedAt, today),
    changefreq: 'weekly',
    priority: '0.65',
  }));
}

export function buildUrlset(urlEntries) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset
  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9
    http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd">
${urlEntries.join('')}
</urlset>`;
}

export function buildSitemapIndex(frontendUrl, files) {
  const entries = files.map((f) => `
  <sitemap>
    <loc>${escapeXml(`${frontendUrl}/${f}`)}</loc>
  </sitemap>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}
</sitemapindex>`;
}

// Server-side fetch with a safe fallback — a dead API must never break
// the sitemap response; it degrades to the static/category URLs.
// The timeout is the point: without it a hanging API (MongoDB down)
// stalls the sitemap for ~20s, past most crawlers' patience.
export async function fetchJson(url, fallback) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!r.ok) return fallback;
    return await r.json();
  } catch {
    return fallback;
  }
}

// All approved+active products, paginated. The public /products endpoint
// caps limit at 100, so this walks pages; it stops early when a page
// comes back short, and never fetches more than `max` records.
export async function fetchAllProducts(apiBase, max = MAX_URLS) {
  const out = [];
  let total = 0;
  let page = 1;
  for (;;) {
    const data = await fetchJson(`${apiBase}/products?page=${page}&limit=100`, {});
    const batch = Array.isArray(data?.products) ? data.products : [];
    if (page === 1) total = Number(data?.total || batch.length);
    out.push(...batch);
    if (batch.length < 100 || out.length >= max) break;
    page += 1;
  }
  return { products: out.slice(0, max), total };
}

// One chunk of products (PRODUCT_CHUNK records) for a chunk sitemap file.
// Chunk numbers are 1-based; chunk 1 = API pages 1..10, chunk 2 = 11..20, …
export async function fetchProductChunk(apiBase, chunk) {
  const firstPage = (chunk - 1) * (PRODUCT_CHUNK / 100) + 1;
  const pages = Array.from({ length: PRODUCT_CHUNK / 100 }, (_, i) => firstPage + i);
  const results = await Promise.all(
    pages.map((page) => fetchJson(`${apiBase}/products?page=${page}&limit=100`, {})),
  );
  const out = [];
  for (const data of results) {
    const batch = Array.isArray(data?.products) ? data.products : [];
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out.slice(0, PRODUCT_CHUNK);
}

export async function fetchSellers(apiBase) {
  const data = await fetchJson(`${apiBase}/auth/sellers/public`, []);
  return Array.isArray(data) ? data : [];
}
