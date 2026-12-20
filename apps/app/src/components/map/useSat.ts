/**
 * Satellite water for the map: the index of scenes and cells (loaded once), the water polygons per 1° cell
 * (loaded only for cells on screen, cached), the live validation per reach, and point-in-polygon for the spot card.
 * Files come from latest/sat/ (pipeline/cota_pipeline/satellite.py); see SatIndex in packages/data/src/types.ts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import { loadJson, type SatCell, type SatIndex, type SatReach, type SatValidation } from "@cota/data";
import type { SatCellData } from "./SatLayer";

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** "26S058W" covers lat -26..-25 and lon -58..-57: the name is the cell's south-west corner, as in the flood
 *  layers (q_26S058W.tif holds Asunción). Same rule as satellite.py `cell_bounds`. */
export function cellBounds(id: string): Bounds | null {
  const m = /^(\d{1,2})S(\d{3})W$/.exec(id);
  if (!m) return null;
  const south = -Number(m[1]);
  const west = -Number(m[2]);
  return { west, south, east: west + 1, north: south + 1 };
}

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.west < b.east && a.east > b.west && a.south < b.north && a.north > b.south;
}

/** Ray casting on one ring; rings are [lon, lat]. */
function inRing(lng: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(lng: number, lat: number, rings: Position[][]): boolean {
  if (!rings.length || !inRing(lng, lat, rings[0])) return false;
  for (let k = 1; k < rings.length; k++) if (inRing(lng, lat, rings[k])) return false; // holes
  return true;
}

export function pointInWater(lng: number, lat: number, fc: FeatureCollection): boolean {
  for (const ft of fc.features as Feature[]) {
    const g = ft.geometry;
    if (!g) continue;
    if (g.type === "Polygon" && inPolygon(lng, lat, (g as Polygon).coordinates)) return true;
    if (g.type === "MultiPolygon" && (g as MultiPolygon).coordinates.some((p) => inPolygon(lng, lat, p))) return true;
  }
  return false;
}

/** What the satellite says about one point: null when no loaded cell covers it. */
export interface SatAtPoint {
  water: boolean;
  date: string;
  platform: SatCell["platform"];
}

export function useSat(enabled: boolean) {
  const [index, setIndex] = useState<SatIndex | null>(null);
  const [validation, setValidation] = useState<SatValidation | null>(null);
  const cache = useRef(new Map<string, Promise<FeatureCollection | null>>());
  const loaded = useRef(new Map<string, FeatureCollection>());

  // index and validation: small, loaded once; validation is used by the about and spot cards even when the layer is off
  useEffect(() => {
    let alive = true;
    loadJson<SatValidation>("latest/sat/validation.json")
      .then((r) => alive && setValidation(r.data))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!enabled || index) return;
    let alive = true;
    loadJson<SatIndex>("latest/sat/index.json")
      .then((r) => alive && setIndex(r.data))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [enabled, index]);

  const cellsInView = useCallback(
    (b: Bounds): SatCell[] => (index ? index.cells.filter((c) => { const cb = cellBounds(c.id); return !!cb && intersects(cb, b); }) : []),
    [index],
  );

  /** Fetch (once) the water files of the given cells and return those that loaded. */
  const loadCells = useCallback(async (cells: SatCell[]): Promise<SatCellData[]> => {
    const out: SatCellData[] = [];
    await Promise.all(
      cells.map(async (c) => {
        if (!cache.current.has(c.id)) {
          cache.current.set(
            c.id,
            loadJson<FeatureCollection>(`latest/sat/${c.file}`)
              .then((r) => r.data)
              .catch(() => null),
          );
        }
        const data = await cache.current.get(c.id)!;
        if (data) {
          loaded.current.set(c.id, data);
          out.push({ id: c.id, data });
        }
      }),
    );
    return out;
  }, []);

  const atPoint = useCallback(
    (lng: number, lat: number): SatAtPoint | null => {
      if (!index) return null;
      for (const c of index.cells) {
        const b = cellBounds(c.id);
        const fc = loaded.current.get(c.id);
        if (!b || !fc || lng < b.west || lng >= b.east || lat < b.south || lat >= b.north) continue;
        return { water: pointInWater(lng, lat, fc), date: c.date, platform: c.platform };
      }
      return null;
    },
    [index],
  );

  const validationFor = useCallback((gaugeId: string): SatReach | null => validation?.reaches.find((r) => r.area === gaugeId) ?? null, [validation]);

  return { index, validation, cellsInView, loadCells, atPoint, validationFor };
}
