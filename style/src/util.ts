import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
} from "@maplibre/maplibre-gl-style-spec";
import { fonts } from "./palette.ts";

export type Layer = LayerSpecification;
export type Expr = ExpressionSpecification;
export type Filter = FilterSpecification;

export const SOURCE = "openmaptiles";

/** Exponential zoom ramp: zoomRamp(1.4, [[10, 1], [16, 8]]). */
export function zoomRamp(base: number, stops: [number, number][]): Expr {
  return ["interpolate", ["exponential", base], ["zoom"], ...stops.flat()] as Expr;
}

/** Linear zoom ramp for opacities and other bounded values. */
export function zoomLinear(stops: [number, number][]): Expr {
  return ["interpolate", ["linear"], ["zoom"], ...stops.flat()] as Expr;
}

export function classIn(...classes: string[]): Expr {
  return ["in", ["get", "class"], ["literal", classes]];
}

export function subclassIn(...classes: string[]): Expr {
  return ["in", ["get", "subclass"], ["literal", classes]];
}

/** Primary label: the local (Slovenian) name. Stock tilemaker writes OSM `name` to `name:latin`. */
export const localName: Expr = ["coalesce", ["get", "name:latin"], ["get", "name"], ""];

const hasDistinctEnglish: Expr = [
  "all",
  ["has", "name:en"],
  ["!=", ["get", "name:en"], localName],
];

/** Local name, plus a smaller italic English line when OSM has a different `name:en`. */
export function bilingualLabel(extra?: { text: Expr; scale?: number }): Expr {
  const sections: unknown[] = [
    localName,
    {},
    ["case", hasDistinctEnglish, ["concat", "\n", ["get", "name:en"]], ""],
    { "font-scale": 0.8, "text-font": ["literal", fonts.italic] },
  ];
  if (extra) sections.push(extra.text, { "font-scale": extra.scale ?? 0.85 });
  return ["format", ...sections] as Expr;
}

// ---------------------------------------------------------------- Elevate (Mapsforge) units
// The style ports the Elevate theme, which Mapsforge draws on 256-px tiles. At Mapsforge zoom Z
// the ground resolution is that of MapLibre zoom Z - 1, so every Elevate zoom here is written as
// `Z` and converted with `mz()`. Mapsforge multiplies stroke widths and offsets (not dashes) by
// 1.5 per zoom above 12.

/** MapLibre zoom for Mapsforge zoom Z. */
export const mz = (Z: number) => Z - 1;

const strokeScale = (Z: number) => 1.5 ** Math.max(Z - 12, 0);

/** A value that is constant, or changes at Mapsforge zooms: { 12: 1.4, 14: 0.95 } (from 12, from 14). */
export type PerZoom = number | Record<number, number>;

function valueAt(v: PerZoom, Z: number): number {
  if (typeof v === "number") return v;
  const keys = Object.keys(v).map(Number).sort((a, b) => a - b);
  let out = v[keys[0]];
  for (const k of keys) if (k <= Z) out = v[k];
  return out;
}

/** MapLibre zooms at which widths are evaluated; they interpolate linearly in between. */
const ZOOMS = Array.from({ length: 17 }, (_, i) => i + 4);
const round = (x: number) => Math.round(x * 100) / 100;

/** Pixel width of an Elevate stroke at MapLibre zoom z. */
export const mfPx = (w: PerZoom, z: number) => round(valueAt(w, z + 1) * strokeScale(z + 1));

/** An Elevate stroke-width (or dy) as a MapLibre width (or line-offset) expression. */
export function mfWidth(w: PerZoom): Expr {
  return ["interpolate", ["linear"], ["zoom"], ...ZOOMS.flatMap((z) => [z, mfPx(w, z)])] as Expr;
}

/**
 * An Elevate stroke-dasharray (pixels, not scaled by zoom) as a MapLibre line-dasharray, which
 * counts in line widths: one array per zoom.
 */
export function mfDash(dash: number[], w: PerZoom): Expr {
  const at = (z: number) => ["literal", dash.map((d) => round(Math.max(d, 0.01) / Math.max(mfPx(w, z), 0.05)))];
  return ["step", ["zoom"], at(ZOOMS[0]), ...ZOOMS.slice(1).flatMap((z) => [z, at(z)])] as Expr;
}

/** Mapsforge colour (#RRGGBB or #AARRGGBB) as CSS. */
export function argb(hex: string): string {
  if (hex.length !== 9) return hex.toLowerCase();
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `rgba(${n(3)},${n(5)},${n(7)},${round(n(1) / 255)})`;
}

/** Paint for one Elevate <line>: colour, width, optional dashes and offset. */
export function mfLine(stroke: string, width: PerZoom, opts: { dash?: number[]; dy?: PerZoom } = {}) {
  return {
    "line-color": argb(stroke),
    "line-width": mfWidth(width),
    ...(opts.dash ? { "line-dasharray": mfDash(opts.dash, width) } : {}),
    ...(opts.dy !== undefined ? { "line-offset": mfWidth(opts.dy) } : {}),
  };
}

/** Text halo for an Elevate caption: Mapsforge strokes the glyph outline, so half of it shows. */
export function mfHalo(stroke: string, strokeWidth: number) {
  return { "text-halo-color": argb(stroke), "text-halo-width": strokeWidth / 2 };
}
