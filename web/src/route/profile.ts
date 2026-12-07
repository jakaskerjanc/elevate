// Elevation profile: an SVG area chart of elevation over distance, each section coloured like
// the map draws its way (T1 orange, T2 blue, T3 red, T4-T6 black with white dots on T5 and T6,
// via ferratas grey, tracks brown, ...). Hovering the
// chart reports a distance (the planner shows that point on the map); highlight() marks a
// distance from outside.
import { formatDistance } from "./stats.ts";
import { WAY_KINDS, type WayKind } from "./waytype.ts";

const DEFAULT_COLOR = "#0000FF";

const NS = "http://www.w3.org/2000/svg";
const PAD = { left: 38, right: 8, top: 8, bottom: 20 };

export interface ProfileData {
  dist: number[];
  /** Elevation per point; undefined where unknown. */
  ele: (number | undefined)[];
  /** Kind of way of the segment ending at each point; without it the chart is one colour. */
  kinds?: (WayKind | undefined)[];
}

export class ProfileChart extends EventTarget {
  readonly element: HTMLElement;
  private svg: SVGSVGElement;
  private cursor: SVGGElement;
  private data?: ProfileData;
  /** clientX of the pointer while it is over the chart. */
  private pointerX?: number;
  private scale?: { x: (d: number) => number; y: (e: number) => number; inv: (px: number) => number };

  constructor() {
    super();
    this.element = document.createElement("div");
    this.element.className = "elevate-profile";
    this.svg = document.createElementNS(NS, "svg");
    this.element.append(this.svg);
    this.cursor = document.createElementNS(NS, "g");
    // Pointer events: a finger sliding along the chart scrubs it too (the CSS leaves vertical
    // pans to the page). The point stays marked after the finger lifts.
    this.svg.addEventListener("pointermove", (e) => this.onMove(e));
    this.svg.addEventListener("pointerdown", (e) => this.onMove(e));
    this.svg.addEventListener("pointerup", (e) => {
      if (e.pointerType !== "mouse") this.pointerX = undefined;
    });
    this.svg.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      this.pointerX = undefined;
      this.highlight(undefined);
      this.dispatchEvent(new CustomEvent("hover", { detail: null }));
    });
    new ResizeObserver(() => this.render()).observe(this.element);
  }

  setData(data: ProfileData | undefined): void {
    this.data = data && data.ele.some((e) => e !== undefined) ? data : undefined;
    this.element.hidden = !this.data;
    this.render();
    // The hovered point belongs to the old data: show the point under the pointer on the new
    // data, or nothing. (A hidden chart gets no mouseleave, so this is the only place to clear it.)
    if (this.data && this.pointerX !== undefined) this.pointAt(this.pointerX);
    else {
      this.pointerX = undefined;
      this.highlight(undefined);
      this.dispatchEvent(new CustomEvent("hover", { detail: null }));
    }
  }

  /** Index of the point nearest to a distance. */
  indexAt(d: number): number {
    const dist = this.data?.dist ?? [];
    let lo = 0;
    let hi = dist.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dist[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && d - dist[lo - 1] < dist[lo] - d ? lo - 1 : lo;
  }

  highlight(d: number | undefined): void {
    this.cursor.replaceChildren();
    if (d === undefined || !this.data || !this.scale) return;
    const i = this.indexAt(d);
    const e = this.data.ele[i];
    const x = this.scale.x(this.data.dist[i]);
    const { height } = this.size();
    this.cursor.append(el("line", { x1: x, x2: x, y1: PAD.top, y2: height - PAD.bottom, class: "cursor" }));
    if (e !== undefined) {
      const y = this.scale.y(e);
      this.cursor.append(el("circle", { cx: x, cy: y, r: 3.5, class: "dot" }));
      const label = el("text", { x: x + 6, y: Math.max(PAD.top + 10, y - 6), class: "tip" });
      const kind = this.data.kinds?.[Math.max(1, i)];
      label.textContent = `${formatDistance(this.data.dist[i])} · ${Math.round(e)} m${kind ? ` · ${WAY_KINDS[kind].label}` : ""}`;
      this.cursor.append(label);
      // Beside the point, on the side with more room, but never over the elevation axis or past
      // the right edge.
      const { width } = this.size();
      const w = label.getComputedTextLength?.() ?? 0;
      const left = x > width / 2 ? x - 6 - w : x + 6;
      label.setAttribute("x", String(Math.max(PAD.left + 2, Math.min(width - PAD.right - w, left))));
    }
  }

  private size() {
    return { width: this.element.clientWidth, height: this.element.clientHeight };
  }

  private onMove(e: PointerEvent): void {
    this.pointerX = e.clientX;
    this.pointAt(e.clientX);
  }

  private pointAt(clientX: number): void {
    if (!this.scale || !this.data) return;
    const rect = this.svg.getBoundingClientRect();
    const d = Math.max(0, Math.min(this.data.dist.at(-1)!, this.scale.inv(clientX - rect.left)));
    this.highlight(d);
    this.dispatchEvent(new CustomEvent("hover", { detail: this.data.dist[this.indexAt(d)] }));
  }

  private render(): void {
    this.svg.replaceChildren();
    const data = this.data;
    const { width, height } = this.size();
    if (!data || width < 50 || height < 40) return;
    this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const known = data.ele.filter((e): e is number => e !== undefined);
    const total = data.dist.at(-1) || 1;
    let lo = Math.min(...known);
    let hi = Math.max(...known);
    const span = Math.max(hi - lo, 50);
    const step = niceStep(span / 4);
    lo = Math.floor((lo - span * 0.05) / step) * step;
    hi = Math.ceil((hi + span * 0.05) / step) * step;
    const w = width - PAD.left - PAD.right;
    const h = height - PAD.top - PAD.bottom;
    const x = (d: number) => PAD.left + (d / total) * w;
    const y = (e: number) => PAD.top + (1 - (e - lo) / (hi - lo)) * h;
    this.scale = { x, y, inv: (px) => ((px - PAD.left) / w) * total };

    // Grid and axes.
    for (let v = lo; v <= hi + 1e-6; v += step) {
      this.svg.append(el("line", { x1: PAD.left, x2: width - PAD.right, y1: y(v), y2: y(v), class: "grid" }));
      const t = el("text", { x: PAD.left - 5, y: y(v) + 3.5, "text-anchor": "end", class: "axis" });
      t.textContent = `${v}`;
      this.svg.append(t);
    }
    const dStep = niceStep(total / Math.max(2, Math.floor(w / 90)));
    for (let d = 0; d <= total + 1e-6; d += dStep) {
      const t = el("text", { x: x(d), y: height - 6, "text-anchor": "middle", class: "axis" });
      t.textContent = d === 0 ? "0" : d >= 1000 ? `${+(d / 1000).toFixed(1)} km` : `${d} m`;
      this.svg.append(t);
    }

    // One area and line per run of the same kind of way; gaps where elevation is unknown.
    const kind = (i: number) => data.kinds?.[i];
    const color = (k: WayKind | undefined) => (k ? WAY_KINDS[k].color : DEFAULT_COLOR);
    const base = y(lo);
    let i = 1;
    while (i < data.ele.length) {
      if (data.ele[i - 1] === undefined || data.ele[i] === undefined) {
        i++;
        continue;
      }
      const k = kind(i);
      const c = color(k);
      const pts: string[] = [`${x(data.dist[i - 1])},${y(data.ele[i - 1]!)}`];
      while (i < data.ele.length && data.ele[i] !== undefined && kind(i) === k) {
        pts.push(`${x(data.dist[i])},${y(data.ele[i]!)}`);
        i++;
      }
      const first = pts[0].split(",")[0];
      const last = pts[pts.length - 1].split(",")[0];
      this.svg.append(
        el("path", { d: `M${first},${base}L${pts.join("L")}L${last},${base}Z`, class: "area", fill: c }),
        el("path", { d: `M${pts.join("L")}`, class: "line", stroke: c }),
      );
      if (k && WAY_KINDS[k].dots) this.svg.append(el("path", { d: `M${pts.join("L")}`, class: "line dots" }));
    }
    this.svg.append(this.cursor);
  }
}

function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}
