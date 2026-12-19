// Info panel on the right, closed by default: what the map's trail colours and dashes mean, the
// planned route's line, and how routing, times and elevations work. Opened by an (i) button
// under the zoom controls.
import type * as maplibregl from "maplibre-gl";
import { announceCardOpen, closeOnOtherCard } from "./cards.ts";
import { icon } from "./route/icons.ts";

// Colours as the style draws them (style/src/palette.ts).
const T = { t1: "#FFAA00", t2: "#3052FF", t3: "#FF0000", t4: "#000000" };
const ROUTE = "#0000FF";

const W = 48;
const H = 14;
const svg = (body: string) => `<svg class="elevate-swatch" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${body}</svg>`;
const line = (color: string, width: number, extra = "") =>
  `<line x1="2" y1="${H / 2}" x2="${W - 2}" y2="${H / 2}" stroke="${color}" stroke-width="${width}" ${extra}/>`;

const grade = (color: string, level: number) =>
  svg(
    line(color, 3) +
      (level >= 5 ? line("#FFFFFF", 1.6, 'stroke-dasharray="0.1 5" stroke-linecap="round"') : "") +
      (level === 6 ? line("#FFFFFF", 0.5) : ""),
  );
const ferrata = svg(line("#FFFFFF", 6, 'stroke-dasharray="5 7" stroke-dashoffset="-2"') + line("#888888", 5, 'stroke-dasharray="4 8" stroke-dashoffset="-2.5"') + line("#666666", 1.5, 'stroke-dasharray="2 2"'));
const visibility = (dash: string) => svg(line("#3a4048", 2.5, `stroke-dasharray="${dash}"`));
const route = (color: string, dots: boolean) =>
  svg(
    dots
      ? line("#FFFFFF", 7, 'stroke-dasharray="0.1 8" stroke-linecap="round"') + line(color, 4.5, 'stroke-dasharray="0.1 8" stroke-linecap="round"')
      : line("#FFFFFF", 7, 'stroke-linecap="round"') + line(color, 4.5, 'stroke-linecap="round"'),
  );
const marker = (text: string, cls: string) => `<span class="elevate-badge ${cls}">${text}</span>`;

const row = (swatch: string, name: string, text = "") =>
  `<li>${swatch}<div><b>${name}</b>${text ? `<span>${text}</span>` : ""}</div></li>`;
// A grade row: the code (T1–T6) in its own column, so the list scans by grade.
const gradeRow = (swatch: string, code: string, name: string, text: string) =>
  row(swatch, `<abbr class="elevate-grade-code" title="SAC grade ${code}">${code}</abbr> ${name}`, text);
// A term and its explanation in the prose sections.
const term = (name: string, text: string) => `<dt>${name}</dt><dd>${text}</dd>`;

const CONTENT = `
  <header class="elevate-panel-head">
    <h1>${icon("info", 20)}Map &amp; routing</h1>
    <button class="elevate-icon-btn" data-act="close-info" title="Close (Esc)" aria-label="Close">${icon("close")}</button>
  </header>

  <section>
    <h2>Trail difficulty</h2>
    <p>Paths are coloured by their SAC hiking grade in OpenStreetMap.
    <a href="https://wiki.openstreetmap.org/wiki/Key:sac_scale#Values" target="_blank" rel="noopener">More info</a></p>
    <ul class="elevate-legend-list">
      ${row(svg(line("#9C6800", 3)), "Path without a grade")}
      ${row(svg(line("#8A8A8A", 3)), "Footway, paved path")}
      ${gradeRow(grade(T.t1, 1), "T1", "hiking", "Easy trail; trainers are fine.")}
      ${gradeRow(grade(T.t2, 2), "T2", "mountain hiking", "Steep in places; hiking shoes.")}
      ${gradeRow(grade(T.t3, 3), "T3", "demanding mountain hiking", "Exposed, usually secured; hands for balance.")}
      ${gradeRow(grade(T.t4, 4), "T4", "alpine hiking", "Hands needed (climbing grade I); exposed.")}
      ${gradeRow(grade(T.t4, 5), "T5", "demanding alpine hiking", "Easy climbing (I–II); snow, glaciers.")}
      ${gradeRow(grade(T.t4, 6), "T6", "difficult alpine hiking", "Climbing (II); severe exposure.")}
      ${row(ferrata, "Via ferrata", "Grey bars, and a green carabiner, on a via ferrata or a path with a via ferrata grade.")}
    </ul>
  </section>

  <section>
    <h2>Trail visibility</h2>
    <p>The dash pattern tells how easy the path is to follow on the ground.</p>
    <ul class="elevate-legend-list">
      ${row(visibility("26 2"), "Good")}
      ${row(visibility("16 3 3 3"), "Not recorded")}
      ${row(visibility("12 9"), "Intermediate")}
      ${row(visibility("5 8"), "Bad or no path")}
    </ul>
  </section>

  <section>
    <h2>Your route</h2>
    <ul class="elevate-legend-list">
      ${row(route(ROUTE, false), "Routed along trails")}
      ${row(route(ROUTE, true), "Straight line (off-trail)")}
      ${row(route("#D32F2F", true), "Not routed", "Drawn straight; the route panel says why.")}
      ${row(route("#888888", true), "Routing…")}
      ${row(`<span class="elevate-swatch elevate-markers">${marker("A", "elevate-badge-start")}${marker("1", "elevate-badge-via")}${marker("B", "elevate-badge-end")}</span>`, "Start, waypoints, finish")}
    </ul>
  </section>

  <section class="elevate-info-text">
    <h2>How routing works</h2>
    <dl>
      ${term("Difficulty limit", `The hardest grade the route may use; harder trails are avoided unless there
      is no other way. The default, T6, rules nothing out, but easier trails are still preferred: each grade
      up counts as about 30 % more distance, so a T6 trail is taken when the way around on T2 trails is about
      three times as long. Pick a lower grade to keep the route off harder ones. Via ferratas count by their
      grade too; one without a grade counts as T5.`)}
      ${term("Reduce climbing", `Makes every metre up or down cost about as much as 7 m of walking, so the
      route takes a longer way when it saves enough height. It cannot lower the climb to a point you chose.`)}
      ${term("Shortest", `Counts distance alone: the route no longer prefers easier grades, marked trails
      or better surfaces, but it still keeps to the difficulty limit. With "Reduce climbing" on as well,
      metres up and down still count.`)}
      ${term("Off-trail", `<kbd>Shift</kbd>+click adds a point reached in a straight line; the switch in a point's
      popup does the same for an existing point.`)}
    </dl>
  </section>

  <section class="elevate-info-text">
    <h2>Times and elevations</h2>
    <dl>
      ${term("Time", `Follows DIN 33466: 4 km/h on the flat, 300 m/h up, 500 m/h down; the larger of the flat
      and the vertical time counts in full, plus half of the smaller. No breaks are included.`)}
      ${term("Elevations", `Come from a lidar-based terrain model (Mapterhorn), the same one that shades
      the map. Gain and loss ignore bumps under 5 m.`)}
      ${term("Uphill/downhill distance", `Counts the stretches that climb or drop at least 2 %.`)}
    </dl>
  </section>`;

/** The (i) map control; it toggles the info panel. */
export class InfoControl implements maplibregl.IControl {
  private container?: HTMLElement;
  private panel?: HTMLElement;
  private stopCardListener?: () => void;
  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.isOpen()) this.toggle(false);
  };

  onAdd(): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "elevate-info-btn";
    button.title = "Legend and how routing works";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = icon("info", 20);
    button.addEventListener("click", () => this.toggle());
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.container.append(button);

    const panel = document.createElement("aside");
    panel.className = "elevate-card elevate-panel elevate-info";
    panel.hidden = true;
    panel.setAttribute("aria-label", "Map and routing information");
    panel.innerHTML = CONTENT;
    panel.querySelector("[data-act=close-info]")!.addEventListener("click", () => this.toggle(false));
    // Keep map gestures from starting on the panel.
    for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) panel.addEventListener(ev, (e) => e.stopPropagation());
    document.body.append(panel);
    this.panel = panel;
    document.addEventListener("keydown", this.onKey);
    this.stopCardListener = closeOnOtherCard(this, () => this.toggle(false));
    return this.container;
  }

  onRemove(): void {
    this.container?.remove();
    this.panel?.remove();
    document.removeEventListener("keydown", this.onKey);
    this.stopCardListener?.();
  }

  isOpen(): boolean {
    return !!this.panel && !this.panel.hidden;
  }

  toggle(open = !this.isOpen()): void {
    if (!this.panel) return;
    if (open && !this.isOpen()) announceCardOpen(this);
    this.panel.hidden = !open;
    this.container?.querySelector("button")?.setAttribute("aria-expanded", String(open));
  }
}
