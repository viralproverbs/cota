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

export function useJson<T>(path: string | null): Remote<T> {
  const [state, setState] = useState<Remote<T>>({ data: null, stale: false, error: null, loading: !!path });
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    loadJson<T>(path)
      .then((r: Loaded<T>) => alive && setState({ data: r.data, stale: r.stale, error: null, loading: false }))
      .catch((e: Error) => alive && setState({ data: null, stale: false, error: e.message, loading: false }));
    return () => {
      alive = false;
    };
  }, [path]);
  return state;
}
