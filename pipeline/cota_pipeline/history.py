"""Files for the River and History screens that the seed did not have.

recent      the last six months of daily levels for every station the app shows (from the same daily frame
            the models use, so gaps of up to four days are filled; the file says so)
seasons     Asunción, this flood season against the past floods that have daily readings: every series is
            indexed by day of the season (day 0 = 1 September), so 1983 and 2027 sit on the same x axis.
            The current season carries the observed levels and the ALL-scenario forecast band.
"""
from __future__ import annotations

import json
import math

import pandas as pd

from . import DATA_DIR
from .asuncion import season_year
from .dashboards import STATION_ORDER
from .gauges import GAUGES

SEASON_DAYS = 366


def _clean(values) -> list[float | None]:
    return [None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), 2) for v in values]


def build_recent(D: pd.DataFrame, run_date: str, days: int = 183) -> dict:
    end = pd.Timestamp(run_date)
    idx = pd.date_range(end - pd.Timedelta(days=days - 1), end)
    ids = list(GAUGES) + [s for s, _, _ in STATION_ORDER if s not in GAUGES]
    gauges = {g: _clean(D[g].reindex(idx).values) for g in ids if g in D.columns}
    return dict(start=str(idx[0].date()), days=days, filled_gaps_up_to_days=4, gauges=gauges)


def _season_start(season: int) -> pd.Timestamp:
    return pd.Timestamp(f"{season - 1}-09-01")


def _by_season_day(s: pd.Series, season: int) -> list[float | None]:
    start = _season_start(season)
    idx = pd.date_range(start, start + pd.Timedelta(days=SEASON_DAYS - 1))
    return _clean(s.reindex(idx).values)


def _event_for_season(events: dict, season: int) -> dict:
    """The flood whose peak falls inside the season: usually the event of that year, but the 2015 flood peaked on
    31 Dec 2015, which is the 2016 season (Sep 2015 to Aug 2016)."""
    start, end = _season_start(season), _season_start(season + 1)
    for year in (season, season - 1):
        e = events.get(year)
        if not e or not e.get("peak_date"):
            continue
        d = pd.Timestamp(e["peak_date"] if len(e["peak_date"]) == 10 else e["peak_date"] + "-15")
        if start <= d < end:
            return e
    return {}


def build_seasons(D: pd.DataFrame, hist_long: pd.DataFrame, fc: dict, run_date: str, gauge: str = "asuncion") -> dict:
    events = {e["year"]: e for e in json.load(open(DATA_DIR / "events.json", encoding="utf-8"))}
    h = hist_long[hist_long.station == gauge].set_index("date")["level"].sort_index()
    h = h[~h.index.duplicated(keep="last")].asfreq("D").interpolate(limit=4, limit_area="inside")
    past = []
    for season in sorted({season_year(d) for d in h.index}):
        v = _by_season_day(h, season)
        if sum(x is not None for x in v) < 30:
            continue
        e = _event_for_season(events, season)
        past.append(dict(season=season, peak_m=e.get("peak_m"), peak_date=e.get("peak_date"), minor=bool(e.get("minor")),
                         method="readings", v=v))

    run = pd.Timestamp(run_date)
    season = season_year(run)
    start = _season_start(season)
    obs = D[gauge].loc[start:run]
    obs_v = _clean(obs.reindex(pd.date_range(start, run)).values)
    rows = sorted((r for r in fc["daily"] if r["gauge"] == gauge and r["scenario"] == "ALL"), key=lambda r: r["date"])
    first = (pd.Timestamp(rows[0]["date"]) - start).days
    keep = SEASON_DAYS - first
    band = {k: [round(float(r[k]), 2) for r in rows[:keep]] for k in ("p10", "p50", "p90")}
    current = dict(season=season, start=str(start.date()), obs=obs_v, forecast=dict(**{"from": first}, **band))
    info = GAUGES[gauge]
    return dict(gauge=gauge, season_start="09-01", days=SEASON_DAYS, record_m=info["record"], record_date=info.get("record_date"),
                current=current, past=past)
