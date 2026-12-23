/* Osho Audio Player — Offline Shell Service Worker
 * BUILD_ID is stamped by build.sh from docs/index.html + manifest hash.
 * Rule: Cache same-origin app shell ONLY. Never intercept cross-origin audio or .br fetches.
 */
const BUILD_ID = 'v-f3bffd432b';
const CACHE_NAME = `osho-shell-${BUILD_ID}`;
const CORE_SHELL = ['./', './index.html', './manifest.webmanifest'];
const OPTIONAL_ASSETS = ['./icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Bypass GitHub Pages 10-minute HTTP cache when installing a new build
    await Promise.all(
      CORE_SHELL.map(async url => {
        const res = await fetch(new Request(url, { cache: 'no-cache' }));
        if (res.ok) await cache.put(url, res);
      })
    );
    await Promise.all(
      OPTIONAL_ASSETS.map(async url => {
        try {
          const res = await fetch(new Request(url, { cache: 'no-cache' }));
          if (res.ok) await cache.put(url, res);
        } catch {}
      })
    );
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith('osho-shell-') && k !== CACHE_NAME)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin MP3 byte ranges, GitHub raw .br archive, or external CDNs
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname === '/sw.js') return;

  // Navigation requests (including ?series= / ?collection= deep links): cache-first index.html
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = (await cache.match('./index.html', { ignoreSearch: true }))
        || (await cache.match('./', { ignoreSearch: true }));
      if (cached) return cached;
      return fetch(req);
    })());
    return;
  }

  // Same-origin static assets (manifest, icons): cache-first with network fallback
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  })());
});
