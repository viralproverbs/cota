"""Check the map against water seen by Sentinel-2 on the highest-water clear days we have (Dec 2026 where possible).
Open ground only (no forest/buildings), permanent river excluded. Reports, per gauge window: share of satellite water
the map also floods (hit rate) and share of the map's flooded ground the satellite saw as water."""
import glob, json, os, numpy as np, pandas as pd, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
import calibrate as C
st = pd.read_csv("/home/claude/v3/stations_daily.csv", index_col=0, parse_dates=True)
D = json.load(open("datums.json"))["gauges"]
gs = sorted(D.items(), key=lambda kv: kv[1]["chainage"])
def stage_at(ch, day):
    xs = [v["chainage"] for k, v in gs]; ys = [st[k].get(day, np.nan) for k, v in gs]
    ok = [i for i, y in enumerate(ys) if np.isfinite(y)]
    return np.interp(ch, [xs[i] for i in ok], [ys[i] for i in ok])
def read_q(W, S, E, N):
    tr = rasterio.transform.from_origin(W, N, 1/3600, 1/3600); w = int(round((E-W)*3600)); h = int(round((N-S)*3600))
    code = np.full((h, w), 255, np.uint8); cb = np.full((h, w), 255, np.uint8)
    for f in glob.glob("q/q_*.tif"):
        with rasterio.open(f) as s:
            b = s.bounds
            if b.right < W or b.left > E or b.top < S or b.bottom > N: continue
            with WarpedVRT(s, crs="EPSG:4326", transform=tr, width=w, height=h, resampling=Resampling.nearest) as v:
                a = v.read(); m = a[0] != 255; code[m] = a[0][m]; cb[m] = a[1][m]
    return code, cb, tr, w, h
rows = []
for g, (ch, lon, lat) in C.GAUGES.items():
    W, S, E, N = lon - C.HALF, lat - C.HALF, lon + C.HALF, lat + C.HALF
    files = sorted(glob.glob(f"s2cache/{g}_*.npz"))
    if not files: continue
    code, cb, tr, w, h = read_q(W, S, E, N)
    wc = C.worldcover(W, S, E, N, tr, w, h); openland = np.isin(wc, [20, 30, 40, 60, 80, 90, 100])
    best = None
    for f in files:
        it = os.path.basename(f)[len(g)+1:-4]; d = pd.Timestamp(it.split("_")[2][:8])
        z = np.load(f); scl = z["scl"]; g3 = z["g3"].astype("float32"); b11 = z["b11"].astype("float32")
        if g3.shape != code.shape: continue
        s_here = st[g].get(d, np.nan)
        if not np.isfinite(s_here): continue
        bad = np.isin(scl, [0, 1, 3, 8, 9, 10]); water = (g3 - b11) / np.maximum(g3 + b11, 1) > 0
        m = openland & ~bad & (code != 0) & (code != 255)
        if m.sum() < 20000: continue
        if best is None or s_here > best[1]: best = (d, s_here, water, m)
    if best is None: continue
    d, s_here, water, m = best
    q = -1 + 0.06 * (code.astype("float32") - 1)
    s = stage_at(cb.astype("float32") * 5, d)
    mod = (q <= s) & m
    tp = int((mod & water).sum()); fn = int((~mod & water & m).sum()); fp = int((mod & ~water).sum())
    rows.append(dict(gauge=g, date=str(d.date()), level=round(float(s_here), 2), hit_rate=round(tp/max(tp+fn,1), 3),
                     seen_wet=round(tp/max(tp+fp,1), 3), csi=round(tp/max(tp+fn+fp,1), 3), km2_sat=round((tp+fn)*0.00085, 1), km2_map=round((tp+fp)*0.00085, 1)))
    print(rows[-1], flush=True)
json.dump(rows, open("validation_s2.json", "w"), indent=1)
