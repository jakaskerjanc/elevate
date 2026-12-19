// Colours, widths and fonts of the PZS-style map. Terrain values are seeded from the colours
// fitted against the PZS reference sheets (web/scripts/fit-pzs-colors.ts → pzs-colors.json) and
// tuned by hand against `make compare`.

export const pzsColors = {
  // Open ground tint by elevation (m): white in the valleys, cooling to grey-blue on the heights.
  ground: "#f1f3e4",
  relief: [
    [0, "#eff2d3"],
    [600, "#f0f3d8"],
    [1100, "#eceee0"],
    [1600, "#e2e8dd"],
    [1900, "#dde5e5"],
    [2200, "#d2dde8"],
    [2600, "#c6d4e4"],
  ] as [number, string][],
  wood: "#cddb9e",
  scrubTint: "#d9e5ae",
  farmland: "#f3efc9",
  residential: "#e6dfd8",
  rock: "#8fa1ab",
  scree: "#c5ced2",
  glacier: "#eaf4fa",
  water: "#9fd2ee",
  waterLine: "#5fb0e0",
  hillshadeShadow: "#2a4f7a",
  hillshadeHighlight: "#fff4d6",
  contour: "#bf9772",
  contourIndex: "#a07a55",
  contourLabel: "#8a5a2e",
  cliff: "#4a4f55",
  // trails and roads
  marked: "#e2231a",
  markedCasing: "#8a1410",
  unmarked: "#262626",
  roadCasing: "#8c8c84",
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
  waterText: "#2e86c1",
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
  sansNarrowBold: ["PTSansNarrow-Bold"],
}

/** Line widths (px) by zoom, as [zoom, width] stops. */
export const pzsWidths = {
  /** [zoom, casing width, core width] of a marked trail */
  marked: [[11, 1.9, 1.1], [13, 2.8, 1.8], [15, 3.9, 2.6]] as [number, number, number][],
  unmarked: [[13, 0.6], [15, 1.0]] as [number, number][],
  /** [zoom, casing width, core width] of a track */
  track: [[12, 1.4, 0.7], [14, 2.0, 1.2], [15, 2.8, 1.8]] as [number, number, number][],
  /** [zoom, casing width, core width] of a road */
  road: [[10, 1.0, 0.5], [13, 2.4, 1.6], [15, 4.2, 3.0]] as [number, number, number][],
  rail: [[10, 0.8], [15, 1.6]] as [number, number][],
  contour: [[11, 0.3], [14, 0.6]] as [number, number][],
  contourIndex: [[10, 0.5], [14, 0.9]] as [number, number][],
  /** [zoom, river width, stream width] */
  water: [[8, 0.8, 0.3], [10, 1.2, 0.6], [14, 2.4, 1.4]] as [number, number, number][],
};
