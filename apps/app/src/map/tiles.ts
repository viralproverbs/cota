/**
 * Pure tile maths for the flood overlay: no DOM, no WebGL, unit-tested.
 * Web-mercator XYZ tiles; mercator "world" coordinates run 0..1 from the north-west corner, like
 * MapLibre's MercatorCoordinate.
 */
import { FLOOD_MAX_ZOOM, FLOOD_MIN_ZOOM } from "./types";

export interface TileId {
  z: number;
  x: number;
  y: number;
}

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export const tileKey = (t: TileId | { z: number; x: number; y: number }) => `${t.z}/${t.x}/${t.y}`;

/** Mercator world x (0..1) for a longitude. */
export function mercX(lng: number): number {
  return (lng + 180) / 360;
}

/** Mercator world y (0..1) for a latitude, clamped to the web-mercator range. */
export function mercY(lat: number): number {
  const l = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const s = Math.sin((l * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

/** Fractional tile coordinates of a point at zoom z (floor them for the tile index). */
export function lngLatToTile(lng: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  return { x: mercX(lng) * n, y: mercY(lat) * n };
}

/** The data zoom used for a map zoom: whole levels between FLOOD_MIN_ZOOM and FLOOD_MAX_ZOOM. */
export function dataZoom(mapZoom: number): number {
  return Math.max(FLOOD_MIN_ZOOM, Math.min(FLOOD_MAX_ZOOM, Math.floor(mapZoom)));
}

/** Every tile at zoom z that touches the bounds, row by row. Longitudes are not wrapped (Paraguay is far from the antimeridian). */
export function tilesInBounds(b: Bounds, z: number): TileId[] {
  const n = 2 ** z;
  const x0 = Math.max(0, Math.floor(mercX(b.west) * n));
  const x1 = Math.min(n - 1, Math.floor(mercX(b.east) * n));
  const y0 = Math.max(0, Math.floor(mercY(b.north) * n));
  const y1 = Math.min(n - 1, Math.floor(mercY(b.south) * n));
  const out: TileId[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ z, x, y });
  return out;
}

/** Mercator extent of a tile: origin (north-west corner) and size, in world units 0..1. */
export function tileMercator(t: TileId): { x0: number; y0: number; size: number } {
  const size = 1 / 2 ** t.z;
  return { x0: t.x * size, y0: t.y * size, size };
}

/** The ancestor of a tile at zoom z0 (z0 <= t.z) and where the tile sits inside it, as a texture sub-rectangle (0..1). */
export function ancestorOf(t: TileId, z0: number): { tile: TileId; u0: number; v0: number; scale: number } {
  const s = t.z - z0;
  const x = t.x >> s;
  const y = t.y >> s;
  const scale = 1 / 2 ** s;
  return { tile: { z: z0, x, y }, u0: (t.x - (x << s)) * scale, v0: (t.y - (y << s)) * scale, scale };
}

/**
 * Nearest ancestor (the tile itself first) for which `has` is true, down to minZ. Returns the texture
 * sub-rectangle to sample, so a child can be drawn from its parent's data while its own tile loads.
 */
export function findAncestor(t: TileId, has: (key: string) => boolean, minZ = FLOOD_MIN_ZOOM): { tile: TileId; u0: number; v0: number; scale: number } | null {
  for (let z = t.z; z >= minZ; z--) {
    const a = ancestorOf(t, z);
    if (has(tileKey(a.tile))) return a;
  }
  return null;
}

/** Position of a point inside a tile as a pixel (0..255) of a 256 px tile. */
export function pixelInTile(lng: number, lat: number, t: TileId): { px: number; py: number } {
  const f = lngLatToTile(lng, lat, t.z);
  return { px: Math.min(255, Math.max(0, Math.floor((f.x - t.x) * 256))), py: Math.min(255, Math.max(0, Math.floor((f.y - t.y) * 256))) };
}
