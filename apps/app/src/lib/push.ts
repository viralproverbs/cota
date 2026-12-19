/**
 * Alerts transport: Web Push subscription on web and the register-place edge function. Nothing here runs
 * unless the backend is configured (HAS_BACKEND / HAS_PUSH in env.ts); the UI explains what is missing.
 * What leaves the phone: the hashed-on-arrival device key, rounded coordinates, the flood level and bin of
 * each place with alerts on, and the push subscription. Never a label, never a location history.
 */
import { Platform } from "react-native";
import type { Lang } from "@cota/i18n";
import { FUNCTIONS_URL, HAS_BACKEND, HAS_PUSH, SUPABASE_KEY, VAPID_PUBLIC_KEY } from "./env";

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type SubscribeResult = { ok: true; sub: PushSub } | { ok: false; reason: "unsupported" | "denied" | "error" | "not-configured" };

function urlBase64ToUint8Array(b64: string): Uint8Array {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function subscribeWebPush(): Promise<SubscribeResult> {
  if (!HAS_PUSH) return { ok: false, reason: "not-configured" };
  if (Platform.OS !== "web" || typeof navigator === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, reason: "unsupported" };
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, reason: "denied" };
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource }));
    const j = sub.toJSON();
    if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) return { ok: false, reason: "error" };
    return { ok: true, sub: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } };
  } catch {
    return { ok: false, reason: "error" };
  }
}

export interface RemotePlace {
  id: string;
  lat: number;
  lon: number;
  floodLevel: number | null;
  chBin: number | null;
}

const headers = () => ({ "content-type": "application/json", apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}` });

/** Replace this device's places (those with alerts on) and its push subscription on the server. */
export async function registerPlaces(deviceKey: string, places: RemotePlace[], push: PushSub | null, lang: Lang): Promise<boolean> {
  if (!HAS_BACKEND) return false;
  try {
    const r = await fetch(`${FUNCTIONS_URL}/register-place`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ deviceKey, locale: lang, platform: Platform.OS, push, places }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** "Borrar mis datos" on the server side. */
export async function eraseRemote(deviceKey: string): Promise<boolean> {
  if (!HAS_BACKEND) return true;
  try {
    const r = await fetch(`${FUNCTIONS_URL}/register-place`, { method: "DELETE", headers: headers(), body: JSON.stringify({ deviceKey }) });
    return r.ok;
  } catch {
    return false;
  }
}
