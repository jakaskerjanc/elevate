// Ground: background, landcover, landuse (Elevate "landcover" rules), and the overlays Elevate
// draws above water: protected areas and military areas ("special areas").
import { palette as c } from "./palette.ts";
import { img } from "./sprites.ts";
import { SOURCE, argb, classIn, mfLine, mz, subclassIn, type Expr, type Layer } from "./util.ts";

const LANDCOVER = { source: SOURCE, "source-layer": "landcover" } as const;
const LANDUSE = { source: SOURCE, "source-layer": "landuse" } as const;

/** Layer zoom range for Mapsforge zooms Zmin..Zmax (inclusive). */
export function zooms(Zmin?: number, Zmax?: number): { minzoom?: number; maxzoom?: number } {
  return {
    ...(Zmin !== undefined ? { minzoom: mz(Zmin) } : {}),
    ...(Zmax !== undefined ? { maxzoom: mz(Zmax) + 1 } : {}),
  };
}

/**
 * An Elevate area pattern that switches image size with zoom: sizes = { Z: height, ... } from
 * that Mapsforge zoom on. Returns a fill-pattern expression.
 */
export function patternBySize(file: string | Expr, sizes: Record<number, number>): Expr {
  const Zs = Object.keys(sizes).map(Number).sort((a, b) => a - b);
  const image = (h: number): Expr | string =>
    typeof file === "string"
      ? img(file, h)
      : (["match", file, ...patternChoices(h)] as unknown as Expr);
  const steps = Zs.slice(1).flatMap((Z) => [mz(Z), image(sizes[Z])]);
  return (steps.length ? ["step", ["zoom"], image(sizes[Zs[0]]), ...steps] : image(sizes[Zs[0]])) as Expr;
}

// Forest patterns by leaf type, for patternBySize with an expression.
const leafType: Expr = ["coalesce", ["get", "leaf_type"], "mixed"];
function patternChoices(h: number): unknown[] {
  return [
    "needleleaved", img("p_wood-coniferous", h),
    "broadleaved", img("p_wood-deciduous", h),
    img("p_wood-mixed", h),
  ];
}

const fill = (id: string, src: typeof LANDCOVER | typeof LANDUSE | typeof PISTE, filter: Expr, color: string, z: ReturnType<typeof zooms> = {}): Layer => ({
  id,
  type: "fill",
  ...src,
  ...z,
  filter,
  paint: { "fill-color": argb(color), "fill-antialias": false },
});

const pattern = (id: string, src: typeof LANDCOVER | typeof LANDUSE | { source: string; "source-layer": string }, filter: Expr, file: string | Expr, sizes: Record<number, number>, z: ReturnType<typeof zooms>): Layer => ({
  id,
  type: "fill",
  ...src,
  ...z,
  filter,
  paint: { "fill-pattern": patternBySize(file, sizes) as never },
});

const outline = (id: string, src: typeof LANDCOVER | typeof LANDUSE, filter: Expr, stroke: string, width: number, z: ReturnType<typeof zooms>): Layer => ({
  id,
  type: "line",
  ...src,
  ...z,
  filter,
  layout: { "line-join": "round" },
  paint: mfLine(stroke, width),
});

const PISTE = { source: SOURCE, "source-layer": "piste" } as const;
const polygon: Expr = ["==", ["geometry-type"], "Polygon"];
const line = (id: string, src: typeof PISTE, filter: Expr, paint: ReturnType<typeof mfLine>, z: ReturnType<typeof zooms>, cap: "butt" | "round" = "round"): Layer => ({
  id,
  type: "line",
  ...src,
  ...z,
  filter,
  layout: { "line-join": "round", "line-cap": cap },
  paint,
});

const settlement = classIn("residential", "suburb", "quarter", "neighbourhood");
const commercial = classIn("retail", "commercial", "industrial");
const otherBuiltUp = classIn("garages", "railway");
const school = classIn("school", "college", "university", "kindergarten");
const rock = ["all", classIn("rock"), subclassIn("bare_rock", "rock")] as Expr;
const scree = ["all", classIn("rock"), ["!", subclassIn("bare_rock", "rock")]] as Expr;
const meadow = ["all", classIn("grass"), subclassIn("meadow", "grass", "grassland", "tundra")] as Expr;
const greenLeisure = ["all", classIn("grass"), subclassIn("park", "village_green", "garden", "recreation_ground", "flowerbed")] as Expr;

const openLand = [
  "meadow", "grass", "grassland", "field", "farm", "farmland", "rock", "heath", "scrub", "fell", "scree", "shingle", "glacier",
  "beach", "sand", "desert", "orchard", "vineyard", "plant_nursery", "garden", "village_green", "common", "allotments",
  "greenfield", "golf_course",
];

export const base: Layer[] = [
  { id: "background", type: "background", paint: { "background-color": argb(c.land) } },

  // Built-up land: one grey up to Z13, then pale tints by use.
  fill("landuse-settlement-low", LANDUSE, ["any", settlement, commercial], c.settlementLow, zooms(10, 13)),
  fill("landuse-other-low", LANDUSE, otherBuiltUp, c.settlementLow, zooms(12, 13)),
  fill("landuse-residential", LANDUSE, settlement, c.residential, zooms(14)),
  fill("landuse-retail", LANDUSE, classIn("retail"), c.retail, zooms(14)),
  fill("landuse-industrial", LANDUSE, ["any", classIn("commercial", "industrial"), otherBuiltUp], c.industrial, zooms(14)),
  fill("landuse-school", LANDUSE, school, "#BBFCF7E3", zooms(14)),
  outline("landuse-school-outline", LANDUSE, school, "#CC7466", 0.15, zooms(14)),

  // Forest: flat green up to Z13, leaf-type patterns from Z14.
  fill("landcover-wood", LANDCOVER, classIn("wood"), c.wood, zooms(8, 13)),
  outline("landcover-wood-outline", LANDCOVER, classIn("wood"), c.wood, 0.2, zooms(8, 13)),
  pattern("landcover-wood-pattern", LANDCOVER, classIn("wood"), leafType, { 14: 64, 17: 128 }, zooms(14)),

  // Open land: blanked out at every zoom, so meadows and rock drawn inside a forest polygon show
  // as clearings (Elevate draws them in the land colour above the forest).
  fill("landcover-open", LANDCOVER, subclassIn(...openLand), c.land, zooms()),
  fill("landuse-open", LANDUSE, classIn("quarry", "cemetery", "grave_yard"), c.land, zooms()),
  // Open land.
  fill("landcover-meadow", LANDCOVER, meadow, c.meadow, zooms(13)),
  fill("landcover-farmland", LANDCOVER, ["all", classIn("farmland"), subclassIn("farmland", "farm")], c.farmland, zooms(13)),
  pattern("landcover-orchard", LANDCOVER, subclassIn("orchard"), "p_orchard", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  pattern("landcover-vineyard", LANDCOVER, subclassIn("vineyard"), "p_vineyard", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  pattern("landcover-plant-nursery", LANDCOVER, subclassIn("plant_nursery"), "p_plant_nursery", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  fill("landcover-park", LANDCOVER, greenLeisure, c.park, zooms(14)),
  outline("landcover-park-outline", LANDCOVER, greenLeisure, c.parkLine, 0.2, zooms(14)),
  fill("landcover-allotments", LANDCOVER, subclassIn("allotments"), c.allotments, zooms(14)),
  fill("landcover-golf", LANDCOVER, subclassIn("golf_course"), "#66D3EBD9", zooms(14)),
  pattern("landcover-marsh", LANDCOVER, classIn("wetland"), "p_marsh", { 13: 16, 15: 32, 17: 64 }, zooms(13)),
  pattern("landcover-heath", LANDCOVER, subclassIn("heath"), "p_heath", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  pattern("landcover-scrub", LANDCOVER, subclassIn("scrub", "shrubbery"), "p_scrub", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  pattern("landcover-fell", LANDCOVER, subclassIn("fell"), "p_fell", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  pattern("landcover-rock", LANDCOVER, rock, "p_rock", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  pattern("landcover-scree", LANDCOVER, scree, "p_scree", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  fill("landcover-sand", LANDCOVER, classIn("sand"), c.sand, zooms(12)),

  // Glaciers: flat up to Z13, then a pattern.
  fill("landcover-glacier", LANDCOVER, classIn("ice"), c.glacier, zooms(undefined, 13)),
  pattern("landcover-glacier-pattern", LANDCOVER, classIn("ice"), "p_glacier", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  {
    id: "landcover-glacier-outline",
    type: "line",
    ...LANDCOVER,
    filter: classIn("ice"),
    paint: mfLine(c.glacierLine, { 0: 0.8, 14: 0.5, 17: 0.3 }),
  },

  // Quarries, cemeteries, sports pitches.
  pattern("landuse-quarry-pattern", LANDUSE, classIn("quarry"), "p_scree", { 14: 16, 15: 32, 17: 64 }, zooms(14)),
  fill("landuse-quarry", LANDUSE, classIn("quarry"), c.quarry, zooms(14)),
  outline("landuse-quarry-outline", LANDUSE, classIn("quarry"), c.quarryLine, 0.2, zooms(14)),
  pattern("landuse-cemetery", LANDUSE, classIn("cemetery", "grave_yard"), "p_cemetery", { 14: 16, 15: 32, 16: 64 }, zooms(14)),
  outline("landuse-cemetery-outline", LANDUSE, classIn("cemetery", "grave_yard"), "#E4E4E4", 0.15, zooms(14)),
  fill("landuse-pitch", LANDUSE, classIn("pitch", "playground", "stadium", "track"), c.pitch, zooms(14)),
  outline("landuse-pitch-outline", LANDUSE, classIn("pitch", "playground", "stadium", "track"), c.pitchLine, 0.2, zooms(14)),

  // Ski pistes (Elevate "pistes"): downhill pistes are wide translucent bands, or areas when
  // mapped as closed ways; nordic and sled pistes are thin dashed lines.
  fill("piste-downhill-area", PISTE, ["all", classIn("downhill"), polygon], "#5598F5FF", zooms(14)),
  line("piste-downhill", PISTE, ["all", classIn("downhill"), ["!", polygon]], mfLine("#5598F5FF", 4), zooms(14)),
  line("piste-downhill-outline", PISTE, ["all", classIn("downhill"), polygon], mfLine("#5598F5FF", 1.2), zooms(14)),
  line("piste-nordic", PISTE, classIn("nordic"), mfLine("#5598F5FF", 0.6, { dash: [20, 15] }), zooms(14), "butt"),
  fill("piste-sled-area", PISTE, ["all", classIn("sled"), polygon], "#1598F5FF", zooms(14)),
  line("piste-sled", PISTE, classIn("sled"), mfLine("#8098F5FF", 1.2, { dash: [0, 1, 5, 7] }), zooms(14), "butt"),
];

// Drawn above water and waterways, below buildings and roads.
const PARK = { source: SOURCE, "source-layer": "park" } as const;
export const specialAreas: Layer[] = [
  fill("landuse-military", LANDUSE, classIn("military"), "#10DF003F", zooms(12)),
  pattern("landuse-military-pattern", LANDUSE, classIn("military"), "p_military", { 12: 16, 14: 32, 15: 64 }, zooms(12)),
  outline("landuse-military-outline", LANDUSE, classIn("military"), "#48A82622", 0.7, zooms(15)),

  { id: "protected-area-z7", type: "fill", ...PARK, ...zooms(7, 7), paint: { "fill-color": argb("#80C0FFBF"), "fill-antialias": false } },
  { id: "protected-area-low", type: "fill", ...PARK, ...zooms(8, 10), paint: { "fill-color": argb(c.protectedLow), "fill-antialias": false } },
  {
    id: "protected-area-pattern",
    type: "fill",
    ...PARK,
    ...zooms(8),
    paint: {
      "fill-pattern": [
        "step", ["zoom"],
        img("p_nature-reserve", 16),
        mz(14), img("p_nature-reserve", 32),
        mz(15), img("p_nature-reserve", 64),
        mz(16), img("p_nature-reserve-thin", 128),
      ] as never,
    },
  },
  {
    id: "protected-area-outline",
    type: "line",
    ...PARK,
    ...zooms(15),
    layout: { "line-join": "round" },
    paint: mfLine(c.protectedLine, 0.7, { dash: [15, 5, 5, 5] }),
  },
];
