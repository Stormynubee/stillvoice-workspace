const cacheName = 'stillvoice-companion-shell-v2';
const files = ['/phone/companion', '/landscape.png', '/companion-calm.json', '/companion.webmanifest', '/mark-192.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/phone/companion/state') return;
  const shell = files.includes(url.pathname) || url.pathname.startsWith('/assets/');
  if (!shell) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const response = await fetch(event.request);
    if (response.ok) await cache.put(event.request, response.clone());
    return response;
  }));
});
