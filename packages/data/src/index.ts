/**
 * Read access to Cota's data. The fast path is static JSON written by the pipeline and served from a CDN
 * (Cloudflare Pages for staging, R2 later); Supabase is used for live and per-device data (later milestones).
 *
 * Offline: every successful fetch is kept in a small key-value store (localStorage on web, AsyncStorage on
 * native, injected by the app) and served back when the network fails, marked stale.
 */
import type { Dataset, MapForecast, Recent, Seasons, Summary } from "./types";

export * from "./types";

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

let kv: KV | null = null;
let baseUrls: string[] = ["/data"];

/** `baseUrl` may be one URL or several tried in order (live data branch first, the copy bundled with the app second). */
export function configureData(opts: { baseUrl?: string | string[]; kv?: KV }) {
  if (opts.baseUrl) baseUrls = (Array.isArray(opts.baseUrl) ? opts.baseUrl : [opts.baseUrl]).map((u) => u.replace(/\/$/, ""));
  if (opts.kv) kv = opts.kv;
}

export function dataUrl(path: string, base = baseUrls[0]): string {
  return `${base}/${path.replace(/^\//, "")}`;
}

async function fetchFirst(path: string): Promise<{ data: unknown; url: string }> {
  let lastErr: unknown = null;
  for (const base of baseUrls) {
    const url = dataUrl(path, base);
    try {
      const r = await fetch(url, { cache: "no-cache" });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return { data: await r.json(), url };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error(`no data source for ${path}`);
}

export interface Loaded<T> {
  data: T;
  stale: boolean; // came from the offline copy because the network failed
  fetchedAt: string;
}

const memory = new Map<string, Loaded<unknown>>();

export async function loadJson<T>(path: string, opts: { maxAgeMs?: number } = {}): Promise<Loaded<T>> {
  const url = `cota:${path}`;
  const cached = memory.get(url) as Loaded<T> | undefined;
  if (cached && !cached.stale && Date.now() - Date.parse(cached.fetchedAt) < (opts.maxAgeMs ?? 5 * 60_000)) return cached;
  try {
    const data = (await fetchFirst(path)).data as T;
    const loaded: Loaded<T> = { data, stale: false, fetchedAt: new Date().toISOString() };
    memory.set(url, loaded);
    if (kv) kv.set(url, JSON.stringify(loaded)).catch(() => undefined);
    return loaded;
  } catch (err) {
    if (cached) return { ...cached, stale: true };
    if (kv) {
      const raw = await kv.get(url).catch(() => null);
      if (raw) {
        const loaded = JSON.parse(raw) as Loaded<T>;
        return { ...loaded, stale: true };
      }
    }
    throw err;
  }
}

export const latest = {
  summary: () => loadJson<Summary>("latest/summary.json"),
  mapForecast: () => loadJson<MapForecast>("latest/map/forecast.json"),
  recent: () => loadJson<Recent>("latest/readings/6m.json"),
  seasons: () => loadJson<Seasons>("latest/history/asuncion_seasons.json"),
  dataset: <T>(lang: "es" | "en", name: string) => loadJson<Dataset<T>>(`latest/${lang}/${name}.json`),
};
