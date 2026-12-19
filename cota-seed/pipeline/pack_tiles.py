"""Bundle web-map tiles into plain image files, one zoom level per file so a view only loads what it shows:
tiles of zoom z (z >= 9) are grouped by their zoom z-2 ancestor into a 4x4 sheet (1024 x 1024); zoom 7-8 tiles stay single.
tiles.json maps "z/x/y" -> {"b": [file, sx, sy], "d": [file, sx, sy]}.   argv: <geo dir with base/ and tiles/data/> <out dir>"""
import glob, json, os, shutil, sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
shutil.rmtree(f"{out}/t", ignore_errors=True); os.makedirs(f"{out}/t")
items = {}
for f in glob.glob(f"{src}/tiles/data/*/*.png"):
    z = int(f.split("/")[-2]); x, y = map(int, os.path.basename(f)[:-4].split("_")); items.setdefault((z, x, y), {})["d"] = f
for f in glob.glob(f"{src}/base/*.jpg"):
    z, x, y = map(int, os.path.basename(f)[:-4].split("_")); items.setdefault((z, x, y), {})["b"] = f
index = {}; groups = {}
for (z, x, y), kinds in items.items():
    if z < 9:
        for k, f in kinds.items():
            name = f"t/{z}_{x}_{y}.{'jpg' if k == 'b' else 'png'}"
            Image.open(f).convert("RGB").save(f"{out}/{name}", **({"quality": 80} if k == "b" else {}))
            index.setdefault(f"{z}/{x}/{y}", {})[k] = [name, 0, 0]
    else:
        groups.setdefault((z, x >> 2, y >> 2), []).append(((x & 3) * 256, (y & 3) * 256, x, y, kinds))
for (z, gx, gy), lst in groups.items():
    for k, bg, ext in (("b", (13, 26, 23), "jpg"), ("d", (255, 255, 255), "png")):
        have = [(sx, sy, x, y, kinds[k]) for sx, sy, x, y, kinds in lst if k in kinds]
        if not have: continue
        w = max(sx for sx, *_ in have) + 256; h = max(sy for _, sy, *_ in have) + 256
        sheet = Image.new("RGB", (w, h), bg)
        for sx, sy, x, y, f in have:
            sheet.paste(Image.open(f).convert("RGB"), (sx, sy)); index.setdefault(f"{z}/{x}/{y}", {})[k] = [f"t/{z}_{gx}_{gy}.{ext}", sx, sy]
        sheet.save(f"{out}/t/{z}_{gx}_{gy}.{ext}", **({"quality": 78, "optimize": True} if k == "b" else {}))
json.dump(index, open(f"{out}/tiles.json", "w"), separators=(",", ":"))
files = glob.glob(f"{out}/t/*")
print(len(files), "files,", round(sum(os.path.getsize(f) for f in files) / 1e6, 1), "MB; largest",
      sorted((os.path.getsize(f) // 1000, os.path.basename(f)) for f in files)[-3:])
