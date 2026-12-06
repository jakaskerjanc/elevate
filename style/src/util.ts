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

/** "\n2864 m" when the feature has `ele`, else "". */
export const elevationLine: Expr = [
  "case",
  ["has", "ele"],
  ["concat", ["case", ["==", localName, ""], "", "\n"], ["to-string", ["get", "ele"]], " m"],
  "",
];
