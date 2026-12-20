/** Shapes of the pipeline's output files (pipeline/cota_pipeline/run_all.py). */

export type ScenarioId = "ALL" | "A" | "B" | "C" | "D";
export type Band = "p10" | "p50" | "p90";

export interface Summary {
  run_date: string;
  asuncion: number;
  median_crest: number;
  crest_p10: number;
  crest_p90: number;
  p_record: number;
  crest_date: string;
  below75_p50: string;
  no_rain: number;
  drivers: { enso: string; pantanal: string; summer_w: Record<string, number>; autumn_w: Record<string, number>; pantanal_w: Record<string, number> } | null;
  gauges: { name: string; today: number; date: string; crest: number; crest_range: [number, number]; crest_date: string; record: number }[];
}

export interface GaugeScenario {
  p10: number[];
  p50: number[];
  p90: number[];
  peak: [number, number, number];
  crest: string;
  p_record: number;
}

export interface MapGauge {
  id: string;
  name: string;
  lat: number;
  lon: number;
  chainage: number;
  zero: number;
  zero_source: string;
  today: number;
  today_date: string;
  record: number;
  record_date: string;
  short_record: boolean;
  method: "model" | "level" | "change";
  lag: number;
  err30: number | null;
  err90: number | null;
  recent: { start: string; v: number[] };
  sc: Record<ScenarioId, GaugeScenario>;
}

export interface MapForecast {
  run_date: string;
  start: string;
  days: number;
  scenarios: { id: ScenarioId; name: string; weight: number }[];
  gauges: MapGauge[];
  offset: number;
  drivers: Drivers;
  asuncion: { no_rain_crest: number; no_rain_date: string };
}

export interface Drivers {
  issued: string;
  enso: { class: string; note: string; source: string };
  pantanal: { class: string; ladario_m: number; ladario_date: string; trend_14d_m: number; note: string; source: string };
  official: { issued: string; source: string; dates: string[]; stations: Record<string, number[]>; foro?: string };
}

export interface Dataset<T> {
  rows: T[];
  meta: { label: string; value: string }[];
}

export interface EventRow {
  year: number;
  peak_m: number | null;
  peak_when: string;
  peak_date: string | null;
  enso: string;
  ladario_max_m: number | null;
  flood_type: string;
  method: "readings" | "reconstructed";
  window?: [string, string | null];
  ongoing?: boolean;
  minor?: boolean;
  note: string;
  source: string;
}

export interface TrackRow {
  id: string;
  issued: string;
  issuer: string;
  target: string;
  forecast_m: number | null;
  actual_m: number | null;
  error_m: number | null;
  verdict: string;
  note: string;
  source: string;
}

export interface StationRow {
  order: number;
  station: string;
  date: string;
  today_m: number;
  change_m: number | null;
  rise_3d_m: number | null;
}

export interface ScenarioRow {
  id: ScenarioId;
  name: string;
  weight: number;
  n: number;
  peak_p10: number;
  peak_p50: number;
  peak_p90: number;
  crest_date_p50: string;
  p_8_0: number;
  p_8_5: number;
  p_9_01: number;
  below75_p10: string;
  below75_p50: string;
  below75_p90: string;
  p_not_below75_by_end: number;
  days_above75_p50: number;
  level_mar1_p50: number;
  level_jun1_p50: number;
  autumn_peak_p50: number;
}

export interface RoutingRow {
  date: string;
  horizon_days: number;
  level_m: number;
  low_m: number | null;
  high_m: number | null;
  test_rmse_m: number | null;
  test_bias_m: number | null;
  n_tests: number;
}

export interface BandRow {
  scenario: ScenarioId;
  date: string;
  p10: number;
  p50: number;
  p90: number;
}

/** readings/6m.json: the last six months of daily levels per station, null where there is no reading. */
export interface Recent {
  start: string;
  days: number;
  filled_gaps_up_to_days: number;
  gauges: Record<string, (number | null)[]>;
}

/** history/asuncion_seasons.json: Asunción by day of the flood season (day 0 = 1 September). */
export interface SeasonPast {
  season: number; // year the season ends in (1983 = Sep 1982 to Aug 1983)
  peak_m: number | null;
  peak_date: string | null;
  minor: boolean;
  method: string;
  v: (number | null)[];
}
export interface Seasons {
  gauge: string;
  season_start: string;
  days: number;
  record_m: number;
  record_date: string | null;
  current: {
    season: number;
    start: string;
    obs: (number | null)[];
    forecast: { from: number; p10: number[]; p50: number[]; p90: number[] };
  };
  past: SeasonPast[];
}

/** history/events/<year>.json: a past flood as the map replays it, one level per gauge per day. */
export interface ReplayGauge {
  id: string;
  name: string;
  chainage: number;
  on_map: boolean;
  v: (number | null)[]; // one level per day, on the gauge's own scale
  observed: (0 | 1)[]; // 1 = a reading that day, 0 = filled along the river
}
export interface ReplayEvent {
  id: string;
  year: number;
  method: "readings" | "reconstructed";
  start: string; // date of v[0]
  days: number;
  peak_day: number; // index of the Asunción peak
  peak_m: number | null;
  peak_date: string | null;
  minor: boolean;
  ongoing: boolean;
  fill_method?: string;
  note_es?: string;
  note_en?: string;
  gauges: ReplayGauge[];
  interpolated_gauges: string[];
  peak_profile: number[]; // highest stage per 10 km bin over the window, engine units
}
/** history/events/index.json */
export interface ReplayIndexRow {
  id: string;
  year: number;
  peak_m: number | null;
  peak_date: string | null;
  method: "readings" | "reconstructed";
  start: string;
  days: number;
  ongoing: boolean;
  minor: boolean;
  interpolated_gauges: number;
}

/**
 * Satellite water (pipeline/cota_pipeline/satellite.py), published under latest/sat/.
 * sat/index.json lists the scenes used and the 1° cells that have a water file; sat/water/<cell>.geojson holds the
 * observed water polygons for that cell (simplified, WGS84, 5 decimals), so the map loads only what is on screen.
 * Cell id = "<lat>S<lon>W" of the cell's south-west corner, e.g. "26S058W" covers lat -26..-25, lon -58..-57
 * (Asunción), the same naming as the flood layers (q_26S058W.tif).
 */
export interface SatScene {
  id: string; // STAC item id
  platform: "sentinel-1" | "sentinel-2";
  datetime: string; // ISO UTC acquisition time
  cells: string[]; // 1° cells this scene contributed to
  cloud_cover?: number; // Sentinel-2 only
}
export interface SatCell {
  id: string; // "25S058W"
  date: string; // acquisition date (Asunción) of the newest scene used in this cell
  platform: "sentinel-1" | "sentinel-2";
  water_km2: number; // observed water inside the mapped floodplain of this cell
  file: string; // "water/25S058W.geojson"
}
export interface SatIndex {
  generated: string; // ISO time the pipeline ran
  window_days: number; // scenes searched this many days back
  scenes: SatScene[];
  cells: SatCell[];
  method: { es: string; en: string }; // one sentence each, shown in the about sheet
}
/** sat/validation.json: the flood map at the gauge levels of the scene date, against what the satellite saw. */
export interface SatReach {
  area: string; // gauge id the reach is named after
  name: string;
  date: string; // scene date
  platform: "sentinel-1" | "sentinel-2";
  level_m: number | null; // gauge reading that day
  seen_km2: number; // water seen in open floodplain
  mapped_km2: number; // water the map draws there at that level
  hit_rate: number; // share of seen water the map also draws (0-1)
  false_alarm: number; // share of mapped water the satellite saw dry (0-1)
  csi: number; // critical success index (0-1)
  best_offset_m: number | null; // level shift that would maximise csi; a diagnostic, never applied automatically
  confidence: "high" | "medium" | "low";
}
export interface SatValidation {
  generated: string;
  reaches: SatReach[];
}
