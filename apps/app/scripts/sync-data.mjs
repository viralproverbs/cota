// Copy the pipeline's latest output into the web app's static folder (public/data/latest), so the app and
// the staging deploy read the same files the pipeline wrote. Production will read from R2 instead.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, "../../../pipeline/out");
const dst = resolve(here, "../public/data/latest");
if (!existsSync(resolve(src, "summary.json"))) {
  console.error(`No pipeline output at ${src}. Run: .venv/bin/cota-run --readings cota-seed/data/gauges/stations_daily.csv --inputs cota-seed/pipeline --out pipeline/out`);
  process.exit(1);
}
rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
for (const name of ["summary.json", "run.json", "status.json", "scores.json", "map", "en", "es", "web", "readings", "history", "sat"]) {
  if (existsSync(resolve(src, name))) cpSync(resolve(src, name), resolve(dst, name), { recursive: true });
}
console.log("synced pipeline/out ->", dst);
