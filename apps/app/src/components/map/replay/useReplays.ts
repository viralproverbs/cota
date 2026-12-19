/** Loading past floods: the index at once, each event file when asked, all peak profiles for the spot card. */
import { useEffect, useRef, useState } from "react";
import type { ReplayEvent, ReplayIndexRow } from "@cota/data";
import { loadJson } from "@cota/data";
import { useJson } from "@/lib/data";

const files = new Map<string, Promise<ReplayEvent>>();

export function loadEvent(id: string): Promise<ReplayEvent> {
  let p = files.get(id);
  if (!p) {
    p = loadJson<ReplayEvent>(`latest/history/events/${id}.json`).then((r) => r.data);
    files.set(id, p);
  }
  return p;
}

export function useReplayIndex(): ReplayIndexRow[] | null {
  return useJson<ReplayIndexRow[]>("latest/history/events/index.json").data;
}

/** One event, by id; null while loading or when id is null. */
export function useReplayEvent(id: string | null): ReplayEvent | null {
  const [ev, setEv] = useState<ReplayEvent | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    loadEvent(id)
      .then((e) => {
        if (alive) setEv(e);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);
  return id && ev?.id === id ? ev : null;
}

export interface PastPeak {
  row: ReplayIndexRow;
  peak: Float32Array;
}

/** Peak stage profiles of every past flood (not the ongoing one), loaded once when `enabled`. */
export function usePastPeaks(index: ReplayIndexRow[] | null, enabled: boolean): PastPeak[] | null {
  const [peaks, setPeaks] = useState<PastPeak[] | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (!enabled || !index || started.current) return;
    started.current = true;
    let alive = true;
    Promise.all(
      index.filter((r) => !r.ongoing).map((row): Promise<PastPeak | null> => loadEvent(row.id).then((e) => ({ row, peak: Float32Array.from(e.peak_profile) })).catch(() => null)),
    )
      .then((xs) => {
        if (alive) setPeaks(xs.filter((x): x is PastPeak => x !== null));
      })
      .catch(() => {
        if (alive) setPeaks([]);
      });
    return () => {
      alive = false;
    };
  }, [enabled, index]);
  return peaks;
}

/** The deepest past flood at a bin, for a spot that floods at level q: (flood, how far above q its peak got). */
export function deepestPastAt(peaks: PastPeak[] | null, chBin: number, q: number): { row: ReplayIndexRow; depth: number } | null {
  if (!peaks) return null;
  let best: { row: ReplayIndexRow; depth: number } | null = null;
  for (const p of peaks) {
    const s = p.peak[chBin];
    if (!isFinite(s)) continue;
    const depth = s - q;
    if (depth >= 0 && (!best || depth > best.depth)) best = { row: p.row, depth };
  }
  return best;
}
