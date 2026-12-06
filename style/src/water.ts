// Water areas and waterway lines.
import { palette as c } from "./palette.ts";
import { SOURCE, classIn, zoomRamp, type Expr, type Layer } from "./util.ts";

const notTunnel: Expr = ["!=", ["get", "brunnel"], "tunnel"];
// tilemaker writes water.intermittent as a string and waterway.intermittent as a number.
const intermittent: Expr = ["==", ["to-number", ["get", "intermittent"], 0], 1];

export const water: Layer[] = [
  {
    id: "water",
    type: "fill",
    source: SOURCE,
    "source-layer": "water",
    filter: ["!", intermittent],
    paint: { "fill-color": c.water },
  },
  {
    id: "water-intermittent",
    type: "fill",
    source: SOURCE,
    "source-layer": "water",
    filter: intermittent,
    paint: { "fill-color": c.water, "fill-opacity": 0.5 },
  },
  {
    id: "waterway-river",
    type: "line",
    source: SOURCE,
    "source-layer": "waterway",
    filter: ["all", classIn("river", "canal"), notTunnel],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": c.waterLine, "line-width": zoomRamp(1.4, [[8, 0.8], [12, 2], [16, 6]]) },
  },
  {
    id: "waterway-stream",
    type: "line",
    source: SOURCE,
    "source-layer": "waterway",
    filter: ["all", classIn("stream", "ditch", "drain"), notTunnel],
    minzoom: 12,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": c.waterLine,
      "line-width": zoomRamp(1.4, [[12, 0.6], [16, 2]]),
      "line-dasharray": ["case", intermittent, ["literal", [3, 2]], ["literal", [1, 0]]],
    },
  },
];
