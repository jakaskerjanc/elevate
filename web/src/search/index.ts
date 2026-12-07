// The place search box (top left, above the route panel; top of the screen on a phone). The
// index (places.json, ~0.4 MB gzipped) is fetched on first use and searched in the browser:
// searches never leave the page. Picking a result flies there, marks the spot and opens a popup
// with "Start here", "Finish here" and "Add to route". Hovering a result shows A and B buttons that
// make it the route's start or finish straight away.
import * as maplibregl from "maplibre-gl";
import { addWaypoint, setFinish, setStart } from "../route/plan.ts";
import type { Planner } from "../route/planner.ts";
import { icon, type IconName } from "../route/icons.ts";
import { KINDS } from "./kinds.ts";
import { parseIndex, PlaceIndex, type IndexFile, type Place, type SearchResult } from "./places.ts";

const LIMIT = 8;
/** Room above a picked place for its popup, in pixels. */
const POPUP_ROOM = 230;

export interface PlaceSearch {
  /** Resolves once the index is loaded (the end-to-end check waits for it). */
  ready(): Promise<PlaceIndex>;
  pick(place: Place): void;
}

export function setupPlaceSearch(map: maplibregl.Map, planner: Planner, indexUrl: string): PlaceSearch {
  const el = document.createElement("div");
  el.className = "elevate-card elevate-search";
  el.setAttribute("role", "search");
  el.innerHTML = `
    <div class="elevate-search-box">
      ${icon("search", 18)}
      <input type="search" role="combobox" aria-label="Search places" aria-autocomplete="list" aria-expanded="false"
        aria-controls="elevate-search-list" placeholder="Search peaks, huts, places…" autocomplete="off" autocapitalize="off"
        spellcheck="false" enterkeyhint="search">
      <kbd title="Press / or Ctrl+K to search">/</kbd>
      <button class="elevate-icon-btn" data-act="clear" title="Clear" aria-label="Clear the search" hidden>${icon("close", 16)}</button>
    </div>
    <ul class="elevate-search-list" id="elevate-search-list" role="listbox" aria-label="Places" hidden></ul>
    <p class="elevate-search-status" data-status hidden></p>`;
  document.body.append(el);
  const input = el.querySelector("input")!;
  const list = el.querySelector<HTMLElement>("ul")!;
  const status = el.querySelector<HTMLElement>("[data-status]")!;
  const clear = el.querySelector<HTMLButtonElement>("[data-act=clear]")!;
  // Keep map gestures from starting on the search card.
  for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) el.addEventListener(ev, (e) => e.stopPropagation());

  // ---------------------------------------------------------------- index
  let loading: Promise<PlaceIndex> | undefined;
  let index: PlaceIndex | undefined;
  const ready = () =>
    (loading ??= fetch(indexUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
        return r.json() as Promise<IndexFile>;
      })
      .then((file) => (index = new PlaceIndex(parseIndex(file)))));

  // ---------------------------------------------------------------- results
  let results: SearchResult[] = [];
  let active = -1;

  const showStatus = (text: string | undefined) => {
    status.hidden = !text;
    status.textContent = text ?? "";
  };
  const setOpen = (open: boolean) => {
    list.hidden = !open;
    input.setAttribute("aria-expanded", String(open));
    el.classList.toggle("elevate-search-open", open || !status.hidden);
  };
  const setActive = (i: number) => {
    active = i;
    list.querySelectorAll<HTMLElement>("[role=option]").forEach((li, j) => li.setAttribute("aria-selected", String(j === i)));
    const li = list.children[i] as HTMLElement | undefined;
    if (li) {
      input.setAttribute("aria-activedescendant", li.id);
      li.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };

  const render = () => {
    const q = input.value.trim();
    clear.hidden = !input.value;
    if (!q) {
      results = [];
      list.replaceChildren();
      showStatus(undefined);
      setOpen(false);
      return;
    }
    if (!index) {
      list.replaceChildren();
      setOpen(false);
      showStatus("Loading places…");
      ready().then(render, (e: unknown) => {
        showStatus(`Could not load the list of places (${e instanceof Error ? e.message : e}). Type again to retry.`);
        loading = undefined; // try again on the next keystroke
        el.classList.add("elevate-search-open");
      });
      el.classList.add("elevate-search-open");
      return;
    }
    results = index.search(q, LIMIT);
    list.replaceChildren(...results.map((r, i) => row(r, i)));
    showStatus(results.length ? undefined : `No place in Slovenia matches “${q}”.`);
    setOpen(results.length > 0);
    setActive(results.length ? 0 : -1);
  };

  const row = (r: SearchResult, i: number) => {
    const li = document.createElement("li");
    li.id = `elevate-search-opt-${i}`;
    li.setAttribute("role", "option");
    li.innerHTML = `${icon(KINDS[r.place.kind].icon as IconName, 18)}<div><b></b><small></small></div>
      <span class="elevate-search-ends">
        <button class="elevate-badge elevate-badge-start" data-end="start" tabindex="-1" title="Start the route here">A</button>
        <button class="elevate-badge elevate-badge-end" data-end="finish" tabindex="-1" title="End the route here">B</button>
      </span>`;
    for (const b of li.querySelectorAll<HTMLButtonElement>("[data-end]")) {
      b.setAttribute("aria-label", `${b.dataset.end === "start" ? "Start" : "End"} the route at ${r.place.name}`);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        setEnd(i, b.dataset.end as "start" | "finish");
      });
    }
    const b = li.querySelector("b")!;
    b.textContent = r.place.name;
    if (r.alias) {
      const alias = document.createElement("i");
      alias.textContent = r.alias;
      b.append(" ", alias);
    }
    li.querySelector("small")!.textContent = describe(r.place);
    // Keep the focus in the input (a click would blur it first).
    li.addEventListener("mousedown", (e) => e.preventDefault());
    li.addEventListener("click", () => choose(i));
    return li;
  };

  const choose = (i: number) => {
    const r = results[i];
    if (!r) return;
    input.value = r.place.name;
    clear.hidden = false;
    list.hidden = true;
    setOpen(false);
    input.blur(); // and on a phone, put the keyboard away
    pick(r.place);
  };

  /** The A/B buttons of a result: that place becomes the route's start or finish, no popup. */
  const setEnd = (i: number, end: "start" | "finish") => {
    const r = results[i];
    if (!r) return;
    input.value = r.place.name;
    clear.hidden = false;
    setOpen(false);
    input.blur();
    planner.closeOverlays();
    const at = r.place.lngLat;
    planner.commit(end === "start" ? setStart(planner.plan, at) : setFinish(planner.plan, at));
    showEnd(map, planner.plan.waypoints.map((w) => w.lngLat), r.place);
  };

  input.addEventListener("focus", () => {
    ready().catch(() => {}); // start loading; render() reports a failure
    if (input.value.trim() && results.length) setOpen(true);
  });
  input.addEventListener("input", render);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (list.hidden && results.length) setOpen(true);
      else if (results.length) setActive((active + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
      e.preventDefault();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!index && input.value.trim()) ready().then(() => { render(); choose(0); }, () => {});
      else choose(Math.max(active, 0));
    } else if (e.key === "Escape") {
      // Close the list first, then clear, then leave the box. The planner and info panel also
      // listen for Escape on the document; this one is the search's.
      e.stopPropagation();
      if (!list.hidden) setOpen(false);
      else if (input.value) {
        input.value = "";
        render();
      } else input.blur();
    }
  });
  clear.addEventListener("click", () => {
    input.value = "";
    render();
    input.focus();
  });
  document.addEventListener("mousedown", (e) => {
    if (!el.contains(e.target as Node)) setOpen(false);
  });
  document.addEventListener("touchstart", (e) => {
    if (!el.contains(e.target as Node)) setOpen(false);
  }, { passive: true });

  // "/" or Ctrl+K (Cmd+K) from anywhere outside a text field.
  document.addEventListener("keydown", (e) => {
    const typing = (e.target as Element).closest?.("input, textarea, select, [contenteditable]");
    if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      e.preventDefault();
      input.focus();
      input.select();
      if (input.value.trim()) render();
    }
  });

  // ---------------------------------------------------------------- picking
  let popup: maplibregl.Popup | undefined;
  let marker: maplibregl.Marker | undefined;
  const closePick = () => {
    const open = !!popup;
    popup?.remove();
    marker?.remove();
    popup = marker = undefined;
    return open;
  };
  // A map click or Escape closes the result popup before it does anything else.
  planner.addOverlay(closePick);

  function pick(place: Place): void {
    planner.closeOverlays();
    map.flyTo({
      center: place.lngLat,
      zoom: place.zoom ?? KINDS[place.kind].zoom,
      offset: freeAreaOffset(map),
      essential: true,
    });
    const pin = document.createElement("div");
    pin.className = "elevate-search-pin";
    marker = new maplibregl.Marker({ element: pin }).setLngLat(place.lngLat).addTo(map);
    popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 14, maxWidth: "280px", className: "elevate-popup" })
      .setLngLat(place.lngLat)
      .setDOMContent(placeCard(place))
      .addTo(map);
  }

  const placeCard = (place: Place) => {
    const card = document.createElement("div");
    card.className = "elevate-card elevate-pop elevate-place";
    card.innerHTML = `
      <div class="elevate-pop-head">${icon(KINDS[place.kind].icon as IconName, 18)}<b></b></div>
      <div class="elevate-pop-meta"></div>
      <div class="elevate-place-actions">
        <button class="elevate-btn" data-act="start" title="Start the route here">${icon("start", 16)}Start here</button>
        <button class="elevate-btn" data-act="finish" title="End the route here">${icon("finish", 16)}Finish here</button>
        <button class="elevate-btn" data-act="add" title="Add as the next point of the route">${icon("plus", 16)}Add to route</button>
      </div>`;
    card.querySelector("b")!.textContent = place.name;
    card.querySelector(".elevate-pop-meta")!.textContent = describe(place);
    card.addEventListener("click", (e) => {
      const act = (e.target as Element).closest<HTMLElement>("[data-act]")?.dataset.act;
      if (!act) return;
      const plan = planner.plan;
      const at = place.lngLat;
      closePick();
      planner.commit(act === "start" ? setStart(plan, at) : act === "finish" ? setFinish(plan, at) : addWaypoint(plan, at));
    });
    return card;
  };

  return { ready, pick };
}

/** "Peak · 2864 m · near Jesenice" */
export function describe(p: Place): string {
  return [KINDS[p.kind].label, p.ele !== undefined ? `${p.ele} m` : "", p.near ? `near ${p.near}` : ""].filter(Boolean).join(" · ");
}

/**
 * After setting an end from the search: with a route of two or more points, show all of it in the
 * free part of the map; with one point, fly to the place.
 */
function showEnd(map: maplibregl.Map, points: [number, number][], place: Place): void {
  if (points.length < 2) {
    map.flyTo({ center: place.lngLat, zoom: place.zoom ?? KINDS[place.kind].zoom, offset: freeAreaOffset(map), essential: true });
    return;
  }
  const c = map.getContainer().getBoundingClientRect();
  const [left, top, right, bottom] = freeArea(map);
  const bounds = points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
  const pad = 40;
  map.fitBounds(bounds, {
    padding: { left: left + pad, top: top + pad, right: c.width - right + pad, bottom: c.height - bottom + pad },
    maxZoom: KINDS[place.kind].zoom,
    essential: true,
  });
}

/** The part of the map the panels leave free: [left, top, right, bottom] in map pixels. */
function freeArea(map: maplibregl.Map): [number, number, number, number] {
  const c = map.getContainer().getBoundingClientRect();
  let [left, top, right, bottom] = [0, 0, c.width, c.height];
  const panel = document.querySelector(".elevate-panel:not(.elevate-info)")?.getBoundingClientRect();
  const search = document.querySelector(".elevate-search")?.getBoundingClientRect();
  if (panel && panel.width > c.width * 0.6) bottom = Math.min(bottom, panel.top - c.top);
  else if (panel) left = Math.max(left, panel.right - c.left);
  if (search && search.width > c.width * 0.6) top = Math.max(top, search.bottom - c.top);
  return [left, top, right, bottom];
}

/**
 * Offset that centres a fly-to in the part of the map the panels leave free (right of the route
 * panel on a wide screen; between the search box and the bottom panel on a phone), or lower in
 * it when the popup would not fit above.
 */
function freeAreaOffset(map: maplibregl.Map): [number, number] {
  const c = map.getContainer().getBoundingClientRect();
  const [left, top, right, bottom] = freeArea(map);
  // Low enough that the place's popup (about 200 px, above the point) fits under the search box.
  const y = Math.max((top + bottom) / 2, Math.min(top + POPUP_ROOM, bottom - 30));
  return [Math.round((left + right - c.width) / 2), Math.round(y - c.height / 2)];
}
