"""Pick field-check spots around Asunción where the flood map and the 19 Dec 2026 Sentinel-1 water disagree.

Disagreement spot: the map draws >= 0.5 m of water on 18 Dec levels, the radar saw dry open ground, the nearest
radar water is >= 90 m away, and a street is 20-150 m away (photograph from dry ground).
Controls: one spot both call water, one both call dry near the map's edge.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from rasterio import features
from rasterio.windows import from_bounds
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.geometry import shape

REPO = Path("/Users/jeremie/COTA")
sys.path.insert(0, str(REPO / "pipeline"))
from cota_pipeline import satellite as S  # noqa: E402

W, S_, E, N = -57.72, -25.37, -57.55, -25.18
LAT0 = -25.27
KX, KY = 111320 * np.cos(np.radians(LAT0)), 110950  # metres per degree

# --- flood layer window
with rasterio.open(REPO / "cota-seed/terrain/flood_layers/q_26S058W.tif") as src:
    win = from_bounds(W, S_, E, N, src.transform).round_offsets().round_lengths()
    a = src.read(window=win)
    tr = src.window_transform(win)
code, chb, gr = a[0].astype(int), (a[1] & 127).astype(int), a[2].astype(int)
pond = (a[1] >> 7).astype(bool)
H, Wd = code.shape

# --- levels on 18 Dec (the radar pass was the 19th, morning; readings are daily)
g = json.load(open(REPO / "pipeline/data/gauges.json"))["gauges"]
daily = pd.read_csv(REPO / "pipeline/out/stations_daily.csv", index_col=0, parse_dates=True)
day = pd.Timestamp("2026-12-18")
pts = [(v["chainage"], float(daily.at[day, k])) for k, v in g.items() if v.get("map", True) and k in daily and pd.notna(daily.at[day, k])]
stage = S.lut(pts)
q = np.where((code > 0) & (code < 255), -1 + 0.06 * (code - 1), np.nan)
st = stage[chb]
depth = st - q  # + under water
model_wet = (code == 0) | ((code < 255) & (depth >= 0))

# --- satellite water and open ground
sat = json.load(open(REPO / "pipeline/out/sat/water/26S058W.geojson"))
geoms = [shape(f["geometry"]) for f in sat["features"]]
sat_water = features.rasterize(((gm, 1) for gm in geoms), out_shape=(H, Wd), transform=tr, fill=0, dtype="uint8").astype(bool)
open_g = S.worldcover_open(W, S_, E, N, tr, Wd, H)
if open_g is None:
    sys.exit("worldcover unavailable")
px_m = abs(tr.a) * KX  # ~28 m
dist_to_sat_water = ndimage.distance_transform_edt(~sat_water) * px_m
dist_to_sat_dry = ndimage.distance_transform_edt(sat_water) * px_m
dist_to_model_dry = ndimage.distance_transform_edt(model_wet) * px_m

# --- streets
roads = json.load(open("/tmp/spots/roads.json"))["elements"]
rp, rname = [], []
for w in roads:
    geom = w.get("geometry") or []
    nm = w.get("tags", {}).get("name", "")
    for p0, p1 in zip(geom, geom[1:]):
        n = max(1, int(np.hypot((p1["lon"] - p0["lon"]) * KX, (p1["lat"] - p0["lat"]) * KY) // 15))
        for t in np.linspace(0, 1, n + 1):
            rp.append(((p0["lon"] + t * (p1["lon"] - p0["lon"])) * KX, (p0["lat"] + t * (p1["lat"] - p0["lat"])) * KY))
            rname.append(nm)
tree = cKDTree(np.array(rp))

rows, cols = np.indices((H, Wd))
lon = tr.c + (cols + 0.5) * tr.a
lat = tr.f + (rows + 0.5) * tr.e
road_d, road_i = tree.query(np.c_[lon.ravel() * KX, lat.ravel() * KY])
road_d = road_d.reshape(H, Wd)
road_i = road_i.reshape(H, Wd)

places = pd.read_parquet(REPO / "cota-seed/data/reference/overture_places.parquet")
places = places[places.subtype.isin(["neighborhood", "macrohood", "locality", "localadmin"])].dropna(subset=["name"])
ptree = cKDTree(np.c_[places.lon * KX, places.lat * KY])


def place_of(lo, la):
    d, i = ptree.query([lo * KX, la * KY])
    return places.iloc[i]["name"], d


def pick(mask, score, n, spread_m=700, taken=()):
    idx = np.flatnonzero(mask.ravel())
    order = idx[np.argsort(-score.ravel()[idx])]
    out = list(taken)
    chosen = []
    for k in order:
        r, c = divmod(int(k), Wd)
        x, y = lon[r, c] * KX, lat[r, c] * KY
        if all(np.hypot(x - ox, y - oy) >= spread_m for ox, oy in out):
            out.append((x, y))
            chosen.append((r, c))
            if len(chosen) == n:
                break
    return chosen, out


near_street = (road_d >= 20) & (road_d <= 150)
not_channel = code != 0
disagree = model_wet & not_channel & (depth >= 0.5) & ~sat_water & open_g & (dist_to_sat_water >= 90) & near_street
print("disagreement pixels:", int(disagree.sum()), "of model-wet open land", int((model_wet & not_channel & open_g).sum()))
score = np.where(disagree, np.minimum(depth, 2.5) + np.minimum(dist_to_sat_water, 400) / 400 - road_d / 300, -9)
ZONES = {  # name: (W, S, E, N), approximate barrio extents
    "Chaco'i (orilla del Chaco)": (-57.71, -25.27, -57.645, -25.20),
    "Bañado Norte / Costanera Norte": (-57.63, -25.275, -57.57, -25.235),
    "Bañado Sur / Tacumbú": (-57.67, -25.345, -57.615, -25.295),
}
spots, zone_of = [], {}
taken = []
for zname, (zw, zs, ze, zn) in ZONES.items():
    zmask = disagree & (lon >= zw) & (lon <= ze) & (lat >= zs) & (lat <= zn)
    print(zname, "candidates:", int(zmask.sum()))
    got, taken = pick(zmask, score, 2, spread_m=500, taken=taken)
    for rc in got:
        zone_of[rc] = zname
    spots += got

agree_wet = model_wet & not_channel & (depth >= 0.5) & sat_water & open_g & (dist_to_sat_dry >= 60) & near_street
sc_w = np.where(agree_wet, np.minimum(depth, 2.0) - road_d / 300, -9)
ctrl_wet, taken = pick(agree_wet, sc_w, 1, taken=taken)
margin = q - st
agree_dry = (code > 0) & (code < 255) & (margin >= 0.15) & (margin <= 0.6) & ~sat_water & open_g & (dist_to_sat_water >= 120) & (road_d <= 60)
sc_d = np.where(agree_dry, -abs(margin - 0.3) - road_d / 300, -9)
ctrl_dry, taken = pick(agree_dry, sc_d, 1, taken=taken)
reverse = ~model_wet & (code < 255) & sat_water & open_g & (dist_to_sat_dry >= 60) & near_street & (margin >= 0.5)
sc_r = np.where(reverse, np.minimum(margin, 2) - road_d / 300, -9)
rev, taken = pick(reverse, sc_r, 1, taken=taken)
print("reverse (satellite water, map dry) pixels:", int(reverse.sum()))

asu_level = float(daily.at[day, "asuncion"])


def describe(kind, rc):
    r, c = rc
    lo, la = float(lon[r, c]), float(lat[r, c])
    pl, pd_ = place_of(lo, la)
    ri = int(road_i[r, c])
    # the street point to stand on
    sx, sy = tree.data[ri]
    return dict(
        kind=kind, lat=round(la, 5), lon=round(lo, 5), place=pl, place_km=round(pd_ / 1000, 1),
        map_depth_m=None if np.isnan(depth[r, c]) else round(float(depth[r, c]), 2),
        floods_at_asuncion_m=None if np.isnan(q[r, c]) else round(float(q[r, c]) + (asu_level - float(st[r, c])), 2),
        ground_asl_m=None if gr[r, c] == 255 else round(float(-1 + 0.06 * (gr[r, c] - 1)) + 54.04, 1),
        sat_water_m=round(float(dist_to_sat_water[r, c])) if not sat_water[r, c] else 0,
        street=rname[ri] or "(sin nombre)", street_m=round(float(road_d[r, c])),
        stand_lat=round(sy / KY, 5), stand_lon=round(sx / KX, 5),
    )


out = [dict(describe("disagree", rc), zone=zone_of[rc]) for rc in spots] + [describe("control_wet", rc) for rc in ctrl_wet] + \
      [describe("control_dry", rc) for rc in ctrl_dry]
json.dump(dict(asuncion_level=asu_level, day=str(day.date()), sat_date="2026-12-19", spots=out), open("/tmp/spots/spots.json", "w"), indent=1, ensure_ascii=False)
for s in out:
    print(s)
