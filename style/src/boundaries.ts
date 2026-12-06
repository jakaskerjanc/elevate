// Administrative borders (Elevate "administrative borders"): a wide translucent band with a thin line.
import { zooms } from "./base.ts";
import { palette as c } from "./palette.ts";
import { SOURCE, mfLine, type Expr, type Layer } from "./util.ts";

const BOUNDARY = { source: SOURCE, "source-layer": "boundary" } as const;
const level = (n: number): Expr => ["==", ["get", "admin_level"], n];

const border = (id: string, filter: Expr, paint: ReturnType<typeof mfLine>, z: ReturnType<typeof zooms>, cap: "butt" | "round" = "butt"): Layer => ({
  id,
  type: "line",
  ...BOUNDARY,
  ...z,
  filter,
  layout: { "line-join": "round", "line-cap": cap },
  paint,
});

export const boundaries: Layer[] = [
  border("border-country-low", level(2), mfLine("#666666", 2.5), zooms(undefined, 8), "round"),
  border("border-country-band", level(2), mfLine(c.borderBand, 8), zooms(9)),
  border("border-country", level(2), mfLine(c.border, 0.7), zooms(9, 13), "round"),
  border("border-country-high", level(2), mfLine("#FFFFBB", 0.3), zooms(14), "round"),
  border("border-country-high-dash", level(2), mfLine("#444444", 0.3, { dash: [15, 15] }), zooms(14)),
  border("border-region-band", level(4), mfLine(c.borderBand, { 9: 4, 14: 3 }), zooms(9)),
  border("border-region", level(4), mfLine("#A0333333", 0.7, { dash: [10, 6] }), zooms(9, 13)),
  border("border-region-high", level(4), mfLine("#C0444444", 0.2, { dash: [10, 6] }), zooms(14)),
];
