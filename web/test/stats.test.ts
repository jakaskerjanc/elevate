import { describe, expect, it } from "vitest";
import { ascentDescent, formatDistance, formatDuration, hikingTime, median5, slopeDistances } from "../src/route/stats.ts";

describe("stats", () => {
  it("removes single spikes with a 5-point median", () => {
    expect(median5([100, 100, 180, 100, 100])).toEqual([100, 100, 100, 100, 100]);
    expect(median5([1000, 1005, 1010, 1015])).toEqual([1000, 1005, 1010, 1015]);
  });

  it("counts ascent and descent with hysteresis", () => {
    const up = Array.from({ length: 101 }, (_, i) => 1000 + i * 5); // +500 m
    const down = Array.from({ length: 61 }, (_, i) => 1500 - i * 5); // −300 m
    const r = ascentDescent([...up, ...down]);
    // The median shaves one 5 m step off a sharp summit.
    expect(Math.abs(r.ascent - 500)).toBeLessThanOrEqual(5);
    expect(Math.abs(r.descent - 300)).toBeLessThanOrEqual(5);
  });

  it("ignores noise below the hysteresis", () => {
    const flat = Array.from({ length: 200 }, (_, i) => 500 + (i % 2 ? 2 : -2) + Math.sin(i) * 1.5);
    expect(ascentDescent(flat)).toEqual({ ascent: 0, descent: 0 });
  });

  it("computes DIN 33466 hiking time", () => {
    // 8 km flat: 2 h. 4 km with 900 m up: max(1, 3) + 1/2 = 3.5 h.
    expect(hikingTime(8000, 0, 0)).toBe(2 * 3600);
    expect(hikingTime(4000, 900, 0)).toBe(3.5 * 3600);
  });

  it("formats", () => {
    expect(formatDuration(3.5 * 3600)).toBe("3 h 30 min");
    expect(formatDuration(45 * 60)).toBe("45 min");
    expect(formatDistance(640)).toBe("640 m");
    expect(formatDistance(3839)).toBe("3.84 km");
    expect(formatDistance(23_400)).toBe("23.4 km");
  });

  it("splits distance into uphill, downhill and flat", () => {
    // 2 km up at 10 %, 1 km flat, 1 km down at 20 %, points every 10 m.
    const dist: number[] = [];
    const ele: number[] = [];
    for (let x = 0; x <= 4000; x += 10) {
      dist.push(x);
      ele.push(x <= 2000 ? 1000 + x * 0.1 : x <= 3000 ? 1200 : 1200 - (x - 3000) * 0.2);
    }
    const r = slopeDistances(dist, ele);
    expect(Math.abs(r.up - 2000)).toBeLessThanOrEqual(50);
    expect(Math.abs(r.down - 1000)).toBeLessThanOrEqual(50);
    // Noise of ±0.4 m on the flat is neither.
    const flat = slopeDistances(dist, dist.map((_, i) => 500 + (i % 2 ? 0.4 : -0.4)));
    expect(flat).toEqual({ up: 0, down: 0 });
  });
});
