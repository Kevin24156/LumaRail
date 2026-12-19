/* global self, caches */
const CACHE = 'lumarail-offline-v1';
const ASSETS = new Map([
  ['/offline.html', 'text/html'],
  ['/icons/icon-192.png', 'image/png'],
  ['/icons/icon-512.png', 'image/png'],
  ['/icons/maskable-512.png', 'image/png'],
  ['/icons/apple-touch-icon.png', 'image/png'],
]);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all([...ASSETS].map(async ([path, type]) => {
      const response = await fetch(new URL(path, self.location.origin), { credentials: 'omit', cache: 'reload', redirect: 'error' });
      if (!response.ok || !response.headers.get('content-type')?.startsWith(type)) throw new Error('Invalid offline asset');
      await cache.put(path, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('lumarail-offline-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
  // Only install-time public files have a cache entry. No runtime cache writes,
  // no auth cookies during precache, no API, signed media, or job data.
  if (!url.search && ASSETS.has(url.pathname)) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(url.pathname)) || fetch(request))());
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(request, { cache: 'no-store' }); }
      catch {
        const offline = await (await caches.open(CACHE)).match('/offline.html');
        return offline || new Response('You are offline. Reconnect to access LumaRail.', { status: 503 });
      }
    })());
  }
});
