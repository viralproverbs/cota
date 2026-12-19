"""Topographic base map for the whole river region, from FABDEM (30 m bare earth): elevation colours, hill shading,
contour lines and permanent water. Web-mercator tiles z7-z12 as JPEG in topo/{z}_{x}_{y}.jpg."""
import glob, os, sys, numpy as np, rasterio, mercantile
from rasterio.merge import merge
from rasterio.warp import reproject, Resampling
from PIL import Image
W, S, E, N = -59.0, -27.6, -56.9, -20.0
OUT = "topo"; os.makedirs(OUT, exist_ok=True)
dems = [rasterio.open(f) for f in glob.glob("./dem_tiles/*.tif")]
occ = rasterio.open("gsw_occ_81m.tif")
STOPS = np.array([30, 50, 65, 85, 110, 150, 220, 320, 500.0])
COLS = np.array([(52, 118, 92), (78, 148, 96), (122, 176, 104), (176, 200, 118), (222, 216, 140), (226, 186, 120),
                 (200, 142, 92), (168, 108, 80), (150, 130, 122)], float)
INT = {14: 2, 13: 2, 12: 5, 11: 10, 10: 20, 9: 40}

def tint(e):
    out = np.empty(e.shape + (3,))
    for c in range(3): out[..., c] = np.interp(e, STOPS, COLS[:, c])
    return out

def render(dem, z, water):
    """dem: (258,258) metres incl. 1 px margin; returns 256x256x3 uint8"""
    px = 156543.03 / 2 ** z * np.cos(np.radians(-24))  # metres per pixel (mid-latitude, fine for shading)
    d = np.where(np.isfinite(dem), dem, np.nanmean(dem) if np.isfinite(dem).any() else 0)
    gy, gx = np.gradient(d, px)
    ex = 3.0 if z >= 13 else (4.0 if z >= 11 else 6.0)  # flat country: exaggerate relief so it reads
    slope = np.arctan(ex * np.hypot(gx, gy)); asp = np.arctan2(-gx, gy)
    shade = np.zeros_like(d)
    for az, w in ((315, 0.5), (270, 0.25), (0, 0.25)):  # soft multi-direction light
        a = np.radians(az); alt = np.radians(45)
        shade += w * (np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(a - asp))
    shade = np.clip(shade, 0, 1)
    rgb = tint(d) * (0.62 + 0.5 * shade[..., None])
    if z in INT:  # contour lines: where the elevation band changes between neighbours
        k = np.floor(d / INT[z])
        line = (k[1:-1, 1:-1] != k[1:-1, 2:]) | (k[1:-1, 1:-1] != k[2:, 1:-1])
        idx = line & (np.floor(d[1:-1, 1:-1] / (INT[z] * 5)) != np.floor(np.maximum(d[1:-1, 2:], d[2:, 1:-1]) / (INT[z] * 5)))
        core = rgb[1:-1, 1:-1]
        core[line] *= 0.78; core[idx] *= 0.82
    rgb = rgb[1:-1, 1:-1]
    rgb[water] = (rgb[water] * 0.25 + np.array([52, 98, 158]) * 0.75)
    rgb[~np.isfinite(dem[1:-1, 1:-1])] = (225, 225, 220)
    return np.clip(rgb, 0, 255).astype(np.uint8)

def block(x10, y10):
    b = mercantile.bounds(x10, y10, 10); m = 0.02
    src = [s for s in dems if not (s.bounds.right < b.west - m or s.bounds.left > b.east + m or s.bounds.top < b.south - m or s.bounds.bottom > b.north + m)]
    if not src: return 0
    arr, tr = merge(src, bounds=(b.west - m, b.south - m, b.east + m, b.north + m), nodata=-9999)
    a = arr[0].astype("float32"); a[a == -9999] = np.nan
    n = 0
    for z in (10, 11, 12):
        for t in mercantile.children(mercantile.Tile(x10, y10, 10), zoom=z) if z > 10 else [mercantile.Tile(x10, y10, 10)]:
            tb = mercantile.xy_bounds(t); r = (tb.right - tb.left) / 256
            dtr = rasterio.transform.from_origin(tb.left - r, tb.top + r, r, r)
            dem = np.full((258, 258), np.nan, "float32")
            reproject(a, dem, src_transform=tr, src_crs="EPSG:4326", dst_transform=dtr, dst_crs="EPSG:3857",
                      src_nodata=np.nan, dst_nodata=np.nan, resampling=Resampling.bilinear if z == 12 else Resampling.average)
            wo = np.zeros((256, 256), "uint8")
            reproject(rasterio.band(occ, 1), wo, dst_transform=rasterio.transform.from_origin(tb.left, tb.top, r, r), dst_crs="EPSG:3857",
                      resampling=Resampling.nearest if z == 12 else Resampling.average)
            if not np.isfinite(dem).any(): continue
            Image.fromarray(render(dem, z, wo >= 60)).save(f"{OUT}/{z}_{t.x}_{t.y}.jpg", quality=82)
            n += 1
    return n

if __name__ == "__main__":
    tiles = list(mercantile.tiles(W, S, E, N, [10]))
    part, of = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (0, 1)
    for i, t in enumerate(tiles):
        if i % of != part: continue
        print(t.x, t.y, block(t.x, t.y), flush=True)
