// Administrative boundaries: the national border, and regions faintly.
import { palette as c } from "./palette.ts";
import { SOURCE, zoomLinear, type Layer } from "./util.ts";

// Maritime boundaries are already dropped by process.lua.

export const boundaries: Layer[] = [
  {
    id: "boundary-region",
    type: "line",
    source: SOURCE,
    "source-layer": "boundary",
    filter: ["in", ["get", "admin_level"], ["literal", [4, 5, 6]]],
    minzoom: 7,
    paint: { "line-color": c.region, "line-width": 0.8, "line-dasharray": [3, 2] },
  },
  {
    id: "boundary-country-band",
    type: "line",
    source: SOURCE,
    "source-layer": "boundary",
    filter: ["==", ["get", "admin_level"], 2],
    layout: { "line-join": "round" },
    paint: { "line-color": c.country, "line-opacity": 0.2, "line-width": zoomLinear([[5, 3], [10, 6], [14, 10]]) },
  },
  {
    id: "boundary-country",
    type: "line",
    source: SOURCE,
    "source-layer": "boundary",
    filter: ["==", ["get", "admin_level"], 2],
    layout: { "line-join": "round" },
    paint: { "line-color": c.country, "line-width": zoomLinear([[5, 1], [10, 1.6], [14, 2]]), "line-dasharray": [5, 2, 1, 2] },
  },
];
