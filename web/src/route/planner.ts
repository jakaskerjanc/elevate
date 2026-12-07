// Route planner: waypoint markers and the route line on the map, routing per leg with a cache,
// undo/redo, and elevations for the whole route from the DEM. Clicking a waypoint opens its
// popup (delete, straight leg); right-clicking the map opens a menu (start here, finish here).
//
// Requests: a leg is fetched only when the plan settles (click, drag end, removal, setting
// change). Legs are cached by their ends and mode, so moving a waypoint re-routes exactly its
// two legs, and undo/redo never re-requests. A leg no longer in the plan has its request
// cancelled.
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { DemSampler } from "./elevation.ts";
import { cumulative, type LngLat } from "./geo.ts";
import { icon } from "./icons.ts";
import {
  addWaypoint, History, insertWaypoint, legSpecs, moveWaypoint, removeWaypoint, reversePlan, setAvoidClimb, setFinish,
  setSac, setSnap, setStart, type LegSpec, type Plan,
} from "./plan.ts";
import { straightRouter, type Leg, type Router } from "./router.ts";
import { ascentDescent, hikingTime, slopeDistances } from "./stats.ts";
import { wayKind, type WayKind } from "./waytype.ts";

export interface RouteSummary {
  /** The whole route, [lng, lat, ele?]. */
  coords: number[][];
  /** Distance from the start to each point, metres. */
  dist: number[];
  distance: number;
  ascent: number;
  descent: number;
  time: number;
  /** Distance going uphill / downhill (slopes of 2 % or more), metres. */
  up: number;
  down: number;
  /** Kind of way of the segment ending at each point (index 0 unused). */
  kinds: (WayKind | undefined)[];
  /** Metres per kind of way. */
  byKind: Partial<Record<WayKind, number>>;
  /** Legs still being routed. */
  pending: number;
  /** Legs drawn as straight lines because routing failed, with the reasons. */
  failed: string[];
}

interface LegState {
  leg: Leg;
  /** DEM elevation per coordinate (engine elevation where the DEM has none). */
  ele?: (number | undefined)[];
}

const SOURCE = "potka-route";
/** Purple: no trail, road or area on the map has this colour. */
const ROUTE_COLOR = "#B000D6";
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

export class Planner extends EventTarget {
  readonly history: History;
  /** Routing requests started (the end-to-end check reads it). */
  requests = 0;
  private legs = new Map<string, LegState>();
  private inflight = new Map<string, AbortController>();
  private markers = new Map<string, maplibregl.Marker>();
  private hover: maplibregl.Marker;
  private dragUntil = 0;
  private popup?: maplibregl.Popup;
  private menu?: HTMLElement;
  private overlays: (() => boolean)[] = [];
  private summaryCache?: RouteSummary;
  private readonly map: maplibregl.Map;
  private readonly router: Router;
  private readonly dem: DemSampler;

  constructor(map: maplibregl.Map, router: Router, dem: DemSampler, initial: Plan) {
    super();
    this.map = map;
    this.router = router;
    this.dem = dem;
    this.history = new History(initial);
    const el = document.createElement("div");
    el.className = "potka-hover";
    this.hover = new maplibregl.Marker({ element: el });
    this.addLayers();
    map.on("click", (e) => this.onClick(e));
    map.on("contextmenu", (e) => this.openMenu(e));
    map.on("movestart", () => this.closeMenu());
    document.addEventListener("keydown", (e) => e.key === "Escape" && this.closeOverlays());
    document.addEventListener("mousedown", (e) => {
      if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu();
    });
    map.on("mousemove", "potka-route-hit", (e) => this.onRouteHover(e));
    map.on("mouseleave", "potka-route-hit", () => {
      map.getCanvas().style.cursor = "";
      this.dispatchEvent(new CustomEvent("hover", { detail: null }));
    });
    this.update();
  }

  get plan(): Plan {
    return this.history.present;
  }

  // ------------------------------------------------------------------ edits
  commit(next: Plan): void {
    // Legs that fell back to a straight line are retried on the next edit (not in a loop, and
    // not on undo/redo, which must not send requests).
    for (const [key, state] of this.legs) if (state.leg.error) this.legs.delete(key);
    this.history.push(next);
    this.update();
  }
  undo(): void {
    if (this.history.undo()) this.update();
  }
  redo(): void {
    if (this.history.redo()) this.update();
  }
  setAvoidClimb(avoid: boolean): void {
    this.commit(setAvoidClimb(this.plan, avoid));
  }
  setSac(sac: number): void {
    this.commit(setSac(this.plan, sac));
  }
  reverse(): void {
    this.commit(reversePlan(this.plan));
  }
  clear(): void {
    if (this.plan.waypoints.length) this.commit({ ...this.plan, waypoints: [] });
  }

  /** Shows a point of the route (from the profile chart) on the map; undefined hides it. */
  showPoint(lngLat: LngLat | undefined): void {
    if (lngLat) this.hover.setLngLat(lngLat).addTo(this.map);
    else this.hover.remove();
  }

  summary(): RouteSummary | undefined {
    return this.summaryCache;
  }

  // ------------------------------------------------------------------ map events
  private onClick(e: MapMouseEvent): void {
    if (Date.now() < this.dragUntil) return;
    if ((e.originalEvent.target as Element | null)?.closest?.(".potka-wp, .potka-menu, .maplibregl-popup")) return;
    // A click with a popup open only closes it.
    if (this.closeOverlays()) return;
    const p = e.point;
    const hit = this.map.queryRenderedFeatures([[p.x - 5, p.y - 5], [p.x + 5, p.y + 5]], { layers: ["potka-route-hit"] })[0];
    const lngLat: LngLat = [e.lngLat.lng, e.lngLat.lat];
    if (hit) this.commit(insertWaypoint(this.plan, Number(hit.properties.leg) + 1, lngLat));
    else this.commit(addWaypoint(this.plan, lngLat, !e.originalEvent.shiftKey));
  }

  private onRouteHover(e: MapMouseEvent): void {
    this.map.getCanvas().style.cursor = "copy";
    const s = this.summaryCache;
    if (!s) return;
    // Nearest route point in screen space.
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < s.coords.length; i++) {
      const q = this.map.project(s.coords[i] as LngLat);
      const d = (q.x - e.point.x) ** 2 + (q.y - e.point.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    this.dispatchEvent(new CustomEvent("hover", { detail: best >= 0 ? s.dist[best] : null }));
  }

  // ------------------------------------------------------------------ state → requests and drawing
  private update(preview?: { id: string; lngLat: LngLat }): void {
    const plan = preview ? moveWaypoint(this.plan, preview.id, preview.lngLat) : this.plan;
    const specs = legSpecs(plan);
    if (!preview) {
      const wanted = new Set(specs.map((s) => s.key));
      for (const [key, ctrl] of this.inflight) {
        if (!wanted.has(key)) {
          ctrl.abort();
          this.inflight.delete(key);
        }
      }
      for (const spec of specs) if (!this.legs.has(spec.key) && !this.inflight.has(spec.key)) this.fetchLeg(spec);
      this.syncMarkers(plan);
    }
    this.draw(specs);
    this.summaryCache = this.summarize(specs);
    this.dispatchEvent(new Event("change"));
  }

  private async fetchLeg(spec: LegSpec): Promise<void> {
    const ctrl = new AbortController();
    this.inflight.set(spec.key, ctrl);
    try {
      let leg: Leg;
      if (spec.mode === "straight") {
        leg = await straightRouter(spec.from, spec.to, { profile: "straight" });
      } else {
        this.requests++;
        leg = await this.router(spec.from, spec.to, { profile: spec.mode, params: spec.params, signal: ctrl.signal });
      }
      const sampled = await this.dem.sample(leg.coords);
      if (ctrl.signal.aborted) return;
      const ele = sampled.map((e, i) => e ?? leg.coords[i][2]);
      this.legs.set(spec.key, { leg, ele });
      if (this.legs.size > 1000) this.legs.delete(this.legs.keys().next().value!);
    } catch (e) {
      if (!ctrl.signal.aborted) console.error("routing failed", e);
      return;
    } finally {
      if (this.inflight.get(spec.key) === ctrl) this.inflight.delete(spec.key);
    }
    this.update();
  }

  private draw(specs: LegSpec[]): void {
    const features: Feature[] = specs.map((spec, i) => {
      const state = this.legs.get(spec.key);
      const kind = !state ? "pending" : state.leg.error ? "failed" : state.leg.routed ? "routed" : "straight";
      const coords = state ? state.leg.coords.map((c) => [c[0], c[1]]) : [spec.from, spec.to];
      return { type: "Feature", properties: { leg: i, kind }, geometry: { type: "LineString", coordinates: coords } };
    });
    (this.map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
  }

  private summarize(specs: LegSpec[]): RouteSummary | undefined {
    if (!specs.length) return undefined;
    const coords: number[][] = [];
    const kinds: (WayKind | undefined)[] = [];
    let pending = 0;
    const failed: string[] = [];
    for (const spec of specs) {
      const state = this.legs.get(spec.key);
      if (!state) {
        pending++;
        continue;
      }
      if (state.leg.error) failed.push(state.leg.error);
      const legCoords = state.leg.coords.map((c, i) => {
        const e = state.ele?.[i];
        return e === undefined ? [c[0], c[1]] : [c[0], c[1], e];
      });
      const leg = state.leg;
      const legKinds = leg.coords.map((_, i): WayKind | undefined =>
        !leg.routed ? "straight" : leg.tags?.[i] !== undefined ? wayKind(leg.tags[i]!) : undefined,
      );
      if (coords.length) {
        coords.push(...legCoords.slice(1));
        kinds.push(...legKinds.slice(1));
      } else {
        coords.push(...legCoords);
        kinds.push(undefined, ...legKinds.slice(1));
      }
    }
    const dist = cumulative(coords);
    const distance = dist.at(-1) ?? 0;
    const ele = coords.map((c) => c[2]);
    const { ascent, descent } = ascentDescent(ele.filter((e): e is number => e !== undefined));
    const { up, down } = slopeDistances(dist, ele);
    const byKind: Partial<Record<WayKind, number>> = {};
    for (let i = 1; i < coords.length; i++) {
      const k = kinds[i];
      if (k) byKind[k] = (byKind[k] ?? 0) + dist[i] - dist[i - 1];
    }
    return {
      coords, dist, distance, ascent, descent, time: hikingTime(distance, ascent, descent), up, down, kinds, byKind, pending, failed,
    };
  }

  // ------------------------------------------------------------------ markers
  private syncMarkers(plan: Plan): void {
    const ids = new Set(plan.waypoints.map((w) => w.id));
    for (const [id, m] of this.markers) {
      if (!ids.has(id)) {
        m.remove();
        this.markers.delete(id);
      }
    }
    plan.waypoints.forEach((w, i) => {
      let m = this.markers.get(w.id);
      if (!m) {
        m = this.createMarker(w.id);
        this.markers.set(w.id, m);
      }
      m.setLngLat(w.lngLat);
      const el = m.getElement();
      const last = i === plan.waypoints.length - 1;
      el.className = el.className.replace(/ ?potka-wp-(start|end|via)/g, "") + (i === 0 ? " potka-wp-start" : last ? " potka-wp-end" : " potka-wp-via");
      el.textContent = i === 0 ? "A" : last ? "B" : String(i);
      el.dataset.index = String(i);
      el.title = `${waypointName(i, plan.waypoints.length)}${w.snap ? "" : " (straight line to here)"} · click for options, drag to move`;
    });
  }

  private createMarker(id: string): maplibregl.Marker {
    const el = document.createElement("div");
    el.className = "potka-wp";
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([0, 0]).addTo(this.map);
    const at = (): LngLat => [m.getLngLat().lng, m.getLngLat().lat];
    m.on("dragstart", () => this.closeOverlays());
    m.on("drag", () => this.update({ id, lngLat: at() }));
    m.on("dragend", () => {
      this.dragUntil = Date.now() + 100;
      this.commit(moveWaypoint(this.plan, id, at()));
    });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (Date.now() >= this.dragUntil) this.openPopup(id);
    });
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.openPopup(id);
    });
    return m;
  }

  // ------------------------------------------------------------------ waypoint popup, map menu
  /**
   * Another overlay (the place search popup) that a map click or Escape closes before doing
   * anything else. `close` returns whether it was open.
   */
  addOverlay(close: () => boolean): void {
    this.overlays.push(close);
  }

  /** Closes the waypoint popup, the map menu and other overlays; true if one was open. */
  closeOverlays(): boolean {
    let open = !!this.popup || !!this.menu;
    for (const close of this.overlays) open = close() || open;
    this.popup?.remove();
    this.popup = undefined;
    this.closeMenu();
    return open;
  }

  private openPopup(id: string): void {
    this.closeOverlays();
    const index = this.plan.waypoints.findIndex((w) => w.id === id);
    if (index < 0) return;
    const w = this.plan.waypoints[index];
    const n = this.plan.waypoints.length;
    const el = document.createElement("div");
    el.className = "potka-card potka-pop";
    el.innerHTML = `
      <div class="potka-pop-head">
        <span class="potka-badge ${badgeClass(index, n)}">${badgeText(index, n)}</span>
        <b>${waypointName(index, n)}</b>
      </div>
      <div class="potka-pop-meta"><span data-ele>… m</span> · ${w.lngLat[1].toFixed(5)}, ${w.lngLat[0].toFixed(5)}</div>
      ${index > 0 ? `<label class="potka-switch"><input type="checkbox" data-straight ${w.snap ? "" : "checked"}><span></span>Straight line to here</label>` : ""}
      <div class="potka-pop-actions">
        <button class="potka-btn potka-btn-danger" data-delete>${icon("trash", 16)}Delete point</button>
      </div>`;
    el.querySelector("[data-delete]")!.addEventListener("click", () => {
      this.closeOverlays();
      this.commit(removeWaypoint(this.plan, id));
    });
    el.querySelector<HTMLInputElement>("[data-straight]")?.addEventListener("change", (e) => {
      this.commit(setSnap(this.plan, id, !(e.target as HTMLInputElement).checked));
    });
    this.dem.sample([w.lngLat]).then(([e]) => {
      el.querySelector("[data-ele]")!.textContent = e === undefined ? "– m" : `${Math.round(e)} m`;
    });
    this.popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 16, maxWidth: "280px", className: "potka-popup" })
      .setLngLat(w.lngLat)
      .setDOMContent(el)
      .addTo(this.map);
  }

  private openMenu(e: MapMouseEvent): void {
    this.closeOverlays();
    if ((e.originalEvent.target as Element | null)?.closest?.(".potka-wp")) return;
    e.preventDefault();
    const lngLat: LngLat = [e.lngLat.lng, e.lngLat.lat];
    const menu = document.createElement("div");
    menu.className = "potka-card potka-menu";
    menu.innerHTML = `
      <button data-act="start">${icon("start", 16)}Start here</button>
      <button data-act="finish">${icon("finish", 16)}Finish here</button>`;
    menu.addEventListener("click", (ev) => {
      const act = (ev.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
      if (!act) return;
      this.closeMenu();
      this.commit(act === "start" ? setStart(this.plan, lngLat) : setFinish(this.plan, lngLat));
    });
    menu.addEventListener("contextmenu", (ev) => ev.preventDefault());
    const container = this.map.getContainer();
    container.append(menu);
    // Keep the menu inside the map.
    const x = Math.min(e.point.x, container.clientWidth - menu.offsetWidth - 8);
    const y = Math.min(e.point.y, container.clientHeight - menu.offsetHeight - 8);
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    this.menu = menu;
  }

  private closeMenu(): void {
    this.menu?.remove();
    this.menu = undefined;
  }

  private addLayers(): void {
    const map = this.map;
    map.addSource(SOURCE, { type: "geojson", data: EMPTY });
    // Above roads and hiking routes, below every label (the first symbol layer).
    const before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    const kind = (...k: string[]) => ["in", ["get", "kind"], ["literal", k]] as maplibregl.FilterSpecification;
    // Dashed, so the colour of the trail underneath (T1 orange, T2 blue, ...) shows through the
    // gaps. Each dash and dot has a thin white edge: a wider white line with the same pattern
    // underneath. Dash lengths are in line widths, so both lines have fixed widths and the white
    // pattern is scaled by their ratio to stay aligned. Routed legs are dashes; straight legs,
    // failed (red) and pending (grey) ones are dots.
    const W = 5;
    const EDGE = 8;
    const fit = (pattern: number[]) => pattern.map((v) => (v * W) / EDGE);
    const DASH = [2.2, 1.6];
    const DOT = [0.01, 2];
    map.addLayer({
      id: "potka-route-edge",
      type: "line",
      source: SOURCE,
      filter: kind("routed"),
      layout: { "line-join": "round", "line-cap": "butt" },
      paint: { "line-color": "#FFFFFF", "line-width": EDGE, "line-dasharray": fit(DASH) },
    }, before);
    map.addLayer({
      id: "potka-route",
      type: "line",
      source: SOURCE,
      filter: kind("routed"),
      layout: { "line-join": "round", "line-cap": "butt" },
      paint: { "line-color": ROUTE_COLOR, "line-width": W, "line-dasharray": DASH },
    }, before);
    map.addLayer({
      id: "potka-route-dashed-edge",
      type: "line",
      source: SOURCE,
      filter: kind("straight", "failed", "pending"),
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#FFFFFF", "line-width": EDGE, "line-dasharray": fit(DOT) },
    }, before);
    map.addLayer({
      id: "potka-route-dashed",
      type: "line",
      source: SOURCE,
      filter: kind("straight", "failed", "pending"),
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["match", ["get", "kind"], "failed", "#D32F2F", "pending", "#888888", ROUTE_COLOR],
        "line-width": W,
        // Round caps turn near-zero dashes into dots.
        "line-dasharray": DOT,
      },
    }, before);
    // Wide invisible line for hover and click-to-insert.
    map.addLayer({
      id: "potka-route-hit",
      type: "line",
      source: SOURCE,
      paint: { "line-color": "#000000", "line-width": 14, "line-opacity": 0 },
    }, before);
  }
}

const waypointName = (i: number, n: number) => (i === 0 ? "Start" : i === n - 1 ? "Finish" : `Waypoint ${i}`);
const badgeText = (i: number, n: number) => (i === 0 ? "A" : i === n - 1 ? "B" : String(i));
const badgeClass = (i: number, n: number) => (i === 0 ? "potka-badge-start" : i === n - 1 ? "potka-badge-end" : "potka-badge-via");
