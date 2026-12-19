/**
 * Moderator sign-in and the admin-moderate function, with no SDK: Supabase Auth's REST API (GoTrue) over fetch.
 * Magic link only (no passwords): the link returns to /more/admin with the session in the URL hash.
 * Tokens live in AsyncStorage under `cota:admin` and never appear in logs.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { FUNCTIONS_URL, HAS_BACKEND, SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";

const KEY = "cota:admin";

export interface AdminSession {
  access_token: string;
  refresh_token: string;
  expires_at: number; // unix seconds
  email: string | null;
}

export interface QueuePhoto {
  id: string;
  type: string;
  depth: string | null;
  lat: number;
  lon: number;
  note: string | null;
  photo_path: string;
  created_at: string;
  confidence: number;
  photo_url: string | null;
}

export interface QueueReport {
  id: string;
  type: string;
  depth: string | null;
  lat: number;
  lon: number;
  note: string | null;
  status: string;
  confidence: number;
  created_at: string;
  expires_at: string;
}

export interface Queue {
  photos: QueuePhoto[];
  recent: QueueReport[];
}

export type ModerationAction = "approve_photo" | "remove" | "restore" | "ban_device";

const authHeaders = { apikey: SUPABASE_KEY, "content-type": "application/json" };

function redirectTo(): string {
  if (Platform.OS === "web" && typeof location !== "undefined") return `${location.origin}/more/admin`;
  return "cota://more/admin";
}

/** Sends the magic link. Only existing users can sign in (moderators are created by hand). */
export async function requestMagicLink(email: string): Promise<void> {
  if (!HAS_BACKEND) throw new Error("no backend");
  const r = await fetch(`${SUPABASE_URL}/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo())}`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ email: email.trim(), create_user: false }),
  });
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { msg?: string; error_description?: string; message?: string };
    throw new Error(body.msg ?? body.error_description ?? body.message ?? `${r.status}`);
  }
}

function decodeEmail(jwt: string): string | null {
  try {
    const payload = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(decodeURIComponent(Array.from(atob(payload)).map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")));
    return typeof json.email === "string" ? json.email : null;
  } catch {
    return null;
  }
}

async function save(s: AdminSession | null): Promise<void> {
  if (s) await AsyncStorage.setItem(KEY, JSON.stringify(s));
  else await AsyncStorage.removeItem(KEY);
}

/** On web, after the magic link: read the session from the URL hash, store it, clean the URL. */
export async function sessionFromUrl(): Promise<AdminSession | null> {
  if (Platform.OS !== "web" || typeof location === "undefined" || !location.hash.includes("access_token=")) return null;
  const p = new URLSearchParams(location.hash.slice(1));
  const access = p.get("access_token");
  const refresh = p.get("refresh_token");
  if (!access || !refresh) return null;
  const expiresIn = Number(p.get("expires_in") ?? 3600);
  const s: AdminSession = { access_token: access, refresh_token: refresh, expires_at: Math.floor(Date.now() / 1000) + expiresIn, email: decodeEmail(access) };
  await save(s);
  history.replaceState(null, "", location.pathname + location.search);
  return s;
}

async function refresh(s: AdminSession): Promise<AdminSession | null> {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ refresh_token: s.refresh_token }),
  });
  if (!r.ok) {
    await save(null);
    return null;
  }
  const j = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number; user?: { email?: string } };
  const next: AdminSession = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + j.expires_in, email: j.user?.email ?? s.email };
  await save(next);
  return next;
}

/** The stored session, refreshed when it is about to expire; null when signed out. */
export async function getSession(): Promise<AdminSession | null> {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  if (!raw) return null;
  let s: AdminSession;
  try {
    s = JSON.parse(raw) as AdminSession;
  } catch {
    await save(null);
    return null;
  }
  if (s.expires_at - Math.floor(Date.now() / 1000) < 60) return refresh(s);
  return s;
}

export async function signOut(): Promise<void> {
  const s = await getSession();
  await save(null);
  if (s) await fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: "POST", headers: { ...authHeaders, Authorization: `Bearer ${s.access_token}` } }).catch(() => undefined);
}

/** Calls the admin-moderate edge function with the moderator's session. */
export async function moderate(action: "queue"): Promise<Queue>;
export async function moderate(action: ModerationAction, payload: { reportId: string; reason?: string }): Promise<{ ok: true }>;
export async function moderate(action: string, payload: Record<string, unknown> = {}): Promise<unknown> {
  const s = await getSession();
  if (!s) throw new Error("signed out");
  const r = await fetch(`${FUNCTIONS_URL}/admin-moderate`, {
    method: "POST",
    headers: { ...authHeaders, Authorization: `Bearer ${s.access_token}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(body.error ?? `${r.status}`);
  return body;
}
