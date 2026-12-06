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

// The style names the archive relative to the page ("pmtiles://tiles/map.pmtiles").
// Resolve it to an absolute URL so tile URLs derived from it are absolute too.
function resolvePmtilesUrls(style: StyleSpecification): StyleSpecification {
  for (const source of Object.values(style.sources)) {
    const vector = source as VectorSourceSpecification;
    if (vector.url?.startsWith("pmtiles://")) {
      const path = vector.url.slice("pmtiles://".length);
      vector.url = `pmtiles://${new URL(path, document.baseURI).href}`;
    }
  }
  return style;
}

const style = resolvePmtilesUrls(await (await fetch("style.json")).json());

const map = new maplibregl.Map({
  container: "map",
  style,
  center: [14.5, 46.15],
  zoom: 8,
  hash: true,
});
map.addControl(new maplibregl.NavigationControl());
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }));
