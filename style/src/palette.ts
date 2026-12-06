// Every colour the style uses. Picked by eye for a light, outdoor-first look
// (pale ground, light-green forest, strong water); not taken from any other theme.

export const palette = {
  land: "#f7f5ef",

  // landcover
  farmland: "#f1efe1",
  orchard: "#e9ecd3",
  grass: "#e5eecf",
  scrub: "#d9e7c1",
  wood: "#cde1b2",
  wetland: "#dceae0",
  wetlandLine: "#8fb9c9",
  sand: "#f2e9cf",
  rock: "#e3e0db",
  scree: "#ebe8e2",
  ice: "#f0f7fc",
  iceLine: "#9ccae8",

  // landuse
  residential: "#ece8e1",
  industrial: "#e6e1e4",
  cemetery: "#dde5d2",
  quarry: "#e0ddd8",
  military: "#efe3e0",
  pitch: "#dcecc6",

  // protected areas (national park, nature reserves)
  park: "#6f9e4f",

  // water
  water: "#8cc4ea",
  waterLine: "#5ea9dc",
  waterText: "#2b6aa3",

  // buildings
  building: "#dbd3c8",
  buildingLine: "#c4baad",

  // roads
  casing: "#bdb5aa",
  motorway: "#e58b5b",
  motorwayCasing: "#b2643d",
  trunk: "#efa66b",
  trunkCasing: "#bd7c48",
  primary: "#f5c46d",
  primaryCasing: "#c39645",
  secondary: "#fadf8f",
  secondaryCasing: "#c6ac5d",
  tertiary: "#fff3c4",
  minor: "#ffffff",
  service: "#ffffff",
  track: "#8b6b46",
  path: "#9a3a28",
  steps: "#9a3a28",
  rail: "#8c8c8c",
  aerialway: "#4f4f4f",
  ferry: "#5ea9dc",
  runway: "#d8d4ce",

  // boundaries
  country: "#9a6fa8",
  region: "#b9a3c2",

  // text and icons
  text: "#2e2a25",
  textMuted: "#5f5850",
  halo: "rgba(255,255,255,0.88)",
  roadText: "#4d4740",
  peak: "#6b4a2d",
  saddle: "#7d6650",
  hut: "#b03e2a",
  poi: "#5d6670",
  transit: "#3d6fa8",
} as const;

export const fonts: Record<"regular" | "bold" | "italic", string[]> = {
  regular: ["NotoSans-Regular"],
  bold: ["NotoSans-Bold"],
  italic: ["NotoSans-Italic"],
};
