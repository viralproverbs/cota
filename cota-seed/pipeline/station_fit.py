"""How each gauge follows Asuncion, fitted on past floods (1983, 1992, 1998, 2014, 2016, 2018, 2019) and 2026.

Two ways to carry an Asuncion forecast to another gauge, both started from that gauge's own reading today:
  level : h_g(t) = a + b*h_A(t+L) [+ c*h_PP(t)], with today's misfit fading over T days
  change: h_g(t) = h_g(t0) + beta*(h_A(t+L) - h_A(t0+L))
Each is tested by leave-one-flood-out: start on many days of a flood season the fit never saw, feed the
TRUE Asuncion path, and measure the error 15, 30, 60 and 90 days later. The better one per gauge is kept,
with its errors, which also set the width of that gauge's forecast band.
argv: stations_daily.csv hist_windows.csv out.json"""
import json, sys, numpy as np, pandas as pd

GAUGES = ["bahia-negra", "fuerte-olimpo", "isla-margarita", "vallemi", "concepcion", "puerto-antequera", "rosario",
          "ita-enramada", "villeta", "alberdi", "pilar", "humaita"]
PP_OK = {"humaita"}          # reach where the Parana matters and the record overlaps Paso de Patria
HORIZONS = [15, 30, 60, 90]
T_FADE = 15.0

def load(daily_csv, hist_csv):
    d = pd.read_csv(daily_csv, index_col=0, parse_dates=True)
    h = pd.read_csv(hist_csv, parse_dates=["date"]).pivot_table(index="date", columns="station", values="level")
    allc = sorted(set(d.columns) | set(h.columns))
    m = pd.concat([h.reindex(columns=allc), d.reindex(columns=allc)]).sort_index()
    m = m[~m.index.duplicated(keep="last")]
    return m.asfreq("D").interpolate(limit=4, limit_area="inside")

def season(t):
    return str(t.year + (1 if t.month >= 10 else 0))

def lagged(M, L):
    return M["asuncion"].shift(-L)

def fit_level(M, g, L, pp, rows):
    X = pd.DataFrame({"one": 1.0, "A": lagged(M, L)}, index=M.index)
    if pp: X["PP"] = M["paso-de-patria"]
    Z = pd.concat([X, M[g].rename("y")], axis=1).loc[rows].dropna()
    if len(Z) < 60: return None
    w = np.sqrt(np.where(Z["A"] > 5, 3.0, 1.0))
    c = np.linalg.lstsq(Z.drop(columns="y").values * w[:, None], Z["y"].values * w, rcond=None)[0]
    return dict(zip(Z.drop(columns="y").columns, c))

def fit_change(M, g, L, rows, k=20):
    dA = lagged(M, L).diff(k); dg = M[g].diff(k)
    Z = pd.concat([dA.rename("x"), dg.rename("y")], axis=1).loc[rows].dropna()
    if len(Z) < 60: return None
    return float((Z.x * Z.y).sum() / (Z.x * Z.x).sum())

def predict_level(M, g, L, coef, t0, k):
    A = lagged(M, L); pp = M.get("paso-de-patria")
    def f(t):
        v = coef["one"] + coef["A"] * A.get(t, np.nan)
        if "PP" in coef: v += coef["PP"] * pp.get(t, np.nan)
        return v
    t1 = t0 + pd.Timedelta(days=k)
    r0 = M[g].get(t0, np.nan) - f(t0)
    return f(t1) + r0 * np.exp(-k / T_FADE)

def predict_change(M, g, L, beta, t0, k):
    A = lagged(M, L); t1 = t0 + pd.Timedelta(days=k)
    return M[g].get(t0, np.nan) + beta * (A.get(t1, np.nan) - A.get(t0, np.nan))

def evaluate(M, g, L, pp):
    sea = M.index.map(season); res = {"level": {k: [] for k in HORIZONS}, "change": {k: [] for k in HORIZONS}}
    for s in sorted(set(sea[M[g].notna()])):
        test = M.index[(sea == s) & M[g].notna() & M["asuncion"].notna()]
        train = M.index[sea != s]
        if len(test) < 40: continue
        cl = fit_level(M, g, L, pp, train); cb = fit_change(M, g, L, train)
        if cl is None or cb is None: continue
        for t0 in test[::5]:
            for k in HORIZONS:
                t1 = t0 + pd.Timedelta(days=k); obs = M[g].get(t1, np.nan)
                if not np.isfinite(obs): continue
                pl = predict_level(M, g, L, cl, t0, k); pc = predict_change(M, g, L, cb, t0, k)
                if np.isfinite(pl): res["level"][k].append(pl - obs)
                if np.isfinite(pc): res["change"][k].append(pc - obs)
    out = {}
    for m in res:
        out[m] = {k: (float(np.sqrt(np.mean(np.square(v)))) if len(v) >= 20 else None) for k, v in res[m].items()}
        out[m]["n"] = len(res[m][30])
    return out

def score(e):
    v = [e[k] for k in (30, 60, 90) if e.get(k) is not None]
    return np.mean(v) if v else np.inf

def main():
    M = load(sys.argv[1], sys.argv[2]); out = {}
    for g in GAUGES:
        if g not in M: continue
        best = None
        for L in range(-10, 16):
            for pp in ([False, True] if g in PP_OK else [False]):
                ev = evaluate(M, g, L, pp)
                for m in ("level", "change"):
                    sc = score(ev[m])
                    if best is None or sc < best["score"]:
                        best = dict(method=m, lag=L, pp=pp, score=float(sc), errors={str(k): ev[m][k] for k in HORIZONS}, n_tests=ev[m]["n"])
        if best is None or not np.isfinite(best["score"]):
            print(g, "no fit"); continue
        allrows = M.index
        best["coef"] = fit_level(M, g, best["lag"], best["pp"], allrows)
        best["beta"] = fit_change(M, g, best["lag"], allrows)
        best["seasons"] = sorted(set(M.index[M[g].notna()].map(season)))
        out[g] = best
        print(g, best["method"], "lag", best["lag"], "pp", best["pp"], "err 15/30/60/90:",
              [None if v is None else round(v, 2) for v in best["errors"].values()], "tests", best["n_tests"], best["seasons"], flush=True)
    json.dump(out, open(sys.argv[3], "w"), indent=1)

if __name__ == "__main__":
    main()
