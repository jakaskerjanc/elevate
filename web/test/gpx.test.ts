// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { parseGpx, toGpx } from "../src/route/gpx.ts";

describe("gpx", () => {
  it("round-trips tracks with elevation and waypoints", () => {
    const xml = toGpx({
      name: "Triglav & <co>",
      tracks: [{ coords: [[13.8728, 46.3786, 1901.4], [13.8486, 46.379, 2513]] }],
      waypoints: [{ lngLat: [13.8728, 46.3786], name: "Start" }, { lngLat: [13.8486, 46.379] }],
    });
    expect(xml).toContain('<gpx version="1.1"');
    const back = parseGpx(xml);
    expect(back.name).toBe("Triglav & <co>");
    expect(back.tracks[0].coords).toEqual([[13.8728, 46.3786, 1901.4], [13.8486, 46.379, 2513]]);
    expect(back.waypoints.map((w) => w.name)).toEqual(["Start", "2"]);
  });

  it("reads routes, segments and points without elevation", () => {
    const back = parseGpx(`<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/0" version="1.0">
      <trk><name>T</name><trkseg><trkpt lat="46.1" lon="14.1"/><trkpt lat="46.2" lon="14.2"/></trkseg>
        <trkseg><trkpt lat="46.3" lon="14.3"><ele>500</ele></trkpt><trkpt lat="46.4" lon="14.4"><ele>x</ele></trkpt></trkseg></trk>
      <rte><rtept lat="46" lon="14"/><rtept lat="46.01" lon="14.01"/></rte></gpx>`);
    expect(back.tracks).toHaveLength(3);
    expect(back.tracks[0].coords[0]).toEqual([14.1, 46.1]);
    expect(back.tracks[1].coords).toEqual([[14.3, 46.3, 500], [14.4, 46.4]]);
  });

  it("rejects non-GPX input", () => {
    expect(() => parseGpx("<kml/>")).toThrow(/GPX/);
    expect(() => parseGpx("not xml <")).toThrow();
  });
});
