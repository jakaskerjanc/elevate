import { describe, expect, it } from "vitest";
import { DemSampler, terrarium, type Pixels } from "../src/route/elevation.ts";

/** A z1 world of 2×2 tiles, 4 px each, whose elevation is the global pixel column × 10 m. */
function fakeWorld() {
  const requests: string[] = [];
  const size = 4;
  const source = async (z: number, x: number, y: number): Promise<Pixels | undefined> => {
    requests.push(`${z}/${x}/${y}`);
    if (x < 0 || y < 0 || x > 1 || y > 1) return undefined;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const v = (x * size + px) * 10 + 32768; // R·256 + G
        const i = (py * size + px) * 4;
        data.set([v >> 8, v & 255, 0, 255], i);
      }
    }
    return { width: size, height: size, data };
  };
  return { source, requests, sampler: new DemSampler(source, 1, size) };
}

describe("elevation", () => {
  it("decodes Terrarium", () => {
    expect(terrarium(128, 0, 0)).toBe(0);
    expect(terrarium(138, 26, 128)).toBeCloseTo(2586.5, 5);
  });

  it("interpolates bilinearly, also across tile edges", async () => {
    const { sampler } = fakeWorld();
    // World is 8 px wide; lng −180..180. Pixel centre of column c is at lng −180 + (c + 0.5)·45.
    const lngOf = (c: number) => -180 + (c + 0.5) * 45;
    const [a, b, c] = await sampler.sample([[lngOf(2), 10], [lngOf(3.5), 10], [lngOf(1.25), -10]]);
    expect(a).toBeCloseTo(20, 6);
    expect(b).toBeCloseTo(35, 6); // between column 3 (tile 0) and 4 (tile 1)
    expect(c).toBeCloseTo(12.5, 6);
  });

  it("caches tiles", async () => {
    const { sampler, requests } = fakeWorld();
    await sampler.sample([[10, 10]]);
    const n = requests.length;
    await sampler.sample([[10, 10], [11, 11]]);
    expect(requests.length).toBe(n);
  });
});
