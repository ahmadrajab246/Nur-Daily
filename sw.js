// Minimal service worker — its only job is to satisfy browsers' "installable"
// requirement (a registered SW with a fetch handler). It deliberately does NOT
// cache app files, so every visit always loads your latest deployed version
// instead of a stale cached copy.
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
