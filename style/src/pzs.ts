// PZS hiking map base layer: raster tiles of Karta Planinske zveze Slovenije from
// data/out/pzs.pmtiles (`make pzs`, built from OruxMaps .sqlitedb exports, zoom 11-15, 256 px;
// MapLibre overzooms beyond). It is drawn right after the orthophoto, beneath the trails, labels
// and route, and is switched on by the app's base map control (web/src/basemap.ts). The terrain
// base stays visible in this mode, so the map is never blank outside the area the archive covers.
// The map is Planinska zveza Slovenije's: it is not covered by the project's licence.
import type { SourceSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { Layer } from "./util.ts";

export const PZS_SOURCE = "pzs";
export const PZS_LAYER = "pzs-map";

export const pzsSource: SourceSpecification = {
  type: "raster",
  // Bounds and zoom range come from the archive's header.
  url: "pmtiles://tiles/pzs.pmtiles",
  tileSize: 256,
  attribution:
    'Karta: <a href="https://www.pzs.si/" target="_blank" rel="noopener">Planinska zveza Slovenije</a>',
};

export const pzs: Layer[] = [
  {
    id: PZS_LAYER,
    type: "raster",
    source: PZS_SOURCE,
    layout: { visibility: "none" },
  },
];
