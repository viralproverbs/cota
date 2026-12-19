"""Terrain for the flood map, one 1-degree FABDEM tile at a time (with padding so water can reach across edges).

For every 30 m pixel near the Paraguay River it stores:
  fp  = the river level (m, on a reference surface that slopes with the river) at which the pixel is under water
        AND joined to the river by a path of water (morphological reconstruction from the channel)
  ch  = distance along the river (km from the Paraguay-Parana confluence) of the nearest channel point
Reference surface Zref(ch): the river's own water surface in the terrain model, smoothed and forced to fall
downstream. Each gauge's zero is later placed on it by calibration against satellite water (calibrate.py).
"""
import glob, json, os, sys, zipfile, numpy as np, rasterio
from rasterio.windows import from_bounds
from rasterio.warp import reproject, Resampling
from scipy import ndimage
from skimage.morphology import reconstruction

DEMDIR = "/home/claude/dem/tiles"; OUT = "/home/claude/geo/fp"; os.makedirs(OUT, exist_ok=True)
PAD = 0.12
occ_src = rasterio.open("/home/claude/geo/gsw_occ_81m.tif")
chain = np.load("/home/claude/geo/chain_dist.npy"); chan = np.load("/home/claude/geo/channel.npy")

# nearest-channel chainage and distance-to-channel on the 81 m grid
CH81 = np.load("/home/claude/geo/ch81.npy"); DIST81 = np.load("/home/claude/geo/dist81.npy")  # km along river / km to channel

def on_81(arr, dst_shape, dst_tr):
    out = np.empty(dst_shape, "float32")
    reproject(arr, out, src_transform=occ_src.transform, src_crs="EPSG:4326", dst_transform=dst_tr, dst_crs="EPSG:4326",
              resampling=Resampling.bilinear)
    return out

def zref_profile():
    """Water surface of the river in the terrain model, by chainage: median per 2 km, monotone, smoothed."""
    f = "/home/claude/geo/zref_profile.json"
    return json.load(open(f))

def tile_mosaic(W, S, E, N):
    """read FABDEM for a box (tiles may be several)"""
    tr = rasterio.transform.from_origin(W, N, 1 / 3600, 1 / 3600)
    w = int(round((E - W) * 3600)); h = int(round((N - S) * 3600))
    out = np.full((h, w), np.nan, "float32")
    for f in glob.glob(DEMDIR + "/*.tif"):
        with rasterio.open(f) as s:
            b = s.bounds
            if b.right <= W or b.left >= E or b.top <= S or b.bottom >= N: continue
            tmp = np.full((h, w), np.nan, "float32")
            reproject(rasterio.band(s, 1), tmp, src_nodata=s.nodata, dst_nodata=np.nan, dst_transform=tr, dst_crs="EPSG:4326",
                      resampling=Resampling.nearest)
            m = np.isfinite(tmp); out[m] = tmp[m]
    return out, tr

def process(lat_top, lon_left, prof):
    W, N = lon_left, lat_top; E, S = lon_left + 1, lat_top - 1
    Wp, Sp, Ep, Np = W - PAD, S - PAD, E + PAD, N + PAD
    dem, tr = tile_mosaic(Wp, Sp, Ep, Np)
    shape = dem.shape
    ch = on_81(CH81, shape, tr); dkm = on_81(DIST81, shape, tr)
    occ = np.empty(shape, "uint8")
    reproject(rasterio.band(occ_src, 1), occ, dst_transform=tr, dst_crs="EPSG:4326", resampling=Resampling.nearest)
    near = dkm < 45
    if not near.any(): return None
    zr = np.interp(ch, prof["ch"], prof["z"]).astype("float32")
    terr = dem - zr
    big = 999.0
    t = np.where(np.isfinite(terr) & near, terr, big).astype("float64")
    seeds_mask = (occ >= 80) & (dkm < 1.0) & np.isfinite(terr)
    seed = np.full(shape, big); seed[seeds_mask] = t[seeds_mask]
    fp = reconstruction(seed, t, method="erosion", footprint=np.ones((3, 3), bool)).astype("float32")
    fp[fp >= big - 1] = np.nan
    # crop padding
    r0 = int(round(PAD * 3600)); c0 = r0
    sl = (slice(r0, r0 + 3600), slice(c0, c0 + 3600))
    out_tr = rasterio.transform.from_origin(W, N, 1 / 3600, 1 / 3600)
    prof_o = dict(driver="GTiff", height=3600, width=3600, count=1, crs="EPSG:4326", transform=out_tr, compress="deflate", tiled=True)
    name = f"{abs(int(S)):02d}S{abs(int(W)):03d}W"
    with rasterio.open(f"{OUT}/fp_{name}.tif", "w", dtype="float32", nodata=np.nan, **prof_o) as d: d.write(fp[sl], 1)
    with rasterio.open(f"{OUT}/terr_{name}.tif", "w", dtype="float32", nodata=np.nan, **prof_o) as d:
        d.write(np.where(near, terr, np.nan)[sl].astype("float32"), 1)
    with rasterio.open(f"{OUT}/ch_{name}.tif", "w", dtype="float32", nodata=np.nan, **prof_o) as d: d.write(np.where(near, ch, np.nan)[sl], 1)
    return name

if __name__ == "__main__":
    prof = zref_profile()
    jobs = [tuple(map(float, a.split(","))) for a in sys.argv[1:]]
    for lat_top, lon_left in jobs:
        print(process(lat_top, lon_left, prof), flush=True)
