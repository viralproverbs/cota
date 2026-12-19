"""The scheduled run: fetch today's readings, keep our own history, run the models, archive the outputs.

  python -m cota_pipeline.daily --history-dir datarepo/readings/dmh --out pipeline/out --archive datarepo

Readings are assembled from four places, each with its source so the most trusted wins per day
(manual > dmh > mirror > hist, see readings.py):
  seed CSV      cota-seed/data/gauges/stations_daily.csv   the record up to 18 Dec 2026 (source dmh)
  mirror dir    supabase/seed/mirror_history/*.json        raw monitor-rio readings (source mirror)
  history dir   our own DMH fetches, one JSON per station  appended on every run (source dmh)
  extra         pipeline/inputs/extra_readings.json         manual corrections (source manual)

Network happens only in the fetch step and is skipped with --no-fetch; everything after it is run_all.run,
so a failed fetch still produces a run from the readings we have, flagged in status.json.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from pathlib import Path

import pandas as pd

from . import INPUTS_DIR, REPO_DIR, SEED_DIR
from .readings import load_extra, load_history_dir, load_wide_csv, long_from_wide
from .run_all import run

MIRROR_DIR = REPO_DIR / "supabase" / "seed" / "mirror_history"
SEED_CSV = SEED_DIR / "data" / "gauges" / "stations_daily.csv"


def append_history(rows: pd.DataFrame, history_dir: Path) -> int:
    """Append fetched readings to one JSON per station, monitor-rio style, deduplicated by date. Returns rows added."""
    history_dir.mkdir(parents=True, exist_ok=True)
    added = 0
    for station, part in rows.groupby("station"):
        path = history_dir / f"{station}.json"
        have = {}
        if path.exists():
            for r in json.load(open(path, encoding="utf-8")).get("readings", []):
                have[r["date"]] = r["level"]
        for _, r in part.iterrows():
            d = str(pd.Timestamp(r["date"]).date())
            if d not in have:
                added += 1
            have[d] = round(float(r["level"]), 2)
        readings = [{"date": d, "level": v} for d, v in sorted(have.items())]
        json.dump({"station": station, "readings": readings, "updated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
                  open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return added


def fetch(history_dir: Path, status: dict) -> None:
    try:
        from .dmh import fetch_all  # network lives there
    except ImportError as e:  # the fetcher is being written; a run without it is still a run
        status["fetch"] = {"ok": False, "error": f"no fetcher: {e}"}
        return
    try:
        rows = fetch_all(mirror_fallback=True)
        dmh_rows = rows[rows["source"] == "dmh"]
        mirror_rows = rows[rows["source"] == "mirror"]
        n = append_history(dmh_rows, history_dir) if len(dmh_rows) else 0
        m = append_history(mirror_rows, history_dir.parent / "mirror") if len(mirror_rows) else 0
        served = getattr(rows, "attrs", {}).get("served", {})
        status["fetch"] = {"ok": True, "rows": int(len(rows)), "new_dmh": int(n), "new_mirror": int(m),
                           "served": {k: str(v) for k, v in served.items()} if isinstance(served, dict) else {},
                           "stations": sorted(rows["station"].unique().tolist()) if len(rows) else []}
    except Exception as e:  # noqa: BLE001 - any failure here must not stop the run
        status["fetch"] = {"ok": False, "error": str(e)[:300]}


def assemble(history_dir: Path | None, extra: Path | None) -> pd.DataFrame:
    parts = [long_from_wide(load_wide_csv(SEED_CSV), "dmh")]
    if MIRROR_DIR.exists():
        parts.append(load_history_dir(MIRROR_DIR, "mirror"))
    if history_dir and history_dir.exists() and any(history_dir.glob("*.json")):
        parts.append(load_history_dir(history_dir, "dmh"))
    if history_dir and (history_dir.parent / "mirror").exists() and any((history_dir.parent / "mirror").glob("*.json")):
        parts.append(load_history_dir(history_dir.parent / "mirror", "mirror"))
    parts.append(load_extra(extra))
    return pd.concat([p for p in parts if not p.empty], ignore_index=True)


def archive(out: Path, archive_dir: Path, run_date: str) -> None:
    """datarepo/latest = this run; datarepo/runs/<date>/ keeps what scoring needs later (small files only)."""
    latest = archive_dir / "latest"
    if latest.exists():
        shutil.rmtree(latest)
    shutil.copytree(out, latest, ignore=shutil.ignore_patterns("*.npz", "stations_daily.csv"))
    keep = archive_dir / "runs" / run_date
    keep.mkdir(parents=True, exist_ok=True)
    for name in ("summary.json", "run.json", "stations_forecast.json"):
        shutil.copy(out / name, keep / name)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--history-dir", help="our own DMH history, one JSON per station (read and appended)")
    ap.add_argument("--extra", default=str(INPUTS_DIR / "extra_readings.json"))
    ap.add_argument("--inputs", default=str(INPUTS_DIR))
    ap.add_argument("--out", required=True)
    ap.add_argument("--archive", help="data repo folder: latest/ and runs/<date>/ are written there")
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--runs", type=int, default=6000)
    a = ap.parse_args(argv)
    history_dir = Path(a.history_dir) if a.history_dir else None
    status = {"started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    if not a.no_fetch and history_dir is not None:
        fetch(history_dir, status)
    long = assemble(history_dir, Path(a.extra) if a.extra else None)
    status["readings"] = {"rows": int(len(long)), "last_date": str(long.date.max().date()),
                          "by_source": {k: int(v) for k, v in long.source.value_counts().items()}}
    summ = run(long, a.out, a.inputs, a.runs)
    status.update(run_date=summ["run_date"], asuncion=summ["asuncion"], median_crest=summ["median_crest"],
                  finished=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
    json.dump(status, open(os.path.join(a.out, "status.json"), "w"), indent=1)
    if a.archive:
        archive(Path(a.out), Path(a.archive), summ["run_date"])
    print(json.dumps(status))
    return 0 if status.get("fetch", {}).get("ok", True) else 2


if __name__ == "__main__":
    sys.exit(main())
