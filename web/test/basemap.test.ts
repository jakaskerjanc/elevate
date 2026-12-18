// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import type * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { BaseMapControl, loadBaseMode, orthoTileUrl, saveBaseMode, setBaseMode, setBaseModeOnStyle } from "../src/basemap.ts";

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

const styleWithLayers = (layers: Layer[]): StyleSpecification =>
  ({ version: 8, sources: {}, layers }) as StyleSpecification;

const visibility = (layer: Layer) => (layer.layout as { visibility?: string } | undefined)?.visibility;

/** Minimal map surface for the control: keeps real layer layout state, like MapLibre does. */
class TestMap {
  readonly layers: Layer[];
  constructor(layers: Layer[]) {
    this.layers = layers;
  }
  getStyle() {
    return { layers: this.layers };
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
