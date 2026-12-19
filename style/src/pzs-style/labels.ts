// Labels of the PZS-style map: peaks in serif bold with the elevation in italic below, huts in
// red, settlements, water and park names, and the GURS REZI names (fields, ridges, valleys,
// streams, farmsteads, ...) in the sheets' typographic code. Later layers are placed first and win
// collisions, so REZI names come first in the list and OSM peaks and huts last.
import { img } from "../sprites.ts";
import { SOURCE, classIn, subclassIn, type Expr, type Layer } from "../util.ts";
import { pzsColors as c, pzsFonts as f } from "./palette.ts";

const name: Expr = ["coalesce", ["get", "name:latin"], ["get", "name"], ""];
const hasName: Expr = ["has", "name:latin"];
const ele: Expr = ["to-string", ["coalesce", ["get", "ele"], ""]];
const P = (file: string, h: number) => img(file, h, "pzs-res");
const halo = { "text-halo-color": c.halo, "text-halo-width": 1.2 };
const step = (...s: [number, number][]): Expr => ["interpolate", ["linear"], ["zoom"], ...s.flat()] as Expr;

/** name on top, elevation (italic) below it */
const withEle = (nameFont: string[], eleFont: string[]): Expr =>
  ["format", name, { "text-font": ["literal", nameFont] }, ["case", ["has", "ele"], ["concat", "\n", ele], ""], { "text-font": ["literal", eleFont], "font-scale": 0.9 }] as Expr;

const PEAK = { source: SOURCE, "source-layer": "mountain_peak" } as const;
const POI = { source: SOURCE, "source-layer": "poi" } as const;
/** poi subclass -> [pzs-res file, height] */
const POI_ICONS: Record<string, [string, number]> = {
  cave_entrance: ["cave", 10], parking: ["parking", 12], bus_stop: ["bus", 12], spring: ["spring", 8],
  wayside_cross: ["cross", 11], wayside_shrine: ["cross", 11], restaurant: ["restaurant", 14], guest_house: ["restaurant", 14],
  monument: ["monument", 13], castle: ["monument", 13], ruins: ["monument", 13],
};
const byElevation: Expr = ["-", 0, ["coalesce", ["get", "ele"], 0]];

const rezi = (id: string, kinds: string[], layout: Layer["layout"], paint: Record<string, unknown>, minzoom?: number): Layer =>
  ({
    id: `pzs-style-name-${id}`,
    type: "symbol",
    source: SOURCE,
    "source-layer": "rezi_name",
    ...(minzoom !== undefined ? { minzoom } : {}),
    filter: ["all", classOrKind(kinds), [">=", ["zoom"], ["get", "minzoom"]], ["<", ["zoom"], ["get", "maxzoom"]]],
    layout: { "text-field": ["get", "name"], "text-max-width": 8, ...layout },
    paint: { ...halo, ...paint },
  }) as Layer;

function classOrKind(kinds: string[]): Expr {
  return ["in", ["get", "kind"], ["literal", kinds]];
}

export function pzsLabels(): Layer[] {
  return [
    // ---- REZI names (lowest priority)
    rezi("field", ["field"], { "text-font": f.sans, "text-size": step([10, 9], [13, 12], [14, 15], [15, 18]) }, { "text-color": "#3a3a3a" }),
    rezi("ridge", ["ridge"], { "text-font": f.serifItalic, "text-size": step([10, 12], [13, 19], [14, 25]), "text-letter-spacing": 0.5 }, { "text-color": "#3a3a3a" }),
    rezi("water", ["stream", "spring", "waterfall", "mouth", "lake", "glacier", "sea"], { "text-font": f.sansBoldItalic, "text-size": step([10, 10], [13, 13], [14, 16]), "symbol-placement": "point" }, { "text-color": c.waterText }),
    rezi("valley-saddle", ["valley", "saddle"], { "text-font": f.serifItalic, "text-size": step([10, 11], [13, 15], [14, 19]), "text-letter-spacing": 0.15 }, { "text-color": c.text }),
    rezi("farmstead", ["farmstead", "building"], { "text-font": f.sans, "text-size": step([12, 10], [14, 14]) }, { "text-color": "#4a4a4a" }, 12),
    rezi("other", ["rock", "cave", "island", "cape", "church", "castle", "other"], { "text-font": f.sans, "text-size": step([12, 10], [14, 14]) }, { "text-color": "#3a3a3a" }, 12),
    // ---- OSM water, parks, settlements
    {
      id: "pzs-style-water-name", type: "symbol", source: SOURCE, "source-layer": "water_name",
      filter: ["all", hasName, ["!", classIn("river", "stream", "canal", "ditch", "drain")]],
      layout: { "text-field": name, "text-font": f.sansBoldItalic, "text-size": step([10, 11], [14, 15]), "text-max-width": 8 },
      paint: { "text-color": c.waterText, ...halo },
    },
    {
      id: "pzs-style-waterway-name", type: "symbol", source: SOURCE, "source-layer": "waterway", minzoom: 11,
      filter: ["all", hasName, classIn("river", "stream")],
      layout: { "symbol-placement": "line", "symbol-spacing": 300, "text-field": name, "text-font": f.sansBoldItalic, "text-size": step([11, 10], [14, 16]), "text-max-angle": 30 },
      paint: { "text-color": c.waterText, ...halo },
    },
    {
      id: "pzs-style-park-name", type: "symbol", source: SOURCE, "source-layer": "park", minzoom: 9,
      filter: ["all", ["==", ["geometry-type"], "Point"], hasName],
      layout: { "text-field": name, "text-font": f.sansItalic, "text-size": 12, "text-max-width": 10, "text-letter-spacing": 0.15 },
      paint: { "text-color": c.parkText, ...halo },
    },
    {
      id: "pzs-style-place", type: "symbol", source: SOURCE, "source-layer": "place",
      filter: ["all", hasName, classIn("city", "town", "village", "hamlet", "suburb", "isolated_dwelling")],
      layout: {
        "text-field": name,
        "text-font": ["match", ["get", "class"], ["city", "town"], ["literal", f.sansBold], ["literal", f.sans]] as never,
        "text-size": ["match", ["get", "class"], "city", 20, "town", 17, "village", 15, "hamlet", 13, 12] as never,
        "text-max-width": 8,
        "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
      },
      paint: { "text-color": c.text, ...halo },
    },
    // ---- OSM point symbols (caves, parking, churches, crosses, springs, ...)
    {
      id: "pzs-style-poi", type: "symbol", ...POI, minzoom: 13,
      filter: ["any", subclassIn(...Object.keys(POI_ICONS)), classIn("place_of_worship")],
      layout: {
        "icon-image": ["match", ["get", "subclass"], ...Object.entries(POI_ICONS).flatMap(([k, [file, h]]) => [k, P(file, h)]), P("church", 12)] as never,
        "icon-allow-overlap": false, "icon-padding": 2,
        "text-field": ["step", ["zoom"], "", 14, name] as never,
        "text-font": f.sans, "text-size": 11, "text-anchor": "left", "text-offset": [0.9, 0], "text-max-width": 8, "text-optional": true,
        "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
      },
      paint: { "text-color": c.text, ...halo },
    },
    // ---- natural and cultural attractions (green), alpine dwellings (black house)
    {
      id: "pzs-style-attraction", type: "symbol", ...POI, minzoom: 12,
      filter: ["all", subclassIn("attraction"), hasName],
      layout: {
        "icon-image": P("attraction", 14), "icon-allow-overlap": false, "icon-padding": 2,
        "text-field": name, "text-font": f.sansBold, "text-size": step([12, 10], [14, 13]), "text-anchor": "left", "text-offset": [1, 0], "text-max-width": 7, "text-optional": true,
      },
      paint: { "text-color": c.attractionText, ...halo },
    },
    {
      id: "pzs-style-dwelling", type: "symbol", ...POI, minzoom: 12,
      filter: ["all", subclassIn("chalet", "farm")],
      layout: {
        "icon-image": P("dwelling", 12), "icon-allow-overlap": false, "icon-padding": 2,
        "text-field": ["step", ["zoom"], "", 13, name] as never, "text-font": f.sans, "text-size": step([13, 10], [14, 13]), "text-anchor": "left", "text-offset": [0.9, 0], "text-max-width": 8, "text-optional": true,
      },
      paint: { "text-color": c.text, ...halo },
    },
    // ---- OSM huts and peaks (win collisions)
    {
      id: "pzs-style-hut", type: "symbol", ...POI, minzoom: 11,
      filter: ["all", subclassIn("alpine_hut", "wilderness_hut"), hasName],
      layout: {
        "icon-image": P("hut", 14), "icon-allow-overlap": true,
        "text-field": ["format", name, { "text-font": ["literal", f.sansNarrowBold] }, ["case", ["has", "ele"], ["concat", "\n", ele], ""], {}] as never,
        "text-font": f.sansNarrowBold, "text-size": step([11, 10], [13, 12], [14, 19]), "text-anchor": "left", "text-offset": [0.9, 0], "text-max-width": 9, "text-optional": true,
      },
      paint: { "text-color": c.hutText, ...halo },
    },
    {
      id: "pzs-style-saddle", type: "symbol", ...PEAK, minzoom: 12,
      filter: classIn("saddle"),
      layout: { "icon-image": P("saddle", 10), "icon-allow-overlap": true, "text-field": withEle(f.serifBoldItalic, f.serifBoldItalic), "text-font": f.serifBoldItalic, "text-size": step([12, 11], [14, 17]), "text-anchor": "top", "text-offset": [0, 0.6], "text-max-width": 9, "symbol-sort-key": byElevation },
      paint: { "text-color": c.text, ...halo },
    },
    {
      id: "pzs-style-peak", type: "symbol", ...PEAK, minzoom: 9,
      filter: classIn("peak", "volcano"),
      layout: {
        "icon-image": ["case", hasName, P("peak", 12), P("spot", 6)] as never, "icon-allow-overlap": true,
        "text-field": ["step", ["zoom"], name, 11, withEle(f.serifBoldItalic, f.serifBoldItalic)] as never,
        "text-font": f.serifBoldItalic, "text-size": step([9, 10], [12, 11], [13, 15], [14, 25]), "text-anchor": "top", "text-offset": [0, 0.5], "text-max-width": 9,
        "symbol-sort-key": byElevation,
      },
      paint: { "text-color": c.text, ...halo },
    },
  ];
}
