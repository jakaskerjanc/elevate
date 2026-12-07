// Contour lines (Elevate "contour lines", its "mountains" variant): 10 m lines from Z15, 50 m
// from Z10, 500 m always; labels on 500 m lines from Z13 and on 50 m lines from Z15. The lines are
// traced from the DEM in the browser; web/src/dem.ts sets the interval each zoom gets (keep it in
// step with these).
import { zooms } from "./base.ts";
import { fonts, palette as c } from "./palette.ts";
import { argb, mfHalo, mfLine, mz, type Expr, type Layer } from "./util.ts";

export const CONTOURS = "contours";
const CONTOUR = { source: CONTOURS, "source-layer": "contour" } as const;
const every = (m: number): Expr => ["==", ["%", ["get", "ele"], m], 0];
const minor: Expr = ["!", every(50)];
const medium: Expr = ["all", every(50), ["!", every(500)]];
const major: Expr = every(500);

const contour = (id: string, filter: Expr, width: Record<number, number>, z: ReturnType<typeof zooms>): Layer => ({
  id,
  type: "line",
  ...CONTOUR,
  ...z,
  filter,
  layout: { "line-join": "round" },
  paint: mfLine(c.contour, width),
});

export const contours: Layer[] = [
  contour("contour-minor", minor, { 15: 0.12, 16: 0.08, 17: 0.06 }, zooms(15)),
  contour("contour-medium", medium, { 10: 0.2, 14: 0.15, 15: 0.3, 16: 0.2, 17: 0.15 }, zooms(10)),
  contour("contour-major", major, { 0: 0.3, 10: 0.5, 14: 0.4, 15: 0.3, 16: 0.2, 17: 0.15 }, {}),
];

export const contourLabels: Layer[] = [
  {
    id: "contour-label",
    type: "symbol",
    ...CONTOUR,
    ...zooms(13),
    filter: ["any", major, ["all", medium, [">=", ["zoom"], mz(15)]]],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": ["step", ["zoom"], 150, mz(16), 200] as never,
      "text-field": ["to-string", ["get", "ele"]],
      "text-font": fonts.bold,
      "text-size": ["step", ["zoom"], 8, mz(16), 9] as never,
      "text-max-angle": 25,
      "text-padding": 0,
    },
    paint: {
      "text-color": argb(c.contourText),
      ...mfHalo(c.halo, 1),
      "text-halo-width": ["step", ["zoom"], 0.5, mz(16), 1] as never,
    },
  },
];
