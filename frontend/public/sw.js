// OpenBazar service worker (Phase 4 PWA).
// What it does:
//   - Cache-first for same-origin static assets and product images, so
//     the app shell and browsed products work offline.
//   - Network-first for API calls — API responses are NEVER cached, and
//     authenticated responses are never stored. An offline API call just
//     fails through to the page's own error handling.
//   - Push: NOT configured. There is no push subscription and no push
//     server (see frontend/utils/push.js). The `push` handler below only
//     exists so a stray push event can never crash the worker; it shows
//     nothing. Do not claim push notifications work.
// Version the cache name when the shell changes.
const CACHE_VERSION = 'ob-v1';
const STATIC_CACHE = `ob-static-${CACHE_VERSION}`;
const IMAGE_CACHE = `ob-images-${CACHE_VERSION}`;

// App shell — cached on install so the app opens offline.
const SHELL_URLS = [
  '/',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/placeholder.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .catch(() => { /* offline at install time: shell caches on first use */ })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('ob-') && key !== STATIC_CACHE && key !== IMAGE_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  return url.pathname.startsWith('/api/');
}

function isStaticAsset(url) {
  return /\.(?:js|css|woff2?|ttf|otf|svg|ico)$/i.test(url.pathname)
    || url.pathname.startsWith('/_next/static/');
}

function isImage(url) {
  return /\.(?:png|jpe?g|webp|avif|gif)$/i.test(url.pathname)
    || url.pathname.startsWith('/icons/')
    || url.pathname === '/placeholder.svg';
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Only handle same-origin GETs. Cross-origin (CDN images, fonts) and
  // non-GET requests always go to the network untouched.
  if (request.method !== 'GET') return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // API: network-first, never cached (and never cache an authenticated
  // response even by accident — we simply never put() API responses).
  if (isApiRequest(url)) {
    event.respondWith(fetch(request).catch(() => Response.error()));
    return;
  }

  // Static assets: cache-first, refresh in the background.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        }).catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  // Images (including product images): cache-first with a bounded cache
  // so offline browsing keeps working; old entries are trimmed.
  if (isImage(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(IMAGE_CACHE).then(async (cache) => {
              await cache.put(request, copy);
              const keys = await cache.keys();
              if (keys.length > 200) {
                await cache.delete(keys[0]);
              }
            });
          }
          return res;
        }).catch(() => cached);
        return cached || network;
      })
    );
  }
});

// Push is NOT configured (no VAPID keys, no push backend). If a push
// ever arrives, do nothing — never show a notification we did not earn,
// and never crash the worker.
self.addEventListener('push', () => {
  // Intentionally empty: push notifications are not configured.
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
});
