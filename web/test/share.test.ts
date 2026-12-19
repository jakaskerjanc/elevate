// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { Planner } from "../src/route/planner.ts";
import { routeGpx, shareUrl } from "../src/route/share.ts";
import { parseGpx } from "../src/route/gpx.ts";

const planner = (coords: number[][], points: [number, number][]) =>
  ({
    summary: () => ({ coords, distance: 1000, pending: 0 }),
    plan: { waypoints: points.map((lngLat, i) => ({ id: `w${i}`, lngLat, snap: true })), sac: 6, avoidClimb: false, shortest: false },
  }) as unknown as Planner;

describe("share link", () => {
  it("keeps the hash and drops the query", () => {
    expect(shareUrl("https://example.org/elevate/?brouter=http://localhost:17777#map=12/46.3/13.8&r=abc&b=ortho")).toBe(
      "https://example.org/elevate/#map=12/46.3/13.8&r=abc&b=ortho",
    );
  });
});

describe("route GPX", () => {
  it("has the track and named waypoints", () => {
    const gpx = routeGpx(
      planner([[13.8, 46.3, 500], [13.81, 46.31, 600], [13.82, 46.32, 700]], [[13.8, 46.3], [13.81, 46.31], [13.82, 46.32]]),
      new Date("2026-12-19T10:00:00Z"),
    )!;
    expect(gpx.fileName).toBe("elevate-2026-12-19.gpx");
    const parsed = parseGpx(gpx.xml);
    expect(parsed.name).toBe("elevate 2026-12-19");
    expect(parsed.tracks[0].coords).toHaveLength(3);
    expect(parsed.waypoints.map((w) => w.name)).toEqual(["Start", "1", "End"]);
  });

  it("is missing without a route", () => {
    expect(routeGpx(planner([], [[13.8, 46.3]]))).toBeUndefined();
  });
});
