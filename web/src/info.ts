// Info panel on the right, closed by default: what the map's trail colours and dashes mean, the
// planned route's line, and how routing, times and elevations work. Opened by an (i) button
// under the zoom controls.
import type * as maplibregl from "maplibre-gl";
import { icon } from "./route/icons.ts";

// Colours as the style draws them (style/src/palette.ts).
const T = { t1: "#FFAA00", t2: "#3052FF", t3: "#FF0000", t4: "#000000" };
const NETWORK = { lwn: "#F0FF00", rwn: "#00FF50", nwn: "#FF4080", iwn: "#2060FF" };
const ROUTE = "#B000D6";

const W = 48;
const H = 14;
const svg = (body: string) => `<svg class="potka-swatch" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${body}</svg>`;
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
const network = (color: string) =>
  svg(`<line x1="2" y1="${H / 2 - 2}" x2="${W - 2}" y2="${H / 2 - 2}" stroke="${color}" stroke-opacity=".85" stroke-width="5"/>` + line("#9C6800", 2, 'transform="translate(0 2)"'));
const route = (color: string, dots: boolean) =>
  svg(
    dots
      ? line("#FFFFFF", 7, 'stroke-dasharray="0.1 8" stroke-linecap="round"') + line(color, 4.5, 'stroke-dasharray="0.1 8" stroke-linecap="round"')
      : line("#FFFFFF", 7, 'stroke-dasharray="11 8"') + line(color, 4.5, 'stroke-dasharray="11 8"'),
  );
const marker = (text: string, cls: string) => `<span class="potka-badge ${cls}">${text}</span>`;

const row = (swatch: string, name: string, text = "") =>
  `<li>${swatch}<div><b>${name}</b>${text ? `<span>${text}</span>` : ""}</div></li>`;

const CONTENT = `
  <header class="potka-panel-head">
    <h1>${icon("info", 20)}Map &amp; routing</h1>
    <button class="potka-icon-btn" data-act="close-info" title="Close (Esc)" aria-label="Close">${icon("close")}</button>
  </header>

  <section>
    <h2>Trail difficulty</h2>
    <p>Paths are coloured by their SAC hiking grade in OpenStreetMap.
    <a href="https://wiki.openstreetmap.org/wiki/Key:sac_scale#Values" target="_blank" rel="noopener">More info</a></p>
    <ul class="potka-legend-list">
      ${row(svg(line("#9C6800", 3)), "Path without a grade")}
      ${row(svg(line("#8A8A8A", 3)), "Footway, paved path")}
      ${row(grade(T.t1, 1), "T1 hiking", "Easy trail; trainers are fine.")}
      ${row(grade(T.t2, 2), "T2 mountain hiking", "Steep in places; hiking shoes.")}
      ${row(grade(T.t3, 3), "T3 demanding mountain hiking", "Exposed, usually secured; hands for balance.")}
      ${row(grade(T.t4, 4), "T4 alpine hiking", "Hands needed (climbing grade I); exposed.")}
      ${row(grade(T.t4, 5), "T5 demanding alpine hiking", "Easy climbing (I–II); snow, glaciers.")}
      ${row(grade(T.t4, 6), "T6 difficult alpine hiking", "Climbing (II); severe exposure.")}
      ${row(ferrata, "Via ferrata", "Grey bars, and a green carabiner, on a via ferrata or a path with a via ferrata grade.")}
    </ul>
  </section>

  <section>
    <h2>Trail visibility</h2>
    <p>The dash pattern tells how easy the path is to follow on the ground.</p>
    <ul class="potka-legend-list">
      ${row(visibility("26 2"), "Good")}
      ${row(visibility("16 3 3 3"), "Not recorded")}
      ${row(visibility("12 9"), "Intermediate")}
      ${row(visibility("5 8"), "Bad or no path")}
    </ul>
  </section>

  <section>
    <h2>Marked hiking routes</h2>
    <p>A coloured band along a path marks a waymarked route.</p>
    <ul class="potka-legend-list">
      ${row(network(NETWORK.lwn), "Local")}
      ${row(network(NETWORK.rwn), "Regional")}
      ${row(network(NETWORK.nwn), "National", "e.g. Slovenska planinska pot")}
      ${row(network(NETWORK.iwn), "International", "e.g. E-paths, Via Alpina")}
    </ul>
  </section>

  <section>
    <h2>Your route</h2>
    <ul class="potka-legend-list">
      ${row(route(ROUTE, false), "Routed along trails")}
      ${row(route(ROUTE, true), "Straight line (off-trail)")}
      ${row(route("#D32F2F", true), "Not routed", "Drawn straight; the route panel says why.")}
      ${row(route("#888888", true), "Routing…")}
      ${row(`<span class="potka-swatch potka-markers">${marker("A", "potka-badge-start")}${marker("1", "potka-badge-via")}${marker("B", "potka-badge-end")}</span>`, "Start, waypoints, finish")}
    </ul>
  </section>

  <section class="potka-info-text">
    <h2>How routing works</h2>
    <p><b>Difficulty limit</b> is the hardest grade the route may use; harder trails are avoided unless there
    is no other way. The default, T6, rules nothing out, but easier trails are still preferred: each grade
    up counts as about 30 % more distance, so a T6 trail is taken when the way around on T2 trails is about
    three times as long. Pick a lower grade to keep the route off harder ones. Via ferratas count by their
    grade too; one without a grade counts as T5.</p>
    <p><b>Reduce climbing</b> makes every metre up or down cost about as much as 7 m of walking, so the
    route takes a longer way when it saves enough height. It cannot lower the climb to a point you chose.</p>
    <p><b>Shortest</b> takes the shortest way on any trail, whatever its grade or climbing: distance is
    all that counts. The difficulty limit and "Reduce climbing" are off while it is on.</p>
    <p><b>Off-trail:</b> Shift+click adds a point reached in a straight line; the switch in a point's
    popup does the same for an existing point.</p>
    <h2>Times and elevations</h2>
    <p><b>Time</b> follows DIN 33466:
    4 km/h on the flat, 300 m/h up, 500 m/h down; the larger of the flat and the vertical time counts
    in full, plus half of the smaller. No breaks are included.</p>
    <p><b>Elevations</b> come from a lidar-based terrain model (Mapterhorn), the same one that shades
    the map. Gain and loss ignore bumps under 5 m.</p>
    <p><b>Uphill/downhill distance</b> counts the stretches that climb or drop at least 2 %.</p>
  </section>`;

/** The (i) map control; it toggles the info panel. */
export class InfoControl implements maplibregl.IControl {
  private container?: HTMLElement;
  private panel?: HTMLElement;
  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.isOpen()) this.toggle(false);
  };

  onAdd(): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "potka-info-btn";
    button.title = "Legend and how routing works";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = icon("info", 20);
    button.addEventListener("click", () => this.toggle());
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.container.append(button);

    const panel = document.createElement("aside");
    panel.className = "potka-card potka-panel potka-info";
    panel.hidden = true;
    panel.setAttribute("aria-label", "Map and routing information");
    panel.innerHTML = CONTENT;
    panel.querySelector("[data-act=close-info]")!.addEventListener("click", () => this.toggle(false));
    // Keep map gestures from starting on the panel.
    for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) panel.addEventListener(ev, (e) => e.stopPropagation());
    document.body.append(panel);
    this.panel = panel;
    document.addEventListener("keydown", this.onKey);
    return this.container;
  }

  onRemove(): void {
    this.container?.remove();
    this.panel?.remove();
    document.removeEventListener("keydown", this.onKey);
  }

  isOpen(): boolean {
    return !!this.panel && !this.panel.hidden;
  }

  toggle(open = !this.isOpen()): void {
    if (!this.panel) return;
    this.panel.hidden = !open;
    this.container?.querySelector("button")?.setAttribute("aria-expanded", String(open));
  }
}
