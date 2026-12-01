const SHELL_CACHE = 'protectherzone-shell-v2';
const STATIC_ASSETS = ['/offline-112.html', '/manifest.webmanifest', '/icon.svg', '/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isCacheableStaticPath(pathname) {
  return (
    pathname === '/' ||
    pathname === '/offline-112.html' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/icon.svg' ||
    pathname.startsWith('/assets/')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    // Never queue or silently replay offline mutations (SOS, check-ins, shares).
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never cache private API data or token-bearing recipient links.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ack/') || url.pathname.startsWith('/invite/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('/offline-112.html')) || Response.error();
      }),
    );
    return;
  }

  if (!isCacheableStaticPath(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            const copy = networkResponse.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        }),
    ),
  );
});
