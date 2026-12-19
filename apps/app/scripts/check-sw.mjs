// Runs dist/sw.js in Node with a fake browser (caches, fetch served from dist, an "offline" switch) and checks the
// rules the app relies on. The desktop app's browser pane cannot register service workers, so this is the test.
//   node scripts/check-sw.mjs        (after expo export + build-sw)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, "../dist");
const ORIGIN = "https://cota.test";
let offline = false;
const log = [];
const fails = [];
const ok = (cond, msg) => (cond ? log.push(`ok   ${msg}`) : fails.push(msg));

class FakeResponse {
  constructor(body, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.headers = new Map(Object.entries(init.headers ?? {}));
  }
  clone() {
    return new FakeResponse(this.body, { status: this.status });
  }
  async text() {
    return String(this.body);
  }
}
class FakeRequest {
  constructor(url, init = {}) {
    this.url = url.startsWith("http") ? url : ORIGIN + url;
    this.method = init.method ?? "GET";
    this.mode = init.mode ?? "cors";
    this.cache = init.cache;
  }
}
const stores = new Map();
const keyOf = (req, ignoreSearch) => {
  const u = new URL(typeof req === "string" ? (req.startsWith("http") ? req : ORIGIN + req) : req.url);
  return ignoreSearch ? u.origin + u.pathname : u.href;
};
class FakeCache {
  constructor() {
    this.m = new Map();
  }
  async match(req, opts = {}) {
    if (opts.ignoreSearch) {
      const k = keyOf(req, true);
      for (const [key, v] of this.m) if (key.split("?")[0] === k) return v.clone();
      return undefined;
    }
    const v = this.m.get(keyOf(req));
    return v ? v.clone() : undefined;
  }
  async put(req, res) {
    this.m.set(keyOf(req), res);
  }
  async add(req) {
    const res = await fetchImpl(req);
    if (!res.ok) throw new Error(`add ${keyOf(req)} ${res.status}`);
    this.m.set(keyOf(req), res);
  }
  async keys() {
    return [...this.m.keys()].map((k) => new FakeRequest(k));
  }
  async delete(req) {
    return this.m.delete(keyOf(req));
  }
}
const caches = {
  async open(name) {
    if (!stores.has(name)) stores.set(name, new FakeCache());
    return stores.get(name);
  },
  async keys() {
    return [...stores.keys()];
  },
  async delete(name) {
    return stores.delete(name);
  },
  async match(req, opts) {
    for (const c of stores.values()) {
      const r = await c.match(req, opts);
      if (r) return r;
    }
    return undefined;
  },
};
let networkHits = 0;
async function fetchImpl(req) {
  const url = new URL(typeof req === "string" ? (req.startsWith("http") ? req : ORIGIN + req) : req.url);
  if (offline) throw new TypeError("Failed to fetch");
  networkHits++;
  if (url.origin !== ORIGIN) return new FakeResponse("remote", { status: url.hostname === "raw.githubusercontent.com" ? 404 : 200 });
  const file = join(dist, decodeURIComponent(url.pathname));
  if (existsSync(file)) return new FakeResponse(readFileSync(file), { status: 200 });
  return new FakeResponse("not found", { status: 404 });
}

const listeners = {};
const self = {
  location: new URL(ORIGIN + "/sw.js"),
  addEventListener: (k, fn) => (listeners[k] = fn),
  skipWaiting: async () => undefined,
  clients: { claim: async () => undefined },
};
const ctx = { self, caches, fetch: fetchImpl, Request: FakeRequest, Response: FakeResponse, URL, console, setTimeout };
vm.createContext(ctx);
vm.runInContext(readFileSync(join(dist, "sw.js"), "utf8"), ctx);

const waitEvent = async (name, extra = {}) => {
  let p;
  await listeners[name]({ waitUntil: (x) => (p = x), ...extra });
  await p;
};
const dispatchFetch = async (url, mode = "cors") => {
  let p = null;
  const req = new FakeRequest(url, { mode });
  listeners.fetch({ request: req, respondWith: (x) => (p = x) });
  return p ? await p : null;
};

// 1. install precaches the shell, every file resolvable
await waitEvent("install");
await waitEvent("activate");
const shellName = [...stores.keys()].find((k) => k.startsWith("shell-"));
const shell = stores.get(shellName);
const SHELL = JSON.parse(readFileSync(join(dist, "sw.js"), "utf8").match(/const SHELL = (\[.*?\]);/s)[1]);
ok(shell.m.size === SHELL.length, `precached ${shell.m.size} of ${SHELL.length} shell files`);
ok(SHELL.includes("/index.html") && SHELL.includes("/river.html") && SHELL.includes("/river/[id].html"), "html routes in the shell");
ok(SHELL.some((p) => /\/_expo\/static\/js\/web\/entry-.*\.js$/.test(p)), "entry bundle in the shell");
ok(!SHELL.some((p) => /Ionicons.*\.ttf$/.test(p)), "no icon font in the shell (inline SVG icons)");
ok(SHELL.includes("/vendor/maplibre/maplibre-gl-worker.mjs"), "maplibre worker in the shell");
ok(!SHELL.some((p) => p.startsWith("/data/") || p.startsWith("/tiles/") || p.startsWith("/(")), "no data, tiles or duplicate group pages precached");

// 2. online: data stale-while-revalidate, tiles cache-first, basemap cache-first
let res = await dispatchFetch("/data/latest/summary.json");
ok(res && res.ok, "data served online");
ok((await (await caches.open("data-v1")).match("/data/latest/summary.json")) != null, "data cached after first fetch");
res = await dispatchFetch("https://raw.githubusercontent.com/viralproverbs/cota/data/latest/summary.json");
ok(res && res.status === 404, "live data 404 passes through (app falls back to the bundled copy)");
ok((await (await caches.open("data-v1")).match("https://raw.githubusercontent.com/viralproverbs/cota/data/latest/summary.json")) == null, "a 404 is never cached");
const tile = JSON.parse(readFileSync(join(dist, "tiles/flood/index.json"), "utf8")).find((t) => t[0] === 12);
const tileUrl = `/tiles/flood/${tile[0]}/${tile[1]}/${tile[2]}.png`;
res = await dispatchFetch(tileUrl);
ok(res && res.ok, "tile served online");
const before = networkHits;
res = await dispatchFetch(tileUrl);
ok(res && res.ok && networkHits === before, "second tile request answered from cache (no network)");
res = await dispatchFetch("https://tiles.openfreemap.org/planet/12/1392/2345.pbf");
ok(res && res.ok && (await caches.open("basemap-v1")).m.size === 1, "basemap tile cached");

// 3. offline: navigations map to their html, cached data and tiles answer, unknown data gives a 503 JSON
offline = true;
const nav = async (path) => (await dispatchFetch(path, "navigate")).body.toString();
ok(nav("/") !== null && (await nav("/")).includes("<html"), "offline / serves index.html");
ok((await nav("/river")).includes("<html") && (await nav("/river")) === readFileSync(join(dist, "river.html"), "utf8"), "offline /river serves river.html");
ok((await nav("/more/help")) === readFileSync(join(dist, "more/help.html"), "utf8"), "offline /more/help serves more/help.html");
ok((await nav("/river/asuncion")) === readFileSync(join(dist, "river/[id].html"), "utf8"), "offline /river/asuncion serves the dynamic page");
ok((await nav("/no-such-page")) === readFileSync(join(dist, "index.html"), "utf8"), "offline unknown path falls back to index.html");
res = await dispatchFetch("/data/latest/summary.json");
ok(res && res.ok, "offline cached data answers");
res = await dispatchFetch("/data/latest/never-fetched.json");
ok(res && res.status === 503 && res.headers.get("content-type") === "application/json", "offline unknown data gives 503 JSON");
res = await dispatchFetch(tileUrl);
ok(res && res.ok, "offline cached tile answers");
const entry = SHELL.find((p) => /entry-.*\.js$/.test(p));
res = await dispatchFetch(entry);
ok(res && res.ok, "offline entry bundle answers from the shell");
res = await dispatchFetch(entry + "?v=1");
ok(res && res.ok, "offline shell match ignores the query string");

console.log(log.join("\n"));
if (fails.length) {
  console.error("\nFAILED:\n" + fails.map((f) => " - " + f).join("\n"));
  process.exit(1);
}
console.log(`\nservice worker checks passed (${log.length})`);
