"""Data file for the flood map: every gauge's daily forecast per scenario (10/50/90 %), recent readings, and
what the map needs to turn levels into flooded ground (gauge zero, distance along the river).
argv: stations_daily.csv stations_fc.json model.json datums.json drivers.json out.json"""
import json, sys, pandas as pd

st = pd.read_csv(sys.argv[1], index_col=0, parse_dates=True)
fc = json.load(open(sys.argv[2])); model = json.load(open(sys.argv[3])); dat = json.load(open(sys.argv[4]))
drv = json.load(open(sys.argv[5]))
COORD = {"bahia-negra": (-20.229764, -58.167569), "fuerte-olimpo": (-21.043411, -57.869614), "isla-margarita": (-21.691728, -57.893181),
         "vallemi": (-22.158211, -57.958864), "concepcion": (-23.407464, -57.454594), "rosario": (-24.448525, -57.146),
         "asuncion": (-25.275981, -57.640603), "villeta": (-25.505678, -57.575511), "alberdi": (-26.182961, -58.138256),
         "pilar": (-26.869061, -58.328864), "humaita": (-27.07, -58.50222)}
SHORT_RECORD = {"isla-margarita": "2015", "humaita": "2019", "rosario": None}
start = fc["start"]; days = None
by = {}
for r in fc["daily"]:
    by.setdefault((r["gauge"], r["scenario"]), []).append(r)
summ = {(s["gauge"], s["scenario"]): s for s in fc["summary"]}
gauges = []
for g, info in sorted(dat["gauges"].items(), key=lambda kv: -kv[1]["chainage"]):
    if (g, "ALL") not in by: continue
    s0 = summ[(g, "ALL")]
    obs = st[g].dropna().loc[:start]
    recent = obs.iloc[-60:]
    sc = {}
    for k in ["ALL", "A", "B", "C", "D"]:
        rows = sorted(by[(g, k)], key=lambda r: r["date"]); days = len(rows)
        s = summ[(g, k)]
        sc[k] = dict(p10=[r["p10"] for r in rows], p50=[r["p50"] for r in rows], p90=[r["p90"] for r in rows],
                     peak=[s["peak_p10"], s["peak_p50"], s["peak_p90"]], crest=s["crest_date_p50"], p_record=s["p_record"])
    gauges.append(dict(id=g, name=s0["name"], lat=COORD[g][0], lon=COORD[g][1], chainage=info["chainage"], zero=info["zero"],
                       zero_source=info["source"], today=s0["today"], today_date=s0["today_date"],
                       record=s0["record"], record_date=s0["record_date"], method=s0["method"], lag=s0["lag_days"],
                       err30=s0["test_err_30d"], err90=s0["test_err_90d"],
                       recent=dict(start=str(recent.index[0].date()), v=[round(float(x), 2) for x in recent.values]), sc=sc))
scen = [dict(id=s["id"], name=s["name"], weight=round(s["weight"], 3)) for s in model["scenarios"]]
out = dict(run_date=model["calibration"]["run_date"], start=start, days=days, scenarios=scen, gauges=gauges,
           offset=dat["offset_dem_minus_local"], drivers=drv,
           asuncion=dict(no_rain_crest=model["calibration"]["momentum_only_peak"], no_rain_date=model["calibration"]["momentum_only_crest"]))
json.dump(out, open(sys.argv[6], "w"), ensure_ascii=False, separators=(",", ":"))
print("gauges", len(gauges), "days", days)
