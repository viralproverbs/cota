// Data budget for a first open on 3G (PLAN.md section 5): shell ≈ 400 KB gz, forecast + readings ≈ 120 KB,
// flood tiles for one city view ≈ 300 KB, basemap for one city view ≈ 1.5 MB (not measured here: OpenFreeMap).
// Reads apps/app/dist after `expo export` and exits 1 when the shell or the data exceed budget by more than 25 %.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, "../dist");
const gz = (p) => gzipSync(readFileSync(p), { level: 6 }).length;
const kb = (n) => `${(n / 1024).toFixed(0).padStart(5)} KB`;
const walk = (dir, out = []) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
if (!existsSync(join(dist, "index.html"))) {
  console.error("no export in apps/app/dist; run npm run export:web first");
  process.exit(2);
}

const BUDGET = { shell: 400 * 1024, map: 400 * 1024, data: 120 * 1024, tiles: 300 * 1024 };
const rows = [];
const group = (name, files, budget) => {
  const raw = files.reduce((n, f) => n + statSync(f).size, 0);
  const g = files.reduce((n, f) => n + gz(f), 0);
  rows.push({ name, files: files.length, raw, gz: g, budget });
  return g;
};

// Shell = what every route loads: entry bundle, common chunk, css, html, icon font. The map chunk is its own line.
const js = walk(join(dist, "_expo/static/js/web"));
const entry = js.filter((f) => /\/(entry|__common|__expo-metro-runtime|_layout)-[0-9a-f]+\.js$/.test(f));
const mapChunk = js.filter((f) => /\/index-[0-9a-f]+\.js$/.test(f));
const routeChunks = js.filter((f) => !entry.includes(f) && !mapChunk.includes(f));
const css = existsSync(join(dist, "_expo/static/css")) ? walk(join(dist, "_expo/static/css")) : [];
const fonts = walk(join(dist, "assets")).filter((f) => f.endsWith(".ttf"));
const html = [join(dist, "index.html")];
group("shell (entry+common+css+html+icon font)", [...entry, ...css, ...html, ...fonts], BUDGET.shell);
group("  of which icon font", fonts);
group("map route chunk (maplibre + map screen)", mapChunk, BUDGET.map);
group("maplibre worker (map only)", [join(dist, "vendor/maplibre/maplibre-gl-worker.mjs")]);
group("other route chunks", routeChunks);

const data = join(dist, "data/latest");
group("data: first open (summary + map/forecast + readings)", ["summary.json", "map/forecast.json", "readings/6m.json"].map((f) => join(data, f)), BUDGET.data);
group("data: history (seasons + events)", walk(join(data, "history")));
group("data: es + en datasets", [...walk(join(data, "es")), ...walk(join(data, "en"))]);

// Flood tiles for a typical first view: Asunción at z12, bbox -57.70..-57.55, -25.35..-25.22
const idx = JSON.parse(readFileSync(join(dist, "tiles/flood/index.json"), "utf8"));
const t2 = (lon, lat, z) => {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [x, y];
};
const [x0, y0] = t2(-57.7, -25.22, 12), [x1, y1] = t2(-57.55, -25.35, 12);
const view = idx.filter(([z, x, y]) => z === 12 && x >= x0 && x <= x1 && y >= y0 && y <= y1).map(([z, x, y]) => join(dist, `tiles/flood/${z}/${x}/${y}.png`));
group(`flood tiles, Asunción view (${view.length} z12 tiles)`, view, BUDGET.tiles);
group("flood tiles, all", walk(join(dist, "tiles/flood")).filter((f) => f.endsWith(".png")));

console.log("\nCota data budget (gzip where the server compresses; PNG and TTF are counted as served)\n");
console.log(`${"".padEnd(52)} files   raw        gzip      budget`);
let over = false;
for (const r of rows) {
  const flag = r.budget ? (r.gz > r.budget * 1.25 ? "  OVER" : r.gz > r.budget ? "  near" : "  ok") : "";
  if (flag === "  OVER") over = true;
  console.log(`${r.name.padEnd(52)} ${String(r.files).padStart(5)} ${kb(r.raw)}  ${kb(r.gz)}  ${r.budget ? kb(r.budget) : "        "}${flag}`);
}
const first = rows[0].gz + rows[2].gz + rows[3].gz + rows[5].gz + rows[8].gz;
console.log(`\nfirst open on the map tab, without the basemap: ${kb(first)} (+ about 1.5 MB of basemap tiles); PLAN target under 3 MB total`);
if (over) {
  console.log("\nover budget by more than 25 %: see docs/quality.md for the plan");
  process.exit(1);
}
