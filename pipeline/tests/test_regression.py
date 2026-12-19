"""The 18 Dec 2026 run from cota-seed must reproduce. Same inputs, same seed, same outputs.

Asunción: median crest 9.14 m (10-90 %: 8.76-9.73) around 9 Jan 2027, 65 % above the 9.01 m record,
median date back below 7.5 m 8 Apr 2027. Every other gauge's crest matches the seed's summary.json.
"""
import json
import os

import pandas as pd
import pytest

from cota_pipeline import SEED_DIR
from cota_pipeline.readings import load_wide_csv, long_from_wide
from cota_pipeline.run_all import run

SEED_OUT = SEED_DIR / "data" / "model_output"


@pytest.fixture(scope="session")
def seed_run(tmp_path_factory):
    out = tmp_path_factory.mktemp("run")
    long = long_from_wide(load_wide_csv(SEED_DIR / "data" / "gauges" / "stations_daily.csv"), "dmh")
    summ = run(long, str(out), inputs_dir=SEED_DIR / "pipeline")
    return out, summ


def test_headline_numbers(seed_run):
    _, s = seed_run
    assert s["run_date"] == "2026-12-18"
    assert round(s["median_crest"], 3) == 9.144
    assert round(s["crest_p10"], 3) == 8.757
    assert round(s["crest_p90"], 3) == 9.734
    assert s["crest_date"] == "2027-01-09"
    assert round(s["p_record"], 3) == 0.653
    assert s["below75_p50"] == "2027-04-08"
    assert s["no_rain"] == 8.86


def test_every_gauge_matches_seed_summary(seed_run):
    _, s = seed_run
    exp = json.load(open(SEED_OUT / "summary.json", encoding="utf-8"))
    got = {g["name"]: g for g in s["gauges"]}
    for e in exp["gauges"]:
        g = got[e["name"]]
        assert g["crest"] == e["crest"], e["name"]
        assert g["crest_range"] == e["crest_range"], e["name"]
        assert g["crest_date"] == e["crest_date"], e["name"]
        assert g["today"] == e["today"]


def test_bands_and_routing_identical(seed_run):
    out, _ = seed_run
    for name in ("bands", "routing", "exceedance", "above75", "validation", "sensitivity"):
        got = json.load(open(out / "en" / f"{name}.json", encoding="utf-8"))["rows"]
        exp = json.load(open(SEED_OUT / "en" / f"{name}.json", encoding="utf-8"))["rows"]
        assert got == exp, name


def test_map_forecast_identical(seed_run):
    out, _ = seed_run
    got = json.load(open(out / "map" / "forecast.json", encoding="utf-8"))
    exp = json.load(open(SEED_OUT / "map_forecast.json", encoding="utf-8"))
    assert got["days"] == exp["days"] == 257
    assert [g["id"] for g in got["gauges"]] == [g["id"] for g in exp["gauges"]]
    for g, e in zip(got["gauges"], exp["gauges"]):
        assert g["sc"] == e["sc"], g["id"]
        assert g["recent"] == e["recent"], g["id"]
        assert (g["zero"], g["chainage"], g["record"]) == (e["zero"], e["chainage"], e["record"])


def test_spanish_events_and_track_match_seed(seed_run):
    out, _ = seed_run
    ev = json.load(open(out / "es" / "events.json", encoding="utf-8"))["rows"]
    exp = json.load(open(SEED_OUT / "es" / "events.json", encoding="utf-8"))["rows"]
    by_year = {e["year"]: e for e in ev}
    for e in exp:
        g = by_year[e["year"]]
        for k in ("peak_m", "peak_when", "enso", "ladario_max_m", "flood_type", "note", "source"):
            assert g[k] == e[k], (e["year"], k)
    tr = json.load(open(out / "es" / "track.json", encoding="utf-8"))["rows"]
    exp = json.load(open(SEED_OUT / "es" / "track.json", encoding="utf-8"))["rows"]
    for g, e in zip(tr, exp):
        for k in e:
            assert g[k] == e[k], (e["id"], k)


def test_run_log_traces_inputs(seed_run):
    out, _ = seed_run
    log = json.load(open(out / "run.json", encoding="utf-8"))
    assert log["seed"] == 20261217 and log["n_runs"] == 6000
    assert set(log["hashes"]) == {"rain_outlook.json", "parana_outlook.json", "drivers.json", "fits.json"}
    assert log["readings"]["last_date"] == "2026-12-18"
