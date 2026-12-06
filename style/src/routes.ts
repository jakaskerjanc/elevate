// Hiking routes (Elevate "hiking-routes"): the hiking_route layer holds each way's most
// important route network (iwn, nwn, rwn, lwn) and that route's ref.
import { zooms } from "./base.ts";
import { fonts, palette as c } from "./palette.ts";
import { SOURCE, argb, mfHalo, mfWidth, mz, type Expr, type Layer } from "./util.ts";

const ROUTE = { source: SOURCE, "source-layer": "hiking_route" } as const;
const network = (...n: string[]): Expr => ["in", ["get", "network"], ["literal", n]];

/** Route colour with Elevate's alpha per zoom band: Z12-13 wide and lighter, Z14+ narrow. */
const routeColor = (alpha: Record<string, string>): Expr => [
  "match",
  ["get", "network"],
  "iwn", argb(`#${alpha.iwn}${c.routeIwn.slice(1)}`),
  "nwn", argb(`#${alpha.nwn}${c.routeNwn.slice(1)}`),
  "rwn", argb(`#${alpha.rwn}${c.routeRwn.slice(1)}`),
  argb(`#${alpha.lwn}${c.routeLwn.slice(1)}`),
];

const textHalo: Expr = [
  "match",
  ["get", "network"],
  "iwn", argb(c.routeIwnText),
  "nwn", argb(c.routeNwnText),
  "rwn", argb(c.routeRwnText),
  argb(c.routeLwnText),
];

export const routes: Layer[] = [
  // Z7-11: only national and international routes, solid.
  {
    id: "route-low",
    type: "line",
    ...ROUTE,
    ...zooms(7, 11),
    filter: network("iwn", "nwn"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": ["match", ["get", "network"], "iwn", argb("#0040FF"), argb("#BB0040")],
      "line-width": mfWidth({ 7: 2, 10: 2.5 }),
    },
  },
  {
    id: "route",
    type: "line",
    ...ROUTE,
    ...zooms(12),
    layout: { "line-join": "bevel", "line-cap": "butt" },
    paint: {
      "line-color": ["step", ["zoom"], routeColor({ iwn: "68", nwn: "88", rwn: "87", lwn: "AA" }), mz(14), routeColor({ iwn: "70", nwn: "90", rwn: "A0", lwn: "E0" })],
      "line-width": mfWidth({ 12: 3, 14: 0.9, 17: 0.6 }),
      "line-offset": mfWidth({ 12: 0, 14: -0.8, 17: -0.6 }),
    },
  },
];

export const routeLabels: Layer[] = [
  {
    id: "route-ref",
    type: "symbol",
    ...ROUTE,
    ...zooms(8),
    filter: ["all", ["has", "ref"], ["any", network("iwn", "nwn"), [">=", ["zoom"], mz(12)]]],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": ["step", ["zoom"], 100, mz(14), 300] as never,
      "text-field": ["get", "ref"],
      "text-font": fonts.bold,
      "text-size": ["step", ["zoom"], 8, mz(14), 9] as never,
      "text-offset": ["step", ["zoom"], ["literal", [0, 0]], mz(14), ["literal", [0, -0.2]]] as never,
      "text-keep-upright": true,
      "text-allow-overlap": false,
    },
    paint: { "text-color": argb(c.white), ...mfHalo("#000000", 2.5), "text-halo-color": textHalo },
  },
];
