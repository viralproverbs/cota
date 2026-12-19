"""DMH fetcher: parsing on saved pages, fallback logic with no network."""
import json
from pathlib import Path
from unittest import mock

import pandas as pd
import pytest

from cota_pipeline import dmh
from cota_pipeline.readings import best_per_day, to_daily_wide

FIX = Path(__file__).parent / "fixtures"
PAGE = (FIX / "dmh_indexconvencional.html").read_text(encoding="utf-8")


def test_parse_index_stations_and_values():
    rows = dmh.parse_index(PAGE)
    by = {r["station"]: r for r in rows}
    assert len(rows) == 31
    assert by["asuncion"]["date"] == "2026-12-18" and by["asuncion"]["level"] == 7.70 and by["asuncion"]["river"] == "Paraguay"
    assert by["asuncion"]["change_m"] == 0.20 and by["asuncion"]["max_m"] == 9.01 and by["asuncion"]["max_date"] == "1983-05-29"
    assert by["concepcion"]["level"] == 8.47 and by["pilar"]["level"] == 7.75
    assert by["puerto-ladario-brasil"]["date"] == "2026-12-17" and by["puerto-ladario-brasil"]["change_m"] == -0.01  # "-1 cm"
    assert by["puerto-antequera"]["change_m"] == 1.18  # "118 cm"
    assert by["paso-de-patria"]["river"] == "Paraná" and by["pozo-hondo"]["river"] == "Pilcomayo"
    assert by["asuncion"]["code"] == "2000086218"
    # an old reading is still returned as is (Villa Florida last reported in Feb 2025); callers decide freshness
    assert by["villa-florida"]["date"] == "2025-02-28"


def test_page_covers_every_pipeline_station():
    ids = {r["station"] for r in dmh.parse_index(PAGE)}
    gauges = json.load(open(Path(__file__).parents[1] / "data" / "gauges.json", encoding="utf-8"))
    for g in gauges["gauges"]:
        assert g in ids, g
    for g in gauges.get("other_stations", {}):
        assert g in ids, g
    assert set(dmh._KNOWN_STATIONS) <= ids


def test_slugs_match_mirror_filenames():
    mirror = {p.stem for p in (Path(__file__).parents[2] / "supabase" / "seed" / "mirror_history").glob("*.json")}
    page = {r["station"] for r in dmh.parse_index(PAGE)}
    assert page == mirror
    assert dmh.slug("San Cosme y San Damían") == "san-cosme-y-san-damian"
    assert dmh.slug("Puerto Ladario - Brasil") == "puerto-ladario-brasil"
    assert dmh.slug("Ita Pirú") == "ita-piru"


def test_parse_index_rejects_broken_page():
    with pytest.raises(ValueError):
        dmh.parse_index("<html><table><tr><td>Asunción</td><td>18-12-2026</td><td>7.70 m</td><td>20 cm</td></tr></table></html>")


def test_parse_history_rows():
    html = """<table><tr><th>Fecha</th><th>Nivel</th></tr>
    <tr><td>18-12-2026</td><td>7.70 m</td></tr><tr><td>17-12-2026</td><td>7,50 m</td></tr>
    <tr><td>garbage</td><td>x</td></tr></table>"""
    assert dmh.parse_history(html) == [("2026-12-18", 7.70), ("2026-12-17", 7.50)]


def test_parse_mirror_fixture():
    doc = json.load(open(Path(__file__).parents[2] / "supabase" / "seed" / "mirror_history" / "asuncion.json", encoding="utf-8"))
    df = dmh.parse_mirror(doc, "asuncion")
    assert set(df.columns) == {"station", "date", "level", "source"} and (df.source == "mirror").all()
    assert df.iloc[-1]["level"] == 7.7 and df.iloc[-1]["date"] == pd.Timestamp("2026-12-18")


class FakeClient:
    """Serves canned responses; raises for URLs it does not know."""

    def __init__(self, pages: dict[str, str], fail_dmh: bool = False):
        self.pages, self.fail_dmh, self.calls = pages, fail_dmh, []

    def get(self, url, **params):
        self.calls.append((url, params))
        if url == dmh.DMH_URL:
            if self.fail_dmh:
                raise RuntimeError("DMH down")
            return PAGE
        if url in self.pages:
            return self.pages[url]
        raise RuntimeError("404 " + url)


def mirror_doc(station, levels):
    return json.dumps({"station": station, "readings": [{"date": f"2026-12-{10 + i:02d}", "level": v} for i, v in enumerate(levels)]})


def test_fetch_all_prefers_dmh_and_fills_gaps_from_mirror():
    pages = {dmh.MIRROR_URL.format(station="asuncion"): mirror_doc("asuncion", [7.1, 7.3])}
    c = FakeClient(pages)
    out = dmh.fetch_all(["asuncion", "pilar"], client=c)
    assert out.attrs["served"] == {"asuncion": "dmh", "pilar": "dmh"}
    assert not any(u.startswith("https://raw.githubusercontent.com") for u, _ in c.calls)  # nothing missing, mirror untouched
    assert set(out.station) == {"asuncion", "pilar"} and (out.source == "dmh").all()


def test_fetch_all_falls_back_to_mirror_when_dmh_fails():
    pages = {dmh.MIRROR_URL.format(station=s): mirror_doc(s, [7.1, 7.3, 7.5]) for s in ("asuncion", "pilar")}
    c = FakeClient(pages, fail_dmh=True)
    out = dmh.fetch_all(["asuncion", "pilar", "concepcion"], client=c)
    assert out.attrs["served"] == {"asuncion": "mirror", "pilar": "mirror"}  # concepción: no source, logged
    assert (out.source == "mirror").all() and len(out) == 6
    with pytest.raises(RuntimeError):
        dmh.fetch_all(["asuncion"], client=FakeClient({}, fail_dmh=True))


def test_rows_feed_the_readings_pipeline():
    out = dmh.fetch_all(["asuncion", "pilar"], client=FakeClient({}))
    daily = to_daily_wide(best_per_day(out))
    assert daily.loc["2026-12-18", "asuncion"] == 7.70 and daily.loc["2026-12-18", "pilar"] == 7.75


def test_append_history_dir_dedupes(tmp_path):
    long = dmh.to_long(dmh.parse_index(PAGE))
    n1 = dmh.append_history_dir(long[long.station == "asuncion"], tmp_path, {"asuncion": "Asunción"})
    n2 = dmh.append_history_dir(long[long.station == "asuncion"], tmp_path)
    doc = json.load(open(tmp_path / "asuncion.json"))
    assert n1 == 1 and n2 == 0 and doc["readings"] == [{"date": "2026-12-18", "level": 7.7}] and doc["name"] == "Asunción"


def test_cli_writes_json(tmp_path):
    with mock.patch.object(dmh, "Client", lambda session=None: FakeClient({})):
        dmh.main(["--out", str(tmp_path / "r.json"), "--stations", "asuncion,pilar", "--history-dir", str(tmp_path / "h")])
    doc = json.load(open(tmp_path / "r.json"))
    assert {r["station"] for r in doc["readings"]} == {"asuncion", "pilar"} and doc["served"]["asuncion"] == "dmh"
    assert (tmp_path / "h" / "pilar.json").exists()


@pytest.mark.network
def test_live_dmh_page():  # pragma: no cover - run by hand: pytest -m network
    rows = dmh.parse_index(dmh.Client().get(dmh.DMH_URL))
    assert any(r["station"] == "asuncion" for r in rows)
