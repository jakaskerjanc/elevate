// Orthophoto base layer: GURS DOF025 (0.25 m/px aerial orthophoto, EPSG:3857) from the public
// WMS. The app's "gurs-ortho" protocol (web/src/basemap.ts) turns {z}/{x}/{y} into the WMS
// GetMap URL, with a timeout and retry. It is drawn beneath the trails, roads, contours, labels
// and route, and is switched on by the app's base map control; in terrain mode the vector
// base.ts/water.ts/building layers show.
import type { SourceSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { Layer } from "./util.ts";

export const ORTHO_SOURCE = "gurs-dof025";
export const ORTHO_LAYER = "orthophoto";
/**
 * A hidden layer between both sets' map layers and their labels. The app (web/src/basemap.ts)
 * adds the route, GPX track and closures just below it.
 */
export const OVERLAYS_ANCHOR = "overlays";

const BOUNDS: [number, number, number, number] = [13.3548806, 45.4080822, 16.6117523, 46.8855607];

export const orthoSource: SourceSpecification = {
  type: "raster",
  tiles: ["gurs-ortho://{z}/{x}/{y}"],
  // 512 px tiles keep the number of WMS requests down (MapLibre then asks for one zoom lower).
  tileSize: 512,
  minzoom: 8,
  maxzoom: 19,
  bounds: BOUNDS,
  attribution:
    'Ortofoto: <a href="https://www.gov.si/drzavni-organi/organi-v-sestavi/geodetska-uprava/" target="_blank" rel="noopener">Geodetska uprava Republike Slovenije</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>',
};

export const ortho: Layer[] = [
  {
    id: ORTHO_LAYER,
    type: "raster",
    source: ORTHO_SOURCE,
    layout: { visibility: "none" },
  },
];
