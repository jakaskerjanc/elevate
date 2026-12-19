// Colours, widths and fonts of the PZS-style map. Terrain values are seeded from the colours
// fitted against the PZS reference sheets (web/scripts/fit-pzs-colors.ts → pzs-colors.json) and
// tuned by hand against `make compare`.

export const pzsColors = {
  // Open ground tint by elevation (m): white in the valleys, cooling to grey-blue on the heights.
  ground: "#f1f3e4",
  relief: [
    [0, "#dbe6a6"],
    [1200, "#dde7ab"],
    [1500, "#e0e8bf"],
    [1700, "#e1e8d4"],
    [1900, "#dbe5e2"],
    [2200, "#d2dde8"],
    [2600, "#c6d4e4"],
  ] as [number, string][],
  grass: "#eef2d0",
  /** drawn over the shading: transparent in the valleys, a pale blue veil on the heights */
  reliefHigh: [
    [0, "rgba(214,228,240,0)"],
    [1400, "rgba(214,228,240,0)"],
    [1800, "rgba(150,186,212,0.28)"],
    [2200, "rgba(150,186,212,0.45)"],
    [2600, "rgba(170,200,225,0.55)"],
  ] as [number, string][],
  wood: "#d9e5a2",
  scrubTint: "#e6eff2",
  farmland: "#f3efc9",
  residential: "#e6dfd8",
  rock: "#c3ced9",
  scree: "#e0e7ee",
  glacier: "#eaf4fa",
  water: "#9fd2ee",
  waterLine: "#5fb0e0",
  hillshadeShadow: "#2f5a4c",
  hillshadeHighlight: "#ffffee",
  contour: "#6f6e55",
  contourIndex: "#5f5e48",
  contourLabel: "#77745a",
  cliff: "#4a4f55",
  // trails and roads
  marked: "#e2231a",
  markedCasing: "#1c1c1c",
  unmarked: "#262626",
  roadCasing: "#a9a99f",
  road: "#ffffff",
  roadMain: "#ffd93d",
  roadMainCasing: "#a08a2a",
  track: "#8fa3c4",
  rail: "#303030",
  lift: "#303030",
  ferrata: "#b01a14",
  // labels
  text: "#1a1a1a",
  hutText: "#e2231a",
  waterText: "#1a7dc0",
  attractionText: "#16844a",
  parkText: "#5f8a5f",
  halo: "rgba(255,255,255,0.75)",
} as const;

/** Crimson Text (Minion-like serif) and PT Sans (Myriad-like sans), as the PZS sheets letter with. */
export const pzsFonts = {
  serif: ["CrimsonText-Regular"],
  serifBold: ["CrimsonText-Bold"],
  serifItalic: ["CrimsonText-Italic"],
  serifBoldItalic: ["CrimsonText-BoldItalic"],
  sans: ["PTSans-Regular"],
  sansItalic: ["PTSans-Italic"],
  sansBold: ["PTSans-Bold"],
  sansBoldItalic: ["PTSans-BoldItalic"],
  sansNarrowBold: ["PTSansNarrow-Bold"],
}

/** Line widths (px) by zoom, as [zoom, width] stops. */
export const pzsWidths = {
  /** [zoom, casing width, core width, hairline width, hairline offset] of a marked trail */
  marked: [[11, 1.9, 1.3, 0.7, 0.5], [13, 2.8, 2.2, 1.0, 0.9], [14, 3.4, 2.8, 1.2, 1.1], [15, 4.2, 3.4, 1.5, 1.4]] as [number, number, number, number, number][],
  unmarked: [[12, 0.7], [13, 0.9], [15, 1.5]] as [number, number][],
  /** [zoom, casing width, core width] of a track */
  track: [[12, 2.0, 1.2], [14, 5.0, 3.6], [15, 6.4, 4.8]] as [number, number, number][],
  /** [zoom, casing width, core width] of a road */
  road: [[10, 1.2, 0.6], [13, 3.4, 2.2], [14, 5.4, 4.0], [15, 7.4, 5.8]] as [number, number, number][],
  rail: [[10, 0.8], [15, 1.6]] as [number, number][],
  contour: [[11, 0.35], [14, 0.75]] as [number, number][],
  contourIndex: [[10, 0.5], [14, 1.05]] as [number, number][],
  /** [zoom, river width, stream width] */
  water: [[8, 0.8, 0.3], [10, 1.2, 0.6], [14, 2.4, 1.4]] as [number, number, number][],
};
