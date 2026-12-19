/**
 * Community reports on the map: a GeoJSON source with a circle per report (colour by type, size by confidence)
 * and a short label from zoom 13. The map screen calls `attachReportsLayer(map)` once and `update(rows)` when
 * the list changes; `remove()` on unmount.
 */
import type { FeatureCollection, Point } from "geojson";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import type { Report, ReportType } from "@/lib/api";

export const REPORTS_SOURCE = "reports";
const CIRCLE = "reports-circle";
const HALO = "reports-halo";
const LABEL = "reports-label";

/** Same palette as components/reports/common.tsx, kept here so the map does not import React. */
export function reportColor(type: ReportType | string): string {
  switch (type) {
    case "need_help":
      return "#b42318";
    case "sewage":
    case "power_line":
      return "#7c3aed";
    case "shelter_status":
      return "#0b5d63";
    default:
      return "#ea580c";
  }
}

const LABELS: Record<string, string> = {
  street_flooded: "Calle inundada",
  road_closed: "Camino cortado",
  bridge_overflow: "Puente",
  sewage: "Cloacas",
  power_line: "Cable",
  need_help: "Ayuda",
  shelter_status: "Refugio",
};

export function toGeoJSON(reports: Report[]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: reports.map((r) => ({
      type: "Feature",
      id: r.id,
      geometry: { type: "Point", coordinates: [r.lon, r.lat] },
      properties: {
        id: r.id,
        type: r.type,
        depth: r.depth,
        confidence: r.confidence,
        created_at: r.created_at,
        status: r.status,
        color: reportColor(r.type),
        label: LABELS[r.type] ?? r.type,
      },
    })),
  };
}

export interface ReportsLayerHandle {
  update(reports: Report[]): void;
  remove(): void;
}

export function attachReportsLayer(map: MLMap, beforeId?: string): ReportsLayerHandle {
  if (!map.getSource(REPORTS_SOURCE)) {
    map.addSource(REPORTS_SOURCE, { type: "geojson", data: toGeoJSON([]), promoteId: "id" });
    map.addLayer(
      {
        id: HALO,
        type: "circle",
        source: REPORTS_SOURCE,
        paint: {
          "circle-color": ["get", "color"],
          "circle-opacity": ["case", ["==", ["get", "status"], "cleared"], 0.08, 0.22],
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 8, 14, 22],
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: CIRCLE,
        type: "circle",
        source: REPORTS_SOURCE,
        paint: {
          "circle-color": ["get", "color"],
          "circle-opacity": ["case", ["==", ["get", "status"], "cleared"], 0.35, 0.95],
          "circle-radius": ["+", 4, ["*", 6, ["coalesce", ["get", "confidence"], 0.5]]],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: LABEL,
        type: "symbol",
        source: REPORTS_SOURCE,
        minzoom: 13,
        layout: {
          "text-field": ["get", "label"],
          "text-size": 11,
          "text-offset": [0, 1.3],
          "text-anchor": "top",
          "text-font": ["Noto Sans Regular"],
          "text-allow-overlap": false,
        },
        paint: { "text-color": ["get", "color"], "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
      },
      beforeId,
    );
  }
  return {
    update(reports: Report[]) {
      const src = map.getSource(REPORTS_SOURCE) as GeoJSONSource | undefined;
      src?.setData(toGeoJSON(reports));
    },
    remove() {
      for (const id of [LABEL, CIRCLE, HALO]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(REPORTS_SOURCE)) map.removeSource(REPORTS_SOURCE);
    },
  };
}
