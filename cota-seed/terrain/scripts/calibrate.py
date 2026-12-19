"""Place each gauge's zero on the terrain by matching modelled water to water seen by Sentinel-2.

For a gauge, on a day with satellite image and gauge reading s, the model wets a pixel when
fp <= s - s_ref, where fp is the terrain flood level relative to the river reference surface (dem_prep.py)
and s_ref is the gauge reading at which the river stands at that reference surface. s_ref is the one unknown:
it is chosen to give the best agreement (critical success index) with the satellite water, over all images,
in open ground only (no forest or buildings, where the satellite cannot see water) and outside the permanent channel.
Output: calib.json {gauge: {s_ref, csi, n_images, per-image scores}}"""
import json, os, sys, numpy as np, pandas as pd, rasterio, pystac, planetary_computer, pystac_client, warnings
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.windows import from_bounds
warnings.filterwarnings("ignore")

GAUGES = {  # chainage km, lon, lat
    "bahia-negra": (1203.8, -58.167569, -20.229764), "fuerte-olimpo": (1045.2, -57.869614, -21.043411),
    "isla-margarita": (952.8, -57.893181, -21.691728), "vallemi": (881.1, -57.958864, -22.158211),
    "concepcion": (673.2, -57.454594, -23.407464), "rosario": (515.7, -57.146, -24.448525),
    "asuncion": (373.7, -57.640603, -25.275981), "villeta": (340.5, -57.575511, -25.505678),
    "alberdi": (207.0, -58.138256, -26.182961), "pilar": (94.1, -58.328864, -26.869061), "humaita": (50.7, -58.50222, -27.07)}
HALF = 0.10
FP = "/home/claude/geo/fp"
st = pd.read_csv("/home/claude/v3/stations_daily.csv", index_col=0, parse_dates=True)
items = pystac.ItemCollection.from_file("/home/claude/geo/s2_2026_items.json")
cat = pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=planetary_computer.sign_inplace)

def tilename(lon, lat):
    return f"{int(np.ceil(-lat)):02d}S{int(np.ceil(-lon)):03d}W"

def read_local(kind, W, S, E, N):
    """mosaic our 1-arcsec products over a box"""
    tr = rasterio.transform.from_origin(W, N, 1 / 3600, 1 / 3600)
    w = int(round((E - W) * 3600)); h = int(round((N - S) * 3600)); out = np.full((h, w), np.nan, "float32")
    for lon in (W, E):
        for lat in (S, N):
            f = f"{FP}/{kind}_{tilename(lon, lat)}.tif"
            try:
                with rasterio.open(f) as s, WarpedVRT(s, crs="EPSG:4326", transform=tr, width=w, height=h, resampling=Resampling.nearest, nodata=np.nan) as v:
                    a = v.read(1); m = np.isfinite(a); out[m] = a[m]
            except rasterio.errors.RasterioIOError:
                pass
    return out, tr

def read_remote(href, tr, w, h, resampling=Resampling.bilinear):
    with rasterio.open(href) as s, WarpedVRT(s, crs="EPSG:4326", transform=tr, width=w, height=h, resampling=resampling) as v:
        return v.read(1)

def worldcover(W, S, E, N, tr, w, h):
    it = list(cat.search(collections=["esa-worldcover"], bbox=[W, S, E, N], query={"esa_worldcover:product_version": {"eq": "2.0.0"}}).items())
    out = np.zeros((h, w), "uint8")
    for i in it:
        a = read_remote(planetary_computer.sign(i.assets["map"].href), tr, w, h, Resampling.mode)
        out = np.where(a > 0, a, out)
    return out

def main(names):
    res = json.load(open("calib.json")) if len(sys.argv) > 2 and sys.argv[2] == "append" else {}
    for g in names:
        ch, lon, lat = GAUGES[g]
        W, S, E, N = lon - HALF, lat - HALF, lon + HALF, lat + HALF
        fp, tr = read_local("fp", W, S, E, N); h, w = fp.shape
        occ_src = rasterio.open("/home/claude/geo/gsw_occ_81m.tif")
        with WarpedVRT(occ_src, crs="EPSG:4326", transform=tr, width=w, height=h, resampling=Resampling.nearest) as v: occ = v.read(1)
        wc = worldcover(W, S, E, N, tr, w, h)
        openland = np.isin(wc, [20, 30, 40, 60, 80, 90, 100])
        evalm = openland & np.isfinite(fp) & (occ < 80) & (fp < 12)
        if g not in st or evalm.sum() < 5000: print(g, "skip"); continue
        cand = []
        for it in items:
            b = it.bbox
            if b[2] < W or b[0] > E or b[3] < S or b[1] > N: continue
            d = pd.Timestamp(it.datetime.date())
            s = st[g].get(d, np.nan)
            if np.isfinite(s): cand.append((it, d, float(s), it.properties["eo:cloud_cover"]))
        # spread over the range of levels, favour clear and high-water images
        cand.sort(key=lambda x: (-x[2]))
        top = max(c[2] for c in cand) if cand else 0
        pick = []
        for c in cand:  # every image near the highest water first, then a few lower ones
            key = round(c[2] * 2) / 2
            if c[3] < 25 and (c[2] >= top - 1.5 or sum(1 for p in pick if round(p[2] * 2) / 2 == key) < 2): pick.append(c)
            if len(pick) >= 16: break
        scenes = []
        for it, d, s, cc in pick:
            cf = f"/home/claude/geo/s2cache/{g}_{it.id}.npz"
            if os.path.exists(cf):
                z = np.load(cf); scl, g3, b11 = z["scl"], z["g3"].astype("float32"), z["b11"].astype("float32")
            else:
                it = planetary_computer.sign(it)
                try:
                    scl = read_remote(it.assets["SCL"].href, tr, w, h, Resampling.nearest)
                    g3 = read_remote(it.assets["B03"].href, tr, w, h).astype("float32")
                    b11 = read_remote(it.assets["B11"].href, tr, w, h).astype("float32")
                except Exception as e:
                    print(g, d.date(), "read fail", e); continue
                np.savez_compressed(cf, scl=scl, g3=g3.astype("uint16"), b11=b11.astype("uint16"))
            bad = np.isin(scl, [0, 1, 3, 8, 9, 10])
            mndwi = (g3 - b11) / np.maximum(g3 + b11, 1)
            water = mndwi > 0.0
            m = evalm & ~bad
            if m.sum() < 0.5 * evalm.sum(): continue
            scenes.append((d, s, water, m))
            print(g, d.date(), "level", s, "clear", round(m.sum() / evalm.sum(), 2), "water share", round(float(water[m].mean()), 3), flush=True)
        if not scenes: print(g, "no usable images"); continue
        grid = np.arange(-4, 8.01, 0.05); best = None; per = []
        use = scenes  # all levels: low-water images pin the banks, where the satellite sees water reliably
        for sr in grid:
            tp = fpn = fn = 0
            for d, s, water, m in use:
                mod = fp <= (s - sr)
                tp += int((mod & water & m).sum()); fpn += int((mod & ~water & m).sum()); fn += int((~mod & water & m).sum())
            csi = tp / max(tp + fpn + fn, 1)
            per.append(csi)
            if best is None or csi > best[1]: best = (float(sr), csi)
        sr = best[0]
        detail = []
        for d, s, water, m in scenes:
            mod = fp <= (s - sr)
            tp = int((mod & water & m).sum()); fpn = int((mod & ~water & m).sum()); fn = int((~mod & water & m).sum())
            detail.append(dict(date=str(d.date()), level=s, csi=round(tp / max(tp + fpn + fn, 1), 3),
                               hit=round(tp / max(tp + fn, 1), 3), false_alarm=round(fpn / max(tp + fpn, 1), 3)))
        # how sharp is the optimum: range of s_ref within 0.02 CSI of the best
        ok = grid[np.array(per) >= best[1] - 0.02]
        res[g] = dict(chainage=ch, s_ref=sr, csi=round(best[1], 3), n_used=len(use), s_ref_range=[float(ok.min()), float(ok.max())], images=detail)
        print(g, "s_ref", sr, "csi", round(best[1], 3), "range", ok.min(), ok.max(), flush=True)
        json.dump(res, open("calib.json", "w"), indent=1)

if __name__ == "__main__":
    main(sys.argv[1].split(",") if len(sys.argv) > 1 else list(GAUGES))
