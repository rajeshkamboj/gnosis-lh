const prefix = 'gnosis-shell-';
const cacheName = prefix + '1';
const offlinePath = '/offline/v1/unavailable.html';
const shell = [
  offlinePath,
  '/offline/v1/attendance.html',
  '/offline/v1/style.css',
  '/offline/v1/attendance.mjs',
  '/offline/v1/store.mjs',
  '/icons/gnosis-192.png',
  '/icons/gnosis-512.png',
  '/icons/gnosis-maskable-512.png',
  '/icons/gnosis-touch.png',
  '/icon.svg',
];
const assets = /^\/_next\/static\/[\w./-]+\.(?:js|css|woff2)$/;
const assetType =
  /^(?:application\/(?:javascript|x-javascript|font-woff2)|text\/(?:javascript|css)|font\/woff2)(?:;|$)/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(prefix) && key !== cacheName)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function read(request, url) {
  if (shell.includes(url.pathname) && !url.search) {
    const cache = await caches.open(cacheName);
    return (await cache.match(url.pathname)) || fetch(request);
  }
  if (!url.search && assets.test(url.pathname)) {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await fetch(request);
    if (
      response.ok &&
      !response.redirected &&
      /\bimmutable\b/i.test(response.headers.get('cache-control') ?? '') &&
      !/\b(?:private|no-store)\b/i.test(response.headers.get('cache-control') ?? '') &&
      assetType.test(response.headers.get('content-type') ?? '')
    ) {
      try {
        await cache.put(request, response.clone());
        const cached = (await cache.keys()).filter((entry) =>
          assets.test(new URL(entry.url).pathname),
        );
        await Promise.all(
          cached.slice(0, Math.max(0, cached.length - 80)).map((entry) => cache.delete(entry)),
        );
      } catch {
        // A full or unavailable cache should not prevent the resource from loading.
      }
    }
    return response;
  }
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(cacheName);
    return (await cache.match(offlinePath)) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (
    request.mode === 'navigate' ||
    (!url.search && (shell.includes(url.pathname) || assets.test(url.pathname)))
  )
    event.respondWith(read(request, url));
});
