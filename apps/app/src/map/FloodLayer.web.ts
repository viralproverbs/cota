/**
 * The flood overlay as a MapLibre GL JS custom layer (web).
 *
 * Data tiles (RGB PNG, see types.ts) are uploaded once as NEAREST-filtered textures. The colour for every
 * pixel comes from a 256×128 look-up texture built by the engine for the chosen date (`setTables`), so
 * scrubbing the timeline costs one 128 KB texture upload per frame and no per-pixel CPU work. The fragment
 * shader reproduces the prototype's `paint()` (engine `paintNative` / `paintZoomed`): colour = LUT[bin][code];
 * transparent cells fall back to "cut off" when the ground band is under water, else to "pond" when asked.
 * Past the data zoom (12) the flood level code is interpolated between the four neighbouring cells, with
 * 255 (never) treated as high ground, so edges stay smooth instead of turning into squares.
 */
import type { ColorTables } from "@cota/engine";
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from "maplibre-gl";
import { dataZoom, findAncestor, lngLatToTile, pixelInTile, tileKey, tileMercator, tilesInBounds, type TileId } from "./tiles";
import { FLOOD_MAX_ZOOM, FLOOD_MIN_ZOOM, FLOOD_TILE_URL, type FloodLayerApi, type FloodSample } from "./types";

export interface FloodLayerOptions {
  id?: string;
  /** Folder holding {z}/{x}/{y}.png and index.json. Default FLOOD_TILE_URL. */
  baseUrl?: string;
  tileUrl?: (z: number, x: number, y: number) => string;
  indexUrl?: string;
  /** Decoded tiles kept on the GPU. */
  cacheSize?: number;
  /** Tiles fetched at the same time. */
  concurrency?: number;
}

type TileStatus = "loading" | "ready" | "empty" | "error";

interface TileEntry {
  id: TileId;
  key: string;
  status: TileStatus;
  tex: WebGLTexture | null;
  blob: Blob | null; // kept for sample(): decoded on demand
  lastUsed: number;
}

const VS = `#version 300 es
precision highp float;
in vec2 a_pos;
uniform mat4 u_matrix;
out vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;

// Colours as the engine defines them (COLORS.cutOff, COLORS.pond, compare hatch), premultiplied in the shader.
const FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_data;   // 256x256 RGBA8: R code, G bin|pond, B ground
uniform sampler2D u_lut;    // 256x128 RGBA8: x = code, y = bin
uniform sampler2D u_under;  // 256x128 R8:    x = code, y = bin
uniform sampler2D u_cmp;    // 256x128 RGBA8 compare table (optional)
uniform vec2 u_uv0;         // sub-rectangle of the texture this quad shows (origin)
uniform float u_uvScale;    //   and its size (1 = whole tile)
uniform bool u_zoomed;      // interpolate codes (quad larger than the data)
uniform bool u_showPond;
uniform bool u_hasCmp;

const vec4 CUT = vec4(168.0, 85.0, 247.0, 140.0) / 255.0;
const vec4 POND = vec4(250.0, 204.0, 21.0, 170.0) / 255.0;
const vec4 HATCH = vec4(220.0, 38.0, 38.0, 160.0) / 255.0;

ivec3 cell(ivec2 p) {
  vec4 d = texelFetch(u_data, p, 0);
  return ivec3(int(d.r * 255.0 + 0.5), int(d.g * 255.0 + 0.5), int(d.b * 255.0 + 0.5));
}

vec4 fallback(int bin, int gr, bool pond) {
  float u = texelFetch(u_under, ivec2(gr, bin), 0).r;
  if (u > 0.0) return CUT;
  if (pond && u_showPond) return POND;
  return vec4(0.0);
}

void main() {
  vec2 t = (u_uv0 + v_uv * u_uvScale) * 256.0; // data-pixel coordinates inside the texture
  vec4 col;
  int binN; int grN; bool pondN; // nearest cell, for the fallback and the compare table
  if (!u_zoomed) {
    ivec2 p = clamp(ivec2(floor(t)), ivec2(0), ivec2(255));
    ivec3 c = cell(p);
    int code = c.x == 0 ? 1 : c.x;
    binN = c.y & 127; pondN = c.y >= 128; grN = c.z;
    col = texelFetch(u_lut, ivec2(code, binN), 0);
    if (col.a == 0.0) col = fallback(binN, grN, pondN);
    if (u_hasCmp && col.a == 0.0) {
      vec4 cc = texelFetch(u_cmp, ivec2(code, binN), 0);
      if (cc.a > 0.0 && mod(gl_FragCoord.x + gl_FragCoord.y, 8.0) < 2.0) col = HATCH;
    }
  } else {
    vec2 f = clamp(t - 0.5, vec2(0.0), vec2(254.999));
    ivec2 i = ivec2(floor(f));
    vec2 w = f - vec2(i);
    ivec3 c00 = cell(i), c10 = cell(i + ivec2(1, 0)), c01 = cell(i + ivec2(0, 1)), c11 = cell(i + ivec2(1, 1));
    ivec3 n = w.y < 0.5 ? (w.x < 0.5 ? c00 : c10) : (w.x < 0.5 ? c01 : c11);
    float k00 = float(c00.x == 0 ? 1 : c00.x), k10 = float(c10.x == 0 ? 1 : c10.x);
    float k01 = float(c01.x == 0 ? 1 : c01.x), k11 = float(c11.x == 0 ? 1 : c11.x);
    int code = int((k00 * (1.0 - w.x) + k10 * w.x) * (1.0 - w.y) + (k01 * (1.0 - w.x) + k11 * w.x) * w.y + 0.5);
    if (code > 254) code = 254;
    // chainage bin from the lowest-code neighbour, as the prototype does
    ivec3 m = c00; float mc = k00;
    if (k10 < mc) { m = c10; mc = k10; }
    if (k01 < mc) { m = c01; mc = k01; }
    if (k11 < mc) { m = c11; }
    if (n.x == 255 && code >= 250) code = 255;
    int binM = m.y & 127;
    binN = n.y & 127; pondN = n.y >= 128; grN = n.z;
    col = texelFetch(u_lut, ivec2(code, binM), 0);
    if (col.a == 0.0) col = fallback(binN, grN, pondN);
    if (u_hasCmp && col.a == 0.0) {
      vec4 cc = texelFetch(u_cmp, ivec2(code, binM), 0);
      if (cc.a > 0.0 && mod(gl_FragCoord.x + gl_FragCoord.y, 8.0) < 2.0) col = HATCH;
    }
  }
  fragColor = vec4(col.rgb * col.a, col.a); // premultiplied, blended with ONE, ONE_MINUS_SRC_ALPHA
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("flood layer: cannot create shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`flood layer shader: ${log}`);
  }
  return sh;
}

function makeTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error("flood layer: cannot create texture");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

/** Column-major 4x4 multiply: out = a * b (gl-matrix convention). */
function mul4(a: ArrayLike<number>, b: ArrayLike<number>, out: Float32Array): Float32Array {
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}

export type FloodLayer = FloodLayerApi & CustomLayerInterface;

export function createFloodLayer(opts: FloodLayerOptions = {}): FloodLayer {
  const id = opts.id ?? "flood";
  const base = (opts.baseUrl ?? FLOOD_TILE_URL).replace(/\/$/, "");
  const tileUrl = opts.tileUrl ?? ((z: number, x: number, y: number) => `${base}/${z}/${x}/${y}.png`);
  const indexUrl = opts.indexUrl ?? `${base}/index.json`;
  const cacheSize = opts.cacheSize ?? 200;
  const concurrency = opts.concurrency ?? 8;

  let map: MlMap | null = null;
  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let vbo: WebGLBuffer | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let lutTex: WebGLTexture | null = null;
  let underTex: WebGLTexture | null = null;
  let cmpTex: WebGLTexture | null = null;
  let loc: Record<string, WebGLUniformLocation | null> = {};

  // the current tables are kept so they can be (re)uploaded after onAdd or a context loss
  let tables: ColorTables | null = null;
  let compare: ColorTables | null = null;
  let showPond = false;
  let lutDirty = false;
  let cmpDirty = false;

  let index: Set<string> | null = null; // null until loaded; "*" means unknown (serve everything)
  let indexAll = false;
  const tiles = new Map<string, TileEntry>();
  const queue: TileEntry[] = [];
  let inFlight = 0;
  let frame = 0;
  const tileMatrix = new Float32Array(16);
  const tileLocal = new Float64Array(16);
  const decoded = new Map<string, { code: Uint8Array; g: Uint8Array; b: Uint8Array }>(); // small cache for sample()

  // ---------------------------------------------------------------- index and fetching
  const indexReady: Promise<void> = fetch(indexUrl)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((list: [number, number, number][]) => {
      index = new Set(list.map(([z, x, y]) => `${z}/${x}/${y}`));
      map?.triggerRepaint();
    })
    .catch(() => {
      index = new Set();
      indexAll = true; // no index: try every tile and remember the misses
      map?.triggerRepaint();
    });

  const exists = (key: string) => (index == null ? false : indexAll || index.has(key));

  function entry(t: TileId): TileEntry {
    const key = tileKey(t);
    let e = tiles.get(key);
    if (!e) {
      e = { id: t, key, status: "loading", tex: null, blob: null, lastUsed: frame };
      tiles.set(key, e);
      queue.push(e);
      pump();
    }
    e.lastUsed = frame;
    return e;
  }

  function pump() {
    while (inFlight < concurrency && queue.length) {
      const e = queue.shift()!;
      if (!tiles.has(e.key)) continue; // evicted before it started
      inFlight++;
      load(e).finally(() => {
        inFlight--;
        pump();
      });
    }
  }

  async function load(e: TileEntry) {
    try {
      const r = await fetch(tileUrl(e.id.z, e.id.x, e.id.y));
      if (r.status === 404) {
        e.status = "empty";
        return;
      }
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob();
      if (!tiles.has(e.key)) return; // evicted meanwhile
      e.blob = blob;
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      if (!gl || !tiles.has(e.key)) {
        bmp.close();
        return;
      }
      const tex = makeTexture(gl);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      bmp.close();
      e.tex = tex;
      e.status = "ready";
      map?.triggerRepaint();
    } catch {
      e.status = "error";
    }
  }

  function evict() {
    if (tiles.size <= cacheSize) return;
    const victims = [...tiles.values()].filter((e) => e.lastUsed !== frame).sort((a, b) => a.lastUsed - b.lastUsed);
    for (const v of victims) {
      if (tiles.size <= cacheSize) break;
      if (v.tex && gl) gl.deleteTexture(v.tex);
      tiles.delete(v.key);
      decoded.delete(v.key);
    }
  }

  // ---------------------------------------------------------------- GPU setup
  function setup(g: WebGL2RenderingContext) {
    gl = g;
    const vs = compile(g, g.VERTEX_SHADER, VS);
    const fs = compile(g, g.FRAGMENT_SHADER, FS);
    const p = g.createProgram();
    if (!p) throw new Error("flood layer: cannot create program");
    g.attachShader(p, vs);
    g.attachShader(p, fs);
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(`flood layer link: ${g.getProgramInfoLog(p)}`);
    g.deleteShader(vs);
    g.deleteShader(fs);
    program = p;
    loc = Object.fromEntries(
      ["u_matrix", "u_data", "u_lut", "u_under", "u_cmp", "u_uv0", "u_uvScale", "u_zoomed", "u_showPond", "u_hasCmp"].map((n) => [n, g.getUniformLocation(p, n)]),
    );
    const aPos = g.getAttribLocation(p, "a_pos");
    vao = g.createVertexArray();
    vbo = g.createBuffer();
    g.bindVertexArray(vao);
    g.bindBuffer(g.ARRAY_BUFFER, vbo);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), g.STATIC_DRAW);
    g.enableVertexAttribArray(aPos);
    g.vertexAttribPointer(aPos, 2, g.FLOAT, false, 0, 0);
    g.bindVertexArray(null);

    lutTex = makeTexture(g);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, 256, 128, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    underTex = makeTexture(g);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    g.texImage2D(g.TEXTURE_2D, 0, g.R8, 256, 128, 0, g.RED, g.UNSIGNED_BYTE, null);
    cmpTex = makeTexture(g);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, 256, 128, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    lutDirty = tables != null;
    cmpDirty = compare != null;
  }

  function uploadTables(g: WebGL2RenderingContext) {
    if (lutDirty && tables) {
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
      g.bindTexture(g.TEXTURE_2D, lutTex);
      g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, 256, 128, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(tables.colors.buffer, tables.colors.byteOffset, 256 * 128 * 4));
      g.bindTexture(g.TEXTURE_2D, underTex);
      g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, 256, 128, g.RED, g.UNSIGNED_BYTE, tables.under);
      lutDirty = false;
    }
    if (cmpDirty) {
      g.bindTexture(g.TEXTURE_2D, cmpTex);
      if (compare) {
        g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
        g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, 256, 128, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(compare.colors.buffer, compare.colors.byteOffset, 256 * 128 * 4));
      }
      cmpDirty = false;
    }
  }

  // ---------------------------------------------------------------- drawing
  function drawTile(g: WebGL2RenderingContext, main: ArrayLike<number>, target: TileId, src: TileEntry, u0: number, v0: number, scale: number, zoomed: boolean) {
    const m = tileMercator(target);
    // tile-local [0,1] -> mercator world: scale by m.size, translate by (m.x0, m.y0); done in float64 before the upload
    tileLocal.fill(0);
    tileLocal[0] = m.size;
    tileLocal[5] = m.size;
    tileLocal[10] = 1;
    tileLocal[12] = m.x0;
    tileLocal[13] = m.y0;
    tileLocal[15] = 1;
    mul4(main, tileLocal, tileMatrix);
    g.uniformMatrix4fv(loc.u_matrix, false, tileMatrix);
    g.uniform2f(loc.u_uv0, u0, v0);
    g.uniform1f(loc.u_uvScale, scale);
    g.uniform1i(loc.u_zoomed, zoomed ? 1 : 0);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, src.tex);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  }

  function render(g: WebGL2RenderingContext, options: CustomRenderMethodInput) {
    if (!map || !program || !tables) return;
    frame++;
    const zoom = map.getZoom();
    const zd = dataZoom(zoom);
    const b = map.getBounds();
    const wanted = tilesInBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, zd);
    if (wanted.length > 256) return; // absurd viewport (zoomed far out past our range): draw nothing rather than thrash

    uploadTables(g);
    g.useProgram(program);
    g.bindVertexArray(vao);
    g.disable(g.DEPTH_TEST);
    g.disable(g.STENCIL_TEST);
    g.disable(g.CULL_FACE);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.uniform1i(loc.u_data, 0);
    g.uniform1i(loc.u_lut, 1);
    g.uniform1i(loc.u_under, 2);
    g.uniform1i(loc.u_cmp, 3);
    g.uniform1i(loc.u_showPond, showPond ? 1 : 0);
    g.uniform1i(loc.u_hasCmp, compare ? 1 : 0);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, lutTex);
    g.activeTexture(g.TEXTURE2);
    g.bindTexture(g.TEXTURE_2D, underTex);
    g.activeTexture(g.TEXTURE3);
    g.bindTexture(g.TEXTURE_2D, cmpTex);

    const main = options.defaultProjectionData.mainMatrix;
    const enlarged = zoom > FLOOD_MAX_ZOOM; // z12 data drawn bigger than its pixels
    for (const t of wanted) {
      if (!exists(tileKey(t))) continue; // nothing there (the builder writes every zoom where there is data)
      const e = entry(t);
      if (e.status === "ready" && e.tex) {
        drawTile(g, main, t, e, 0, 0, 1, enlarged);
        continue;
      }
      if (e.status === "empty" || e.status === "error") continue;
      // loading: draw the nearest loaded ancestor's sub-rectangle, so the map never flashes empty
      const anc = findAncestor(t, (k) => k !== e.key && tiles.get(k)?.status === "ready", FLOOD_MIN_ZOOM);
      if (anc) {
        const a = tiles.get(tileKey(anc.tile))!;
        a.lastUsed = frame;
        drawTile(g, main, t, a, anc.u0, anc.v0, anc.scale, true);
      }
    }
    g.bindVertexArray(null);
    evict();
  }

  // ---------------------------------------------------------------- sampling (tap-a-spot)
  async function decodeTile(e: TileEntry): Promise<{ code: Uint8Array; g: Uint8Array; b: Uint8Array } | null> {
    const hit = decoded.get(e.key);
    if (hit) return hit;
    let blob = e.blob;
    if (!blob) {
      const r = await fetch(tileUrl(e.id.z, e.id.x, e.id.y));
      if (!r.ok) return null;
      blob = await r.blob();
      e.blob = blob;
    }
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const cv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
    const ctx = cv.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const px = ctx.getImageData(0, 0, 256, 256).data;
    const code = new Uint8Array(65536), g = new Uint8Array(65536), b = new Uint8Array(65536);
    for (let i = 0, j = 0; i < 65536; i++, j += 4) {
      code[i] = px[j];
      g[i] = px[j + 1];
      b[i] = px[j + 2];
    }
    const out = { code, g, b };
    decoded.set(e.key, out);
    if (decoded.size > 16) decoded.delete(decoded.keys().next().value!);
    return out;
  }

  async function sample(lng: number, lat: number): Promise<FloodSample | null> {
    await indexReady;
    const f = lngLatToTile(lng, lat, FLOOD_MAX_ZOOM);
    const t: TileId = { z: FLOOD_MAX_ZOOM, x: Math.floor(f.x), y: Math.floor(f.y) };
    const key = tileKey(t);
    if (!exists(key)) return null;
    let e = tiles.get(key);
    if (!e) e = { id: t, key, status: "loading", tex: null, blob: null, lastUsed: frame }; // not cached for drawing: just decode
    const d = await decodeTile(e);
    if (!d) return null;
    const { px, py } = pixelInTile(lng, lat, t);
    const i = py * 256 + px;
    return { code: d.code[i], ground: d.b[i], chBin: d.g[i] & 127, pond: d.g[i] >= 128 };
  }

  // ---------------------------------------------------------------- the layer object
  const layer: FloodLayer = {
    id,
    type: "custom",
    renderingMode: "2d",
    onAdd(m: MlMap, g: WebGL2RenderingContext) {
      map = m;
      setup(g);
    },
    onRemove() {
      layer.dispose();
    },
    render,
    setTables(t: ColorTables, pond: boolean) {
      tables = t;
      showPond = pond;
      lutDirty = true;
      map?.triggerRepaint();
    },
    setCompare(t: ColorTables | null) {
      compare = t;
      cmpDirty = true;
      map?.triggerRepaint();
    },
    sample,
    dispose() {
      if (gl) {
        for (const e of tiles.values()) if (e.tex) gl.deleteTexture(e.tex);
        if (lutTex) gl.deleteTexture(lutTex);
        if (underTex) gl.deleteTexture(underTex);
        if (cmpTex) gl.deleteTexture(cmpTex);
        if (vbo) gl.deleteBuffer(vbo);
        if (vao) gl.deleteVertexArray(vao);
        if (program) gl.deleteProgram(program);
      }
      tiles.clear();
      decoded.clear();
      queue.length = 0;
      lutTex = underTex = cmpTex = null;
      vbo = null;
      vao = null;
      program = null;
      gl = null;
      map = null;
    },
  };
  return layer;
}
