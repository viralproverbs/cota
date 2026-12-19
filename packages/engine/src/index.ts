/**
 * Cota flood engine: pure functions, no DOM, no React. Ported from cota-seed/prototypes/flood_map.html.
 *
 * Units: river levels are gauge readings in metres on each gauge's own scale. A pixel's flood level code
 * c (1..254) means the reading -1 + 0.06·(c-1) m on the nearest gauges, interpolated along the river;
 * 0 is permanent river, 255 is never / no data.
 */

export const CODE_NEVER = 255;
export const CODE_RIVER = 0;
export const N_BINS = 128; // 10 km bins of distance along the river
export const BIN_KM = 10;

/** Level in metres for each code (index 0 and 255 unused). */
export const Q: Float32Array = (() => {
  const q = new Float32Array(256);
  for (let c = 1; c < 255; c++) q[c] = -1 + 0.06 * (c - 1);
  return q;
})();

export function codeToLevel(code: number): number | null {
  return code === CODE_RIVER || code === CODE_NEVER ? null : Q[code];
}

export function levelToCode(level: number): number {
  if (!isFinite(level) || level >= 14.18) return CODE_NEVER;
  return Math.min(Math.max(Math.round((level + 1) / 0.06), 0), 253) + 1;
}

export interface GaugeLevel {
  chainage: number; // km from the Paraguay-Paraná confluence
  level: number; // reading on that gauge's scale, metres
}

/**
 * Stage for each 10 km bin along the river, interpolated linearly between gauges by distance;
 * held flat beyond the first and last gauge. Identical to `lut` in the prototype.
 */
export function lut(gauges: GaugeLevel[]): Float32Array {
  const pts = gauges
    .filter((g) => isFinite(g.level))
    .map((g) => [g.chainage, g.level] as [number, number])
    .sort((p, q) => p[0] - q[0]);
  const L = new Float32Array(N_BINS);
  if (pts.length === 0) return L.fill(NaN);
  for (let b = 0; b < N_BINS; b++) {
    const c = b * BIN_KM;
    let v: number;
    if (c <= pts[0][0]) v = pts[0][1];
    else if (c >= pts[pts.length - 1][0]) v = pts[pts.length - 1][1];
    else {
      v = pts[pts.length - 1][1];
      for (let k = 1; k < pts.length; k++)
        if (c <= pts[k][0]) {
          const [c0, v0] = pts[k - 1];
          const [c1, v1] = pts[k];
          v = v0 + ((v1 - v0) * (c - c0)) / (c1 - c0);
          break;
        }
    }
    L[b] = v;
  }
  return L;
}

/** Gauge zero (m above sea level) at a chainage, interpolated between gauges. */
export function zeroAt(chainage: number, gauges: { chainage: number; zero: number }[]): number {
  const g = gauges.slice().sort((a, b) => a.chainage - b.chainage);
  const x = g.map((v) => v.chainage);
  const y = g.map((v) => v.zero);
  if (chainage <= x[0]) return y[0];
  if (chainage >= x[x.length - 1]) return y[y.length - 1];
  for (let i = 1; i < x.length; i++)
    if (chainage <= x[i]) return y[i - 1] + ((y[i] - y[i - 1]) * (chainage - x[i - 1])) / (x[i] - x[i - 1]);
  return y[y.length - 1];
}

/** Packed RGBA as the prototype stores it in a Uint32 (little-endian ABGR). */
export const rgba = (r: number, g: number, b: number, a: number) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

export const COLORS = {
  wet: [rgba(125, 184, 255, 150), rgba(59, 130, 246, 170), rgba(29, 78, 216, 190)],
  newlyWet: [rgba(251, 146, 60, 175), rgba(234, 88, 12, 195), rgba(154, 52, 18, 210)],
  dry: rgba(203, 213, 225, 105),
  cutOff: rgba(168, 85, 247, 140),
  pond: rgba(250, 204, 21, 170),
};

export interface ColorTables {
  /** colour for [bin << 8 | code]; 0 = transparent */
  colors: Uint32Array;
  /** 1 where the code is under water on the chosen date, for the "cut off behind higher ground" test on the ground band */
  under: Uint8Array;
}

/**
 * Colour table for one frame. `now` is the stage per bin today (reference), `then` the stage on the chosen date.
 * Blue: under water now and then (darker = deeper). Orange: newly under water. Grey: flooded today, dry then.
 * Identical to `buildColors` in the prototype.
 */
export function buildColors(now: Float32Array, then: Float32Array, same = false): ColorTables {
  const C = new Uint32Array(N_BINS * 256);
  const K = new Uint8Array(N_BINS * 256);
  const { wet, newlyWet: nw, dry } = COLORS;
  for (let b = 0; b < N_BINS; b++) {
    const s = then[b];
    const s0 = now[b];
    for (let c = 1; c < 255; c++) {
      const q = Q[c];
      const k = (b << 8) | c;
      if (q <= s) {
        const d = s - q;
        const lvl = d < 0.5 ? 0 : d < 1.5 ? 1 : 2;
        C[k] = same || q <= s0 ? wet[lvl] : nw[lvl];
      } else if (q <= s0) C[k] = dry;
      if (q <= s) K[k] = 1;
    }
  }
  return { colors: C, under: K };
}

export interface DataTile {
  code: Uint8Array; // 256*256 flood-level codes
  ch: Uint8Array; // chainage bin per pixel (0..127)
  gr: Uint8Array; // ground code per pixel
  pond: Uint8Array; // 1 = rain-ponding hollow
}

/**
 * Paint a 256x256 tile at native zoom (one data cell per pixel). `out` is the tile's Uint32 pixel buffer.
 */
export function paintNative(t: DataTile, tables: ColorTables, showPond: boolean, out: Uint32Array) {
  const C = tables.colors, K = tables.under, P = showPond ? COLORS.pond : 0, U = COLORS.cutOff;
  for (let i = 0; i < 65536; i++) {
    const k = t.ch[i] << 8;
    let v = C[k | (t.code[i] || 1)]; // the permanent river (0) is always under water
    if (!v) v = K[k | t.gr[i]] ? U : t.pond[i] ? P : 0;
    out[i] = v;
  }
}

/**
 * Paint a 256x256 tile zoomed past the data by `s` levels (this tile covers 1/4^s of the data tile, offset
 * ox, oy in sub-tiles): interpolate the flood LEVEL code between the four neighbouring cells, so edges stay
 * smooth instead of turning into squares. No-data cells (255) count as high ground. Identical to the prototype.
 */
export function paintZoomed(t: DataTile, s: number, ox: number, oy: number, tables: ColorTables, showPond: boolean, out: Uint32Array) {
  const C = tables.colors, K = tables.under, P = showPond ? COLORS.pond : 0, U = COLORS.cutOff;
  const code = t.code, ch = t.ch, gr = t.gr, pd = t.pond;
  const sz = 256 >> s || 1, f = sz / 256, x0 = ox * sz, y0 = oy * sz;
  for (let yy = 0, o = 0; yy < 256; yy++) {
    const fy = Math.min(Math.max(y0 + (yy + 0.5) * f - 0.5, 0), 254.999), iy = fy | 0, ty = fy - iy;
    for (let xx = 0; xx < 256; xx++, o++) {
      const fx = Math.min(Math.max(x0 + (xx + 0.5) * f - 0.5, 0), 254.999), ix = fx | 0, tx = fx - ix;
      const i00 = iy * 256 + ix, i10 = i00 + 1, i01 = i00 + 256, i11 = i01 + 1;
      const n = ty < 0.5 ? (tx < 0.5 ? i00 : i10) : tx < 0.5 ? i01 : i11;
      const c00 = code[i00] || 1, c10 = code[i10] || 1, c01 = code[i01] || 1, c11 = code[i11] || 1;
      let c = ((c00 * (1 - tx) + c10 * tx) * (1 - ty) + (c01 * (1 - tx) + c11 * tx) * ty + 0.5) | 0;
      if (c > 254) c = 254;
      let m = i00, mc = c00;
      if (c10 < mc) { m = i10; mc = c10; }
      if (c01 < mc) { m = i01; mc = c01; }
      if (c11 < mc) m = i11;
      if (code[n] === 255 && c >= 250) c = 255;
      const kk = ch[m] << 8;
      let v = C[kk | c];
      if (!v) v = K[(ch[n] << 8) | gr[n]] ? U : pd[n] ? P : 0;
      out[o] = v;
    }
  }
}

/** What the tap-a-spot card needs for one pixel. */
export interface SpotInfo {
  ground: number | null; // m above sea level
  floodLevel: number | null; // local gauge reading at which it floods (null = never in range)
  floodLevelAsl: number | null; // the same as m above sea level
  depthOn: number | null; // + under water by this much, - dry by this much, on the chosen date
  cutOff: boolean; // lower than the river but walled off by higher ground
  pond: boolean;
  firstFloodDay: number | null; // index into the day series, -1 none, 0 already
}

export function spotInfo(code: number, groundCode: number, chBin: number, pond: boolean, stagesByDay: (bin: number) => Float32Array | null,
  nDays: number, dayIndex: number, zero: number): SpotInfo | "river" | "high" {
  if (code === CODE_RIVER) return "river";
  const q = code === CODE_NEVER ? null : Q[code];
  const ground = groundCode !== CODE_NEVER ? Q[groundCode] : q;
  if (q == null && ground == null) return "high";
  const stage = (d: number) => stagesByDay(d)?.[chBin] ?? NaN;
  const s = stage(dayIndex);
  let first: number | null = null;
  if (q != null) {
    first = -1;
    for (let d = 0; d < nDays; d++) if (q <= stage(d)) { first = d; break; }
  }
  return {
    ground: ground == null ? null : ground + zero,
    floodLevel: q,
    floodLevelAsl: q == null ? null : q + zero,
    depthOn: q == null || !isFinite(s) ? null : s - q,
    cutOff: q != null && groundCode !== CODE_NEVER && groundCode < code && Q[groundCode] <= s && q > s,
    pond,
    firstFloodDay: first,
  };
}
