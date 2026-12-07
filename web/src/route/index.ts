// Route planner UI: the side panel (difficulty, six totals, elevation chart coloured by the kind
// of way, undo/redo, GPX), an imported-GPX overlay, and the plan kept in the URL hash and
// localStorage.
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import type { Dem } from "../dem.ts";
import { DemSampler, demTileSource } from "./elevation.ts";
import { cumulative, simplifyTo, type LngLat } from "./geo.ts";
import { parseGpx, toGpx, type GpxTrack } from "./gpx.ts";
import { icon, type IconName } from "./icons.ts";
import { BROUTER_PROFILE, emptyPlan, planFromParams, planFromPoints, planToParams, type Plan } from "./plan.ts";
import { Planner, type RouteSummary } from "./planner.ts";
import { ProfileChart } from "./profile.ts";
import { BottomSheet, PHONE } from "./sheet.ts";
import elevateProfile from "./elevate.brf?raw";
import { brouterRouter, BROUTER_URL, limitConcurrency, routingWarning, withFallback } from "./router.ts";
import { ascentDescent, formatDistance, formatDuration, hikingTime, slopeDistances } from "./stats.ts";
import { WAY_KINDS, type WayKind } from "./waytype.ts";

const STORAGE_KEY = "elevate:route";
/** The key from before the rename; read once so a saved route survives it. */
const LEGACY_STORAGE_KEY = "potka:route";
const ROUTE_PARAMS = ["r", "p", "d", "c", "l", "s", "f"];

/**
 * `?brouter=<url>` points the planner at another BRouter server (a local one, or a test).
 * `hadView`: the page was opened with a map position in its URL (`#map=`).
 */
export function setupRoutePlanner(map: maplibregl.Map, demArchive: Dem, hadView = false): Planner {
  const base = routerBase(new URLSearchParams(location.search).get("brouter"));
  // BRouter is a volunteer server: at most 2 requests at a time.
  const router = limitConcurrency(withFallback(brouterRouter(base, undefined, { [BROUTER_PROFILE]: elevateProfile })), 2);
  const dem = new DemSampler(demTileSource(demArchive));
  const planner = new Planner(map, router, dem, loadPlan());
  const chart = new ProfileChart();
  const imported = new ImportedTrack(map, dem);
  const panel = buildPanel(planner, imported, chart);
  document.body.append(panel.element);
  const sheet = new BottomSheet(panel.element);
  panel.onSettings(() => {
    sheet.show(sheet.stop === "full" ? "half" : "full");
    if (sheet.stop === "full") panel.element.querySelector("[data-difficulty]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  // Phone: undo floats over the map, just above the sheet, where the thumb is.
  const undo = document.createElement("button");
  undo.className = "elevate-card elevate-fab";
  undo.title = "Undo";
  undo.setAttribute("aria-label", "Undo");
  undo.innerHTML = icon("undo", 22);
  undo.addEventListener("click", () => planner.undo());
  document.body.append(undo);

  // The panel shows the planned route, or the imported track when there is no route.
  const shown = () => (planner.summary()?.coords.length ? planner.summary() : imported.summary);
  const refresh = () => {
    const s = shown();
    panel.update(s);
    chart.setData(s && { dist: s.dist, ele: s.coords.map((c) => c[2]), kinds: s.kinds.length ? s.kinds : undefined });
    undo.hidden = !planner.history.canUndo;
    sheet.layout();
    savePlan(planner.plan);
  };
  planner.addEventListener("change", refresh);
  imported.addEventListener("change", refresh);
  refresh();
  showPlan(map, planner.plan, hadView);

  // Chart ↔ map. The "hover" events carry a distance, or null when the pointer has left (a
  // CustomEvent turns detail: undefined into null).
  chart.addEventListener("hover", (e) => {
    const d = (e as CustomEvent<number | null>).detail;
    const s = shown();
    planner.showPoint(d === null || !s ? undefined : (s.coords[chart.indexAt(d)].slice(0, 2) as LngLat));
  });
  planner.addEventListener("hover", (e) => chart.highlight((e as CustomEvent<number | null>).detail ?? undefined));

  document.addEventListener("keydown", (e) => {
    // Text fields keep their own undo; checkboxes and buttons do not.
    if ((e.target as Element).closest("textarea, select, input:not([type=checkbox]):not([type=file])")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) planner.redo();
      else planner.undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      planner.redo();
    }
  });
  return planner;
}

// ---------------------------------------------------------------- persistence
/**
 * `?brouter=` may only point at a BRouter on this machine (a local server, or the test's dead
 * port) or at brouter.de: a link must not be able to send someone's route points to a server of
 * the link author's choosing.
 */
function routerBase(param: string | null): string {
  if (!param) return BROUTER_URL;
  try {
    const host = new URL(param).hostname;
    if (["localhost", "127.0.0.1", "[::1]", "brouter.de"].includes(host)) return param;
  } catch {
    // not a URL
  }
  console.warn(`Ignoring ?brouter=${param}: only localhost or brouter.de are allowed`);
  return BROUTER_URL;
}

/**
 * Opening a route: zoom to its waypoints, unless the URL's own map position already shows part
 * of it (a reload keeps a zoomed-in view). The panel covers the left (or, on a phone, the
 * bottom; the place search the top).
 */
function showPlan(map: maplibregl.Map, plan: Plan, hadView: boolean): void {
  const pts = plan.waypoints.map((w) => w.lngLat);
  if (!pts.length) return;
  const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
  const view = map.getBounds();
  if (hadView && pts.some((p) => view.contains(p))) return;
  // On a phone the sheet is at its peek: keep the route above it.
  const sheetTop = document.querySelector(".elevate-panel:not(.elevate-info)")?.getBoundingClientRect().top ?? window.innerHeight;
  const padding = PHONE.matches
    ? { top: 70, right: 60, bottom: Math.round(window.innerHeight - sheetTop) + 30, left: 20 }
    : { top: 50, right: 70, bottom: 50, left: 380 };
  map.fitBounds(bounds, { padding, maxZoom: 15, animate: false });
}

function loadPlan(): Plan {
  const fromHash = planFromParams(new URLSearchParams(location.hash.slice(1)));
  if (fromHash) return fromHash;
  try {
    return planFromParams(new URLSearchParams(localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY) ?? "")) ?? emptyPlan();
  } catch {
    return emptyPlan();
  }
}

/** Writes r/p/s into the hash next to MapLibre's `map=` parameter, and into localStorage. */
function savePlan(plan: Plan): void {
  const params = new URLSearchParams(location.hash.slice(1));
  for (const k of ROUTE_PARAMS) params.delete(k);
  const own = planToParams(plan);
  for (const [k, v] of Object.entries(own)) params.set(k, v);
  // Same format MapLibre writes (it decodes its own parameter the same way).
  const hash = decodeURIComponent(params.toString()).replace(/=&/g, "&").replace(/=$/, "");
  history.replaceState(history.state, "", location.href.replace(/(#.*)?$/, hash ? `#${hash}` : ""));
  try {
    localStorage.setItem(STORAGE_KEY, new URLSearchParams(own).toString());
  } catch {
    // Storage full or disabled: the URL still holds the plan.
  }
}

// ---------------------------------------------------------------- imported GPX
class ImportedTrack extends EventTarget {
  summary?: RouteSummary;
  name?: string;
  track?: GpxTrack;
  private readonly map: maplibregl.Map;
  private readonly dem: DemSampler;

  constructor(map: maplibregl.Map, dem: DemSampler) {
    super();
    this.map = map;
    this.dem = dem;
    map.addSource("elevate-import", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    map.addLayer({
      id: "elevate-import",
      type: "line",
      source: "elevate-import",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#B000D6", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.5, 16, 5], "line-opacity": 0.75 },
    }, before);
  }

  async load(text: string, fileName: string): Promise<void> {
    const gpx = parseGpx(text);
    if (!gpx.tracks.length) throw new Error("the file has no track or route");
    // Several tracks or segments are joined in file order.
    const coords = gpx.tracks.flatMap((t) => t.coords);
    // DEM elevations, as for planned routes; the file's own where the DEM has none.
    const sampled = await this.dem.sample(coords);
    const withEle = coords.map((c, i) => (sampled[i] ?? c[2]) === undefined ? [c[0], c[1]] : [c[0], c[1], sampled[i] ?? c[2]]);
    const dist = cumulative(withEle);
    const { ascent, descent } = ascentDescent(withEle.flatMap((c) => (c[2] === undefined ? [] : [c[2]])));
    const distance = dist.at(-1) ?? 0;
    this.name = gpx.name ?? fileName.replace(/\.gpx$/i, "");
    this.track = { name: this.name, coords: withEle };
    const { up, down } = slopeDistances(dist, withEle.map((c) => c[2]));
    this.summary = {
      coords: withEle, dist, distance, ascent, descent, time: hikingTime(distance, ascent, descent), up, down,
      kinds: [], byKind: {}, pending: 0, failed: [],
    };
    (this.map.getSource("elevate-import") as GeoJSONSource).setData({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: withEle.map((c) => [c[0], c[1]]) },
    });
    const bounds = withEle.reduce((b, c) => b.extend([c[0], c[1]]), new maplibregl.LngLatBounds());
    this.map.fitBounds(bounds, { padding: 80, maxZoom: 15, duration: 0 });
    this.dispatchEvent(new Event("change"));
  }

  clear(): void {
    this.summary = this.track = this.name = undefined;
    (this.map.getSource("elevate-import") as GeoJSONSource).setData({ type: "FeatureCollection", features: [] });
    this.dispatchEvent(new Event("change"));
  }
}

// ---------------------------------------------------------------- panel
/** SAC grades: name and the colour the map draws such trails in (T4 and up are black). */
const GRADES = [
  { name: "hiking", color: WAY_KINDS.t1.color },
  { name: "mountain hiking", color: WAY_KINDS.t2.color },
  { name: "demanding mountain hiking", color: WAY_KINDS.t3.color },
  { name: "alpine hiking", color: WAY_KINDS.t4.color },
  { name: "demanding alpine hiking", color: WAY_KINDS.t5.color },
  { name: "difficult alpine hiking", color: WAY_KINDS.t6.color },
];

/**
 * The totals. The first four are the strip a phone always shows; the last two come with the rest
 * of the panel. Values are HTML: the unit in its own span (smaller on a phone), and the walking
 * time also as "6:26 h", short enough for the strip.
 */
const STATS: { key: string; label: string; icon: IconName; value: (s: RouteSummary) => string }[] = [
  { key: "distance", label: "Distance", icon: "distance", value: (s) => withUnit(formatDistance(s.distance)) },
  { key: "time", label: "Walking time", icon: "time", value: (s) => `<span class="elevate-long">${formatDuration(s.time)}</span><span class="elevate-short">${clock(s.time)}<span class="elevate-unit"> h</span></span>` },
  { key: "gain", label: "Elevation gain", icon: "gain", value: (s) => withUnit(`${Math.round(s.ascent)} m`) },
  { key: "loss", label: "Elevation loss", icon: "loss", value: (s) => withUnit(`${Math.round(s.descent)} m`) },
  { key: "up", label: "Uphill distance", icon: "uphill", value: (s) => withUnit(formatDistance(s.up)) },
  { key: "down", label: "Downhill distance", icon: "downhill", value: (s) => withUnit(formatDistance(s.down)) },
];
/** "12.0 km" → "12.0<span> km</span>" */
const withUnit = (v: string) => v.replace(/ (\S+)$/, '<span class="elevate-unit"> $1</span>');
/** Walking time as "6:26". */
const clock = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};
const statHtml = (s: (typeof STATS)[number]) =>
  `<div class="elevate-stat">${icon(s.icon, 22)}<div><small>${s.label}</small><b data-stat="${s.key}" title="${s.label}">–</b></div></div>`;

const iconButton = (act: string, name: IconName, title: string) =>
  `<button class="elevate-icon-btn" data-act="${act}" title="${title}" aria-label="${title}">${icon(name)}</button>`;

function buildPanel(planner: Planner, imported: ImportedTrack, chart: ProfileChart) {
  const element = document.createElement("aside");
  element.className = "elevate-card elevate-panel";
  element.innerHTML = `
    <div class="elevate-grip" data-grip data-stop="peek" role="button" tabindex="0" aria-expanded="false" aria-label="Show route details"></div>
    <p class="elevate-hint" data-stop="peek">${icon("route", 20)}<span data-hint-text></span></p>
    <header class="elevate-panel-head" data-stop="half">
      <h1>${icon("route", 20)}Route</h1>
      <button class="elevate-grade-chip" data-act="settings" title="Difficulty limit and routing options"><i data-chip-color></i><span data-chip-text></span></button>
      <div class="elevate-toolbar">
        ${iconButton("undo", "undo", "Undo (Ctrl+Z)")}
        ${iconButton("redo", "redo", "Redo (Ctrl+Shift+Z)")}
        ${iconButton("reverse", "reverse", "Reverse direction")}
        ${iconButton("clear", "trash", "Remove all points")}
        <span class="elevate-sep"></span>
        ${iconButton("export", "download", "Export GPX")}
        <label class="elevate-icon-btn" title="Import GPX (shown on the map)" aria-label="Import GPX">${icon("upload")}<input type="file" accept=".gpx,application/gpx+xml" hidden></label>
      </div>
    </header>
    <div class="elevate-difficulty" data-difficulty>
      <div class="elevate-field-head"><span>Difficulty limit</span><small data-grade-name></small></div>
      <div class="elevate-seg" role="group" aria-label="Hardest trail grade the route may use">${GRADES.map((g, i) => `
        <button data-sac="${i + 1}" style="--grade:${g.color}" title="Up to T${i + 1}, ${g.name}">T${i + 1}</button>`).join("")}
      </div>
      <div class="elevate-switches">
        <label class="elevate-switch" title="Prefer a longer way when it saves enough metres up and down"><input type="checkbox" data-avoid-climb><span></span>Reduce climbing</label>
        <label class="elevate-switch" title="Shortest way on any trail, whatever its grade or climbing"><input type="checkbox" data-shortest><span></span>Shortest</label>
      </div>
    </div>
    <div class="elevate-stats elevate-stats-main" data-stop="peek">${STATS.slice(0, 4).map(statHtml).join("")}</div>
    <div class="elevate-stats elevate-stats-more">${STATS.slice(4).map(statHtml).join("")}</div>
    <div class="elevate-busy" data-busy hidden><span class="elevate-spinner"></span>Routing…</div>
    <section class="elevate-chart" data-chart data-stop="half" hidden></section>
    <div class="elevate-legend" data-legend data-stop="half" hidden></div>
    <div class="elevate-alert" data-warn data-stop="peek" role="status" hidden>${icon("warning", 16)}<p><b data-warn-title></b> <span data-warn-detail></span></p></div>
    <div class="elevate-import" data-import data-stop="half" hidden>
      <i class="elevate-import-swatch" aria-hidden="true"></i>
      <div><small>Imported track</small><b data-import-name></b></div>
      <button class="elevate-btn" data-act="to-route" title="Simplify the track to about 20 points and route between them">Use as route</button>
      ${iconButton("close-import", "close", "Remove the imported track")}
    </div>`;
  const $ = <T extends Element = HTMLElement>(sel: string) => element.querySelector<T>(sel)!;
  $("[data-chart]").append(chart.element);

  const avoidClimb = $<HTMLInputElement>("[data-avoid-climb]");
  avoidClimb.addEventListener("change", () => planner.setAvoidClimb(avoidClimb.checked));
  const shortest = $<HTMLInputElement>("[data-shortest]");
  shortest.addEventListener("change", () => planner.setShortest(shortest.checked));
  const file = $<HTMLInputElement>("input[type=file]");
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    if (!f) return;
    try {
      await imported.load(await f.text(), f.name);
    } catch (e) {
      alert(`Could not open ${f.name}: ${e instanceof Error ? e.message : e}.`);
    }
  });
  let onSettings = () => {};
  element.addEventListener("click", (e) => {
    const act = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
    const grade = (e.target as Element).closest<HTMLElement>("[data-sac]")?.dataset.sac;
    if (grade && !planner.plan.shortest && Number(grade) !== planner.plan.sac) planner.setSac(Number(grade));
    if (act === "undo") planner.undo();
    else if (act === "redo") planner.redo();
    else if (act === "reverse") planner.reverse();
    else if (act === "clear") planner.clear();
    else if (act === "export") exportGpx(planner);
    else if (act === "close-import") imported.clear();
    else if (act === "settings") onSettings();
    else if (act === "to-route" && imported.track) {
      const points = simplifyTo(imported.track.coords, 20).map((c) => [c[0], c[1]] as LngLat);
      const { sac, avoidClimb, shortest } = planner.plan;
      planner.commit(planFromPoints(points, sac, avoidClimb, shortest));
      imported.clear();
    }
  });
  // Keep map gestures from starting on the panel.
  for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) element.addEventListener(ev, (e) => e.stopPropagation());

  const update = (s: RouteSummary | undefined) => {
    const plan = planner.plan;
    // Shortest ignores the limit and climbing: their controls keep their value but are disabled.
    for (const b of element.querySelectorAll<HTMLButtonElement>("[data-sac]")) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.sac) === plan.sac));
      b.disabled = plan.shortest;
    }
    $("[data-grade-name]").textContent = plan.shortest ? "any grade (shortest)" : `up to ${GRADES[plan.sac - 1].name}`;
    $("[data-chip-text]").textContent = plan.shortest ? "Shortest" : `Up to T${plan.sac}`;
    $("[data-chip-color]").style.background = plan.shortest ? "var(--elevate-muted)" : GRADES[plan.sac - 1].color;
    avoidClimb.checked = plan.avoidClimb;
    avoidClimb.disabled = plan.shortest;
    shortest.checked = plan.shortest;
    for (const stat of STATS) $(`[data-stat=${stat.key}]`).innerHTML = s?.coords.length ? stat.value(s) : "–";
    // Phone: before there is anything to total, the strip says how to start instead.
    const empty = !s?.coords.length && plan.waypoints.length < 2;
    element.toggleAttribute("data-empty", empty);
    $("[data-hint-text]").textContent = plan.waypoints.length ? "Tap the map to add the next point" : "Tap the map to set the start";
    $("[data-busy]").hidden = !planner.summary()?.pending;
    $("[data-chart]").hidden = !s?.coords.some((c) => c[2] !== undefined);

    // Legend: metres per kind of way, in the map's colours.
    const legend = $("[data-legend]");
    const kinds = (Object.keys(WAY_KINDS) as WayKind[]).filter((k) => (s?.byKind[k] ?? 0) > 0);
    legend.hidden = !kinds.length;
    legend.innerHTML = kinds
      .map((k) => `<span><i class="${WAY_KINDS[k].dots ? "dots" : ""}" style="background-color:${WAY_KINDS[k].color}"></i>${WAY_KINDS[k].label} <b>${formatDistance(s!.byKind[k]!)}</b></span>`)
      .join("");

    const failed = planner.summary()?.failed ?? [];
    $("[data-warn]").hidden = !failed.length;
    if (failed.length) {
      const warning = routingWarning(failed, plan.sac);
      $("[data-warn-title]").textContent = warning.title;
      $("[data-warn-detail]").textContent = warning.detail;
      // BRouter's own words, for whoever needs them.
      $("[data-warn]").title = failed[0];
    }

    $<HTMLButtonElement>("[data-act=undo]").disabled = !planner.history.canUndo;
    $<HTMLButtonElement>("[data-act=redo]").disabled = !planner.history.canRedo;
    $<HTMLButtonElement>("[data-act=reverse]").disabled = plan.waypoints.length < 2;
    $<HTMLButtonElement>("[data-act=clear]").disabled = !plan.waypoints.length;
    $<HTMLButtonElement>("[data-act=export]").disabled = !planner.summary()?.coords.length;
    $("[data-import]").hidden = !imported.summary;
    if (imported.summary) {
      const i = imported.summary;
      $("[data-import-name]").textContent = `${imported.name} · ${formatDistance(i.distance)} · ↑ ${Math.round(i.ascent)} m`;
    }
  };
  return { element, update, onSettings: (f: () => void) => (onSettings = f) };
}

function exportGpx(planner: Planner): void {
  const s = planner.summary();
  if (!s?.coords.length) return;
  const date = new Date().toISOString().slice(0, 10);
  const name = `elevate ${date}`;
  const xml = toGpx({
    name,
    tracks: [{ name, coords: s.coords }],
    waypoints: planner.plan.waypoints.map((w, i, all) => ({
      lngLat: w.lngLat,
      name: i === 0 ? "Start" : i === all.length - 1 ? "End" : String(i),
    })),
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([xml], { type: "application/gpx+xml" }));
  a.download = `elevate-${date}.gpx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
