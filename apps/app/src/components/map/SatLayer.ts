/**
 * Water seen by the Copernicus satellites (Sentinel-1 radar, Sentinel-2 optical), drawn over the modelled flood.
 * One merged GeoJSON source: the visible cells are concatenated, so an update is a single setData call.
 * Fill cyan at 25 %, outline darker cyan, dashed from zoom 12. Above the flood overlay, below the labels.
 */
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { GeoJSONSource, LayerSpecification, Map as MLMap } from "maplibre-gl";

export const SAT_SOURCE = "cota-sat";
const FILL = "cota-sat-fill";
const LINE = "cota-sat-line";
const LINE_DASH = "cota-sat-line-dash";
export const SAT_FILL = "#06b6d4";
export const SAT_LINE = "#0891b2";

export interface SatCellData {
  id: string;
  data: FeatureCollection;
}

export interface SatLayerHandle {
  setCells(cells: SatCellData[]): void;
  setVisible(on: boolean): void;
  remove(): void;
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

function firstSymbolId(map: MLMap): string | undefined {
  return ((map.getStyle().layers ?? []) as LayerSpecification[]).find((l) => l.type === "symbol")?.id;
}

export function attachSatLayer(map: MLMap, beforeId?: string): SatLayerHandle {
  const before = beforeId ?? firstSymbolId(map);
  if (!map.getSource(SAT_SOURCE)) map.addSource(SAT_SOURCE, { type: "geojson", data: EMPTY, tolerance: 0.2 });
  const add = (l: LayerSpecification) => {
    if (!map.getLayer(l.id)) map.addLayer(l, before);
  };
  add({ id: FILL, type: "fill", source: SAT_SOURCE, layout: { visibility: "none" }, paint: { "fill-color": SAT_FILL, "fill-opacity": 0.25 } });
  add({ id: LINE, type: "line", source: SAT_SOURCE, maxzoom: 12, layout: { visibility: "none" }, paint: { "line-color": SAT_LINE, "line-width": 1.2 } });
  add({ id: LINE_DASH, type: "line", source: SAT_SOURCE, minzoom: 12, layout: { visibility: "none" }, paint: { "line-color": SAT_LINE, "line-width": 1.2, "line-dasharray": [2, 2] } });

  let key = "";
  return {
    setCells(cells) {
      const k = cells.map((c) => c.id).sort().join(",");
      if (k === key) return;
      key = k;
      const features: Feature<Geometry>[] = [];
      for (const c of cells) for (const ft of c.data.features) features.push(ft as Feature<Geometry>);
      (map.getSource(SAT_SOURCE) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    },
    setVisible(on) {
      for (const id of [FILL, LINE, LINE_DASH]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    },
    remove() {
      for (const id of [LINE_DASH, LINE, FILL]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(SAT_SOURCE)) map.removeSource(SAT_SOURCE);
    },
  };
}
