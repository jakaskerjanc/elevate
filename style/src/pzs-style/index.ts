// Our own vector style in the look of the PZS hiking maps (Planinska zveza Slovenije). It is a
// second layer set in the same style.json: every layer has metadata["elevate:style"] = "pzs" and
// starts hidden; the app's base map switch (web/src/basemap.ts) shows it instead of the Elevate
// set. Layer ids start with PZS_PREFIX. The artwork (patterns, symbols) is our own, in style/pzs-res/.
import type { Layer } from "../util.ts";
import { pzsLabels } from "./labels.ts";
import { pzsRoads } from "./roads.ts";
import { pzsTerrain } from "./terrain.ts";

export const STYLE_KEY = "elevate:style";
export const PZS_PREFIX = "pzs-style-";

/** Tags a layer as part of the PZS set and hides it until the app switches to it. */
function pzs(layer: Layer): Layer {
  return { ...layer, layout: { ...layer.layout, visibility: "none" }, metadata: { ...(layer.metadata as object | undefined), [STYLE_KEY]: "pzs" } } as Layer;
}

/** `mask` is drawn between the map and its labels, so names near the border are not cut. */
export function pzsStyleLayers(mask: Layer): Layer[] {
  return [...pzsTerrain(), ...pzsRoads(), mask, ...pzsLabels()].map(pzs);
}
