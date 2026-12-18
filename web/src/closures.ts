// PZS trail closures and warnings as a map overlay. The browser fetches the PZS response at
// runtime, converts its WKT (EPSG:3857) to GeoJSON, and draws closed sections in red and
// warning sections in dashed orange. The switch and its open/closed state follow BaseMapControl.
import type * as maplibregl from "maplibre-gl";
import type { FeatureCollection, LineString, MultiLineString } from "geojson";
import { announceCardOpen, closeOnOtherCard } from "./cards.ts";
import { icon } from "./route/icons.ts";

export const CLOSURES_STORAGE_KEY = "elevate:closures";
export const CLOSURES_SOURCE_ID = "elevate-closures";
export const CLOSURES_HALO_LAYER_ID = "elevate-closures-halo";
export const CLOSURES_WARNING_LAYER_ID = "elevate-closures-warning";
export const CLOSURES_CLOSED_LAYER_ID = "elevate-closures-closed";
export const CLOSURES_HIT_LAYER_ID = "elevate-closures-hit";
export const CLOSURES_LAYER_IDS = [
  CLOSURES_HALO_LAYER_ID,
  CLOSURES_WARNING_LAYER_ID,
  CLOSURES_CLOSED_LAYER_ID,
  CLOSURES_HIT_LAYER_ID,
] as const;

export const PZS_STATUS_URL = "https://stanje-poti.pzs.si/";
/** The deployed closures CORS proxy (worker/). */
export const CLOSURES_PROXY_URL = "https://elevate-closures.elevate-closures-proxy.workers.dev/";
export const PZS_TRAIL_URL = "https://mapzs.pzs.si/path/";

const CLOSED_COLOR = "#D32F2F";
const WARNING_COLOR = "#E07A00";
const EARTH_RADIUS = 6378137;
// PZS territory codes (from the MaPZS app): 1–16 are Slovenian regions (15 is unused);
// 17 Croatia, 18 Austria, 19 Italy and 20 Hungary are left out.
const SLOVENIAN_TERRITORIES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type ClosureStatus = "closed" | "warning";

export interface ClosureTrailLink {
  id: number;
  name: string;
  url: string;
}

export interface ClosureProperties {
  id: number;
  /** Readable title: the trail name, else "start – finish", else the PZS section code. */
  name: string;
  /** The closed stretch, "start → finish", when PZS names both ends. */
  section?: string;
  status: ClosureStatus;
  reason: string;
  date?: string;
  trails: ClosureTrailLink[];
}

export type ClosureLine = LineString | MultiLineString;
export type ClosureCollection = FeatureCollection<ClosureLine, ClosureProperties>;

interface ClosureRecord {
  id?: unknown;
  name?: unknown;
  closed?: unknown;
  warning?: unknown;
  warningDate?: unknown;
  closeDate?: unknown;
  closeReason?: unknown;
  geometry?: unknown;
  territory?: unknown;
  startPoint?: unknown;
  finishPoint?: unknown;
  trails?: unknown;
}

interface TrailRecord {
  id?: unknown;
  name?: unknown;
}

const pointName = (point: unknown): string =>
  point && typeof point === "object" ? nonEmptyString((point as { name?: unknown }).name) : "";

const emptyCollection = (): ClosureCollection => ({ type: "FeatureCollection", features: [] });
const nonEmptyString = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** EPSG:3857 metres to WGS84 degrees, rounded to about 0.1 m. */
function mercatorToLngLat(x: number, y: number): [number, number] {
  const lng = (x / EARTH_RADIUS) * (180 / Math.PI);
  const lat = (2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) * (180 / Math.PI);
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return [round(lng), round(lat)];
}

function parseWktLine(body: string): Array<[number, number]> {
  const coordinates = body.split(",").map((pair) => {
    const parts = pair.trim().split(/\s+/);
    if (parts.length < 2) throw new Error("invalid WKT coordinate");
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("invalid WKT coordinate");
    return mercatorToLngLat(x, y);
  });
  if (coordinates.length < 2) throw new Error("a WKT line needs at least two coordinates");
  return coordinates;
}

/** A PZS WKT line (LINESTRING or MULTILINESTRING, EPSG:3857) as WGS84 GeoJSON. */
export function wktToGeoJSON(wkt: string): ClosureLine {
  const match = /^(LINESTRING|MULTILINESTRING)\s*(?:Z\s*)?\((.*)\)$/i.exec(wkt.trim());
  if (!match) throw new Error(`unsupported WKT geometry: ${wkt.slice(0, 40)}`);
  const kind = match[1].toUpperCase();
  const body = match[2];
  if (kind === "LINESTRING") return { type: "LineString", coordinates: parseWktLine(body) };
  const groups = [...body.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]);
  if (!groups.length) throw new Error("invalid MULTILINESTRING");
  return { type: "MultiLineString", coordinates: groups.map(parseWktLine) };
}

/** "22. 07. 2024" or "2023-09-08T00:00:00" → "22 Jul 2024" / "8 Sep 2023". */
export function formatClosureDate(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  let day: number;
  let month: number;
  let year: number;
  const eu = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (eu) {
    day = Number(eu[1]);
    month = Number(eu[2]);
    year = Number(eu[3]);
  } else if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else return value;
  if (month < 1 || month > 12 || day < 1 || day > 31) return value;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function parseTrails(value: unknown): ClosureTrailLink[] {
  if (!Array.isArray(value)) return [];
  const links: ClosureTrailLink[] = [];
  for (const raw of value as TrailRecord[]) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "number" || !Number.isFinite(raw.id)) continue;
    const name = nonEmptyString(raw.name) || `Trail ${raw.id}`;
    links.push({ id: raw.id, name, url: `${PZS_TRAIL_URL}${raw.id}` });
  }
  return links;
}

/** Converts the PZS `/api/pzs/sections/closed` payload into line features. */
export function parsePzsClosures(payload: unknown): ClosureCollection {
  if (!Array.isArray(payload)) throw new Error("PZS closures response is not a list");
  const features: ClosureCollection["features"] = [];
  for (const raw of payload as ClosureRecord[]) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "number" || !Number.isFinite(raw.id)) continue;
    if (typeof raw.territory !== "number" || !SLOVENIAN_TERRITORIES.has(raw.territory)) continue;
    const closed = raw.closed === true;
    const warning = nonEmptyString(raw.warning);
    const status: ClosureStatus | undefined = closed ? "closed" : warning ? "warning" : undefined;
    if (!status || typeof raw.geometry !== "string") continue;
    let geometry: ClosureLine;
    try {
      geometry = wktToGeoJSON(raw.geometry);
    } catch {
      continue; // one malformed entry should not hide the rest of the live overlay
    }
    const reason = (closed ? nonEmptyString(raw.closeReason) || warning : warning || nonEmptyString(raw.closeReason));
    const rawDate = closed
      ? nonEmptyString(raw.closeDate) || nonEmptyString(raw.warningDate)
      : nonEmptyString(raw.warningDate) || nonEmptyString(raw.closeDate);
    const date = rawDate ? formatClosureDate(rawDate) : undefined;
    const id = raw.id;
    // PZS section names are maintainers' codes ("G2231", "k Pihavcu_1"); prefer readable names.
    const trails = parseTrails(raw.trails);
    const start = pointName(raw.startPoint);
    const finish = pointName(raw.finishPoint);
    const ends = start && finish && start !== finish;
    const trailName = Array.isArray(raw.trails)
      ? (raw.trails as TrailRecord[]).map((trail) => nonEmptyString(trail?.name)).find(Boolean)
      : undefined;
    const name = trailName || (ends ? `${start} – ${finish}` : "") || nonEmptyString(raw.name) || `Closure ${id}`;
    features.push({
      type: "Feature",
      id,
      geometry,
      properties: {
        id,
        name,
        ...(ends ? { section: `${start} → ${finish}` } : {}),
        status,
        reason,
        ...(date ? { date } : {}),
        trails,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

/** Fetches the PZS response from the CORS proxy. */
export async function fetchClosures(url: string, signal?: AbortSignal): Promise<ClosureCollection> {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`PZS closures request failed (HTTP ${response.status})`);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("PZS closures response was not JSON");
  }
  return parsePzsClosures(payload);
}

export function loadClosuresEnabled(): boolean {
  try {
    return localStorage.getItem(CLOSURES_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveClosuresEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CLOSURES_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Storage full or disabled: the switch still works until reload.
  }
}

function formatCheckedAt(date: Date): string {
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${time}`;
}

function closurePopup(props: ClosureProperties): HTMLElement {
  const el = document.createElement("div");
  el.className = "elevate-card elevate-pop elevate-closure";

  const head = document.createElement("div");
  head.className = "elevate-pop-head elevate-closure-head";
  const tag = document.createElement("span");
  tag.className = "elevate-closure-tag";
  tag.dataset.status = props.status;
  tag.textContent = props.status === "closed" ? "Closed" : "Warning";
  const name = document.createElement("b");
  name.textContent = props.name;
  head.append(tag, name);
  el.append(head);

  if (props.section) {
    const section = document.createElement("div");
    section.className = "elevate-closure-section";
    section.textContent = props.section;
    el.append(section);
  }
  if (props.date) {
    const meta = document.createElement("div");
    meta.className = "elevate-pop-meta";
    meta.textContent = props.status === "closed" ? `Closed since ${props.date}` : `Reported ${props.date}`;
    el.append(meta);
  }
  if (props.reason) {
    const reason = document.createElement("p");
    reason.className = "elevate-closure-reason";
    reason.textContent = props.reason;
    el.append(reason);
  }
  if (props.trails.length) {
    const trails = document.createElement("div");
    trails.className = "elevate-closure-trails";
    for (const trail of props.trails) {
      const link = document.createElement("a");
      link.className = "elevate-closure-link";
      link.href = trail.url;
      link.target = "_blank";
      link.rel = "noopener";
      link.title = "Open this trail on PZS";
      link.innerHTML = icon("route", 14);
      const label = document.createElement("span");
      label.textContent = trail.name;
      link.append(label);
      trails.append(link);
    }
    el.append(trails);
  }
  const source = document.createElement("div");
  source.className = "elevate-closure-source";
  source.append("Source: ");
  const sourceLink = document.createElement("a");
  sourceLink.href = PZS_STATUS_URL;
  sourceLink.target = "_blank";
  sourceLink.rel = "noopener";
  sourceLink.textContent = "PZS trail status";
  source.append(sourceLink);
  el.append(source);

  return el;
}

export interface TrailClosuresOptions {
  /** Runtime JSON endpoint: the PZS closures CORS proxy (worker/). */
  url: string;
}

/** The PZS closures control (top right), its popover, and the map source/layers/popup it drives. */
export class TrailClosures implements maplibregl.IControl {
  private readonly maplibre: typeof maplibregl;
  private readonly options: TrailClosuresOptions;
  private map?: maplibregl.Map;
  private container?: HTMLElement;
  private button?: HTMLButtonElement;
  private card?: HTMLElement;
  private popup?: maplibregl.Popup;
  private enabled: boolean;
  private data: ClosureCollection = emptyCollection();
  private loaded = false;
  private loadedAt?: Date;
  private loading = false;
  private error?: string;
  private request?: AbortController;

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.isOpen()) this.toggle(false);
  };
  private stopCardListener?: () => void;
  private onOutside = (e: PointerEvent) => {
    if (this.isOpen() && !this.card!.contains(e.target as Node) && !this.container!.contains(e.target as Node)) this.toggle(false);
  };
  private onMove = () => {
    const canvas = this.map?.getCanvas();
    if (canvas) canvas.style.cursor = "pointer";
  };
  private onLeave = () => {
    const canvas = this.map?.getCanvas();
    if (canvas) canvas.style.cursor = "";
  };

  constructor(maplibre: typeof maplibregl, options: TrailClosuresOptions, initial: boolean = loadClosuresEnabled()) {
    this.maplibre = maplibre;
    this.options = options;
    this.enabled = initial;
  }

  onAdd(map: maplibregl.Map): HTMLElement {
    this.map = map;
    map.addSource(CLOSURES_SOURCE_ID, { type: "geojson", data: emptyCollection() });
    // Above trails and route-independent overlays, below labels (as the route layers do).
    const before = map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
    const visibility = this.enabled ? "visible" : "none";
    const lineLayout = { "line-join": "round", "line-cap": "round", visibility } as const;
    const lineWidth = ["interpolate", ["linear"], ["zoom"], 7, 1.6, 12, 3, 15, 4.5, 18, 6] as maplibregl.ExpressionSpecification;
    const haloWidth = ["interpolate", ["linear"], ["zoom"], 7, 4, 11, 7, 15, 11, 18, 16] as maplibregl.ExpressionSpecification;

    map.addLayer({
      id: CLOSURES_HALO_LAYER_ID,
      type: "line",
      source: CLOSURES_SOURCE_ID,
      layout: lineLayout,
      paint: {
        "line-color": ["match", ["get", "status"], "warning", WARNING_COLOR, CLOSED_COLOR],
        "line-width": haloWidth,
        "line-opacity": 0.28,
      },
    }, before);
    map.addLayer({
      id: CLOSURES_WARNING_LAYER_ID,
      type: "line",
      source: CLOSURES_SOURCE_ID,
      filter: ["==", ["get", "status"], "warning"],
      layout: lineLayout,
      paint: {
        "line-color": WARNING_COLOR,
        "line-width": lineWidth,
        "line-dasharray": [2, 1.4],
      },
    }, before);
    map.addLayer({
      id: CLOSURES_CLOSED_LAYER_ID,
      type: "line",
      source: CLOSURES_SOURCE_ID,
      filter: ["==", ["get", "status"], "closed"],
      layout: lineLayout,
      paint: {
        "line-color": CLOSED_COLOR,
        "line-width": lineWidth,
      },
    }, before);
    map.addLayer({
      id: CLOSURES_HIT_LAYER_ID,
      type: "line",
      source: CLOSURES_SOURCE_ID,
      layout: lineLayout,
      paint: {
        "line-color": "#000000",
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 10, 12, 16, 16, 22],
        "line-opacity": 0,
      },
    }, before);
    map.on("mousemove", CLOSURES_HIT_LAYER_ID, this.onMove);
    map.on("mouseleave", CLOSURES_HIT_LAYER_ID, this.onLeave);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "elevate-closures-btn";
    button.title = "Trail closures";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = icon("warning", 20);
    button.addEventListener("click", () => this.toggle());
    this.button = button;
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.container.append(button);

    const card = document.createElement("div");
    card.className = "elevate-card elevate-closures";
    card.hidden = true;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "PZS trail closures");
    card.innerHTML = `
      <div class="elevate-closures-head">
        <b>PZS trail closures</b>
      </div>
      <label class="elevate-switch">
        <input type="checkbox" data-show><span></span>Show on map
      </label>
      <div class="elevate-closures-legend">
        <span><i class="closed" aria-hidden="true"></i>Closed</span>
        <span><i class="warning" aria-hidden="true"></i>Warning</span>
      </div>
      <div class="elevate-closures-status" role="status" aria-live="polite">
        <span class="elevate-spinner" aria-hidden="true"></span><span data-status></span>
      </div>
      <div class="elevate-closures-foot">
        <span data-checked></span>
        <button type="button" class="elevate-icon-btn" data-refresh title="Refresh closures" aria-label="Refresh closures">${icon("refresh", 16)}</button>
      </div>
      <p class="elevate-closures-source">Source: <a href="${PZS_STATUS_URL}" target="_blank" rel="noopener">PZS trail status</a></p>`;
    const show = card.querySelector<HTMLInputElement>("[data-show]")!;
    show.checked = this.enabled;
    show.addEventListener("change", () => this.setEnabled(show.checked));
    card.querySelector<HTMLButtonElement>("[data-refresh]")!.addEventListener("click", () => void this.refresh());
    for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) card.addEventListener(ev, (e) => e.stopPropagation());
    this.card = card;
    document.body.append(card);
    document.addEventListener("keydown", this.onKey);
    this.stopCardListener = closeOnOtherCard(this, () => this.toggle(false));
    document.addEventListener("pointerdown", this.onOutside);

    this.renderStatus();
    void this.refresh();
    return this.container;
  }

  onRemove(): void {
    this.request?.abort();
    this.closePopup();
    if (this.map) {
      this.map.off("mousemove", CLOSURES_HIT_LAYER_ID, this.onMove);
      this.map.off("mouseleave", CLOSURES_HIT_LAYER_ID, this.onLeave);
    }
    this.container?.remove();
    this.card?.remove();
    document.removeEventListener("keydown", this.onKey);
    this.stopCardListener?.();
    document.removeEventListener("pointerdown", this.onOutside);
    this.map = undefined;
  }

  /** Re-fetches the runtime endpoint. A failed refresh keeps the last loaded data on the map. */
  async refresh(): Promise<void> {
    if (!this.map) return;
    this.request?.abort();
    const controller = new AbortController();
    this.request = controller;
    this.loading = true;
    this.error = undefined;
    this.renderStatus();
    try {
      const data = await fetchClosures(this.options.url, controller.signal);
      if (controller.signal.aborted) return;
      this.data = data;
      this.loaded = true;
      this.loadedAt = new Date();
      this.loading = false;
      this.error = undefined;
      (this.map.getSource(CLOSURES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(data);
    } catch (err) {
      if (controller.signal.aborted) return;
      this.loading = false;
      this.error = err instanceof Error ? err.message : String(err);
    }
    this.renderStatus();
  }

  private renderStatus(): void {
    if (!this.card) return;
    const status = this.card.querySelector<HTMLElement>("[data-status]");
    const spinner = this.card.querySelector<HTMLElement>(".elevate-spinner");
    const refresh = this.card.querySelector<HTMLButtonElement>("[data-refresh]");
    const checked = this.card.querySelector<HTMLElement>("[data-checked]");
    if (spinner) spinner.hidden = !this.loading;
    if (refresh) refresh.disabled = this.loading;
    if (!status) return;
    if (this.error) {
      status.dataset.state = "error";
      status.textContent = this.loaded
        ? `Could not refresh — showing last data (${this.error})`
        : `Could not load closures — ${this.error}`;
    } else if (this.loading) {
      status.dataset.state = "loading";
      status.textContent = this.loaded ? "Refreshing…" : "Loading PZS closures…";
    } else if (this.loaded) {
      status.dataset.state = "ready";
      const counts = this.data.features.reduce(
        (acc, feature) => {
          acc[feature.properties.status]++;
          return acc;
        },
        { closed: 0, warning: 0 } as Record<ClosureStatus, number>,
      );
      const parts: string[] = [];
      if (counts.closed) parts.push(`${counts.closed} closed`);
      if (counts.warning) parts.push(`${counts.warning} warning${counts.warning === 1 ? "" : "s"}`);
      status.textContent = parts.length ? parts.join(" · ") : "No current closures or warnings.";
    }
    if (checked) {
      checked.textContent = this.loadedAt
        ? `Live data · checked ${formatCheckedAt(this.loadedAt)}`
        : "";
    }
  }

  private applyVisibility(): void {
    if (!this.map) return;
    for (const id of CLOSURES_LAYER_IDS) {
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", this.enabled ? "visible" : "none");
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    saveClosuresEnabled(enabled);
    const show = this.card?.querySelector<HTMLInputElement>("[data-show]");
    if (show) show.checked = enabled;
    if (!enabled) this.closePopup();
    this.applyVisibility();
  }

  /** Called by the planner before ordinary map clicks: opens a closure popup and consumes the click. */
  onMapClick(e: maplibregl.MapMouseEvent): boolean {
    if (!this.map || !this.enabled) return false;
    const feature = this.map.queryRenderedFeatures(e.point, { layers: [CLOSURES_HIT_LAYER_ID] })[0];
    if (!feature) return false;
    // Rendered features carry nested properties (trails) as JSON strings; use the parsed record.
    const id = (feature.properties as { id?: unknown } | undefined)?.id;
    const props = this.data.features.find((item) => item.properties.id === id)?.properties;
    if (!props) return false;
    this.openPopup(props, [e.lngLat.lng, e.lngLat.lat]);
    return true;
  }

  private openPopup(props: ClosureProperties, lngLat: [number, number]): void {
    if (!this.map) return;
    this.popup?.remove();
    this.popup = new this.maplibre.Popup({
      closeButton: false,
      closeOnClick: false,
      focusAfterOpen: false,
      offset: 12,
      maxWidth: "300px",
      className: "elevate-popup",
    })
      .setLngLat(lngLat)
      .setDOMContent(closurePopup(props))
      .addTo(this.map);
  }

  /** Closes the closure popup; returns whether it was open. */
  closePopup(): boolean {
    const open = !!this.popup;
    this.popup?.remove();
    this.popup = undefined;
    return open;
  }

  isOpen(): boolean {
    return !!this.card && !this.card.hidden;
  }

  toggle(open = !this.isOpen()): void {
    if (!this.card || !this.container) return;
    if (open) {
      const r = this.container.getBoundingClientRect();
      this.card.style.top = `${r.top}px`;
      this.card.style.right = `${window.innerWidth - r.left + 8}px`;
    }
    if (open && !this.isOpen()) announceCardOpen(this);
    this.card.hidden = !open;
    this.button?.setAttribute("aria-expanded", String(open));
  }
}
