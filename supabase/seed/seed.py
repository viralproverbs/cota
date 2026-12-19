"""Seed the Cota database from cota-seed/data and a pipeline run.

  DATABASE_URL=postgres://... python supabase/seed/seed.py --run-dir pipeline/out [--migrate]

Idempotent: everything is upserted. Loads
  gauges               pipeline/data/gauges.json (+ the other stations as river gauges without a map position)
  readings             supabase/seed/mirror_history/*.json (raw DMH readings via monitor-rio, source mirror) and hist_windows.csv (source hist)
  events               pipeline/data/events.json
  official_forecasts   pipeline/data/track.json
  validation           cota-seed/data/reference/validation_s2.json
  runs, forecasts, forecast_summaries   from --run-dir (run.json, stations_forecast.json)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import pandas as pd
import psycopg
from psycopg.types.json import Jsonb

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "cota-seed" / "data"
PDATA = ROOT / "pipeline" / "data"
MIGRATIONS = ROOT / "supabase" / "migrations"


def migrate(cur):
    """Apply supabase/migrations/*.sql once each; applied names are kept in schema_migrations so re-runs are safe."""
    cur.execute("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())")
    cur.execute("select name from schema_migrations")
    done = {r[0] for r in cur.fetchall()}
    for f in sorted(MIGRATIONS.glob("*.sql")):
        if f.name in done:
            continue
        cur.execute(f.read_text(encoding="utf-8"))
        cur.execute("insert into schema_migrations (name) values (%s)", (f.name,))
        print("migrated", f.name)


def seed_gauges(cur):
    g = json.load(open(PDATA / "gauges.json", encoding="utf-8"))
    for gid, v in g["gauges"].items():
        cur.execute("""insert into gauges (id, name, river, lat, lon, chainage_km, zero_m, zero_source, record_m, record_date, short_record, record_since, on_map)
                       values (%s,%s,'Paraguay',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                       on conflict (id) do update set name=excluded.name, lat=excluded.lat, lon=excluded.lon, chainage_km=excluded.chainage_km,
                         zero_m=excluded.zero_m, zero_source=excluded.zero_source, record_m=excluded.record_m, record_date=excluded.record_date,
                         short_record=excluded.short_record, record_since=excluded.record_since, on_map=excluded.on_map""",
                    (gid, v["name"], v["lat"], v["lon"], v["chainage"], v["zero"], v["zero_source"], v["record"], v["record_date"],
                     bool(v.get("short_record")), v.get("record_since"), v.get("map", True)))
    for gid, v in g["other_stations"].items():
        cur.execute("insert into gauges (id, name, river, on_map) values (%s,%s,%s,false) on conflict (id) do update set name=excluded.name, river=excluded.river",
                    (gid, v["name"], v["river"]))
    return len(g["gauges"]) + len(g["other_stations"])


def ensure_station(cur, sid):
    cur.execute("insert into gauges (id, name, river, on_map) values (%s,%s,'Paraguay',false) on conflict do nothing", (sid, sid.replace("-", " ").title()))


def seed_readings(cur):
    """Raw DMH readings as the monitor-rio mirror scraped them (no interpolation), plus the past-flood windows."""
    rows = []
    mirror = Path(__file__).resolve().parent / "mirror_history"
    for f in sorted(mirror.glob("*.json")):
        st = f.stem
        ensure_station(cur, st)
        rows += [(st, r["date"], float(r["level"]), "mirror") for r in json.load(open(f, encoding="utf-8"))["readings"]]
    hist = pd.read_csv(SEED / "gauges" / "hist_windows.csv", parse_dates=["date"])
    for st in hist.station.unique():
        ensure_station(cur, st)
    rows += [(r.station, r.date.date(), float(r.level), "hist") for r in hist.itertuples()]
    with cur.copy("copy readings (gauge_id, date, level_m, source) from stdin") as cp:
        for r in rows:
            cp.write_row(r)
    return len(rows)


def seed_events(cur):
    ev = json.load(open(PDATA / "events.json", encoding="utf-8"))
    for e in ev:
        w = e.get("window") or [None, None]
        cur.execute("""insert into events (id, year, peak_m, peak_date, peak_when, enso, ladario_max_m, flood_type, method, window_start, window_end, ongoing, minor, note, source)
                       values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                       on conflict (id) do update set peak_m=excluded.peak_m, peak_date=excluded.peak_date, peak_when=excluded.peak_when, enso=excluded.enso,
                         ladario_max_m=excluded.ladario_max_m, flood_type=excluded.flood_type, method=excluded.method, window_start=excluded.window_start,
                         window_end=excluded.window_end, ongoing=excluded.ongoing, minor=excluded.minor, note=excluded.note, source=excluded.source""",
                    (str(e["year"]), e["year"], e.get("peak_m"), e.get("peak_date"), Jsonb({"es": e["peak_when_es"], "en": e["peak_when_en"]}),
                     Jsonb({"es": e["enso_es"], "en": e["enso_en"]}), e.get("ladario_max_m"), Jsonb({"es": e["flood_type_es"], "en": e["flood_type_en"]}),
                     e["method"], w[0], w[1], bool(e.get("ongoing")), bool(e.get("minor")), Jsonb({"es": e["note_es"], "en": e["note_en"]}), e.get("source")))
    return len(ev)


def seed_track(cur):
    tr = json.load(open(PDATA / "track.json", encoding="utf-8"))
    for t in tr:
        issued = t.get("issued_date"); issued = issued if issued and len(issued) == 10 else None
        cur.execute("""insert into official_forecasts (id, issuer, issued_date, issued_label, target_label, target_date, gauge_id, forecast_m, actual_m, error_m, verdict, note, source)
                       values (%s,%s,%s,%s,%s,%s,'asuncion',%s,%s,%s,%s,%s,%s)
                       on conflict (id) do update set issuer=excluded.issuer, issued_date=excluded.issued_date, issued_label=excluded.issued_label, target_label=excluded.target_label,
                         target_date=excluded.target_date, forecast_m=excluded.forecast_m, actual_m=excluded.actual_m, error_m=excluded.error_m, verdict=excluded.verdict,
                         note=excluded.note, source=excluded.source""",
                    (t["id"], t["issuer"], issued, Jsonb({"es": t["issued_es"], "en": t["issued_en"]}), Jsonb({"es": t["target_es"], "en": t["target_en"]}),
                     t.get("target_date"), t.get("forecast_m"), t.get("actual_m"), t.get("error_m"), Jsonb({"es": t["verdict_es"], "en": t["verdict_en"]}),
                     Jsonb({"es": t["note_es"], "en": t["note_en"]}), t.get("source")))
    return len(tr)


CONFIDENCE = {"asuncion": "high", "villeta": "high", "concepcion": "high", "rosario": "medium", "alberdi": "low", "pilar": "low", "humaita": "low",
              "bahia-negra": "low", "fuerte-olimpo": "low", "isla-margarita": "low", "vallemi": "low"}


def seed_validation(cur):
    v = json.load(open(SEED / "reference" / "validation_s2.json", encoding="utf-8"))
    cur.execute("delete from validation where source = 'sentinel-2' and event_id is null")
    for r in v:
        cur.execute("""insert into validation (area, date, level_m, hit_rate, seen_wet, csi, km2_sat, km2_map, source, confidence)
                       values (%s,%s,%s,%s,%s,%s,%s,%s,'sentinel-2',%s)""",
                    (r["gauge"], r["date"], r["level"], r["hit_rate"], r["seen_wet"], r["csi"], r["km2_sat"], r["km2_map"], CONFIDENCE.get(r["gauge"])))
    return len(v)


def seed_run(cur, run_dir: Path):
    log = json.load(open(run_dir / "run.json", encoding="utf-8"))
    fc = json.load(open(run_dir / "stations_forecast.json", encoding="utf-8"))
    model_scen = json.load(open(run_dir / "en" / "scenarios.json", encoding="utf-8"))["rows"]
    cur.execute("""insert into runs (run_date, ran_at, version, seed, n_runs, inputs, input_hashes, readings_info, summary, status)
                   values (%s,%s,%s,%s,%s,%s,%s,%s,%s,'ok') on conflict (run_date, ran_at) do update set summary=excluded.summary returning id""",
                (log["run_date"], log["ran_at"], log["version"], log["seed"], log["n_runs"], Jsonb(log["inputs"]), Jsonb(log["hashes"]),
                 Jsonb(log["readings"]), Jsonb(log["summary"])))
    run_id = cur.fetchone()[0]
    cur.execute("delete from forecasts where run_id = %s", (run_id,))
    cur.execute("delete from forecast_summaries where run_id = %s", (run_id,))
    with cur.copy("copy forecasts (run_id, gauge_id, scenario, date, p10, p50, p90) from stdin") as cp:
        for r in fc["daily"]:
            cp.write_row((run_id, r["gauge"], r["scenario"], r["date"], r["p10"], r["p50"], r["p90"]))
    asu_extra = {s["id"]: {k: v for k, v in s.items() if k not in ("id", "name")} for s in model_scen}
    for s in fc["summary"]:
        cur.execute("""insert into forecast_summaries (run_id, gauge_id, scenario, today_m, today_date, peak_p10, peak_p50, peak_p90, crest_date_p50, p_record,
                         method, lag_days, test_err_30d, test_err_90d, extra) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                    (run_id, s["gauge"], s["scenario"], s["today"], s["today_date"], s["peak_p10"], s["peak_p50"], s["peak_p90"], s["crest_date_p50"], s["p_record"],
                     s["method"], s["lag_days"], s["test_err_30d"], s["test_err_90d"], Jsonb(asu_extra.get(s["scenario"])) if s["gauge"] == "asuncion" else None))
    return run_id, len(fc["daily"])


def dotenv_url():
    """DATABASE_URL from supabase/.env (gitignored) so the connection string never goes through a chat or shell history."""
    env = Path(__file__).resolve().parents[1] / ".env"
    if not env.exists():
        return None
    for line in env.read_text().splitlines():
        line = line.strip()
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'") or None
    return None


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run-dir", help="pipeline output folder (run.json, stations_forecast.json, en/scenarios.json)")
    ap.add_argument("--migrate", action="store_true", help="apply supabase/migrations/*.sql first (local test databases)")
    ap.add_argument("--url", default=os.environ.get("DATABASE_URL") or dotenv_url())
    a = ap.parse_args(argv)
    if not a.url:
        sys.exit("set DATABASE_URL, put it in supabase/.env, or pass --url")
    with psycopg.connect(a.url) as conn:
        with conn.cursor() as cur:
            if a.migrate:
                migrate(cur)
            print("gauges", seed_gauges(cur))
            cur.execute("delete from readings where source in ('mirror', 'hist')")
            print("readings", seed_readings(cur))
            print("events", seed_events(cur))
            print("official_forecasts", seed_track(cur))
            print("validation", seed_validation(cur))
            if a.run_dir:
                rid, n = seed_run(cur, Path(a.run_dir))
                print("run", rid, "forecast rows", n)
        conn.commit()


if __name__ == "__main__":
    main()
