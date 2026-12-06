// Labels and icons: places, water, roads, protected areas, peaks, POIs.
// Names are bilingual: the local name, plus a smaller italic English line when OSM has one that differs.
import { fonts, palette as c } from "./palette.ts";
import { SOURCE, bilingualLabel, classIn, elevationLine, localName, zoomRamp, type Expr, type Layer } from "./util.ts";

const halo = { "text-halo-color": c.halo, "text-halo-width": 1.3, "text-halo-blur": 0.4 } as const;

// ---------------------------------------------------------------- POIs
// One "kind" per drawn POI, derived from the OMT class/subclass. Each kind has an icon
// (sprite name, from style/icons) and a zoom tier.
const kinds = {
  hut: { icon: "lodging", color: c.hut, tier: 12, huts: true },
  shelter: { icon: "shelter", color: c.hut, tier: 12, huts: true },
  viewpoint: { icon: "viewpoint", color: c.poi, tier: 12 },
  drinking_water: { icon: "drinking-water", color: c.waterText, tier: 13 },
  campsite: { icon: "campsite", color: c.poi, tier: 13 },
  station: { icon: "rail", color: c.transit, tier: 13 },
  aerialway_station: { icon: "aerialway", color: c.transit, tier: 13 },
  castle: { icon: "castle", color: c.poi, tier: 14 },
  church: { icon: "religious-christian", color: c.poi, tier: 15 },
  parking: { icon: "parking", color: c.transit, tier: 15 },
  attraction: { icon: "attraction", color: c.poi, tier: 15 },
  monument: { icon: "monument", color: c.poi, tier: 15 },
  picnic: { icon: "picnic-site", color: c.poi, tier: 15 },
  information: { icon: "information", color: c.poi, tier: 15 },
  lodging: { icon: "lodging", color: c.poi, tier: 15 },
  restaurant: { icon: "restaurant", color: c.poi, tier: 16 },
  cafe: { icon: "cafe", color: c.poi, tier: 16 },
  bar: { icon: "beer", color: c.poi, tier: 16 },
  bus: { icon: "bus", color: c.transit, tier: 16 },
  toilet: { icon: "toilet", color: c.poi, tier: 16 },
} as const;
type Kind = keyof typeof kinds;

const poiKind: Expr = [
  "match",
  ["get", "subclass"],
  "alpine_hut", "hut",
  "viewpoint", "viewpoint",
  ["station", "halt"], ["match", ["get", "class"], "aerialway", "aerialway_station", "railway", "station", ""],
  [
    "match",
    ["get", "class"],
    "shelter", "shelter",
    "drinking_water", "drinking_water",
    "campsite", "campsite",
    "castle", "castle",
    "place_of_worship", "church",
    "parking", "parking",
    "attraction", "attraction",
    "monument", "monument",
    "picnic_site", "picnic",
    "information", "information",
    "lodging", "lodging",
    ["restaurant", "fast_food"], "restaurant",
    "cafe", "cafe",
    "beer", "bar",
    "bus", "bus",
    "toilets", "toilet",
    "",
  ],
];

function kindMatch(pick: (k: (typeof kinds)[Kind]) => string, fallback: string): Expr {
  const pairs = (Object.keys(kinds) as Kind[]).flatMap((k) => [k, pick(kinds[k])]);
  return ["match", poiKind, ...pairs, fallback] as Expr;
}

const kindNames = Object.keys(kinds) as Kind[];
const isHut = (k: Kind) => "huts" in kinds[k];

function poiLayer(id: string, minzoom: number, members: Kind[]): Layer {
  return {
    id,
    type: "symbol",
    source: SOURCE,
    "source-layer": "poi",
    minzoom,
    filter: ["in", poiKind, ["literal", members]],
    layout: {
      "icon-image": kindMatch((k) => k.icon, ""),
      "icon-size": zoomRamp(1.2, [[12, 0.8], [16, 1.1]]),
      "text-field": localName,
      "text-font": fonts.regular,
      "text-size": 11,
      "text-anchor": "top",
      "text-offset": [0, 0.9],
      "text-max-width": 8,
      "text-optional": true,
      "symbol-sort-key": ["get", "rank"],
    },
    paint: {
      "icon-color": kindMatch((k) => k.color, c.poi),
      "icon-halo-color": "#ffffff",
      "icon-halo-width": 1.5,
      "text-color": members.some(isHut) ? c.hut : c.textMuted,
      ...halo,
    },
  };
}

const tiers = [...new Set(kindNames.filter((k) => !isHut(k)).map((k) => kinds[k].tier))].sort((a, b) => a - b);
const poiLayers: Layer[] = tiers.map((tier) =>
  poiLayer(`poi-z${tier}`, tier, kindNames.filter((k) => !isHut(k) && kinds[k].tier === tier)),
);
// Huts and shelters get their own layer so they can outrank summit labels (see `labels` below).
const hutLayer = poiLayer("poi-huts", 12, kindNames.filter(isHut));

// ---------------------------------------------------------------- peaks
const peaks: Layer[] = [
  {
    id: "peak",
    type: "symbol",
    source: SOURCE,
    "source-layer": "mountain_peak",
    minzoom: 11,
    // Unnamed peaks only from z13: at z11-12 they are just noise.
    filter: ["all", classIn("peak", "volcano"), ["any", [">=", ["zoom"], 13], ["has", "name:latin"]]],
    layout: {
      "icon-image": "triangle",
      "icon-size": zoomRamp(1.2, [[11, 0.5], [14, 0.7], [16, 0.8]]),
      "text-field": bilingualLabel({ text: elevationLine }),
      "text-font": fonts.italic,
      "text-size": zoomRamp(1.2, [[11, 10], [14, 12], [16, 13]]),
      "text-variable-anchor": ["top", "bottom", "right", "left"],
      "text-radial-offset": 0.6,
      "text-max-width": 9,
      // A peak shows with its label or not at all; bare triangles just add noise.
      "symbol-sort-key": ["-", 0, ["coalesce", ["get", "ele"], 0]],
    },
    paint: { "icon-color": c.peak, "text-color": c.peak, ...halo },
  },
  {
    id: "saddle",
    type: "symbol",
    source: SOURCE,
    "source-layer": "mountain_peak",
    minzoom: 13,
    filter: ["all", classIn("saddle"), ["has", "name:latin"]],
    layout: {
      "text-field": bilingualLabel({ text: elevationLine }),
      "text-font": fonts.italic,
      "text-size": 11,
      "text-max-width": 9,
      "symbol-sort-key": ["-", 0, ["coalesce", ["get", "ele"], 0]],
    },
    paint: { "text-color": c.saddle, ...halo },
  },
];

// ---------------------------------------------------------------- water, roads, parks
const lineLabels: Layer[] = [
  {
    id: "waterway-label",
    type: "symbol",
    source: SOURCE,
    "source-layer": "waterway",
    minzoom: 11,
    filter: ["any", classIn("river", "canal"), [">=", ["zoom"], 14]],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 400,
      "text-field": localName,
      "text-font": fonts.italic,
      "text-size": zoomRamp(1.2, [[11, 10], [16, 13]]),
      "text-letter-spacing": 0.05,
    },
    paint: { "text-color": c.waterText, ...halo },
  },
  {
    id: "road-label",
    type: "symbol",
    source: SOURCE,
    "source-layer": "transportation_name",
    minzoom: 13,
    filter: ["all", ["has", "name:latin"], ["!", classIn("path", "track", "rail", "transit", "aerialway", "ferry")]],
    layout: {
      "symbol-placement": "line",
      "text-field": localName,
      "text-font": fonts.regular,
      "text-size": zoomRamp(1.2, [[13, 10], [16, 12]]),
    },
    paint: { "text-color": c.roadText, ...halo },
  },
  {
    id: "road-ref",
    type: "symbol",
    source: SOURCE,
    "source-layer": "transportation_name",
    minzoom: 8,
    maxzoom: 14,
    filter: ["all", ["has", "ref"], classIn("motorway", "trunk", "primary")],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 350,
      "text-field": ["get", "ref"],
      "text-font": fonts.bold,
      "text-size": 10,
      "text-rotation-alignment": "viewport",
    },
    paint: { "text-color": "#ffffff", "text-halo-color": ["match", ["get", "class"], "motorway", c.motorwayCasing, c.primaryCasing], "text-halo-width": 2.5 },
  },
  {
    id: "park-label",
    type: "symbol",
    source: SOURCE,
    "source-layer": "park",
    minzoom: 9,
    filter: ["has", "name:latin"],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 700,
      "text-field": localName,
      "text-font": fonts.italic,
      "text-size": 11,
      "text-offset": [0, 1],
    },
    paint: { "text-color": c.park, ...halo },
  },
];

const waterNames: Layer[] = [
  {
    id: "water-name",
    type: "symbol",
    source: SOURCE,
    "source-layer": "water_name",
    filter: ["has", "name:latin"],
    layout: {
      "text-field": bilingualLabel(),
      "text-font": fonts.italic,
      "text-size": 12,
      "text-max-width": 7,
    },
    paint: { "text-color": c.waterText, ...halo },
  },
];

// ---------------------------------------------------------------- places
interface PlaceClass {
  id: string;
  classes: string[];
  minzoom: number;
  maxzoom?: number;
  size: [number, number][];
  font: string[];
  color: string;
}

const places: PlaceClass[] = [
  { id: "locality", classes: ["locality", "isolated_dwelling", "farm"], minzoom: 13, size: [[13, 10], [16, 12]], font: fonts.italic, color: c.textMuted },
  { id: "hamlet", classes: ["hamlet"], minzoom: 13, size: [[13, 10], [16, 13]], font: fonts.regular, color: c.textMuted },
  { id: "suburb", classes: ["suburb", "quarter", "neighbourhood"], minzoom: 12, size: [[12, 10], [16, 13]], font: fonts.regular, color: c.textMuted },
  { id: "village", classes: ["village"], minzoom: 10, size: [[10, 10], [13, 12], [16, 15]], font: fonts.regular, color: c.text },
  { id: "town", classes: ["town"], minzoom: 7, size: [[7, 10], [10, 13], [14, 17]], font: fonts.regular, color: c.text },
  { id: "city", classes: ["city"], minzoom: 5, size: [[5, 11], [9, 15], [14, 21]], font: fonts.bold, color: c.text },
  { id: "country", classes: ["country"], minzoom: 4, maxzoom: 9, size: [[4, 11], [8, 16]], font: fonts.bold, color: c.textMuted },
];

const placeLabels: Layer[] = places.map((p) => ({
  id: `place-${p.id}`,
  type: "symbol",
  source: SOURCE,
  "source-layer": "place",
  minzoom: p.minzoom,
  ...(p.maxzoom ? { maxzoom: p.maxzoom } : {}),
  filter: classIn(...p.classes),
  layout: {
    "text-field": bilingualLabel(),
    "text-font": p.font,
    "text-size": zoomRamp(1.2, p.size),
    "text-max-width": 8,
    "text-letter-spacing": p.id === "country" || p.id === "suburb" ? 0.1 : 0,
    "text-transform": p.id === "country" || p.id === "suburb" ? "uppercase" : "none",
    "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
  },
  paint: { "text-color": p.color, ...halo },
}));

// Later layers are placed first and win label collisions: settlements, huts, peaks,
// other POIs, then minor place names (localities, hamlets).
const minorPlace = (l: Layer) => ["place-locality", "place-hamlet", "place-suburb"].includes(l.id);

export const labels: Layer[] = [
  ...lineLabels,
  ...waterNames,
  ...placeLabels.filter(minorPlace),
  ...poiLayers,
  ...peaks,
  hutLayer,
  ...placeLabels.filter((l) => !minorPlace(l)),
];
