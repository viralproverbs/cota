/** The data the Places screen needs: the forecast, and every past flood's peak profile (loaded once there is a place). */
import { useEffect, useState } from "react";
import { type MapForecast, type ReplayEvent, type ReplayIndexRow, loadJson } from "@cota/data";
import { useJson } from "@/lib/data";

export interface Profile {
  row: ReplayIndexRow;
  peak_profile: number[];
}

export function usePlaceData(wanted: boolean) {
  const fc = useJson<MapForecast>("latest/map/forecast.json");
  const idx = useJson<ReplayIndexRow[]>(wanted ? "latest/history/events/index.json" : null);
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  useEffect(() => {
    if (!idx.data) return;
    let alive = true;
    const rows = idx.data.filter((r) => !r.ongoing);
    Promise.all(
      rows.map((row) =>
        loadJson<ReplayEvent>(`latest/history/events/${row.id}.json`)
          .then((r) => ({ row, peak_profile: r.data.peak_profile }))
          .catch(() => null),
      ),
    ).then((list) => alive && setProfiles(list.filter((x): x is Profile => !!x)));
    return () => {
      alive = false;
    };
  }, [idx.data]);
  return { forecast: fc.data, forecastError: fc.error, profiles };
}
