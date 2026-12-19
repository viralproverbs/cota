"""Flood data tiles for the map (port of cota-seed/terrain/scripts/make_tiles_all.py).

Input: the 1°×1° GeoTIFFs `q_*.tif` (EPSG:4326, 1 arc-second). Band 1 is the flood-level code (0 permanent river,
1–254 = −1 + 0.06·(v−1) m on the local gauge, 255 never / no data), band 2 is the chainage bin (bits 0–6, 10 km
from the confluence) with bit 7 the rain-ponding flag, band 3 is the ground on the same scale.

Output: web-mercator PNG tiles z7–z12, `{z}/{x}/{y}.png`, RGB = the three bands, plus `index.json` listing them.
z12 is a nearest-cell lookup per pixel centre straight from the source files (reprojecting each 1° file on its own
zero-filled the file edges and left strips of missing flood data; the lookup has no such edges). Lower zooms are
the lower median of each 2×2 block, so a coarse tile never shows more flooding than its children.

Rules applied at z12, as in the seed:
- codes above 12 m on the gauge become 255 (no scenario reaches them);
- the ground is kept only where it is below the flood level, so the engine can colour "below the river but cut off".
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import os
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np

CODE_NEVER = 255
CHAIN_NONE = 127
MAX_LEVEL_M = 12.0
CODE_LIMIT = int(round((MAX_LEVEL_M + 1) / 0.06)) + 1  # 218
DATA_ZOOM = 12
MIN_ZOOM = 7
R = 6378137.0


@dataclass
class File:
    path: str
    left: float
    bottom: float
    right: float
    top: float
    x0: float  # transform.c
    y0: float  # transform.f
    dx: float  # transform.a (> 0)
    dy: float  # transform.e (< 0)
    width: int
    height: int
    data: np.ndarray  # (3, H, W) uint8


class Source:
    """All GeoTIFFs in memory (the twenty files are 777 MB uncompressed; CI runners have room)."""

    def __init__(self, paths: list[str]):
        import rasterio

        self.files: list[File] = []
        for p in sorted(paths):
            with rasterio.open(p) as s:
                b = s.bounds
                t = s.transform
                self.files.append(File(p, b.left, b.bottom, b.right, b.top, t.c, t.f, t.a, t.e, s.width, s.height, s.read()))
        if not self.files:
            raise SystemExit("no GeoTIFFs found")

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        return (min(f.left for f in self.files), min(f.bottom for f in self.files),
                max(f.right for f in self.files), max(f.top for f in self.files))

    def lookup(self, lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
        """Nearest source cell for arrays of lon/lat (same shape). Returns (3, *shape), 255/127/255 where no file."""
        out = np.full((3,) + lon.shape, CODE_NEVER, np.uint8)
        out[1] = CHAIN_NONE
        lo_lon, lo_lat, hi_lon, hi_lat = float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())
        for f in self.files:
            if hi_lon < f.left or lo_lon >= f.right or hi_lat <= f.bottom or lo_lat > f.top:
                continue
            m = (lon >= f.left) & (lon < f.right) & (lat > f.bottom) & (lat <= f.top)
            if not m.any():
                continue
            col = ((lon[m] - f.x0) / f.dx).astype(int)
            row = ((lat[m] - f.y0) / f.dy).astype(int)
            ok = (col >= 0) & (col < f.width) & (row >= 0) & (row < f.height)
            vals = f.data[:, row.clip(0, f.height - 1), col.clip(0, f.width - 1)]
            tgt = np.nonzero(m)
            out[:, tgt[0][ok], tgt[1][ok]] = vals[:, ok]
        return out


def tile_lonlat(x: int, y: int, z: int = DATA_ZOOM) -> tuple[np.ndarray, np.ndarray]:
    """lon/lat of the 256×256 pixel centres of a web-mercator tile."""
    n = 2 ** z
    size = 2 * math.pi * R / n
    left = -math.pi * R + x * size
    top = math.pi * R - y * size
    r = size / 256
    mx = left + (np.arange(256) + 0.5) * r
    my = top - (np.arange(256) + 0.5) * r
    lon = np.degrees(mx / R)
    lat = np.degrees(2 * np.arctan(np.exp(my / R)) - np.pi / 2)
    return np.meshgrid(lon, lat)


def z12_raw(src: Source, x: int, y: int) -> np.ndarray:
    lon, lat = tile_lonlat(x, y)
    return src.lookup(lon, lat)


def apply_rules(a: np.ndarray) -> np.ndarray:
    a = a.copy()
    a[0][(a[0] > CODE_LIMIT) & (a[0] != CODE_NEVER)] = CODE_NEVER
    a[2] = np.where((a[2] < a[0]) & (a[2] <= CODE_LIMIT) & (a[0] != 0), a[2], CODE_NEVER)
    return a


def has_data(a: np.ndarray) -> bool:
    return not ((a[0] == CODE_NEVER) & (a[2] == CODE_NEVER) & ((a[1] & 128) == 0)).all()


def _lower_median(block4: np.ndarray) -> np.ndarray:
    return np.sort(block4, axis=0)[1]


def downsample(kids: dict[tuple[int, int], np.ndarray]) -> np.ndarray:
    """Parent tile from up to four children keyed (dx, dy); missing children count as no data."""
    full = np.full((3, 512, 512), CODE_NEVER, np.uint8)
    full[1] = CHAIN_NONE
    for (dx, dy), a in kids.items():
        full[:, dy * 256:(dy + 1) * 256, dx * 256:(dx + 1) * 256] = a
    blocks = full.reshape(3, 256, 2, 256, 2).transpose(0, 2, 4, 1, 3).reshape(3, 4, 256, 256)
    q, c, g = blocks[0], blocks[1], blocks[2]
    cc = (np.min(c & 127, axis=0) | (((c >> 7).sum(0) >= 2).astype(np.uint8) << 7)).astype(np.uint8)
    return np.stack([_lower_median(q), cc, _lower_median(g)])


def _save(a: np.ndarray, path: Path) -> int:
    from PIL import Image

    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.moveaxis(a, 0, -1).copy(), "RGB").save(path, compress_level=9)
    return path.stat().st_size


def build(paths: list[str], out: str | Path, zmin: int = MIN_ZOOM, log=print) -> dict:
    import mercantile

    t0 = time.time()
    out = Path(out)
    src = Source(paths)
    w, s, e, n = src.bounds
    # tiles() treats bounds as exclusive on the east/north edge; nudge inward so the edge row is included
    z12 = list(mercantile.tiles(w, s, e - 1e-9, n - 1e-9, [DATA_ZOOM]))
    log(f"{len(src.files)} files, bounds {w} {s} {e} {n}, {len(z12)} candidate z12 tiles")
    level: dict[tuple[int, int], np.ndarray] = {}
    written: list[list[int]] = []
    size = {z: 0 for z in range(zmin, DATA_ZOOM + 1)}
    for i, t in enumerate(z12):
        a = apply_rules(z12_raw(src, t.x, t.y))
        if not has_data(a):
            continue
        level[(t.x, t.y)] = a
        size[DATA_ZOOM] += _save(a, out / str(DATA_ZOOM) / str(t.x) / f"{t.y}.png")
        written.append([DATA_ZOOM, t.x, t.y])
        if (i + 1) % 500 == 0:
            log(f"  z12 {i + 1}/{len(z12)} candidates, {len(level)} kept, {time.time() - t0:.0f} s")
    src.files.clear()
    log(f"z12 {len(level)} tiles, {time.time() - t0:.0f} s")
    for z in range(DATA_ZOOM - 1, zmin - 1, -1):
        parents: dict[tuple[int, int], dict[tuple[int, int], np.ndarray]] = {}
        for (x, y), a in level.items():
            parents.setdefault((x // 2, y // 2), {})[(x % 2, y % 2)] = a
        level = {}
        for (px, py), kids in parents.items():
            a = downsample(kids)
            level[(px, py)] = a
            size[z] += _save(a, out / str(z) / str(px) / f"{py}.png")
            written.append([z, px, py])
        log(f"z{z} {len(level)} tiles")
    written.sort()
    (out / "index.json").write_text(json.dumps(written, separators=(",", ":")))
    counts = {}
    for z, _, _ in written:
        counts[z] = counts.get(z, 0) + 1
    stats = dict(tiles=len(written), per_zoom=counts, bytes_per_zoom=size, total_mb=round(sum(size.values()) / 1e6, 1),
                 seconds=round(time.time() - t0, 1), bounds=[w, s, e, n])
    log(json.dumps(stats))
    return stats


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", required=True, help="folder with q_*.tif")
    ap.add_argument("--out", required=True, help="output folder ({z}/{x}/{y}.png + index.json)")
    ap.add_argument("--zmin", type=int, default=MIN_ZOOM)
    a = ap.parse_args(argv)
    paths = sorted(glob.glob(os.path.join(a.src, "q_*.tif")))
    build(paths, a.out, a.zmin)


if __name__ == "__main__":
    main()
