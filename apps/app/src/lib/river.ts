/** Helpers shared by the River tab and the gauge detail: loading the files, 24 h change, chart axes. */
import type { Dataset, MapForecast, MapGauge, Recent, ScenarioId, StationRow, Summary } from "@cota/data";
import { fmtDate, type Lang } from "@cota/i18n";
import type { Tick } from "@/components/Chart";
import { useJson, type Remote } from "@/lib/data";

export const SCENARIOS: ScenarioId[] = ["ALL", "A", "B", "C", "D"];

export interface RiverData {
  summary: Remote<Summary>;
  forecast: Remote<MapForecast>;
  recent: Remote<Recent>;
  stations: Remote<Dataset<StationRow>>;
}

export function useRiverData(lang: Lang): RiverData {
  const dl = lang === "en" ? "en" : "es";
  return {
    summary: useJson<Summary>("latest/summary.json"),
    forecast: useJson<MapForecast>("latest/map/forecast.json"),
    recent: useJson<Recent>("latest/readings/6m.json"),
    stations: useJson<Dataset<StationRow>>(`latest/${dl}/stations.json`),
  };
}

/** Last reading and the change against the day before, from the six-month series. */
export function lastAndChange(v: (number | null)[] | undefined): { last: number | null; change: number | null; idx: number } {
  if (!v) return { last: null, change: null, idx: -1 };
  let i = v.length - 1;
  while (i >= 0 && v[i] == null) i--;
  if (i < 0) return { last: null, change: null, idx: -1 };
  const last = v[i] as number;
  const prev = i > 0 ? v[i - 1] : null;
  return { last, change: prev == null ? null : Math.round((last - prev) * 100) / 100, idx: i };
}

export type Trend = "rising" | "falling" | "steady";
export function trend(change: number | null): Trend {
  if (change == null || Math.abs(change) < 0.03) return "steady";
  return change > 0 ? "rising" : "falling";
}

export function signed(v: number, digits: number, lang: Lang): string {
  const s = Math.abs(v).toFixed(digits);
  const n = lang === "en" ? s : s.replace(".", ",");
  return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${n}`;
}

export function addDays(iso: string, days: number): Date {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  return d;
}

/** One tick on the first of each month between index 0 and n, thinned when the axis is long. */
export function monthTicks(startIso: string, n: number, lang: Lang, width = 340): Tick[] {
  const ticks: Tick[] = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(startIso, i);
    if (d.getDate() === 1) ticks.push({ i, label: fmtDate(d.toISOString().slice(0, 10), { month: "short" }, lang).replace(".", "") });
  }
  const maxTicks = Math.max(3, Math.floor(width / 48));
  if (ticks.length > maxTicks) {
    const step = Math.ceil(ticks.length / maxTicks);
    return ticks.filter((_, k) => k % step === 0);
  }
  return ticks;
}

/** Index in the six-month series of the forecast's first day (the run date). */
export function forecastFrom(recent: Recent, forecastStart: string): number {
  const ms = new Date(forecastStart + "T12:00:00").getTime() - new Date(recent.start + "T12:00:00").getTime();
  return Math.round(ms / 86_400_000);
}

export function gaugeById(fc: MapForecast | null, id: string | undefined): MapGauge | undefined {
  return fc?.gauges.find((g) => g.id === id);
}

export function recordYear(g: MapGauge): string {
  return g.record_date ? g.record_date.slice(0, 4) : "";
}
