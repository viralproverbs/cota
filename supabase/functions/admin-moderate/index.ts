// Moderation, for signed-in users listed in `moderators`.
// POST { action: "queue" } → reports with photos awaiting review and recent reports
// POST { action: "approve_photo" | "remove" | "restore" | "ban_device", reportId, reason? }
import { createClient } from "npm:@supabase/supabase-js@2";
import { admin, error, json, preflight } from "../_shared/common.ts";

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== "POST") return error("method", 405);
  const auth = req.headers.get("authorization") ?? "";
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user) return error("sign in", 401);
  const db = admin();
  const { data: mod } = await db.from("moderators").select("user_id").eq("user_id", u.user.id).maybeSingle();
  if (!mod) return error("not a moderator", 403);

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return error("bad json");
  }
  const action = String(b.action ?? "");
  if (action === "queue") {
    const { data: photos } = await db.from("reports").select("id, type, depth, lat, lon, note, photo_path, created_at, confidence").not("photo_path", "is", null).eq("photo_public", false).eq("status", "active").order("created_at", { ascending: false }).limit(100);
    const { data: recent } = await db.from("reports").select("id, type, depth, lat, lon, note, status, confidence, created_at, expires_at").order("created_at", { ascending: false }).limit(200);
    const signed = [];
    for (const r of photos ?? []) {
      const { data: s } = await db.storage.from("report-photos").createSignedUrl(r.photo_path, 600);
      signed.push({ ...r, photo_url: s?.signedUrl ?? null });
    }
    return json({ photos: signed, recent });
  }
  const reportId = String(b.reportId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(reportId)) return error("report");
  const reason = b.reason == null ? null : String(b.reason).slice(0, 200);
  const { data: rep } = await db.from("reports").select("id, device_key").eq("id", reportId).single();
  if (!rep) return error("not found", 404);
  if (action === "approve_photo") await db.from("reports").update({ photo_public: true }).eq("id", reportId);
  else if (action === "remove") await db.from("reports").update({ status: "removed" }).eq("id", reportId);
  else if (action === "restore") await db.from("reports").update({ status: "active" }).eq("id", reportId);
  else if (action === "ban_device") {
    await db.from("devices").update({ banned: true }).eq("key_hash", rep.device_key);
    await db.from("reports").update({ status: "removed" }).eq("device_key", rep.device_key).eq("status", "active");
  } else return error("action");
  await db.from("moderation_log").insert({ report_id: reportId, moderator: u.user.id, action, reason });
  return json({ ok: true });
});
