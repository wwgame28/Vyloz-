const CACHE = 'dont-look-back-v1';
const LOCAL = ['./','./index.html','./styles.css','./game.js','./manifest.webmanifest','./assets/icon-192.png','./assets/icon-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(LOCAL))));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request).then(response => {
    if (event.request.method === 'GET') {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(()=>{});
    }
    return response;
  }).catch(() => caches.match('./index.html'))));
});
