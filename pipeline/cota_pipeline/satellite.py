"""Water seen from space, and how the flood map compares (milestone 3/5 follow-up).

The newest Copernicus Sentinel-1 radar scenes (they see through clouds) are read from the open Microsoft Planetary
Computer STAC (no account; anonymous signing), mosaicked newest-first onto each flood layer's own 1 arc-second grid,
and thresholded into water. Cells with no radar in the window fall back to cloud-free Sentinel-2 (MNDWI).

Outputs under <out>/sat/ (contract: packages/data/src/types.ts, SatIndex / SatValidation):
  index.json             scenes used, cells with a water file, a one-sentence method in es and en
  water/<cell>.geojson   observed water inside the floodplain (channel included), simplified, 5 decimals
  validation.json        per gauge reach: the map at that day's gauge levels against what the satellite saw

  cota-sat --flood-layers cota-seed/terrain/flood_layers --daily pipeline/out/stations_daily.csv --out pipeline/out

Cell id = flood-layer file name without "q_": "26S058W" covers lat -26..-25, lon -58..-57 (Asunción).
Radar water is reliable on open ground; it can confuse very smooth pasture, sand bars, airports and wet asphalt with
water, and it misses water under trees and between buildings. Validation therefore uses open ground only (ESA
WorldCover), as the seed's Sentinel-2 check did.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import logging
import os
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from . import REPO_DIR
from .gauges import GAUGES

log = logging.getLogger("cota.sat")

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
BBOX = [-59.1, -28.1, -55.9, -19.9]  # the union of the flood layers (-59..-56, -28..-20) plus a margin
PIX_DEG = 1 / 3600
KM_PER_DEG = 111.32
N_BINS, BIN_KM = 128, 10
CODE_RIVER, CODE_NEVER = 0, 255
# Upper clamp -13 dB: on 19 Dec 2026 Otsu split the floodplain at -11 to -14 dB in every wet cell; -15 dB dropped
# about a fifth of the open water at Villeta (sensitivity test in PLAN.md section 10). Lower than -13 is still
# conservative for VV over open water.
THRESH_MIN, THRESH_MAX, THRESH_DEFAULT = -23.0, -13.0, -18.0
MIN_AREA_KM2 = 0.02
SIMPLIFY_DEG = 0.0003
REACH_HALF = 0.10
OPEN_GROUND = [20, 30, 40, 60, 80, 90, 100]  # WorldCover: shrub, grass, crop, bare, water, wetland, moss
S2_BAD_SCL = [0, 1, 3, 8, 9, 10]  # no data, saturated, cloud shadow, cloud medium/high, cirrus
LOCAL_UTC_OFFSET_H = -3  # Asunción

GDAL_ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
                VSI_CACHE=True, GDAL_CACHEMAX=512, GDAL_HTTP_MAX_RETRY=3, GDAL_HTTP_RETRY_DELAY=2,
                GDAL_HTTP_TIMEOUT=120, GDAL_HTTP_CONNECTTIMEOUT=20)

METHOD = {
    "sentinel-1": {
        "es": "Agua detectada por el radar Sentinel-1 de Copernicus (ESA) el {date}; ve a través de las nubes; puede confundir campos inundados con pastos muy lisos.",
        "en": "Water detected by the Copernicus Sentinel-1 radar (ESA) on {date}; it sees through clouds; it can mistake very smooth pasture for flooded fields.",
    },
    "sentinel-2": {
        "es": "Agua vista por el satélite Sentinel-2 de Copernicus (ESA) el {date}, en las partes sin nubes.",
        "en": "Water seen by the Copernicus Sentinel-2 satellite (ESA) on {date}, where there were no clouds.",
    },
}


# ------------------------------------------------------------------------------------------------ pure helpers

def q_of_code(code: np.ndarray) -> np.ndarray:
    """Local gauge level (m) at which a pixel floods; NaN for the channel (0) and never (255)."""
    c = code.astype("float32")
    q = -1 + 0.06 * (c - 1)
    return np.where((code == CODE_RIVER) | (code == CODE_NEVER), np.nan, q)


def level_to_code(level: float) -> int:
    """engine levelToCode"""
    if not np.isfinite(level) or level >= 14.18:
        return CODE_NEVER
    return int(min(max(round((level + 1) / 0.06), 0), 253) + 1)


def lut(levels_by_chainage: list[tuple[float, float]]) -> np.ndarray:
    """Stage per 10 km bin, linear between gauges by distance, flat beyond the end gauges (engine `lut`)."""
    pts = sorted((c, v) for c, v in levels_by_chainage if v is not None and np.isfinite(v))
    if not pts:
        return np.full(N_BINS, np.nan)
    cs = np.array([p[0] for p in pts]); vs = np.array([p[1] for p in pts])
    return np.interp(np.arange(N_BINS) * BIN_KM, cs, vs)


def otsu(values: np.ndarray, lo: float = -35.0, hi: float = 5.0, bins: int = 256) -> tuple[float, float]:
    """Otsu threshold on values clipped to [lo, hi]. Returns (threshold, separation in dB between the class means)."""
    v = values[np.isfinite(values)]
    if v.size < 100:
        return float("nan"), 0.0
    v = np.clip(v, lo, hi)
    hist, edges = np.histogram(v, bins=bins, range=(lo, hi))
    centers = (edges[:-1] + edges[1:]) / 2
    w0 = np.cumsum(hist).astype("float64"); w1 = w0[-1] - w0
    m = np.cumsum(hist * centers)
    mu0 = np.divide(m, w0, out=np.zeros_like(m), where=w0 > 0)
    mu1 = np.divide(m[-1] - m, w1, out=np.zeros_like(m), where=w1 > 0)
    between = w0 * w1 * (mu0 - mu1) ** 2
    k = int(np.argmax(between))
    return float(edges[k + 1]), float(mu1[k] - mu0[k])


def choose_threshold(db: np.ndarray) -> tuple[float, str]:
    """Otsu on the floodplain backscatter, clamped to [-23, -13] dB; -18 dB when the histogram is not bimodal."""
    t, sep = otsu(db)
    if not np.isfinite(t):
        return THRESH_DEFAULT, "default (too few pixels)"
    share = float(np.mean(db[np.isfinite(db)] < t))
    if sep < 5.0 or share < 0.005 or share > 0.95:
        return THRESH_DEFAULT, f"default (weak bimodality: sep {sep:.1f} dB, share {share:.3f})"
    c = float(min(max(t, THRESH_MIN), THRESH_MAX))
    return c, "otsu" if c == t else f"otsu {t:.1f} clamped"


def pixel_km2(lat: float) -> float:
    return (PIX_DEG * KM_PER_DEG) ** 2 * np.cos(np.radians(lat))


def scores(mod: np.ndarray, water: np.ndarray, m: np.ndarray, km2: float) -> dict:
    tp = int((mod & water & m).sum()); fp = int((mod & ~water & m).sum()); fn = int((~mod & water & m).sum())
    return dict(seen_km2=round((tp + fn) * km2, 2), mapped_km2=round((tp + fp) * km2, 2),
                hit_rate=round(tp / max(tp + fn, 1), 3), false_alarm=round(fp / max(tp + fp, 1), 3),
                csi=round(tp / max(tp + fp + fn, 1), 3))


def best_offset(q: np.ndarray, stage: np.ndarray, water: np.ndarray, m: np.ndarray, steps=np.round(np.arange(-1.0, 1.0001, 0.1), 1)) -> float | None:
    """Level shift (m) that maximises CSI; ties go to the smallest |shift|. A diagnostic, never applied."""
    if not (water & m).any():
        return None
    best = None
    for off in sorted(steps, key=lambda s: (abs(s), s)):
        mod = q <= stage + off
        tp = int((mod & water & m).sum()); fp = int((mod & ~water & m).sum()); fn = int((~mod & water & m).sum())
        csi = tp / max(tp + fp + fn, 1)
        if best is None or csi > best[1] + 1e-9:
            best = (float(off), csi)
    return best[0]


def confidence(csi: float, seen_km2: float) -> str:
    if csi >= 0.6 and seen_km2 >= 2:
        return "high"
    return "medium" if csi >= 0.4 else "low"


def local_date(when: dt.datetime) -> str:
    return (when + dt.timedelta(hours=LOCAL_UTC_OFFSET_H)).date().isoformat()


# ------------------------------------------------------------------------------------------------ cells and layers

CELL_RE = re.compile(r"q_(\d{2})S(\d{3})W\.tif$")


def cell_bounds(cell: str) -> tuple[float, float, float, float]:
    """'26S058W' -> (W, S, E, N) = (-58, -26, -57, -25): the name is the south-west corner."""
    m = re.fullmatch(r"(\d{2})S(\d{3})W", cell)
    if not m:
        raise ValueError(cell)
    s, w = -int(m.group(1)), -int(m.group(2))
    return (w, s, w + 1, s + 1)


def cell_of(lon: float, lat: float) -> str:
    return f"{int(np.ceil(-lat)):02d}S{int(np.ceil(-lon)):03d}W"


def list_cells(layers_dir: Path) -> list[str]:
    return sorted(m.group(1) + "S" + m.group(2) + "W" for f in layers_dir.glob("q_*.tif") if (m := CELL_RE.search(f.name)))


@dataclass
class Layer:
    cell: str
    code: np.ndarray
    chbin: np.ndarray
    transform: object
    bounds: tuple

    @property
    def floodplain(self) -> np.ndarray:
        return self.code != CODE_NEVER


def read_layer(layers_dir: Path, cell: str) -> Layer:
    import rasterio
    with rasterio.open(layers_dir / f"q_{cell}.tif") as s:
        a = s.read()
        return Layer(cell, a[0], (a[1] & 127), s.transform, tuple(s.bounds))


def read_layers_box(layers_dir: Path, W: float, S: float, E: float, N: float):
    """Mosaic of the flood layers over a box on the 1-arcsec grid (code, chainage bin, transform)."""
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.windows import from_bounds
    w = int(round((E - W) * 3600)); h = int(round((N - S) * 3600))
    tr = from_origin(W, N, PIX_DEG, PIX_DEG)
    code = np.full((h, w), CODE_NEVER, np.uint8); cb = np.zeros((h, w), np.uint8)
    for f in layers_dir.glob("q_*.tif"):
        with rasterio.open(f) as s:
            b = s.bounds
            if b.right <= W or b.left >= E or b.top <= S or b.bottom >= N:
                continue
            win = from_bounds(max(W, b.left), max(S, b.bottom), min(E, b.right), min(N, b.top), s.transform).round_offsets().round_lengths()
            a = s.read(window=win)
            r0 = int(round((N - min(N, b.top)) * 3600)); c0 = int(round((max(W, b.left) - W) * 3600))
            hh, ww = a.shape[1], a.shape[2]
            code[r0:r0 + hh, c0:c0 + ww] = a[0][: h - r0, : w - c0]
            cb[r0:r0 + hh, c0:c0 + ww] = (a[1] & 127)[: h - r0, : w - c0]
    return code, cb, tr


def floodplain_window(fp: np.ndarray, pad: int = 30) -> tuple[slice, slice] | None:
    rows = np.where(fp.any(axis=1))[0]; cols = np.where(fp.any(axis=0))[0]
    if rows.size == 0:
        return None
    r0, r1 = int(max(rows[0] - pad, 0)), int(min(rows[-1] + pad + 1, fp.shape[0]))
    c0, c1 = int(max(cols[0] - pad, 0)), int(min(cols[-1] + pad + 1, fp.shape[1]))
    return slice(r0, r1), slice(c0, c1)


# ------------------------------------------------------------------------------------------------ STAC

@dataclass
class Scene:
    id: str
    platform: str
    datetime: dt.datetime
    geometry: object  # shapely
    item: object
    cloud_cover: float | None = None
    cells: list = field(default_factory=list)


def _client():
    import planetary_computer
    import pystac_client
    return pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace)


def search(days: int = 10, now: dt.datetime | None = None, bbox=BBOX) -> tuple[list[Scene], list[Scene]]:
    """Sentinel-1 RTC scenes and Sentinel-2 L2A scenes (cloud < 20 %) over the river, newest first."""
    from shapely.geometry import shape
    now = now or dt.datetime.now(dt.timezone.utc)
    window = f"{(now - dt.timedelta(days=days)).strftime('%Y-%m-%dT%H:%M:%SZ')}/{now.strftime('%Y-%m-%dT%H:%M:%SZ')}"
    cat = _client()
    s1 = [Scene(i.id, "sentinel-1", i.datetime, shape(i.geometry), i)
          for i in cat.search(collections=["sentinel-1-rtc"], bbox=bbox, datetime=window, max_items=500).items()]
    s2 = [Scene(i.id, "sentinel-2", i.datetime, shape(i.geometry), i, cloud_cover=float(i.properties.get("eo:cloud_cover", 100)))
          for i in cat.search(collections=["sentinel-2-l2a"], bbox=bbox, datetime=window, query={"eo:cloud_cover": {"lt": 20}}, max_items=500).items()]
    s1.sort(key=lambda s: s.datetime, reverse=True)
    s2.sort(key=lambda s: s.datetime, reverse=True)
    log.info("search %s: %d Sentinel-1, %d Sentinel-2 (cloud < 20 %%)", window, len(s1), len(s2))
    return s1, s2


def group_passes(scenes: list[Scene], gap_minutes: float = 10.0) -> list[list[Scene]]:
    """Group scenes of one platform into passes (frames acquired within gap_minutes of each other), newest first."""
    out: list[list[Scene]] = []
    for sc in sorted(scenes, key=lambda s: s.datetime, reverse=True):
        if out and out[-1][0].platform == sc.platform and abs((out[-1][-1].datetime - sc.datetime).total_seconds()) <= gap_minutes * 60:
            out[-1].append(sc)
        else:
            out.append([sc])
    return out


# ------------------------------------------------------------------------------------------------ reading

def fresh_href(href: str) -> str:
    """Re-sign a Planetary Computer blob URL: the SAS token from the search expires in under an hour, and a full
    run (or a slow network) can outlast it. planetary_computer caches tokens and renews them near expiry."""
    if "blob.core.windows.net" not in href:
        return href
    import planetary_computer
    return planetary_computer.sign(href.split("?", 1)[0])


def _warp_read(href: str, transform, width: int, height: int, window, resampling: str = "average", overview_level: int | None = 0, nodata=None):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.vrt import WarpedVRT
    rs = getattr(Resampling, resampling)
    href = fresh_href(href)
    kw = {} if overview_level is None else {"overview_level": overview_level}
    with rasterio.Env(**GDAL_ENV):
        try:
            src = rasterio.open(href, **kw)
        except Exception:  # some assets have fewer overviews
            src = rasterio.open(href)
        if window is not None:
            window = ((int(window[0][0]), int(window[0][1])), (int(window[1][0]), int(window[1][1])))
        with src, WarpedVRT(src, crs="EPSG:4326", transform=transform, width=int(width), height=int(height), resampling=rs,
                            src_nodata=src.nodata if nodata is None else nodata, nodata=0) as v:
            return v.read(1, window=window)


def read_s1_db(scene: Scene, transform, width, height, window, overview_level=0) -> np.ndarray:
    """VV backscatter in dB on the target grid window; NaN where the scene has no data."""
    a = _warp_read(scene.item.assets["vv"].href, transform, width, height, window, "average", overview_level).astype("float32")
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(a > 0, 10 * np.log10(a), np.nan).astype("float32")


def read_s2_water(scene: Scene, transform, width, height, window, overview_level=None) -> np.ndarray:
    """1 water, 0 dry, NaN cloud/no data, from MNDWI = (B03 - B11) / (B03 + B11) > 0."""
    a = scene.item.assets
    scl = _warp_read(a["SCL"].href, transform, width, height, window, "nearest", None)
    g = _warp_read(a["B03"].href, transform, width, height, window, "average", None).astype("float32")
    s = _warp_read(a["B11"].href, transform, width, height, window, "average", None).astype("float32")
    bad = np.isin(scl, S2_BAD_SCL) | (g <= 0) | (s <= 0)
    mndwi = (g - s) / np.maximum(g + s, 1)
    return np.where(bad, np.nan, (mndwi > 0).astype("float32"))


def worldcover_open(W, S, E, N, transform, width, height) -> np.ndarray | None:
    """Open ground (WorldCover 2021 v200) on the grid; None when it cannot be read."""
    try:
        cat = _client()
        items = list(cat.search(collections=["esa-worldcover"], bbox=[W, S, E, N], query={"esa_worldcover:product_version": {"eq": "2.0.0"}}).items())
        out = np.zeros((height, width), np.uint8)
        for i in items:
            a = _warp_read(i.assets["map"].href, transform, width, height, None, "mode", None, nodata=0)
            out = np.where(a > 0, a, out)
        return np.isin(out, OPEN_GROUND)
    except Exception as e:  # noqa: BLE001
        log.warning("worldcover unavailable (%s): validation uses the whole floodplain", e)
        return None


# ------------------------------------------------------------------------------------------------ per cell

@dataclass
class CellResult:
    cell: str
    platform: str | None
    date: str | None
    threshold: float | None
    how: str
    water: np.ndarray | None  # bool on the cell grid
    covered: np.ndarray | None  # bool: pixel had satellite data
    water_km2: float
    scenes: list


def process_cell(layer: Layer, s1: list[Scene], s2: list[Scene], overview_level: int = 0, max_scenes: int = 4) -> CellResult:
    from shapely.geometry import box
    W, S, E, N = layer.bounds
    win = floodplain_window(layer.floodplain)
    if win is None:
        return CellResult(layer.cell, None, None, None, "no floodplain", None, None, 0.0, [])
    rs, cs = win
    fp = layer.floodplain[rs, cs]
    cellbox = box(W, S, E, N)
    h, w = layer.code.shape
    window = ((rs.start, rs.stop), (cs.start, cs.stop))
    used: list[Scene] = []

    # Sentinel-1 first: newest scenes fill the pixels still empty
    db = np.full(fp.shape, np.nan, "float32")
    for sc in (x for x in s1 if x.geometry.intersects(cellbox)):
        if np.isfinite(db[fp]).mean() >= 0.99 or len(used) >= max_scenes:
            break
        t = time.time()
        try:
            a = read_s1_db(sc, layer.transform, w, h, window, overview_level)
        except Exception as e:  # noqa: BLE001
            log.warning("%s %s read failed: %s", layer.cell, sc.id, e)
            continue
        fill = np.isnan(db) & np.isfinite(a)
        if fill[fp].sum() < 1000:
            continue
        db[fill] = a[fill]
        used.append(sc)
        log.info("%s  S1 %s  +%.0f%% of floodplain  %.1fs", layer.cell, sc.datetime.strftime("%Y-%m-%d %H:%M"), 100 * fill[fp].mean(), time.time() - t)
    if used:
        thr, how = choose_threshold(db[fp])
        water_w = np.isfinite(db) & (db < thr) & fp
        covered_w = np.isfinite(db)
        platform = "sentinel-1"
    else:
        thr = None
        wat = np.full(fp.shape, np.nan, "float32")
        for sc in (x for x in s2 if x.geometry.intersects(cellbox)):
            if np.isfinite(wat[fp]).mean() >= 0.95 or len(used) >= max_scenes:
                break
            try:
                a = read_s2_water(sc, layer.transform, w, h, window)
            except Exception as e:  # noqa: BLE001
                log.warning("%s %s read failed: %s", layer.cell, sc.id, e)
                continue
            fill = np.isnan(wat) & np.isfinite(a)
            if fill[fp].sum() < 1000:
                continue
            wat[fill] = a[fill]
            used.append(sc)
            log.info("%s  S2 %s cloud %.0f%%  +%.0f%% of floodplain", layer.cell, sc.datetime.strftime("%Y-%m-%d"), sc.cloud_cover or 0, 100 * fill[fp].mean())
        if not used:
            return CellResult(layer.cell, None, None, None, "no scene in window", None, None, 0.0, [])
        water_w = (wat == 1) & fp
        covered_w = np.isfinite(wat)
        platform, how = "sentinel-2", "mndwi > 0"
    water = np.zeros(layer.code.shape, bool); water[rs, cs] = water_w
    covered = np.zeros(layer.code.shape, bool); covered[rs, cs] = covered_w
    lat_mid = (S + N) / 2
    plain = water & (layer.code != CODE_RIVER)
    for sc in used:
        sc.cells.append(layer.cell)
    newest = max(used, key=lambda s: s.datetime)
    return CellResult(layer.cell, platform, local_date(newest.datetime), thr, how, water, covered,
                      round(float(plain.sum()) * pixel_km2(lat_mid), 2), used)


# ------------------------------------------------------------------------------------------------ polygons

def water_polygons(water: np.ndarray, transform, min_area_km2: float = MIN_AREA_KM2, simplify: float = SIMPLIFY_DEG):
    """Vectorise a water mask; drop pieces under min_area_km2; simplify; round to 5 decimals. Returns a shapely MultiPolygon or None."""
    import shapely
    from rasterio import features
    from shapely.geometry import MultiPolygon, shape
    polys = []
    for geom, val in features.shapes(water.astype(np.uint8), mask=water, transform=transform, connectivity=4):
        if val != 1:
            continue
        p = shape(geom)
        lat = p.centroid.y
        area = p.area * KM_PER_DEG ** 2 * np.cos(np.radians(lat))
        if area < min_area_km2:
            continue
        p = p.simplify(simplify, preserve_topology=True)
        if p.is_empty:
            continue
        p = shapely.transform(p, lambda xy: np.round(xy, 5))
        if not p.is_valid:
            p = shapely.make_valid(p)
        for g in getattr(p, "geoms", [p]):
            if g.geom_type == "Polygon" and not g.is_empty:
                polys.append(g)
    return MultiPolygon(polys) if polys else None


def write_geojson(geom, path: Path, date: str, platform: str) -> int:
    from shapely.geometry import mapping
    fc = {"type": "FeatureCollection", "features": [] if geom is None else [
        {"type": "Feature", "properties": {"date": date, "platform": platform}, "geometry": mapping(geom)}]}
    path.parent.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(fc, separators=(",", ":"))
    path.write_text(txt)
    return len(gzip.compress(txt.encode()))


# ------------------------------------------------------------------------------------------------ validation

def gauge_levels_on(daily: pd.DataFrame, date: str, max_back_days: int = 2) -> tuple[dict, str | None]:
    """Readings of every mapped gauge on the nearest day at or before `date` (within max_back_days)."""
    d = pd.Timestamp(date)
    for k in range(max_back_days + 1):
        day = d - pd.Timedelta(days=k)
        if day in daily.index:
            row = daily.loc[day]
            lv = {g: float(row[g]) for g in GAUGES if g in row and pd.notna(row[g])}
            if lv:
                return lv, str(day.date())
    return {}, None


def mapped_gauges() -> list[tuple[str, dict]]:
    return [(g, v) for g, v in GAUGES.items() if v.get("map", True) is not False]


def validate_reach(gid: str, info: dict, layers_dir: Path, daily: pd.DataFrame, cells: dict[str, CellResult],
                   s1: list[Scene], s2: list[Scene], overview_level: int = 0, open_ground: bool = True) -> dict | None:
    """One gauge reach: the map at that day's levels against the satellite, in open floodplain outside the channel."""
    from rasterio.transform import rowcol
    lon, lat = info["lon"], info["lat"]
    W, S, E, N = lon - REACH_HALF, lat - REACH_HALF, lon + REACH_HALF, lat + REACH_HALF
    code, cb, tr = read_layers_box(layers_dir, W, S, E, N)
    h, w = code.shape
    plain = (code != CODE_NEVER) & (code != CODE_RIVER)
    if plain.sum() < 2000:
        log.info("reach %s: too little floodplain", gid)
        return None
    home = cells.get(cell_of(lon, lat))
    # water in the box: same source and threshold as the cell the gauge sits in when we have it
    from shapely.geometry import box as sbox
    bx = sbox(W, S, E, N)
    water = None; covered = None; date = None; platform = None
    # one satellite pass = consecutive frames a few seconds apart: stitch them, newest pass first (the gauge
    # cell's platform first), and use the first pass that covers 80 % of the reach's floodplain
    passes = group_passes([x for x in s1 if x.geometry.intersects(bx)]) + group_passes([x for x in s2 if x.geometry.intersects(bx)])
    if home is not None and home.platform:
        passes.sort(key=lambda p: (p[0].platform != home.platform, -p[0].datetime.timestamp()))
    for frames in passes:
        plat = frames[0].platform
        try:
            if plat == "sentinel-1":
                db = np.full((h, w), np.nan, "float32")
                for sc in frames:
                    a = read_s1_db(sc, tr, w, h, None, overview_level)
                    f = np.isnan(db) & np.isfinite(a)
                    db[f] = a[f]
                cov = np.isfinite(db)
                if cov[plain].mean() < 0.8:
                    continue
                thr = home.threshold if (home is not None and home.platform == "sentinel-1" and home.threshold is not None) else choose_threshold(db[plain | (code == CODE_RIVER)])[0]
                water = cov & (db < thr)
            else:
                wat = np.full((h, w), np.nan, "float32")
                for sc in frames:
                    a = read_s2_water(sc, tr, w, h, None)
                    f = np.isnan(wat) & np.isfinite(a)
                    wat[f] = a[f]
                cov = np.isfinite(wat)
                if cov[plain].mean() < 0.8:
                    continue
                water = wat == 1
        except Exception as e:  # noqa: BLE001
            log.warning("reach %s %s read failed: %s", gid, frames[0].id, e)
            continue
        covered, date, platform = cov, local_date(frames[0].datetime), plat
        break
    if water is None:
        log.info("reach %s: no scene covers it", gid)
        return None
    levels, used_day = gauge_levels_on(daily, date)
    if not levels:
        log.info("reach %s: no gauge readings near %s", gid, date)
        return None
    L = lut([(GAUGES[g]["chainage"], v) for g, v in levels.items() if GAUGES[g].get("map", True) is not False])
    stage = L[np.clip(cb.astype(int), 0, N_BINS - 1)]
    q = q_of_code(code)
    m = plain & covered
    if open_ground:
        og = worldcover_open(W, S, E, N, tr, w, h)
        if og is not None:
            m &= og
    km2 = pixel_km2(lat)
    mod = q <= stage
    sc_ = scores(mod, water, m, km2)
    off = best_offset(q, stage, water, m)
    r, c = rowcol(tr, lon, lat)
    return dict(area=gid, name=info["name"], date=date, platform=platform,
                level_m=round(levels[gid], 2) if gid in levels else None,
                **sc_, best_offset_m=off, confidence=confidence(sc_["csi"], sc_["seen_km2"]))


# ------------------------------------------------------------------------------------------------ main

def run(layers_dir: Path, daily_csv: Path, out: Path, days: int = 10, cells: list[str] | None = None,
        overview_level: int = 0, now: dt.datetime | None = None, validate: bool = True) -> dict:
    t0 = time.time()
    satdir = out / "sat"
    (satdir / "water").mkdir(parents=True, exist_ok=True)
    s1, s2 = search(days, now)
    all_cells = list_cells(layers_dir)
    todo = [c for c in all_cells if not cells or c in cells]
    results: dict[str, CellResult] = {}
    cell_rows, gz_total = [], 0
    for c in todo:
        t = time.time()
        layer = read_layer(layers_dir, c)
        r = process_cell(layer, s1, s2, overview_level)
        if r.water is not None:
            geom = water_polygons(r.water, layer.transform)
            gz = write_geojson(geom, satdir / "water" / f"{c}.geojson", r.date, r.platform)
            gz_total += gz
            cell_rows.append(dict(id=c, date=r.date, platform=r.platform, water_km2=r.water_km2, file=f"water/{c}.geojson"))
            log.info("%s done: %s %s threshold %s (%s), water %.1f km2, %d KB gz, %.0fs", c, r.platform, r.date,
                     "-" if r.threshold is None else f"{r.threshold:.1f} dB", r.how, r.water_km2, gz // 1024, time.time() - t)
        else:
            log.info("%s skipped: %s", c, r.how)
        r.water = r.covered = None  # free the big arrays; keep threshold and date for validation
        results[c] = r
        del layer
    used = {}
    for r in results.values():
        for sc in r.scenes:
            used[sc.id] = sc
    scenes = sorted(used.values(), key=lambda s: s.datetime, reverse=True)
    newest = scenes[0] if scenes else None
    plat = newest.platform if newest else "sentinel-1"
    date = local_date(newest.datetime) if newest else ""
    index = dict(
        generated=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        window_days=days,
        scenes=[dict(id=s.id, platform=s.platform, datetime=s.datetime.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                     cells=sorted(set(s.cells)), **({"cloud_cover": round(s.cloud_cover, 1)} if s.cloud_cover is not None else {})) for s in scenes],
        cells=cell_rows,
        method={k: v.format(date=date) for k, v in METHOD[plat].items()},
    )
    (satdir / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1))
    reaches = []
    if validate:
        daily = pd.read_csv(daily_csv, index_col=0, parse_dates=True)
        for gid, info in sorted(mapped_gauges(), key=lambda kv: -kv[1]["chainage"]):
            if cells and cell_of(info["lon"], info["lat"]) not in cells:
                continue
            t = time.time()
            try:
                row = validate_reach(gid, info, layers_dir, daily, results, s1, s2, overview_level)
            except Exception as e:  # noqa: BLE001
                log.warning("reach %s failed: %s", gid, e)
                row = None
            if row:
                reaches.append(row)
                log.info("reach %-15s %s %s level %s  seen %.1f km2 mapped %.1f  hit %.2f fa %.2f csi %.2f off %s  %s  %.0fs",
                         gid, row["platform"], row["date"], row["level_m"], row["seen_km2"], row["mapped_km2"], row["hit_rate"],
                         row["false_alarm"], row["csi"], row["best_offset_m"], row["confidence"], time.time() - t)
    validation = dict(generated=index["generated"], reaches=reaches)
    (satdir / "validation.json").write_text(json.dumps(validation, ensure_ascii=False, indent=1))
    log.info("satellite step: %d cells, %d scenes, %d reaches, water files %.0f KB gz, %.0fs",
             len(cell_rows), len(scenes), len(reaches), gz_total / 1024, time.time() - t0)
    return dict(index=index, validation=validation, gz_bytes=gz_total, seconds=round(time.time() - t0, 1))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--flood-layers", default=str(REPO_DIR / "cota-seed" / "terrain" / "flood_layers"))
    ap.add_argument("--daily", required=True, help="stations_daily.csv (gauge readings per day)")
    ap.add_argument("--out", required=True, help="writes <out>/sat/")
    ap.add_argument("--days", type=int, default=10)
    ap.add_argument("--cells", help="comma-separated cells, e.g. 26S058W (Asunción)")
    ap.add_argument("--overview", type=int, default=0, help="COG overview level for Sentinel-1 (0 = 20 m, 1 = 40 m)")
    ap.add_argument("--no-validate", action="store_true")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    res = run(Path(a.flood_layers), Path(a.daily), Path(a.out), a.days, a.cells.split(",") if a.cells else None, a.overview,
              validate=not a.no_validate)
    print(json.dumps(dict(cells=len(res["index"]["cells"]), scenes=len(res["index"]["scenes"]), reaches=len(res["validation"]["reaches"]),
                          water_kb_gz=round(res["gz_bytes"] / 1024), seconds=res["seconds"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
