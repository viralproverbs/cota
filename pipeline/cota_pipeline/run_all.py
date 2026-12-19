"""Daily pipeline: readings in, every dataset out. Pure computation, no network, no publishing.

  cota-run --readings cota-seed/data/gauges/stations_daily.csv --out pipeline/out
  cota-run --history-dir <monitor-rio public/data/history> --extra extra_readings.json --out out

Inputs refreshed before each run (pipeline/inputs/): rain_outlook.json, parana_outlook.json, drivers.json.
Static: data/fits.json (how each gauge follows Asunción), data/gauges.json (datums, records), data/events.json, data/track.json.
Writes under --out:
  en/*.json es/*.json   dashboard datasets          map/forecast.json  the flood map's data
  web/data.json         the Spanish page's data      summary.json       headline numbers
  run.json              inputs, versions and hashes, so any forecast can be traced
  stations_daily.csv    the daily frame the models ran on
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import time

import numpy as np
import pandas as pd

from . import DATA_DIR, INPUTS_DIR, SEED_DIR, __version__
from .asuncion import run_asuncion
from .dashboards import build_dashboards, web_data
from .mapdata import build_map_forecast
from .history import build_recent, build_seasons
from .replays import write_replays
from .readings import load_extra, load_hist_csv, load_history_dir, load_wide_csv, long_from_wide, to_daily_wide
from .stations import run_stations


def _hash(path) -> str:
    return hashlib.sha256(open(path, "rb").read()).hexdigest()[:16]


def _dump(obj, path, compact=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, **({"separators": (",", ":")} if compact else {"indent": 1}))


def run(readings_long: pd.DataFrame, out: str, inputs_dir=INPUTS_DIR, n_runs: int = 6000, seed: int = 20261217) -> dict:
    t_start = time.time()
    inputs_dir = str(inputs_dir)
    rain = json.load(open(os.path.join(inputs_dir, "rain_outlook.json"), encoding="utf-8"))
    par = json.load(open(os.path.join(inputs_dir, "parana_outlook.json"), encoding="utf-8"))
    drv = json.load(open(os.path.join(inputs_dir, "drivers.json"), encoding="utf-8"))
    fits = json.load(open(DATA_DIR / "fits.json", encoding="utf-8"))

    # 1. daily wide frame
    D = to_daily_wide(readings_long)
    os.makedirs(out, exist_ok=True)
    D.to_csv(os.path.join(out, "stations_daily.csv"))

    # 2. Asunción ensemble
    model, H, tags, start = run_asuncion(D, rain, par, drv, n_runs=n_runs, seed=seed)
    np.savez_compressed(os.path.join(out, "asuncion_runs.npz"), H=H.astype("float32"), tags=np.array(tags), start=str(start.date()))

    # 3. every gauge, then the map
    fc = run_stations(D, H, tags, start, fits, par)
    mapf = build_map_forecast(D, fc, model, drv)
    _dump(fc, os.path.join(out, "stations_forecast.json"), compact=True)
    _dump(mapf, os.path.join(out, "map", "forecast.json"), compact=True)

    # 4. dashboards EN / ES and the Spanish page's data
    dash = build_dashboards(readings_long, D, model, rain, par, drv, __version__)
    for lang in ("en", "es"):
        for name, ds in dash[lang].items():
            _dump(ds, os.path.join(out, lang, name + ".json"), compact=True)
    since = str((pd.Timestamp(model["calibration"]["run_date"]) - pd.DateOffset(months=4, days=17)).replace(day=1).date())
    _dump(web_data(dash["es"], since), os.path.join(out, "web", "data.json"), compact=True)

    # 4b. six months of readings and the season comparison (River and History screens)
    run_date = model["calibration"]["run_date"]
    _dump(build_recent(D, run_date), os.path.join(out, "readings", "6m.json"), compact=True)
    _dump(build_seasons(D, load_hist_csv(DATA_DIR / "hist_windows.csv"), fc, run_date), os.path.join(out, "history", "asuncion_seasons.json"), compact=True)
    write_replays(D, load_hist_csv(DATA_DIR / "hist_windows.csv"), run_date, out, _dump)  # past floods for the map replays

    # 4d. satellite checks per area (seed reference), for the replay and confidence cards
    import shutil
    os.makedirs(os.path.join(out, "history"), exist_ok=True)
    shutil.copy(SEED_DIR / "data" / "reference" / "validation_s2.json", os.path.join(out, "history", "validation.json"))

    # 5. summary and run log
    c = model["calibration"]; a = model["scenarios"][0]
    summ = dict(run_date=c["run_date"], asuncion=float(D["asuncion"].dropna().iloc[-1]), median_crest=a["peak_p50"], crest_p10=a["peak_p10"], crest_p90=a["peak_p90"],
                p_record=a["p_9_01"], crest_date=a["crest_date_p50"], below75_p50=a["below75_p50"], no_rain=c["momentum_only_peak"],
                drivers=model.get("drivers"), gauges=[dict(name=s["name"], today=s["today"], date=s["today_date"], crest=s["peak_p50"], crest_range=[s["peak_p10"], s["peak_p90"]],
                                                           crest_date=s["crest_date_p50"], record=s["record"]) for s in fc["summary"] if s["scenario"] == "ALL"])
    _dump(summ, os.path.join(out, "summary.json"))
    runlog = dict(version=__version__, run_date=c["run_date"], ran_at=pd.Timestamp.utcnow().isoformat(), seconds=round(time.time() - t_start, 1),
                  seed=seed, n_runs=n_runs, numpy=np.__version__, pandas=pd.__version__,
                  inputs=dict(rain_outlook=rain, parana_outlook=par, drivers=drv),
                  hashes={f: _hash(os.path.join(inputs_dir, f)) for f in ("rain_outlook.json", "parana_outlook.json", "drivers.json")} | {"fits.json": _hash(DATA_DIR / "fits.json")},
                  readings=dict(rows=int(len(readings_long)), stations=int(readings_long.station.nunique()), last_date=str(readings_long.date.max().date()),
                                sources=readings_long.source.value_counts().to_dict()),
                  summary=summ)
    _dump(runlog, os.path.join(out, "run.json"))
    return summ


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--readings", help="wide CSV (date index, one column per station)")
    ap.add_argument("--history-dir", help="monitor-rio style folder of <station>.json files")
    ap.add_argument("--extra", help="manual readings JSON {station: {date: level}}")
    ap.add_argument("--inputs", default=str(INPUTS_DIR), help="folder with rain_outlook.json, parana_outlook.json, drivers.json")
    ap.add_argument("--out", required=True)
    ap.add_argument("--runs", type=int, default=6000)
    ap.add_argument("--seed", type=int, default=20261217)
    a = ap.parse_args(argv)
    parts = []
    if a.readings: parts.append(long_from_wide(load_wide_csv(a.readings), "dmh"))
    if a.history_dir: parts.append(load_history_dir(a.history_dir, "mirror"))
    parts.append(load_extra(a.extra))
    if not parts or all(p.empty for p in parts):
        ap.error("give --readings and/or --history-dir")
    long = pd.concat([p for p in parts if not p.empty], ignore_index=True)
    summ = run(long, a.out, a.inputs, a.runs, a.seed)
    print(json.dumps(summ, ensure_ascii=False))


if __name__ == "__main__":
    main()
