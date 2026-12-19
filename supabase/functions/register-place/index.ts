// POST   { deviceKey, locale, platform, push?: { endpoint, keys: { p256dh, auth } } | { expoToken }, places: [{ id, lat, lon, floodLevel, chBin, label? }] }
//        replaces the device's places (labels are NOT stored; the phone keeps them) and its push subscription.
// DELETE { deviceKey }  erases the device, its places, votes and alert history ("Borrar mis datos").
import { admin, allowed, deviceHash, error, inParaguayRiverBox, json, preflight, round30, touchDevice } from "../_shared/common.ts";

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return error("bad json");
  }
  const hash = await deviceHash(body.deviceKey);
  if (!hash) return error("device key");
  const db = admin();

  if (req.method === "DELETE") {
    await db.from("devices").delete().eq("key_hash", hash); // cascades to places, votes; reports keep their rows but lose nothing personal
    return json({ ok: true, erased: true });
  }
  if (req.method !== "POST") return error("method", 405);
  if (!(await allowed(db, hash, "register", 20, 20))) return error("too many requests", 429);

  const extra: Record<string, unknown> = {};
  if (typeof body.locale === "string") extra.locale = String(body.locale).slice(0, 8);
  if (typeof body.platform === "string") extra.platform = String(body.platform).slice(0, 16);
  const push = body.push as Record<string, unknown> | undefined;
  if (push && typeof push.endpoint === "string" && push.keys && typeof push.keys === "object") {
    const keys = push.keys as Record<string, unknown>;
    extra.push_endpoint = String(push.endpoint).slice(0, 1024);
    extra.push_p256dh = String(keys.p256dh ?? "").slice(0, 256);
    extra.push_auth = String(keys.auth ?? "").slice(0, 128);
    extra.push_failed = 0;
  } else if (push && typeof push.expoToken === "string") {
    extra.push_token = String(push.expoToken).slice(0, 256);
  } else if (push === null) {
    Object.assign(extra, { push_endpoint: null, push_p256dh: null, push_auth: null, push_token: null });
  }
  const dev = await touchDevice(db, hash, extra);
  if (dev.banned) return error("blocked", 403);

  const places = Array.isArray(body.places) ? (body.places as Record<string, unknown>[]).slice(0, 10) : [];
  const rows = [];
  for (const p of places) {
    const lat = Number(p.lat), lon = Number(p.lon);
    if (!isFinite(lat) || !isFinite(lon) || !inParaguayRiverBox(lat, lon)) continue;
    rows.push({
      id: typeof p.id === "string" && /^[0-9a-f-]{8,36}$/i.test(p.id) ? p.id : crypto.randomUUID(),
      device_key: hash,
      lat: round30(lat),
      lon: round30(lon),
      flood_level_m: isFinite(Number(p.floodLevel)) ? Number(p.floodLevel) : null,
      chainage_bin: Number.isInteger(p.chBin) ? Number(p.chBin) : null,
      label: null,
    });
  }
  await db.from("places").delete().eq("device_key", hash);
  if (rows.length) {
    const { error: e } = await db.from("places").insert(rows);
    if (e) return error("could not save", 500);
  }
  return json({ ok: true, places: rows.length });
});
