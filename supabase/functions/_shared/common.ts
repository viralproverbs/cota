// Shared helpers for Cota's edge functions (Deno). No personal data is logged; device keys are hashed on arrival.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, DELETE, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });
}

export function error(message: string, status = 400): Response {
  return json({ error: message }, status);
}

export function preflight(req: Request): Response | null {
  return req.method === "OPTIONS" ? new Response("ok", { headers: CORS }) : null;
}

/** Service-role client: bypasses RLS, so every function validates its own input. */
export function admin(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
}

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A device key is a random string ≥ 16 chars made on the phone. We keep only its hash. */
export async function deviceHash(key: unknown): Promise<string | null> {
  if (typeof key !== "string" || key.length < 16 || key.length > 128) return null;
  return await sha256(key);
}

export async function allowed(db: SupabaseClient, device: string, bucket: string, capacity: number, refillPerHour: number): Promise<boolean> {
  const { data, error: e } = await db.rpc("take_token", { p_device: device, p_bucket: bucket, p_capacity: capacity, p_refill_per_hour: refillPerHour });
  if (e) throw e;
  return !!data;
}

export async function touchDevice(db: SupabaseClient, hash: string, extra: Record<string, unknown> = {}): Promise<{ banned: boolean; trust: number }> {
  const { data, error: e } = await db
    .from("devices")
    .upsert({ key_hash: hash, seen_at: new Date().toISOString(), ...extra }, { onConflict: "key_hash" })
    .select("banned, trust")
    .single();
  if (e) throw e;
  return data as { banned: boolean; trust: number };
}

/** Round to ~30 m (3 decimals is ~110 m; 1/3000 of a degree is ~37 m). */
export const round30 = (v: number) => Math.round(v * 3000) / 3000;

export const inParaguayRiverBox = (lat: number, lon: number) => lat >= -27.8 && lat <= -19.8 && lon >= -59.3 && lon <= -56.6;
