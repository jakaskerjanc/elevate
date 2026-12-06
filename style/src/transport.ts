// Roads, tracks, paths, railways, aerialways, airports.
// M1 draws tracks and paths plainly; M3 restyles them by difficulty (sac_scale).
import { palette as c } from "./palette.ts";
import { SOURCE, classIn, zoomRamp, type Expr, type Layer } from "./util.ts";

const TRANSPORT = { source: SOURCE, "source-layer": "transportation" } as const;
const tunnelFade: Expr = ["case", ["==", ["get", "brunnel"], "tunnel"], 0.45, 1];

interface RoadClass {
  id: string;
  classes: string[];
  fill: string;
  casing: string;
  minzoom: number;
  casingFrom: number;
  /** Fill width in px at the given zooms. */
  width: [number, number][];
}

// Ordered minor → major: later entries draw on top.
const roads: RoadClass[] = [
  { id: "service", classes: ["service"], fill: c.service, casing: c.casing, minzoom: 14, casingFrom: 14, width: [[14, 1], [16, 4], [18, 10]] },
  { id: "minor", classes: ["minor", "busway"], fill: c.minor, casing: c.casing, minzoom: 12, casingFrom: 13, width: [[12, 0.6], [14, 2.2], [16, 7], [18, 16]] },
  { id: "tertiary", classes: ["tertiary"], fill: c.tertiary, casing: c.casing, minzoom: 10, casingFrom: 12, width: [[10, 0.6], [12, 1.8], [14, 3.5], [16, 9], [18, 20]] },
  { id: "secondary", classes: ["secondary"], fill: c.secondary, casing: c.secondaryCasing, minzoom: 8, casingFrom: 11, width: [[8, 0.5], [10, 1], [12, 2.4], [14, 4], [16, 10], [18, 22]] },
  { id: "primary", classes: ["primary"], fill: c.primary, casing: c.primaryCasing, minzoom: 7, casingFrom: 10, width: [[7, 0.6], [9, 1.2], [12, 2.8], [14, 4.5], [16, 11], [18, 24]] },
  { id: "trunk", classes: ["trunk"], fill: c.trunk, casing: c.trunkCasing, minzoom: 5, casingFrom: 9, width: [[5, 0.6], [8, 1.4], [12, 3.2], [14, 5], [16, 12], [18, 26]] },
  { id: "motorway", classes: ["motorway"], fill: c.motorway, casing: c.motorwayCasing, minzoom: 5, casingFrom: 8, width: [[5, 0.7], [8, 1.6], [12, 3.5], [14, 5.5], [16, 13], [18, 28]] },
];

/** Casing width: the fill width plus a border that grows with zoom. */
const casingWidth = (w: [number, number][]): [number, number][] =>
  w.map(([z, px]) => [z, px + (z >= 15 ? 2.5 : z >= 12 ? 1.6 : 1)]);

const roadCasings: Layer[] = roads.map((r) => ({
  id: `road-${r.id}-casing`,
  type: "line",
  ...TRANSPORT,
  minzoom: r.casingFrom,
  filter: classIn(...r.classes),
  layout: { "line-cap": "round", "line-join": "round" },
  paint: { "line-color": r.casing, "line-width": zoomRamp(1.5, casingWidth(r.width)), "line-opacity": tunnelFade },
}));

const roadFills: Layer[] = roads.map((r) => ({
  id: `road-${r.id}`,
  type: "line",
  ...TRANSPORT,
  minzoom: r.minzoom,
  filter: classIn(...r.classes),
  layout: { "line-cap": "round", "line-join": "round" },
  paint: {
    // Below the casing zoom, minor roads would vanish as white on pale ground: draw them in the casing colour.
    "line-color": r.fill === c.minor || r.fill === c.service || r.fill === c.tertiary
      ? ["step", ["zoom"], r.casing, r.casingFrom, r.fill]
      : r.fill,
    "line-width": zoomRamp(1.5, r.width),
    "line-opacity": tunnelFade,
  },
}));

const subclassIs = (...v: string[]): Expr => ["in", ["get", "subclass"], ["literal", v]];

const tracksAndPaths: Layer[] = [
  {
    id: "track",
    type: "line",
    ...TRANSPORT,
    minzoom: 12,
    filter: classIn("track"),
    layout: { "line-join": "round" },
    paint: {
      "line-color": c.track,
      "line-width": zoomRamp(1.4, [[12, 0.8], [14, 1.4], [16, 2.4], [18, 4]]),
      "line-dasharray": [5, 2],
      "line-opacity": tunnelFade,
    },
  },
  {
    id: "path",
    type: "line",
    ...TRANSPORT,
    minzoom: 12,
    filter: ["all", classIn("path"), ["!", subclassIs("steps", "pedestrian", "platform")]],
    layout: { "line-join": "round" },
    paint: {
      "line-color": c.path,
      "line-width": zoomRamp(1.4, [[12, 0.6], [14, 1.2], [16, 2], [18, 3]]),
      "line-dasharray": [3, 1.5],
      "line-opacity": tunnelFade,
    },
  },
  {
    id: "path-steps",
    type: "line",
    ...TRANSPORT,
    minzoom: 14,
    filter: ["all", classIn("path"), subclassIs("steps")],
    paint: {
      "line-color": c.steps,
      "line-width": zoomRamp(1.4, [[14, 2], [16, 4], [18, 6]]),
      "line-dasharray": [0.3, 0.3],
    },
  },
];

const pedestrian: Layer[] = [
  {
    id: "road-pedestrian",
    type: "line",
    ...TRANSPORT,
    minzoom: 14,
    filter: ["all", classIn("path"), subclassIs("pedestrian")],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#f3f0ea", "line-width": zoomRamp(1.5, [[14, 1.5], [16, 5], [18, 12]]) },
  },
];

const rail: Layer[] = [
  {
    id: "rail",
    type: "line",
    ...TRANSPORT,
    minzoom: 8,
    filter: ["all", classIn("rail"), ["!", subclassIs("tram", "subway", "light_rail")]],
    paint: { "line-color": c.rail, "line-width": zoomRamp(1.4, [[8, 0.6], [12, 1.2], [16, 2.5]]), "line-opacity": tunnelFade },
  },
  {
    id: "rail-ties",
    type: "line",
    ...TRANSPORT,
    minzoom: 12,
    filter: ["all", classIn("rail"), ["!", subclassIs("tram", "subway", "light_rail")], ["!=", ["get", "brunnel"], "tunnel"]],
    paint: {
      "line-color": c.rail,
      "line-width": zoomRamp(1.4, [[12, 3], [16, 6]]),
      "line-dasharray": [0.15, 2.5],
    },
  },
  {
    id: "aerialway",
    type: "line",
    ...TRANSPORT,
    minzoom: 11,
    filter: classIn("aerialway"),
    paint: { "line-color": c.aerialway, "line-width": zoomRamp(1.4, [[11, 0.6], [16, 1.4]]) },
  },
  {
    id: "aerialway-pylons",
    type: "line",
    ...TRANSPORT,
    minzoom: 13,
    filter: classIn("aerialway"),
    paint: { "line-color": c.aerialway, "line-width": zoomRamp(1.4, [[13, 4], [16, 7]]), "line-dasharray": [0.12, 6] },
  },
  {
    id: "ferry",
    type: "line",
    ...TRANSPORT,
    minzoom: 10,
    filter: classIn("ferry"),
    paint: { "line-color": c.ferry, "line-width": 1, "line-dasharray": [4, 3] },
  },
];

const aeroway: Layer[] = [
  {
    id: "aeroway-area",
    type: "fill",
    source: SOURCE,
    "source-layer": "aeroway",
    minzoom: 11,
    filter: ["all", ["==", ["geometry-type"], "Polygon"], classIn("runway", "taxiway", "apron", "helipad")],
    paint: { "fill-color": c.runway },
  },
  {
    id: "aeroway-runway",
    type: "line",
    source: SOURCE,
    "source-layer": "aeroway",
    minzoom: 11,
    filter: ["all", ["==", ["geometry-type"], "LineString"], classIn("runway", "taxiway")],
    paint: { "line-color": c.runway, "line-width": zoomRamp(1.5, [[11, 2], [14, 8], [16, 20]]) },
  },
];

export const transport: Layer[] = [
  ...aeroway,
  ...tracksAndPaths,
  ...pedestrian,
  ...roadCasings,
  ...roadFills,
  ...rail,
];
