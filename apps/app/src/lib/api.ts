/**
 * Calls to the backend (Supabase REST for reads, edge functions for writes). Every function returns a result
 * object instead of throwing, and `{ ok: false, reason: "no_backend" }` when the app has no publishable key.
 * Nothing personal leaves the phone: the device key is a random string, coordinates are rounded to ~30 m.
 */
import { getDeviceKey } from "@/lib/device";
import { FUNCTIONS_URL, HAS_BACKEND, SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";
import { roundCoord } from "@/lib/places";

export type ReportType = "street_flooded" | "road_closed" | "bridge_overflow" | "sewage" | "power_line" | "need_help" | "shelter_status";
export type Depth = "ankle" | "knee" | "waist" | "impassable";
export const REPORT_TYPES: ReportType[] = ["street_flooded", "road_closed", "bridge_overflow", "sewage", "power_line", "need_help", "shelter_status"];
export const DEPTHS: Depth[] = ["ankle", "knee", "waist", "impassable"];
export const WATER_TYPES: ReportType[] = ["street_flooded", "road_closed", "bridge_overflow"];

export interface Report {
  id: string;
  type: ReportType;
  depth: Depth | null;
  lat: number;
  lon: number;
  note: string | null;
  photo_path: string | null;
  status: "active" | "cleared";
  confidence: number;
  expires_at: string;
  created_at: string;
}

export interface Shelter {
  id: string;
  name: string;
  kind: string | null;
  lat: number;
  lon: number;
  capacity: number | null;
  status: "open" | "full" | "closed" | "unknown" | null;
  source: string | null;
  checked_at: string | null;
}

export type Fail = { ok: false; reason: "no_backend" | "offline" | "timeout" | "rate_limited" | "blocked" | "rejected" | "server"; detail?: string };
export type Result<T> = ({ ok: true } & T) | Fail;

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

const TIMEOUT_MS = 10_000;

async function withTimeout(url: string, init: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function failOf(err: unknown): Fail {
  const e = err as { name?: string; message?: string };
  if (e?.name === "AbortError") return { ok: false, reason: "timeout" };
  return { ok: false, reason: "offline", detail: e?.message };
}

async function rest<T>(path: string): Promise<Result<{ rows: T[] }>> {
  if (!HAS_BACKEND) return { ok: false, reason: "no_backend" };
  try {
    const r = await withTimeout(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
    if (!r.ok) return { ok: false, reason: "server", detail: `${r.status}` };
    return { ok: true, rows: (await r.json()) as T[] };
  } catch (err) {
    return failOf(err);
  }
}

async function fn<T>(name: string, body: Record<string, unknown>, method = "POST"): Promise<Result<T>> {
  if (!HAS_BACKEND) return { ok: false, reason: "no_backend" };
  try {
    const r = await withTimeout(`${FUNCTIONS_URL}/${name}`, {
      method,
      headers: { "content-type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      body: JSON.stringify(body),
    });
    const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.status === 429) return { ok: false, reason: "rate_limited" };
    if (r.status === 403) return { ok: false, reason: "blocked" };
    if (!r.ok) return { ok: false, reason: r.status >= 500 ? "server" : "rejected", detail: String(data.error ?? r.status) };
    return { ok: true, ...(data as T) };
  } catch (err) {
    return failOf(err);
  }
}

/** Active reports, newest first, optionally inside a bounding box. */
export function listReports(bbox?: BBox): Promise<Result<{ rows: Report[] }>> {
  let q = "reports_public?select=*&status=eq.active&order=created_at.desc&limit=200";
  if (bbox) q += `&lat=gte.${bbox.south}&lat=lte.${bbox.north}&lon=gte.${bbox.west}&lon=lte.${bbox.east}`;
  return rest<Report>(q);
}

export function listShelters(): Promise<Result<{ rows: Shelter[] }>> {
  return rest<Shelter>("shelters?select=*&order=name.asc&limit=500");
}

export interface ReportInput {
  type: ReportType;
  depth?: Depth | null;
  lat: number;
  lon: number;
  note?: string | null;
  /** JPEG as a base64 string (no data: prefix needed) */
  photo?: string | null;
}

export async function submitReport(input: ReportInput): Promise<Result<{ id: string; expires_at: string; photo_pending_review: boolean }>> {
  if (!HAS_BACKEND) return { ok: false, reason: "no_backend" };
  const deviceKey = await getDeviceKey();
  return fn("submit-report", {
    deviceKey,
    type: input.type,
    depth: input.depth ?? null,
    lat: roundCoord(input.lat),
    lon: roundCoord(input.lon),
    note: input.note?.trim() || null,
    photo: input.photo || undefined,
  });
}

export async function voteReport(reportId: string, vote: 1 | -1): Promise<Result<{ confidence: number; status: string }>> {
  if (!HAS_BACKEND) return { ok: false, reason: "no_backend" };
  const deviceKey = await getDeviceKey();
  return fn("vote-report", { deviceKey, reportId, vote });
}

/** Great-circle distance in km. */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** The river corridor the backend accepts. */
export const inArea = (lat: number, lon: number) => lat >= -27.8 && lat <= -19.8 && lon >= -59.3 && lon <= -56.6;
