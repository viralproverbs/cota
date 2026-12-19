/**
 * The timeline behind the map: one continuous day axis from six months ago, through today, to the end of the
 * forecast, and the river level at every gauge on every day. Pure functions, no DOM, so they can be tested.
 */
import type { MapForecast, MapGauge, Recent, ReplayEvent, ScenarioId } from "@cota/data";
import { lut } from "@cota/engine";

export type Band = "p10" | "p50" | "p90";
export const BANDS: Band[] = ["p10", "p50", "p90"];
export const PAST_DAYS = 182;

/** Day axis: d = 0 is today (the forecast start); negatives are the past; `n` positions in total. */
export interface Frame {
  start: string;
  past: number;
  future: number;
  n: number;
}

export function frameOf(f: MapForecast, r: Recent | null): Frame {
  const past = r ? Math.min(PAST_DAYS, r.days - 1) : 0;
  const future = f.days - 1;
  return { start: f.start, past, future, n: past + future + 1 };
}

export function dateOf(start: string, d: number): Date {
  const s = new Date(start + "T12:00:00");
  s.setDate(s.getDate() + d);
  return s;
}

export function isoOf(start: string, d: number): string {
  const dt = dateOf(start, d);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

export interface Level {
  v: number;
  carried: boolean; // no reading that day: the last one before it is repeated
}

/** The level at a gauge on day d: readings in the past (the six-month file ends on the run date), today's reading, the scenario path ahead. */
export function levelOn(g: MapGauge, r: Recent | null, d: number, scen: ScenarioId, band: Band): Level {
  if (d > 0) {
    const arr = g.sc[scen][band];
    return { v: arr[Math.min(d, arr.length - 1)], carried: false };
  }
  if (d === 0 || !r) return { v: g.today, carried: false };
  const vs = r.gauges[g.id];
  if (!vs) return { v: g.today, carried: true };
  const want = vs.length - 1 + d;
  let k = want;
  while (k >= 0 && vs[k] == null) k--;
  if (k >= 0) return { v: vs[k] as number, carried: k !== want };
  let j = Math.max(want, 0);
  while (j < vs.length && vs[j] == null) j++;
  return j < vs.length ? { v: vs[j] as number, carried: true } : { v: g.today, carried: true };
}

/** Stage per 10 km bin for any day, scenario and outcome, memoised. */
export class Stages {
  private cache = new Map<string, Float32Array>();
  constructor(
    public readonly f: MapForecast,
    public readonly r: Recent | null,
  ) {}

  levels(d: number, scen: ScenarioId, band: Band): Level[] {
    return this.f.gauges.map((g) => levelOn(g, this.r, d, scen, band));
  }

  at(d: number, scen: ScenarioId, band: Band): Float32Array {
    const key = `${d}|${scen}|${band}`;
    let s = this.cache.get(key);
    if (!s) {
      const lv = this.levels(d, scen, band);
      s = lut(this.f.gauges.map((g, i) => ({ chainage: g.chainage, level: lv[i].v })));
      this.cache.set(key, s);
    }
    return s;
  }
}

export function nearestGauge(gauges: MapGauge[], chainageKm: number): MapGauge {
  let best = gauges[0];
  for (const g of gauges) if (Math.abs(g.chainage - chainageKm) < Math.abs(best.chainage - chainageKm)) best = g;
  return best;
}

/** Static confidence per reach from the satellite checks (About screen says the same in words). */
export type Confidence = "high" | "medium" | "low";
const CONFIDENCE: Record<string, Confidence> = { asuncion: "high", villeta: "high", concepcion: "high", rosario: "medium" };
export function confidenceAt(gauges: MapGauge[], chBin: number): Confidence {
  return CONFIDENCE[nearestGauge(gauges, chBin * 10).id] ?? "low";
}

/** Month boundaries along the axis, for tick marks. */
export function monthTicks(frame: Frame): { i: number; date: Date }[] {
  const out: { i: number; date: Date }[] = [];
  for (let d = -frame.past; d <= frame.future; d++) {
    const dt = dateOf(frame.start, d);
    if (dt.getDate() === 1) out.push({ i: d + frame.past, date: dt });
  }
  return out;
}

// ---------------------------------------------------------------- past floods (milestone 4)

export interface ReplayLevel extends Level {
  observed: boolean; // a reading that day, else filled along the river
}

/** Stage per bin for every day of a past flood, from the event file; only gauges on the map count. */
export class ReplayStages {
  private cache = new Map<number, Float32Array>();
  readonly gauges: ReplayEvent["gauges"];
  readonly peak: Float32Array;
  constructor(public readonly ev: ReplayEvent) {
    this.gauges = ev.gauges.filter((g) => g.on_map);
    this.peak = Float32Array.from(ev.peak_profile);
  }
  levelOf(gaugeId: string, d: number): ReplayLevel | null {
    const g = this.ev.gauges.find((x) => x.id === gaugeId);
    if (!g) return null;
    const i = Math.min(Math.max(d, 0), g.v.length - 1);
    const v = g.v[i];
    if (v == null) return { v: NaN, carried: true, observed: false };
    return { v, carried: false, observed: g.observed[i] === 1 };
  }
  at(d: number): Float32Array {
    const k = Math.min(Math.max(d, 0), this.ev.days - 1);
    let s = this.cache.get(k);
    if (!s) {
      s = lut(this.gauges.map((g) => ({ chainage: g.chainage, level: g.v[k] ?? NaN })));
      this.cache.set(k, s);
    }
    return s;
  }
  /** Highest level this gauge reached in the event, and the day. */
  peakOf(gaugeId: string): { v: number; day: number } | null {
    const g = this.ev.gauges.find((x) => x.id === gaugeId);
    if (!g) return null;
    let best = -Infinity, day = 0;
    g.v.forEach((v, i) => {
      if (v != null && v > best) {
        best = v;
        day = i;
      }
    });
    return isFinite(best) ? { v: best, day } : null;
  }
}

export function replayFrame(ev: ReplayEvent): Frame {
  return { start: ev.start, past: 0, future: ev.days - 1, n: ev.days };
}
