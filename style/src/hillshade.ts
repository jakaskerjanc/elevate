// Hillshading from the Mapterhorn terrain archive (data/out/dem.pmtiles, z0-12, overzoomed
// above). The app reads the archive itself and serves it under "dem://" (web/src/dem.ts), so the
// hillshading and the contour lines share one copy of each tile. Elevate itself has no hillshade; this is a soft, shadow-only shading in the spirit
// of the Locus/OpenAndroMaps hillshading, drawn above landcover and below water, contours and
// roads, so it darkens slopes without greying out the map.
import type { SourceSpecification } from "maplibre-gl";
import type { Layer } from "./util.ts";

export const DEM = "dem";

/** The region's bounding box (BBOX in region.env): no tiles are requested outside it. */
export const bounds = (process.env.BBOX ?? "").split(",").map(Number) as [number, number, number, number];
if (bounds.length !== 4 || bounds.some(Number.isNaN)) throw new Error("BBOX (region.env) is not set: run the build through make");

export const demSource: SourceSpecification = {
  type: "raster-dem",
  tiles: ["dem://{z}/{x}/{y}"],
  bounds,
  minzoom: 0,
  maxzoom: 12,
  encoding: "terrarium",
  // The tiles are 512 px; declaring 1024 makes MapLibre load them one zoom lower, the zoom the
  // contour lines are traced from (web/src/dem.ts), so both share every tile. The shading is a
  // little softer below z13 and the DEM download about half; from z13 both use z12 as before.
  tileSize: 1024,
  attribution:
    'Terrain: <a href="https://mapterhorn.com/attribution">© Mapterhorn</a>; ARSO (CC BY 4.0); Copernicus GLO-30',
};

export const hillshade: Layer[] = [
  {
    id: "hillshade",
    type: "hillshade",
    source: DEM,
    minzoom: 6,
    paint: {
      "hillshade-method": "igor",
      "hillshade-shadow-color": "rgba(61,53,40,0.5)",
      "hillshade-highlight-color": "rgba(255,255,255,0)",
      "hillshade-illumination-direction": 315,
      "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 6, 0.45, 11, 0.35, 15, 0.25] as never,
    },
  },
];
