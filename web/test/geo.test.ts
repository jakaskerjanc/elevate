import { describe, expect, it } from "vitest";
import { cumulative, decodePolyline, densify, distance, encodePolyline, simplify, simplifyTo, type LngLat } from "../src/route/geo.ts";

describe("geo", () => {
  it("measures great-circle distance", () => {
    // Ljubljana Prešernov trg → Triglav summit: 36.4 km north, 51.5 km west ≈ 63.0 km.
    expect(distance([14.5058, 46.0514], [13.8367, 46.3783]) / 1000).toBeCloseTo(63.0, 0);
    expect(distance([14, 46], [14, 46])).toBe(0);
    // 1° of latitude ≈ 111.2 km
    expect(distance([14, 46], [14, 47])).toBeCloseTo(111_195, -1);
  });

  it("accumulates distances", () => {
    const c = cumulative([[14, 46], [14, 46.001], [14, 46.002]]);
    expect(c[0]).toBe(0);
    expect(c[2]).toBeCloseTo(2 * c[1], 6);
  });

  it("densifies a line with both ends", () => {
    const d = densify([14, 46], [14, 46.001], 25);
    expect(d[0]).toEqual([14, 46]);
    expect(d.at(-1)).toEqual([14, 46.001]);
    expect(d.length).toBe(Math.ceil(111.2 / 25) + 1);
  });

  it("round-trips the polyline encoding", () => {
    const pts: LngLat[] = [[13.83671, 46.37832], [13.84862, 46.379], [-120.2, 38.5], [-126.453, 43.252]];
    expect(decodePolyline(encodePolyline(pts))).toEqual(pts);
    // Google's documented example
    expect(encodePolyline([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]])).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(() => decodePolyline("_p~iF~ps|U_")).toThrow();
  });

  it("simplifies with Douglas–Peucker", () => {
    // A straight line with a 1 m kink: dropped at 5 m tolerance, kept at 0.5 m.
    const line = [[14, 46], [14.0005, 46.000009], [14.001, 46]];
    expect(simplify(line, 5)).toHaveLength(2);
    expect(simplify(line, 0.5)).toHaveLength(3);
    const zigzag = Array.from({ length: 101 }, (_, i) => [14 + i * 0.001, 46 + (i % 2) * 0.001]);
    expect(simplifyTo(zigzag, 20).length).toBeLessThanOrEqual(20);
    expect(simplifyTo(zigzag, 20)[0]).toEqual(zigzag[0]);
    expect(simplifyTo(zigzag, 20).at(-1)).toEqual(zigzag.at(-1));
  });
});
