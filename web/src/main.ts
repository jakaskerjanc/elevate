import * as maplibregl from "maplibre-gl";
import type { StyleSpecification, VectorSourceSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";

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
    const vector = source as VectorSourceSpecification;
    if (vector.url?.startsWith("pmtiles://")) {
      vector.url = `pmtiles://${absolute(vector.url.slice("pmtiles://".length))}`;
    }
  }
  if (typeof style.sprite === "string") style.sprite = absolute(style.sprite);
  if (style.glyphs) style.glyphs = absolute(style.glyphs);
  return style;
}

const style = resolveRelativeUrls(await (await fetch("style.json")).json());

const map = new maplibregl.Map({
  container: "map",
  style,
  center: [14.5, 46.15],
  zoom: 8,
  hash: true,
  attributionControl: {
    customAttribution:
      'Style inspired by <a href="https://www.openandromaps.org/en/legend/elevate-mountain-hike-theme" target="_blank">Elevate</a>',
  },
});
map.addControl(new maplibregl.NavigationControl());
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }));

// The comparison script (web/scripts/compare.ts) drives the map through this handle.
declare global {
  interface Window {
    potkaMap?: maplibregl.Map;
  }
}
window.potkaMap = map;
