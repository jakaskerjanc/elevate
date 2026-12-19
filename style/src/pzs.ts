// PZS hiking map base layer: raster tiles of Karta Planinske zveze Slovenije from
// data/out/pzs.pmtiles (`make pzs`, built from OruxMaps .sqlitedb exports, zoom 11-15, 256 px;
// MapLibre overzooms beyond). It is drawn above the contours, water, buildings and other terrain
// layers, which its opaque tiles cover where they exist and which show elsewhere. Everything
// drawn above it (trails, symbols, labels) is tagged elevate:pzs-hide in build-style.ts and
// hidden while the PZS map shows, since PZS prints its own; the planner's route layers are the
// app's and stay. It is switched on by the app's base map control (web/src/basemap.ts).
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
