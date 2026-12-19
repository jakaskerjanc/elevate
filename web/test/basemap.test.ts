// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { BaseMapControl, dropPzs, hasPzsArchive, loadBaseMode, orthoTileUrl, resolveBaseMode, saveBaseMode, setBaseMode, setBaseModeOnStyle } from "../src/basemap.ts";

type Layer = StyleSpecification["layers"][number];

const baseLayer = (id: string): Layer => ({
  id,
  type: "fill",
  source: "openmaptiles",
  "source-layer": "landcover",
  metadata: { "elevate:terrain-base": true },
  paint: { "fill-color": "#6a8" },
});
const overlayLayer = (id: string): Layer => ({
  id,
  type: "line",
  source: "openmaptiles",
  "source-layer": "transportation",
  paint: { "line-color": "#fff" },
});
const orthoLayer = (): Layer => ({
  id: "orthophoto",
  type: "raster",
  source: "gurs-dof025",
});

const pzsLayer = (): Layer => ({
  id: "pzs-map",
  type: "raster",
  source: "pzs",
});
const pzsHideLayer = (id: string): Layer => ({
  id,
  type: "line",
  source: "openmaptiles",
  "source-layer": "transportation",
  metadata: { "elevate:pzs-hide": true },
  paint: { "line-color": "#f00" },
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
  /** The PZS source is unknown (as before the style has loaded it) until this is set. */
  pzsMinzoom: number | undefined = 11;
  getSource(id: string) {
    return id === "pzs" && this.pzsMinzoom !== undefined ? { minzoom: this.pzsMinzoom } : undefined;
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
});

describe("base mode style", () => {
  it("shows orthophoto instead of the opaque ground layers in ortho mode", () => {
    const style = styleWithLayers([orthoLayer(), baseLayer("landcover-wood"), overlayLayer("path-good")]);
    setBaseModeOnStyle(style, "ortho");
    expect(visibility(style.layers[0])).toBe("visible");
    expect(visibility(style.layers[1])).toBe("none");
    expect(visibility(style.layers[2])).toBeUndefined();
  });

  it("restores the ground layers and hides orthophoto in terrain mode", () => {
    const style = styleWithLayers([orthoLayer(), baseLayer("water"), overlayLayer("road-label-path")]);
    setBaseModeOnStyle(style, "ortho");
    setBaseModeOnStyle(style, "terrain");
    expect(visibility(style.layers[0])).toBe("none");
    expect(visibility(style.layers[1])).toBe("visible");
    expect(visibility(style.layers[2])).toBeUndefined();
  });

  it("leaves an overlay's own explicit visibility alone", () => {
    const layer = overlayLayer("optional") as Layer & { layout?: Record<string, unknown> };
    layer.layout = { visibility: "none" };
    const style = styleWithLayers([layer]);
    setBaseModeOnStyle(style, "terrain");
    expect(visibility(style.layers[0])).toBe("none");
  });
});

describe("mapping base mode onto a live map", () => {
  it("switches layer visibility without touching overlays", () => {
    const layers = [orthoLayer(), baseLayer("landuse-residential"), overlayLayer("path-good")];
    const map = new TestMap(layers);
    setBaseMode(map as unknown as maplibregl.Map, "ortho");
    expect(visibility(layers[0])).toBe("visible");
    expect(visibility(layers[1])).toBe("none");
    expect(visibility(layers[2])).toBeUndefined();
  });
});

describe("remembering the base mode", () => {
  it("saves and loads the chosen mode", () => {
    expect(loadBaseMode()).toBe("terrain");
    saveBaseMode("ortho");
    expect(localStorage.getItem("elevate:base-map")).toBe("ortho");
    expect(loadBaseMode()).toBe("ortho");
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
    expect(visibility(layers[2])).toBeUndefined();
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

describe("PZS map mode", () => {
  it("shows the PZS map over the still-visible ground layers in pzs mode", () => {
    const style = styleWithLayers([orthoLayer(), pzsLayer(), baseLayer("landcover-wood"), overlayLayer("path-good")]);
    setBaseModeOnStyle(style, "pzs");
    expect(visibility(style.layers[0])).toBe("none");
    expect(visibility(style.layers[1])).toBe("visible");
    expect(visibility(style.layers[2])).toBe("visible");
    expect(visibility(style.layers[3])).toBeUndefined();
  });

  it("hides our trails and labels (pzs-hide layers) in pzs mode and restores them in the other modes", () => {
    const style = styleWithLayers([pzsLayer(), pzsHideLayer("path-good")]);
    setBaseModeOnStyle(style, "pzs");
    expect(visibility(style.layers[1])).toBe("none");
    setBaseModeOnStyle(style, "terrain");
    expect(visibility(style.layers[1])).toBe("visible");
    setBaseModeOnStyle(style, "pzs");
    setBaseModeOnStyle(style, "ortho");
    expect(visibility(style.layers[1])).toBe("visible");
  });

  it("ortho mode still hides the ground layers and the PZS map; terrain hides both rasters", () => {
    const style = styleWithLayers([orthoLayer(), pzsLayer(), baseLayer("landcover-wood")]);
    setBaseModeOnStyle(style, "ortho");
    expect(visibility(style.layers[0])).toBe("visible");
    expect(visibility(style.layers[1])).toBe("none");
    expect(visibility(style.layers[2])).toBe("none");
    setBaseModeOnStyle(style, "terrain");
    expect(visibility(style.layers[0])).toBe("none");
    expect(visibility(style.layers[1])).toBe("none");
    expect(visibility(style.layers[2])).toBe("visible");
  });

  it("setBaseMode applies the pzs rules to a live map", () => {
    const layers = [orthoLayer(), pzsLayer(), baseLayer("landuse-residential"), pzsHideLayer("path-good"), overlayLayer("route-extra")];
    const map = new TestMap(layers);
    setBaseMode(map as unknown as maplibregl.Map, "pzs");
    expect(layers.map(visibility)).toEqual(["none", "visible", "visible", "none", undefined]);
    setBaseMode(map as unknown as maplibregl.Map, "terrain");
    expect(layers.map(visibility)).toEqual(["none", "none", "visible", "visible", undefined]);
  });

  it("saves and loads pzs", () => {
    saveBaseMode("pzs");
    expect(localStorage.getItem("elevate:base-map")).toBe("pzs");
    expect(loadBaseMode()).toBe("pzs");
  });

  it("resolveBaseMode falls back to terrain when pzs is saved but unavailable", () => {
    expect(resolveBaseMode("pzs", false)).toBe("terrain");
    expect(resolveBaseMode("pzs", true)).toBe("pzs");
    expect(resolveBaseMode("ortho", false)).toBe("ortho");
    expect(resolveBaseMode("terrain", false)).toBe("terrain");
  });
});

describe("base map control with the PZS map", () => {
  function setup(initial: "terrain" | "ortho" | "pzs", pzsAvailable: boolean) {
    const layers = [orthoLayer(), pzsLayer(), baseLayer("landcover-wood"), overlayLayer("path-good")];
    const map = new TestMap(layers);
    const control = new BaseMapControl(initial, pzsAvailable);
    const el = control.onAdd(map as unknown as maplibregl.Map);
    document.body.append(el);
    const card = document.querySelector<HTMLElement>(".elevate-basemap")!;
    return { layers, el, card };
  }

  it("offers three radios when the PZS map is available", () => {
    const { card } = setup("terrain", true);
    expect([...card.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((i) => i.value)).toEqual(["terrain", "ortho", "pzs"]);
    expect(card.textContent).toContain("PZS map");
  });

  it("marks the PZS map as work in progress, and only that option", () => {
    const { card } = setup("terrain", true);
    const badges = [...card.querySelectorAll<HTMLElement>(".elevate-basemap-wip")];
    expect(badges.map((b) => b.textContent)).toEqual(["WIP"]);
    expect(badges[0].closest("label")!.querySelector<HTMLInputElement>("input")!.value).toBe("pzs");
    expect(badges[0].closest("label")!.querySelector("b")!.textContent).toContain("PZS map");
  });

  it("has no pzs radio when unavailable", () => {
    const { card } = setup("terrain", false);
    expect(card.querySelector('input[value="pzs"]')).toBeNull();
    expect(card.querySelectorAll('input[type="radio"]')).toHaveLength(2);
  });

  it("choosing PZS map saves it and switches the live map", () => {
    const { layers, card } = setup("terrain", true);
    const pzs = card.querySelector<HTMLInputElement>('input[value="pzs"]')!;
    pzs.click();
    expect(pzs.checked).toBe(true);
    expect(layers.map(visibility)).toEqual(["none", "visible", "visible", undefined]);
    expect(localStorage.getItem("elevate:base-map")).toBe("pzs");
  });

  it("starts in the PZS map when it was saved", () => {
    const { layers, card } = setup("pzs", true);
    expect(card.querySelector<HTMLInputElement>('input[value="pzs"]')!.checked).toBe(true);
    expect(visibility(layers[1])).toBe("visible");
  });
});

describe("hasPzsArchive", () => {
  const stub = (impl: () => Promise<Response>) => vi.fn(impl) as unknown as typeof fetch;
  const bytes = (text: string, status = 206) => () => Promise.resolve(new Response(new TextEncoder().encode(text), { status }));

  it("is true when the url serves a PMTiles header", async () => {
    const fetcher = stub(bytes("PMTiles\x03"));
    expect(await hasPzsArchive("tiles/pzs.pmtiles", fetcher)).toBe(true);
    expect((fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1]).toMatchObject({ headers: { Range: "bytes=0-6" } });
  });

  it("reads only the start of the body when the server ignores the Range header", async () => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        if (pulls === 1) controller.enqueue(new TextEncoder().encode("PMTiles\x03"));
        else if (pulls <= 5) controller.enqueue(new Uint8Array(1024 * 1024)); // stands in for the rest of a 200 MB archive
        else controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(await hasPzsArchive("tiles/pzs.pmtiles", stub(() => Promise.resolve(new Response(body, { status: 200 }))))).toBe(true);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(2);
  });

  it("is false for a 404", async () => {
    expect(await hasPzsArchive("tiles/pzs.pmtiles", stub(bytes("Not found", 404)))).toBe(false);
  });

  it("is false when a dev server answers a missing file with its index page", async () => {
    expect(await hasPzsArchive("tiles/pzs.pmtiles", stub(bytes("<!doctype html>", 200)))).toBe(false);
  });

  it("is false when the request fails", async () => {
    expect(await hasPzsArchive("tiles/pzs.pmtiles", stub(() => Promise.reject(new TypeError("offline"))))).toBe(false);
  });
});

describe("dropPzs", () => {
  it("removes the PZS source and layer so a site without the archive never requests it", () => {
    const style = { version: 8, sources: { pzs: { type: "raster" }, "gurs-dof025": { type: "raster" } }, layers: [orthoLayer(), pzsLayer(), baseLayer("landcover-wood")] } as unknown as StyleSpecification;
    dropPzs(style);
    expect(Object.keys(style.sources)).toEqual(["gurs-dof025"]);
    expect(style.layers.map((l) => l.id)).toEqual(["orthophoto", "landcover-wood"]);
  });
});

describe("PZS map below its minzoom", () => {
  const layers = () => [orthoLayer(), pzsLayer(), baseLayer("landcover-wood"), pzsHideLayer("path-good"), pzsHideLayer("place-town")];

  it("keeps our trails and labels visible below the archive's minzoom and hides them from it", () => {
    const low = layers();
    const lowMap = new TestMap(low);
    lowMap.zoom = 9;
    setBaseMode(lowMap as unknown as maplibregl.Map, "pzs");
    expect(low.map(visibility)).toEqual(["none", "visible", "visible", "visible", "visible"]);

    const at = layers();
    const atMap = new TestMap(at);
    atMap.zoom = 11;
    setBaseMode(atMap as unknown as maplibregl.Map, "pzs");
    expect(at.map(visibility)).toEqual(["none", "visible", "visible", "none", "none"]);
  });

  it("follows the zoom while the PZS map is chosen, and only then", () => {
    const ls = layers();
    const map = new TestMap(ls);
    const control = new BaseMapControl("pzs", true);
    document.body.append(control.onAdd(map as unknown as maplibregl.Map));
    expect(ls.map(visibility)).toEqual(["none", "visible", "visible", "none", "none"]);
    map.setZoom(9);
    expect(ls.map(visibility)).toEqual(["none", "visible", "visible", "visible", "visible"]);
    map.setZoom(12);
    expect(ls.map(visibility)).toEqual(["none", "visible", "visible", "none", "none"]);

    document.querySelector<HTMLInputElement>('input[value="terrain"]')!.click();
    expect(ls.map(visibility)).toEqual(["none", "none", "visible", "visible", "visible"]);
    map.setZoom(5);
    map.setZoom(14);
    expect(ls.map(visibility)).toEqual(["none", "none", "visible", "visible", "visible"]);
  });

  it("still follows the zoom when the mode was applied before the PZS source had loaded", () => {
    const ls = layers();
    const map = new TestMap(ls);
    map.zoom = 9;
    map.pzsMinzoom = undefined; // the control is added before the style's sources have loaded
    const control = new BaseMapControl("pzs", true);
    control.onAdd(map as unknown as maplibregl.Map);
    map.pzsMinzoom = 11; // then the source loads and the app applies the saved mode itself, as main.ts does
    setBaseMode(map as unknown as maplibregl.Map, "pzs");
    expect(ls.map(visibility)).toEqual(["none", "visible", "visible", "visible", "visible"]);
    map.setZoom(12);
    expect(ls.map(visibility)).toEqual(["none", "visible", "visible", "none", "none"]);
  });

  it("stops listening to the map when the control is removed", () => {
    const map = new TestMap(layers());
    const control = new BaseMapControl("pzs", true);
    control.onAdd(map as unknown as maplibregl.Map);
    expect(map.listeners("zoomend")).toBe(1);
    control.onRemove();
    expect(map.listeners("zoomend")).toBe(0);
  });
});
