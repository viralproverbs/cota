"""Score past runs against what the river did (milestone 5).

Every archived run (datarepo/runs/<run_date>/stations_forecast.json) forecast each gauge day by day. Once a
forecast day has an observed reading, the forecast is scored: error of the median, whether the 10-90 % band
covered the observation, by gauge, scenario and lead time. The app shows the summary as "Cómo nos fue";
the rows go to the forecast_scores table.

  python -m cota_pipeline.scoring --runs datarepo/runs --daily pipeline/out/stations_daily.csv --out pipeline/out/scores.json
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

LEADS = [1, 3, 7, 14, 30, 60, 90]


def score_run(run_date: str, fc: dict, D: pd.DataFrame, scenario: str = "ALL") -> pd.DataFrame:
    """Rows (run_date, gauge, scenario, date, lead_days, p10, p50, p90, observed) for every forecast day with a reading."""
    rows = []
    rd = pd.Timestamp(run_date)
    for r in fc["daily"]:
        if r["scenario"] != scenario:
            continue
        g, d = r["gauge"], pd.Timestamp(r["date"])
        if g not in D.columns or d <= rd or d not in D.index:
            continue
        obs = D.at[d, g]
        if pd.isna(obs):
            continue
        rows.append((run_date, g, scenario, str(d.date()), int((d - rd).days), r["p10"], r["p50"], r["p90"], float(obs)))
    return pd.DataFrame(rows, columns=["run_date", "gauge", "scenario", "date", "lead_days", "p10", "p50", "p90", "observed"])


def summarise(scores: pd.DataFrame) -> dict:
    """Per gauge and lead bucket: mean absolute error of the median, bias, share inside the 10-90 % band, n."""
    if scores.empty:
        return {"gauges": {}, "overall": None, "runs": 0, "rows": 0}
    s = scores.copy()
    s["err"] = s["p50"] - s["observed"]
    s["inside"] = (s["observed"] >= s["p10"]) & (s["observed"] <= s["p90"])
    s["lead"] = pd.cut(s["lead_days"], bins=[0] + LEADS, labels=LEADS).astype(float)
    out = {}
    for g, part in s.groupby("gauge"):
        by = {}
        for lead, p in part.groupby("lead"):
            if len(p) == 0:
                continue
            by[str(int(lead))] = dict(mae=round(float(p["err"].abs().mean()), 3), bias=round(float(p["err"].mean()), 3),
                                      inside=round(float(p["inside"].mean()), 3), n=int(len(p)))
        out[g] = by
    overall = dict(mae=round(float(s["err"].abs().mean()), 3), bias=round(float(s["err"].mean()), 3),
                   inside=round(float(s["inside"].mean()), 3), n=int(len(s)))
    return {"gauges": out, "overall": overall, "runs": int(s["run_date"].nunique()), "rows": int(len(s)),
            "first_run": str(s["run_date"].min()), "last_run": str(s["run_date"].max())}


def score_archive(runs_dir: Path, D: pd.DataFrame, max_runs: int = 120) -> pd.DataFrame:
    parts = []
    for d in sorted(runs_dir.iterdir())[-max_runs:] if runs_dir.exists() else []:
        f = d / "stations_forecast.json"
        if d.is_dir() and f.exists():
            parts.append(score_run(d.name, json.load(open(f)), D))
    return pd.concat(parts, ignore_index=True) if parts else score_run("1900-01-01", {"daily": []}, D)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--runs", required=True, help="folder of <run_date>/stations_forecast.json")
    ap.add_argument("--daily", required=True, help="stations_daily.csv of the latest run (the truth so far)")
    ap.add_argument("--out", required=True, help="scores.json for the app")
    ap.add_argument("--rows", help="optional CSV of every scored row (for the database)")
    a = ap.parse_args(argv)
    D = pd.read_csv(a.daily, index_col=0, parse_dates=True)
    scores = score_archive(Path(a.runs), D)
    summ = summarise(scores)
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    json.dump(summ, open(a.out, "w"), indent=1)
    if a.rows:
        scores.to_csv(a.rows, index=False)
    print(json.dumps({k: v for k, v in summ.items() if k != "gauges"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
