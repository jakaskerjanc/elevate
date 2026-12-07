// Colours, in Mapsforge notation (#RRGGBB or #AARRGGBB; convert with argb() from util.ts).
// Taken from the Elevate theme by Tobias Kühn (CC BY-NC-SA 4.0); see style/LICENSE.md.

export const palette = {
  land: "#F8F8F8",

  // landcover and landuse
  wood: "#A5CBA5",
  meadow: "#BBE6FFDB",
  farmland: "#BBF5FFDB",
  sand: "#BBFAEBB9",
  glacier: "#E8FFFF",
  glacierLine: "#88F7F7",
  settlementLow: "#E6DFDF",
  residential: "#BBF0F2E9",
  retail: "#BBFFE6FC",
  industrial: "#BBE9F4F7",
  park: "#BBC7F1A3",
  parkLine: "#6FC18E",
  allotments: "#BBD3EBD9",
  quarry: "#CCF2EFE4",
  quarryLine: "#9EA199",
  pitch: "#D3EBD9",
  pitchLine: "#6FC13D",
  parking: "#FFFFD1",
  parkingLine: "#E9DD72",
  protectedLow: "#60C0FFBF",
  protectedLine: "#909DFF9C",

  // water
  water: "#B3DDFF",
  waterHigh: "#DDB3DDFF",
  waterText: "#77A5FC",

  // buildings
  building: "#E6DFDF",
  buildingLine: "#A69D9D",

  // roads
  roadCasing: "#222222",
  serviceCasing: "#AAAAAA",
  white: "#FFFFFF",
  livingStreet: "#E0E0E0",
  unpaved: "#D9D0C7",
  tertiary: "#FFEC8B",
  secondary: "#FFDF33",
  primary: "#FF9500",
  trunk: "#FF7700",
  motorway: "#FF4D00",
  motorwayCore: "#FFFF88",
  tertiaryLow: "#F7DE4B",
  secondaryLow: "#F2CC00",
  track: "#925D3A",
  bridleway: "#AB7846",
  cycleway: "#3366FF",

  // paths: by SAC scale (T1, T2, T3, T4-T6), else by type and surface
  pathT1: "#FFAA00",
  pathT2: "#3052FF",
  pathT3: "#FF0000",
  pathT4: "#000000",
  pathT5Dots: "#C0FFFFFF",
  path: "#9C6800",
  footway: "#888888",
  // via ferratas: grey chain on highway=via_ferrata, grey bars on anything with a via ferrata grade
  viaFerrata: "#666666",
  viaFerrataBar: "#888888",

  // hiking routes (local, regional, national, international)
  routeLwn: "#F0FF00",
  routeRwn: "#00FF50",
  routeNwn: "#FF4080",
  routeIwn: "#2060FF",
  routeLwnText: "#999900",
  routeRwnText: "#009900",
  routeNwnText: "#CC0048",
  routeIwnText: "#0040FF",

  // railways and aerialways
  rail: "#333333",
  railCore: "#E6E6E6",
  railLow: "#666666",
  aerialway: "#404040",
  dragLift: "#606060",
  aerialwayText: "#20A0A0",

  // boundaries
  borderBand: "#70909060",
  border: "#333333",

  // contours
  contour: "#8E8072",
  contourText: "#6E5A46",

  // text
  halo: "#E5FFFFFF",
  place: "#193480",
  peakText: "#000000",
  saddleText: "#666666",
  hutText: "#DD0000",
  shelterText: "#0092DA",
  poiText: "#666666",
  roadText: "#000000",
  motorwayText: "#215E8F",
} as const;

export const fonts = {
  regular: ["LiberationSans-Regular"],
  bold: ["LiberationSans-Bold"],
  italic: ["LiberationSans-Italic"],
  boldItalic: ["LiberationSans-BoldItalic"],
  serifItalic: ["LiberationSerif-Italic"],
  serifBoldItalic: ["LiberationSerif-BoldItalic"],
} satisfies Record<string, string[]>;
