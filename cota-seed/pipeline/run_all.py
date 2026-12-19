"""Daily pipeline for the Paraguay River flood pages. Pure computation: no network, no publishing.
  python3 -I run_all.py <monitor-rio public/data/history dir> <out dir> [extra_readings.json]
Inputs kept next to this file and refreshed by the daily run before calling it:
  rain_outlook.json, parana_outlook.json (forecasts), drivers.json (El Nino class, Pantanal class, official DMH bulletin)
Static inputs: fits.json (how each gauge follows Asuncion), datums.json (gauge zeros); standalone_template.html optional.
Writes:
  out/en/*.json   11 datasets of the English dashboard        out/es/*.json  11 datasets of the Spanish dashboard
  out/map/forecast.json  the flood map's data                   out/web/data.json  the standalone Spanish page's data
  out/summary.json  key numbers for the morning summary"""
import json, os, subprocess, sys, pandas as pd
here = os.path.dirname(os.path.abspath(__file__)); P = lambda *a: os.path.join(here, *a)
hist, out = sys.argv[1], sys.argv[2]; extra = sys.argv[3] if len(sys.argv) > 3 else None
for d in ("en", "es", "map", "web"): os.makedirs(os.path.join(out, d), exist_ok=True)
py = [sys.executable, "-I"]

# 1. gauge readings, one column per station
S = {}
for f in os.listdir(hist):
    if f.endswith(".json"):
        S[f[:-5]] = {x["date"]: x["level"] for x in json.load(open(os.path.join(hist, f)))["readings"]}
if extra and os.path.exists(extra):  # readings typed in from the DMH page when the mirror lags: {"asuncion": {"2026-12-19": 7.85}, ...}
    for st, rd in json.load(open(extra)).items(): S.setdefault(st, {}).update(rd)
D = pd.DataFrame({k: pd.Series({pd.Timestamp(d): v for d, v in r.items()}) for k, r in S.items()}).sort_index()
D = D.asfreq("D").interpolate(limit=4, limit_area="inside")
D.to_csv(P("stations_daily.csv"))

# 2. Asuncion ensemble
model = os.path.join(out, "_model.json")
subprocess.run(py + [P("flood_model2.py"), P("stations_daily.csv"), P("rain_outlook.json"), P("parana_outlook.json"), model, P("drivers.json")],
               check=True, stdout=subprocess.DEVNULL)
d = json.load(open(model)); runs = model.rsplit(".", 1)[0] + "_runs.npz"

# 3. English dashboard datasets
code = open(P("flood_model2.py")).read(); pipe = open(os.path.abspath(__file__)).read()
rain = json.load(open(P("rain_outlook.json"))); par = json.load(open(P("parana_outlook.json"))); drv = json.load(open(P("drivers.json")))
meta = [dict(label="flood_model2.py", value=code, type="code", lang="python"), dict(label="run_all.py", value=pipe, type="code", lang="python"),
        dict(label="Input", value="DMH daily gauge readings (meteorologia.gov.py, via github.com/zezzi01/monitor-rio) through " + d["calibration"]["run_date"]),
        dict(label="Rain outlook", value=rain["source"]), dict(label="Paraná outlook", value=par["source"]),
        dict(label="El Niño", value=f'{drv["enso"]["class"]}: {drv["enso"]["note"]}'), dict(label="Pantanal", value=f'{drv["pantanal"]["class"]}: {drv["pantanal"]["note"]}')]
for s in d["scenarios"]:
    for k in list(s):
        if isinstance(s[k], float): s[k] = round(s[k], 3)
c = d["calibration"]
calib = [dict(item="Recession rate fitted on 2014+2019 (m/day)", value=c["r_fit"]), dict(item="Inflow forcing now, raw m/day (last 7 days)", value=c["f_now"]),
         dict(item="Raw inflow, last 30 days (m)", value=c["raw_inflow_30d"]), dict(item="Crest with no more rain (m)", value=c["momentum_only_peak"]),
         dict(item="Days the upstream wave keeps arriving (min)", value=c["lag_range"][0]), dict(item="Days the upstream wave keeps arriving (max)", value=c["lag_range"][1]),
         dict(item="Model run date", value=c["run_date"])]
order = [("puerto-ladario-brasil", "Ladário (Brazil, Pantanal)"), ("puerto-murtinho-brasil", "Porto Murtinho (Brazil)"), ("bahia-negra", "Bahía Negra"),
         ("fuerte-olimpo", "Fuerte Olimpo"), ("vallemi", "Vallemí"), ("concepcion", "Concepción"), ("rosario", "Rosario"), ("asuncion", "Asunción"),
         ("villeta", "Villeta"), ("alberdi", "Alberdi"), ("pilar", "Pilar"), ("humaita", "Humaitá"), ("paso-de-patria", "Paso de Patria (Paraná)")]
raw = {k: pd.Series({pd.Timestamp(t): v for t, v in S[k].items()}).sort_index() for k, _ in order}
stations, upstream = [], []
for i, (k, name) in enumerate(order):
    s = raw[k].dropna(); prev = s.iloc[-2] if len(s) > 1 else None; sd = s.asfreq("D").interpolate(limit_area="inside")
    stations.append(dict(order=i + 1, station=name, date=str(s.index[-1].date()), today_m=float(s.iloc[-1]),
                         change_m=round(float(s.iloc[-1] - prev), 2) if prev is not None else None,
                         rise_3d_m=round(float(sd.iloc[-1] - sd.iloc[-4]), 2) if len(sd) > 3 else None))
    for t, v in raw[k].loc["2026-11-01":].items(): upstream.append(dict(date=str(t.date()), station=name, level_m=float(v)))
files = dict(scenarios=d["scenarios"], bands=d["bands"], exceedance=d["exceedance"], sensitivity=d["sensitivity"], validation=d["validation"],
             daily2026=d["inflow"], calibration=calib, routing=d["routing"], stations=stations, upstream=upstream, above75=d["above75"])
for name, rows in files.items():
    json.dump(dict(rows=rows, meta=meta), open(os.path.join(out, "en", name + ".json"), "w"), ensure_ascii=False)

# 4. Spanish dashboard datasets
subprocess.run(py + [P("es_data.py"), os.path.join(out, "en"), os.path.join(out, "es")], check=True, stdout=subprocess.DEVNULL)

# 5. every gauge + the flood map
fc = os.path.join(out, "_stations_fc.json")
subprocess.run(py + [P("stations_forecast.py"), P("stations_daily.csv"), runs, P("fits.json"), P("parana_outlook.json"), fc], check=True, stdout=subprocess.DEVNULL)
subprocess.run(py + [P("map_data.py"), P("stations_daily.csv"), fc, model, P("datums.json"), P("drivers.json"), os.path.join(out, "map", "forecast.json")],
               check=True, stdout=subprocess.DEVNULL)

# 6. standalone Spanish page: its data.json (and, if the template is here, the offline single-file copy)
data = {k: json.load(open(os.path.join(out, "es", k + ".json")))["rows"] for k in
        ["scenarios", "bands", "daily2026", "routing", "above75", "stations", "upstream", "calibration", "events", "track"]}
data["daily2026"] = [r for r in data["daily2026"] if r["date"] >= "2026-08-01"]
json.dump(data, open(os.path.join(out, "web", "data.json"), "w"), ensure_ascii=False, separators=(",", ":"))
if os.path.exists(P("standalone_template.html")):
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    tpl = open(P("standalone_template.html"), encoding="utf-8").read()
    open(os.path.join(out, "web", "crecida-rio-paraguay.html"), "w", encoding="utf-8").write(tpl.replace("__DATOS__", blob))

# 7. summary
F = json.load(open(fc)); a = d["scenarios"][0]
summ = dict(run_date=c["run_date"], asuncion=float(D["asuncion"].dropna().iloc[-1]), median_crest=a["peak_p50"], crest_p10=a["peak_p10"], crest_p90=a["peak_p90"],
            p_record=a["p_9_01"], crest_date=a["crest_date_p50"], below75_p50=a["below75_p50"], no_rain=c["momentum_only_peak"],
            drivers=d.get("drivers"), gauges=[dict(name=s["name"], today=s["today"], date=s["today_date"], crest=s["peak_p50"], crest_range=[s["peak_p10"], s["peak_p90"]],
                                                   crest_date=s["crest_date_p50"], record=s["record"]) for s in F["summary"] if s["scenario"] == "ALL"])
json.dump(summ, open(os.path.join(out, "summary.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps(summ, ensure_ascii=False))
