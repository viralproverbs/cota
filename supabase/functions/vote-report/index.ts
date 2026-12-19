// POST { deviceKey, reportId, vote: 1 | -1 }   +1 "sigue así", -1 "ya no" (clear). One vote per device and report.
// Three clears with low confidence mark the report cleared; it stays visible, greyed, until it expires.
import { admin, allowed, deviceHash, error, json, preflight, touchDevice } from "../_shared/common.ts";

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
  const reportId = String(b.reportId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(reportId)) return error("report");
  const vote = Number(b.vote);
  if (vote !== 1 && vote !== -1) return error("vote");
  const db = admin();
  const dev = await touchDevice(db, hash);
  if (dev.banned) return error("blocked", 403);
  if (!(await allowed(db, hash, "vote", 30, 30))) return error("too many votes", 429);

  const { data: rep } = await db.from("reports").select("id, device_key, status").eq("id", reportId).single();
  if (!rep || rep.status === "removed") return error("not found", 404);
  if (rep.device_key === hash) return error("own report");
  const { error: e } = await db.from("report_votes").upsert({ report_id: reportId, device_key: hash, vote }, { onConflict: "report_id,device_key" });
  if (e) return error("could not save", 500);

  const { data: conf } = await db.rpc("report_confidence", { p_report: reportId });
  const { count: clears } = await db.from("report_votes").select("*", { count: "exact", head: true }).eq("report_id", reportId).eq("vote", -1);
  let status = rep.status;
  if (rep.status === "active" && (clears ?? 0) >= 3 && Number(conf) < 0.2) status = "cleared";
  if (status !== rep.status) await db.from("reports").update({ status }).eq("id", reportId);
  await db.from("reports").update({ confidence: Number(conf) }).eq("id", reportId);
  return json({ ok: true, confidence: Number(conf), status });
});
