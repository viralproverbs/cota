"""Adjust the model's inputs from the admin form (the `Model inputs` GitHub workflow) without touching anything else.

  python -m cota_pipeline.inputs --enso-class strong --pantanal-class rising
  python -m cota_pipeline.inputs --rain-class heavy --rain-note "DMH: tormentas 19-21 dic, 80-150 mm"
  python -m cota_pipeline.inputs --parana-corrientes-m 8.3 --parana-note "INA 16 dic: Corrientes 8,13 m el 29 dic"
  python -m cota_pipeline.inputs --extra-readings "asuncion=2026-12-19=7.85;pilar=2026-12-19=7.80"

Only the fields given are changed; every other key in the JSON files is kept as it is. Each file touched gets
`issued` stamped with today's date (or --date). Values are validated against the ranges the model accepts
(the ENSO and Pantanal classes come from asuncion.py, so a typo cannot reach the model).

What the simple classes mean for rain_outlook.json (entries that start today or later are replaced):
  none       rate_cap 0.3 for the next 7 days (dry week)
  light      rate_cap 0.7 for the next 7 days
  moderate   climatology, no entry
  heavy      a storm event tomorrow (size 0.25-0.7) and rate_floor 1.5 for the next 7 days
For parana_outlook.json a Corrientes peak sets the backwater: >= 8 m -> mult 0.6-0.9 (strong backing up),
7-8 m -> 0.75-0.95, below 7 m -> 0.9-1.0; `until` = peak + 30 days, `recover_by` = peak + 90 days.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

from . import INPUTS_DIR
from .asuncion import ENSO_W, PANT_W

RAIN_CLASSES = ("none", "light", "moderate", "heavy")
STATION_RE = re.compile(r"^[a-z0-9-]{3,40}$")


def _load(path: Path) -> dict:
    return json.load(open(path, encoding="utf-8")) if path.exists() else {}


def _save(path: Path, obj: dict) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write("\n")


def _future(entries: list[dict], today: date, key: str) -> list[dict]:
    """Keep the entries whose window started before today (history), drop the ones we are replacing."""
    keep = []
    for e in entries:
        d = e.get(key) or e.get("date")
        if d and date.fromisoformat(d) < today:
            keep.append(e)
    return keep


def apply(changes: dict, inputs_dir: Path = INPUTS_DIR, today: date | None = None) -> list[str]:
    """Apply the given changes; returns the file names written. Raises ValueError on bad values."""
    today = today or date.today()
    stamp = today.isoformat()
    written: list[str] = []
    changes = {k: v for k, v in changes.items() if v not in (None, "")}

    # --- drivers.json: ENSO and Pantanal classes
    enso, pant = changes.get("enso_class"), changes.get("pantanal_class")
    if enso or pant:
        p = inputs_dir / "drivers.json"
        d = _load(p)
        if enso:
            if enso not in ENSO_W:
                raise ValueError(f"enso_class must be one of {sorted(ENSO_W)}")
            d.setdefault("enso", {})["class"] = enso
            if changes.get("enso_note"):
                d["enso"]["note"] = str(changes["enso_note"])[:400]
        if pant:
            if pant not in PANT_W:
                raise ValueError(f"pantanal_class must be one of {sorted(PANT_W)}")
            d.setdefault("pantanal", {})["class"] = pant
            if changes.get("pantanal_note"):
                d["pantanal"]["note"] = str(changes["pantanal_note"])[:400]
        d["issued"] = stamp
        _save(p, d)
        written.append(p.name)

    # --- rain_outlook.json
    rc, rn = changes.get("rain_class"), changes.get("rain_note")
    if rc or rn:
        p = inputs_dir / "rain_outlook.json"
        r = _load(p)
        if rc:
            if rc not in RAIN_CLASSES:
                raise ValueError(f"rain_class must be one of {RAIN_CLASSES}")
            week_end = (today + timedelta(days=7)).isoformat()
            r["events"] = _future(r.get("events", []), today, "date")
            r["rate_cap"] = _future(r.get("rate_cap", []), today, "start")
            r["rate_floor"] = _future(r.get("rate_floor", []), today, "start")
            note = str(rn or f"admin form {stamp}")[:200]
            if rc == "none":
                r["rate_cap"].append({"start": stamp, "end": week_end, "rate": 0.3, "note": note})
            elif rc == "light":
                r["rate_cap"].append({"start": stamp, "end": week_end, "rate": 0.7, "note": note})
            elif rc == "heavy":
                r["events"].append({"date": (today + timedelta(days=1)).isoformat(), "size": [0.25, 0.7], "note": note})
                r["rate_floor"].append({"start": stamp, "end": week_end, "rate": 1.5, "size": 0.6, "note": note})
        if rn:
            r["source"] = str(rn)[:600]
        r["issued"] = stamp
        _save(p, r)
        written.append(p.name)

    # --- parana_outlook.json
    pm, pn, pd_ = changes.get("parana_corrientes_m"), changes.get("parana_note"), changes.get("parana_peak_date")
    if pm or pn:
        p = inputs_dir / "parana_outlook.json"
        q = _load(p)
        if pm:
            level = float(pm)
            if not 2.0 <= level <= 12.0:
                raise ValueError("parana_corrientes_m must be between 2 and 12 m")
            peak = date.fromisoformat(pd_) if pd_ else today + timedelta(days=10)
            if peak < today or peak > today + timedelta(days=60):
                raise ValueError("parana_peak_date must be within the next 60 days")
            q["corrientes_peak_m"] = round(level, 2)
            q["corrientes_peak_date"] = peak.isoformat()
            mult = [0.6, 0.9] if level >= 8 else [0.75, 0.95] if level >= 7 else [0.9, 1.0]
            q["backwater"] = {"until": (peak + timedelta(days=30)).isoformat(), "recover_by": (peak + timedelta(days=90)).isoformat(), "mult_range": mult}
        if pn:
            q["source"] = str(pn)[:600]
        q["issued"] = stamp
        _save(p, q)
        written.append(p.name)

    # --- extra_readings.json: manual corrections, source 'manual' beats everything
    er = changes.get("extra_readings")
    if er:
        p = inputs_dir / "extra_readings.json"
        x = _load(p)
        for item in str(er).split(";"):
            item = item.strip()
            if not item:
                continue
            parts = item.split("=")
            if len(parts) != 3:
                raise ValueError(f"extra reading '{item}' must be station=YYYY-MM-DD=level")
            st, d, lv = parts[0].strip().lower(), parts[1].strip(), float(parts[2].replace(",", "."))
            if not STATION_RE.match(st):
                raise ValueError(f"bad station id '{st}'")
            date.fromisoformat(d)
            if not -2.0 <= lv <= 15.0:
                raise ValueError(f"level {lv} for {st} is outside -2..15 m")
            x.setdefault(st, {})[d] = round(lv, 2)
        _save(p, x)
        written.append(p.name)

    return written


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default=str(INPUTS_DIR))
    ap.add_argument("--date", help="stamp this date instead of today (YYYY-MM-DD)")
    ap.add_argument("--rain-class", choices=RAIN_CLASSES)
    ap.add_argument("--rain-note")
    ap.add_argument("--parana-corrientes-m")
    ap.add_argument("--parana-peak-date")
    ap.add_argument("--parana-note")
    ap.add_argument("--enso-class", choices=sorted(ENSO_W))
    ap.add_argument("--enso-note")
    ap.add_argument("--pantanal-class", choices=sorted(PANT_W))
    ap.add_argument("--pantanal-note")
    ap.add_argument("--extra-readings", help="station=YYYY-MM-DD=level;station=...")
    a = ap.parse_args(argv)
    changes = {k: v for k, v in vars(a).items() if k not in ("dir", "date")}
    try:
        written = apply(changes, Path(a.dir), date.fromisoformat(a.date) if a.date else None)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    print(json.dumps({"written": written}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
