// Colours, widths and fonts of the PZS-style map. Terrain values are seeded from the colours
// fitted against the PZS reference sheets (web/scripts/fit-pzs-colors.ts → pzs-colors.json) and
// tuned by hand against `make compare`.

export const pzsColors = {
  // Open ground tint by elevation (m): white in the valleys, cooling to grey-blue on the heights.
  ground: "#f1f3e4",
  relief: [
    [0, "#f7f7e4"],
    [600, "#f7f7e4"],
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
  contour: "#c9a583",
  contourIndex: "#a98764",
  contourLabel: "#8a5a2e",
  cliff: "#4a4f55",
} as const;

export const pzsFonts = {
  serifItalic: ["LiberationSerif-Italic"],
  sans: ["LiberationSans-Regular"],
  sansBold: ["LiberationSans-Bold"],
} satisfies Record<string, string[]>;

/** Line widths (px) by zoom, as [zoom, width] stops. */
export const pzsWidths = {
  contour: [[11, 0.25], [14, 0.5]] as [number, number][],
  contourIndex: [[10, 0.4], [14, 0.8]] as [number, number][],
  /** [zoom, river width, stream width] */
  water: [[8, 0.8, 0.3], [10, 1.2, 0.6], [14, 2.4, 1.4]] as [number, number, number][],
};
