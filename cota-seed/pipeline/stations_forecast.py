"""Carry every Asuncion run to the other gauges (fits.json from station_fit.py), with each gauge's tested error.
argv: stations_daily.csv runs.npz fits.json parana_outlook.json out.json"""
import json, sys, numpy as np, pandas as pd

st = pd.read_csv(sys.argv[1], index_col=0, parse_dates=True)
R = np.load(sys.argv[2]); H = R["H"].astype("float64"); tags = [t.split("|") for t in R["tags"]]
fits = json.load(open(sys.argv[3])); par = json.load(open(sys.argv[4]))
t0 = pd.Timestamp(str(R["start"])); n_runs, n_days = H.shape
dates = pd.date_range(t0, periods=n_days)
rng = np.random.default_rng(7)

NAMES = {"bahia-negra": "Bahía Negra", "fuerte-olimpo": "Fuerte Olimpo", "isla-margarita": "Isla Margarita", "vallemi": "Vallemí",
         "concepcion": "Concepción", "rosario": "Rosario", "asuncion": "Asunción", "ita-enramada": "Itá Enramada",
         "villeta": "Villeta", "alberdi": "Alberdi", "pilar": "Pilar", "humaita": "Humaitá"}
# DMH record high (and its date) from the official station table
RECORD = {"bahia-negra": (6.95, "1982-06-13"), "fuerte-olimpo": (9.60, "1988-06-09"), "isla-margarita": (7.70, "2018-03-12"),
          "vallemi": (8.56, "1982-06-24"), "concepcion": (8.66, "1992-05-20"), "rosario": (8.40, "2026-12-18"),
          "asuncion": (9.01, "1983-05-29"), "ita-enramada": (8.00, "2026-12-18"), "villeta": (8.94, "1983-05-30"),
          "alberdi": (10.14, "1992-06-10"), "pilar": (10.05, "1983-05-29"), "humaita": (7.74, "2019-06-07")}

# Asuncion: observed past + every run's future, so a gauge that lags Asuncion can look back
obsA = st["asuncion"].dropna()
def asu_path(h):
    """full daily Asuncion series for one run: observed up to t0, run after; held flat after the end"""
    return h

def asu_at(h, k):
    """Asuncion level k days after t0 in this run (k<0 uses the observed record)"""
    if k < 0:
        return float(obsA.get(t0 + pd.Timedelta(days=int(k)), obsA.iloc[0]))
    return h[min(k, n_days - 1)]

def parana_paths():
    """Paso de Patria (Parana) paths: rise to the INA-outlook crest, then fall; wide spread on purpose"""
    pp = st["paso-de-patria"].dropna(); p0 = float(pp.iloc[-1]); out = np.empty((n_runs, n_days))
    peak_d = (pd.Timestamp(par["corrientes_peak_date"]) - t0).days
    for r in range(n_runs):
        pk = p0 + rng.uniform(0.1, 0.6); pdays = max(1, peak_d + int(rng.integers(-4, 5)))
        fall = rng.uniform(0.02, 0.06); floor = rng.uniform(4.5, 6.8)
        t = np.arange(n_days)
        rise = p0 + (pk - p0) * np.clip(t / pdays, 0, 1)
        after = np.maximum(pk - fall * (t - pdays), floor)
        out[r] = np.where(t <= pdays, rise, after)
    return out
PP = parana_paths()

def err_sd(errors, k):
    xs = [0, 15, 30, 60, 90]; ys = [0.0] + [errors[str(x)] if errors.get(str(x)) is not None else np.nan for x in xs[1:]]
    ys = pd.Series(ys).ffill().values
    return float(np.interp(k, xs, ys))

def last_obs(g):
    s = st[g].dropna()
    return s.index[-1], float(s.iloc[-1])

out_paths = {"asuncion": H}
for g, f in fits.items():
    if g == "puerto-antequera": continue
    d_obs, h_obs = last_obs(g); k_obs = (d_obs - t0).days  # usually 0 or -1
    L = f["lag"]; P = np.empty_like(H)
    sd = np.array([err_sd(f["errors"], k) for k in range(n_days)])
    z = rng.standard_normal(n_runs)  # each run keeps its own misfit, grown with lead time
    for r in range(n_runs):
        h = H[r]
        A = np.array([asu_at(h, k + L) for k in range(k_obs, k_obs + n_days)])
        if f["method"] == "level":
            c = f["coef"]; base = c["one"] + c["A"] * A
            if "PP" in c: base = base + c["PP"] * PP[r]
            r0 = h_obs - base[0]
            path = base + r0 * np.exp(-np.arange(n_days) / 15.0)
        else:
            path = h_obs + f["beta"] * (A - A[0])
        P[r] = path + z[r] * sd
    out_paths[g] = P

SCEN = {"ALL": lambda s, a, p: True, "A": lambda s, a, p: s == "dry_break" and a == "normal", "B": lambda s, a, p: s == "wet" and a == "normal",
        "C": lambda s, a, p: s == "extreme", "D": lambda s, a, p: s != "extreme" and a == "wet_decay"}
masks = {k: np.array([fn(*t) for t in tags]) for k, fn in SCEN.items()}

daily, summary = [], []
order = ["bahia-negra", "fuerte-olimpo", "isla-margarita", "vallemi", "concepcion", "rosario", "asuncion", "ita-enramada", "villeta", "alberdi", "pilar", "humaita"]
for g in order:
    if g not in out_paths: continue
    P = out_paths[g]; rec, rec_d = RECORD[g]; d_obs, h_obs = last_obs(g)
    for sk, m in masks.items():
        Ps = P[m]
        q = np.percentile(Ps, [10, 50, 90], axis=0)
        for i in range(n_days):
            daily.append(dict(gauge=g, scenario=sk, date=str(dates[i].date()), p10=round(float(q[0, i]), 2), p50=round(float(q[1, i]), 2), p90=round(float(q[2, i]), 2)))
        pk = Ps.max(1); pday = Ps.argmax(1)
        f = fits.get(g, {})
        summary.append(dict(gauge=g, name=NAMES[g], scenario=sk, today=h_obs, today_date=str(d_obs.date()), record=rec, record_date=rec_d,
                            peak_p10=round(float(np.percentile(pk, 10)), 2), peak_p50=round(float(np.percentile(pk, 50)), 2), peak_p90=round(float(np.percentile(pk, 90)), 2),
                            crest_date_p50=str((t0 + pd.Timedelta(days=int(np.percentile(pday, 50)))).date()),
                            p_record=round(float((pk > rec).mean()), 3),
                            method=("model" if g == "asuncion" else f.get("method")), lag_days=(0 if g == "asuncion" else f.get("lag")),
                            test_err_30d=(None if g == "asuncion" else f["errors"].get("30")), test_err_90d=(None if g == "asuncion" else f["errors"].get("90"))))
json.dump(dict(start=str(t0.date()), daily=daily, summary=summary), open(sys.argv[5], "w"))
for s in summary:
    if s["scenario"] == "ALL":
        print(f'{s["name"]:15s} today {s["today"]:5.2f}  crest {s["peak_p10"]:5.2f} / {s["peak_p50"]:5.2f} / {s["peak_p90"]:5.2f}  ~{s["crest_date_p50"]}  record {s["record"]} P>{s["p_record"]:.0%}  ({s["method"]}, lag {s["lag_days"]})')
