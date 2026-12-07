// Which OSM objects go into the place search index, and how they are ranked
// (used by build-places.ts; unit-tested in web/test/place-tags.test.ts).
import type { Kind } from "../src/search/kinds.ts";
import type { Tags } from "./osm-pbf.ts";

/** The index kind of an OSM object, or undefined to leave it out. */
export function classify(t: Tags): Kind | undefined {
  const { natural, place, tourism } = t;
  if (natural === "peak" || natural === "volcano" || natural === "hill") return "peak";
  if (t.mountain_pass === "yes") return "pass";
  if (natural === "saddle") return "saddle";
  if (tourism === "alpine_hut") return "hut";
  if (tourism === "wilderness_hut") return "bivouac";
  if (place === "city" || place === "town") return "town";
  if (place === "village") return "village";
  if (place === "suburb" || place === "quarter") return "suburb";
  if (place === "hamlet" || place === "isolated_dwelling" || place === "farm") return "hamlet";
  if (place === "locality") return "locality";
  if (place === "island" || place === "islet") return "island";
  if (natural === "water" && (!t.water || ["lake", "reservoir", "pond", "oxbow", "lagoon"].includes(t.water))) return "lake";
  if (t.waterway === "waterfall" || natural === "waterfall") return "waterfall";
  if (natural === "spring") return "spring";
  if (natural === "valley") return "valley";
  if (natural === "gorge" || natural === "canyon") return "gorge";
  if (natural === "ridge" || natural === "arete") return "ridge";
  if (natural === "mountain_range") return "range";
  if (natural === "cave_entrance") return "cave";
  if (tourism === "viewpoint") return "viewpoint";
  if (tourism === "camp_site") return "campsite";
  if (t.historic === "castle" && t.castle_type !== "manor" && t.castle_type !== "palace") return "castle";
  if (t.landuse === "winter_sports") return "ski";
  if (t.amenity === "shelter" && t.shelter_type !== "public_transport" && t.shelter_type !== "picnic_shelter") return "shelter";
  return undefined;
}

/** Metres from an `ele` tag ("2864", "2864 m", "2,864.5"); undefined if it is not a number. */
export function parseEle(v: string | undefined): number | undefined {
  const m = v?.replace(",", ".").match(/^\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const e = Math.round(Number(m[1]));
  return e > -500 && e < 9000 ? e : undefined;
}

/**
 * How notable a place is, 0-100. Search adds it to the match score, so it decides between
 * equally good matches and lets a well-known place beat a slightly better match ("vrsic": the
 * Vršič pass, "Prelaz Vršič", before thirty small peaks named Vršič).
 */
export function importance(kind: Kind, t: Tags, ele: number | undefined, areaM2: number): number {
  const e = Math.max(0, ele ?? 0);
  let s: number;
  switch (kind) {
    case "town": s = t.place === "city" ? 85 : 65; break;
    case "village": s = 35 + Math.min(15, Number(t.population) / 200 || 0); break;
    case "suburb": s = 30; break;
    case "hamlet": s = t.place === "hamlet" ? 20 : 12; break;
    case "locality": s = 15; break;
    case "peak": s = 10 + e / 50; break;
    case "ridge": s = 25; break;
    case "range": s = 40; break;
    case "pass": s = 35 + e / 60; break; // a road or trail over it (mountain_pass=yes)
    case "saddle": s = 10 + e / 60; break;
    case "hut": s = 30 + e / 100; break;
    case "bivouac": s = 15 + e / 150; break;
    case "shelter": s = 5; break;
    case "lake": s = 10 + 6 * Math.log10(Math.max(areaM2, 1)); break;
    case "waterfall": s = 30; break;
    case "spring": s = 8; break;
    case "valley": s = 30; break;
    case "gorge": s = 30; break;
    case "cave": s = 20; break;
    case "viewpoint": s = 15; break;
    case "island": s = 25; break;
    case "castle": s = 30; break;
    case "campsite": s = 18; break;
    case "ski": s = 40; break;
  }
  // A Wikipedia article is the best sign of a well-known place (many small peaks carry bot-made
  // Wikidata items, so wikidata alone says little).
  if (t.wikipedia) s += 20;
  return Math.round(Math.min(100, Math.max(0, s)));
}

/** Other names a place is searched by (shown when they are what matched). */
export function aliases(t: Tags): string[] {
  const out = new Set<string>();
  for (const k of ["name:sl", "alt_name", "short_name", "loc_name", "official_name", "name:en"]) {
    for (const v of t[k]?.split(";") ?? []) if (v.trim() && v.trim() !== t.name) out.add(v.trim());
  }
  return [...out];
}
