const CACHE_NAME = 'fitflow-iphone17-v1.1.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/data.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Same-origin GitHub Pages assets: Stale-While-Revalidate + ignoreSearch so ?source=pwa works 100% offline
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then((cached) => {
        const networkFetch = fetch(event.request, { cache: 'no-cache' })
          .then((response) => {
            if (response && response.status === 200) {
              const clone = response.clone();
              // Store clean URL without query string for HTML shell consistency
              const cacheReq = url.pathname.endsWith('.html') || url.pathname.endsWith('/')
                ? new Request(url.origin + url.pathname)
                : event.request;
              caches.open(CACHE_NAME).then((cache) => cache.put(cacheReq, clone));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => new Response('', { status: 204 }));
    })
  );
});
