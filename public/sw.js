// Offline service worker. On install it downloads every file the game needs (listed in precache.json,
// written by `npm run phone`), so the Home Screen app runs with no connection after its first open.
// Online, files still refresh in the background, and a new build replaces the old cache.
const PREFIX = 'drag-diesel-';

async function manifest() {
  try {
    const res = await fetch('./precache.json', { cache: 'no-store' });
    if (res.ok) return await res.json();
  } catch { /* offline or a dev build without the list */ }
  return null;
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const m = await manifest();
    if (m) {
      const cache = await caches.open(PREFIX + m.version);
      // One by one, so a single failure does not throw the whole download away.
      for (const f of m.files) {
        try { await cache.add(new Request(f, { cache: 'reload' })); } catch { /* fetched later on demand */ }
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const m = await manifest();
    const keep = m ? PREFIX + m.version : null;
    const names = await caches.keys();
    // Drop old builds only once the new one is cached.
    if (keep && names.includes(keep)) await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== keep).map((n) => caches.delete(n)));
    await self.clients.claim();
    for (const c of await self.clients.matchAll()) c.postMessage({ type: 'offline-ready' });
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.url.endsWith('/precache.json')) return;
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    const net = fetch(req).then(async (res) => {
      if (res.ok) {
        const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX)).sort();
        const cache = await caches.open(names[names.length - 1] ?? PREFIX + 'runtime');
        cache.put(req, res.clone());
      }
      return res;
    }).catch(() => hit);
    return hit || net;
  })());
});
