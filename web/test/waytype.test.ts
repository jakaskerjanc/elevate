import { describe, expect, it } from "vitest";
import { tagsPerCoordinate, wayKind } from "../src/route/waytype.ts";

describe("waytype", () => {
  it("classifies BRouter way tags like the map", () => {
    expect(wayKind("highway=path sac_scale=hiking")).toBe("t1");
    expect(wayKind("reversedirection=yes highway=path surface=ground sac_scale=mountain_hiking")).toBe("t2");
    expect(wayKind("highway=path sac_scale=demanding_mountain_hiking")).toBe("t3");
    expect(wayKind("highway=path sac_scale=alpine_hiking")).toBe("t4");
    expect(wayKind("highway=path sac_scale=demanding_alpine_hiking")).toBe("t5");
    expect(wayKind("highway=path sac_scale=difficult_alpine_hiking")).toBe("t6");
    expect(wayKind("highway=via_ferrata sac_scale=alpine_hiking")).toBe("ferrata");
    expect(wayKind("highway=via_ferrata")).toBe("ferrata");
    expect(wayKind("highway=path surface=unpaved")).toBe("path");
    expect(wayKind("highway=track surface=dirt tracktype=grade4")).toBe("track");
    expect(wayKind("highway=tertiary surface=asphalt")).toBe("major");
    expect(wayKind("highway=primary_link")).toBe("major");
    expect(wayKind("highway=residential")).toBe("road");
  });

  it("maps BRouter message rows onto coordinates", () => {
    const coords = [[13.938585, 46.351859], [13.93, 46.35], [13.930630, 46.350294], [13.92, 46.35], [13.926354, 46.351]];
    const messages = [
      ["Longitude", "Latitude", "Elevation", "Distance", "WayTags"],
      ["13930630", "46350294", "1300", "683", "highway=tertiary"],
      ["13926354", "46351000", "1310", "391", "highway=path"],
    ];
    expect(tagsPerCoordinate(coords, messages)).toEqual([undefined, "highway=tertiary", "highway=tertiary", "highway=path", "highway=path"]);
    expect(tagsPerCoordinate(coords, undefined)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});
