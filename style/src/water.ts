// Water areas and waterway lines (Elevate "waterways").
import { zooms } from "./base.ts";
import { palette as c } from "./palette.ts";
import { img } from "./sprites.ts";
import { SOURCE, argb, classIn, mfLine, type Expr, type Layer } from "./util.ts";

const notTunnel: Expr = ["!=", ["get", "brunnel"], "tunnel"];
// tilemaker writes water.intermittent as a string and waterway.intermittent as a number.
const intermittent: Expr = ["==", ["to-number", ["get", "intermittent"], 0], 1];
const WATERWAY = { source: SOURCE, "source-layer": "waterway" } as const;

const waterway = (id: string, classes: string[], width: number, Zmin: number, extra: Expr = notTunnel): Layer => ({
  id,
  type: "line",
  ...WATERWAY,
  ...zooms(Zmin),
  filter: ["all", classIn(...classes), extra],
  layout: { "line-cap": "round", "line-join": "round" },
  paint: mfLine(c.water, width),
});

// Intermittent waterways: white dashes over the blue line.
const intermittentDash = (id: string, classes: string[], width: number, Zmin: number): Layer => ({
  id,
  type: "line",
  ...WATERWAY,
  ...zooms(Zmin),
  filter: ["all", classIn(...classes), notTunnel, intermittent],
  paint: mfLine("#66FFFFFF", width, { dash: [2, 8] }),
});

export const water: Layer[] = [
  {
    id: "water",
    type: "fill",
    source: SOURCE,
    "source-layer": "water",
    metadata: { "elevate:terrain-base": true },
    paint: {
      "fill-color": ["step", ["zoom"], argb(c.water), 13, argb(c.waterHigh)],
      "fill-antialias": false,
    },
  },
  {
    id: "water-intermittent",
    type: "fill",
    source: SOURCE,
    "source-layer": "water",
    metadata: { "elevate:terrain-base": true },
    ...zooms(13),
    filter: intermittent,
    paint: { "fill-pattern": img("p_intermittent", 16) },
  },
  waterway("waterway-stream", ["stream", "ditch"], 0.6, 13),
  waterway("waterway-drain", ["drain"], 0.5, 13),
  waterway("waterway-canal", ["canal"], 0.9, 10),
  waterway("waterway-river", ["river"], 1.1, 8),
  intermittentDash("waterway-stream-intermittent", ["stream", "ditch"], 0.6, 13),
  intermittentDash("waterway-river-intermittent", ["river"], 1.1, 8),
];
