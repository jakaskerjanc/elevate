// Route planner: waypoint markers and the route line on the map, routing per leg with a cache,
// undo/redo, and elevations for the whole route from the DEM. Clicking a waypoint opens its
// popup (delete, straight leg); right-clicking the map opens a menu (start here, finish here).
// With only one point set, a guide line runs from it to the mouse pointer with the straight-line
// distance next to the pointer.
//
// Requests: a leg is fetched only when the plan settles (click, drag end, removal, setting
// change). Legs are cached by their ends and mode, so moving a waypoint re-routes exactly its
// two legs, and undo/redo never re-requests. A leg no longer in the plan has its request
// cancelled.
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { DemSampler } from "./elevation.ts";
import { cumulative, distance, type LngLat } from "./geo.ts";
import { icon } from "./icons.ts";
import {
  addWaypoint, clearPlan, History, insertWaypoint, legSpecs, moveWaypoint, removeWaypoint, reversePlan, setAvoidClimb, setFinish,
  setSac, setShortest, setSnap, setStart, waypointRole, type LegSpec, type Plan, type Role,
} from "./plan.ts";
import { straightRouter, type Leg, type Router } from "./router.ts";
import { ascentDescent, formatDistance, hikingTime, slopeDistances } from "./stats.ts";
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

const SOURCE = "elevate-route";
/** The guide line from a lone waypoint to the pointer. */
const GUIDE = "elevate-guide";
/** Pure blue, a solid line with a white edge. */
const ROUTE_COLOR = "#0000FF";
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
  private overlays: { close: () => boolean; click?: (e: MapMouseEvent) => boolean }[] = [];
  /** The mouse pointer over the map (not touch), and whether Shift is down. */
  private pointer?: { point: [number, number]; shift: boolean };
  private dragging = false;
  /** The guide line from a lone point to the pointer is on screen (see drawGuide). */
  private guideShown = false;
  private guideLabel: maplibregl.Marker;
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
    el.className = "elevate-hover";
    this.hover = new maplibregl.Marker({ element: el });
    const label = document.createElement("div");
    label.className = "elevate-guide-label";
    this.guideLabel = new maplibregl.Marker({ element: label, anchor: "left", offset: [16, 0] });
    this.addLayers();
    // Pointer events, not MapLibre's mousemove: a tap on a phone also sends a mousemove, which
    // would leave a guide line behind.
    const canvas = map.getCanvasContainer();
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const r = canvas.getBoundingClientRect();
      this.pointer = { point: [e.clientX - r.left, e.clientY - r.top], shift: e.shiftKey };
      this.drawGuide();
    });
    canvas.addEventListener("pointerleave", () => {
      this.pointer = undefined;
      this.drawGuide();
    });
    for (const type of ["keydown", "keyup"] as const) {
      document.addEventListener(type, (e) => {
        if (e.key !== "Shift" || !this.pointer) return;
        this.pointer.shift = type === "keydown";
        this.drawGuide();
      });
    }
    map.on("move", () => this.drawGuide());
    map.on("click", (e) => this.onClickOrDoubleClick(e));
    map.on("contextmenu", (e) => this.openMenu(e));
    map.on("movestart", () => this.closeMenu());
    document.addEventListener("keydown", (e) => e.key === "Escape" && this.closeOverlays());
    document.addEventListener("mousedown", (e) => {
      if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu();
    });
    map.on("mousemove", "elevate-route-hit", (e) => this.onRouteHover(e));
    map.on("mouseleave", "elevate-route-hit", () => {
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
  setShortest(shortest: boolean): void {
    this.commit(setShortest(this.plan, shortest));
  }
  setSac(sac: number): void {
    this.commit(setSac(this.plan, sac));
  }
  reverse(): void {
    this.commit(reversePlan(this.plan));
  }
  clear(): void {
    if (this.plan.waypoints.length) this.commit(clearPlan(this.plan));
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
  /**
   * A double click zooms the map (MapLibre's own handler), so the first click of a pair must not
   * act. Each click waits briefly; a second one close by cancels it. Costs a short delay on every
   * single click.
   */
  private pendingClick?: { timer: number; point: { x: number; y: number }; run: () => void };
  private onClickOrDoubleClick(e: MapMouseEvent): void {
    if (Date.now() < this.dragUntil) return;
    const pending = this.pendingClick;
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingClick = undefined;
      if (Math.hypot(e.point.x - pending.point.x, e.point.y - pending.point.y) < 12) return;
      pending.run(); // a different spot: that was a separate click after all
    }
    const run = () => {
      this.pendingClick = undefined;
      this.onClick(e);
    };
    this.pendingClick = { timer: window.setTimeout(run, 250), point: { x: e.point.x, y: e.point.y }, run };
  }

  private onClick(e: MapMouseEvent): void {
    if ((e.originalEvent.target as Element | null)?.closest?.(".elevate-wp, .elevate-menu, .maplibregl-popup")) return;
    // An interactive overlay (trail closures) gets first claim on the click. Its popup replaces
    // the others instead of a route point being added.
    for (const overlay of this.overlays) {
      if (!overlay.click?.(e)) continue;
      this.popup?.remove();
      this.popup = undefined;
      this.closeMenu();
      for (const other of this.overlays) if (other !== overlay) other.close();
      return;
    }
    // A click with a popup open only closes it.
    if (this.closeOverlays()) return;
    const p = e.point;
    const hit = this.map.queryRenderedFeatures([[p.x - 5, p.y - 5], [p.x + 5, p.y + 5]], { layers: ["elevate-route-hit"] })[0];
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
    this.drawGuide();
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

  /**
   * With exactly one waypoint (a start or a lone finish): a line from it to the mouse pointer, drawn like a routed leg (or
   * dotted like a straight one while Shift is down, as Shift+click would add), and the
   * straight-line distance next to the pointer. Hidden while a popup or menu is open, while the
   * point is dragged, and when the pointer is on the point itself.
   */
  private drawGuide(): void {
    const source = this.map.getSource(GUIDE) as GeoJSONSource | undefined;
    if (!source) return;
    const w = this.plan.waypoints;
    const p = this.pointer;
    const from = w.length === 1 && p && !this.dragging && !this.popup && !this.menu ? w[0].lngLat : undefined;
    const a = from && this.map.project(from);
    this.guideShown = !!(from && p && a && Math.hypot(a.x - p.point[0], a.y - p.point[1]) >= 14);
    if (!from || !p || !this.guideShown) {
      source.setData(EMPTY);
      this.guideLabel.remove();
      return;
    }
    const ll = this.map.unproject(p.point);
    const to: LngLat = [ll.lng, ll.lat];
    source.setData({
      type: "Feature",
      properties: { kind: p.shift ? "straight" : "routed" },
      geometry: { type: "LineString", coordinates: [from, to] },
    });
    this.guideLabel.getElement().textContent = formatDistance(distance(from, to));
    this.guideLabel.setLngLat(to).addTo(this.map);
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
        !leg.routed ? (leg.error ? "failed" : "straight") :leg.tags?.[i] !== undefined ? wayKind(leg.tags[i]!) : undefined,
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
      const role = waypointRole(plan, i);
      el.className = el.className.replace(/ ?elevate-wp-(start|end|via)/g, "") + ` elevate-wp-${ROLE_CLASS[role]}`;
      el.textContent = badgeText(role, i);
      el.dataset.index = String(i);
      el.title = `${waypointName(role, i)}${i > 0 && !w.snap ? " (straight line to here)" : ""} · click for options, drag to move`;
    });
  }

  private createMarker(id: string): maplibregl.Marker {
    const el = document.createElement("div");
    el.className = "elevate-wp";
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([0, 0]).addTo(this.map);
    const at = (): LngLat => [m.getLngLat().lng, m.getLngLat().lat];
    m.on("dragstart", () => {
      this.dragging = true;
      this.closeOverlays();
    });
    m.on("drag", () => this.update({ id, lngLat: at() }));
    m.on("dragend", () => {
      this.dragging = false;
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
   * Another overlay (the place search popup, trail closures) that a map click or Escape closes
   * before doing anything else. `close` returns whether it was open. A `click` handler that
   * returns true claims the map click and prevents a route point from being added.
   */
  addOverlay(close: () => boolean, click?: (e: MapMouseEvent) => boolean): void {
    this.overlays.push({ close, click });
  }

  /** Closes the waypoint popup, the map menu and other overlays; true if one was open. */
  closeOverlays(): boolean {
    let open = !!this.popup || !!this.menu;
    for (const overlay of this.overlays) open = overlay.close() || open;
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
    const role = waypointRole(this.plan, index);
    const el = document.createElement("div");
    el.className = "elevate-card elevate-pop";
    el.innerHTML = `
      <div class="elevate-pop-head">
        <span class="elevate-badge elevate-badge-${ROLE_CLASS[role]}">${badgeText(role, index)}</span>
        <b>${waypointName(role, index)}</b>
      </div>
      <div class="elevate-pop-meta"><span data-ele>… m</span> · ${w.lngLat[1].toFixed(5)}, ${w.lngLat[0].toFixed(5)}</div>
      ${index > 0 ? `<label class="elevate-switch"><input type="checkbox" data-straight ${w.snap ? "" : "checked"}><span></span>Straight line to here</label>` : ""}
      <div class="elevate-pop-actions">
        <button class="elevate-btn elevate-btn-danger" data-delete>${icon("trash", 16)}Delete point</button>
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
    this.popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 16, maxWidth: "280px", className: "elevate-popup" })
      .setLngLat(w.lngLat)
      .setDOMContent(el)
      .addTo(this.map);
    this.drawGuide();
  }

  private openMenu(e: MapMouseEvent): void {
    // With the guide line showing (one point set, the mouse elsewhere), right-click drops the
    // point instead: a quick way out of starting a route. Ctrl+Z brings it back.
    if (this.guideShown && !(e.originalEvent.target as Element | null)?.closest?.(".elevate-wp")) {
      e.preventDefault();
      this.closeOverlays();
      this.clear();
      return;
    }
    this.closeOverlays();
    if ((e.originalEvent.target as Element | null)?.closest?.(".elevate-wp")) return;
    e.preventDefault();
    const lngLat: LngLat = [e.lngLat.lng, e.lngLat.lat];
    const menu = document.createElement("div");
    menu.className = "elevate-card elevate-menu";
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
    this.drawGuide();
  }

  private closeMenu(): void {
    this.menu?.remove();
    this.menu = undefined;
    this.drawGuide();
  }

  private addLayers(): void {
    const map = this.map;
    map.addSource(SOURCE, { type: "geojson", data: EMPTY });
    map.addSource(GUIDE, { type: "geojson", data: EMPTY });
    // Above roads and hiking routes, below every label (the first symbol layer).
    const before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    addLineLayers(map, SOURCE, before);
    addLineLayers(map, GUIDE, before);
    // Wide invisible line for hover and click-to-insert.
    map.addLayer({
      id: "elevate-route-hit",
      type: "line",
      source: SOURCE,
      paint: { "line-color": "#000000", "line-width": 14, "line-opacity": 0 },
    }, before);
  }
}

/**
 * The route's look, for the route ("elevate-route") and the guide line ("elevate-guide"): layers
 * `<source>-edge`, `<source>`, `<source>-dashed-edge` and `<source>-dashed`.
 */
function addLineLayers(map: maplibregl.Map, source: string, before: string | undefined): void {
  const kind = (...k: string[]) => ["in", ["get", "kind"], ["literal", k]] as maplibregl.FilterSpecification;
  // Routed legs are a solid line; straight legs, failed (red) and pending (grey) ones are dots.
  // Each has a thin white edge: a wider white line underneath, for dots with the same pattern.
  // Dash lengths are in line widths, so both lines have fixed widths and the white pattern is
  // scaled by their ratio to stay aligned.
  const W = 5;
  const EDGE = 8;
  const fit = (pattern: number[]) => pattern.map((v) => (v * W) / EDGE);
  const DOT = [0.01, 2];
  map.addLayer({
    id: `${source}-edge`,
    type: "line",
    source,
    filter: kind("routed"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#FFFFFF", "line-width": EDGE, "line-opacity": 0.85 },
  }, before);
  map.addLayer({
    id: source,
    type: "line",
    source,
    filter: kind("routed"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": ROUTE_COLOR, "line-width": W },
  }, before);
  map.addLayer({
    id: `${source}-dashed-edge`,
    type: "line",
    source,
    filter: kind("straight", "failed", "pending"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#FFFFFF", "line-width": EDGE, "line-dasharray": fit(DOT) },
  }, before);
  map.addLayer({
    id: `${source}-dashed`,
    type: "line",
    source,
    filter: kind("straight", "failed", "pending"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": ["match", ["get", "kind"], "failed", "#D32F2F", "pending", "#888888", ROUTE_COLOR],
      "line-width": W,
      // Round caps turn near-zero dashes into dots.
      "line-dasharray": DOT,
    },
  }, before);
}

const ROLE_CLASS: Record<Role, string> = { start: "start", finish: "end", via: "via" };
const waypointName = (role: Role, i: number) => (role === "start" ? "Start" : role === "finish" ? "Finish" : `Waypoint ${i}`);
const badgeText = (role: Role, i: number) => (role === "start" ? "A" : role === "finish" ? "B" : String(i));
