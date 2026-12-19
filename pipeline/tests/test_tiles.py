"""Flood data tiles: the z12 lookup matches the GeoTIFFs cell for cell, nothing goes missing on the 1° file edges,
lower zooms are the lower median of their children, and the index matches the files."""
import glob
import json
import os
import random

import numpy as np
import pytest

from cota_pipeline import SEED_DIR
from cota_pipeline.tiles import CODE_LIMIT, CODE_NEVER, DATA_ZOOM, Source, apply_rules, build, downsample, tile_lonlat, z12_raw

LAYERS = SEED_DIR / "terrain" / "flood_layers"
# two files side by side across the −57° meridian, around Asunción's latitude band
PAIR = [str(LAYERS / "q_25S058W.tif"), str(LAYERS / "q_25S057W.tif")]

rasterio = pytest.importorskip("rasterio")
mercantile = pytest.importorskip("mercantile")


@pytest.fixture(scope="module")
def pair_source():
    return Source(PAIR)


@pytest.fixture(scope="module")
def pair_build(tmp_path_factory):
    out = tmp_path_factory.mktemp("tiles")
    stats = build(PAIR, out, zmin=9, log=lambda *_: None)
    return out, stats


def _source_cell(path, lon, lat):
    with rasterio.open(path) as s:
        row, col = s.index(lon, lat)
        if not (0 <= row < s.height and 0 <= col < s.width):
            return None
        return s.read(window=((row, row + 1), (col, col + 1)))[:, 0, 0]


def test_random_pixels_match_source(pair_source):
    rng = random.Random(7)
    w, s, e, n = pair_source.bounds
    tiles = list(mercantile.tiles(w, s, e - 1e-9, n - 1e-9, [DATA_ZOOM]))
    checked = 0
    while checked < 50:
        t = rng.choice(tiles)
        a = z12_raw(pair_source, t.x, t.y)
        px, py = rng.randrange(256), rng.randrange(256)
        lon, lat = tile_lonlat(t.x, t.y)
        lo, la = float(lon[py, px]), float(lat[py, px])
        path = next((p for p in PAIR if _covers(p, lo, la)), None)
        if path is None:
            continue
        cell = _source_cell(path, lo, la)
        assert cell is not None
        assert tuple(a[:, py, px]) == tuple(cell), (t, px, py)
        checked += 1


def _covers(path, lon, lat):
    with rasterio.open(path) as s:
        b = s.bounds
        return b.left <= lon < b.right and b.bottom < lat <= b.top


def test_rules():
    a = np.zeros((3, 2, 2), np.uint8)
    a[0] = [[0, 50], [CODE_LIMIT + 1, CODE_NEVER]]
    a[2] = [[10, 40], [60, 80]]
    r = apply_rules(a)
    assert r[0, 1, 0] == CODE_NEVER  # above 12 m -> never
    assert r[2, 0, 0] == CODE_NEVER  # permanent river keeps no ground
    assert r[2, 0, 1] == 40  # ground below the flood level stays
    assert r[2, 1, 1] == 80  # ground lower than the river but never joined to it stays: the engine paints it "cut off"
    b = np.zeros((3, 1, 1), np.uint8)
    b[0] = 40
    b[2] = 45
    assert apply_rules(b)[2, 0, 0] == CODE_NEVER  # ground above its own flood level carries no information


def test_no_gap_across_the_degree_line(pair_source):
    """Every z12 tile straddling −57° has data on both sides wherever the source files have data there."""
    w, s, e, n = pair_source.bounds
    tiles = [t for t in mercantile.tiles(w, s, e - 1e-9, n - 1e-9, [DATA_ZOOM]) if mercantile.bounds(t).west < -57.0 < mercantile.bounds(t).east]
    assert tiles
    straddled_with_data = 0
    for t in tiles:
        a = z12_raw(pair_source, t.x, t.y)
        lon, _ = tile_lonlat(t.x, t.y)
        west = lon[0] < -57.0
        # the source says whether there is anything on each side: ask it directly for the same pixel centres
        for side in (west, ~west):
            src_side = a[:, :, side]
            # independent check: a handful of source cells on this side via rasterio
            lon_s, lat_s = tile_lonlat(t.x, t.y)
            cols = np.nonzero(side)[0]
            samples = [(float(lon_s[r, c]), float(lat_s[r, c])) for r in (0, 128, 255) for c in (cols[0], cols[len(cols) // 2], cols[-1])]
            src_has = False
            for lo, la in samples:
                path = next((p for p in PAIR if _covers(p, lo, la)), None)
                if path and _source_cell(path, lo, la)[0] != CODE_NEVER:
                    src_has = True
            if src_has:
                assert (src_side[0] != CODE_NEVER).any(), (t, "side has source data but the tile shows none")
                straddled_with_data += 1
    assert straddled_with_data > 0


def test_parent_is_lower_median_of_children(pair_build):
    out, _ = pair_build
    idx = json.load(open(out / "index.json"))
    z12 = {(x, y) for z, x, y in idx if z == 12}
    from PIL import Image

    def load(z, x, y):
        return np.moveaxis(np.asarray(Image.open(out / str(z) / str(x) / f"{y}.png")), -1, 0)

    full = next(((x, y) for z, x, y in idx if z == 11 and all((2 * x + dx, 2 * y + dy) in z12 for dx in (0, 1) for dy in (0, 1))), None)
    assert full is not None, "no z11 tile with four children in the test subset"
    x, y = full
    kids = {(dx, dy): load(12, 2 * x + dx, 2 * y + dy) for dx in (0, 1) for dy in (0, 1)}
    expect = downsample(kids)
    assert np.array_equal(load(11, x, y), expect)


def test_index_matches_files(pair_build):
    out, stats = pair_build
    idx = json.load(open(out / "index.json"))
    files = sorted(
        [int(p) for p in rel.split(os.sep)[:-1]] + [int(rel.split(os.sep)[-1][:-4])]
        for rel in (os.path.relpath(f, out) for f in glob.glob(str(out / "*" / "*" / "*.png")))
    )
    assert idx == files
    assert stats["tiles"] == len(idx)
    assert idx == sorted(idx)
    assert all(9 <= z <= 12 for z, _, _ in idx)
