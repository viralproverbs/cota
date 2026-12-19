import { describe, expect, it } from "vitest";
import { buildColors, CODE_NEVER, codeToLevel, COLORS, levelToCode, lut, paintNative, paintZoomed, Q, spotInfo, zeroAt } from "./index";

// The 11 mapped gauges' chainages and zeros (pipeline/data/gauges.json)
const G = [
  { id: "bahia-negra", chainage: 1203.8, zero: 77.4 }, { id: "fuerte-olimpo", chainage: 1045.2, zero: 73.15 },
  { id: "isla-margarita", chainage: 952.8, zero: 71.47 }, { id: "vallemi", chainage: 881.1, zero: 69.72 },
  { id: "concepcion", chainage: 673.2, zero: 65.13 }, { id: "rosario", chainage: 515.7, zero: 58.34 },
  { id: "asuncion", chainage: 373.7, zero: 54.04 }, { id: "villeta", chainage: 340.5, zero: 52.86 },
  { id: "alberdi", chainage: 207.0, zero: 49.0 }, { id: "pilar", chainage: 94.1, zero: 46.46 }, { id: "humaita", chainage: 50.7, zero: 45.9 },
];
const TODAY: Record<string, number> = { "bahia-negra": 4.32, "fuerte-olimpo": 6.52, "isla-margarita": 6.98, vallemi: 7.54, concepcion: 8.47, rosario: 8.4, asuncion: 7.7, villeta: 7.67, alberdi: 8.25, pilar: 7.75, humaita: 7.1 };
const levels = (f = (v: number) => v) => G.map((g) => ({ chainage: g.chainage, level: f(TODAY[g.id]) }));

describe("codes", () => {
  it("round-trips levels", () => {
    expect(Q[1]).toBeCloseTo(-1, 6);
    expect(codeToLevel(levelToCode(7.7))).toBeCloseTo(7.7, 2);
    expect(levelToCode(20)).toBe(CODE_NEVER);
    expect(codeToLevel(0)).toBeNull();
  });
});

describe("lut", () => {
  it("interpolates between gauges and holds flat beyond the ends", () => {
    const L = lut(levels());
    expect(L[37]).toBeCloseTo(7.7 + ((8.4 - 7.7) * (370 - 340.5)) / (373.7 - 340.5) * 0, 1); // bin 37 = 370 km, just below Asunción
    // 370 km lies between Villeta (340.5, 7.67) and Asunción (373.7, 7.70)
    expect(L[37]).toBeCloseTo(7.67 + ((7.7 - 7.67) * (370 - 340.5)) / (373.7 - 340.5), 6);
    expect(L[0]).toBeCloseTo(7.1, 6); // below Humaitá: held
    expect(L[127]).toBeCloseTo(4.32, 6); // above Bahía Negra: held
  });
  it("ignores gauges without a reading", () => {
    const L = lut(levels().map((g, i) => (i === 6 ? { ...g, level: NaN } : g)));
    // Asunción missing: bin 37 interpolates Villeta -> Rosario
    expect(L[37]).toBeCloseTo(7.67 + ((8.4 - 7.67) * (370 - 340.5)) / (515.7 - 340.5), 6);
  });
});

describe("zeroAt", () => {
  it("matches the prototype's interpolation", () => {
    expect(zeroAt(373.7, G)).toBeCloseTo(54.04, 6);
    expect(zeroAt(357.1, G)).toBeCloseTo((54.04 + 52.86) / 2, 6);
    expect(zeroAt(0, G)).toBeCloseTo(45.9, 6);
  });
});

describe("buildColors", () => {
  const now = lut(levels());
  const later = lut(levels((v) => v + 1));
  const earlier = lut(levels((v) => v - 1));
  const asu = 37;
  it("today: wet below the stage, nothing above", () => {
    const { colors, under } = buildColors(now, now, true);
    const cWet = levelToCode(7.0), cDry = levelToCode(8.5);
    expect(colors[(asu << 8) | cWet]).toBe(COLORS.wet[1]); // 0.7 m deep -> middle blue
    expect(under[(asu << 8) | cWet]).toBe(1);
    expect(colors[(asu << 8) | cDry]).toBe(0);
    expect(under[(asu << 8) | cDry]).toBe(0);
  });
  it("later date: newly flooded ground is orange, already flooded stays blue", () => {
    const { colors } = buildColors(now, later);
    expect(colors[(asu << 8) | levelToCode(8.3)]).toBe(COLORS.newlyWet[0]); // dry today, 0.4 m under on the date
    expect(colors[(asu << 8) | levelToCode(7.0)]).toBe(COLORS.wet[2]); // 1.7 m deep on that date
  });
  it("earlier date: ground flooded today but dry then is grey", () => {
    const { colors } = buildColors(now, earlier);
    expect(colors[(asu << 8) | levelToCode(7.2)]).toBe(COLORS.dry);
  });
  it("depth bands: <0.5 light, <1.5 mid, else dark", () => {
    const { colors } = buildColors(now, later);
    expect(colors[(asu << 8) | levelToCode(6.0)]).toBe(COLORS.wet[2]);
  });
});

describe("paint", () => {
  const now = lut(levels());
  const tables = buildColors(now, now, true);
  const tile = { code: new Uint8Array(65536), ch: new Uint8Array(65536).fill(37), gr: new Uint8Array(65536).fill(255), pond: new Uint8Array(65536) };
  // left half floods at 7.0 m (under water), right half at 9.0 m (dry), one river pixel, one cut-off pixel, one pond
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) tile.code[y * 256 + x] = x < 128 ? levelToCode(7.0) : levelToCode(9.0);
  tile.code[0] = 0;
  tile.code[200] = levelToCode(9.0); tile.gr[200] = levelToCode(7.0); // ground below the river, flood level above it
  tile.pond[201] = 1;
  it("native zoom colours by code and bin, river always wet, cut-off purple, pond yellow when shown", () => {
    const out = new Uint32Array(65536);
    paintNative(tile, tables, true, out);
    expect(out[5]).toBe(COLORS.wet[1]);
    expect(out[0]).toBe(COLORS.wet[2]); // code 0 -> treated as code 1 (-1 m): deep water
    expect(out[150]).toBe(0);
    expect(out[200]).toBe(COLORS.cutOff);
    expect(out[201]).toBe(COLORS.pond);
    const out2 = new Uint32Array(65536);
    paintNative(tile, tables, false, out2);
    expect(out2[201]).toBe(0);
  });
  it("zoomed in, the edge between wet and dry is interpolated, not a hard step", () => {
    const out = new Uint32Array(65536);
    paintZoomed(tile, 2, 1, 1, tables, false, out); // the sub-tile covering data columns 64..127 and rows 64..127
    // every pixel here maps to left half (x<128): all wet
    expect(out[0]).toBe(COLORS.wet[1]);
    const out2 = new Uint32Array(65536);
    paintZoomed(tile, 1, 0, 0, tables, false, out2); // columns 0..127 -> wet, but the right edge touches column 128
    const lastRowStart = 100 * 256;
    const colours = new Set<number>();
    for (let x = 240; x < 256; x++) colours.add(out2[lastRowStart + x]);
    expect(colours.size).toBeGreaterThan(1); // transition pixels near the edge take interpolated codes
  });
});

describe("spotInfo", () => {
  const now = lut(levels());
  const later = lut(levels((v) => v + 1));
  const stages = (d: number) => (d === 0 ? now : d === 1 ? later : null);
  it("reports ground, flood level, margin and first flood day", () => {
    const info = spotInfo(levelToCode(8.2), levelToCode(8.2), 37, false, stages, 2, 0, 54.04);
    expect(info).not.toBe("river");
    const s = info as Exclude<typeof info, string>;
    expect(s.floodLevel).toBeCloseTo(8.18, 2); // nearest code
    expect(s.ground).toBeCloseTo(8.18 + 54.04, 2);
    expect(s.depthOn!).toBeLessThan(0); // dry today
    expect(s.firstFloodDay).toBe(1);
  });
  it("names the river and high ground", () => {
    expect(spotInfo(0, 0, 37, false, stages, 2, 0, 54.04)).toBe("river");
    expect(spotInfo(255, 255, 37, false, stages, 2, 0, 54.04)).toBe("high");
  });
});
