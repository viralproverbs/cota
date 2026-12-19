"""Topographic base map with roads: FABDEM elevation colours, hill shading, contours, water, and Overture/OSM roads
drawn on top (antialiased). z10-z12 everywhere in the region; z13 where there are streets; z14 in towns and cities.
usage: python3 topo2.py plan | python3 topo2.py <part> <of>"""
import glob, json, os, sys, numpy as np, rasterio, mercantile, duckdb, cairocffi as cairo
from rasterio.merge import merge
from rasterio.warp import reproject, Resampling
from shapely import from_wkb, STRtree, box
from PIL import Image
sys.path.insert(0, "/home/claude/geo")
from topo_tiles import render as render_relief, W, S, E, N
OUT = "./topo2"; os.makedirs(OUT, exist_ok=True)
dems = [rasterio.open(f) for f in glob.glob("./dem_tiles/*.tif")]
occ = rasterio.open("./gsw_occ_81m.tif")
con = duckdb.connect(); con.execute("LOAD spatial")
rows = con.execute("select class, wkb from './roads.parquet'").fetchall()
CLS = [r[0] or "unknown" for r in rows]; GEOM = from_wkb([bytes(r[1]) for r in rows]); TREE = STRtree(GEOM)
# (min zoom, width px at z12, casing colour, fill colour); widths scale with zoom
STYLE = {"motorway": (8, 3.2, (0.55, 0.32, 0.1), (0.98, 0.72, 0.36)), "trunk": (8, 2.8, (0.55, 0.32, 0.1), (0.99, 0.80, 0.45)),
         "primary": (9, 2.4, (0.5, 0.4, 0.2), (1.0, 0.88, 0.55)), "secondary": (10, 2.0, (0.45, 0.42, 0.32), (1.0, 0.95, 0.7)),
         "tertiary": (11, 1.6, (0.42, 0.42, 0.42), (1, 1, 1)), "residential": (12, 1.0, (0.5, 0.5, 0.5), (1, 1, 1)),
         "living_street": (12, 1.0, (0.5, 0.5, 0.5), (1, 1, 1)), "unclassified": (12, 1.0, (0.5, 0.5, 0.5), (1, 1, 1)),
         "service": (13, 0.7, (0.55, 0.55, 0.55), (1, 1, 1)), "track": (13, 0.8, None, (0.55, 0.42, 0.3)),
         "unknown": (13, 0.7, (0.55, 0.55, 0.55), (1, 1, 1)), "pedestrian": (14, 0.8, (0.6, 0.6, 0.6), (0.95, 0.95, 0.95)),
         "footway": (14, 0.5, None, (0.55, 0.45, 0.4)), "path": (14, 0.5, None, (0.55, 0.45, 0.4))}
ORDER = ["track", "footway", "path", "service", "unknown", "pedestrian", "unclassified", "residential", "living_street",
         "tertiary", "secondary", "primary", "trunk", "motorway"]
RANK = {c: i for i, c in enumerate(ORDER)}
wrows = con.execute("select wkb from './water.parquet' where subtype in ('river','lake','water','reservoir','pond','canal','stream')").fetchall()
WGEOM = from_wkb([bytes(r[0]) for r in wrows]); WTREE = STRtree(WGEOM)

def draw_water(ctx, t):
    b = mercantile.bounds(t); tb = mercantile.xy_bounds(t); sc = 256 / (tb.right - tb.left); m = (b.east - b.west) * 0.02
    bx = box(b.west - m, b.south - m, b.east + m, b.north + m)
    ctx.set_source_rgb(52 / 255, 98 / 255, 158 / 255); ctx.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    for i in WTREE.query(bx):
        g = WGEOM[i].intersection(bx)
        if g.is_empty: continue
        for pg in (g.geoms if hasattr(g, "geoms") else [g]):
            if pg.geom_type != "Polygon": continue
            for ring in [pg.exterior] + list(pg.interiors):
                xy = np.asarray(ring.coords); x, y = merc(xy[:, 0], xy[:, 1]); px = (x - tb.left) * sc; py = (tb.top - y) * sc
                ctx.move_to(px[0], py[0])
                for a, bb in zip(px[1:], py[1:]): ctx.line_to(a, bb)
                ctx.close_path()
            ctx.fill()

def merc(lon, lat):
    x = np.radians(lon) * 6378137.0; y = np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) * 6378137.0; return x, y

def draw_roads(rgb, t):
    b = mercantile.bounds(t); tb = mercantile.xy_bounds(t); sc = 256 / (tb.right - tb.left)
    m = (b.east - b.west) * 0.05
    idx = TREE.query(box(b.west - m, b.south - m, b.east + m, b.north + m))
    idx = [i for i in idx if CLS[i] in STYLE and STYLE[CLS[i]][0] <= t.z]
    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, 256, 256)
    buf = np.ndarray((256, 256, 4), np.uint8, buffer=surf.get_data()); buf[..., 2] = rgb[..., 0]; buf[..., 1] = rgb[..., 1]; buf[..., 0] = rgb[..., 2]
    ctx = cairo.Context(surf); ctx.set_line_cap(cairo.LINE_CAP_ROUND); ctx.set_line_join(cairo.LINE_JOIN_ROUND)
    if t.z >= 12: draw_water(ctx, t)
    k = 2 ** ((t.z - 12) * 0.85)
    minor = ("residential", "living_street", "unclassified", "service", "unknown", "pedestrian")
    idx.sort(key=lambda i: RANK.get(CLS[i], 0))
    paths = []
    for i in idx:
        g = GEOM[i]; lines = g.geoms if g.geom_type.startswith("Multi") else [g]
        for ln in lines:
            xy = np.asarray(ln.coords); x, y = merc(xy[:, 0], xy[:, 1])
            paths.append((CLS[i], (x - tb.left) * sc, (tb.top - y) * sc))
    for casing in (True, False):
        for c, px, py in paths:
            mz, w, cas, fill = STYLE[c]
            if casing and (cas is None or (c in minor and t.z < 14)): continue
            if c in minor and t.z == 12: w = 0.55
            if c in minor and t.z == 13: w = 0.8
            ctx.set_source_rgb(*(cas if casing else fill)); ctx.set_line_width(max(0.5, w * k + (1.3 if casing else 0)))
            ctx.move_to(px[0], py[0])
            for a, bb in zip(px[1:], py[1:]): ctx.line_to(a, bb)
            ctx.stroke()
    surf.flush()
    return np.stack([buf[..., 2], buf[..., 1], buf[..., 0]], -1).copy()

def dem_for(t, a, tr, res):
    tb = mercantile.xy_bounds(t); r = (tb.right - tb.left) / 256
    dtr = rasterio.transform.from_origin(tb.left - r, tb.top + r, r, r); dem = np.full((258, 258), np.nan, "float32")
    reproject(a, dem, src_transform=tr, src_crs="EPSG:4326", dst_transform=dtr, dst_crs="EPSG:3857", src_nodata=np.nan, dst_nodata=np.nan, resampling=res)
    wo = np.zeros((256, 256), "uint8")
    if t.z >= 12: pass  # crisp river and lake outlines are drawn as polygons instead
    else:
        reproject(rasterio.band(occ, 1), wo, dst_transform=rasterio.transform.from_origin(tb.left, tb.top, r, r), dst_crs="EPSG:3857",
                  resampling=Resampling.average)
    return dem, wo

def plan():
    """z13 where a z12 tile has streets, z14 where it is built up"""
    z13, z14 = [], []
    for t in mercantile.tiles(W, S, E, N, [12]):
        b = mercantile.bounds(t); idx = TREE.query(box(b.west, b.south, b.east, b.north))
        n = sum(1 for i in idx if CLS[i] in ("residential", "living_street", "tertiary", "secondary", "primary", "trunk", "unclassified"))
        if n >= 15: z13.append([t.x, t.y])
        if n >= 250: z14.append([t.x, t.y])
    json.dump(dict(z13=z13, z14=z14), open(f"{OUT}/plan.json", "w")); print(len(z13), "z12 tiles get z13;", len(z14), "get z14")

def block(x10, y10, P13, P14):
    b = mercantile.bounds(x10, y10, 10); m = 0.02
    src = [s for s in dems if not (s.bounds.right < b.west - m or s.bounds.left > b.east + m or s.bounds.top < b.south - m or s.bounds.bottom > b.north + m)]
    if not src: return 0
    arr, tr = merge(src, bounds=(b.west - m, b.south - m, b.east + m, b.north + m), nodata=-9999)
    a = arr[0].astype("float32"); a[a == -9999] = np.nan
    n = 0; todo = [mercantile.Tile(x10, y10, 10)] + list(mercantile.children(mercantile.Tile(x10, y10, 10), zoom=11)) + list(mercantile.children(mercantile.Tile(x10, y10, 10), zoom=12))
    for t12 in [t for t in todo if t.z == 12]:
        if (t12.x, t12.y) in P13: todo += mercantile.children(t12)
        if (t12.x, t12.y) in P14: todo += mercantile.children(t12, zoom=14)
    for t in todo:
        dem, wo = dem_for(t, a, tr, Resampling.cubic if t.z >= 12 else Resampling.average)
        if not np.isfinite(dem).any(): continue
        rgb = render_relief(dem, min(t.z, 12) if t.z <= 12 else t.z, wo >= 60)
        rgb = draw_roads(rgb, t)
        Image.fromarray(rgb).save(f"{OUT}/{t.z}_{t.x}_{t.y}.jpg", quality=82); n += 1
    return n

if __name__ == "__main__":
    if sys.argv[1] == "plan": plan(); sys.exit()
    P = json.load(open(f"{OUT}/plan.json")); P13 = set(map(tuple, P["z13"])); P14 = set(map(tuple, P["z14"]))
    part, of = int(sys.argv[1]), int(sys.argv[2])
    for i, t in enumerate(mercantile.tiles(W, S, E, N, [10])):
        if i % of == part: print(t.x, t.y, block(t.x, t.y, P13, P14), flush=True)
