import { describe, expect, it } from "vitest";
import { levelToCode } from "@cota/engine";
import type { MapForecast } from "@cota/data";
import { alertState, pastFloodsReaching, placeStatus, roundCoord, type Place } from "../places";

/** Two gauges, 100 km apart; the river rises 0.1 m a day in the median, faster in p90, not at all in p10. */
function forecast(days = 60): MapForecast {
  const series = (start: number, rate: number) => Array.from({ length: days }, (_, d) => start + rate * d);
  const sc = (start: number) => ({
    ALL: { p10: series(start, 0), p50: series(start, 0.1), p90: series(start, 0.2), peak: [start, start + 6, start + 12] as [number, number, number], crest: "", p_record: 0 },
  });
  const g = (id: string, chainage: number, today: number) => ({
    id, name: id, lat: 0, lon: 0, chainage, zero: 50, zero_source: "", today, today_date: "2026-12-18", record: 9, record_date: "1983-05-29",
    short_record: false, method: "model" as const, lag: 0, err30: null, err90: null, recent: { start: "2026-12-18", v: [today] }, sc: sc(today) as never,
  });
  return { run_date: "2026-12-18", start: "2026-12-18", days, scenarios: [{ id: "ALL", name: "all", weight: 1 }], gauges: [g("a", 100, 5), g("b", 200, 7)], offset: 0, drivers: {} as never, asuncion: { no_rain_crest: 0, no_rain_date: "" } };
}

const place = (code: number, chBin: number, ground = 255): Place => ({ id: "p", label: "Casa", lat: -25, lon: -57, createdAt: "", alerts: true, cell: { code, ground, chBin, pond: false } });

describe("placeStatus", () => {
  it("margin today and first flood day per outcome", () => {
    // bin 15 (150 km) sits halfway between the gauges: stage today 6.0; a spot that floods at 7.0 m
    const s = placeStatus(place(levelToCode(7.0), 15), forecast(), "ALL");
    expect(s.kind).toBe("land");
    expect(s.stageToday).toBeCloseTo(6.0, 5);
    expect(s.marginToday).toBeCloseTo(1.0, 1);
    expect(s.underWaterToday).toBe(false);
    expect(s.firstFlood.p10).toBe(-1); // never rises
    expect(s.firstFlood.p50).toBe(10); // +0.1 m/day
    expect(s.firstFlood.p90).toBe(5);
    expect(s.peakMargin.p50).toBeLessThan(0);
    expect(s.nearestGauge?.id).toBe("a");
  });
  it("under water today", () => {
    const s = placeStatus(place(levelToCode(5.5), 15), forecast(), "ALL");
    expect(s.underWaterToday).toBe(true);
    expect(s.firstFlood.p50).toBe(0);
  });
  it("river, high ground and outside the data", () => {
    expect(placeStatus(place(0, 15), forecast(), "ALL").kind).toBe("river");
    expect(placeStatus(place(255, 15), forecast(), "ALL").kind).toBe("high");
    expect(placeStatus({ ...place(10, 15), cell: null }, forecast(), "ALL").kind).toBe("outside");
  });
});

describe("alertState", () => {
  it("escalates with time to flooding", () => {
    const fc = forecast();
    expect(alertState(placeStatus(place(levelToCode(5.5), 15), fc, "ALL")).level).toBe("flooded");
    expect(alertState(placeStatus(place(levelToCode(7.0), 15), fc, "ALL")).level).toBe("warning"); // median in 10 days
    expect(alertState(placeStatus(place(levelToCode(9.0), 15), fc, "ALL")).level).toBe("watch"); // median in 30 days
    expect(alertState(placeStatus(place(levelToCode(13.0), 15), fc, "ALL")).level).toBe("none");
    expect(alertState(placeStatus(place(255, 15), fc, "ALL")).level).toBe("none");
  });
});

describe("pastFloodsReaching", () => {
  it("lists floods whose peak profile reached the spot", () => {
    const row = (id: string) => ({ id, year: +id, peak_m: 9, peak_date: null, method: "readings" as const, start: "", days: 1, ongoing: false, minor: false, interpolated_gauges: 0 });
    const high = Array(128).fill(9), low = Array(128).fill(6);
    const got = pastFloodsReaching(place(levelToCode(7.0), 15), [{ row: row("1983"), peak_profile: high }, { row: row("2018"), peak_profile: low }]);
    expect(got.map((r) => r.id)).toEqual(["1983"]);
  });
});

it("rounds coordinates to about 30 m", () => {
  expect(roundCoord(-25.2891234)).toBeCloseTo(-25.289, 3);
  expect(Math.abs(roundCoord(-57.6234567) - -57.6234567)).toBeLessThan(0.0004);
});
