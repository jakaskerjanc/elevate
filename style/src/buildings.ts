// Buildings: quiet blocks from z13, so villages and huts read without urban clutter.
import { palette as c } from "./palette.ts";
import { SOURCE, zoomLinear, type Layer } from "./util.ts";

export const buildings: Layer[] = [
  {
    id: "building",
    type: "fill",
    source: SOURCE,
    "source-layer": "building",
    minzoom: 13,
    paint: {
      "fill-color": c.building,
      "fill-outline-color": c.buildingLine,
      "fill-opacity": zoomLinear([[13, 0.6], [15, 1]]),
    },
  },
];
