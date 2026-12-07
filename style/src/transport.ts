// Roads, tracks, paths, railways, aerialways (Elevate "highway casings", "highway cores",
// "railways", "aerial ways"). As in Elevate, every casing is drawn before any core.
import { zooms } from "./base.ts";
import { palette as c } from "./palette.ts";
import { SOURCE, argb, classIn, mfLine, mfWidth, mz, subclassIn, type Expr, type Layer, type PerZoom } from "./util.ts";

const TRANSPORT = { source: SOURCE, "source-layer": "transportation" } as const;
const isTunnel: Expr = ["==", ["get", "brunnel"], "tunnel"];
const tunnelFade: Expr = ["case", isTunnel, 0.4, 1];
const unpaved: Expr = ["==", ["get", "surface"], "unpaved"];
const paved: Expr = ["==", ["get", "surface"], "paved"];

interface LineOpts {
  Zmin?: number;
  Zmax?: number;
  dash?: number[];
  cap?: "butt" | "round";
  dy?: PerZoom;
}

/** One Elevate <line> on the transportation layer. `color` may be an expression. */
function line(id: string, filter: Expr, color: string | Expr, width: PerZoom, o: LineOpts = {}): Layer {
  const paint = mfLine(typeof color === "string" ? color : "#000000", width, { dash: o.dash, dy: o.dy });
  return {
    id,
    type: "line",
    ...TRANSPORT,
    ...zooms(o.Zmin, o.Zmax),
    filter,
    layout: { "line-cap": o.cap ?? (o.dash ? "butt" : "round"), "line-join": "round" },
    paint: { ...paint, "line-color": typeof color === "string" ? paint["line-color"] : color, "line-opacity": tunnelFade },
  };
}

const minor = classIn("minor");
const livingStreet = ["all", minor, subclassIn("living_street")] as Expr;
const majorClasses = ["tertiary", "secondary", "primary", "trunk"] as const;
const serviceMain: Expr = ["all", classIn("service"), ["!", ["in", ["get", "service"], ["literal", ["driveway", "emergency_access", "drive-through", "parking_aisle"]]]]];
const serviceMinor: Expr = ["all", classIn("service"), ["in", ["get", "service"], ["literal", ["driveway", "emergency_access", "drive-through", "parking_aisle"]]]];
const track = classIn("track");
const grade = (...g: string[]): Expr => ["in", ["get", "tracktype"], ["literal", g]];
const path = classIn("path");
const pathOnly = (...sub: string[]): Expr => ["all", path, subclassIn(...sub)];

// ---------------------------------------------------------------- casings
const casings: Layer[] = [
  // Tracks: the brown line is their casing.
  line("track-casing-z12", ["all", track, grade("grade1")], c.track, 1.4, { Zmin: 12, Zmax: 12, cap: "butt" }),
  line("track-casing-z13", track, c.track, 1.2, { Zmin: 13, Zmax: 13, cap: "butt" }),
  line("track-casing-grade12", ["all", track, grade("grade1", "grade2")], c.track, 0.95, { Zmin: 14, cap: "butt" }),
  line("track-casing-grade3", ["all", track, grade("grade3")], c.track, 0.95, { Zmin: 14, dash: [21, 5] }),
  line("track-casing-grade4", ["all", track, grade("grade4")], c.track, 0.95, { Zmin: 14, dash: [21, 5, 8, 5] }),
  line("track-casing-grade5", ["all", track, grade("grade5")], c.track, 0.95, { Zmin: 14, dash: [8, 5] }),
  line("track-casing-nograde", ["all", track, ["!", ["has", "tracktype"]]], c.track, 0.95, { Zmin: 14, dash: [4, 1, 11, 1, 4, 5] }),

  line("service-casing", serviceMain, c.serviceCasing, 1.1, { Zmin: 13 }),
  line("service-minor-casing", serviceMinor, c.serviceCasing, 0.7, { Zmin: 15 }),
  line("minor-casing", ["any", minor, pathOnly("pedestrian")], c.roadCasing, 1.3, { Zmin: 12 }),
  line("major-casing", classIn(...majorClasses), c.roadCasing, 1.45, { Zmin: 12, cap: "butt" }),
  line("motorway-casing", classIn("motorway"), c.motorway, 2, { Zmin: 12, cap: "butt" }),
];

// ---------------------------------------------------------------- paths
// Colour by SAC scale; without one, footways and paved paths grey, other paths brown.
const sacColor: Expr = [
  "match",
  ["coalesce", ["get", "sac_scale"], 0],
  1, argb(c.pathT1),
  2, argb(c.pathT2),
  3, argb(c.pathT3),
  [4, 5, 6], argb(c.pathT4),
  ["case", ["any", subclassIn("footway"), paved], argb(c.footway), argb(c.path)],
];
const hasSac: Expr = ["has", "sac_scale"];
const visibility = (...v: string[]): Expr => ["in", ["get", "trail_visibility"], ["literal", v]];
const noVisibility: Expr = ["!", ["has", "trail_visibility"]];
const trail = pathOnly("path", "footway", "bridleway");

// Dash by trail visibility: good (or unknown without SAC) long dashes; unknown with SAC dash-dot;
// intermediate and bad shorter dashes.
const pathVariants: [string, Expr, number[], number[]][] = [
  ["good", ["any", visibility("excellent", "good"), ["all", noVisibility, ["!", hasSac]]], [17, 1], [0, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 3]],
  ["unknown", ["all", noVisibility, hasSac], [11, 2, 2, 2], [0, 3, 1, 3, 1, 9]],
  ["intermediate", visibility("intermediate"), [9, 7], [0, 1, 1, 2, 1, 2, 1, 8]],
  ["bad", visibility("bad", "horrible", "no"), [4, 6], [0, 1.5, 1, 7.5]],
];

const paths: Layer[] = [
  ...pathVariants.flatMap(([name, vis, dash, dots]): Layer[] => [
    line(`path-${name}`, ["all", trail, vis], sacColor, 0.65, { Zmin: 13, dash }),
    // T5 and T6: white dots over the black line; T6 also a thin white centre.
    line(`path-${name}-t56`, ["all", trail, vis, [">=", ["coalesce", ["get", "sac_scale"], 0], 5]], c.pathT5Dots, 0.65, { Zmin: 13, dash: dots }),
    line(`path-${name}-t6`, ["all", trail, vis, ["==", ["get", "sac_scale"], 6]], c.white, 0.15, { Zmin: 13, dash }),
  ]),
  line("steps", pathOnly("steps"), c.footway, 0.65, { Zmin: 13, cap: "butt" }),
  line("steps-pattern", pathOnly("steps"), ["case", hasSac, sacColor, argb("#DDDDDD")], 0.65, { Zmin: 13, dash: [3, 3] }),
  line("cycleway", pathOnly("cycleway"), c.cycleway, 0.8, { Zmin: 13 }),
];

// ---------------------------------------------------------------- via ferratas
// Elevate's via_ferrata_flag, which OpenAndroMaps sets on highway=via_ferrata and on paths with a
// via_ferrata_scale: a via ferrata itself is only a grey chain (no SAC colour); both get grey bars.
export const viaFerrata: Expr = ["==", ["get", "via_ferrata"], true];
const ferrataWay = pathOnly("via_ferrata");
const ferrata: Layer[] = [
  line("via-ferrata-chain-low", ferrataWay, c.viaFerrata, 0.6, { Zmin: 13, Zmax: 14, dash: [0, 2, 2, 11, 2, 4, 2, 2] }),
  line("via-ferrata-chain", ferrataWay, c.viaFerrata, 0.6, { Zmin: 15, dash: [0, 2.5, 1, 12, 1, 5, 1, 2.5] }),
  line("via-ferrata-chain-centre", ferrataWay, c.viaFerrata, 0.15, { Zmin: 15, dash: [0, 1, 4, 9, 4, 2, 4, 1] }),
  line("via-ferrata-bars-halo", ["all", path, viaFerrata], c.white, 1.6, { Zmin: 13, dash: [0, 6, 6, 13] }),
  line("via-ferrata-bars", ["all", path, viaFerrata], c.viaFerrataBar, 1.4, { Zmin: 13, dash: [0, 7, 4, 14] }),
];

// ---------------------------------------------------------------- cores
const majorCore = (cls: (typeof majorClasses)[number], color: string): Layer =>
  line(`${cls}-core`, classIn(cls), color, 1.05, { Zmin: 12 });

const cores: Layer[] = [
  ...ferrata,
  // Track cores.
  line("track-core-grade1-low", ["all", track, grade("grade1")], c.white, 0.8, { Zmin: 12, Zmax: 13 }),
  line("track-core-z13", ["all", track, ["!", grade("grade1")]], c.unpaved, 0.8, { Zmin: 13, Zmax: 13 }),
  // Z14+: white core on grade 1, light unpaved core on the rest (as the rendered Elevate shows;
  // the theme's thin dark centre line does not appear in its output).
  line("track-core", track, ["case", ["all", grade("grade1"), ["!", unpaved]], argb(c.white), argb(c.unpaved)], 0.5, { Zmin: 14 }),

  line("service-core", serviceMain, ["step", ["zoom"], argb(c.white), mz(14), ["case", unpaved, argb(c.unpaved), argb(c.white)]], 0.65, { Zmin: 13 }),
  line("service-minor-core", serviceMinor, ["case", unpaved, argb(c.unpaved), argb(c.white)], 0.35, { Zmin: 15 }),
  line("pedestrian-core", pathOnly("pedestrian"), c.white, 0.9, { Zmin: 12 }),
  line("minor-core", ["all", minor, ["!", livingStreet]], ["step", ["zoom"], argb(c.white), mz(14), ["case", unpaved, argb(c.unpaved), argb(c.white)]], 0.9, { Zmin: 12 }),
  line("living-street-core", livingStreet, c.livingStreet, 0.9, { Zmin: 12 }),

  // Major roads: cores only below Z12.
  line("tertiary-low", classIn("tertiary"), c.tertiaryLow, 1.5, { Zmin: 11, Zmax: 11 }),
  line("secondary-low", classIn("secondary"), c.secondaryLow, 1.5, { Zmin: 10, Zmax: 11 }),
  line("primary-low", classIn("primary"), c.primary, { 0: 1.7 }, { Zmin: 8, Zmax: 11 }),
  line("trunk-low", classIn("trunk"), c.trunk, 1.7, { Zmin: 8, Zmax: 11 }),
  line("motorway-low", classIn("motorway"), c.motorway, 1.8, { Zmin: 7, Zmax: 11 }),
  majorCore("tertiary", c.tertiary),
  majorCore("secondary", c.secondary),
  majorCore("primary", c.primary),
  majorCore("trunk", c.trunk),
  line("motorway-core", classIn("motorway"), c.motorwayCore, 0.55, { Zmin: 12 }),
];

// ---------------------------------------------------------------- railways, aerialways
const railMain: Expr = ["all", classIn("rail"), subclassIn("rail", "narrow_gauge", "preserved", "funicular")];
const rail: Layer[] = [
  line("rail-low", railMain, c.railLow, 0.2, { Zmin: 10, Zmax: 12 }),
  line("rail-low-ties", railMain, c.railLow, 0.5, { Zmin: 10, Zmax: 12, dash: [2, 3, 2, 14] }),
  line("rail-casing", railMain, c.rail, 0.55, { Zmin: 13, cap: "butt" }),
  line("rail-core", railMain, c.railCore, 0.4, { Zmin: 13, cap: "butt" }),
  line("rail-dash", railMain, c.rail, 0.4, { Zmin: 13, dash: [15, 15] }),
  line("tram", classIn("transit"), "#9999CC", 0.2, { Zmin: 13 }),
  line("tram-ties", classIn("transit"), "#9999CC", 0.5, { Zmin: 13, dash: [2, 3, 2, 14] }),

  line("aerialway", ["all", classIn("aerialway"), subclassIn("cable_car", "gondola", "chair_lift", "mixed_lift")], c.aerialway, 0.3, { Zmin: 11, cap: "butt" }),
  line("aerialway-pylons", ["all", classIn("aerialway"), subclassIn("cable_car", "gondola", "chair_lift", "mixed_lift")], c.aerialway, 4, { Zmin: 11, dash: [0, 10, 1.5, 200] }),
  line("drag-lift", ["all", classIn("aerialway"), ["!", subclassIn("cable_car", "gondola", "chair_lift", "mixed_lift")]], c.dragLift, 0.2, { Zmin: 14, cap: "butt" }),
  line("drag-lift-pylons", ["all", classIn("aerialway"), ["!", subclassIn("cable_car", "gondola", "chair_lift", "mixed_lift")]], c.dragLift, 3, { Zmin: 14, dash: [0, 10, 1.5, 150] }),
  line("ferry", classIn("ferry"), "#5EA9DC", 0.6, { Zmin: 10, dash: [6, 4] }),
];

const aeroway: Layer[] = [
  {
    id: "aeroway-area",
    type: "fill",
    source: SOURCE,
    "source-layer": "aeroway",
    minzoom: 11,
    filter: ["all", ["==", ["geometry-type"], "Polygon"], classIn("runway", "taxiway", "apron", "helipad")],
    paint: { "fill-color": "#dddddd" },
  },
  {
    id: "aeroway-runway",
    type: "line",
    source: SOURCE,
    "source-layer": "aeroway",
    minzoom: 11,
    filter: ["all", ["==", ["geometry-type"], "LineString"], classIn("runway", "taxiway")],
    paint: { "line-color": "#bbbbbb", "line-width": mfWidth({ 0: 2, 14: 4 }) },
  },
];

export const transport: Layer[] = [...aeroway, ...casings, ...paths, ...cores, ...rail];
