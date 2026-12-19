"""Past-flood replay files: readings where they exist, filled along the river where they do not, reconstructed peaks otherwise."""
import json
import math

import pandas as pd

from cota_pipeline.gauges import GAUGES


def _load(out, name):
    return json.load(open(out / "history" / "events" / f"{name}.json"))


def _series(ev, gid):
    return [g for g in ev["gauges"] if g["id"] == gid][0]


def test_1983_from_readings(seed_run):
    out, _ = seed_run
    ev = _load(out, "1983")
    assert ev["method"] == "readings" and ev["start"] == "1982-11-01" and ev["days"] == 304
    asu = _series(ev, "asuncion")
    i = (pd.Timestamp("1983-05-29") - pd.Timestamp(ev["start"])).days
    assert max(v for v in asu["v"] if v is not None) == 9.01 and asu["v"][i] == 9.01 and asu["observed"][i] == 1
    assert ev["peak_day"] == i
    pilar = _series(ev, "pilar")
    assert pilar["observed"][i] == 1
    assert "humaita" in ev["interpolated_gauges"] and all(v is not None and math.isfinite(v) for v in _series(ev, "humaita")["v"])
    assert "asuncion" not in ev["interpolated_gauges"]
    assert len(ev["peak_profile"]) == 128 and all(math.isfinite(x) for x in ev["peak_profile"])
    assert abs(ev["peak_profile"][round(GAUGES["asuncion"]["chainage"] / 10)] - 9.01) <= 0.06


def test_1905_reconstructed(seed_run):
    out, _ = seed_run
    ev = _load(out, "1905")
    assert ev["method"] == "reconstructed" and ev["days"] == 1 and len(ev["gauges"]) == 12
    assert _series(ev, "asuncion")["v"] == [8.8] and _series(ev, "asuncion")["observed"] == [1]
    assert ev["note_es"] and ev["note_en"] and len(ev["interpolated_gauges"]) == 11
    assert all(math.isfinite(g["v"][0]) for g in ev["gauges"])
    assert ev["start"] == "1905-06-15"


def test_2026_ongoing(seed_run):
    out, _ = seed_run
    ev = _load(out, "2026")
    assert ev["ongoing"] is True and ev["start"] == "2026-09-01"
    asu = _series(ev, "asuncion")
    assert asu["v"][-1] == 7.70 and ev["days"] == (pd.Timestamp("2026-12-18") - pd.Timestamp("2026-09-01")).days + 1


def test_index(seed_run):
    out, _ = seed_run
    idx = json.load(open(out / "history" / "events" / "index.json"))
    assert len(idx) == 13 and idx[0]["id"] == "2026" and idx[-1]["id"] == "1905"
    methods = {r["id"]: r["method"] for r in idx}
    assert methods["2015"] == "readings" and methods["1982"] == "reconstructed" and methods["2019"] == "readings"
    assert [r for r in idx if r["id"] == "2018"][0]["minor"] is True
    ev2015 = _load(out, "2015")
    assert ev2015["start"] == "2015-11-01" and ev2015["start"] <= "2015-12-31" <= str(pd.Timestamp(ev2015["start"]) + pd.Timedelta(days=ev2015["days"] - 1))
