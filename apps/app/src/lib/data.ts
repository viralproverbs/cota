import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { configureData, type Loaded, loadJson } from "@cota/data";
import { useEffect, useState } from "react";

// Where the pipeline's JSON lives. On web it is served next to the app (public/data); on native it must be a URL.
const base = process.env.EXPO_PUBLIC_DATA_URL ?? (Platform.OS === "web" ? "/data" : "https://cota.pages.dev/data");
configureData({
  baseUrl: base,
  kv: { get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v) },
});

export interface Remote<T> {
  data: T | null;
  stale: boolean;
  error: string | null;
  loading: boolean;
}

interface Slot<T> {
  path: string | null; // which request this state belongs to
  data: T | null;
  stale: boolean;
  error: string | null;
}

export function useJson<T>(path: string | null): Remote<T> {
  const [slot, setSlot] = useState<Slot<T>>({ path: null, data: null, stale: false, error: null });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    loadJson<T>(path)
      .then((r: Loaded<T>) => alive && setSlot({ path, data: r.data, stale: r.stale, error: null }))
      .catch((e: Error) => alive && setSlot({ path, data: null, stale: false, error: e.message }));
    return () => {
      alive = false;
    };
  }, [path]);
  const current = slot.path === path;
  return {
    data: current ? slot.data : null,
    stale: current ? slot.stale : false,
    error: current ? slot.error : null,
    loading: !!path && !current,
  };
}
