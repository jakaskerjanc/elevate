// Labels and symbols, ported from Elevate: settlements, peaks and saddles, POIs, water, roads,
// protected areas. Mapsforge places a symbol's caption above it (position="above") and the
// elevation below; here both go in one text block around the icon: "name", a blank line the
// icon sits in, then "ele".
import { zooms } from "./base.ts";
import { fonts, palette as c } from "./palette.ts";
import { img } from "./sprites.ts";
import { viaFerrata } from "./transport.ts";
import { SOURCE, argb, classIn, localName, mfHalo, mfWidth, mz, subclassIn, type Expr, type Layer } from "./util.ts";

const halo = (w = 2) => mfHalo(c.halo, w);
const ele: Expr = ["case", ["has", "ele"], ["to-string", ["get", "ele"]], ""];

/** Text block: name above the icon, elevation below (either may be empty). */
function aroundIcon(name: Expr | string, below: Expr | string, nameFont: string[], belowFont: string[], belowScale = 1): Expr {
  return [
    "format",
    name, { "text-font": ["literal", nameFont] },
    "\n \n", {},
    below, { "text-font": ["literal", belowFont], "font-scale": belowScale },
  ] as Expr;
}

// ---------------------------------------------------------------- settlements
interface Place {
  id: string;
  filter: Expr;
  bands: { Z: [number, number?]; font: string[]; size: number; halo: number }[];
}

const places: Place[] = [
  {
    id: "locality",
    filter: classIn("locality"),
    bands: [{ Z: [15], font: fonts.serifItalic, size: 12, halo: 0 }],
  },
  {
    id: "dwelling",
    filter: classIn("isolated_dwelling", "farm", "neighbourhood"),
    bands: [{ Z: [14], font: fonts.italic, size: 10, halo: 1.7 }],
  },
  {
    id: "hamlet",
    filter: classIn("hamlet", "quarter"),
    bands: [{ Z: [13], font: fonts.italic, size: 10, halo: 1.7 }],
  },
  {
    id: "suburb",
    filter: classIn("suburb"),
    bands: [{ Z: [13], font: fonts.boldItalic, size: 10, halo: 2 }],
  },
  {
    id: "village",
    filter: classIn("village"),
    bands: [
      { Z: [11, 11], font: fonts.regular, size: 10, halo: 1.7 },
      { Z: [12, 12], font: fonts.regular, size: 10, halo: 2 },
      { Z: [13], font: fonts.bold, size: 10, halo: 2 },
    ],
  },
  {
    id: "town",
    filter: classIn("town"),
    bands: [
      { Z: [8, 9], font: fonts.regular, size: 9, halo: 1.7 },
      { Z: [10, 12], font: fonts.bold, size: 11, halo: 2 },
      { Z: [13], font: fonts.bold, size: 12, halo: 2 },
    ],
  },
  {
    id: "city",
    filter: ["all", classIn("city"), ["!=", ["get", "capital"], 2]],
    bands: [
      { Z: [8, 9], font: fonts.bold, size: 10, halo: 2 },
      { Z: [10, 10], font: fonts.bold, size: 13, halo: 2 },
      { Z: [11], font: fonts.bold, size: 14, halo: 2 },
    ],
  },
  {
    id: "capital",
    filter: ["all", classIn("city"), ["==", ["get", "capital"], 2]],
    bands: [
      { Z: [6, 7], font: fonts.bold, size: 10, halo: 2 },
      { Z: [8, 9], font: fonts.bold, size: 14, halo: 2 },
      { Z: [10, 10], font: fonts.bold, size: 19, halo: 2 },
      { Z: [11], font: fonts.bold, size: 21, halo: 2 },
    ],
  },
];

const placeLayers = (list: Place[]): Layer[] => list.flatMap((p) =>
  p.bands.map((b, i): Layer => ({
    id: `place-${p.id}${p.bands.length > 1 ? `-${i}` : ""}`,
    type: "symbol",
    source: SOURCE,
    "source-layer": "place",
    ...zooms(b.Z[0], b.Z[1]),
    filter: p.filter,
    layout: {
      "text-field": localName,
      "text-font": b.font,
      "text-size": b.size,
      "text-max-width": 10,
      "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
    },
    paint: {
      "text-color": argb(p.id === "locality" ? "#888888" : c.place),
      ...(b.halo ? halo(b.halo) : {}),
    },
  })),
);

// ---------------------------------------------------------------- peaks and saddles
const PEAK = { source: SOURCE, "source-layer": "mountain_peak" } as const;
const peakFilter = classIn("peak", "volcano");
const byElevation: Expr = ["-", 0, ["coalesce", ["get", "ele"], 0]];

const peaks: Layer[] = [
  // Up to Z12: small triangle, name above.
  {
    id: "peak-low",
    type: "symbol",
    ...PEAK,
    ...zooms(9, 12),
    filter: ["all", peakFilter, ["has", "name:latin"]],
    layout: {
      "icon-image": img("s_peak_small", 8),
      "text-field": localName,
      "text-font": fonts.regular,
      "text-size": 9,
      "text-anchor": "bottom",
      "text-offset": [0, -0.85],
      "text-max-width": 12,
      "symbol-sort-key": byElevation,
    },
    paint: { "text-color": argb(c.peakText), ...halo(1.7) },
  },
  // Z13: small triangle, bold name above, elevation below.
  {
    id: "peak-z13",
    type: "symbol",
    ...PEAK,
    ...zooms(13, 13),
    filter: peakFilter,
    layout: {
      "icon-image": img("s_peak_small", 8),
      "text-field": aroundIcon(localName, ele, fonts.bold, fonts.regular, 8 / 9),
      "text-font": fonts.bold,
      "text-size": 9,
      "text-line-height": 1.1,
      "text-max-width": 12,
      "symbol-sort-key": byElevation,
    },
    paint: { "text-color": argb(c.peakText), ...halo(1.7) },
  },
  // Z14+: larger triangle, bold name and elevation.
  {
    id: "peak",
    type: "symbol",
    ...PEAK,
    ...zooms(14),
    filter: peakFilter,
    layout: {
      "icon-image": img("s_peak", 12),
      "text-field": aroundIcon(localName, ele, fonts.bold, fonts.bold),
      "text-font": fonts.bold,
      "text-size": 10,
      "text-line-height": 1.25,
      "text-offset": ["step", ["zoom"], ["literal", [0, -0.25]], 14, ["literal", [0, 0]]] as never,
      "text-max-width": 12,
      "symbol-sort-key": byElevation,
    },
    paint: { "text-color": argb(c.peakText), ...halo(2) },
  },
  {
    id: "saddle",
    type: "symbol",
    ...PEAK,
    ...zooms(14),
    filter: classIn("saddle"),
    layout: {
      "icon-image": img("s_saddle_45", 16),
      "text-field": ["step", ["zoom"], aroundIcon(localName, "", fonts.regular, fonts.regular), mz(15), aroundIcon(localName, ele, fonts.bold, fonts.bold)] as never,
      "text-font": fonts.bold,
      "text-size": 10,
      "text-line-height": 1.6,
      "text-max-width": 12,
      "symbol-sort-key": byElevation,
    },
    paint: { "text-color": argb(c.saddleText), ...halo(2) },
  },
];

// ---------------------------------------------------------------- POIs
// Each kind: Elevate symbol and height, the Mapsforge zoom it appears at, the zoom its caption
// appears at (or none), and the caption colour.
interface PoiKind {
  filter: Expr;
  icon: string;
  height: number;
  Z: number;
  captionZ?: number;
  color?: string;
  ele?: boolean;
}

// Parking (Elevate "car"): a lot (16 px) or street-side/lane parking (10 px), each as public, pay
// (fee=yes) or private (restricted access: private, no, destination), plus entrances to underground
// and multi-storey parkings. Elevate draws no symbol for other forms (rooftop, carports, ...).
// Public and pay parking have priority 55, private parking the default 0 (so it is listed last).
const parkingRestricted: Expr = ["in", ["coalesce", ["get", "access"], ""], ["literal", ["private", "no", "destination"]]];
const parkingFee: Expr = ["==", ["coalesce", ["get", "fee"], ""], "yes"];
function parkingKinds(form: "lot" | "street", height: number, Z: number, restricted: boolean): Record<string, PoiKind> {
  const kinds: Record<string, PoiKind> = {};
  for (const [cls, suffix] of [["parking", ""], ...(form === "lot" ? [["parking_entrance", "_entrance"]] : [])]) {
    const here: Expr = ["all", classIn(cls), ["==", ["get", "parking"], form]];
    const kind = (variant: string, filter: Expr): PoiKind => ({
      filter: ["all", here, filter],
      icon: `s_parking${variant}${suffix}`,
      height,
      Z,
      captionZ: 17,
      color: c.parkingText,
      ele: true,
    });
    if (restricted) kinds[`${cls}_${form}_private`] = kind("_private", parkingRestricted);
    else {
      kinds[`${cls}_${form}_fee`] = kind("_fee", ["all", ["!", parkingRestricted], parkingFee]);
      kinds[`${cls}_${form}`] = kind("", ["all", ["!", parkingRestricted], ["!", parkingFee]]);
    }
  }
  return kinds;
}

const sub = (...v: string[]) => subclassIn(...v);
const poiKinds: Record<string, PoiKind> = {
  alpine_hut: { filter: sub("alpine_hut"), icon: "s_alpine_hut", height: 16, Z: 14, captionZ: 14, color: c.hutText, ele: true },
  wilderness_hut: { filter: sub("wilderness_hut"), icon: "s_wilderness_hut", height: 16, Z: 14, captionZ: 14, color: c.shelterText, ele: true },
  camp_site: { filter: sub("camp_site"), icon: "s_camp_site", height: 16, Z: 14, captionZ: 17, color: c.shelterText },
  hotel: { filter: sub("hotel", "motel", "guest_house", "bed_and_breakfast"), icon: "s_hotel", height: 16, Z: 14, captionZ: 17, color: c.shelterText },
  hostel: { filter: sub("hostel"), icon: "s_hostel", height: 16, Z: 14, captionZ: 17, color: c.shelterText },
  chalet: { filter: sub("chalet"), icon: "s_chalet", height: 16, Z: 14, captionZ: 17, color: c.shelterText },
  cave: { filter: sub("cave_entrance"), icon: "s_cave_entrance", height: 16, Z: 14, captionZ: 16, color: c.poiText },
  church: { filter: ["all", classIn("place_of_worship"), sub("christian")], icon: "s_church", height: 16, Z: 14, captionZ: 18, color: "#256F25" },
  worship: { filter: ["all", classIn("place_of_worship"), ["!", sub("christian")]], icon: "s_place_of_worship", height: 16, Z: 14, captionZ: 18, color: "#256F25" },
  castle: { filter: sub("castle"), icon: "s_castle", height: 16, Z: 14, captionZ: 16, color: "#734A08" },
  ruins: { filter: sub("ruins"), icon: "s_ruins", height: 16, Z: 14, captionZ: 16, color: "#734A08" },
  restaurant: { filter: sub("restaurant", "fast_food"), icon: "s_restaurant", height: 16, Z: 14, captionZ: 16, color: "#734A08" },
  bus: { filter: sub("bus_stop", "bus_station"), icon: "s_pt_bus", height: 8, Z: 14 },
  rail: { filter: ["all", classIn("railway"), sub("station", "halt")], icon: "s_pt_rail", height: 12, Z: 14, captionZ: 15, color: "#2F49A8" },
  aerialway_station: { filter: ["all", classIn("aerialway"), sub("station")], icon: "s_aerialway_station", height: 8, Z: 14 },
  shelter: { filter: classIn("shelter"), icon: "s_shelter", height: 16, Z: 15, captionZ: 17, color: c.shelterText },
  viewpoint: { filter: sub("viewpoint"), icon: "s_viewpoint", height: 16, Z: 15, captionZ: 17, color: c.poiText },
  drinking_water: { filter: classIn("drinking_water"), icon: "s_drinking_water", height: 16, Z: 15, captionZ: 17, color: "#0080FF" },
  waterfall: { filter: sub("waterfall"), icon: "s_waterfall", height: 16, Z: 15, captionZ: 15, color: c.poiText },
  attraction: { filter: sub("attraction"), icon: "s_attraction", height: 16, Z: 15, captionZ: 17, color: "#734A08" },
  picnic: { filter: sub("picnic_site"), icon: "s_picnic_site", height: 16, Z: 15, captionZ: 17, color: c.poiText },
  cafe: { filter: sub("cafe"), icon: "s_cafe", height: 16, Z: 15, captionZ: 16, color: "#734A08" },
  toilets: { filter: classIn("toilets"), icon: "s_toilets", height: 16, Z: 15 },
  ...parkingKinds("lot", 16, 15, false),
  ...parkingKinds("street", 10, 16, false),
  wayside_shrine: { filter: sub("wayside_shrine"), icon: "s_wayside_shrine", height: 16, Z: 16 },
  information: { filter: ["all", classIn("information"), sub("board", "map")], icon: "s_info_board", height: 16, Z: 16 },
  guidepost: { filter: ["all", classIn("information"), sub("guidepost")], icon: "s_guidepost", height: 16, Z: 16 },
  wayside_cross: { filter: sub("wayside_cross"), icon: "s_wayside_cross", height: 16, Z: 17 },
  ...parkingKinds("lot", 16, 15, true),
  ...parkingKinds("street", 10, 16, true),
};

const POI = { source: SOURCE, "source-layer": "poi" } as const;

function poiLayers(name: string, k: PoiKind): Layer[] {
  const layer = (id: string, z: ReturnType<typeof zooms>, withCaption: boolean): Layer => ({
    id,
    type: "symbol",
    ...POI,
    ...z,
    filter: k.filter,
    layout: {
      "icon-image": img(k.icon, k.height),
      ...(withCaption
        ? {
            "text-field": aroundIcon(localName, k.ele ? ele : "", fonts.bold, fonts.bold),
            "text-font": fonts.bold,
            "text-size": 10,
            "text-line-height": k.height >= 16 ? 1.7 : 1.3,
            "text-max-width": 12,
            "text-optional": true,
          }
        : {}),
      "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
    },
    paint: withCaption && k.color ? { "text-color": argb(k.color), ...halo(2) } : {},
  });
  if (k.captionZ === undefined) return [layer(`poi-${name}`, zooms(k.Z), false)];
  if (k.captionZ <= k.Z) return [layer(`poi-${name}`, zooms(k.Z), true)];
  return [layer(`poi-${name}-icon`, zooms(k.Z, k.captionZ - 1), false), layer(`poi-${name}`, zooms(k.captionZ), true)];
}

const pois: Layer[] = [
  // Z12-13: small markers for named huts, campsites and railway stations.
  {
    id: "poi-markers-low",
    type: "symbol",
    ...POI,
    ...zooms(12, 13),
    filter: ["any", ["all", sub("alpine_hut", "wilderness_hut"), ["has", "name:latin"]], sub("camp_site"), ["all", classIn("railway"), sub("station")]],
    layout: {
      "icon-image": ["match", ["get", "subclass"], "camp_site", img("s_camp_site_lz", 8), "station", img("s_pt_rail_lz", 8), img("s_alpine_hut_lz", 8)] as never,
      "icon-allow-overlap": true,
    },
  },
  {
    id: "poi-spring",
    type: "circle",
    ...POI,
    ...zooms(14),
    filter: sub("spring"),
    paint: { "circle-color": argb("#0080FF"), "circle-radius": mfWidth({ 14: 1.0, 17: 0.6 }) },
  },
  ...Object.entries(poiKinds)
    .reverse()
    .flatMap(([name, k]) => poiLayers(name, k)),
  // Green carabiner once along each via ferrata (Elevate's s_via_ferrata, priority above POIs),
  // upright whatever the line's direction; from Z17 with the way's name above it in green.
  ...([[14, 16, false], [17, undefined, true]] as const).map(([zmin, zmax, caption]): Layer => ({
    id: caption ? "via-ferrata" : "via-ferrata-icon",
    type: "symbol",
    source: SOURCE,
    "source-layer": "transportation",
    ...zooms(zmin, zmax),
    filter: ["all", classIn("path"), viaFerrata],
    layout: {
      "icon-image": img("s_via_ferrata", 16),
      "symbol-placement": "line-center",
      "icon-rotation-alignment": "viewport",
      ...(caption
        ? {
            // A line-placed label takes no line breaks, so the name sits above by its anchor.
            "text-field": localName,
            "text-font": fonts.bold,
            "text-size": 10,
            "text-anchor": "bottom",
            "text-offset": [0, -0.9],
            "text-rotation-alignment": "viewport",
            // Upright text needs no straight stretch of line: place it on zigzag trails too.
            "text-max-angle": 180,
            "text-optional": true,
          }
        : {}),
    },
    paint: caption ? { "text-color": argb("#39AC39"), ...halo(2) } : {},
  })),
];

// ---------------------------------------------------------------- water, roads, areas
const lineText = (id: string, layer: string, filter: Expr, z: ReturnType<typeof zooms>, size: number | Expr, color: string, font: string[], spacing = 250): Layer => ({
  id,
  type: "symbol",
  source: SOURCE,
  "source-layer": layer,
  ...z,
  filter,
  layout: {
    "symbol-placement": "line",
    "symbol-spacing": spacing,
    "text-field": localName,
    "text-font": font,
    "text-size": size as never,
    "text-max-angle": 30,
  },
  paint: { "text-color": argb(color), ...halo(2) },
});

const lineLabels: Layer[] = [
  lineText("waterway-label-river", "waterway", classIn("river"), zooms(9), ["step", ["zoom"], 8, mz(13), 11] as Expr, c.waterText, fonts.bold, 300),
  lineText("waterway-label-stream", "waterway", classIn("stream", "canal", "ditch", "drain"), zooms(14), 10, c.waterText, fonts.bold, 300),
  lineText("road-label-path", "transportation_name", classIn("path", "track"), zooms(14), 8, c.roadText, fonts.bold, 300),
  lineText("road-label-minor", "transportation_name", classIn("minor", "service"), zooms(15), 8, c.roadText, fonts.bold, 200),
  lineText("road-label-major", "transportation_name", classIn("tertiary", "secondary", "primary", "trunk"), zooms(14), ["step", ["zoom"], 8, mz(15), 9] as Expr, c.roadText, fonts.bold, 300),
  {
    id: "road-ref",
    type: "symbol",
    source: SOURCE,
    "source-layer": "transportation_name",
    ...zooms(9),
    filter: ["all", ["has", "ref"], ["any", classIn("motorway"), ["all", classIn("trunk", "primary"), [">=", ["zoom"], mz(13)]], ["all", classIn("secondary", "tertiary"), [">=", ["zoom"], mz(13)]]]],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 500,
      "text-field": ["get", "ref"],
      "text-font": fonts.bold,
      "text-size": ["step", ["zoom"], 8, mz(15), 10] as never,
    },
    paint: {
      "text-color": ["match", ["get", "class"], ["trunk", "primary"], argb("#FFF580"), argb(c.white)],
      "text-halo-color": ["match", ["get", "class"], "motorway", argb(c.motorwayText), argb("#404040")],
      "text-halo-width": 1,
    },
  },
];

const areaLabels: Layer[] = [
  {
    id: "water-name",
    type: "symbol",
    source: SOURCE,
    "source-layer": "water_name",
    filter: ["all", ["has", "name:latin"], ["!", classIn("river", "stream", "canal", "ditch", "drain")]],
    layout: { "text-field": localName, "text-font": fonts.bold, "text-size": 10, "text-max-width": 8 },
    paint: { "text-color": argb(c.waterText), ...halo(2) },
  },
  {
    id: "park-label",
    type: "symbol",
    source: SOURCE,
    "source-layer": "park",
    ...zooms(11),
    filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "name:latin"]],
    layout: {
      "text-field": localName,
      "text-font": fonts.boldItalic,
      "text-size": 13,
      "text-max-width": 10,
    },
    paint: { "text-color": argb("#6F996F"), "text-halo-color": argb(c.white), "text-halo-width": 1 },
  },
];

// Localities have Elevate's default priority (0), below peaks and POIs.
const localityLabels = placeLayers(places.filter((p) => p.id === "locality"));
const placeLabels = placeLayers(places.filter((p) => p.id !== "locality"));

// Later layers are placed first and win collisions. Order follows Elevate's priorities:
// settlements (100+), peaks (88-92), then huts and other POIs, then localities, area and line labels.
export const labels: Layer[] = [
  ...lineLabels,
  ...areaLabels,
  ...localityLabels,
  ...pois,
  ...peaks,
  ...placeLabels,
];
