import * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { setupDem } from "./dem.ts";
import { InfoControl } from "./info.ts";
import { applyLayerChoices, LayersControl } from "./layers.ts";
import { setupRoutePlanner } from "./route/index.ts";
import type { Planner } from "./route/planner.ts";
import { setupPlaceSearch, type PlaceSearch } from "./search/index.ts";

// MapLibre 6 finds its worker next to its own module via import.meta.url. Vite's
// dependency pre-bundling moves the module, so point at the worker explicitly.
maplibregl.setWorkerUrl(workerUrl);

const protocol = new Protocol();
maplibregl.addProtocol("pmtiles", protocol.tile);

// The style names its archive, sprite and glyphs relative to the page
// ("pmtiles://tiles/map.pmtiles", "sprites/sprite", "glyphs/{fontstack}/{range}.pbf").
// Make them absolute. Plain concatenation keeps the {fontstack}/{range} tokens unescaped.
function resolveRelativeUrls(style: StyleSpecification): StyleSpecification {
  const dir = new URL(".", document.baseURI).href;
  const absolute = (url: string) => (/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : dir + url);
  for (const source of Object.values(style.sources)) {
    const s = source as { url?: string };
    if (s.url?.startsWith("pmtiles://")) {
      s.url = `pmtiles://${absolute(s.url.slice("pmtiles://".length))}`;
    }
  }
  if (typeof style.sprite === "string") style.sprite = absolute(style.sprite);
  if (style.glyphs) style.glyphs = absolute(style.glyphs);
  return style;
}

const style = applyLayerChoices(resolveRelativeUrls(await (await fetch("style.json")).json()));
const dem = setupDem(maplibregl, style, new URL("tiles/dem.pmtiles", document.baseURI).href);

// Read before the map writes its own position into the hash.
const hadView = new URLSearchParams(location.hash.slice(1)).has("map");

const map = new maplibregl.Map({
  container: "map",
  style,
  center: [14.5, 46.15],
  zoom: 8,
  // Named, so the route planner can keep its own parameters (r, p, d, s) in the same hash.
  hash: "map",
  // No credits on the map (deliberate); the sources' attribution strings stay in style.json.
  attributionControl: false,
  // Shift+click adds a point reached in a straight line; MapLibre's Shift+drag box zoom would
  // swallow those clicks.
  boxZoom: false,
});
map.addControl(new maplibregl.NavigationControl());
map.addControl(new LayersControl());
map.addControl(new InfoControl());
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }));

// The comparison and route check scripts (web/scripts/) drive the map through these handles.
declare global {
  interface Window {
    potkaMap?: maplibregl.Map;
    potkaRoute?: Planner;
    potkaSearch?: PlaceSearch;
  }
}
window.potkaMap = map;
map.once("load", () => {
  const planner = setupRoutePlanner(map, dem, hadView);
  window.potkaRoute = planner;
  window.potkaSearch = setupPlaceSearch(map, planner, new URL("places.json", document.baseURI).href);
});
