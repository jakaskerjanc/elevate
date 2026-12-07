import { describe, expect, it } from "vitest";
import { brouterRouter, limitConcurrency, routingWarning, withFallback, type Router } from "../src/route/router.ts";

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

  it("uploads a bundled profile once and routes with the id BRouter gives it", async () => {
    const seen: string[] = [];
    const bodies: unknown[] = [];
    let n = 0;
    const fetchFn = (async (url: string, init?: RequestInit) => {
      seen.push(url);
      if (url.endsWith("/profile")) {
        bodies.push(init?.body);
        return new Response(JSON.stringify({ profileid: `custom_${++n}` }));
      }
      return new Response(JSON.stringify(geojson));
    }) as unknown as typeof fetch;
    const router = brouterRouter("https://example.test/brouter", fetchFn, { elevate: "---context:global" });
    await Promise.all([router([14, 46], [14, 46.01], { profile: "elevate" }), router([14, 46], [14, 46.02], { profile: "elevate" })]);
    await router([14, 46], [14, 46.03], { profile: "elevate" });
    expect(seen.filter((u) => u.endsWith("/profile"))).toEqual(["https://example.test/brouter/profile"]);
    expect(bodies).toEqual(["---context:global"]);
    expect(seen.filter((u) => !u.endsWith("/profile")).every((u) => u.includes("&profile=custom_1&"))).toBe(true);
  });

  it("uploads the profile again when BRouter has dropped it", async () => {
    const seen: string[] = [];
    let n = 0;
    const fetchFn = (async (url: string) => {
      seen.push(url);
      if (url.endsWith("/profile")) return new Response(JSON.stringify({ profileid: `custom_${++n}` }));
      // An unknown profile id: HTTP 500 with an empty body.
      return url.includes("profile=custom_1&") ? new Response("", { status: 500 }) : new Response(JSON.stringify(geojson));
    }) as unknown as typeof fetch;
    const leg = await brouterRouter("x", fetchFn, { elevate: "p" })([14, 46], [14, 46.01], { profile: "elevate" });
    expect(leg.routed).toBe(true);
    expect(seen.filter((u) => u.endsWith("/profile"))).toHaveLength(2);
  });

  it("reports a profile BRouter rejects", async () => {
    const fetchFn = (async (url: string) =>
      url.endsWith("/profile") ? new Response(JSON.stringify({ profileid: "custom_1", error: "syntax error at line 3" })) : new Response(JSON.stringify(geojson))) as unknown as typeof fetch;
    const leg = await withFallback(brouterRouter("x", fetchFn, { elevate: "p" }))([14, 46], [14, 46.01], { profile: "elevate" });
    expect(leg.routed).toBe(false);
    expect(leg.error).toMatch(/profile.*syntax error at line 3/);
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

describe("routingWarning", () => {
  it("suggests harder trails when BRouter finds no way under the limit", () => {
    const w = routingWarning(["BRouter 500: target island detected for section 0"], 3);
    expect(w.title).toBe("1 section not routed");
    expect(w.detail).toBe("BRouter found no way on trails up to T3. Allow harder trails, or move the point onto a path.");
  });

  it("does not suggest harder trails at T6", () => {
    expect(routingWarning(["BRouter 500: from-position not mapped in existing datafile"], 6).detail).not.toMatch(/harder/);
  });

  it("names an unreachable server and the retry", () => {
    const w = routingWarning(["BRouter could not be reached", "BRouter could not be reached"], 4);
    expect(w.title).toBe("2 sections not routed");
    expect(w.detail).toMatch(/could not be reached.*routed again on your next change/);
    expect(w.detail).not.toMatch(/harder/);
  });

  it("explains BRouter giving up on a long search", () => {
    const w = routingWarning(["BRouter 400: operation killed by thread-priority-watchdog after 1 seconds"], 1);
    expect(w.detail).toBe("BRouter gave up looking for a way on trails up to T1. Add a point in between, or allow harder trails.");
  });

  it("passes other errors through", () => {
    expect(routingWarning(["BRouter 503: Service Unavailable"], 6).detail).toMatch(/^BRouter 503: Service Unavailable\. They are drawn/);
  });
});
