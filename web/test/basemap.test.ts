// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import type * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { BaseMapControl, loadBaseMode, orthoTileUrl, overlayBeforeId, saveBaseMode, setBaseMode, setBaseModeOnStyle } from "../src/basemap.ts";

type Layer = StyleSpecification["layers"][number];

const baseLayer = (id: string): Layer => ({
  id,
  type: "fill",
  source: "openmaptiles",
  "source-layer": "landcover",
  metadata: { "elevate:terrain-base": true, "elevate:style": "elevate" },
  paint: { "fill-color": "#6a8" },
});
const overlayLayer = (id: string): Layer => ({
  id,
  type: "line",
  source: "openmaptiles",
  "source-layer": "transportation",
  metadata: { "elevate:style": "elevate" },
  paint: { "line-color": "#fff" },
});
/** One of the app's own layers (route, GPX, closures): no style tag, never touched. */
const appLayer = (id: string): Layer => ({
  id,
  type: "line",
  source: "route",
  paint: { "line-color": "#f00" },
});
const orthoLayer = (): Layer => ({
  id: "orthophoto",
  type: "raster",
  source: "gurs-dof025",
});
const pzsLayer = (id = "pzs-style-x"): Layer => ({
  id,
  type: "line",
  source: "openmaptiles",
  "source-layer": "transportation",
  metadata: { "elevate:style": "pzs" },
  paint: { "line-color": "#a52" },
});

const styleWithLayers = (layers: Layer[]): StyleSpecification =>
  ({ version: 8, sources: {}, layers }) as StyleSpecification;

const visibility = (layer: Layer) => (layer.layout as { visibility?: string } | undefined)?.visibility;

/** Minimal map surface for the control: keeps real layer layout state, like MapLibre does. */
class TestMap {
  readonly layers: Layer[];
  zoom = 13;
  private readonly handlers = new Map<string, Set<() => void>>();
  constructor(layers: Layer[]) {
    this.layers = layers;
  }
  getStyle() {
    return { layers: this.layers };
  }
  getZoom() {
    return this.zoom;
  }
  on(type: string, handler: () => void) {
    this.handlers.set(type, (this.handlers.get(type) ?? new Set()).add(handler));
  }
  off(type: string, handler: () => void) {
    this.handlers.get(type)?.delete(handler);
  }
  listeners(type: string) {
    return this.handlers.get(type)?.size ?? 0;
  }
  setZoom(zoom: number) {
    this.zoom = zoom;
    for (const handler of [...(this.handlers.get("zoomend") ?? [])]) handler();
  }
  setLayoutProperty(id: string, property: string, value: unknown) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) throw new Error(`unknown layer ${id}`);
    if (property === "visibility") layer.layout = { ...(layer.layout as object), visibility: value } as Layer["layout"];
  }
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  history.replaceState(null, "", location.pathname);
});

describe("base mode style", () => {
  it("shows orthophoto instead of the opaque ground layers in ortho mode", () => {
    const style = styleWithLayers([orthoLayer(), baseLayer("landcover-wood"), overlayLayer("path-good")]);
    setBaseModeOnStyle(style, "ortho");
    expect(visibility(style.layers[0])).toBe("visible");
    expect(visibility(style.layers[1])).toBe("none");
    expect(visibility(style.layers[2])).toBe("visible");
  });

  it("restores the ground layers and hides orthophoto in terrain mode", () => {
    const style = styleWithLayers([orthoLayer(), baseLayer("water"), overlayLayer("road-label-path")]);
    setBaseModeOnStyle(style, "ortho");
    setBaseModeOnStyle(style, "terrain");
    expect(visibility(style.layers[0])).toBe("none");
    expect(visibility(style.layers[1])).toBe("visible");
    expect(visibility(style.layers[2])).toBe("visible");
  });

  it("never touches the app's own layers", () => {
    const style = styleWithLayers([appLayer("route")]);
    for (const mode of ["terrain", "ortho", "pzs"] as const) {
      setBaseModeOnStyle(style, mode);
      expect(visibility(style.layers[0])).toBeUndefined();
    }
  });
});

describe("mapping base mode onto a live map", () => {
  it("switches layer visibility without touching overlays", () => {
    const layers = [orthoLayer(), baseLayer("landuse-residential"), overlayLayer("path-good")];
    const map = new TestMap(layers);
    setBaseMode(map as unknown as maplibregl.Map, "ortho");
    expect(visibility(layers[0])).toBe("visible");
    expect(visibility(layers[1])).toBe("none");
    expect(visibility(layers[2])).toBe("visible");
  });
});

describe("remembering the base mode", () => {
  it("saves and loads the chosen mode", () => {
    expect(loadBaseMode()).toBe("terrain");
    saveBaseMode("ortho");
    expect(localStorage.getItem("elevate:base-map")).toBe("ortho");
    expect(loadBaseMode()).toBe("ortho");
  });

  it("prefers the link's base map (#b=) over the saved one", () => {
    saveBaseMode("ortho");
    history.replaceState(null, "", "#map=12/46.3/13.8&b=pzs");
    expect(loadBaseMode()).toBe("pzs");
    history.replaceState(null, "", "#b=nonsense");
    expect(loadBaseMode()).toBe("ortho");
  });

  it("the control keeps its mode in the hash, next to the other parameters", () => {
    history.replaceState(null, "", "#map=12/46.3/13.8&r=abc");
    const control = new BaseMapControl("terrain");
    control.onAdd(new TestMap([orthoLayer()]) as unknown as maplibregl.Map);
    expect(location.hash).toBe("#map=12/46.3/13.8&r=abc&b=terrain");
    document.querySelector<HTMLInputElement>('input[value="ortho"]')!.click();
    expect(location.hash).toBe("#map=12/46.3/13.8&r=abc&b=ortho");
  });

  it("falls back to terrain for an unknown saved value", () => {
    localStorage.setItem("elevate:base-map", "satellite");
    expect(loadBaseMode()).toBe("terrain");
  });
});

describe("orthophoto WMS urls", () => {
  it("builds an EPSG:3857 GetMap url for a tile", () => {
    const url = new URL(orthoTileUrl(1, 0, 0));
    expect(url.origin + url.pathname).toBe("https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms");
    expect(url.searchParams.get("SERVICE")).toBe("WMS");
    expect(url.searchParams.get("VERSION")).toBe("1.1.1");
    expect(url.searchParams.get("REQUEST")).toBe("GetMap");
    expect(url.searchParams.get("FORMAT")).toBe("image/jpeg");
    expect(url.searchParams.get("TRANSPARENT")).toBe("false");
    expect(url.searchParams.get("LAYERS")).toBe("SI.GURS.ZPDZ:DOF025_3857");
    expect(url.searchParams.get("SRS")).toBe("EPSG:3857");
    expect(url.searchParams.get("WIDTH")).toBe("512");
    expect(url.searchParams.get("HEIGHT")).toBe("512");
    const [minx, miny, maxx, maxy] = url.searchParams.get("BBOX")!.split(",").map(Number);
    expect(minx).toBeCloseTo(-20037508.342789244, 5);
    expect(miny).toBeCloseTo(0, 5);
    expect(maxx).toBeCloseTo(0, 5);
    expect(maxy).toBeCloseTo(20037508.342789244, 5);
  });
});

describe("base map control", () => {
  function setup(initial: "terrain" | "ortho" = "terrain") {
    const layers = [orthoLayer(), baseLayer("landcover-wood"), overlayLayer("path-good")];
    const map = new TestMap(layers);
    const control = new BaseMapControl(initial);
    const el = control.onAdd(map as unknown as maplibregl.Map);
    document.body.append(el);
    const button = el.querySelector<HTMLButtonElement>(".elevate-basemap-btn")!;
    const card = document.querySelector<HTMLElement>(".elevate-basemap")!;
    return { layers, map, control, el, button, card };
  }

  it("opens and closes the base map card from its button", () => {
    const { button, card, control } = setup();
    expect(card.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    button.click();
    expect(card.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(card.hidden).toBe(true);
    expect(control.isOpen()).toBe(false);
  });

  it("switches map layers and remembers orthophoto when chosen", () => {
    const { layers, button, card, control } = setup();
    button.click();
    const terrain = card.querySelector<HTMLInputElement>('input[value="terrain"]')!;
    const ortho = card.querySelector<HTMLInputElement>('input[value="ortho"]')!;
    expect(terrain.checked).toBe(true);
    expect(ortho.checked).toBe(false);

    ortho.click();

    expect(ortho.checked).toBe(true);
    expect(terrain.checked).toBe(false);
    expect(visibility(layers[0])).toBe("visible");
    expect(visibility(layers[1])).toBe("none");
    expect(visibility(layers[2])).toBe("visible");
    expect(localStorage.getItem("elevate:base-map")).toBe("ortho");
    expect(control.isOpen()).toBe(true);

    terrain.click();
    expect(visibility(layers[0])).toBe("none");
    expect(visibility(layers[1])).toBe("visible");
  });

  it("starts in the saved ortho mode", () => {
    const { layers, button, card } = setup("ortho");
    button.click();
    expect(card.querySelector<HTMLInputElement>('input[value="ortho"]')!.checked).toBe(true);
    expect(layers[0].layout?.visibility).toBe("visible");
    expect(layers[1].layout?.visibility).toBe("none");
  });

  it("closes when clicking outside the card and cleans up on removal", () => {
    const { button, card, control, el } = setup();
    button.click();
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(card.hidden).toBe(true);
    control.onRemove();
    expect(card.isConnected).toBe(false);
    expect(el.isConnected).toBe(false);
  });
});

describe("PZS style mode", () => {
  const styleOf = (...layers: Layer[]) => styleWithLayers(layers);
  const vis = (s: StyleSpecification, id: string) => visibility(s.layers.find((l) => l.id === id)!);

  it("pzs mode shows only the pzs set", () => {
    const s = setBaseModeOnStyle(styleOf(baseLayer("land"), overlayLayer("road"), pzsLayer(), orthoLayer(), appLayer("route")), "pzs");
    expect(vis(s, "land")).toBe("none");
    expect(vis(s, "road")).toBe("none");
    expect(vis(s, "pzs-style-x")).toBe("visible");
    expect(vis(s, "orthophoto")).toBe("none");
    expect(vis(s, "route")).toBeUndefined();
  });

  it("terrain mode hides the pzs set and shows the elevate set", () => {
    const s = setBaseModeOnStyle(styleOf(baseLayer("land"), overlayLayer("road"), pzsLayer(), orthoLayer()), "terrain");
    expect(vis(s, "land")).toBe("visible");
    expect(vis(s, "road")).toBe("visible");
    expect(vis(s, "pzs-style-x")).toBe("none");
    expect(vis(s, "orthophoto")).toBe("none");
  });

  it("ortho mode hides terrain-base and the pzs set, keeps elevate overlays", () => {
    const s = setBaseModeOnStyle(styleOf(baseLayer("land"), overlayLayer("road"), pzsLayer(), orthoLayer()), "ortho");
    expect(vis(s, "land")).toBe("none");
    expect(vis(s, "road")).toBe("visible");
    expect(vis(s, "pzs-style-x")).toBe("none");
    expect(vis(s, "orthophoto")).toBe("visible");
  });

  it("setBaseMode cycles modes without drift", () => {
    const make = () => [baseLayer("land"), overlayLayer("road"), pzsLayer(), orthoLayer(), appLayer("route")];
    const fresh = make();
    setBaseMode(new TestMap(fresh) as unknown as maplibregl.Map, "pzs");
    const layers = make();
    const map = new TestMap(layers) as unknown as maplibregl.Map;
    for (const mode of ["pzs", "ortho", "terrain", "pzs"] as const) setBaseMode(map, mode);
    expect(layers.map(visibility)).toEqual(fresh.map(visibility));
    expect(visibility(layers[4])).toBeUndefined();
  });

  it("loadBaseMode keeps a saved pzs", () => {
    saveBaseMode("pzs");
    expect(loadBaseMode()).toBe("pzs");
  });
});

describe("base map control with the hiking map", () => {
  function setup(initial: "terrain" | "ortho" | "pzs") {
    const layers = [orthoLayer(), pzsLayer(), baseLayer("landcover-wood"), overlayLayer("path-good")];
    const map = new TestMap(layers);
    const control = new BaseMapControl(initial);
    const el = control.onAdd(map as unknown as maplibregl.Map);
    document.body.append(el);
    const card = document.querySelector<HTMLElement>(".elevate-basemap")!;
    return { layers, el, card };
  }

  it("offers three radios", () => {
    const { card } = setup("terrain");
    expect([...card.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((i) => i.value)).toEqual(["terrain", "ortho", "pzs"]);
  });

  it("the card names the three options", () => {
    const { card } = setup("terrain");
    for (const text of ["Elevate", "Detailed paths", "Satellite", "Aerial imagery", "PZS style", "All-around map"]) expect(card.textContent).toContain(text);
    expect(card.textContent).not.toContain("GURS");
  });

  it("shows a map crop for each option and no work-in-progress badge", () => {
    const { card } = setup("terrain");
    expect([...card.querySelectorAll<HTMLImageElement>("img.elevate-basemap-swatch")].map((i) => i.getAttribute("src"))).toEqual(["basemap/elevate.webp", "basemap/satellite.webp", "basemap/pzs.webp"]);
    expect(card.textContent).not.toContain("WIP");
  });

  it("choosing the hiking map saves it and switches the live map", () => {
    const { layers, card } = setup("terrain");
    const pzs = card.querySelector<HTMLInputElement>('input[value="pzs"]')!;
    pzs.click();
    expect(pzs.checked).toBe(true);
    expect(layers.map(visibility)).toEqual(["none", "visible", "none", "none"]);
    expect(localStorage.getItem("elevate:base-map")).toBe("pzs");
  });

  it("starts in the hiking map when it was saved", () => {
    const { layers, card } = setup("pzs");
    expect(card.querySelector<HTMLInputElement>('input[value="pzs"]')!.checked).toBe(true);
    expect(visibility(layers[1])).toBe("visible");
  });
});

describe("where the app's own layers go", () => {
  const symbol = (id: string): Layer => ({ id, type: "symbol", source: "openmaptiles", "source-layer": "place" });
  const anchor: Layer = { id: "overlays", type: "background", layout: { visibility: "none" } };
  const mapWith = (layers: Layer[]) => ({ getStyle: () => ({ layers }) }) as unknown as maplibregl.Map;

  it("goes below the style's overlays anchor, not a hidden label of the other set further down", () => {
    // As in style.json: a PZS label sits among its map layers, before the Elevate set.
    const map = mapWith([baseLayer("land"), symbol("pzs-style-contour-label"), overlayLayer("road"), anchor, symbol("place-label")]);
    expect(overlayBeforeId(map)).toBe("overlays");
  });

  it("falls back to the first symbol layer in a style without the anchor", () => {
    expect(overlayBeforeId(mapWith([baseLayer("land"), symbol("place-label"), symbol("peak")]))).toBe("place-label");
  });
});
