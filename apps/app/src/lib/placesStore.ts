/**
 * Saved places live on the phone (AsyncStorage). The server learns about a place only when its alerts are on,
 * and then only the rounded position, flood level and bin (see push.ts). `usePlaces` keeps the list, the alert
 * switches and the sync state; the pure maths is in places.ts.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { Q, CODE_NEVER, CODE_RIVER } from "@cota/engine";
import type { Lang } from "@cota/i18n";
import { HAS_BACKEND } from "./env";
import { getDeviceKey, resetDeviceKey } from "./device";
import { type Place, newId, roundCoord } from "./places";
import { type PushSub, type RemotePlace, eraseRemote, registerPlaces, subscribeWebPush } from "./push";

export const MAX_PLACES = 10;
const KEY = "cota:places";
const PUSH_KEY = "cota:push";

export type SyncState = "idle" | "syncing" | "synced" | "offline" | "no-backend" | "denied" | "unsupported";

async function load(): Promise<Place[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const arr = raw ? (JSON.parse(raw) as Place[]) : [];
    return Array.isArray(arr) ? arr.filter((p) => p && typeof p.lat === "number" && typeof p.lon === "number") : [];
  } catch {
    return [];
  }
}

async function save(places: Place[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(places)).catch(() => undefined);
}

export function toRemote(p: Place): RemotePlace {
  const code = p.cell?.code ?? CODE_NEVER;
  return {
    id: p.id,
    lat: roundCoord(p.lat),
    lon: roundCoord(p.lon),
    floodLevel: p.cell && code !== CODE_NEVER && code !== CODE_RIVER ? Q[code] : null,
    chBin: p.cell?.chBin ?? null,
  };
}

export function usePlaces(lang: Lang) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [sync, setSync] = useState<SyncState>(HAS_BACKEND ? "idle" : "no-backend");
  const pushRef = useRef<PushSub | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([load(), AsyncStorage.getItem(PUSH_KEY).catch(() => null)]).then(([p, push]) => {
      if (!alive) return;
      if (push) {
        try {
          pushRef.current = JSON.parse(push) as PushSub;
        } catch {
          pushRef.current = null;
        }
      }
      setPlaces(p);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  /** Send the places with alerts on to the server (no-op without a backend). */
  const syncRemote = useCallback(
    async (list: Place[]) => {
      if (!HAS_BACKEND) {
        setSync("no-backend");
        return;
      }
      const withAlerts = list.filter((p) => p.alerts);
      setSync("syncing");
      const key = await getDeviceKey();
      const ok = await registerPlaces(key, withAlerts.map(toRemote), pushRef.current, lang);
      setSync(ok ? "synced" : "offline");
    },
    [lang],
  );

  const commit = useCallback(
    async (next: Place[]) => {
      setPlaces(next);
      await save(next);
      if (next.some((p) => p.alerts) || places.some((p) => p.alerts)) await syncRemote(next);
    },
    [places, syncRemote],
  );

  const add = useCallback(
    async (p: Omit<Place, "id" | "createdAt" | "alerts"> & { alerts?: boolean }) => {
      if (places.length >= MAX_PLACES) return null;
      const place: Place = { ...p, id: newId(), createdAt: new Date().toISOString(), alerts: !!p.alerts };
      await commit([...places, place]);
      return place;
    },
    [places, commit],
  );

  const remove = useCallback(async (id: string) => commit(places.filter((p) => p.id !== id)), [places, commit]);

  const rename = useCallback(async (id: string, label: string) => commit(places.map((p) => (p.id === id ? { ...p, label } : p))), [places, commit]);

  /** Turning alerts on asks for push permission the first time (web); the switch state is kept either way. */
  const setAlerts = useCallback(
    async (id: string, on: boolean) => {
      if (on && HAS_BACKEND && !pushRef.current) {
        const r = await subscribeWebPush();
        if (r.ok) {
          pushRef.current = r.sub;
          await AsyncStorage.setItem(PUSH_KEY, JSON.stringify(r.sub)).catch(() => undefined);
        } else if (r.reason === "denied") setSync("denied");
        else if (r.reason === "unsupported") setSync("unsupported");
      }
      await commit(places.map((p) => (p.id === id ? { ...p, alerts: on } : p)));
    },
    [places, commit],
  );

  /** "Borrar mis datos": server first (while we still have the key), then the phone. */
  const eraseAll = useCallback(async () => {
    const key = await getDeviceKey();
    await eraseRemote(key);
    await resetDeviceKey();
    pushRef.current = null;
    await AsyncStorage.multiRemove([KEY, PUSH_KEY]).catch(() => undefined);
    setPlaces([]);
    setSync(HAS_BACKEND ? "idle" : "no-backend");
  }, []);

  return { places, loading, sync, add, remove, rename, setAlerts, eraseAll, full: places.length >= MAX_PLACES };
}
