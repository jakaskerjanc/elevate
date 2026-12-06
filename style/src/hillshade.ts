// Hillshading from the Mapterhorn terrain archive (data/out/dem.pmtiles, z0-12, overzoomed
// above). Elevate itself has no hillshade; this is a soft, shadow-only shading in the spirit
// of the Locus/OpenAndroMaps hillshading, drawn above landcover and below water, contours and
// roads, so it darkens slopes without greying out the map.
import type { SourceSpecification } from "maplibre-gl";
import type { Layer } from "./util.ts";

export const DEM = "dem";

export const demSource: SourceSpecification = {
  type: "raster-dem",
  url: "pmtiles://tiles/dem.pmtiles",
  encoding: "terrarium",
  tileSize: 512,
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
