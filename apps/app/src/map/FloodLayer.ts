/**
 * Native entry for the flood overlay. The WebGL layer lives in FloodLayer.web.ts (Metro picks it on web); on
 * native the map runs inside a WebView of the web app for now (PLAN milestone 3), so this is a no-op that keeps
 * the same API for type-checking and tests.
 */
import type { CustomLayerInterface } from "maplibre-gl";
import type { ColorTables } from "@cota/engine";
import type { FloodLayerApi, FloodSample } from "./types";

export interface FloodLayerOptions {
  id?: string;
  baseUrl?: string;
  tileUrl?: (z: number, x: number, y: number) => string;
  indexUrl?: string;
  cacheSize?: number;
  concurrency?: number;
}

export type FloodLayer = FloodLayerApi & CustomLayerInterface;

export function createFloodLayer(opts: FloodLayerOptions = {}): FloodLayer {
  return {
    id: opts.id ?? "flood",
    type: "custom",
    renderingMode: "2d",
    onAdd() {},
    onRemove() {},
    render() {},
    setTables(_tables: ColorTables, _showPond: boolean) {},
    setCompare(_tables: ColorTables | null) {},
    async sample(_lng: number, _lat: number): Promise<FloodSample | null> {
      return null;
    },
    dispose() {},
  };
}
