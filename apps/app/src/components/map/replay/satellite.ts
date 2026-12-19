/**
 * Satellite checks per reach: how much of the water the satellite saw the map also shows.
 * Live first: latest/sat/validation.json, written by the pipeline from the newest Sentinel-1/-2 pass (SatReach).
 * Fallback: the seed's Sentinel-2 check of 13-16 Dec 2026 (cota-seed/data/reference/validation_s2.json), bundled.
 */
import type { SatReach, SatValidation } from "@cota/data";
import rows from "./validation_s2.json";

export interface SatCheck {
  gauge: string;
  date: string;
  level: number | null;
  hit_rate: number; // share of satellite water the map covers
  csi: number;
  km2_sat: number;
  km2_map: number;
  platform: "sentinel-1" | "sentinel-2";
  confidence: "high" | "medium" | "low" | null; // live checks carry one; the seed table does not
  live: boolean;
}

interface SeedRow {
  gauge: string;
  date: string;
  level: number;
  hit_rate: number;
  seen_wet: number;
  csi: number;
  km2_sat: number;
  km2_map: number;
}

const SEED: SatCheck[] = (rows as SeedRow[]).map((r) => ({
  gauge: r.gauge,
  date: r.date,
  level: r.level,
  hit_rate: r.hit_rate,
  csi: r.csi,
  km2_sat: r.km2_sat,
  km2_map: r.km2_map,
  platform: "sentinel-2",
  confidence: null,
  live: false,
}));

export function fromReach(r: SatReach): SatCheck {
  return {
    gauge: r.area,
    date: r.date,
    level: r.level_m,
    hit_rate: r.hit_rate,
    csi: r.csi,
    km2_sat: r.seen_km2,
    km2_map: r.mapped_km2,
    platform: r.platform,
    confidence: r.confidence,
    live: true,
  };
}

/** A check is worth quoting when the satellite actually saw some water (small or zero areas say nothing). */
const worth = (c: SatCheck) => c.km2_sat >= 1;

/** Live checks where they exist, the seed table for the reaches the live run did not cover. */
export function allSatChecks(live?: SatValidation | null): SatCheck[] {
  const l = (live?.reaches ?? []).map(fromReach).filter(worth);
  const have = new Set(l.map((c) => c.gauge));
  return [...l, ...SEED.filter((c) => worth(c) && !have.has(c.gauge))];
}

export function satCheckFor(gaugeId: string, live?: SatValidation | null): SatCheck | null {
  const r = live?.reaches.find((x) => x.area === gaugeId);
  if (r) {
    const c = fromReach(r);
    if (worth(c)) return c;
  }
  const s = SEED.find((x) => x.gauge === gaugeId);
  return s && worth(s) ? s : null;
}

export const platformName = (p: SatCheck["platform"]) => (p === "sentinel-1" ? "Sentinel-1" : "Sentinel-2");
