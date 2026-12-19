// POST { deviceKey, type, depth?, lat, lon, note?, photo?: base64 jpeg ≤ 1.5 MB }
// Reports are typed, short-lived and rate limited: 5 an hour per device, 20 a day. Photos go to the private
// bucket and are shown only after a moderator approves them.
import { admin, allowed, deviceHash, error, inParaguayRiverBox, json, preflight, round30, touchDevice } from "../_shared/common.ts";

const TYPES = new Set(["street_flooded", "road_closed", "bridge_overflow", "sewage", "power_line", "need_help", "shelter_status"]);
const DEPTHS = new Set(["ankle", "knee", "waist", "impassable"]);
const TTL_HOURS: Record<string, number> = { street_flooded: 12, road_closed: 48, bridge_overflow: 72, sewage: 24, power_line: 24, need_help: 6, shelter_status: 72 };

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== "POST") return error("method", 405);
  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return error("bad json");
  }
  const hash = await deviceHash(b.deviceKey);
  if (!hash) return error("device key");
  const type = String(b.type ?? "");
  if (!TYPES.has(type)) return error("type");
  const depth = b.depth == null ? null : String(b.depth);
  if (depth != null && !DEPTHS.has(depth)) return error("depth");
  const lat = Number(b.lat), lon = Number(b.lon);
  if (!isFinite(lat) || !isFinite(lon) || !inParaguayRiverBox(lat, lon)) return error("location");
  const note = b.note == null ? null : String(b.note).replace(/\s+/g, " ").trim().slice(0, 140) || null;

  const db = admin();
  const dev = await touchDevice(db, hash);
  if (dev.banned) return error("blocked", 403);
  if (!(await allowed(db, hash, "report_hour", 5, 5)) || !(await allowed(db, hash, "report_day", 20, 20 / 24))) return error("too many reports", 429);

  const id = crypto.randomUUID();
  let photo_path: string | null = null;
  if (typeof b.photo === "string" && b.photo.length > 0) {
    if (b.photo.length > 2_100_000) return error("photo too big");
    const bytes = Uint8Array.from(atob(b.photo.replace(/^data:image\/\w+;base64,/, "")), (c) => c.charCodeAt(0));
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) return error("photo must be jpeg");
    photo_path = `${id}.jpg`;
    const { error: up } = await db.storage.from("report-photos").upload(photo_path, bytes, { contentType: "image/jpeg", upsert: false });
    if (up) photo_path = null; // a lost photo is not a lost report
  }
  const expires = new Date(Date.now() + TTL_HOURS[type] * 3600_000).toISOString();
  const { error: e } = await db.from("reports").insert({
    id, device_key: hash, type, depth, lat: round30(lat), lon: round30(lon), note, photo_path, photo_public: false,
    status: "active", confidence: Math.min(1, 0.5 * dev.trust), expires_at: expires,
  });
  if (e) return error("could not save", 500);
  return json({ ok: true, id, expires_at: expires, photo_pending_review: !!photo_path });
});
