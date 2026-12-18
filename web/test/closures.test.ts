// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as maplibregl from "maplibre-gl";
import type { Feature, FeatureCollection, LineString, MultiLineString } from "geojson";
import type { StyleSpecification } from "maplibre-gl";
import { InfoControl } from "../src/info.ts";
import {
  CLOSURES_LAYER_IDS,
  CLOSURES_SOURCE_ID,
  CLOSURES_STORAGE_KEY,
  PZS_STATUS_URL,
  TrailClosures,
  fetchClosures,
  loadClosuresEnabled,
  parsePzsClosures,
  saveClosuresEnabled,
  wktToGeoJSON,
} from "../src/closures.ts";

type Layer = StyleSpecification["layers"][number] & {
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
  filter?: unknown;
  source?: string;
};

const pzsResponse = [
  {
    id: 21943,
    name: "Suhi dol – Nad Taško",
    difficulty: 2,
    distance: 2396,
    closed: true,
    warning: null,
    warningDate: null,
    closeDate: "22. 07. 2024",
    closeReason: "SLO: Podor.\nENG: Landslide.",
    territory: 16.0,
    startPoint: { id: 1, name: "Suhi dol" },
    finishPoint: { id: 2, name: "Nad Taško" },
    geometry: "LINESTRING (1616758.8364 5834974.2948, 1617853.4499 5835112.2811)",
    trails: [{ id: 32464, name: "Pot čez Taško" }],
  },
  {
    id: 21325,
    name: "E0208",
    difficulty: 1,
    distance: 1234,
    closed: false,
    warning: "SLO: <img src=x onerror=alert(1)> Podrta drevesa.",
    warningDate: "2023-09-08T00:00:00",
    closeDate: null,
    closeReason: null,
    territory: 1.0,
    startPoint: { id: 3, name: "Komenda" },
    finishPoint: { id: 4, name: "Mali vrh" },
    geometry: "LINESTRING (1618960 5834974, 1618965 5834980)",
    trails: [],
  },
  {
    id: 99999,
    name: "Bad geometry",
    closed: true,
    closeDate: "01. 01. 2026",
    closeReason: "Broken",
    territory: 3,
    geometry: "POINT (1 2)",
    trails: [],
  },
];

const emptyCollection = (): FeatureCollection => ({ type: "FeatureCollection", features: [] });

class FakeSource {
  data: unknown;
  constructor(data: unknown) {
    this.data = data;
  }
  setData(data: unknown) {
    this.data = data;
  }
}

class TestMap {
  readonly sources = new Map<string, FakeSource>();
  readonly layers: Layer[] = [
    { id: "path-good", type: "line", source: "openmaptiles", "source-layer": "transportation" } as Layer,
    { id: "place-label", type: "symbol", source: "openmaptiles", "source-layer": "place" } as Layer,
  ];
  readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  readonly canvas = { style: { cursor: "" } };
  hits: Feature[] = [];
  queryCalls: Array<{ point: unknown; options: unknown }> = [];

  getStyle() {
    return { layers: this.layers };
  }
  addSource(id: string, spec: { data: unknown }) {
    if (this.sources.has(id)) throw new Error(`source already exists: ${id}`);
    this.sources.set(id, new FakeSource(spec.data));
  }
  getSource(id: string) {
    return this.sources.get(id);
  }
  addLayer(layer: StyleSpecification["layers"][number], beforeId?: string) {
    const l = layer as Layer;
    if (this.layers.some((item) => item.id === l.id)) throw new Error(`layer already exists: ${l.id}`);
    l.layout = { ...(l.layout as Record<string, unknown> | undefined) };
    const at = beforeId ? this.layers.findIndex((item) => item.id === beforeId) : -1;
    if (at >= 0) this.layers.splice(at, 0, l);
    else this.layers.push(l);
  }
  getLayer(id: string) {
    return this.layers.find((layer) => layer.id === id);
  }
  setLayoutProperty(id: string, property: string, value: unknown) {
    const layer = this.getLayer(id);
    if (!layer) throw new Error(`unknown layer ${id}`);
    layer.layout = { ...(layer.layout ?? {}), [property]: value };
  }
  queryRenderedFeatures(point: unknown, options: unknown) {
    this.queryCalls.push({ point, options });
    return this.hits;
  }
  getCanvas() {
    return this.canvas;
  }
  on(type: string, ...args: unknown[]) {
    const fn = args.at(-1) as (...a: unknown[]) => void;
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  off(type: string, ...args: unknown[]) {
    const fn = args.at(-1) as (...a: unknown[]) => void;
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== fn));
  }
}

class FakePopup {
  static instances: FakePopup[] = [];
  options: unknown;
  lngLat?: [number, number];
  content?: HTMLElement;
  map?: unknown;
  removed = false;

  constructor(options?: unknown) {
    this.options = options;
  }
  setLngLat(lngLat: [number, number] | { lng: number; lat: number }) {
    this.lngLat = Array.isArray(lngLat) ? lngLat : [lngLat.lng, lngLat.lat];
    return this;
  }
  setDOMContent(content: HTMLElement) {
    this.content = content;
    return this;
  }
  addTo(map: unknown) {
    this.map = map;
    FakePopup.instances.push(this);
    return this;
  }
  remove() {
    this.removed = true;
    return this;
  }
}

const fakeMaplibre = { Popup: FakePopup } as unknown as typeof maplibregl;

const okJson = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

function setup(options: { url?: string } = {}) {
  const map = new TestMap();
  const control = new TrailClosures(fakeMaplibre, { url: options.url ?? "https://closures.example/" });
  const el = control.onAdd(map as unknown as maplibregl.Map);
  document.body.append(el);
  return { map, control, el };
}

const featureOf = (data: unknown, index = 0) => (data as FeatureCollection).features[index];

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  FakePopup.instances = [];
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WKT conversion", () => {
  it("converts EPSG:3857 LINESTRING coordinates to WGS84", () => {
    const geometry = wktToGeoJSON(pzsResponse[0].geometry) as LineString;
    expect(geometry.type).toBe("LineString");
    expect(geometry.coordinates).toHaveLength(2);
    expect(geometry.coordinates[0][0]).toBeCloseTo(14.523592, 5);
    expect(geometry.coordinates[0][1]).toBeCloseTo(46.339823, 5);
    expect(geometry.coordinates[1][0]).toBeCloseTo(14.533425, 5);
    expect(geometry.coordinates[1][1]).toBeCloseTo(46.340679, 5);
  });

  it("reads MULTILINESTRING and rejects unsupported WKT", () => {
    const geometry = wktToGeoJSON("MULTILINESTRING ((0 0, 111319.49079327357 111325.14286638486), (222638.98158654713 0, 333958.4723798207 111325.14286638486))") as MultiLineString;
    expect(geometry.type).toBe("MultiLineString");
    expect(geometry.coordinates).toHaveLength(2);
    expect(geometry.coordinates[0][1][0]).toBeCloseTo(1, 6);
    expect(geometry.coordinates[0][1][1]).toBeCloseTo(1, 6);
    expect(() => wktToGeoJSON("POINT (1 2)")).toThrow();
  });
});

describe("PZS closure parsing", () => {
  it("maps closed and warning records to line features with trail links and formatted dates", () => {
    const data = parsePzsClosures(pzsResponse);
    expect(data.features).toHaveLength(2);

    const closed = featureOf(data, 0);
    expect(closed.geometry.type).toBe("LineString");
    expect(closed.properties).toMatchObject({
      id: 21943,
      name: "Pot čez Taško",
      section: "Suhi dol → Nad Taško",
      status: "closed",
      date: "22 Jul 2024",
      reason: "SLO: Podor.\nENG: Landslide.",
    });
    expect(closed.properties!.trails).toEqual([
      { id: 32464, name: "Pot čez Taško", url: "https://mapzs.pzs.si/path/32464" },
    ]);

    const warning = featureOf(data, 1);
    expect(warning.properties).toMatchObject({
      id: 21325,
      name: "Komenda – Mali vrh",
      section: "Komenda → Mali vrh",
      status: "warning",
      date: "8 Sep 2023",
      trails: [],
    });
  });

  it("treats a closed record with warning text as closed and uses its close reason", () => {
    const data = parsePzsClosures([
      {
        id: 25386,
        name: "Frischaufov dom na Okrešlju-Okrešelj",
        closed: true,
        warning: "warning text",
        warningDate: "2026-08-24T00:00:00",
        closeDate: "24. 08. 2026",
        closeReason: "SLO: Zaprto zaradi gradbišča.",
        territory: 13,
        geometry: "LINESTRING (1616758 5834974, 1617853 5835112)",
        trails: [],
      },
    ]);
    expect(data.features[0].properties).toMatchObject({
      status: "closed",
      reason: "SLO: Zaprto zaradi gradbišča.",
      date: "24 Aug 2026",
    });
  });

  it("titles a section by its trail, then by its end points, then by its PZS code", () => {
    const base = { closed: true, closeDate: "04. 07. 2014", territory: 3, geometry: "LINESTRING (1537009 5844830, 1536918 5843545)" };
    const data = parsePzsClosures([
      {
        ...base,
        id: 25582,
        name: "k Pihavcu_1",
        startPoint: { name: "Dovška JZ" },
        finishPoint: { name: "Pihavec" },
        trails: [{ id: 31697, name: "Pogačnikov dom - Pihavec" }],
      },
      { ...base, id: 2, name: "G2475", startPoint: { name: "Vrata" }, finishPoint: { name: "Luknja" }, trails: [] },
      { ...base, id: 3, name: "G2476 - novi", startPoint: null, finishPoint: { name: "Luknja" }, trails: [] },
      { ...base, id: 4, name: "  ", trails: [] },
    ]);
    expect(data.features.map((f) => [f.properties!.name, f.properties!.section])).toEqual([
      ["Pogačnikov dom - Pihavec", "Dovška JZ → Pihavec"],
      ["Vrata – Luknja", "Vrata → Luknja"],
      ["G2476 - novi", undefined],
      ["Closure 4", undefined],
    ]);
  });

  it("keeps only sections in Slovenian PZS territories", () => {
    const line = "LINESTRING (1537009 5844830, 1536918 5843545)";
    const record = (id: number, territory: unknown) => ({ id, name: `S${id}`, closed: true, territory, geometry: line, trails: [] });
    const data = parsePzsClosures([
      record(1, 1),
      record(2, 14.0),
      record(3, 16),
      record(4, 17), // Croatia
      record(5, 18), // Austria
      record(6, 19.0), // Italy
      record(7, 20), // Hungary
      record(8, 15), // not a PZS territory
      record(9, null),
      record(10, "3"),
    ]);
    expect(data.features.map((f) => f.properties!.id)).toEqual([1, 2, 3]);
  });

  it("rejects a non-list response but skips individual records with unusable geometry", () => {
    expect(() => parsePzsClosures({ message: "not a list" })).toThrow(/list/i);
    const data = parsePzsClosures(pzsResponse);
    expect(data.features.map((f) => f.properties!.id)).toEqual([21943, 21325]);
  });
});

describe("fetching PZS closures", () => {
  it("fetches and parses the endpoint payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson(pzsResponse));
    vi.stubGlobal("fetch", fetchMock);
    const data = await fetchClosures("https://closures.example/");
    expect(fetchMock).toHaveBeenCalledWith("https://closures.example/", expect.objectContaining({ headers: { Accept: "application/json" } }));
    expect(data.features).toHaveLength(2);
  });

  it("reports HTTP failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(fetchClosures("https://closures.example/")).rejects.toThrow(/503/);
  });
});

describe("closure visibility preference", () => {
  it("defaults on and saves the switch", () => {
    expect(loadClosuresEnabled()).toBe(true);
    saveClosuresEnabled(false);
    expect(localStorage.getItem(CLOSURES_STORAGE_KEY)).toBe("off");
    expect(loadClosuresEnabled()).toBe(false);
    saveClosuresEnabled(true);
    expect(localStorage.getItem(CLOSURES_STORAGE_KEY)).toBe("on");
    expect(loadClosuresEnabled()).toBe(true);
  });
});

describe("trail closures control and map overlay", () => {
  it("adds the overlay below labels and loads the current data", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okJson(pzsResponse)));
    const { map, control, el } = setup();

    const ids = map.layers.map((layer) => layer.id);
    expect(ids.indexOf("path-good")).toBeLessThan(ids.indexOf(CLOSURES_LAYER_IDS[0]));
    expect(ids.indexOf(CLOSURES_LAYER_IDS.at(-1)!)).toBeLessThan(ids.indexOf("place-label"));
    for (const id of CLOSURES_LAYER_IDS) {
      expect(map.getLayer(id)?.layout?.visibility).toBe("visible");
    }
    expect(map.sources.get(CLOSURES_SOURCE_ID)?.data).toEqual(emptyCollection());

    await vi.waitFor(() => {
      const data = map.sources.get(CLOSURES_SOURCE_ID)?.data as FeatureCollection;
      expect(data.features).toHaveLength(2);
    });
    expect(featureOf(map.sources.get(CLOSURES_SOURCE_ID)?.data).properties).toMatchObject({ status: "closed" });

    const info = new InfoControl();
    document.body.append(info.onAdd());
    info.toggle(true);
    const button = el.querySelector<HTMLButtonElement>(".elevate-closures-btn")!;
    button.click();
    expect(info.isOpen()).toBe(false);
    const card = document.querySelector<HTMLElement>(".elevate-closures")!;
    expect(card.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(card.querySelector("[data-show]")).toBeInstanceOf(HTMLInputElement);
    expect(card.querySelector<HTMLInputElement>("[data-show]")!.checked).toBe(true);
    expect(card.querySelector('[data-count="closed"]')!.textContent).toBe("1");
    expect(card.querySelector('[data-count="warning"]')!.textContent).toBe("1");
    expect(card.querySelector<HTMLElement>(".elevate-closures-status")!.hidden).toBe(true);
    expect(card.querySelector("[data-checked], [data-refresh]")).toBeNull();
    expect(card.textContent).not.toMatch(/demo/i);
    expect(card.querySelector<HTMLAnchorElement>("a")!.href).toBe(PZS_STATUS_URL);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(card.hidden).toBe(true);
    expect(control.isOpen()).toBe(false);
  });

  it("toggles and remembers visibility, and restores a saved off state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okJson(pzsResponse)));
    const { map, control, el } = setup();
    await vi.waitFor(() => expect((map.sources.get(CLOSURES_SOURCE_ID)?.data as FeatureCollection).features).toHaveLength(2));

    const button = el.querySelector<HTMLButtonElement>(".elevate-closures-btn")!;
    button.click();
    const card = document.querySelector<HTMLElement>(".elevate-closures")!;
    const show = card.querySelector<HTMLInputElement>("[data-show]")!;
    show.click();

    expect(show.checked).toBe(false);
    expect(loadClosuresEnabled()).toBe(false);
    expect(card.dataset.enabled).toBe("false");
    for (const id of CLOSURES_LAYER_IDS) {
      expect(map.getLayer(id)?.layout?.visibility).toBe("none");
    }
    map.hits = [featureOf(map.sources.get(CLOSURES_SOURCE_ID)?.data)];
    map.queryCalls = [];
    const event = { point: { x: 10, y: 20 }, lngLat: { lng: 14.5, lat: 46.2 } } as unknown as maplibregl.MapMouseEvent;
    expect(control.onMapClick(event)).toBe(false);
    expect(map.queryCalls).toHaveLength(0);
    control.onRemove();
    expect(card.isConnected).toBe(false);

    const second = setup();
    const secondCard = document.querySelector<HTMLElement>(".elevate-closures")!;
    const secondButton = second.el.querySelector<HTMLButtonElement>(".elevate-closures-btn")!;
    secondButton.click();
    expect(secondCard.querySelector<HTMLInputElement>("[data-show]")!.checked).toBe(false);
    for (const id of CLOSURES_LAYER_IDS) {
      expect(second.map.getLayer(id)?.layout?.visibility).toBe("none");
    }
    expect(secondCard.hidden).toBe(false);
  });

  it("closes on an outside pointer and removes its DOM and requests", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okJson(pzsResponse)));
    const { control, el } = setup();
    const button = el.querySelector<HTMLButtonElement>(".elevate-closures-btn")!;
    button.click();
    const card = document.querySelector<HTMLElement>(".elevate-closures")!;
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(card.hidden).toBe(true);
    control.onRemove();
    expect(card.isConnected).toBe(false);
    expect(el.isConnected).toBe(false);
  });

  it("reports an initial load failure and keeps prior data on a failed refresh", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson(pzsResponse));
    vi.stubGlobal("fetch", fetchMock);
    const { map, control } = setup();
    await vi.waitFor(() => expect((map.sources.get(CLOSURES_SOURCE_ID)?.data as FeatureCollection).features).toHaveLength(2));
    const card = document.querySelector<HTMLElement>(".elevate-closures")!;
    expect(card.hidden).toBe(true);

    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await control.refresh();
    expect((map.sources.get(CLOSURES_SOURCE_ID)?.data as FeatureCollection).features).toHaveLength(2);
    expect(card.querySelector("[data-status]")!.textContent).toMatch(/Could not refresh.*network down/i);
    control.onRemove();

    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("network down")));
    const second = setup();
    const secondCard = document.querySelector<HTMLElement>(".elevate-closures")!;
    await vi.waitFor(() => expect(secondCard.querySelector("[data-status]")!.textContent).toMatch(/Could not load.*network down/i));
    expect((second.map.sources.get(CLOSURES_SOURCE_ID)?.data as FeatureCollection).features).toHaveLength(0);
    second.control.onRemove();
  });

  it("opens a safe popup for a clicked closure and closes it again", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okJson(pzsResponse)));
    const { map, control } = setup();
    await vi.waitFor(() => expect((map.sources.get(CLOSURES_SOURCE_ID)?.data as FeatureCollection).features).toHaveLength(2));
    const warning = featureOf(map.sources.get(CLOSURES_SOURCE_ID)?.data, 1);
    map.hits = [warning];
    const event = { point: { x: 10, y: 20 }, lngLat: { lng: 14.55, lat: 46.2 } } as unknown as maplibregl.MapMouseEvent;

    expect(control.onMapClick(event)).toBe(true);
    expect(map.queryCalls.at(-1)?.options).toEqual({ layers: [CLOSURES_LAYER_IDS.at(-1)] });
    expect(FakePopup.instances).toHaveLength(1);
    const popup = FakePopup.instances[0];
    expect(popup.lngLat).toEqual([14.55, 46.2]);
    expect(popup.content?.querySelector(".elevate-closure-head b")?.textContent).toBe("Komenda – Mali vrh");
    expect(popup.content?.textContent).not.toContain("E0208");
    expect(popup.content?.textContent).toContain("Warning");
    expect(popup.content?.textContent).toContain("Reported 8 Sep 2023");
    expect(popup.content?.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(popup.content?.querySelector("img")).toBeNull();
    expect(popup.content?.querySelector(".elevate-closure-source a")?.getAttribute("href")).toBe(PZS_STATUS_URL);

    map.hits = [featureOf(map.sources.get(CLOSURES_SOURCE_ID)?.data, 0)];
    expect(control.onMapClick(event)).toBe(true);
    expect(popup.removed).toBe(true);
    const secondPopup = FakePopup.instances[1];
    expect(secondPopup.content?.querySelector(".elevate-closure-head b")?.textContent).toBe("Pot čez Taško");
    expect(secondPopup.content?.querySelector(".elevate-closure-section")?.textContent).toBe("Suhi dol → Nad Taško");
    expect(secondPopup.content?.textContent).toContain("Closed");
    expect(secondPopup.content?.textContent).toContain("Closed since 22 Jul 2024");
    const link = secondPopup.content?.querySelector<HTMLAnchorElement>(".elevate-closure-link")!;
    expect(link.href).toBe("https://mapzs.pzs.si/path/32464");
    expect(link.textContent).toContain("Pot čez Taško");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");

    expect(control.closePopup()).toBe(true);
    expect(secondPopup.removed).toBe(true);
    expect(control.closePopup()).toBe(false);
  });
});
