// /sitemap-main.xml — the static + category + seller part of the sitemap.
// Referenced by the sitemap index (/sitemap.xml) when the catalogue is
// too big for a single file. Also works standalone.

import {
  staticUrls,
  categoryUrls,
  sellerUrls,
  buildUrlset,
  fetchSellers,
} from '../utils/sitemap';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://openbazar.onrender.com/api';
const FRONTEND_URL = (process.env.NEXT_PUBLIC_FRONTEND_URL || 'https://open-bazar.me').replace(/\/$/, '');

function SiteMapMain() {
  // getServerSideProps handles the response
}

export async function getServerSideProps({ res }) {
  const today = new Date().toISOString().split('T')[0];
  const sellers = await fetchSellers(API_BASE);
  const xml = buildUrlset([
    ...staticUrls(FRONTEND_URL, today),
    ...categoryUrls(FRONTEND_URL, today),
    ...sellerUrls(FRONTEND_URL, sellers, today),
  ]);

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.write(xml);
  res.end();

  return { props: {} };
}

export default SiteMapMain;
