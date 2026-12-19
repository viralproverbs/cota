import json

import numpy as np
import pandas as pd

from cota_pipeline.scoring import score_archive, score_run, summarise


def _truth():
    idx = pd.date_range("2026-12-01", "2026-12-31")
    return pd.DataFrame({"asuncion": np.linspace(7.0, 8.5, len(idx)), "pilar": np.linspace(6.0, 7.0, len(idx))}, index=idx)


def _run(run_date, D, offset):
    """A fake archived run issued on run_date: median = truth + offset, band ±0.3."""
    daily = []
    for g in D.columns:
        for d in pd.date_range(run_date, "2027-01-15"):
            truth = float(D.at[d, g]) if d in D.index else 7.0
            for sc in ("ALL", "A"):
                daily.append(dict(gauge=g, scenario=sc, date=str(d.date()), p10=truth + offset - 0.3, p50=truth + offset, p90=truth + offset + 0.3))
    return {"start": run_date, "daily": daily, "summary": []}


def test_score_run_only_future_days_with_readings():
    D = _truth()
    s = score_run("2026-12-10", _run("2026-12-10", D, 0.1), D)
    assert set(s["gauge"]) == {"asuncion", "pilar"} and set(s["scenario"]) == {"ALL"}
    assert s["lead_days"].min() == 1 and s["date"].max() == "2026-12-31"  # nothing after the last reading
    assert np.allclose(s["p50"] - s["observed"], 0.1)


def test_summary_and_archive(tmp_path):
    D = _truth()
    for rd, off in (("2026-12-05", 0.2), ("2026-12-15", -0.2), ("2026-12-20", 0.5)):
        d = tmp_path / rd
        d.mkdir()
        json.dump(_run(rd, D, off), open(d / "stations_forecast.json", "w"))
    scores = score_archive(tmp_path, D)
    summ = summarise(scores)
    assert summ["runs"] == 3 and summ["rows"] == len(scores)
    a = summ["gauges"]["asuncion"]
    assert "1" in a and "7" in a and a["1"]["n"] >= 1
    # the 0.5 m run lies outside its own ±0.3 band, the other two inside
    assert 0.5 < summ["overall"]["inside"] < 1.0
    assert summ["overall"]["mae"] > 0.2


def test_empty_archive(tmp_path):
    summ = summarise(score_archive(tmp_path / "none", _truth()))
    assert summ["runs"] == 0 and summ["overall"] is None
