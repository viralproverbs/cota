// MapLibre GL 6 ships an ESM worker that Metro cannot bundle: copy it (and its shared chunk) next to the app so
// setWorkerUrl("/vendor/maplibre/maplibre-gl-worker.mjs") finds the version that is installed. Runs on postinstall.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const dist = join(dirname(require.resolve("maplibre-gl/package.json")), "dist");
const out = resolve(here, "../public/vendor/maplibre");
mkdirSync(out, { recursive: true });
let n = 0;
for (const f of readdirSync(dist)) if (/^maplibre-gl-(worker|shared)\.mjs$/.test(f)) { copyFileSync(join(dist, f), join(out, f)); n++; }
copyFileSync(join(dist, "maplibre-gl.css"), join(out, "maplibre-gl.css"));
console.log(`vendored ${n} maplibre worker files + css -> public/vendor/maplibre`);
