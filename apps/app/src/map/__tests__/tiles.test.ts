import { describe, expect, it } from "vitest";
import { ancestorOf, dataZoom, findAncestor, lngLatToTile, pixelInTile, tileKey, tileMercator, tilesInBounds } from "../tiles";

// Asunción port gauge, about -25.27, -57.63
const ASU = { lng: -57.63, lat: -25.27 };

describe("tile maths", () => {
  it("places Asunción in the expected z12 tile", () => {
    const t = lngLatToTile(ASU.lng, ASU.lat, 12);
    expect(Math.floor(t.x)).toBe(1392);
    expect(Math.floor(t.y)).toBe(2345); // mercantile.tile(-57.63, -25.27, 12)
  });

  it("clamps the data zoom to 7..12", () => {
    expect(dataZoom(3.2)).toBe(7);
    expect(dataZoom(10.9)).toBe(10);
    expect(dataZoom(12)).toBe(12);
    expect(dataZoom(15.7)).toBe(12);
  });

  it("covers a viewport with the tiles that touch it", () => {
    // a small box around Asunción at z12: a few tiles, all containing the point's tile
    const tiles = tilesInBounds({ west: -57.7, south: -25.35, east: -57.55, north: -25.2 }, 12);
    const keys = tiles.map(tileKey);
    expect(keys).toContain("12/1392/2345");
    expect(tiles.length).toBeGreaterThanOrEqual(2);
    expect(tiles.length).toBeLessThanOrEqual(12);
    // rows are contiguous
    const xs = new Set(tiles.map((t) => t.x));
    const ys = new Set(tiles.map((t) => t.y));
    expect(tiles.length).toBe(xs.size * ys.size);
  });

  it("gives a tile's mercator extent", () => {
    const m = tileMercator({ z: 1, x: 1, y: 0 });
    expect(m).toEqual({ x0: 0.5, y0: 0, size: 0.5 });
  });

  it("finds the ancestor and the sub-rectangle inside it", () => {
    const a = ancestorOf({ z: 12, x: 1393, y: 2343 }, 10);
    expect(a.tile).toEqual({ z: 10, x: 348, y: 585 });
    // 1393 = 348*4 + 1, 2343 = 585*4 + 3 -> quarter offsets
    expect(a.u0).toBeCloseTo(0.25);
    expect(a.v0).toBeCloseTo(0.75);
    expect(a.scale).toBe(0.25);
  });

  it("walks up to the nearest loaded ancestor and stops at the minimum zoom", () => {
    const loaded = new Set(["9/174/292"]);
    const r = findAncestor({ z: 12, x: 1393, y: 2343 }, (k) => loaded.has(k));
    expect(r?.tile).toEqual({ z: 9, x: 174, y: 292 });
    expect(findAncestor({ z: 12, x: 1393, y: 2343 }, () => false)).toBeNull();
    // the tile itself wins when present
    const self = findAncestor({ z: 12, x: 1393, y: 2343 }, (k) => k === "12/1393/2343");
    expect(self?.tile.z).toBe(12);
    expect(self?.scale).toBe(1);
  });

  it("locates a point's pixel inside its tile", () => {
    const t = { z: 12, x: 1392, y: 2345 };
    const p = pixelInTile(ASU.lng, ASU.lat, t);
    expect(p.px).toBeGreaterThanOrEqual(0);
    expect(p.px).toBeLessThanOrEqual(255);
    expect(p.py).toBeGreaterThanOrEqual(0);
    expect(p.py).toBeLessThanOrEqual(255);
    // the north-west corner of the tile is pixel 0,0
    const f = lngLatToTile(ASU.lng, ASU.lat, 12);
    expect(p.px).toBe(Math.floor((f.x - 1392) * 256));
    expect(p.py).toBe(Math.floor((f.y - 2345) * 256));
  });
});
