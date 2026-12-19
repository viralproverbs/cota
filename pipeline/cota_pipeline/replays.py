"""Past floods as the map replays them: one file per event with every gauge's level per day.

Events with daily readings (1983, 1992, 1998, 2014, 2015-16, 2018, 2019) come from data/hist_windows.csv for the
flood season around the peak. A gauge without a reading on a day is filled along the river: the water surface
(gauge zero + level, metres above sea level) is interpolated by distance between the gauges that do have a
reading, then put back on the gauge's own scale; the file marks every filled day (`observed` = 0) and lists the
gauges that were filled at all. Older floods (1905, 1919, 1931, 1982, 1988) keep only the Asunción peak: one
"peak day" frame, the other gauges reconstructed from Asunción with the fitted relationships in data/fits.json
(no lags, no Paraná term), labelled `reconstructed`. The current flood (2026) is the model's own daily frame
from 1 September to the run date.

Every file also carries `peak_profile`: the highest stage per 10 km bin over the window, computed exactly as the
engine's `lut` interpolates gauge readings along the river, so the map can say "in 1983 the water reached x m
here" in the same units as its flood codes.
"""
from __future__ import annotations

import json
import os

import numpy as np
import pandas as pd

from . import DATA_DIR
from .asuncion import season_year
from .gauges import GAUGES

N_BINS, BIN_KM = 128, 10
RECONSTRUCTED_NOTE = {
    "es": "Solo se conoce el pico en Asunción; las demás escalas están reconstruidas con las relaciones ajustadas en las crecidas de 1983 a 2026.",
    "en": "Only the Asunción peak is known; the other gauges are reconstructed with the relationships fitted on the floods of 1983 to 2026.",
}


def _gauge_rows() -> list[dict]:
    rows = [dict(id=g, name=v["name"], chainage=v["chainage"], zero=v["zero"], on_map=v.get("map", True) is not False) for g, v in GAUGES.items()]
    return sorted(rows, key=lambda r: -r["chainage"])


def lut(levels_by_chainage: list[tuple[float, float]]) -> np.ndarray:
    """Stage per 10 km bin, linear between gauges by distance, flat beyond the end gauges (the engine's `lut`)."""
    pts = sorted((c, v) for c, v in levels_by_chainage if np.isfinite(v))
    L = np.full(N_BINS, np.nan)
    if not pts:
        return L
    cs = np.array([p[0] for p in pts]); vs = np.array([p[1] for p in pts])
    return np.interp(np.arange(N_BINS) * BIN_KM, cs, vs)


def _fill_along_river(levels: dict[str, float], gauges: list[dict]) -> dict[str, float]:
    """Missing gauges get the water surface interpolated by distance between gauges with data, back on their own scale."""
    known = [(g["chainage"], g["zero"] + levels[g["id"]]) for g in gauges if np.isfinite(levels.get(g["id"], np.nan))]
    if not known:
        return levels
    cs = np.array([k[0] for k in sorted(known)]); es = np.array([k[1] for k in sorted(known)])
    out = dict(levels)
    for g in gauges:
        if not np.isfinite(out.get(g["id"], np.nan)):
            out[g["id"]] = float(np.interp(g["chainage"], cs, es)) - g["zero"]
    return out


def _peak_date(e: dict) -> str:
    d = e.get("peak_date") or f"{e['year']}-06"
    if len(d) == 4:
        d += "-06"
    if len(d) == 7:
        d += "-15"
    return d


def _frame_from_wide(wide: pd.DataFrame, gauges: list[dict], start: pd.Timestamp, end: pd.Timestamp) -> tuple[list[dict], list[str], np.ndarray]:
    idx = pd.date_range(start, end)
    wide = wide.reindex(idx)
    series = {g["id"]: [] for g in gauges}
    observed = {g["id"]: [] for g in gauges}
    profiles = []
    for day in idx:
        raw = {g["id"]: float(wide[g["id"]].get(day, np.nan)) if g["id"] in wide.columns else np.nan for g in gauges}
        filled = _fill_along_river(raw, gauges)
        for g in gauges:
            series[g["id"]].append(round(filled[g["id"]], 2) if np.isfinite(filled[g["id"]]) else None)
            observed[g["id"]].append(1 if np.isfinite(raw[g["id"]]) else 0)
        profiles.append(lut([(g["chainage"], filled[g["id"]]) for g in gauges]))
    rows = [dict(id=g["id"], name=g["name"], chainage=g["chainage"], on_map=g["on_map"], v=series[g["id"]], observed=observed[g["id"]]) for g in gauges]
    interpolated = [g["id"] for g in gauges if any(o == 0 for o in observed[g["id"]])]
    peak_profile = np.nanmax(np.vstack(profiles), axis=0) if profiles else np.full(N_BINS, np.nan)
    return rows, interpolated, peak_profile


def _readings_event(e: dict, hist: pd.DataFrame, gauges: list[dict]) -> dict | None:
    season = season_year(pd.Timestamp(_peak_date(e)))
    h = hist[(hist.station.isin([g["id"] for g in gauges])) & (hist.date.map(season_year) == season)]
    if h.empty or "asuncion" not in set(h.station):
        return None
    wide = h.pivot_table(index="date", columns="station", values="level")
    start, end = wide.index.min(), wide.index.max()
    rows, interpolated, profile = _frame_from_wide(wide, gauges, start, end)
    asu = [r for r in rows if r["id"] == "asuncion"][0]["v"]
    peak_day = int(np.nanargmax(np.array([v if v is not None else np.nan for v in asu], dtype=float)))
    return dict(id=str(e["year"]), year=e["year"], method="readings", start=str(start.date()), days=len(asu), peak_day=peak_day,
                peak_m=e.get("peak_m"), peak_date=e.get("peak_date"), minor=bool(e.get("minor")), ongoing=False,
                fill_method="water surface interpolated along the river between gauges with a reading that day",
                gauges=rows, interpolated_gauges=interpolated, peak_profile=[round(float(x), 2) for x in profile])


def _reconstructed_event(e: dict, fits: dict, gauges: list[dict]) -> dict:
    asu = float(e["peak_m"])
    levels = {"asuncion": asu}
    for g in gauges:
        f = fits.get(g["id"])
        if g["id"] == "asuncion" or not f or "PP" in f.get("coef", {}):
            continue  # Humaitá needs the Paraná, unknown for these years: filled along the river below
        levels[g["id"]] = f["coef"]["one"] + f["coef"]["A"] * asu
    filled = _fill_along_river(levels, gauges)
    rows = [dict(id=g["id"], name=g["name"], chainage=g["chainage"], on_map=g["on_map"], v=[round(filled[g["id"]], 2)],
                 observed=[1 if g["id"] == "asuncion" else 0]) for g in gauges]
    profile = lut([(g["chainage"], filled[g["id"]]) for g in gauges])
    return dict(id=str(e["year"]), year=e["year"], method="reconstructed", start=_peak_date(e), days=1, peak_day=0,
                peak_m=e.get("peak_m"), peak_date=e.get("peak_date"), minor=bool(e.get("minor")), ongoing=False,
                note_es=RECONSTRUCTED_NOTE["es"], note_en=RECONSTRUCTED_NOTE["en"],
                gauges=rows, interpolated_gauges=[g["id"] for g in gauges if g["id"] != "asuncion"],
                peak_profile=[round(float(x), 2) for x in profile])


def _current_event(e: dict, D: pd.DataFrame, run_date: str, gauges: list[dict]) -> dict:
    run = pd.Timestamp(run_date)
    start = pd.Timestamp(f"{season_year(run) - 1}-09-01")
    rows, interpolated, profile = _frame_from_wide(D, gauges, start, run)
    asu = [r for r in rows if r["id"] == "asuncion"][0]["v"]
    arr = np.array([v if v is not None else np.nan for v in asu], dtype=float)
    peak_day = int(np.nanargmax(arr))
    return dict(id=str(e["year"]), year=e["year"], method="readings", start=str(start.date()), days=len(asu), peak_day=peak_day,
                peak_m=round(float(np.nanmax(arr)), 2), peak_date=str((start + pd.Timedelta(days=peak_day)).date()), minor=False, ongoing=True,
                fill_method="water surface interpolated along the river between gauges with a reading that day",
                gauges=rows, interpolated_gauges=interpolated, peak_profile=[round(float(x), 2) for x in profile])


def build_replays(D: pd.DataFrame, hist: pd.DataFrame, run_date: str) -> dict:
    """Returns {"index": [...], "events": {id: event}}."""
    events = json.load(open(DATA_DIR / "events.json", encoding="utf-8"))
    fits = json.load(open(DATA_DIR / "fits.json", encoding="utf-8"))
    gauges = _gauge_rows()
    hist = hist.copy(); hist["date"] = pd.to_datetime(hist["date"])
    out = {}
    for e in events:
        if e.get("ongoing"):
            ev = _current_event(e, D, run_date, gauges)
        else:
            ev = _readings_event(e, hist, gauges) if e.get("method") == "readings" else None
            if ev is None:
                ev = _reconstructed_event(e, fits, gauges)
        out[ev["id"]] = ev
    index = [dict(id=v["id"], year=v["year"], peak_m=v["peak_m"], peak_date=v["peak_date"], method=v["method"], start=v["start"],
                  days=v["days"], ongoing=v["ongoing"], minor=v["minor"], interpolated_gauges=len(v["interpolated_gauges"]))
             for v in sorted(out.values(), key=lambda v: -v["year"])]
    return dict(index=index, events=out)


def write_replays(D: pd.DataFrame, hist: pd.DataFrame, run_date: str, out_dir: str, dump) -> dict:
    r = build_replays(D, hist, run_date)
    folder = os.path.join(out_dir, "history", "events")
    os.makedirs(folder, exist_ok=True)
    for k, v in r["events"].items():
        dump(v, os.path.join(folder, f"{k}.json"), compact=True)
    dump(r["index"], os.path.join(folder, "index.json"), compact=True)
    return r
