"""Gauge readings: load, merge and lay out as one daily column per station.

Sources, in order of trust when the same day appears twice:
  manual  readings typed in from the DMH page (admin override)
  dmh     scraped from meteorologia.gov.py by this pipeline
  mirror  github.com/zezzi01/monitor-rio history JSON (fallback)
  hist    the past-flood windows scraped from the DMH per-station pages (cota-seed/data/gauges/hist_windows.csv)
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import pandas as pd

SOURCE_RANK = {"manual": 0, "dmh": 1, "mirror": 2, "hist": 3}


def long_from_wide(wide: pd.DataFrame, source: str) -> pd.DataFrame:
    """Wide frame (index date, one column per station) -> long rows (station, date, level, source)."""
    rows = wide.stack().rename("level").reset_index()
    rows.columns = ["date", "station", "level"]
    rows["source"] = source
    return rows[["station", "date", "level", "source"]]


def load_wide_csv(path: str | Path) -> pd.DataFrame:
    """stations_daily.csv as the seed writes it: index date, column per station."""
    d = pd.read_csv(path, index_col=0, parse_dates=True)
    d.index.name = "date"
    return d.sort_index()


def load_hist_csv(path: str | Path) -> pd.DataFrame:
    """hist_windows.csv: long rows station,date,level."""
    h = pd.read_csv(path, parse_dates=["date"])
    h["source"] = "hist"
    return h[["station", "date", "level", "source"]]


def load_history_dir(hist_dir: str | Path, source: str = "mirror") -> pd.DataFrame:
    """monitor-rio style folder: one <station>.json per station with {"readings": [{"date", "level"}]}."""
    rows = []
    for f in sorted(os.listdir(hist_dir)):
        if not f.endswith(".json"):
            continue
        st = f[:-5]
        for x in json.load(open(os.path.join(hist_dir, f)))["readings"]:
            rows.append((st, pd.Timestamp(x["date"]), float(x["level"]), source))
    return pd.DataFrame(rows, columns=["station", "date", "level", "source"])


def load_extra(path: str | Path | None) -> pd.DataFrame:
    """Admin overrides: {"asuncion": {"2026-12-19": 7.85}, ...}."""
    if not path or not os.path.exists(path):
        return pd.DataFrame(columns=["station", "date", "level", "source"])
    rows = []
    for st, rd in json.load(open(path)).items():
        for d, v in rd.items():
            rows.append((st, pd.Timestamp(d), float(v), "manual"))
    return pd.DataFrame(rows, columns=["station", "date", "level", "source"])


def best_per_day(long: pd.DataFrame) -> pd.DataFrame:
    """Keep one reading per station and day, the most trusted source."""
    d = long.dropna(subset=["level"]).copy()
    d["rank"] = d["source"].map(SOURCE_RANK).fillna(9)
    d = d.sort_values(["station", "date", "rank"]).drop_duplicates(["station", "date"], keep="first")
    return d.drop(columns="rank")


def to_daily_wide(long: pd.DataFrame, interpolate_limit: int = 4) -> pd.DataFrame:
    """One column per station, daily index, gaps of up to `interpolate_limit` days filled inside the record.

    This is exactly what the seed's run_all.py does before the models run, so a wide frame built here
    from the same readings gives the same model output.
    """
    best = best_per_day(long)
    wide = best.pivot(index="date", columns="station", values="level").sort_index()
    wide.index.name = None
    return wide.asfreq("D").interpolate(limit=interpolate_limit, limit_area="inside")


def combine_for_fits(daily_wide: pd.DataFrame, hist_long: pd.DataFrame) -> pd.DataFrame:
    """Past floods + recent record in one daily frame (what station_fit.py calls `load`)."""
    h = hist_long.pivot_table(index="date", columns="station", values="level")
    allc = sorted(set(daily_wide.columns) | set(h.columns))
    m = pd.concat([h.reindex(columns=allc), daily_wide.reindex(columns=allc)]).sort_index()
    m = m[~m.index.duplicated(keep="last")]
    return m.asfreq("D").interpolate(limit=4, limit_area="inside")
