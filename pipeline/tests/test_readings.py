import pandas as pd

from cota_pipeline.readings import best_per_day, load_hist_csv, to_daily_wide
from cota_pipeline import SEED_DIR


def test_manual_beats_dmh_beats_mirror():
    rows = pd.DataFrame([("asuncion", pd.Timestamp("2026-12-19"), 7.80, "mirror"),
                         ("asuncion", pd.Timestamp("2026-12-19"), 7.85, "dmh"),
                         ("asuncion", pd.Timestamp("2026-12-19"), 7.90, "manual")],
                        columns=["station", "date", "level", "source"])
    b = best_per_day(rows)
    assert len(b) == 1 and b.iloc[0].level == 7.90 and b.iloc[0].source == "manual"


def test_daily_wide_fills_short_gaps_only():
    rows = pd.DataFrame([("x", pd.Timestamp("2026-01-01"), 1.0, "dmh"), ("x", pd.Timestamp("2026-01-04"), 4.0, "dmh"),
                         ("x", pd.Timestamp("2026-01-20"), 5.0, "dmh")], columns=["station", "date", "level", "source"])
    w = to_daily_wide(rows)
    assert w.loc["2026-01-02", "x"] == 2.0 and w.loc["2026-01-03", "x"] == 3.0
    assert pd.isna(w.loc["2026-01-10", "x"])  # a 15-day gap stays open


def test_hist_windows_cover_the_seven_floods():
    h = load_hist_csv(SEED_DIR / "data" / "gauges" / "hist_windows.csv")
    years = sorted(h.date.dt.year.unique())
    for y in (1982, 1983, 1992, 1997, 1998, 2014, 2015, 2016, 2018, 2019):
        assert y in years
    assert h.station.nunique() == 12
