// Serves card and product pictures from the copy saved on this device.
// If the picture sheets are ever rebuilt, raise the version here and in shim.js.
const PICS = 'pf-pics-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !/^\/[sp]\/\d+\.webp$/.test(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(PICS).catch(() => null);
    const hit = c && await c.match(u.pathname);
    if (hit) return hit;
    const r = await fetch(e.request);
    if (c && r.status === 200) e.waitUntil(c.put(u.pathname, r.clone()).catch(() => {}));
    return r;
  })());
});
