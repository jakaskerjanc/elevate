// On a phone the route panel is a bottom sheet with three stops. It stays one column; each stop
// shows more of it from the top:
//   peek  the totals strip (or a hint), and any routing warning
//   half  + toolbar, elevation profile, way legend
//   full  + difficulty settings and the rest, scrolling when taller than the screen
// Elements mark the stop that first shows them with data-stop="peek" | "half". The sheet moves by
// transform only; the height it leaves the map is published as --elevate-sheet on <html> for the
// controls that sit on top of it (scale bar, undo button).

export type Stop = "peek" | "half" | "full";

export const PHONE = window.matchMedia("(max-width: 600px)");

/** Movement (px) below which a press on the grip is a tap, not a drag. */
const TAP = 6;

export class BottomSheet {
  stop: Stop = "peek";
  private readonly panel: HTMLElement;
  private readonly grip: HTMLElement;
  private heights: Record<Stop, number> = { peek: 0, half: 0, full: 0 };
  private drag?: { id: number; y0: number; offset0: number; moved: boolean; t: number; y: number; v: number };

  constructor(panel: HTMLElement) {
    this.panel = panel;
    this.grip = panel.querySelector<HTMLElement>("[data-grip]")!;
    new ResizeObserver(() => this.layout()).observe(panel);
    window.addEventListener("resize", () => this.layout());
    PHONE.addEventListener("change", () => this.layout());

    // The grip, the strip and anything else always on show start a drag; a press that does not
    // move is a tap.
    panel.addEventListener("pointerdown", (e) => this.onDown(e));
    panel.addEventListener("pointermove", (e) => this.onMove(e));
    panel.addEventListener("pointerup", (e) => this.onUp(e));
    panel.addEventListener("pointercancel", (e) => this.onUp(e, true));
    this.grip.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      this.toggle();
    });
    // Tabbing to a control below the fold opens the sheet to it.
    panel.addEventListener("focusin", (e) => {
      if (!PHONE.matches || this.stop === "full") return;
      const t = e.target as HTMLElement;
      if (t.offsetTop + t.offsetHeight > this.heights[this.stop]) this.show("full");
    });
  }

  show(stop: Stop): void {
    this.stop = stop;
    this.layout();
  }

  /** Tap on the grip: open from the peek, close from anywhere else. */
  toggle(): void {
    this.show(this.stop === "peek" ? (this.heights.half > this.heights.peek ? "half" : "full") : "peek");
  }

  /** Measures the stops and puts the sheet at the current one. Call after the content changes. */
  layout(): void {
    const root = document.documentElement;
    if (!PHONE.matches || !this.panel.offsetHeight) {
      this.panel.style.transform = "";
      this.panel.style.overflowY = "";
      root.style.setProperty("--elevate-sheet", "0px");
      return;
    }
    const full = this.panel.offsetHeight;
    const pad = parseFloat(getComputedStyle(this.panel).paddingBottom);
    const bottomOf = (sel: string) => {
      let b = 0;
      for (const el of this.panel.querySelectorAll<HTMLElement>(sel)) {
        if (el.offsetParent) b = Math.max(b, el.offsetTop + el.offsetHeight);
      }
      return b;
    };
    const peek = Math.min(full, bottomOf("[data-stop=peek]") + pad);
    let half = Math.min(full, bottomOf("[data-stop]") + pad);
    // A stop that would show less than a row more is no stop.
    if (half - peek < 40) half = peek;
    this.heights = { peek, half, full: full - half < 40 ? half : full };
    if (this.stop === "half" && half === peek) this.stop = "peek";
    if (!this.drag?.moved) this.place(this.heights[this.stop]);
    this.panel.dataset.sheet = this.stop;
    this.panel.style.overflowY = this.stop === "full" ? "auto" : "hidden";
    if (this.stop !== "full") this.panel.scrollTop = 0;
    this.grip.setAttribute("aria-expanded", String(this.stop !== "peek"));
    this.grip.setAttribute("aria-label", this.stop === "peek" ? "Show route details" : "Hide route details");
  }

  /** Shows `visible` px of the sheet. */
  private place(visible: number): void {
    this.panel.style.transform = `translateY(${this.panel.offsetHeight - visible}px)`;
    document.documentElement.style.setProperty("--elevate-sheet", `${Math.round(visible)}px`);
  }

  private onDown(e: PointerEvent): void {
    if (!PHONE.matches || !e.isPrimary || e.button !== 0) return;
    // Only the part on show at the peek handles the sheet; the rest is content (chart, controls).
    const t = e.target as Element;
    const zone = t.closest("[data-stop=peek]");
    if (!zone || t.closest("button, input, label, a")) return;
    const visible = this.panel.offsetHeight - (new DOMMatrixReadOnly(getComputedStyle(this.panel).transform).m42 || 0);
    this.drag = { id: e.pointerId, y0: e.clientY, offset0: visible, moved: false, t: e.timeStamp, y: e.clientY, v: 0 };
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < TAP) return;
    if (!d.moved) {
      d.moved = true;
      this.panel.setPointerCapture(e.pointerId);
      document.documentElement.classList.add("elevate-sheet-dragging");
    }
    // Velocity (px/ms, + is down), smoothed, for the flick at the end.
    const dt = Math.max(1, e.timeStamp - d.t);
    d.v = 0.7 * ((e.clientY - d.y) / dt) + 0.3 * d.v;
    d.t = e.timeStamp;
    d.y = e.clientY;
    const { peek, full } = this.heights;
    let visible = d.offset0 - dy;
    // Rubber band past either end.
    if (visible > full) visible = full + (visible - full) / 4;
    if (visible < peek) visible = peek - (peek - visible) / 4;
    this.place(visible);
  }

  private onUp(e: PointerEvent, cancelled = false): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = undefined;
    document.documentElement.classList.remove("elevate-sheet-dragging");
    if (!d.moved) {
      if (!cancelled) this.toggle();
      return;
    }
    // Where the sheet would come to rest after the flick, then the nearest stop to that.
    const visible = d.offset0 - (e.clientY - d.y0) - d.v * 120;
    const stops = (["peek", "half", "full"] as Stop[]).filter((s, i, all) => i === 0 || this.heights[s] > this.heights[all[i - 1]]);
    const nearest = stops.reduce((a, b) => (Math.abs(this.heights[b] - visible) < Math.abs(this.heights[a] - visible) ? b : a));
    this.show(nearest);
  }
}
