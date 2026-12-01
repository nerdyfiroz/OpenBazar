// /sitemap-products.xml?page=N — one chunk (1,000 products) of the
// product sitemap. Referenced by the sitemap index (/sitemap.xml) when
// the catalogue is too big for a single file. Chunk numbers are 1-based.
//
// This is a plain page file with a query param (?page=N), NOT a dynamic
// [page] route: an earlier sitemap-products-[page].xml.js was listed in
// the build route table but returned 404 live, which would have left
// the sitemap index linking to dead files.

import {
  PRODUCT_CHUNK,
  productUrls,
  buildUrlset,
  fetchProductChunk,
} from '../utils/sitemap';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://openbazar.onrender.com/api';
const FRONTEND_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || 'https://open-bazar.me').replace(/\/$/, '');

function SiteMapProducts() {
  // getServerSideProps handles the response
}

export async function getServerSideProps({ res, query }) {
  const today = new Date().toISOString().split('T')[0];
  const chunk = Math.max(Number(query?.page) || 1, 1);
  const products = await fetchProductChunk(API_BASE, chunk);
  const xml = buildUrlset(productUrls(FRONTEND_URL, products, today));

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.write(xml);
  res.end();

  return { props: {} };
}

export default SiteMapProducts;
