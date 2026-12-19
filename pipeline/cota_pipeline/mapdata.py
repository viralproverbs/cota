"""Data file for the flood map (port of cota-seed/pipeline/map_data.py): every gauge's daily forecast per
scenario (10/50/90 %), recent readings, and what the map needs to turn levels into flooded ground
(gauge zero, distance along the river)."""
from __future__ import annotations

import pandas as pd

from .gauges import GAUGES, OFFSET_DEM_MINUS_LOCAL


def build_map_forecast(st: pd.DataFrame, fc: dict, model: dict, drivers: dict, recent_days: int = 60) -> dict:
    start = fc["start"]; days = None
    by = {}
    for r in fc["daily"]:
        by.setdefault((r["gauge"], r["scenario"]), []).append(r)
    summ = {(s["gauge"], s["scenario"]): s for s in fc["summary"]}
    gauges = []
    for g, info in sorted(GAUGES.items(), key=lambda kv: -kv[1]["chainage"]):
        if info.get("map") is False or (g, "ALL") not in by: continue
        s0 = summ[(g, "ALL")]
        obs = st[g].dropna().loc[:start]
        recent = obs.iloc[-recent_days:]
        sc = {}
        for k in ["ALL", "A", "B", "C", "D"]:
            rows = sorted(by[(g, k)], key=lambda r: r["date"]); days = len(rows)
            s = summ[(g, k)]
            sc[k] = dict(p10=[r["p10"] for r in rows], p50=[r["p50"] for r in rows], p90=[r["p90"] for r in rows],
                         peak=[s["peak_p10"], s["peak_p50"], s["peak_p90"]], crest=s["crest_date_p50"], p_record=s["p_record"])
        gauges.append(dict(id=g, name=s0["name"], lat=info["lat"], lon=info["lon"], chainage=info["chainage"], zero=info["zero"],
                           zero_source=info["zero_source"], today=s0["today"], today_date=s0["today_date"],
                           record=s0["record"], record_date=s0["record_date"], short_record=bool(info.get("short_record")),
                           method=s0["method"], lag=s0["lag_days"], err30=s0["test_err_30d"], err90=s0["test_err_90d"],
                           recent=dict(start=str(recent.index[0].date()), v=[round(float(x), 2) for x in recent.values]), sc=sc))
    scen = [dict(id=s["id"], name=s["name"], weight=round(s["weight"], 3)) for s in model["scenarios"]]
    return dict(run_date=model["calibration"]["run_date"], start=start, days=days, scenarios=scen, gauges=gauges,
                offset=OFFSET_DEM_MINUS_LOCAL, drivers=drivers,
                asuncion=dict(no_rain_crest=model["calibration"]["momentum_only_peak"], no_rain_date=model["calibration"]["momentum_only_crest"]))
