// The share dialog: a link that reopens the route (points, routing settings, base map and view,
// all from the URL hash), and the route as a GPX file to download.
import { asMode, BASE_MODE_NAMES } from "../basemap.ts";
import { hashParams } from "../hash.ts";
import { toGpx } from "./gpx.ts";
import { icon } from "./icons.ts";
import type { Planner } from "./planner.ts";
import { formatDistance } from "./stats.ts";

/** The page's address without its query (`?brouter=` is a developer option), with the hash. */
export function shareUrl(href = location.href): string {
  const url = new URL(href);
  url.search = "";
  return url.href;
}

/** The planned route as GPX 1.1: the track and the waypoints (Start, 1, 2, …, End). */
export function routeGpx(planner: Planner, date = new Date()): { name: string; fileName: string; xml: string } | undefined {
  const s = planner.summary();
  if (!s?.coords.length) return undefined;
  const day = date.toISOString().slice(0, 10);
  const name = `elevate ${day}`;
  const xml = toGpx({
    name,
    tracks: [{ name, coords: s.coords }],
    waypoints: planner.plan.waypoints.map((w, i, all) => ({
      lngLat: w.lngLat,
      name: i === 0 ? "Start" : i === all.length - 1 ? "End" : String(i),
    })),
  });
  return { name, fileName: `elevate-${day}.gpx`, xml };
}

const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export class ShareDialog {
  private readonly backdrop: HTMLElement;
  private readonly planner: Planner;
  private fileUrl?: string;
  private returnFocus?: Element | null;
  private copiedTimer?: number;

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      this.close();
    } else if (e.key === "Tab") this.trapFocus(e);
  };
  private onChange = () => this.render();

  constructor(planner: Planner) {
    this.planner = planner;
    this.backdrop = document.createElement("div");
    this.backdrop.className = "elevate-share-backdrop";
    this.backdrop.hidden = true;
    this.backdrop.innerHTML = `
      <div class="elevate-card elevate-share" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="elevate-share-title">
        <header class="elevate-share-head">
          <h2 id="elevate-share-title">${icon("share", 18)}Share route</h2>
          <button class="elevate-icon-btn" data-share-close title="Close" aria-label="Close">${icon("close")}</button>
        </header>
        <section class="elevate-share-section">
          <h3>Link</h3>
          <div class="elevate-share-link">
            <input type="text" readonly data-share-url aria-label="Link to this route" spellcheck="false">
            <button class="elevate-btn elevate-btn-primary" data-share-copy>${icon("copy", 16)}<span>Copy link</span></button>
          </div>
          <p class="elevate-share-note" data-share-keeps></p>
        </section>
        <section class="elevate-share-section">
          <h3>GPX file</h3>
          <a class="elevate-share-file" data-share-file draggable="false">
            <span class="elevate-share-file-icon" aria-hidden="true">${icon("file", 28)}<b>GPX</b></span>
            <span class="elevate-share-file-text"><b data-share-file-name></b><small data-share-file-meta></small></span>
            <span class="elevate-share-file-get" aria-hidden="true">${icon("download", 16)}</span>
          </a>
        </section>
      </div>`;
    const $ = <T extends HTMLElement = HTMLElement>(sel: string) => this.backdrop.querySelector<T>(sel)!;

    $("[data-share-close]").addEventListener("click", () => this.close());
    this.backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === this.backdrop) this.close();
    });
    const url = $<HTMLInputElement>("[data-share-url]");
    url.addEventListener("focus", () => url.select());
    $("[data-share-copy]").addEventListener("click", () => void this.copy());

    const file = $<HTMLAnchorElement>("[data-share-file]");
    file.addEventListener("click", (e) => {
      if (!this.fileUrl) e.preventDefault();
    });
    // Keep map gestures from starting under the dialog.
    for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) this.backdrop.addEventListener(ev, (e) => e.stopPropagation());
    document.body.append(this.backdrop);
  }

  get isOpen(): boolean {
    return !this.backdrop.hidden;
  }

  open(): void {
    if (this.isOpen) return;
    this.returnFocus = document.activeElement;
    this.backdrop.hidden = false;
    this.render();
    this.planner.addEventListener("change", this.onChange);
    document.addEventListener("keydown", this.onKey, true);
    // The dialog itself, not the copy button: a mouse user should not see a focus ring appear.
    this.backdrop.querySelector<HTMLElement>(".elevate-share")!.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.backdrop.hidden = true;
    this.planner.removeEventListener("change", this.onChange);
    document.removeEventListener("keydown", this.onKey, true);
    this.setFile(undefined);
    if (this.returnFocus instanceof HTMLElement) this.returnFocus.focus();
  }

  private render(): void {
    const $ = <T extends HTMLElement = HTMLElement>(sel: string) => this.backdrop.querySelector<T>(sel)!;
    const plan = this.planner.plan;
    $<HTMLInputElement>("[data-share-url]").value = shareUrl();
    const mode = asMode(hashParams().get("b")) ?? "terrain";
    const settings = [`up to T${plan.sac}`, plan.shortest && "shortest", plan.avoidClimb && "reduce climbing"].filter(Boolean).join(", ");
    $("[data-share-keeps]").textContent =
      `Opens the route's ${plan.waypoints.length} ${plan.waypoints.length === 1 ? "point" : "points"} (${settings}) on the ${BASE_MODE_NAMES[mode]} map.`;

    const summary = this.planner.summary();
    const gpx = summary?.pending ? undefined : routeGpx(this.planner);
    this.setFile(gpx);
    const file = $<HTMLAnchorElement>("[data-share-file]");
    if (gpx) file.removeAttribute("aria-disabled");
    else file.setAttribute("aria-disabled", "true");
    $("[data-share-file-name]").textContent = gpx?.fileName ?? "elevate.gpx";
    $("[data-share-file-meta]").textContent = gpx
      ? `${formatDistance(summary!.distance)} · ${plan.waypoints.length} waypoints · ${formatBytes(gpx.xml.length)}`
      : summary?.pending
        ? "Still routing…"
        : "Add a start and a finish to get a route";
  }

  /** Points the file tile at a new blob (or none), releasing the old one. */
  private setFile(gpx: { fileName: string; xml: string } | undefined): void {
    const file = this.backdrop.querySelector<HTMLAnchorElement>("[data-share-file]")!;
    if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
    this.fileUrl = gpx && URL.createObjectURL(new Blob([gpx.xml], { type: "application/gpx+xml" }));
    if (this.fileUrl && gpx) {
      file.href = this.fileUrl;
      file.download = gpx.fileName;
    } else {
      file.removeAttribute("href");
      file.removeAttribute("download");
    }
  }

  private async copy(): Promise<void> {
    const input = this.backdrop.querySelector<HTMLInputElement>("[data-share-url]")!;
    const button = this.backdrop.querySelector<HTMLButtonElement>("[data-share-copy]")!;
    let ok = false;
    try {
      await navigator.clipboard.writeText(input.value);
      ok = true;
    } catch {
      // No clipboard API (an http page, an old browser): select the text for Ctrl+C.
      input.focus();
      input.select();
      ok = document.execCommand?.("copy") ?? false;
    }
    if (!ok) return;
    button.innerHTML = `${icon("check", 16)}<span>Copied</span>`;
    clearTimeout(this.copiedTimer);
    this.copiedTimer = window.setTimeout(() => (button.innerHTML = `${icon("copy", 16)}<span>Copy link</span>`), 1600);
  }

  private trapFocus(e: KeyboardEvent): void {
    const focusable = Array.from(this.backdrop.querySelectorAll<HTMLElement>("button, input, a[href]"));
    const first = focusable[0];
    const last = focusable.at(-1);
    if (e.shiftKey && (document.activeElement === first || !focusable.includes(document.activeElement as HTMLElement))) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }
}
