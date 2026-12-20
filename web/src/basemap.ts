// The base map switch: the Elevate-style terrain map, the GURS DOF025 orthophoto (aerial imagery)
// beneath the same roads, paths, contours, labels and route, or our PZS-style hiking map. The
// choice is kept in localStorage and in the URL hash (`b=`), so a shared link opens on the same
// map. style.json holds two vector layer sets, tagged metadata["elevate:style"] = "elevate" or
// "pzs", and the orthophoto raster layer. The PZS set is switched against the Elevate set by
// layer visibility; in ortho mode the opaque Elevate ground
// layers (metadata["elevate:terrain-base"]) hide so the orthophoto shows. The app's own layers
// (route, GPX, closures) carry no tag and are never touched.
import type * as maplibregl from "maplibre-gl";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { announceCardOpen, closeOnOtherCard } from "./cards.ts";
import { hashParams, updateHash } from "./hash.ts";
import { icon } from "./route/icons.ts";

export type BaseMode = "terrain" | "ortho" | "pzs";

export const BASE_MODE_NAMES: Record<BaseMode, string> = { terrain: "Elevate", ortho: "Satellite", pzs: "PZS style" };
const HASH_KEY = "b";
export const asMode = (s: string | null): BaseMode | undefined => (s === "terrain" || s === "ortho" || s === "pzs" ? s : undefined);

const STORAGE_KEY = "elevate:base-map";
const ORTHO_LAYER_ID = "orthophoto";
const TERRAIN_BASE = "elevate:terrain-base";
const STYLE_KEY = "elevate:style";
const ORTHO_PROTOCOL = "gurs-ortho";
// The style's overlays anchor (style/src/basemap.ts): below it every base set's map, above it
// every set's labels.
const OVERLAYS_ANCHOR = "overlays";

/**
 * The layer the app's own layers (route, GPX track, closures) go before: the style's overlays
 * anchor, so they sit above the roads, ground and orthophoto and below the labels in every base
 * mode. A style without the anchor falls back to its first symbol layer.
 */
export function overlayBeforeId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle().layers;
  return layers.find((l) => l.id === OVERLAYS_ANCHOR)?.id ?? layers.find((l) => l.type === "symbol")?.id;
}

// GURS DOF025 WMS (EPSG:3857). Tile requests go through the "gurs-ortho" protocol below, which
// has a timeout and a retry: the public WMS occasionally accepts a connection and never replies,
// which would otherwise hold a browser connection and keep the map's load event waiting.
const WMS_ENDPOINT = "https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms";
const WMS_LAYER = "SI.GURS.ZPDZ:DOF025_3857";
const HALF_WORLD = 20037508.342789244;
const WORLD = HALF_WORLD * 2;
const TILE_TIMEOUT_MS = 4000;
const TILE_ATTEMPTS = 2;

/** A 512 px EPSG:3857 tile's GetMap URL. */
export function orthoTileUrl(z: number, x: number, y: number): string {
  const tile = WORLD / 2 ** z;
  const minx = -HALF_WORLD + x * tile;
  const maxx = minx + tile;
  const maxy = HALF_WORLD - y * tile;
  const miny = maxy - tile;
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.1.1",
    REQUEST: "GetMap",
    FORMAT: "image/jpeg",
    TRANSPARENT: "false",
    LAYERS: WMS_LAYER,
    STYLES: "",
    SRS: "EPSG:3857",
    BBOX: `${minx},${miny},${maxx},${maxy}`,
    WIDTH: "512",
    HEIGHT: "512",
  });
  return `${WMS_ENDPOINT}?${params}`;
}

async function fetchOrthoTile(url: string, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
  for (let attempt = 0; attempt < TILE_ATTEMPTS; attempt++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), TILE_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`ortho tile HTTP ${response.status}`);
      return await response.arrayBuffer();
    } catch {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
    if (attempt + 1 < TILE_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return undefined;
}

/**
 * Registers the orthophoto tile protocol. Call before creating the map; the style names the
 * source tiles "gurs-ortho://{z}/{x}/{y}". A tile that still fails after a retry comes back
 * empty so the base simply shows through.
 */
export function setupOrtho(maplibre: typeof maplibregl): void {
  maplibre.addProtocol(ORTHO_PROTOCOL, async (params, abortController) => {
    const match = /^gurs-ortho:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
    if (!match) throw new Error(`bad ortho tile url: ${params.url}`);
    const [z, x, y] = match.slice(1).map(Number);
    const data = await fetchOrthoTile(orthoTileUrl(z, x, y), abortController.signal);
    return { data: data ?? new ArrayBuffer(0) };
  });
}

type Layer = Pick<LayerSpecification, "id" | "layout"> & { metadata?: unknown };

const meta = (layer: Layer, key: string): unknown => (layer.metadata as Record<string, unknown> | undefined)?.[key];

/**
 * The visibility a base mode gives a layer, or undefined for a layer it does not manage:
 * - the orthophoto shows only in ortho mode;
 * - the PZS set (elevate:style "pzs") shows only in pzs mode;
 * - the Elevate set (elevate:style "elevate") hides in pzs mode; in ortho mode its opaque ground
 *   layers (terrain-base) hide; otherwise it shows;
 * - anything else (the route, GPX track, closures) is the app's own and is never touched.
 */
function modeVisibility(layer: Layer, mode: BaseMode): "visible" | "none" | undefined {
  if (layer.id === ORTHO_LAYER_ID) return mode === "ortho" ? "visible" : "none";
  const set = meta(layer, STYLE_KEY);
  if (set === "pzs") return mode === "pzs" ? "visible" : "none";
  if (set === "elevate") {
    if (mode === "pzs") return "none";
    return mode === "ortho" && meta(layer, TERRAIN_BASE) === true ? "none" : "visible";
  }
  return undefined;
}

function setVisibility(layer: Layer, visibility: "visible" | "none"): void {
  layer.layout = { ...layer.layout, visibility } as typeof layer.layout;
}

/**
 * Applies the base mode to a style before the map is made, so the chosen base never flashes
 * during load. Overlays keep their own visibility.
 */
export function setBaseModeOnStyle(style: StyleSpecification, mode: BaseMode): StyleSpecification {
  for (const layer of style.layers) {
    const visibility = modeVisibility(layer as Layer, mode);
    if (visibility) setVisibility(layer as Layer, visibility);
  }
  return style;
}

/** Switches the base of a live map. */
export function setBaseMode(map: maplibregl.Map, mode: BaseMode): void {
  const style = map.getStyle();
  if (!style) return;
  for (const layer of style.layers) {
    const visibility = modeVisibility(layer as Layer, mode);
    if (visibility) map.setLayoutProperty(layer.id, "visibility", visibility);
  }
}

/** The link's base map (`#b=`) first, then the one saved on this device. */
export function loadBaseMode(): BaseMode {
  const linked = asMode(hashParams().get(HASH_KEY));
  if (linked) return linked;
  try {
    return asMode(localStorage.getItem(STORAGE_KEY)) ?? "terrain";
  } catch {
    return "terrain";
  }
}

export function saveBaseMode(mode: BaseMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Storage full or disabled: the choice lasts until reload.
  }
}

/** The base map button (under the other top-right controls) and its three-option card. */
export class BaseMapControl implements maplibregl.IControl {
  private map?: maplibregl.Map;
  private container?: HTMLElement;
  private card?: HTMLElement;
  private mode: BaseMode;

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.isOpen()) this.toggle(false);
  };
  private stopCardListener?: () => void;
  private onOutside = (e: PointerEvent) => {
    if (this.isOpen() && !this.card!.contains(e.target as Node) && !this.container!.contains(e.target as Node)) this.toggle(false);
  };

  constructor(initial: BaseMode = loadBaseMode()) {
    this.mode = initial;
  }

  onAdd(map: maplibregl.Map): HTMLElement {
    this.map = map;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "elevate-basemap-btn";
    button.title = "Base map";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = icon("layers", 20);
    button.addEventListener("click", () => this.toggle());
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.container.append(button);

    const card = document.createElement("div");
    card.className = "elevate-card elevate-basemap";
    card.hidden = true;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Base map");
    card.innerHTML = `
      <label class="elevate-basemap-option">
        <input type="radio" name="elevate-base-map" value="terrain">
        <img class="elevate-basemap-swatch" src="basemap/elevate.webp" width="56" height="42" alt="" aria-hidden="true">
        <span><b>Elevate</b><small>Detailed paths</small></span>
      </label>
      <label class="elevate-basemap-option">
        <input type="radio" name="elevate-base-map" value="ortho">
        <img class="elevate-basemap-swatch" src="basemap/satellite.webp" width="56" height="42" alt="" aria-hidden="true">
        <span><b>Satellite</b><small>Aerial imagery</small></span>
      </label>
      <label class="elevate-basemap-option">
        <input type="radio" name="elevate-base-map" value="pzs">
        <img class="elevate-basemap-swatch" src="basemap/pzs.webp" width="56" height="42" alt="" aria-hidden="true">
        <span><b>PZS style</b><small>All-around map</small></span>
      </label>`;
    for (const input of card.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
      input.checked = input.value === this.mode;
      input.addEventListener("change", () => {
        if (!input.checked) return;
        this.mode = input.value === "ortho" || input.value === "pzs" ? input.value : "terrain";
        saveBaseMode(this.mode);
        this.apply();
      });
    }
    for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) card.addEventListener(ev, (e) => e.stopPropagation());
    document.body.append(card);
    this.card = card;
    document.addEventListener("keydown", this.onKey);
    this.stopCardListener = closeOnOtherCard(this, () => this.toggle(false));
    document.addEventListener("pointerdown", this.onOutside);

    this.apply();
    return this.container;
  }

  private apply(): void {
    if (this.map) setBaseMode(this.map, this.mode);
    updateHash((params) => params.set(HASH_KEY, this.mode));
  }

  onRemove(): void {
    this.container?.remove();
    this.card?.remove();
    document.removeEventListener("keydown", this.onKey);
    this.stopCardListener?.();
    document.removeEventListener("pointerdown", this.onOutside);
  }

  isOpen(): boolean {
    return !!this.card && !this.card.hidden;
  }

  toggle(open = !this.isOpen()): void {
    if (!this.card || !this.container) return;
    if (open) {
      // Left of the button, its top level with the button's.
      const r = this.container.getBoundingClientRect();
      this.card.style.top = `${r.top}px`;
      this.card.style.right = `${window.innerWidth - r.left + 8}px`;
    }
    if (open && !this.isOpen()) announceCardOpen(this);
    this.card.hidden = !open;
    this.container.querySelector("button")?.setAttribute("aria-expanded", String(open));
  }
}
