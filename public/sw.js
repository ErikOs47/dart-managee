// Service Worker: Netz zuerst (immer die neueste Version, wenn online), bei fehlendem Netz der letzte Stand aus dem Cache.
const CACHE = 'darts-v3';

// Schon beim ersten Besuch die App ablegen (Startseite, Skripte, Stile, Schriften), damit sie danach ohne Netz startet
async function precache() {
  const cache = await caches.open(CACHE);
  const page = await fetch('./', { cache: 'no-cache' });
  const html = await page.clone().text();
  await cache.put(self.registration.scope, page);
  const files = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href);
  await cache.addAll(files);
  for (const css of files.filter((f) => f.endsWith('.css'))) {
    const text = await (await cache.match(css)).text();
    await cache.addAll([...new Set([...text.matchAll(/url\((?!data:)["']?([^"')]+)["']?\)/g)].map((m) => new URL(m[1], css).href))]);
  }
  // Ansagen des Callers: im Skript verlinkt
  for (const js of files.filter((f) => f.endsWith('.js'))) {
    const text = await (await cache.match(js)).text();
    for (const m of text.matchAll(/["'`]([\w./-]+\.bin)["'`]/g)) await cache.add(new URL(m[1], js).href).catch(() => {});
  }
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(precache().catch(() => {})); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Dateien mit Prüfsumme im Namen ändern sich nie: ohne Umweg aus dem Cache
    const fixed = /\/assets\//.test(req.url) && (await cache.match(req));
    if (fixed) return fixed;
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = (await cache.match(req)) || (req.mode === 'navigate' ? await cache.match(self.registration.scope) : null);
      if (hit) return hit;
      throw err;
    }
  })());
});
