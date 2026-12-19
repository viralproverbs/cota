"""Dashboard datasets in English and Spanish (port of run_all.py steps 3-4 and es_data.py).

Same numbers in both languages; only labels and notes differ. The curated history (events, official-forecast
track record) lives in data/events.json and data/track.json, bilingual.
"""
from __future__ import annotations

import json

import pandas as pd

from . import DATA_DIR
from .gauges import GAUGES
from .readings import best_per_day

STATION_ORDER = [("puerto-ladario-brasil", "Ladário (Brazil, Pantanal)", "Ladário (Brasil, Pantanal)"),
                 ("puerto-murtinho-brasil", "Porto Murtinho (Brazil)", "Porto Murtinho (Brasil)"),
                 ("bahia-negra", "Bahía Negra", "Bahía Negra"), ("fuerte-olimpo", "Fuerte Olimpo", "Fuerte Olimpo"),
                 ("vallemi", "Vallemí", "Vallemí"), ("concepcion", "Concepción", "Concepción"), ("rosario", "Rosario", "Rosario"),
                 ("asuncion", "Asunción", "Asunción"), ("villeta", "Villeta", "Villeta"), ("alberdi", "Alberdi", "Alberdi"),
                 ("pilar", "Pilar", "Pilar"), ("humaita", "Humaitá", "Humaitá"),
                 ("paso-de-patria", "Paso de Patria (Paraná)", "Paso de Patria (río Paraná)")]
SCEN_ES = {"ALL": "Todas las simulaciones", "A": "A · Pico rápido, alivio temprano", "B": "B · Verano lluvioso de El Niño (caso base)",
           "C": "C · Verano extremo", "D": "D · Doble pico (como 1982-83)"}


def _events(lang: str, asuncion_today: float) -> list[dict]:
    ev = json.load(open(DATA_DIR / "events.json", encoding="utf-8"))
    out = []
    for e in ev:
        row = {k: v for k, v in e.items() if not k.endswith("_en") and not k.endswith("_es")}
        for k in ("peak_when", "enso", "flood_type", "note"):
            row[k] = e.get(f"{k}_{lang}", e.get(k))
        if e.get("ongoing"):
            row["peak_m"] = asuncion_today
        out.append(row)
    return out


def _track(lang: str) -> list[dict]:
    tr = json.load(open(DATA_DIR / "track.json", encoding="utf-8"))
    out = []
    for t in tr:
        row = {k: v for k, v in t.items() if not k.endswith("_en") and not k.endswith("_es")}
        for k in ("issued", "target", "verdict", "note"):
            row[k] = t.get(f"{k}_{lang}", t.get(k))
        out.append(row)
    return out


def build_dashboards(raw_long: pd.DataFrame, D: pd.DataFrame, model: dict, rain: dict, par: dict, drv: dict, version: str) -> dict[str, dict[str, dict]]:
    """raw_long: readings as collected (station, date, level); D: the daily wide frame the model ran on.
    Returns {"en": {name: {rows, meta}}, "es": {...}}."""
    c = model["calibration"]
    meta_en = [dict(label="Model", value=f"cota-pipeline {version}, seed {c.get('seed')}, {c['n_runs']} runs"),
               dict(label="Input", value="DMH daily gauge readings (meteorologia.gov.py) through " + c["run_date"]),
               dict(label="Rain outlook", value=rain["source"]), dict(label="Paraná outlook", value=par["source"]),
               dict(label="El Niño", value=f'{drv["enso"]["class"]}: {drv["enso"]["note"]}'), dict(label="Pantanal", value=f'{drv["pantanal"]["class"]}: {drv["pantanal"]["note"]}')]
    meta_es = [dict(label="Modelo", value=f"cota-pipeline {version}, semilla {c.get('seed')}, {c['n_runs']} corridas"),
               dict(label="Datos", value="Lecturas diarias de la DMH (meteorologia.gov.py) hasta el " + c["run_date"]),
               dict(label="Pronóstico de lluvia", value=rain["source"]), dict(label="Pronóstico del Paraná", value=par["source"]),
               dict(label="El Niño", value=f'{drv["enso"]["class"]}: {drv["enso"]["note"]}'), dict(label="Pantanal", value=f'{drv["pantanal"]["class"]}: {drv["pantanal"]["note"]}')]
    for s in model["scenarios"]:
        for k in list(s):
            if isinstance(s[k], float): s[k] = round(s[k], 3)
    calib_en = [dict(item="Recession rate fitted on 2014+2019 (m/day)", value=c["r_fit"]), dict(item="Inflow forcing now, raw m/day (last 7 days)", value=c["f_now"]),
                dict(item="Raw inflow, last 30 days (m)", value=c["raw_inflow_30d"]), dict(item="Crest with no more rain (m)", value=c["momentum_only_peak"]),
                dict(item="Days the upstream wave keeps arriving (min)", value=c["lag_range"][0]), dict(item="Days the upstream wave keeps arriving (max)", value=c["lag_range"][1]),
                dict(item="Model run date", value=c["run_date"])]
    calib_es = [dict(item="Pico si no lloviera más (m)", value=c["momentum_only_peak"]), dict(item="Fecha de la corrida", value=c["run_date"])]

    raw_long = best_per_day(raw_long)  # several sources may hold the same day: keep the most trusted reading
    raw = {k: raw_long[raw_long.station == k].set_index("date")["level"].sort_index() for k, _, _ in STATION_ORDER if (raw_long.station == k).any()}
    stations_en, stations_es, upstream_en, upstream_es = [], [], [], []
    since = str((pd.Timestamp(c["run_date"]) - pd.DateOffset(days=47)).date())
    for i, (k, name_en, name_es) in enumerate(STATION_ORDER):
        if k not in raw: continue
        s = raw[k].dropna(); prev = s.iloc[-2] if len(s) > 1 else None; sd = s.asfreq("D").interpolate(limit_area="inside")
        row = dict(order=i + 1, date=str(s.index[-1].date()), today_m=float(s.iloc[-1]),
                   change_m=round(float(s.iloc[-1] - prev), 2) if prev is not None else None,
                   rise_3d_m=round(float(sd.iloc[-1] - sd.iloc[-4]), 2) if len(sd) > 3 else None)
        stations_en.append(dict(order=row["order"], station=name_en, **{k2: v for k2, v in row.items() if k2 != "order"}))
        stations_es.append(dict(order=row["order"], station=name_es, **{k2: v for k2, v in row.items() if k2 != "order"}))
        for t, v in raw[k].loc[since:].items():
            upstream_en.append(dict(date=str(t.date()), station=name_en, level_m=float(v)))
            upstream_es.append(dict(date=str(t.date()), station=name_es, level_m=float(v)))

    asu_today = next(r["today_m"] for r in stations_en if r["station"] == "Asunción")
    scen_es = [dict(r, name=SCEN_ES.get(r["id"], r["name"])) for r in model["scenarios"]]
    hist_meta_en = [dict(label="Sources", value="DMH, ANNP, MADES/BASE-IS, IDB, IMASUL, NOAA and the Paraguayan press; see each row's source column")]
    hist_meta_es = [dict(label="Fuentes", value="DMH, ANNP, MADES/BASE-IS, BID, IMASUL, NOAA y prensa paraguaya; ver la columna fuente de cada fila")]
    en = dict(scenarios=model["scenarios"], bands=model["bands"], exceedance=model["exceedance"], sensitivity=model["sensitivity"], validation=model["validation"],
              daily2026=model["inflow"], calibration=calib_en, routing=model["routing"], stations=stations_en, upstream=upstream_en, above75=model["above75"])
    es = dict(scenarios=scen_es, bands=model["bands"], exceedance=model["exceedance"], daily2026=model["inflow"], calibration=calib_es,
              routing=model["routing"], stations=stations_es, upstream=upstream_es, above75=model["above75"])
    out = {"en": {k: dict(rows=v, meta=meta_en) for k, v in en.items()}, "es": {k: dict(rows=v, meta=meta_es) for k, v in es.items()}}
    out["en"]["events"] = dict(rows=_events("en", asu_today), meta=hist_meta_en); out["es"]["events"] = dict(rows=_events("es", asu_today), meta=hist_meta_es)
    out["en"]["track"] = dict(rows=_track("en"), meta=hist_meta_en); out["es"]["track"] = dict(rows=_track("es"), meta=hist_meta_es)
    return out


def web_data(es: dict[str, dict], since: str) -> dict:
    """What the standalone Spanish page reads (data.json)."""
    data = {k: es[k]["rows"] for k in ["scenarios", "bands", "daily2026", "routing", "above75", "stations", "upstream", "calibration", "events", "track"]}
    data["daily2026"] = [r for r in data["daily2026"] if r["date"] >= since]
    return data
