/* Runtime half of the service worker (the generated head defines VERSION and SHELL).
   Caches:
     shell-<v>   the app itself, precached, network-first for navigations so updates land on the next open
     data        /data/latest/*  stale-while-revalidate: show the last forecast at once, refresh in the background
     tiles       /tiles/flood/*  cache-first, these only change when the terrain layers are rebuilt
     basemap     OpenFreeMap tiles/fonts/sprites, cache-first with a cap, so a saved area still draws offline */
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = "data-v1";
const TILE_CACHE = "tiles-v1";
const BASE_CACHE = "basemap-v1";
const BASE_LIMIT = 1500;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL.filter((p) => !p.endsWith(".html") || p === "/index.html"))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) {
    e_fire(fresh);
    return cached;
  }
  const res = await fresh;
  return res ?? new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "content-type": "application/json" } });
}
function e_fire(p) {
  p.catch(() => undefined);
}

async function cacheFirst(req, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res.ok) {
    cache.put(req, res.clone());
    if (limit) trim(cache, limit);
  }
  return res;
}
async function trim(cache, limit) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (same && url.pathname.startsWith("/data/")) return e.respondWith(staleWhileRevalidate(req, DATA_CACHE));
  if (url.hostname === "raw.githubusercontent.com") return e.respondWith(staleWhileRevalidate(req, DATA_CACHE));
  if (same && url.pathname.startsWith("/tiles/")) return e.respondWith(cacheFirst(req, TILE_CACHE));
  if (url.hostname === "tiles.openfreemap.org") return e.respondWith(cacheFirst(req, BASE_CACHE, BASE_LIMIT));
  if (same && req.mode === "navigate") {
    return e.respondWith(fetch(req).catch(() => caches.match("/index.html")));
  }
  if (same) {
    return e.respondWith(caches.match(req).then((c) => c || fetch(req)));
  }
});

self.addEventListener("message", (e) => {
  if (e.data === "skipWaiting") self.skipWaiting();
});
