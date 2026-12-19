import { describe, expect, it } from "vitest";
import { d96tmToWgs84, dedupeAgainstOsm, kindOf, normName, parseDbf, parseShp, zoomBands } from "../scripts/rezi.ts";

const close = (a: [number, number], b: [number, number]) => {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
};

describe("rezi", () => {
  it("projects D96/TM like pyproj", () => {
    close(d96tmToWgs84(454051.8142, 134724.9458), [14.4029967, 46.3506761]);
    close(d96tmToWgs84(500000, 100000), [15.0, 46.0398026]);
    close(d96tmToWgs84(374000, 31000), [13.3903493, 45.4075925]);
    close(d96tmToWgs84(620000, 190000), [16.5732271, 46.8387149]);
  });
  it("zoom bands end where a finer scale of the same feature starts", () => {
    expect(zoomBands([{ feature: "168", scale: 1000000 }, { feature: "168", scale: 250000 }, { feature: "168", scale: 25000 }, { feature: "168", scale: 5000 }])).toEqual([
      { minzoom: 8, maxzoom: 10 }, { minzoom: 10, maxzoom: 13 }, { minzoom: 13, maxzoom: 15 }, { minzoom: 15, maxzoom: 99 },
    ]);
  });
  it("a gap in scales skips to the next present one", () => {
    expect(zoomBands([{ feature: "a", scale: 250000 }, { feature: "a", scale: 5000 }])).toEqual([{ minzoom: 10, maxzoom: 15 }, { minzoom: 15, maxzoom: 99 }]);
  });
  it("repeated records of one feature at one scale share a band", () => {
    expect(zoomBands([{ feature: "r", scale: 25000 }, { feature: "r", scale: 25000 }])).toEqual([{ minzoom: 13, maxzoom: 99 }, { minzoom: 13, maxzoom: 99 }]);
  });
  it("kinds: streets and OSM-labelled kinds are dropped", () => {
    for (const t of ["5104", "3101", "3102", "1101", "1102", "1103", "1104", "1204", "4101", "4102"]) expect(kindOf(t)).toBeNull();
    expect(kindOf("4201")).toBe("field");
    expect(kindOf("1201")).toBe("farmstead");
    expect(kindOf("2102")).toBe("stream");
    expect(kindOf("3105")).toBe("saddle");
    expect(kindOf("3104")).toBe("ridge");
  });
  it("names normalise case and spacing", () => expect(normName("  Prednje   Stene ")).toBe("prednje stene"));
  it("dedupe drops a same-named OSM object within the radius only", () => {
    const rezi = [{ name: "Orlovec", lon: 14.4, lat: 46.38 }, { name: "Zali potok", lon: 14.4, lat: 46.38 }];
    const osm = [{ name: "orlovec", lon: 14.405, lat: 46.38 }, { name: "Zali potok", lon: 14.42, lat: 46.38 }]; // ~385 m and ~1.54 km
    expect(dedupeAgainstOsm(rezi, osm, 1000).map((r) => r.name)).toEqual(["Zali potok"]);
  });
  it("dedupe matches across a grid cell border", () => {
    const rezi = [{ name: "Vrh", lon: 14.0199, lat: 46.0199 }];
    const osm = [{ name: "VRH", lon: 14.0205, lat: 46.0205 }];
    expect(dedupeAgainstOsm(rezi, osm, 1000)).toEqual([]);
  });
  it("parseShp returns null for null shapes and the first part's vertices otherwise", () => {
    const shp = new Uint8Array(100 + 12 + 8 + (4 + 32 + 4 + 4 + 4 + 32));
    const v = new DataView(shp.buffer);
    v.setInt32(0, 9994); // file code
    let o = 100;
    // record 1: null shape (content length 2 words)
    v.setInt32(o, 1); v.setInt32(o + 4, 2); v.setInt32(o + 8, 0, true); o += 12;
    // record 2: polyline, 1 part, 2 points
    const content = 4 + 32 + 4 + 4 + 4 + 32;
    v.setInt32(o, 2); v.setInt32(o + 4, content / 2); o += 8;
    v.setInt32(o, 3, true); o += 4;
    o += 32; // bbox
    v.setInt32(o, 1, true); o += 4; // parts
    v.setInt32(o, 2, true); o += 4; // points
    v.setInt32(o, 0, true); o += 4; // part 0 start
    for (const [x, y] of [[1, 2], [3, 4]]) { v.setFloat64(o, x, true); v.setFloat64(o + 8, y, true); o += 16; }
    expect(parseShp(shp)).toEqual([null, [[1, 2], [3, 4]]]);
  });
  it("parseDbf reads trimmed text fields of live records", () => {
    const enc = new TextEncoder();
    const header = new Uint8Array(32 + 2 * 32 + 1);
    const hv = new DataView(header.buffer);
    header[0] = 3;
    hv.setUint32(4, 2, true); // records
    hv.setUint16(8, header.length, true);
    hv.setUint16(10, 1 + 6 + 4, true);
    header.set(enc.encode("NAME"), 32); header[32 + 11] = "C".charCodeAt(0); header[32 + 16] = 6;
    header.set(enc.encode("ID"), 64); header[64 + 11] = "C".charCodeAt(0); header[64 + 16] = 4;
    header[96] = 0x0d;
    const rec = (live: string, name: string, id: string) => enc.encode(live + name.padEnd(6) + id.padEnd(4));
    const buf = new Uint8Array([...header, ...rec(" ", "Vrh", "7"), ...rec("*", "gone", "8")]);
    expect(parseDbf(buf, "utf-8")).toEqual([{ NAME: "Vrh", ID: "7" }]);
  });
});
