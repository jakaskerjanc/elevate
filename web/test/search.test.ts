import { describe, expect, it } from "vitest";
import { aliases, classify, importance, parseEle } from "../scripts/place-tags.ts";
import { describe as describePlace } from "../src/search/index.ts";
import { matchName, normalize, parseIndex, PlaceIndex, prepareQuery, SCORE, type IndexRow, type Place } from "../src/search/places.ts";

const place = (name: string, kind: Place["kind"], importance: number, extra: Partial<Place> = {}): Place => ({
  name, kind, importance, lngLat: [14, 46], aliases: [], ...extra,
});
const match = (name: string, query: string) => {
  const n = normalize(name);
  return matchName(n, n.split(" "), prepareQuery(query));
};
const names = (index: PlaceIndex, q: string) => index.search(q).map((r) => `${r.place.name} (${r.place.kind})`);

describe("normalize", () => {
  it("folds case and diacritics, and turns punctuation into single spaces", () => {
    expect(normalize("Vršič")).toBe("vrsic");
    expect(normalize("  Koča na  Doliču ")).toBe("koca na dolicu");
    expect(normalize("Sv. Jošt nad Kranjem")).toBe("sv jost nad kranjem");
    expect(normalize("Kofce gora / Hüttenberg")).toBe("kofce gora huttenberg");
    expect(normalize("Đurđevac, Łódź, Straße")).toBe("durdevac lodz strasse");
  });
});

describe("matchName", () => {
  it("scores exact > prefix > whole word > word prefix > substring", () => {
    expect(match("Triglav", "triglav")).toBe(SCORE.exact);
    expect(match("Triglav", "TRIGL")).toBe(SCORE.prefix);
    expect(match("Prelaz Vršič", "vrsic")).toBe(SCORE.word);
    expect(match("Bohinjsko jezero", "jez boh")).toBe(SCORE.wordPrefix);
    expect(match("Triglav", "glav")).toBe(SCORE.substring);
    expect(match("Triglav", "xyz")).toBe(0);
  });

  it("ignores diacritics in the query and the name", () => {
    expect(match("Vršič", "vrsic")).toBe(SCORE.exact);
    expect(match("Vrsic", "Vršič")).toBe(SCORE.exact);
  });

  it("matches another grammatical case of a word (Kredarica, na Kredarici)", () => {
    expect(match("Triglavski dom na Kredarici", "Kredarica")).toBe(SCORE.stem);
  });

  it("forgives one typo in words of 4+ letters, not in short ones", () => {
    expect(match("Triglav", "triglaw")).toBe(SCORE.fuzzy);
    expect(match("Krn", "kra")).toBe(0);
  });

  it("needs every query word, each on a different word of the name", () => {
    expect(match("Bohinjsko jezero", "bohinj bled")).toBe(0);
    expect(match("Jezero", "jezero jezero")).toBe(0);
  });

  it("needs 3 letters for a substring match", () => {
    expect(match("Triglav", "gl")).toBe(0);
  });
});

describe("PlaceIndex.search", () => {
  const index = new PlaceIndex([
    place("Vršič", "peak", 45, { ele: 1737 }),
    place("Vršič", "peak", 48, { ele: 1897 }),
    place("Prelaz Vršič", "pass", 82, { ele: 1611 }),
    place("Krn", "hamlet", 20),
    place("Krn", "peak", 75, { ele: 2244 }),
    place("Krnsko jezero", "lake", 58),
    place("Kranj", "town", 100),
    place("Kranjska Gora", "town", 85),
    place("Blejsko jezero", "lake", 68, { aliases: ["Lake Bled"] }),
    place("Bled", "town", 85),
    place("Triglav", "peak", 87, { ele: 2864 }),
    place("Triglavski dom na Kredarici", "hut", 75, { ele: 2515 }),
    place("Kredarica", "peak", 61, { ele: 2540 }),
  ]);

  it("puts an exact match of a well-known place first", () => {
    expect(names(index, "Krn")[0]).toBe("Krn (peak)");
    expect(names(index, "bled")[0]).toBe("Bled (town)");
    expect(names(index, "Triglav")[0]).toBe("Triglav (peak)");
  });

  it("lets an important place beat a slightly better match: the Vršič pass before small peaks", () => {
    expect(names(index, "vrsic")).toEqual(["Prelaz Vršič (pass)", "Vršič (peak)", "Vršič (peak)"]);
  });

  it("ranks peaks of the same name by elevation (their importance)", () => {
    const peaks = index.search("vrsic").filter((r) => r.place.kind === "peak");
    expect(peaks.map((r) => r.place.ele)).toEqual([1897, 1737]);
  });

  it("ranks prefix matches by importance", () => {
    expect(names(index, "kr").slice(0, 3)).toEqual(["Kranj (town)", "Kranjska Gora (town)", "Krn (peak)"]);
  });

  it("finds a hut by the place it is named after", () => {
    expect(names(index, "kredarica")).toEqual(["Kredarica (peak)", "Triglavski dom na Kredarici (hut)"]);
  });

  it("matches aliases and reports which one matched", () => {
    const [r] = index.search("lake bled");
    expect(r.place.name).toBe("Blejsko jezero");
    expect(r.alias).toBe("Lake Bled");
  });

  it("returns at most `limit` results and nothing for an empty query", () => {
    expect(index.search("k", 2)).toHaveLength(2);
    expect(index.search("  ")).toEqual([]);
  });
});

describe("index file", () => {
  it("reads rows with and without the optional columns", () => {
    const rows: IndexRow[] = [
      ["Triglav", "peak", 1383658, 4637830, 2864, 87],
      ["Bohinjsko jezero", "lake", 1385000, 4628000, null, 72, 12.5, "Bled", "Lake Bohinj;Wocheiner See"],
      ["Somewhere", "unknown-kind", 0, 0, null, 1],
    ];
    const [triglav, lake, ...rest] = parseIndex({ version: 1, source: "test", places: rows });
    expect(triglav).toMatchObject({ name: "Triglav", kind: "peak", lngLat: [13.83658, 46.3783], ele: 2864, aliases: [] });
    expect(lake).toMatchObject({ zoom: 12.5, near: "Bled", aliases: ["Lake Bohinj", "Wocheiner See"], ele: undefined });
    expect(rest).toEqual([]); // kinds this build does not know are skipped
  });

  it("describes a place as kind · elevation · nearest town", () => {
    expect(describePlace(place("Krn", "peak", 75, { ele: 2244, near: "Kobarid" }))).toBe("Peak · 2244 m · near Kobarid");
    expect(describePlace(place("Bled", "town", 85))).toBe("Town");
  });
});

describe("OSM tags", () => {
  it("classifies the kinds of place the index holds", () => {
    expect(classify({ natural: "peak" })).toBe("peak");
    expect(classify({ natural: "saddle", mountain_pass: "yes" })).toBe("pass");
    expect(classify({ natural: "saddle" })).toBe("saddle");
    expect(classify({ tourism: "alpine_hut", building: "yes" })).toBe("hut");
    expect(classify({ place: "city" })).toBe("town");
    expect(classify({ natural: "water", water: "lake" })).toBe("lake");
    expect(classify({ natural: "water", water: "river" })).toBeUndefined();
    expect(classify({ amenity: "shelter", shelter_type: "public_transport" })).toBeUndefined();
    expect(classify({ office: "insurance" })).toBeUndefined();
  });

  it("reads elevations in the forms OSM has them", () => {
    expect(parseEle("2864")).toBe(2864);
    expect(parseEle("2864 m")).toBe(2864);
    expect(parseEle("1611,4")).toBe(1611);
    expect(parseEle("unknown")).toBeUndefined();
    expect(parseEle(undefined)).toBeUndefined();
  });

  it("ranks higher peaks and places with a Wikipedia article higher", () => {
    expect(importance("peak", {}, 2864, 0)).toBeGreaterThan(importance("peak", {}, 1737, 0));
    expect(importance("peak", { wikipedia: "sl:Krn" }, 2244, 0)).toBeGreaterThan(importance("peak", {}, 2244, 0));
    expect(importance("town", { place: "city", wikipedia: "x" }, undefined, 0)).toBe(100);
    expect(importance("lake", {}, undefined, 3e6)).toBeGreaterThan(importance("lake", {}, undefined, 100));
  });

  it("keeps other names that differ from the name", () => {
    expect(aliases({ name: "Blejsko jezero", "name:sl": "Blejsko jezero", "name:en": "Lake Bled", alt_name: "Veldener See;Bleder See" }))
      .toEqual(["Veldener See", "Bleder See", "Lake Bled"]);
  });
});
