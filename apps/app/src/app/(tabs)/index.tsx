// Mapa tab. The platform split lives in components/map: MapScreen.web.tsx (MapLibre) and MapScreen.tsx (native
// placeholder). The screen is loaded on demand so MapLibre (about 280 KB gzipped) stays out of the shared shell
// and the other tabs open fast on 3G (docs/quality.md).
import React from "react";
import { Loading } from "@/components/ui";

const MapScreen = React.lazy(() => import("@/components/map/MapScreen"));

export default function MapTab() {
  return (
    <React.Suspense fallback={<Loading />}>
      <MapScreen />
    </React.Suspense>
  );
}
