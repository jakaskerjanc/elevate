// Terrain of the PZS-style map: elevation-tinted ground, land cover, rock and scree, water,
// shading, contours and cliffs. Bottom to top.
import { img } from "../sprites.ts";
import { SOURCE, classIn, subclassIn, zoomLinear, type Expr, type Layer } from "../util.ts";
import { pzsColors as c, pzsFonts, pzsWidths } from "./palette.ts";

const LANDCOVER = { source: SOURCE, "source-layer": "landcover" } as const;
const LANDUSE = { source: SOURCE, "source-layer": "landuse" } as const;
const stops = (s: [number, number][]): Expr => ["interpolate", ["linear"], ["zoom"], ...s.flat()] as Expr;
const P = (name: string, h: number) => img(name, h, "pzs-res");

const ROCK_SUB = ["bare_rock", "rock"];

export function pzsTerrain(): Layer[] {
  return [
    { id: "pzs-style-background", type: "background", paint: { "background-color": c.ground } },
    {
      id: "pzs-style-relief",
      type: "color-relief",
      source: "dem",
      paint: { "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...c.relief.flat()] as never },
    } as Layer,
    { id: "pzs-style-grass", type: "fill", ...LANDCOVER, filter: classIn("grass"), paint: { "fill-color": c.grass } },
    { id: "pzs-style-scrub", type: "fill", ...LANDCOVER, filter: subclassIn("scrub", "shrubbery"), paint: { "fill-color": c.scrubTint } },
    {
      id: "pzs-style-scrub-pattern",
      type: "fill",
      ...LANDCOVER,
      minzoom: 11,
      filter: subclassIn("scrub", "shrubbery"),
      paint: { "fill-pattern": P("dwarf-pine", 44) },
    },
    { id: "pzs-style-farmland", type: "fill", ...LANDCOVER, filter: classIn("farmland"), paint: { "fill-color": c.farmland } },
    { id: "pzs-style-residential", type: "fill", ...LANDUSE, filter: classIn("residential", "suburb", "quarter", "neighbourhood"), paint: { "fill-color": c.residential } },
    { id: "pzs-style-wood", type: "fill", ...LANDCOVER, filter: classIn("wood"), paint: { "fill-color": c.wood } },
    { id: "pzs-style-glacier", type: "fill", ...LANDCOVER, filter: classIn("ice"), paint: { "fill-color": c.glacier } },
    {
      id: "pzs-style-rock",
      type: "fill",
      ...LANDCOVER,
      filter: ["all", classIn("rock"), subclassIn(...ROCK_SUB)],
      paint: { "fill-color": c.rock },
    },
    {
      id: "pzs-style-rock-hatch",
      type: "fill",
      ...LANDCOVER,
      minzoom: 12,
      filter: ["all", classIn("rock"), subclassIn(...ROCK_SUB)],
      paint: { "fill-pattern": P("rock-hatch", 22), "fill-opacity": 0.85 },
    },
    {
      id: "pzs-style-scree",
      type: "fill",
      ...LANDCOVER,
      filter: ["all", classIn("rock"), ["!", subclassIn(...ROCK_SUB)]],
      paint: { "fill-color": c.scree },
    },
    {
      id: "pzs-style-scree-dots",
      type: "fill",
      ...LANDCOVER,
      filter: ["all", classIn("rock"), ["!", subclassIn(...ROCK_SUB)]],
      paint: { "fill-pattern": P("scree-dots", 14) },
    },
    { id: "pzs-style-water", type: "fill", source: SOURCE, "source-layer": "water", paint: { "fill-color": c.water } },
    ...([["perennial", ["!=", ["get", "intermittent"], 1], undefined], ["intermittent", ["==", ["get", "intermittent"], 1], [4, 2.5]]] as [string, Expr, number[] | undefined][]).map(
      ([name, filt, dash]): Layer => ({
        id: name === "perennial" ? "pzs-style-waterway" : `pzs-style-waterway-${name}`,
        type: "line",
        source: SOURCE,
        "source-layer": "waterway",
        filter: ["all", ["!=", ["get", "brunnel"], "tunnel"], filt],
        layout: { "line-cap": dash ? "butt" : "round", "line-join": "round" },
        paint: {
          "line-color": c.waterLine,
          ...(dash ? { "line-dasharray": dash } : {}),
          "line-width": ["interpolate", ["linear"], ["zoom"], ...pzsWidths.water.flatMap(([z, river, stream]) => [z, ["match", ["get", "class"], "river", river, stream]])] as Expr,
        },
      }),
    ),
    {
      id: "pzs-style-hillshade",
      type: "hillshade",
      source: "dem",
      minzoom: 6,
      paint: {
        "hillshade-method": "igor",
        "hillshade-illumination-direction": 315,
        "hillshade-shadow-color": c.hillshadeShadow,
        "hillshade-highlight-color": c.hillshadeHighlight,
        "hillshade-accent-color": c.hillshadeShadow,
        "hillshade-exaggeration": zoomLinear([[6, 0.45], [11, 0.4], [14, 0.4], [15, 0.36]]),
      },
    },
    {
      // lifts the dark shading of the high ground towards the sheets' white-blue
      id: "pzs-style-relief-high",
      type: "color-relief",
      source: "dem",
      paint: { "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...c.reliefHigh.flat()] as never },
    } as Layer,
    {
      id: "pzs-style-contour",
      type: "line",
      source: "contours",
      "source-layer": "contour",
      minzoom: 11,
      filter: ["!=", ["%", ["get", "ele"], 100], 0],
      layout: { "line-join": "round" },
      paint: { "line-color": c.contour, "line-opacity": 0.38, "line-width": stops(pzsWidths.contour) },
    },
    {
      id: "pzs-style-contour-index",
      type: "line",
      source: "contours",
      "source-layer": "contour",
      minzoom: 9,
      filter: ["==", ["%", ["get", "ele"], 100], 0],
      layout: { "line-join": "round" },
      paint: { "line-color": c.contourIndex, "line-opacity": 0.6, "line-width": stops(pzsWidths.contourIndex) },
    },
    {
      id: "pzs-style-contour-label",
      type: "symbol",
      source: "contours",
      "source-layer": "contour",
      minzoom: 12,
      filter: ["==", ["%", ["get", "ele"], 100], 0],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 250,
        "text-field": ["to-string", ["get", "ele"]],
        "text-font": pzsFonts.sans,
        "text-size": 9,
        "text-max-angle": 25,
      },
      paint: { "text-color": c.contourLabel, "text-halo-color": "rgba(255,255,240,0.8)", "text-halo-width": 1 },
    },
    {
      id: "pzs-style-cliff",
      type: "line",
      source: SOURCE,
      "source-layer": "natural_line",
      minzoom: 12,
      filter: classIn("cliff"),
      paint: { "line-color": c.cliff, "line-width": stops([[12, 0.6], [15, 1.2]]) },
    },
    {
      id: "pzs-style-cliff-teeth",
      type: "symbol",
      source: SOURCE,
      "source-layer": "natural_line",
      minzoom: 13,
      filter: classIn("cliff"),
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 14,
        "icon-image": P("cliff-teeth", 6),
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
      },
    },
  ];
}
