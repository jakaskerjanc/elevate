// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import type * as maplibregl from "maplibre-gl";
import { BaseMapControl } from "../src/basemap.ts";
import { InfoControl } from "../src/info.ts";

const fakeMap = {
  getStyle: () => ({ layers: [] }),
  setLayoutProperty: () => {},
  getZoom: () => 10,
  getSource: () => undefined,
  on: () => {},
  off: () => {},
} as unknown as maplibregl.Map;

function setup() {
  const info = new InfoControl();
  const infoEl = info.onAdd();
  const basemap = new BaseMapControl("terrain");
  const basemapEl = basemap.onAdd(fakeMap);
  document.body.append(infoEl, basemapEl);
  return {
    info,
    basemap,
    infoButton: infoEl.querySelector<HTMLButtonElement>(".elevate-info-btn")!,
    basemapButton: basemapEl.querySelector<HTMLButtonElement>(".elevate-basemap-btn")!,
    panel: document.querySelector<HTMLElement>(".elevate-info")!,
  };
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

describe("Map & routing panel", () => {
  it("opens and closes from its button", () => {
    const { infoButton, panel } = setup();
    infoButton.click();
    expect(panel.hidden).toBe(false);
    expect(infoButton.getAttribute("aria-expanded")).toBe("true");
    infoButton.click();
    expect(panel.hidden).toBe(true);
    expect(infoButton.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes when the base map card opens, and the reverse", () => {
    const { info, basemap, infoButton, basemapButton, panel } = setup();
    infoButton.click();
    basemapButton.click();
    expect(basemap.isOpen()).toBe(true);
    expect(panel.hidden).toBe(true);
    expect(infoButton.getAttribute("aria-expanded")).toBe("false");

    info.toggle(true);
    expect(basemap.isOpen()).toBe(false);
  });

  it("stops listening once removed", () => {
    const { info, basemapButton } = setup();
    info.toggle(true);
    info.onRemove();
    expect(() => basemapButton.click()).not.toThrow();
  });
});
