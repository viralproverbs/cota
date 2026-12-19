"""Web-map tiles: data (R = flood-level code, G = chainage bin) at z12 from the 30 m grid, lower zooms by 2x2 lower-median;
base imagery z7-z8 by downsampling z9."""
import glob, json, os, numpy as np, rasterio, mercantile
from rasterio.warp import reproject, Resampling
from PIL import Image
ts = json.load(open("tileset_all.json"))
srcs = []
for f in sorted(glob.glob("q/q_*.tif")):
    s = rasterio.open(f); srcs.append((s, s.bounds))
import shutil; shutil.rmtree("tiles_all/data", ignore_errors=True); os.makedirs("tiles_all/data/12", exist_ok=True)
SRC = [(s, s.read()) for s, sb in srcs]
def z12(x, y):
    """direct nearest-cell lookup per pixel centre (reproject() filled the area outside each 1-degree file with zeros,
    which wiped out strips of flood data along the file edges)"""
    b = mercantile.xy_bounds(x, y, 12); r = (b.right - b.left) / 256
    mx = b.left + (np.arange(256) + 0.5) * r; my = b.top - (np.arange(256) + 0.5) * r
    lon = np.degrees(mx / 6378137.0); lat = np.degrees(2 * np.arctan(np.exp(my / 6378137.0)) - np.pi / 2)
    LON, LAT = np.meshgrid(lon, lat)
    out = np.full((3, 256, 256), 255, np.uint8); out[1] = 127
    for s, arr in SRC:
        sb = s.bounds
        m = (LON >= sb.left) & (LON < sb.right) & (LAT > sb.bottom) & (LAT <= sb.top)
        if not m.any(): continue
        col = ((LON[m] - s.transform.c) / s.transform.a).astype(int); row = ((LAT[m] - s.transform.f) / s.transform.e).astype(int)
        ok = (col >= 0) & (col < s.width) & (row >= 0) & (row < s.height)
        vals = arr[:, row.clip(0, s.height - 1), col.clip(0, s.width - 1)]
        tgt = np.where(m); sel = ok
        out[:, tgt[0][sel], tgt[1][sel]] = vals[:, sel]
    return out
def save(arr, path):
    rgb = np.moveaxis(arr, 0, -1).copy()
    Image.fromarray(rgb, "RGB").save(path, compress_level=9)
tiles = {}
for x, y in ts["12"]:
    a = z12(x, y)
    lim = int(round((12.0 + 1) / 0.06)) + 1  # nothing above 12 m on a gauge is ever reached in the scenarios
    a[0][(a[0] > lim) & (a[0] != 255)] = 255
    a[2] = np.where((a[2] < a[0]) & (a[2] <= lim) & (a[0] != 0), a[2], 255)  # keep the ground only where it is below the flood level
    if ((a[0] == 255) & (a[2] == 255) & ((a[1] & 128) == 0)).all(): continue
    tiles[(12, x, y)] = a
print("z12", len(tiles), flush=True)
def lower_median(block4):
    s = np.sort(block4, axis=0); return s[1]
for z in (11, 10, 9, 8, 7):
    parents = {}
    for (zz, x, y), a in list(tiles.items()):
        if zz != z + 1: continue
        px, py = x // 2, y // 2; parents.setdefault((px, py), []).append((x % 2, y % 2, a))
    for (px, py), kids in parents.items():
        full = np.full((3, 512, 512), 255, np.uint8); full[1] = 127
        for dx, dy, a in kids: full[:, dy*256:(dy+1)*256, dx*256:(dx+1)*256] = a
        q = full[0].reshape(256, 2, 256, 2).transpose(1, 3, 0, 2).reshape(4, 256, 256)
        c = full[1].reshape(256, 2, 256, 2).transpose(1, 3, 0, 2).reshape(4, 256, 256)
        g = full[2].reshape(256, 2, 256, 2).transpose(1, 3, 0, 2).reshape(4, 256, 256)
        cc = (np.min(c & 127, axis=0) | (((c >> 7).sum(0) >= 2).astype(np.uint8) << 7)).astype(np.uint8)
        tiles[(z, px, py)] = np.stack([lower_median(q), cc, lower_median(g)])
    print("z", z, len(parents), flush=True)
for (z, x, y), a in tiles.items():
    os.makedirs(f"tiles_all/data/{z}", exist_ok=True); save(a, f"tiles_all/data/{z}/{x}_{y}.png")
json.dump(sorted([list(k) for k in tiles]), open("tiles_all/data_index.json", "w"))
