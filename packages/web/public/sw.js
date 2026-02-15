// __SW_PRECACHE_MANIFEST__ and __SW_CACHE_VERSION__ are replaced at build time
// by the sw-precache Vite plugin. In dev, they remain as literal strings and
// the fallbacks below provide sensible defaults.
/* eslint-disable no-undef */
const PRECACHE_URLS =
  typeof __SW_PRECACHE_MANIFEST__ !== 'undefined'
    ? __SW_PRECACHE_MANIFEST__
    : ['/', '/index.html'];
const CACHE_NAME =
  typeof __SW_CACHE_VERSION__ !== 'undefined'
    ? __SW_CACHE_VERSION__
    : 'winston-dev';
/* eslint-enable no-undef */

const SHARE_CACHE = 'winston-share';

// Install: precache all app shell assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
});

// Activate: purge old caches (any cache not matching current version)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Handle share target POST
  if (url.pathname === '/share' && event.request.method === 'POST') {
    event.respondWith(
      (async () => {
        const formData = await event.request.formData();
        const shareData = {
          title: formData.get('title') || '',
          text: formData.get('text') || '',
          url: formData.get('url') || '',
        };
        const cache = await caches.open(SHARE_CACHE);
        await cache.put('share-data', new Response(JSON.stringify(shareData)));
        return Response.redirect('/?shared=true', 303);
      })()
    );
    return;
  }

  // Pass API and WebSocket requests straight to network
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) {
    return;
  }

  // Network-first for all navigation and asset requests.
  // On success, update the cache. On failure, serve from cache.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (event.request.method === 'GET' && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || caches.match('/'))
      )
  );
});

// Allow the client to trigger skipWaiting when the user accepts an update
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
