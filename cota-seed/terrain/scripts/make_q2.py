"""Per-pixel layers for the flood map, on the 30 m FABDEM grid, all in "gauge reading" units
(the reading on the nearest gauges, interpolated along the river, at which water reaches that height):
  R  q = river level at which the pixel is under water AND joined to the river (0 = permanent river, 255 = never/no data)
  G  bits 0-6: distance along the river in 10 km bins; bit 7: low spot with no outlet where rain collects (>= 0.3 m deep)
  B  g = the ground itself (so: g <= river level < q means the ground is below the river but cut off by higher ground)
Codes for q and g: 1..254 -> -1 + 0.06*(v-1) m; 255 = above 14.2 m or no data."""
import glob, json, numpy as np, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from skimage.morphology import reconstruction
from scipy import ndimage
D = json.load(open("datums.json")); off = D["offset_dem_minus_local"]
gs = sorted(D["gauges"].values(), key=lambda g: g["chainage"])
gc = np.array([g["chainage"] for g in gs]); gz = np.array([g["zero"] + off for g in gs])
prof = json.load(open("zref_profile.json"))
occ_src = rasterio.open("gsw_occ_81m.tif")
def enc(v):
    e = np.full(v.shape, 255, np.uint8); ok = np.isfinite(v) & (v < 14.18)
    e[ok] = (np.clip(np.round((v[ok] + 1.0) / 0.06), 0, 253) + 1).astype(np.uint8); return e
for f in sorted(glob.glob("fp/fp_*.tif")):
    name = f.split("fp_")[1]
    with rasterio.open(f) as s: fp = s.read(1); meta = s.profile; tr = s.transform
    terr = rasterio.open(f.replace("fp_", "terr_")).read(1); ch = rasterio.open(f.replace("fp_", "ch_")).read(1)
    with WarpedVRT(occ_src, crs="EPSG:4326", transform=tr, width=3600, height=3600, resampling=Resampling.nearest) as v: occ = v.read(1)
    zref = np.interp(ch, prof["ch"], prof["z"]); zdat = np.interp(ch, gc, gz)
    q = fp + zref - zdat; g = terr + zref - zdat
    dem = terr + zref
    # rain ponding: fill closed hollows; water leaves at the river, at the tile edge and where there is no data
    big = 1e4; d = np.where(np.isfinite(dem), dem, -big).astype("float64")
    river = (occ >= 85) & np.isfinite(dem)
    seed = np.full(d.shape, big); seed[river] = d[river]
    edge = np.zeros(d.shape, bool); edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    edge |= ~np.isfinite(dem); seed[edge] = d[edge]
    filled = reconstruction(seed, np.maximum(d, seed.min()), method="erosion", footprint=np.ones((3, 3), bool))
    depth = np.where(np.isfinite(dem), filled - d, 0)
    pond = depth >= 0.3
    lab, n = ndimage.label(pond, np.ones((3, 3)))
    if n:
        size = ndimage.sum(pond, lab, np.arange(1, n + 1)); small = np.zeros(n + 1, bool); small[1:] = size < 4
        pond[small[lab]] = False
    eq, eg = enc(q), enc(g)
    eq[(occ >= 85) & np.isfinite(fp)] = 0
    cb = np.where(np.isfinite(ch), np.clip(np.round(ch / 10.0), 0, 127), 127).astype(np.uint8) | (pond.astype(np.uint8) << 7)
    meta.update(dtype="uint8", count=3, nodata=None, compress="deflate")
    with rasterio.open(f"q/q_{name}", "w", **meta) as o: o.write(eq, 1); o.write(cb, 2); o.write(eg, 3)
    print(name, "flood px", int((eq < 255).sum()), "pond px", int(pond.sum()), flush=True)
