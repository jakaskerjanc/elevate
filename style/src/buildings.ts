// Buildings (Elevate "buildings etc"), from Z14.
import { zooms } from "./base.ts";
import { palette as c } from "./palette.ts";
import { SOURCE, argb, mfLine, type Layer } from "./util.ts";

export const buildings: Layer[] = [
  {
    id: "building",
    type: "fill",
    source: SOURCE,
    "source-layer": "building",
    metadata: { "elevate:terrain-base": true },
    ...zooms(14),
    paint: { "fill-color": argb(c.building), "fill-antialias": false },
  },
  {
    id: "building-outline",
    type: "line",
    source: SOURCE,
    "source-layer": "building",
    ...zooms(14),
    paint: mfLine(c.buildingLine, 0.1),
  },
];
