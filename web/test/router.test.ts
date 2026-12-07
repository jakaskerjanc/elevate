import { describe, expect, it } from "vitest";
import { brouterRouter, limitConcurrency, withFallback, type Router } from "../src/route/router.ts";

const geojson = {
  type: "FeatureCollection",
  features: [{ type: "Feature", properties: { "track-length": "3839" }, geometry: { type: "LineString", coordinates: [[13.8728, 46.3786, 1901], [13.8486, 46.379, 2513]] } }],
};
const fakeFetch = (status: number, body: string, seen: string[] = []) =>
  (async (url: string) => {
    seen.push(url);
    return new Response(body, { status });
  }) as unknown as typeof fetch;

describe("router", () => {
  it("parses a BRouter GeoJSON answer", async () => {
    const seen: string[] = [];
    const leg = await brouterRouter("https://example.test/brouter", fakeFetch(200, JSON.stringify(geojson), seen))(
      [13.8728, 46.3786], [13.8486, 46.379], { profile: "hiking-mountain" },
    );
    expect(seen[0]).toBe("https://example.test/brouter?lonlats=13.872800,46.378600|13.848600,46.379000&profile=hiking-mountain&alternativeidx=0&format=geojson");
    expect(leg).toMatchObject({ distance_m: 3839, engine: "brouter", routed: true });
    expect(leg.coords).toHaveLength(2);
  });

  it("falls back to a straight line with the error", async () => {
    const r = withFallback(brouterRouter("x", fakeFetch(500, "target island detected")));
    const leg = await r([14, 46], [14, 46.01], { profile: "hiking-mountain" });
    expect(leg.routed).toBe(false);
    expect(leg.error).toMatch(/500.*target island/);
    expect(leg.distance_m).toBeCloseTo(1112, -1);
  });

  it("names an unreachable server instead of the browser's fetch error", async () => {
    const offline: Router = async () => {
      throw new TypeError("Failed to fetch");
    };
    const leg = await withFallback(offline)([14, 46], [14, 46.01], { profile: "x" });
    expect(leg.routed).toBe(false);
    expect(leg.error).toBe("BRouter could not be reached");
  });

  it("does not fall back when cancelled", async () => {
    const ctrl = new AbortController();
    const failing: Router = async () => {
      ctrl.abort();
      throw new DOMException("aborted", "AbortError");
    };
    await expect(withFallback(failing)([14, 46], [14, 46.01], { profile: "x", signal: ctrl.signal })).rejects.toThrow();
  });

  it("limits concurrent requests", async () => {
    let active = 0;
    let peak = 0;
    const slow: Router = async (from, to) => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return { coords: [from, to], distance_m: 0, engine: "t", routed: true };
    };
    const limited = limitConcurrency(slow, 2);
    await Promise.all(Array.from({ length: 6 }, () => limited([0, 0], [1, 1], { profile: "x" })));
    expect(peak).toBe(2);
  });
});

describe("router params", () => {
  it("sends profile variables", async () => {
    const seen: string[] = [];
    await brouterRouter("https://example.test/brouter", fakeFetch(200, JSON.stringify(geojson), seen))(
      [13.8494, 46.3787], [13.8367, 46.3783], { profile: "hiking-mountain", params: { SAC_scale_limit: 4 } },
    );
    expect(seen[0]).toMatch(/&profile:SAC_scale_limit=4$/);
  });
});
