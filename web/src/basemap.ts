// The base map switch: the vector terrain map, or the GURS DOF025 orthophoto (aerial imagery)
// beneath the same roads, paths, contours, labels and route. The choice is kept in localStorage.
// The orthophoto is a raster layer in style.json; the opaque ground layers carry
// metadata["elevate:terrain-base"] so they can be hidden while it shows.
import type * as maplibregl from "maplibre-gl";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { announceCardOpen, closeOnOtherCard } from "./cards.ts";
import { icon } from "./route/icons.ts";

export type BaseMode = "terrain" | "ortho" | "pzs";

const STORAGE_KEY = "elevate:base-map";
const ORTHO_LAYER_ID = "orthophoto";
const PZS_LAYER_ID = "pzs-map";
const PZS_SOURCE_ID = "pzs";
const TERRAIN_BASE = "elevate:terrain-base";
/** Style layers drawn above the PZS map (our trails, symbols, labels): hidden while it shows. */
export const PZS_HIDE = "elevate:pzs-hide";
const ORTHO_PROTOCOL = "gurs-ortho";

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

const hasMeta = (layer: Layer, key: string): boolean => (layer.metadata as Record<string, unknown> | undefined)?.[key] === true;

/**
 * The visibility a base mode gives a layer, or undefined for a layer it does not manage:
 * - the orthophoto shows only in ortho mode, the PZS map only in pzs mode;
 * - opaque ground layers (terrain-base) hide in ortho mode and show otherwise, so the terrain
 *   still fills the map outside the area the PZS map covers;
 * - layers tagged pzs-hide (everything the style draws above the PZS layer: trails, symbols,
 *   labels) hide in pzs mode, leaving the PZS map's own trails and labels, and show otherwise.
 * The PZS layer sits above the contours, water, buildings and the other terrain drawing in the
 * style, so inside the area it covers those are simply painted over, and outside it they remain.
 * `pzsCovers` is whether the PZS tiles are on screen: in pzs mode, but not below the archive's
 * minzoom, where it has no tiles and hiding our trails and labels would leave the map empty.
 * The route, GPX track and closures are the app's own layers and are never touched here.
 */
function modeVisibility(layer: Layer, mode: BaseMode, pzsCovers = mode === "pzs"): "visible" | "none" | undefined {
  if (layer.id === ORTHO_LAYER_ID) return mode === "ortho" ? "visible" : "none";
  if (layer.id === PZS_LAYER_ID) return mode === "pzs" ? "visible" : "none";
  if (pzsCovers && hasMeta(layer, PZS_HIDE)) return "none";
  if (hasMeta(layer, TERRAIN_BASE)) return mode === "ortho" ? "none" : "visible";
  if (hasMeta(layer, PZS_HIDE)) return "visible";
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

/** Whether the PZS tiles are on screen: pzs mode at or above the archive's minzoom. */
function pzsCovers(map: maplibregl.Map, mode: BaseMode): boolean {
  const minzoom = (map.getSource(PZS_SOURCE_ID) as { minzoom?: number } | undefined)?.minzoom ?? 0;
  return mode === "pzs" && map.getZoom() >= minzoom;
}

/** Switches the base of a live map. */
export function setBaseMode(map: maplibregl.Map, mode: BaseMode): void {
  const style = map.getStyle();
  if (!style) return;
  const covers = pzsCovers(map, mode);
  for (const layer of style.layers) {
    const visibility = modeVisibility(layer as Layer, mode, covers);
    if (visibility) map.setLayoutProperty(layer.id, "visibility", visibility);
  }
}

export function loadBaseMode(): BaseMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "ortho" || saved === "pzs" ? saved : "terrain";
  } catch {
    return "terrain";
  }
}

/**
 * Whether the PZS archive is on the site. Reads the first bytes and checks the PMTiles magic: a
 * missing file can come back as 200 with an index page from a server with a SPA fallback.
 */
export async function hasPzsArchive(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetcher(url, { headers: { Range: "bytes=0-6" } });
    if (!response.ok || !response.body) return false;
    // A server that ignores Range sends the whole archive: read the first chunk and drop the rest.
    const reader = response.body.getReader();
    try {
      const { value } = await reader.read();
      return !!value && new TextDecoder().decode(value.slice(0, 7)) === "PMTiles";
    } finally {
      await reader.cancel().catch(() => {});
    }
  } catch {
    return false;
  }
}

/** Takes the PZS source and layer out of a style, for a site without the archive. */
export function dropPzs(style: StyleSpecification): StyleSpecification {
  delete style.sources[PZS_SOURCE_ID];
  style.layers = style.layers.filter((layer) => layer.id !== PZS_LAYER_ID);
  return style;
}

/** A saved PZS map choice only holds while the archive exists on the site. */
export function resolveBaseMode(saved: BaseMode, pzsAvailable: boolean): BaseMode {
  return saved === "pzs" && !pzsAvailable ? "terrain" : saved;
}

export function saveBaseMode(mode: BaseMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Storage full or disabled: the choice lasts until reload.
  }
}

/** The base map button (under the other top-right controls) and its two-option card. */
export class BaseMapControl implements maplibregl.IControl {
  private map?: maplibregl.Map;
  private container?: HTMLElement;
  private card?: HTMLElement;
  private mode: BaseMode;

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.isOpen()) this.toggle(false);
  };
  private stopCardListener?: () => void;
  // Our trails and labels come back below the PZS archive's minzoom and go again above it.
  // MapLibre ignores a layout property that does not change, so reapplying on every zoom is cheap.
  private onZoom = () => {
    if (this.map && this.mode === "pzs") setBaseMode(this.map, this.mode);
  };
  private onOutside = (e: PointerEvent) => {
    if (this.isOpen() && !this.card!.contains(e.target as Node) && !this.container!.contains(e.target as Node)) this.toggle(false);
  };

  constructor(
    initial: BaseMode = loadBaseMode(),
    private readonly pzsAvailable = true,
  ) {
    this.mode = resolveBaseMode(initial, pzsAvailable);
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
        <span class="elevate-basemap-swatch elevate-basemap-terrain" aria-hidden="true"></span>
        <span><b>Terrain</b><small>Land cover and trails</small></span>
      </label>
      <label class="elevate-basemap-option">
        <input type="radio" name="elevate-base-map" value="ortho">
        <span class="elevate-basemap-swatch elevate-basemap-ortho" aria-hidden="true"></span>
        <span><b>Orthophoto</b><small>Aerial imagery (GURS)</small></span>
      </label>
      ${
        this.pzsAvailable
          ? `<label class="elevate-basemap-option">
        <input type="radio" name="elevate-base-map" value="pzs">
        <span class="elevate-basemap-swatch elevate-basemap-pzs" aria-hidden="true"></span>
        <span><b>PZS map <span class="elevate-basemap-wip">WIP</span></b><small>Hiking map (PZS)</small></span>
      </label>`
          : ""
      }`;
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

    map.on("zoomend", this.onZoom);
    this.apply();
    return this.container;
  }

  private apply(): void {
    if (this.map) setBaseMode(this.map, this.mode);
  }

  onRemove(): void {
    this.map?.off("zoomend", this.onZoom);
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
