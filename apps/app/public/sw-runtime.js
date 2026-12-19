/* Runtime half of the service worker. The generated head (scripts/build-sw.mjs) defines:
     VERSION  hash of the shell files      SHELL  precached paths      ROUTES  the exported html pages
   Caches:
     shell-<v>  the app itself, precached on install; navigations are network-first so updates land on the next open
     data       /data/latest/* and the live data branch: stale-while-revalidate (last forecast at once, refresh behind)
     tiles      /tiles/flood/*: cache-first, they change only when the terrain layers are rebuilt
     basemap    OpenFreeMap tiles, fonts, sprites: cache-first with a cap, so a visited area still draws offline */
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = "data-v1";
const TILE_CACHE = "tiles-v1";
const BASE_CACHE = "basemap-v1";
const BASE_LIMIT = 1500;
const OFFLINE_JSON = () => new Response(JSON.stringify({ error: "offline" }), { status: 503, headers: { "content-type": "application/json" } });

/* /river → /river.html, /more/help → /more/help.html, /river/asuncion → /river/[id].html, anything else → /index.html */
const ROUTE_PATTERNS = ROUTES.map((html) => {
  const route = html.replace(/\.html$/, "").replace(/\/index$/, "") || "/";
  const re = new RegExp("^" + route.replace(/[.*+?^${}()|\\]/g, "\\$&").replace(/\[\.\.\.[^\]]+\]/g, ".*").replace(/\[[^\]]+\]/g, "[^/]+") + "/?$");
  return { re, html, dynamic: /\[/.test(route) };
}).sort((a, b) => Number(a.dynamic) - Number(b.dynamic));
function routeHtml(pathname) {
  const hit = ROUTE_PATTERNS.find((p) => p.re.test(pathname));
  return hit ? hit.html : "/index.html";
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(SHELL_CACHE).then((c) => Promise.allSettled(SHELL.map((p) => c.add(new Request(p, { cache: "reload" }))))).then(() => self.skipWaiting()),
  );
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
    fresh.catch(() => undefined);
    return cached;
  }
  const res = await fresh;
  return res ?? OFFLINE_JSON();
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

async function navigate(req, url) {
  try {
    const res = await fetch(req);
    if (res.ok) return res;
    throw new Error(String(res.status));
  } catch {
    const shell = await caches.open(SHELL_CACHE);
    return (await shell.match(routeHtml(url.pathname))) || (await shell.match("/index.html")) || new Response("offline", { status: 503 });
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if ((same && url.pathname.startsWith("/data/")) || url.hostname === "raw.githubusercontent.com") return e.respondWith(staleWhileRevalidate(req, DATA_CACHE));
  if (same && url.pathname.startsWith("/tiles/")) return e.respondWith(cacheFirst(req, TILE_CACHE));
  if (url.hostname === "tiles.openfreemap.org") return e.respondWith(cacheFirst(req, BASE_CACHE, BASE_LIMIT).catch(() => new Response("", { status: 503 })));
  if (same && req.mode === "navigate") return e.respondWith(navigate(req, url));
  if (same) return e.respondWith(caches.match(req, { ignoreSearch: true }).then((c) => c || cacheFirst(req, SHELL_CACHE)));
});

self.addEventListener("message", (e) => {
  if (e.data === "skipWaiting") self.skipWaiting();
});
