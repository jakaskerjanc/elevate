import { describe, expect, it } from "vitest";
import { bandStats, elevationFromProbe, labToHex, rgbToLab, type Sample } from "../scripts/fit-colors.ts";

describe("fit-colors", () => {
  it("decodes the elevation probe in 10 m steps", () => {
    expect(elevationFromProbe(0)).toBe(0);
    expect(elevationFromProbe(100)).toBe(1000);
    expect(elevationFromProbe(255)).toBe(2550);
  });
  it("groups samples by class and 100 m band", () => {
    const lab: [number, number, number] = [50, 0, 0];
    const samples: Sample[] = [450, 460, 520].map((elev) => ({ cls: "forest", elev, lab }));
    const rows = bandStats(samples, 100);
    expect(rows.map((r) => [r.cls, r.band, r.n])).toEqual([["forest", 400, 2], ["forest", 500, 1]]);
  });
  it("takes the per-channel median and converts it back to hex", () => {
    const samples: Sample[] = [10, 20, 90].map((L, i) => ({ cls: "grass", elev: 100 + i, lab: [L, 0, 0] }));
    const [row] = bandStats(samples, 100);
    expect(row.median).toEqual([20, 0, 0]);
    expect(row.hex).toBe(labToHex([20, 0, 0]));
  });
  it("round-trips sRGB through Lab", () => {
    expect(labToHex(rgbToLab(200, 120, 40))).toBe("#c87828");
    expect(labToHex(rgbToLab(255, 255, 255))).toBe("#ffffff");
  });
});
