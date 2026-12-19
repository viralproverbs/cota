"""Paraguay River at Asunción: stage-balance scenario model (port of cota-seed/pipeline/flood_model2.py).

Daily stage balance:  h[t+1] = h[t] + D(h) * F_raw[t] - r * B(t)
  r     drainage rate fitted on the 2014 and 2019 recessions (checked on 2016)
  B(t)  backwater factor (< 1 while the Paraná is high at the confluence)
  D(h)  floodplain damping above 6.5 m, exp(-(h-6.5)/lam); lam bracketed by a 1982-83 replay
  F_raw inflow: water already in the river upstream (holds for `lag` days while upstream gauges still rise,
        then fades with `tau`) + rain episodes (forecast first, then random regimes) + a slow Pantanal pulse (Apr-Jul)

A second, purely statistical forecast (ridge regression on upstream gauge changes) gives a 1-14 day
cross-check with errors measured by rolling-origin testing.

The random draws happen in exactly the same order as the seed script, so with the same inputs, numpy
version and seed the ensemble is identical. Do not reorder calls to `rng` without updating the
regression test on purpose.
"""
from __future__ import annotations

import copy

import numpy as np
import pandas as pd

DEFAULT_SEED = 20261217
N_RUNS = 6000
R_FIT = 0.0509
R_RANGE = (0.034, 0.052)
LAM_RANGE = (1.4, 2.2)
THRESH = 7.5  # the level people ask about: when is the river back below it
LAM_C = 1.8
N_EPISODES_OBS = 5
A_MED = 7.64 / N_EPISODES_OBS  # fixed from the 18 Nov - 17 Dec 2026 calibration window

SUMMER0 = {"dry_break": dict(w=0.30, rate=0.8, size=0.55), "wet": dict(w=0.50, rate=1.6, size=0.75), "extreme": dict(w=0.20, rate=3.0, size=0.95)}
AUTUMN0 = {"normal": dict(w=0.60, rate=0.9, size=0.55), "wet_decay": dict(w=0.40, rate=2.0, size=0.85)}
PANTANAL0 = {"none": dict(w=0.60, amp=0.0), "partial": dict(w=0.32, amp=0.025), "recovery": dict(w=0.08, amp=0.06)}
# Odds of each kind of season follow two slow drivers set each day in drivers.json: El Niño strength (NOAA CPC)
# and the Pantanal's state (Ladário gauge). A judgement table, fixed so a daily run can only move between rows.
ENSO_W = {"very_strong": ((0.30, 0.50, 0.20), (0.60, 0.40)), "strong": ((0.35, 0.50, 0.15), (0.65, 0.35)),
          "moderate_or_weak": ((0.40, 0.48, 0.12), (0.70, 0.30)), "neutral_or_la_nina": ((0.50, 0.42, 0.08), (0.80, 0.20))}
PANT_W = {"low": (0.60, 0.32, 0.08), "rising": (0.40, 0.45, 0.15), "high": (0.20, 0.50, 0.30)}

SCENARIOS = {
    "A": ("Fast crest, early relief", lambda s, a, p: s == "dry_break" and a == "normal"),
    "B": ("Wet El Niño summer (base case)", lambda s, a, p: s == "wet" and a == "normal"),
    "C": ("Extreme summer", lambda s, a, p: s == "extreme"),
    "D": ("Double crest (1982-83 path)", lambda s, a, p: s != "extreme" and a == "wet_decay"),
}


def season_year(t: pd.Timestamp) -> int:
    """The flood season is named after the year its autumn falls in: Dec 2026 -> 2027."""
    return t.year + 1 if t.month >= 9 else t.year


def damp(h, lam):
    return np.where(h > 6.5, np.exp(-(h - 6.5) / lam), 1.0)


def kernel(scale, n=40):
    t = np.arange(n) + 0.5
    k = t * np.exp(-t / scale)
    return k / k.sum()


def run_asuncion(st: pd.DataFrame, rain_cfg: dict, par_cfg: dict, drivers: dict | None = None,
                 n_runs: int = N_RUNS, seed: int = DEFAULT_SEED, end: str | None = None):
    """Run the ensemble. Returns (result dict, H runs array [n_runs, n_days], tags list, start date)."""
    rng = np.random.default_rng(seed)
    st = st.sort_index()
    obs = st["asuncion"].dropna()
    H0_DATE = obs.index[-1]
    SY = season_year(H0_DATE)
    END = pd.Timestamp(end) if end else pd.Timestamp(f"{SY}-08-31")
    DATES = pd.date_range(H0_DATE, END)
    N_DAYS = len(DATES)

    dh = obs.diff()
    f_raw_obs = (dh + R_FIT) / damp(obs.shift(1).values, LAM_C)
    F_NOW = float(f_raw_obs.iloc[-7:].mean())
    RAW_30D = float(f_raw_obs.iloc[-30:].sum())

    # upstream state: how long the wave already in the river keeps arriving
    up = st[["vallemi", "concepcion", "rosario"]].ffill()
    up_rise = {k: float(up[k].diff().iloc[-3:].mean()) for k in up}
    still_rising = sum(v > 0.05 for v in up_rise.values())
    LAG_RANGE = (5, 11) if still_rising >= 2 else ((3, 7) if still_rising == 1 else (1, 4))

    SUMMER = copy.deepcopy(SUMMER0); AUTUMN = copy.deepcopy(AUTUMN0); PANTANAL = copy.deepcopy(PANTANAL0)
    drivers = drivers or {}
    if drivers:
        sw, aw = ENSO_W[drivers["enso"]["class"]]
        for k, w in zip(SUMMER, sw): SUMMER[k]["w"] = w
        for k, w in zip(AUTUMN, aw): AUTUMN[k]["w"] = w
        for k, w in zip(PANTANAL, PANT_W[drivers["pantanal"]["class"]]): PANTANAL[k]["w"] = w

    def pick(d):
        keys = list(d); w = np.array([d[k]["w"] for k in keys]); w = w / w.sum()
        return keys[rng.choice(len(keys), p=w)]

    def backwater(D, mult):
        """1 = no effect; `mult` while the Paraná is high, recovering linearly afterwards."""
        b = np.ones(len(D))
        until = pd.Timestamp(par_cfg["backwater"]["until"]); rec = pd.Timestamp(par_cfg["backwater"]["recover_by"])
        for i, d in enumerate(D):
            if d <= until: b[i] = mult
            elif d <= rec: b[i] = mult + (1 - mult) * (d - until).days / max(1, (rec - until).days)
        return b

    def simulate(h0, start, stop, s, a, p, params, forecast=True, use_backwater=True):
        D = pd.date_range(start, stop); n = len(D); t = np.arange(n + 60)
        F = np.where(t < params["lag"], params["f0"], params["f0"] * np.exp(-(t - params["lag"]) / params["tau"]))
        ker = kernel(params["kscale"]); eps = []
        floors = rain_cfg.get("rate_floor", []) if forecast else []
        if forecast:
            for e in rain_cfg.get("events", []):
                i = (pd.Timestamp(e["date"]) - D[0]).days
                if 0 <= i < n: eps.append((i, rng.uniform(*e["size"])))
        first_free = 3 if forecast else 10
        for i in range(first_free, n):
            d = D[i]; m = d.month
            if m in (12, 1, 2, 3): rate = SUMMER[s]["rate"] * (0.7 if m == 1 else 1.0); size = SUMMER[s]["size"]
            elif m in (4, 5, 6): rate = AUTUMN[a]["rate"]; size = AUTUMN[a]["size"]
            else: rate = 0.4; size = 0.4
            for fl in floors:
                if pd.Timestamp(fl["start"]) <= d <= pd.Timestamp(fl["end"]):
                    if fl["rate"] > rate: rate = fl["rate"]; size = max(size, fl["size"])
            for cp in (rain_cfg.get("rate_cap", []) if forecast else []):
                if pd.Timestamp(cp["start"]) <= d <= pd.Timestamp(cp["end"]):
                    rate = min(rate, cp["rate"])
            if rng.random() < rate / 30.0: eps.append((i, size))
        for i, size in eps:
            A = A_MED * size * rng.lognormal(0, 0.45)
            seg = F[i:i + len(ker)]; F[i:i + len(ker)] = seg + A * ker[: len(seg)]
        amp = PANTANAL[p]["amp"]
        if amp:
            y = D[-1].year
            d0 = (pd.Timestamp(f"{y}-04-01") - D[0]).days; d1 = (pd.Timestamp(f"{y}-08-15") - D[0]).days
            for i in range(max(d0, 0), min(d1, n)): F[i] += amp * 0.5 * (1 - np.cos(2 * np.pi * (i - d0) / (d1 - d0)))
        B = backwater(D, params["bw"]) if use_backwater else np.ones(n)
        h = np.empty(n); h[0] = h0
        for i in range(1, n):
            h[i] = max(h[i - 1] + damp(np.array([h[i - 1]]), params["lam"])[0] * F[i] - params["r"] * B[i], -1.5)
        return pd.Series(h, D)

    def sample_params(f0=None):
        return dict(r=rng.uniform(*R_RANGE), lam=rng.uniform(*LAM_RANGE), lag=int(rng.integers(LAG_RANGE[0], LAG_RANGE[1] + 1)),
                    tau=rng.uniform(6, 12), f0=(F_NOW if f0 is None else f0) * rng.uniform(0.85, 1.1),
                    kscale=rng.uniform(2.5, 4.5), bw=rng.uniform(*par_cfg["backwater"]["mult_range"]))

    def run_one(summer=None, autumn=None, pantanal=None, params=None):
        s = summer or pick(SUMMER); a = autumn or pick(AUTUMN); p = pantanal or pick(PANTANAL)
        params = params or sample_params()
        return simulate(obs.iloc[-1], H0_DATE, END, s, a, p, params).values, (s, a, p)

    # ---------- validation on past floods (drawn before the ensemble, as in the seed) ----------
    validation = []
    res = []
    for _ in range(400):
        lam = rng.uniform(*LAM_RANGE); f0 = (0.07 + R_FIT * 0.85) / damp(np.array([7.05]), lam)[0]
        pr = sample_params(f0); pr["lam"] = lam; pr["lag"] = int(rng.integers(3, 9))
        h = simulate(7.25, "2015-12-19", "2016-03-18", "dry_break", "normal", "none", pr, forecast=False, use_backwater=False)
        res.append([h.max(), h["2016-01-22"], h["2016-03-18"]])
    res = np.median(np.array(res), 0)
    validation += [dict(test="2015-16 hindcast", quantity="Crest (obs 31-12-2015)", observed=7.88, modelled=round(float(res[0]), 2)),
                   dict(test="2015-16 hindcast", quantity="Level 22-01-2016", observed=7.01, modelled=round(float(res[1]), 2)),
                   dict(test="2015-16 hindcast", quantity="Level 18-03-2016", observed=6.49, modelled=round(float(res[2]), 2))]
    res = []
    for _ in range(400):
        pr = sample_params(0.06); pr["r"] = 0.034; pr["lag"] = 3
        res.append(simulate(6.69, "1982-12-01", "1983-08-31", "wet", "wet_decay", "recovery", pr, forecast=False, use_backwater=False).max())
    validation.append(dict(test="1982-83 anchor", quantity="Season crest (obs 9.01, 29-05-1983)", observed=9.01, modelled=round(float(np.median(res)), 2)))
    validation.append(dict(test="Recession holdout", quantity="2016 level after 20 days of fall, r fitted on 2014+2019", observed=7.01, modelled=round(7.86 - R_FIT * 20, 2)))

    # ---------- ensemble ----------
    runs, tags = [], []
    for _ in range(n_runs):
        h, tag = run_one(); runs.append(h); tags.append(tag)
    H = np.array(runs)

    mar31 = (pd.Timestamp(f"{SY}-03-31") - H0_DATE).days; apr1 = (pd.Timestamp(f"{SY}-04-01") - H0_DATE).days

    def below_day(h):
        """First day after the summer crest (Dec-Mar) when the level is under THRESH; None if not by the end."""
        c = int(np.argmax(h[: mar31 + 1]))
        if h[c] < THRESH: return 0
        idx = np.nonzero(h[c:] < THRESH)[0]
        return c + int(idx[0]) if len(idx) else None

    def date_of(i): return str((H0_DATE + pd.Timedelta(days=int(i))).date())
    end_label = f"after {END.day} {END.strftime('%b %Y')}"

    def stats(Hs):
        pk = Hs.max(1); pk_a = Hs[:, apr1:].max(1); pkday = Hs.argmax(1)
        bd = [below_day(h) for h in Hs]
        never = float(np.mean([b is None for b in bd]))
        allb = np.array([b if b is not None else N_DAYS + 999 for b in bd])

        def pct(q):
            v = np.percentile(allb, q); return date_of(v) if v < N_DAYS else end_label
        back_above = float(np.mean([b is not None and b > 0 and (h[b:] >= THRESH).any() for b, h in zip(bd, Hs)]))
        at = lambda d: float(np.percentile(Hs[:, (pd.Timestamp(d) - H0_DATE).days], 50))
        return dict(n=int(len(Hs)), peak_p10=float(np.percentile(pk, 10)), peak_p50=float(np.percentile(pk, 50)), peak_p90=float(np.percentile(pk, 90)),
                    summer_peak_p50=float(np.percentile(Hs[:, :mar31 + 1].max(1), 50)),
                    autumn_peak_p50=float(np.percentile(pk_a, 50)), autumn_peak_p90=float(np.percentile(pk_a, 90)),
                    crest_date_p50=str((H0_DATE + pd.Timedelta(days=int(np.percentile(pkday, 50)))).date()),
                    p_8_0=float((pk >= 8.0).mean()), p_8_5=float((pk >= 8.5).mean()), p_9_01=float((pk > 9.01).mean()),
                    days_above_7_p50=float(np.percentile((Hs >= 7.0).sum(1), 50)), days_above_8_p50=float(np.percentile((Hs >= 8.0).sum(1), 50)),
                    level_mar1_p50=at(f"{SY}-03-01"), level_jun1_p50=at(f"{SY}-06-01"), p_second_crest_7=float((pk_a >= 7.0).mean()),
                    below75_p10=pct(10), below75_p50=pct(50), below75_p90=pct(90), p_not_below75_by_end=never, p_back_above75=back_above,
                    days_above75_p50=float(np.percentile((Hs >= THRESH).sum(1), 50)))

    out_scen, band_rows = [], []
    for key, (name, fn) in [("ALL", ("All runs, probability-weighted", lambda *a: True))] + list(SCENARIOS.items()):
        m = np.array([fn(*t) for t in tags]); Hs = H[m]
        stt = stats(Hs); stt.update(id=key, name=name, weight=float(m.mean())); out_scen.append(stt)
        for i in range(N_DAYS):
            if i > 30 and i % 2: continue  # daily for the first month, then every 2 days
            band_rows.append(dict(scenario=key, date=str(DATES[i].date()), p10=round(float(np.percentile(Hs[:, i], 10)), 2),
                                  p50=round(float(np.percentile(Hs[:, i], 50)), 2), p90=round(float(np.percentile(Hs[:, i], 90)), 2)))
    above_rows = []
    for key, (name, fn) in [("ALL", ("All runs", lambda *a: True))] + list(SCENARIOS.items()):
        m = np.array([fn(*t) for t in tags]); Hs = H[m]
        for i in range(0, N_DAYS, 2):
            above_rows.append(dict(scenario=key, date=str(DATES[i].date()), p_above=round(float((Hs[:, i] >= THRESH).mean()), 3)))
    pk = H.max(1)
    exc = [dict(level=round(float(L), 2), p_exceed=round(float((pk >= L).mean()), 3)) for L in np.arange(7.5, 10.51, 0.1)]

    central = dict(r=0.043, lam=1.8, lag=int(np.mean(LAG_RANGE)), tau=9.0, f0=F_NOW, kscale=3.5, bw=float(np.mean(par_cfg["backwater"]["mult_range"])))

    def det_peak(params, reps=300):
        return float(np.median([run_one("wet", "normal", "none", params)[0].max() for _ in range(reps)]))
    sens = []; base = det_peak(central)
    for k, lo, hi in [("r", 0.034, 0.052), ("lam", 1.4, 2.2), ("lag", LAG_RANGE[0], LAG_RANGE[1]), ("tau", 6.0, 12.0), ("f0", F_NOW * 0.85, F_NOW * 1.1),
                      ("bw", par_cfg["backwater"]["mult_range"][0], 1.0)]:
        pl = dict(central); pl[k] = lo; ph = dict(central); ph[k] = hi
        sens.append(dict(parameter=k, low_value=round(lo, 3), high_value=round(hi, 3), peak_at_low=round(det_peak(pl), 2), peak_at_high=round(det_peak(ph), 2), base_peak=round(base, 2)))

    # no-more-rain crest (forecast storms removed, no random rain)
    def momentum_only(params):
        t = np.arange(N_DAYS); F = np.where(t < params["lag"], params["f0"], params["f0"] * np.exp(-(t - params["lag"]) / params["tau"]))
        B = backwater(DATES, params["bw"]); h = np.empty(N_DAYS); h[0] = obs.iloc[-1]
        for i in range(1, N_DAYS): h[i] = h[i - 1] + damp(np.array([h[i - 1]]), params["lam"])[0] * F[i] - params["r"] * B[i]
        return h
    mo = momentum_only(central)

    routing = routing_forecast(st, obs, H0_DATE)

    obs_rows = [dict(date=str(k.date()), level_m=float(v), daily_change_m=None if pd.isna(dh.loc[k]) else round(float(dh.loc[k]), 2),
                     inferred_inflow=None if pd.isna(f_raw_obs.loc[k]) else round(float(f_raw_obs.loc[k]), 3)) for k, v in obs.items()]
    result = dict(
        validation=validation, scenarios=out_scen, bands=band_rows, exceedance=exc, sensitivity=sens, routing=routing, inflow=obs_rows, above75=above_rows,
        calibration=dict(r_fit=R_FIT, f_now=round(F_NOW, 3), raw_inflow_30d=round(RAW_30D, 2), episode_size_median=round(A_MED, 3),
                         momentum_only_peak=round(float(mo.max()), 2), momentum_only_crest=str((H0_DATE + pd.Timedelta(days=int(mo.argmax()))).date()),
                         lag_range=list(LAG_RANGE), upstream_rise=up_rise, backwater_range=par_cfg["backwater"]["mult_range"], n_runs=n_runs,
                         run_date=str(H0_DATE.date()), seed=seed, end=str(END.date())),
        drivers=dict(enso=drivers.get("enso", {}).get("class"), pantanal=drivers.get("pantanal", {}).get("class"),
                     summer_w={k: v["w"] for k, v in SUMMER.items()}, autumn_w={k: v["w"] for k, v in AUTUMN.items()},
                     pantanal_w={k: v["w"] for k, v in PANTANAL.items()}))
    return result, H, ["|".join(t) for t in tags], H0_DATE


def routing_forecast(st: pd.DataFrame, obs: pd.Series, H0_DATE: pd.Timestamp, since: str | None = None, test_from: str | None = None):
    """Statistical 1-14 day forecast from upstream gauge changes (ridge regression), with rolling-origin test errors.

    The seed trained from 2026-07-15 and tested from 2026-10-15. For later seasons the windows move with the
    run date: train from the start of the current rise (default: 5 months back), test over the last 2 months.
    """
    since = since or (str((H0_DATE - pd.DateOffset(months=5)).date()) if H0_DATE > pd.Timestamp("2027-01-31") else "2026-07-15")
    test_from = test_from or (str((H0_DATE - pd.DateOffset(months=2)).date()) if H0_DATE > pd.Timestamp("2027-01-31") else "2026-10-15")
    d = st.loc[since:, ["asuncion", "concepcion", "vallemi", "fuerte-olimpo", "paso-de-patria"]].interpolate(limit=5)
    d.columns = ["A", "C", "V", "F", "PP"]
    X = pd.DataFrame(index=d.index)
    X["dA1"] = d.A.diff(1); X["dA3"] = d.A.diff(3); X["dC1"] = d.C.diff(1); X["dC3"] = d.C.diff(3)
    X["dV3"] = d.V.diff(3); X["dF3"] = d.F.diff(3); X["gCA"] = d.C - d.A; X["dPP3"] = d.PP.diff(3)
    routing = []
    for h in range(1, 15):
        y = d.A.shift(-h) - d.A
        M = pd.concat([X, y.rename("y")], axis=1).dropna()
        errs = []
        for t0 in M.index[M.index >= test_from]:
            tr = M[M.index < t0 - pd.Timedelta(days=h)]
            if len(tr) < 40: continue
            A_ = np.c_[np.ones(len(tr)), tr.drop(columns="y").values]
            w = np.linalg.solve(A_.T @ A_ + np.eye(A_.shape[1]), A_.T @ tr.y.values)
            errs.append(np.r_[1, M.loc[t0].drop("y").values] @ w - M.loc[t0, "y"])
        A_ = np.c_[np.ones(len(M)), M.drop(columns="y").values]
        w = np.linalg.solve(A_.T @ A_ + np.eye(A_.shape[1]), A_.T @ M.y.values)
        xn = X.iloc[-1]
        if xn.isna().any(): xn = X.ffill().iloc[-1]
        rise = float(np.r_[1, xn.values] @ w); rmse = float(np.sqrt(np.mean(np.square(errs)))) if errs else None
        lvl = float(obs.iloc[-1] + rise)
        routing.append(dict(date=str((H0_DATE + pd.Timedelta(days=h)).date()), horizon_days=h, level_m=round(lvl, 2),
                            low_m=round(lvl - 1.28 * rmse, 2) if rmse else None, high_m=round(lvl + 1.28 * rmse, 2) if rmse else None,
                            test_rmse_m=round(rmse, 3) if rmse else None, test_bias_m=round(float(np.mean(errs)), 3) if errs else None, n_tests=len(errs)))
    return routing
