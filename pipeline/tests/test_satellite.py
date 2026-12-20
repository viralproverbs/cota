"""Satellite water step: pure parts tested offline; one live cell behind the `network` marker."""
import datetime as dt
import gzip
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from rasterio.transform import from_origin

from cota_pipeline import satellite as S

REPO = Path(__file__).resolve().parents[2]
TYPES = (REPO / "packages" / "data" / "src" / "types.ts").read_text()


def _ts_fields(name: str) -> set[str]:
    """Field names of a TypeScript interface in the data contract."""
    start = TYPES.index(f"export interface {name} {{")
    body = TYPES[start:TYPES.index("\n}", start)]
    out = set()
    for line in body.splitlines()[1:]:
        line = line.strip()
        if not line or line.startswith("//") or ":" not in line:
            continue
        out.add(line.split(":")[0].rstrip("?").strip())
    return out


def test_otsu_splits_a_bimodal_histogram():
    rng = np.random.default_rng(1)
    water = rng.normal(-22, 1.5, 20000)
    land = rng.normal(-8, 2.0, 60000)
    t, sep = S.otsu(np.concatenate([water, land]))
    assert -19 < t < -11 and sep > 10
    thr, how = S.choose_threshold(np.concatenate([water, land]))
    assert how.startswith("otsu") and S.THRESH_MIN <= thr <= S.THRESH_MAX


def test_threshold_clamped_and_default():
    rng = np.random.default_rng(2)
    # a very dark water class pulls Otsu below -23: clamped
    v = np.concatenate([rng.normal(-34, 0.5, 30000), rng.normal(-27, 0.5, 30000)])
    thr, how = S.choose_threshold(v)
    assert thr == S.THRESH_MIN and "clamped" in how
    # one class only (no water): the default
    thr, how = S.choose_threshold(rng.normal(-8, 1.0, 50000))
    assert thr == S.THRESH_DEFAULT and how.startswith("default")
    # too few pixels
    assert S.choose_threshold(np.array([-20.0, -5.0]))[0] == S.THRESH_DEFAULT


def test_water_restricted_to_floodplain():
    """process_cell keeps water only where the flood layer has a code below 255 (the floodplain)."""
    code = np.full((200, 200), 255, np.uint8)
    code[50:150, 50:150] = 30
    code[95:105, :] = 0  # channel crossing the box, also outside the floodplain square
    layer = S.Layer("26S058W", code, np.zeros_like(code), from_origin(-58, -25, S.PIX_DEG, S.PIX_DEG), (-58, -26, -57, -25))

    class FakeScene:
        id = "fake"; platform = "sentinel-1"; datetime = dt.datetime(2026, 12, 19, 9, 12, tzinfo=dt.timezone.utc)
        cloud_cover = None; cells = []
        from shapely.geometry import box as _b
        geometry = _b(-60, -30, -50, -20)
        item = None

    dark = np.full((200, 200), -25.0, "float32")  # everything dark: water everywhere the satellite looks
    orig = S.read_s1_db
    S.read_s1_db = lambda sc, tr, w, h, window, ovr=0: dark[window[0][0]:window[0][1], window[1][0]:window[1][1]]
    try:
        r = S.process_cell(layer, [FakeScene()], [])
    finally:
        S.read_s1_db = orig
    assert r.platform == "sentinel-1" and r.date == "2026-12-19"
    assert r.water[code == 255].sum() == 0  # never outside the floodplain
    assert r.water[(code != 255)].all()
    # water_km2 counts the floodplain without the channel
    n_plain = int(((code != 255) & (code != 0)).sum())
    assert r.water_km2 == pytest.approx(n_plain * S.pixel_km2(-25.5), rel=0.01)


def test_polygons_area_rounding_and_min_area(tmp_path):
    w = np.zeros((300, 300), bool)
    w[10:110, 10:110] = True  # 100 x 100 px ~ 8.6 km2 at -25.5
    w[200:203, 200:203] = True  # 9 px ~ 0.008 km2: dropped
    tr = from_origin(-58.0, -25.0, S.PIX_DEG, S.PIX_DEG)
    g = S.water_polygons(w, tr)
    assert g is not None and len(g.geoms) == 1
    area = g.geoms[0].area * S.KM_PER_DEG ** 2 * np.cos(np.radians(-25.02))
    assert area == pytest.approx(100 * 100 * S.pixel_km2(-25.02), rel=0.05)
    gz = S.write_geojson(g, tmp_path / "water" / "26S058W.geojson", "2026-12-19", "sentinel-1")
    fc = json.loads((tmp_path / "water" / "26S058W.geojson").read_text())
    assert fc["type"] == "FeatureCollection" and fc["features"][0]["properties"] == {"date": "2026-12-19", "platform": "sentinel-1"}
    coords = np.array(fc["features"][0]["geometry"]["coordinates"][0][0])
    assert np.allclose(coords, np.round(coords, 5))
    assert 0 < gz < 2000
    # empty mask -> an empty collection, still valid
    S.write_geojson(None, tmp_path / "e.geojson", "2026-12-19", "sentinel-1")
    assert json.loads((tmp_path / "e.geojson").read_text())["features"] == []


def test_scores_known_case():
    mod = np.array([1, 1, 1, 0, 0, 0, 1, 0], bool)
    wat = np.array([1, 1, 0, 1, 0, 0, 1, 1], bool)
    m = np.array([1, 1, 1, 1, 1, 1, 1, 0], bool)  # last pixel not evaluated
    s = S.scores(mod, wat, m, 1.0)
    # tp = 3 (0,1,6), fp = 1 (2), fn = 1 (3)
    assert s["seen_km2"] == 4 and s["mapped_km2"] == 4
    assert s["hit_rate"] == 0.75 and s["false_alarm"] == 0.25 and s["csi"] == 0.6
    assert S.confidence(0.6, 4) == "high" and S.confidence(0.6, 1) == "medium" and S.confidence(0.3, 10) == "low"


def test_best_offset_finds_a_planted_shift():
    rng = np.random.default_rng(3)
    q = rng.uniform(4, 10, (200, 200)).astype("float32")
    stage = np.full_like(q, 7.0)
    truth = q <= 7.0 + 0.4  # the river really reached 0.4 m higher than the map's stage
    m = np.ones_like(q, bool)
    assert S.best_offset(q, stage, truth, m) == pytest.approx(0.4)
    assert S.best_offset(q, stage, q <= 7.0, m) == 0.0
    assert S.best_offset(q, stage, np.zeros_like(m), m) is None


def test_code_helpers_and_lut():
    assert S.level_to_code(-1.0) == 1 and S.level_to_code(9.01) == S.level_to_code(9.01)
    q = S.q_of_code(np.array([0, 1, 168, 255], np.uint8))
    assert np.isnan(q[0]) and q[1] == pytest.approx(-1.0) and q[2] == pytest.approx(9.02, abs=1e-4) and np.isnan(q[3])
    L = S.lut([(100.0, 5.0), (200.0, 7.0)])
    assert L[0] == 5.0 and L[15] == pytest.approx(6.0) and L[100] == 7.0
    assert S.cell_bounds("26S058W") == (-58, -26, -57, -25)
    assert S.cell_of(-57.64, -25.28) == "26S058W"  # Asunción
    assert S.local_date(dt.datetime(2026, 12, 19, 2, 0, tzinfo=dt.timezone.utc)) == "2026-12-18"


def test_gauge_levels_on_nearest_earlier_day():
    idx = pd.date_range("2026-12-15", "2026-12-18")
    d = pd.DataFrame({"asuncion": [7.4, 7.5, 7.6, 7.7], "pilar": [7.0, 7.1, np.nan, 7.3]}, index=idx)
    lv, day = S.gauge_levels_on(d, "2026-12-19")
    assert day == "2026-12-18" and lv["asuncion"] == 7.7 and lv["pilar"] == 7.3
    assert S.gauge_levels_on(d, "2026-12-25") == ({}, None)


def test_json_matches_the_data_contract(tmp_path, monkeypatch):
    """index.json and validation.json carry exactly the fields of SatIndex / SatCell / SatScene / SatReach."""
    import datetime as _dt
    from shapely.geometry import box

    code = np.full((3600, 3600), 255, np.uint8)
    code[1700:1900, 1000:3000] = 40
    code[1790:1810, :] = 0
    layers = tmp_path / "layers"
    layers.mkdir()
    import rasterio
    with rasterio.open(layers / "q_26S058W.tif", "w", driver="GTiff", width=3600, height=3600, count=3, dtype="uint8",
                       crs="EPSG:4326", transform=from_origin(-58, -25, S.PIX_DEG, S.PIX_DEG)) as dst:
        dst.write(code, 1); dst.write(np.full_like(code, 37), 2); dst.write(np.full_like(code, 255), 3)

    class Sc:
        def __init__(self):
            self.id, self.platform, self.cloud_cover, self.cells, self.item = "S1C_fake_rtc", "sentinel-1", None, [], None
            self.datetime = _dt.datetime(2026, 12, 19, 9, 12, tzinfo=_dt.timezone.utc)
            self.geometry = box(-60, -30, -50, -20)

    monkeypatch.setattr(S, "search", lambda days, now=None, bbox=S.BBOX: ([Sc()], []))

    def fake_db(sc, tr, w, h, window, ovr=0):
        r = (window[0][1] - window[0][0]) if window else h
        c = (window[1][1] - window[1][0]) if window else w
        a = np.full((r, c), -8.0, "float32")
        a[: r // 2] = -22.0  # top half dark (water)
        return a
    monkeypatch.setattr(S, "read_s1_db", fake_db)
    monkeypatch.setattr(S, "worldcover_open", lambda *a, **k: None)
    daily = tmp_path / "daily.csv"
    pd.DataFrame({"asuncion": [7.7], "villeta": [7.6]}, index=pd.to_datetime(["2026-12-18"])).to_csv(daily)
    res = S.run(layers, daily, tmp_path / "out", days=10, cells=["26S058W"])
    idx = json.loads((tmp_path / "out" / "sat" / "index.json").read_text())
    assert set(idx) == _ts_fields("SatIndex")
    assert set(idx["cells"][0]) == _ts_fields("SatCell")
    assert set(idx["scenes"][0]) <= _ts_fields("SatScene") and {"id", "platform", "datetime", "cells"} <= set(idx["scenes"][0])
    assert set(idx["method"]) == {"es", "en"} and "2026-12-19" in idx["method"]["es"]
    val = json.loads((tmp_path / "out" / "sat" / "validation.json").read_text())
    assert set(val) == _ts_fields("SatValidation")
    assert val["reaches"], "Asunción and Villeta sit in the synthetic cell"
    for r in val["reaches"]:
        assert set(r) == _ts_fields("SatReach")
        assert r["confidence"] in ("high", "medium", "low") and 0 <= r["csi"] <= 1
    assert (tmp_path / "out" / "sat" / "water" / "26S058W.geojson").exists()
    assert res["gz_bytes"] > 0


@pytest.mark.network
def test_live_asuncion_cell(tmp_path):
    """One real cell end to end (Asunción, 26S058W), newest radar from the Planetary Computer."""
    daily = REPO / "pipeline" / "out" / "stations_daily.csv"
    if not daily.exists():
        pytest.skip("run cota-run first for stations_daily.csv")
    res = S.run(REPO / "cota-seed" / "terrain" / "flood_layers", daily, tmp_path, days=10, cells=["26S058W"])
    cells = res["index"]["cells"]
    assert cells and cells[0]["id"] == "26S058W" and cells[0]["water_km2"] > 0
    assert len(gzip.compress((tmp_path / "sat" / "water" / "26S058W.geojson").read_bytes())) > 1000


def test_group_passes_stitches_frames_of_one_pass():
    from shapely.geometry import box

    def sc(minute, day=19, plat="sentinel-1"):
        return S.Scene(f"{day}-{minute}", plat, dt.datetime(2026, 12, day, 9, minute, tzinfo=dt.timezone.utc), box(0, 0, 1, 1), None)
    passes = S.group_passes([sc(11), sc(12), sc(20, day=12), sc(12, day=12)])
    assert [len(p) for p in passes] == [2, 2]
    assert passes[0][0].datetime > passes[1][0].datetime


def test_fresh_href_only_touches_planetary_computer_blobs():
    assert S.fresh_href("/tmp/x.tif") == "/tmp/x.tif"
    assert S.fresh_href("https://example.org/a.tif?x=1") == "https://example.org/a.tif?x=1"


def test_search_box_covers_every_flood_layer():
    W, S_, E, N = S.BBOX
    assert W <= -59 and S_ <= -28 and E >= -56 and N >= -20
