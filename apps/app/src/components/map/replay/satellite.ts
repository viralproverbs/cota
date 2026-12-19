/** The seed's Sentinel-2 check per reach (cota-seed/data/reference/validation_s2.json): how much of the water the
 * satellite saw the map also shows. Static reference data; the pipeline will republish it with each validation run. */
import rows from "./validation_s2.json";

export interface SatCheck {
  gauge: string;
  date: string;
  level: number;
  hit_rate: number; // share of satellite water the map covers
  seen_wet: number;
  csi: number;
  km2_sat: number;
  km2_map: number;
}

const ROWS = rows as SatCheck[];

/** A check is worth quoting when the satellite actually saw some water (small or zero areas say nothing). */
export function satCheckFor(gaugeId: string): SatCheck | null {
  const r = ROWS.find((x) => x.gauge === gaugeId);
  return r && r.km2_sat >= 1 ? r : null;
}

export function allSatChecks(): SatCheck[] {
  return ROWS.filter((r) => r.km2_sat >= 1);
}
