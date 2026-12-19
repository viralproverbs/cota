// Scheduled (pg_cron → pg_net, or the GitHub forecast workflow with the ALERTS_SECRET header) after each run.
// For every saved place with alerts on: compute its alert level from the latest forecast (same rules as the app's
// places.ts), and push when the level rises. Also expires old reports.
//
// Web Push uses VAPID keys (env VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT); native uses Expo's push API.
import webpush from "npm:web-push@3";
import { admin, error, json } from "../_shared/common.ts";

const DATA = Deno.env.get("COTA_DATA_URL") ?? "https://raw.githubusercontent.com/viralproverbs/cota/data/latest";
const N_BINS = 128, BIN_KM = 10;

type Gauge = { chainage: number; today: number; sc: Record<string, Record<string, number[]>> };
type Forecast = { days: number; gauges: Gauge[]; run_date: string };

function lut(pts0: [number, number][]): Float32Array {
  const pts = pts0.filter((p) => isFinite(p[1])).sort((a, b) => a[0] - b[0]);
  const L = new Float32Array(N_BINS);
  for (let b = 0; b < N_BINS; b++) {
    const c = b * BIN_KM;
    let v = pts.length ? pts[pts.length - 1][1] : NaN;
    if (!pts.length) v = NaN;
    else if (c <= pts[0][0]) v = pts[0][1];
    else if (c < pts[pts.length - 1][0]) for (let k = 1; k < pts.length; k++) if (c <= pts[k][0]) { const [c0, v0] = pts[k - 1], [c1, v1] = pts[k]; v = v0 + ((v1 - v0) * (c - c0)) / (c1 - c0); break; }
    L[b] = v;
  }
  return L;
}

function levelFor(fc: Forecast, place: { flood_level_m: number; chainage_bin: number }): { level: string; daysP50: number | null } {
  const q = place.flood_level_m, bin = place.chainage_bin;
  const stage = (band: string, d: number) => lut(fc.gauges.map((g) => [g.chainage, d <= 0 ? g.today : g.sc.ALL[band][Math.min(d, fc.days - 1)]]))[bin];
  const today = stage("p50", 0);
  if (today >= q) return { level: "flooded", daysP50: 0 };
  let p50 = -1, p90 = -1;
  for (let d = 1; d < fc.days && (p50 < 0 || p90 < 0); d++) {
    if (p50 < 0 && stage("p50", d) >= q) p50 = d;
    if (p90 < 0 && stage("p90", d) >= q) p90 = d;
  }
  if ((p50 >= 0 && p50 <= 14) || q - today < 0.3) return { level: "warning", daysP50: p50 < 0 ? null : p50 };
  if ((p90 >= 0 && p90 <= 30) || p50 >= 0) return { level: "watch", daysP50: p50 < 0 ? null : p50 };
  return { level: "none", daysP50: null };
}
const RANK: Record<string, number> = { none: 0, watch: 1, warning: 2, flooded: 3 };

function text(level: string, days: number | null, locale: string | null): { title: string; body: string } {
  const en = (locale ?? "es").startsWith("en");
  if (level === "flooded") return en ? { title: "Cota: your place is under water", body: "The river has reached your saved place. Follow the SEN and your municipality." } : { title: "Cota: tu lugar está bajo agua", body: "El río llegó a tu lugar guardado. Seguí a la SEN y a tu municipalidad." };
  if (level === "warning") return en ? { title: "Cota: water expected soon", body: `The typical forecast floods your place ${days != null ? `in about ${days} days` : "soon"}. Not an official forecast.` } : { title: "Cota: el agua llega pronto", body: `El pronóstico típico inunda tu lugar ${days != null ? `en unos ${days} días` : "pronto"}. No es un pronóstico oficial.` };
  return en ? { title: "Cota: watch the river", body: "A worse-than-typical outcome would reach your place within a month." } : { title: "Cota: atención al río", body: "Un resultado peor que el típico llegaría a tu lugar dentro de un mes." };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("ALERTS_SECRET");
  if (secret && req.headers.get("x-alerts-secret") !== secret) return error("forbidden", 403);
  const db = admin();
  const fc = (await (await fetch(`${DATA}/map/forecast.json`, { cache: "no-store" })).json()) as Forecast;
  const { data: expired } = await db.rpc("expire_reports");

  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (pub && priv) webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:hola@cota.com.py", pub, priv);

  const { data: places } = await db
    .from("places")
    .select("id, device_key, flood_level_m, chainage_bin, last_alert, devices!inner(push_endpoint, push_p256dh, push_auth, push_token, locale, banned)")
    .not("flood_level_m", "is", null);
  let sent = 0, evaluated = 0, failed = 0;
  const expo: { to: string; title: string; body: string }[] = [];
  for (const p of places ?? []) {
    const dev = (p as unknown as { devices: { push_endpoint: string | null; push_p256dh: string | null; push_auth: string | null; push_token: string | null; locale: string | null; banned: boolean } }).devices;
    if (dev.banned) continue;
    evaluated++;
    const { level, daysP50 } = levelFor(fc, p as { flood_level_m: number; chainage_bin: number });
    const prev = (p.last_alert as string | null) ?? "none";
    if (RANK[level] <= RANK[prev]) {
      if (level !== prev) await db.from("places").update({ last_alert: level }).eq("id", p.id); // de-escalation, no push
      continue;
    }
    const msg = text(level, daysP50, dev.locale);
    try {
      if (dev.push_endpoint && dev.push_p256dh && dev.push_auth && pub && priv) {
        await webpush.sendNotification({ endpoint: dev.push_endpoint, keys: { p256dh: dev.push_p256dh, auth: dev.push_auth } }, JSON.stringify({ ...msg, url: "/places" }), { TTL: 6 * 3600 });
        sent++;
      } else if (dev.push_token) {
        expo.push({ to: dev.push_token, ...msg });
      }
      await db.from("places").update({ last_alert: level, last_alert_at: new Date().toISOString() }).eq("id", p.id);
    } catch (e) {
      failed++;
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from("devices").update({ push_endpoint: null, push_p256dh: null, push_auth: null }).eq("key_hash", p.device_key);
      else await db.rpc("noop").catch(() => undefined);
    }
  }
  for (let i = 0; i < expo.length; i += 100) {
    const chunk = expo.slice(i, i + 100).map((m) => ({ to: m.to, title: m.title, body: m.body, data: { url: "/places" }, priority: "high" }));
    const r = await fetch("https://exp.host/--/api/v2/push/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(chunk) });
    if (r.ok) sent += chunk.length; else failed += chunk.length;
  }
  return json({ ok: true, run_date: fc.run_date, evaluated, sent, failed, expired });
});
