// /sitemap.xml — real dynamic sitemap for OpenBazar.
//
// Small catalogue (the normal case): a single <urlset> with static pages,
// all categories, all approved+active products and all approved seller
// storefronts, fetched live from the backend API — never hardcoded.
//
// Large catalogue: if the total URL count would exceed 50,000, this file
// becomes a sitemap INDEX pointing at /sitemap-main.xml (static +
// categories + sellers) and /sitemap-products.xml?page=N chunk files
// (1,000 products each). Google/Bing read the index the same way.

import {
  MAX_URLS,
  PRODUCT_CHUNK,
  STATIC_PAGES,
  CATEGORIES,
  staticUrls,
  categoryUrls,
  productUrls,
  sellerUrls,
  buildUrlset,
  buildSitemapIndex,
  fetchAllProducts,
  fetchSellers,
  fetchJson,
} from '../utils/sitemap';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://openbazar.onrender.com/api';
const FRONTEND_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || 'https://open-bazar.me').replace(/\/$/, '');

function SiteMap() {
  // getServerSideProps handles the response
}

export async function getServerSideProps({ res }) {
  const today = new Date().toISOString().split('T')[0];

  // Cheap count first: one product + the (small) seller list.
  const [firstPage, sellers] = await Promise.all([
    fetchJson(`${API_BASE}/products?page=1&limit=1`, {}),
    fetchSellers(API_BASE),
  ]);
  const productTotal = Number(firstPage?.total || 0);
  const otherCount = STATIC_PAGES.length + CATEGORIES.length + sellers.length;

  let xml;
  if (productTotal + otherCount > MAX_URLS) {
    // Catalogue too big for one file — serve an index instead.
    const chunks = Math.ceil(productTotal / PRODUCT_CHUNK);
    const files = ['sitemap-main.xml'];
    for (let n = 1; n <= chunks; n += 1) files.push(`sitemap-products.xml?page=${n}`);
    xml = buildSitemapIndex(FRONTEND_URL, files);
  } else {
    // productTotal 0 means the API is down (firstPage fell back to {})
    // or the catalogue is genuinely empty — either way there is nothing
    // to fetch, and a second fetchAllProducts call would only add
    // another ~5s timeout wait on a dead API.
    const { products } = productTotal > 0
      ? await fetchAllProducts(API_BASE, MAX_URLS - otherCount)
      : { products: [] };
    xml = buildUrlset([
      ...staticUrls(FRONTEND_URL, today),
      ...categoryUrls(FRONTEND_URL, today),
      ...productUrls(FRONTEND_URL, products, today),
      ...sellerUrls(FRONTEND_URL, sellers, today),
    ]);
  }

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.write(xml);
  res.end();

  return { props: {} };
}

export default SiteMap;
