"""The two files added for the River and History screens."""
import json

import pandas as pd


def test_recent_six_months(seed_run):
    out, _ = seed_run
    r = json.load(open(out / "readings" / "6m.json"))
    assert r["days"] == 183 and len(r["gauges"]["asuncion"]) == 183
    assert r["start"] == str((pd.Timestamp("2026-12-18") - pd.Timedelta(days=182)).date())
    assert r["gauges"]["asuncion"][-1] == 7.70
    assert r["gauges"]["puerto-ladario-brasil"][-2] == 1.54 and r["gauges"]["puerto-ladario-brasil"][-1] is None  # Ladário lags a day
    assert set(r["gauges"]) >= {"asuncion", "concepcion", "pilar", "puerto-murtinho-brasil"}


def test_asuncion_seasons(seed_run):
    out, _ = seed_run
    s = json.load(open(out / "history" / "asuncion_seasons.json"))
    assert s["record_m"] == 9.01 and s["days"] == 366
    past = {p["season"]: p for p in s["past"]}
    assert {1983, 1992, 1998, 2014, 2016, 2018, 2019} <= set(past)
    assert max(v for v in past[1983]["v"] if v is not None) == 9.01 and past[1983]["peak_m"] == 9.01
    assert past[2016]["peak_m"] == 7.88 and past[2016]["peak_date"] == "2015-12-31"  # the 2015 flood belongs to the 2016 season
    assert past[2018]["minor"] is True and past[2019]["peak_m"] == 7.58
    # 29 May 1983 is day 270 of the season that starts 1 Sep 1982
    assert past[1983]["v"][(pd.Timestamp("1983-05-29") - pd.Timestamp("1982-09-01")).days] == 9.01
    cur = s["current"]
    assert cur["season"] == 2027 and cur["start"] == "2026-09-01"
    assert cur["obs"][-1] == 7.70 and len(cur["obs"]) == (pd.Timestamp("2026-12-18") - pd.Timestamp("2026-09-01")).days + 1
    assert cur["forecast"]["from"] == len(cur["obs"]) - 1  # the forecast starts on the last observed day
    assert len(cur["forecast"]["p50"]) == 257 and cur["forecast"]["from"] + 257 <= 366  # 18 Dec to 31 Aug
    assert cur["forecast"]["p10"][0] == cur["forecast"]["p90"][0] == 7.70  # day 0 of the forecast is the observation
    assert max(cur["forecast"]["p50"]) == 9.04 and max(cur["forecast"]["p90"]) == 9.49  # peak of the daily medians, not the median peak
