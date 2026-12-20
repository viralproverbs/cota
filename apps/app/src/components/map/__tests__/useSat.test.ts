import { describe, expect, it } from "vitest";
import { cellBounds } from "../useSat";

describe("satellite cell names", () => {
  it("name the south-west corner, like the flood layers", () => {
    // Asunción (-25.28, -57.64) is in q_26S058W.tif
    expect(cellBounds("26S058W")).toEqual({ west: -58, south: -26, east: -57, north: -25 });
    const b = cellBounds("26S058W")!;
    expect(-25.28 > b.south && -25.28 < b.north && -57.64 > b.west && -57.64 < b.east).toBe(true);
    expect(cellBounds("nope")).toBeNull();
  });
});
