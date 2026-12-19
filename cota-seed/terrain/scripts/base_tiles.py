import json, requests, os, time, sys
from concurrent.futures import ThreadPoolExecutor
reg = {"collections": ["sentinel-2-l2a"], "filter-lang": "cql2-json",
       "filter": {"op": "and", "args": [{"op": "anyinteracts", "args": [{"property": "datetime"}, {"interval": [sys.argv[1], sys.argv[2]]}]},
                                         {"op": "<=", "args": [{"property": "eo:cloud_cover"}, float(sys.argv[3])]}]},
       "sortby": [{"field": "eo:cloud_cover", "direction": "asc"}]}
outdir = sys.argv[4]; zmax = int(sys.argv[5])
sid = requests.post("https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register", json=reg, timeout=60).json()["searchid"]
print("search", sid, flush=True)
ts = json.load(open("tileset.json"))
jobs = [(int(z), x, y) for z, v in ts.items() if 9 <= int(z) <= zmax for x, y in v]
S = requests.Session()
def get(j):
    z, x, y = j; fn = f"{outdir}/{z}_{x}_{y}.jpg"
    if os.path.exists(fn): return 0
    url = (f"https://planetarycomputer.microsoft.com/api/data/v1/mosaic/{sid}/tiles/WebMercatorQuad/{z}/{x}/{y}@1x"
           "?collection=sentinel-2-l2a&assets=visual&asset_bidx=visual%7C1%2C2%2C3&nodata=0&format=jpeg&pixel_selection=first")
    for k in range(5):
        try:
            r = S.get(url, timeout=90)
            if r.status_code == 200: open(fn, "wb").write(r.content); return 1
            if r.status_code in (400, 404): return -1
        except Exception: pass
        time.sleep(3 * (k + 1))
    return -2
with ThreadPoolExecutor(4) as ex:
    res = list(ex.map(get, jobs))
print({v: res.count(v) for v in set(res)}, flush=True)
