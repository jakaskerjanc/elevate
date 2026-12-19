// Trails and roads of the PZS-style map: marked trails in red (solid for easy routes, dashed for
// demanding ones, dotted for the hardest), unmarked paths thin black dashed, tracks, roads with a
// yellow main-road class, via ferratas, railways and lifts.
import { SOURCE, classIn, subclassIn, type Expr, type Layer } from "../util.ts";
import { pzsColors as c, pzsWidths as w } from "./palette.ts";

const T = { source: SOURCE, "source-layer": "transportation" } as const;
const ramp = (stops: [number, ...number[]][], col: number): Expr => ["interpolate", ["linear"], ["zoom"], ...stops.flatMap((s) => [s[0], s[col]])] as Expr;
const notTunnel: Expr = ["!=", ["get", "brunnel"], "tunnel"];
const marked: Expr = ["==", ["get", "marked"], 1];
const unmarked: Expr = ["!", marked];
const sac: Expr = ["coalesce", ["get", "sac_scale"], 0];
const trailKinds: Expr = ["any", ["all", classIn("path"), ["!", subclassIn("steps", "cycleway", "pedestrian", "via_ferrata")]], classIn("track")];
const easy: Expr = ["<=", sac, 2];
const demanding: Expr = ["all", [">=", sac, 3], ["<=", sac, 4]];
const extreme: Expr = [">=", sac, 5];
// Only graded forest roads (tracktype 1-3) are printed as white roads; the many skid trails and
// ungraded tracks of OSM are drawn as unmarked paths (black dashes), as on the sheets.
const goodTrack: Expr = ["all", classIn("track"), ["in", ["get", "tracktype"], ["literal", ["grade1", "grade2", "grade3"]]]];
const roughTrack: Expr = ["all", classIn("track"), ["!", ["in", ["get", "tracktype"], ["literal", ["grade1", "grade2", "grade3"]]]]];
const roadClasses = ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"];
const mainRoads = classIn("motorway", "trunk", "primary", "secondary");

const SOLID = undefined;
const DASH = [3, 1.6];
const DOT = [0.6, 1.8];

const markedLayers = ([ ["easy", easy, SOLID], ["demanding", demanding, DASH], ["extreme", extreme, DOT] ] as [string, Expr, number[] | undefined][]).flatMap(([name, grade, dash]): Layer[] => [
  {
    id: `pzs-style-trail-marked-casing-${name}`,
    type: "line", ...T, minzoom: 11,
    filter: ["all", trailKinds, marked, notTunnel, grade],
    layout: { "line-cap": "butt", "line-join": "round" },
    // the sheets print a thin black dashed path line under the red one, showing along its lower edge
    paint: { "line-color": c.markedCasing, "line-width": ramp(w.marked, 3), "line-offset": ramp(w.marked, 4), "line-dasharray": [4, 2] },
  },
  {
    id: `pzs-style-trail-marked-${name}`,
    type: "line", ...T, minzoom: 11,
    filter: ["all", trailKinds, marked, notTunnel, grade],
    layout: { "line-cap": dash ? "butt" : "round", "line-join": "round" },
    paint: { "line-color": c.marked, "line-width": ramp(w.marked, 2), ...(dash ? { "line-dasharray": dash } : {}) },
  },
]);

export function pzsRoads(): Layer[] {
  return [
    // Rail and lifts under everything.
    { id: "pzs-style-rail", type: "line", ...T, minzoom: 10, filter: ["all", classIn("rail"), notTunnel], paint: { "line-color": c.rail, "line-width": ramp(w.rail, 1) } },
    { id: "pzs-style-lift", type: "line", ...T, minzoom: 11, filter: classIn("aerialway"), paint: { "line-color": c.lift, "line-width": 0.8, "line-dasharray": [5, 2] } },
    // Roads: casing, then core; main roads in yellow.
    { id: "pzs-style-road-casing", type: "line", ...T, minzoom: 10, filter: ["all", classIn(...roadClasses), notTunnel, ["!", mainRoads]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.roadCasing, "line-width": ramp(w.road, 1) } },
    { id: "pzs-style-road-main-casing", type: "line", ...T, minzoom: 8, filter: ["all", mainRoads, notTunnel], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.roadMainCasing, "line-width": ramp(w.road, 1) } },
    { id: "pzs-style-road", type: "line", ...T, minzoom: 10, filter: ["all", classIn(...roadClasses), notTunnel, ["!", mainRoads]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.road, "line-width": ramp(w.road, 2) } },
    { id: "pzs-style-road-main", type: "line", ...T, minzoom: 8, filter: ["all", mainRoads, notTunnel], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.roadMain, "line-width": ramp(w.road, 2) } },
    // Tracks (forest and farm roads): thin white lines with a grey casing, unless marked (then red below).
    { id: "pzs-style-track-casing", type: "line", ...T, minzoom: 12, filter: ["all", goodTrack, unmarked, notTunnel], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.roadCasing, "line-width": ramp(w.track, 1) } },
    { id: "pzs-style-track", type: "line", ...T, minzoom: 12, filter: ["all", goodTrack, unmarked, notTunnel], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.road, "line-width": ramp(w.track, 2) } },
    // Unmarked paths: thin black dashes.
    { id: "pzs-style-path", type: "line", ...T, minzoom: 12, filter: ["all", ["any", ["all", classIn("path"), ["!", subclassIn("steps", "cycleway", "pedestrian", "via_ferrata")]], roughTrack], unmarked, notTunnel], layout: { "line-join": "round" }, paint: { "line-color": c.unmarked, "line-width": ramp(w.unmarked, 1), "line-dasharray": [5, 2.6] } },
    ...markedLayers,
    // Via ferratas: dark red, short dashes.
    { id: "pzs-style-ferrata", type: "line", ...T, minzoom: 12, filter: ["any", subclassIn("via_ferrata"), ["==", ["get", "via_ferrata"], true]], layout: { "line-join": "round" }, paint: { "line-color": c.ferrata, "line-width": ramp(w.marked, 2), "line-dasharray": [1.2, 1.2] } },
  ];
}
