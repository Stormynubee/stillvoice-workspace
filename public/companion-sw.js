const cacheName = 'stillvoice-companion-shell';
const files = ['/phone/companion', '/landscape.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (!files.includes(url.pathname) && !url.pathname.startsWith('/assets/')) return;
  event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request)));
});
