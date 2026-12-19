"""Carry every Asunción run to the other gauges (port of cota-seed/pipeline/stations_forecast.py).

Each gauge follows Asunción by a fitted relationship (data/fits.json, from station_fit.py), started from the
gauge's own reading today, with each run keeping its own misfit grown with lead time by the fit's tested error.
Random draws happen in the seed's order: the Paraná paths first, then one normal per run per gauge in fits order.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .gauges import GAUGES, name_of, record_of

SCEN = {"ALL": lambda s, a, p: True, "A": lambda s, a, p: s == "dry_break" and a == "normal", "B": lambda s, a, p: s == "wet" and a == "normal",
        "C": lambda s, a, p: s == "extreme", "D": lambda s, a, p: s != "extreme" and a == "wet_decay"}
ORDER = ["bahia-negra", "fuerte-olimpo", "isla-margarita", "vallemi", "concepcion", "rosario", "asuncion", "ita-enramada", "villeta", "alberdi", "pilar", "humaita"]
SKIP = {"puerto-antequera"}


def err_sd(errors: dict, k: int) -> float:
    xs = [0, 15, 30, 60, 90]; ys = [0.0] + [errors[str(x)] if errors.get(str(x)) is not None else np.nan for x in xs[1:]]
    ys = pd.Series(ys).ffill().values
    return float(np.interp(k, xs, ys))


def run_stations(st: pd.DataFrame, H: np.ndarray, tags: list[str], start: pd.Timestamp, fits: dict, par: dict, seed: int = 7):
    """st: daily wide readings; H: Asunción runs (float32 precision, as saved by the seed); tags 's|a|p' per run."""
    H = np.asarray(H, dtype="float32").astype("float64")
    tags = [t.split("|") for t in tags]
    t0 = pd.Timestamp(start); n_runs, n_days = H.shape
    dates = pd.date_range(t0, periods=n_days)
    rng = np.random.default_rng(seed)
    obsA = st["asuncion"].dropna()

    def asu_at(h, k):
        """Asunción level k days after t0 in this run (k<0 uses the observed record)"""
        if k < 0:
            return float(obsA.get(t0 + pd.Timedelta(days=int(k)), obsA.iloc[0]))
        return h[min(k, n_days - 1)]

    def parana_paths():
        """Paso de Patria (Paraná) paths: rise to the INA-outlook crest, then fall; wide spread on purpose"""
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

    def last_obs(g):
        s = st[g].dropna()
        return s.index[-1], float(s.iloc[-1])

    out_paths = {"asuncion": H}
    for g, f in fits.items():
        if g in SKIP or g not in st: continue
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

    masks = {k: np.array([fn(*t) for t in tags]) for k, fn in SCEN.items()}
    daily, summary = [], []
    for g in ORDER:
        if g not in out_paths: continue
        P = out_paths[g]; rec, rec_d = record_of(g); d_obs, h_obs = last_obs(g)
        for sk, m in masks.items():
            Ps = P[m]
            q = np.percentile(Ps, [10, 50, 90], axis=0)
            for i in range(n_days):
                daily.append(dict(gauge=g, scenario=sk, date=str(dates[i].date()), p10=round(float(q[0, i]), 2), p50=round(float(q[1, i]), 2), p90=round(float(q[2, i]), 2)))
            pk = Ps.max(1); pday = Ps.argmax(1)
            f = fits.get(g, {})
            summary.append(dict(gauge=g, name=name_of(g), scenario=sk, today=h_obs, today_date=str(d_obs.date()), record=rec, record_date=rec_d,
                                peak_p10=round(float(np.percentile(pk, 10)), 2), peak_p50=round(float(np.percentile(pk, 50)), 2), peak_p90=round(float(np.percentile(pk, 90)), 2),
                                crest_date_p50=str((t0 + pd.Timedelta(days=int(np.percentile(pday, 50)))).date()),
                                p_record=round(float((pk > rec).mean()), 3),
                                method=("model" if g == "asuncion" else f.get("method")), lag_days=(0 if g == "asuncion" else f.get("lag")),
                                test_err_30d=(None if g == "asuncion" else f["errors"].get("30")), test_err_90d=(None if g == "asuncion" else f["errors"].get("90"))))
    return dict(start=str(t0.date()), daily=daily, summary=summary)
