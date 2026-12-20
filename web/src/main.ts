import * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { setupDem } from "./dem.ts";
import { BaseMapControl, loadBaseMode, setBaseMode, setupOrtho } from "./basemap.ts";
import { CLOSURES_PROXY_URL, TrailClosures } from "./closures.ts";
import { InfoControl } from "./info.ts";
import { setupRoutePlanner } from "./route/index.ts";
import type { Planner } from "./route/planner.ts";
import { setupPlaceSearch, type PlaceSearch } from "./search/index.ts";

// MapLibre 6 finds its worker next to its own module via import.meta.url. Vite's
// dependency pre-bundling moves the module, so point at the worker explicitly.
maplibregl.setWorkerUrl(workerUrl);

const protocol = new Protocol();
maplibregl.addProtocol("pmtiles", protocol.tile);
setupOrtho(maplibregl);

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

const style = resolveRelativeUrls(await (await fetch("style.json")).json());
// Start on the vector terrain map, even if orthophoto was saved: a slow or unresponsive WMS must
// not hold up the map's load event and the planner. The saved choice is applied just below.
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
  // Added below, bottom left: the FAB holds the bottom right corner on phones.
  attributionControl: false,
  // Shift+click adds a point reached in a straight line; MapLibre's Shift+drag box zoom would
  // swallow those clicks.
  boxZoom: false,
});
// MapLibre rotates and tilts the view on Ctrl+drag. Swallow those presses before its handlers see
// them (capture phase, canvas only, so markers stay draggable); a Ctrl+click still reaches the map.
map.getCanvasContainer().addEventListener(
  "mousedown",
  (e) => {
    if (e.button === 0 && e.ctrlKey && e.target === map.getCanvas()) e.stopPropagation();
  },
  true,
);
map.addControl(new maplibregl.NavigationControl());
map.addControl(new InfoControl());
map.addControl(new BaseMapControl(loadBaseMode()));
// Credits: the sources' attribution strings from style.json, plus the routing engine, behind an
// (i) button in the bottom left corner (added before the scale bar, so it sits below it).
map.addControl(
  new maplibregl.AttributionControl({
    compact: true,
    customAttribution: 'Routing: <a href="https://brouter.de" target="_blank" rel="noopener">BRouter</a>',
  }),
  "bottom-left",
);
// MapLibre opens the compact credits once the style loads; start them closed. This listener
// runs after the control's own, which is registered first.
const closeCredits = () => {
  const attrib = document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
  if (!attrib) return;
  attrib.classList.remove("maplibregl-compact-show");
  map.off("styledata", closeCredits);
};
map.on("styledata", closeCredits);
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }));

// The comparison and route check scripts (web/scripts/) drive the map through these handles.
declare global {
  interface Window {
    elevateMap?: maplibregl.Map;
    elevateRoute?: Planner;
    elevateSearch?: PlaceSearch;
    elevateClosures?: TrailClosures;
  }
}
window.elevateMap = map;
map.once("load", () => {
  setBaseMode(map, loadBaseMode());
  // Live PZS closures come through the CORS proxy in worker/. VITE_CLOSURES_URL overrides it,
  // e.g. to try a local `wrangler dev` at http://localhost:8787/.
  const closures = new TrailClosures(maplibregl, {
    url: import.meta.env.VITE_CLOSURES_URL || CLOSURES_PROXY_URL,
  });
  map.addControl(closures);
  window.elevateClosures = closures;
  const planner = setupRoutePlanner(map, dem, hadView);
  planner.addOverlay(
    () => closures.closePopup(),
    (e) => closures.onMapClick(e),
  );
  window.elevateRoute = planner;
  window.elevateSearch = setupPlaceSearch(map, planner, new URL("places.json", document.baseURI).href);
});
