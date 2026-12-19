/**
 * Contract between the flood overlay (WebGL custom layer, src/map/FloodLayer.web.ts) and the map screen.
 * Flood data tiles: RGB PNG, 256 px, z7..z12, R = flood-level code (0 river, 1..254 = -1 + 0.06·(c-1) m on the
 * local gauge scale, 255 never), G = chainage 10 km bin (bits 0-6) | pond (bit 7), B = ground code or 255.
 * Served at /tiles/flood/{z}/{x}/{y}.png with /tiles/flood/index.json = [[z,x,y], ...].
 */
import type { ColorTables } from "@cota/engine";

export const FLOOD_TILE_URL = "/tiles/flood";
export const FLOOD_MAX_ZOOM = 12;
export const FLOOD_MIN_ZOOM = 7;

export interface FloodSample {
  code: number; // flood-level code at this spot (z12 cell)
  ground: number; // ground code or 255
  chBin: number; // 10 km bin along the river
  pond: boolean;
}

export interface FloodLayerApi {
  readonly id: string;
  /** Colour table for the current frame (engine.buildColors) and whether to show rain ponds. Repaints. */
  setTables(tables: ColorTables, showPond: boolean): void;
  /** Optional second table drawn as an outline/hatch (a past flood's peak, milestone 4). null hides it. */
  setCompare(tables: ColorTables | null): void;
  /** Decode the z12 tile under a point and return its cell, or null outside the data. */
  sample(lng: number, lat: number): Promise<FloodSample | null>;
  /** Free GPU resources. */
  dispose(): void;
}
