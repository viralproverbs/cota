/**
 * My places (milestone 6): pure logic, no storage, no UI.
 *
 * A saved place is a point plus what the flood tiles say about it: the local flood-level code (q, the gauge
 * reading at which the spot goes under, on the scale of the river stretch it belongs to), its 10 km bin, and
 * the pond / cut-off flags. From the forecast (levels per gauge per day per scenario and band) we derive the
 * margin today, the first day it floods under each outcome, and which past floods reached it.
 */
import { Q, lut, type GaugeLevel, CODE_NEVER, CODE_RIVER } from "@cota/engine";
import type { MapForecast, ScenarioId, Band, ReplayIndexRow } from "@cota/data";

export interface Place {
  id: string;
  label: string;
  lat: number;
  lon: number;
  createdAt: string;
  /** From the flood tile at save time; null when the spot is outside the data. */
  cell: { code: number; ground: number; chBin: number; pond: boolean } | null;
  alerts: boolean;
}

export interface PlaceStatus {
  kind: "river" | "high" | "outside" | "land";
  floodLevel: number | null; // local gauge reading at which it floods
  stageToday: number | null; // river stage at its bin today
  marginToday: number | null; // + dry by this much, - under water by this much
  underWaterToday: boolean;
  nearestGauge: { id: string; name: string } | null;
  /** Day index (0 = today) when it first floods, per outcome of the chosen scenario; -1 = not within the forecast. */
  firstFlood: Record<Band, number>;
  /** Highest stage reached at its bin per outcome, and the margin left at that peak. */
  peakMargin: Record<Band, number>;
  cutOff: boolean;
  pond: boolean;
}

export type AlertLevel = "none" | "watch" | "warning" | "flooded";

export interface AlertState {
  level: AlertLevel;
  /** days until the median outcome floods it (0 = today), null when it does not */
  daysP50: number | null;
  daysP90: number | null;
  marginToday: number | null;
}

const BANDS: Band[] = ["p10", "p50", "p90"];

/** Stage at every bin for a day: 0 = today's readings, d > 0 = forecast day d of the scenario/band. */
export function stagesFor(fc: MapForecast, scenario: ScenarioId, band: Band, day: number): Float32Array {
  const levels: GaugeLevel[] = fc.gauges.map((g) => ({ chainage: g.chainage, level: day <= 0 ? g.today : g.sc[scenario][band][Math.min(day, fc.days - 1)] }));
  return lut(levels);
}

export function nearestGauge(fc: MapForecast, chBin: number): { id: string; name: string } | null {
  let best: { id: string; name: string } | null = null;
  let dist = Infinity;
  for (const g of fc.gauges) {
    const d = Math.abs(g.chainage - chBin * 10);
    if (d < dist) {
      dist = d;
      best = { id: g.id, name: g.name };
    }
  }
  return best;
}

export function placeStatus(place: Place, fc: MapForecast, scenario: ScenarioId): PlaceStatus {
  const empty = (kind: PlaceStatus["kind"]): PlaceStatus => ({
    kind,
    floodLevel: null,
    stageToday: null,
    marginToday: null,
    underWaterToday: kind === "river",
    nearestGauge: place.cell ? nearestGauge(fc, place.cell.chBin) : null,
    firstFlood: { p10: -1, p50: -1, p90: -1 },
    peakMargin: { p10: NaN, p50: NaN, p90: NaN },
    cutOff: false,
    pond: !!place.cell?.pond,
  });
  const cell = place.cell;
  if (!cell) return empty("outside");
  if (cell.code === CODE_RIVER) return empty("river");
  if (cell.code === CODE_NEVER) return empty("high");
  const q = Q[cell.code];
  const today = stagesFor(fc, scenario, "p50", 0)[cell.chBin];
  const firstFlood = { p10: -1, p50: -1, p90: -1 } as Record<Band, number>;
  const peakMargin = { p10: NaN, p50: NaN, p90: NaN } as Record<Band, number>;
  for (const b of BANDS) {
    let peak = -Infinity;
    for (let d = 0; d < fc.days; d++) {
      const s = stagesFor(fc, scenario, b, d)[cell.chBin];
      if (s > peak) peak = s;
      if (firstFlood[b] < 0 && s >= q) firstFlood[b] = d;
    }
    peakMargin[b] = q - peak;
  }
  const groundQ = cell.ground !== CODE_NEVER ? Q[cell.ground] : q;
  return {
    kind: "land",
    floodLevel: q,
    stageToday: today,
    marginToday: q - today,
    underWaterToday: today >= q,
    nearestGauge: nearestGauge(fc, cell.chBin),
    firstFlood,
    peakMargin,
    cutOff: cell.ground !== CODE_NEVER && cell.ground < cell.code && groundQ <= today && q > today,
    pond: cell.pond,
  };
}

/**
 * Alert rules (PLAN section 2.8 and milestone 6):
 *  flooded  under water today
 *  warning  the median outcome floods it within 14 days, or the margin today is under 0.3 m
 *  watch    the 90 % outcome floods it within 30 days, or the median within the forecast horizon
 *  none     otherwise
 */
export function alertState(status: PlaceStatus): AlertState {
  const daysP50 = status.firstFlood.p50 >= 0 ? status.firstFlood.p50 : null;
  const daysP90 = status.firstFlood.p90 >= 0 ? status.firstFlood.p90 : null;
  const m = status.marginToday;
  let level: AlertLevel = "none";
  if (status.kind === "land") {
    if (status.underWaterToday) level = "flooded";
    else if ((daysP50 != null && daysP50 <= 14) || (m != null && m < 0.3)) level = "warning";
    else if ((daysP90 != null && daysP90 <= 30) || daysP50 != null) level = "watch";
  }
  return { level, daysP50, daysP90, marginToday: m };
}

/** Past floods whose peak stage at this place's bin reached its flood level. */
export function pastFloodsReaching(place: Place, profiles: { row: ReplayIndexRow; peak_profile: number[] }[]): ReplayIndexRow[] {
  const cell = place.cell;
  if (!cell || cell.code === CODE_RIVER || cell.code === CODE_NEVER) return [];
  const q = Q[cell.code];
  return profiles.filter((p) => isFinite(p.peak_profile[cell.chBin]) && p.peak_profile[cell.chBin] >= q).map((p) => p.row);
}

/** Round a coordinate to about 30 m before it leaves the phone (privacy, PLAN 2.5). */
export function roundCoord(v: number): number {
  return Math.round(v * 3000) / 3000;
}

export function newId(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  return g.crypto?.randomUUID ? g.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
