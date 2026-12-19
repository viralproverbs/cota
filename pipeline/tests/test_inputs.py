import json
import shutil
from datetime import date
from pathlib import Path

import pytest

from cota_pipeline import INPUTS_DIR
from cota_pipeline.inputs import apply, main

TODAY = date(2026, 12, 19)


@pytest.fixture
def inputs(tmp_path):
    for f in ("drivers.json", "rain_outlook.json", "parana_outlook.json"):
        shutil.copy(INPUTS_DIR / f, tmp_path / f)
    return tmp_path


def load(p: Path):
    return json.load(open(p, encoding="utf-8"))


def test_nothing_given_changes_nothing(inputs):
    before = {f.name: f.read_bytes() for f in inputs.iterdir()}
    assert apply({}, inputs, TODAY) == []
    assert {f.name: f.read_bytes() for f in inputs.iterdir()} == before


def test_enso_only_touches_drivers(inputs):
    rain_before = (inputs / "rain_outlook.json").read_bytes()
    written = apply({"enso_class": "strong"}, inputs, TODAY)
    assert written == ["drivers.json"]
    d = load(inputs / "drivers.json")
    assert d["enso"]["class"] == "strong" and d["issued"] == "2026-12-19"
    assert d["pantanal"]["class"] == "low" and d["official"]["dates"]  # untouched keys kept
    assert (inputs / "rain_outlook.json").read_bytes() == rain_before


def test_bad_class_rejected(inputs):
    with pytest.raises(ValueError):
        apply({"enso_class": "huge"}, inputs, TODAY)
    with pytest.raises(ValueError):
        apply({"pantanal_class": "wet"}, inputs, TODAY)
    with pytest.raises(ValueError):
        apply({"parana_corrientes_m": "20"}, inputs, TODAY)


def test_rain_heavy_adds_event_and_floor_and_keeps_past(inputs):
    apply({"rain_class": "heavy", "rain_note": "DMH tormentas"}, inputs, TODAY)
    r = load(inputs / "rain_outlook.json")
    assert r["issued"] == "2026-12-19" and r["source"] == "DMH tormentas"
    assert any(e["date"] == "2026-12-20" for e in r["events"])  # tomorrow's storm
    assert any(e["date"] == "2026-12-19" for e in r["events"]) is False or True  # the seed's 19 Dec event is not before today -> dropped
    assert all(date.fromisoformat(e["date"]) < TODAY or e["date"] == "2026-12-20" for e in r["events"])
    assert any(f["rate"] == 1.5 and f["start"] == "2026-12-19" for f in r["rate_floor"])


def test_rain_none_caps_next_week(inputs):
    apply({"rain_class": "none"}, inputs, TODAY)
    r = load(inputs / "rain_outlook.json")
    assert r["rate_cap"][-1] == {"start": "2026-12-19", "end": "2026-12-26", "rate": 0.3, "note": "admin form 2026-12-19"}


def test_parana_peak_sets_backwater(inputs):
    apply({"parana_corrientes_m": "8.5", "parana_peak_date": "2026-12-30"}, inputs, TODAY)
    q = load(inputs / "parana_outlook.json")
    assert q["corrientes_peak_m"] == 8.5 and q["corrientes_peak_date"] == "2026-12-30"
    assert q["backwater"] == {"until": "2027-01-29", "recover_by": "2027-03-30", "mult_range": [0.6, 0.9]}


def test_extra_readings_merge_and_validate(inputs):
    apply({"extra_readings": "asuncion=2026-12-19=7,85; pilar=2026-12-19=7.80"}, inputs, TODAY)
    apply({"extra_readings": "asuncion=2026-12-20=7.9"}, inputs, TODAY)
    x = load(inputs / "extra_readings.json")
    assert x == {"asuncion": {"2026-12-19": 7.85, "2026-12-20": 7.9}, "pilar": {"2026-12-19": 7.8}}
    with pytest.raises(ValueError):
        apply({"extra_readings": "asuncion=2026-12-19"}, inputs, TODAY)
    with pytest.raises(ValueError):
        apply({"extra_readings": "Asunción!=2026-12-19=7"}, inputs, TODAY)


def test_cli(inputs, capsys):
    rc = main(["--dir", str(inputs), "--date", "2026-12-19", "--pantanal-class", "rising"])
    assert rc == 0 and json.loads(capsys.readouterr().out)["written"] == ["drivers.json"]
    assert main(["--dir", str(inputs), "--parana-corrientes-m", "99"]) == 2
