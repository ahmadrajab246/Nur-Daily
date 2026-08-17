// NurDaily service worker — makes the app usable offline.
//
// Strategy:
// - App shell (index.html, manifest, icons) + the CDN font/icon libraries:
//   cache-first, but always re-fetch in the background and update the cache
//   ("stale-while-revalidate") so you're never stuck on an old version for
//   long, while still getting an instant load offline.
// - Everything else (Aladhan/AlQuran.cloud/gold-api/audio CDN calls): pure
//   network, no caching here — those already have their own cache in
//   localStorage (see fetchPrayerTimes/fetchSurahDetail/etc in the app),
//   which is a better fit for that kind of data than the Cache API.
//
// Bump CACHE_VERSION any time you deploy a change, so old clients pick up
// the new files instead of serving a stale cached shell forever.
const CACHE_VERSION = 'nurdaily-v1';
const SHELL_URLS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './favicon-32.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(SHELL_URLS)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isShellRequest(url) {
  return (
    url.origin === self.location.origin ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com' ||
    url.hostname === 'cdn.jsdelivr.net' ||
    url.hostname === 'unpkg.com'
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (!isShellRequest(url)) return;

  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const fresh = await network;
      return fresh || new Response('Offline and not yet cached.', { status: 503, statusText: 'Offline' });
    })
  );
});

// Prayer-time push notifications (see /api backend) land here.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {}
  const title = data.title || 'NurDaily';
  const options = {
    body: data.body || "It's time to pray.",
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: data.tag || 'prayer-reminder',
    data: { url: data.url || './' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients) => {
      for (const c of clients) { if ('focus' in c) return c.focus(); }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
