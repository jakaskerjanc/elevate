// Terrain lines (Elevate "natural ways"): cliffs with ticks on their lower side, ridges, earth
// banks. The lines draw above water; the tick symbols go with the labels, placed regardless of
// collisions as in Elevate (display="always").
import { zooms } from "./base.ts";
import { fonts } from "./palette.ts";
import { img } from "./sprites.ts";
import { SOURCE, argb, classIn, localName, mfHalo, mfLine, mz, type Layer } from "./util.ts";

const NATURAL = { source: SOURCE, "source-layer": "natural_line" } as const;

export const terrainLines: Layer[] = [
  { id: "cliff", type: "line", ...NATURAL, ...zooms(14), filter: classIn("cliff"), layout: { "line-cap": "butt", "line-join": "round" }, paint: mfLine("#707070", { 14: 0.5, 16: 0.3 }) },
  { id: "ridge", type: "line", ...NATURAL, ...zooms(14), filter: classIn("ridge", "arete"), layout: { "line-cap": "round", "line-join": "round" }, paint: mfLine("#80606060", 0.4, { dash: [6, 8] }) },
  { id: "earth-bank", type: "line", ...NATURAL, ...zooms(14), filter: classIn("earth_bank"), layout: { "line-join": "round" }, paint: mfLine("#99855C", 0.7, { dash: [1, 1.5] }) },
];

export const terrainSymbols: Layer[] = [
  {
    id: "cliff-ticks",
    type: "symbol",
    ...NATURAL,
    ...zooms(14),
    filter: classIn("cliff"),
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": ["step", ["zoom"], 30, mz(16), 50] as never,
      "icon-image": ["step", ["zoom"], img("s_cliff", 12), mz(16), img("s_cliff", 20)] as never,
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
    },
  },
  {
    id: "ridge-symbols",
    type: "symbol",
    ...NATURAL,
    ...zooms(14),
    filter: classIn("ridge", "arete"),
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 75,
      "icon-image": img("s_ridge", 16),
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
    },
  },
  {
    id: "terrain-label",
    type: "symbol",
    ...NATURAL,
    ...zooms(14),
    filter: ["all", ["has", "name:latin"], classIn("cliff", "ridge", "arete")],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 250,
      "text-field": localName,
      "text-font": ["match", ["get", "class"], "cliff", ["literal", fonts.serifBoldItalic], ["literal", fonts.serifItalic]] as never,
      "text-size": ["match", ["get", "class"], "cliff", 10, 12] as never,
      "text-offset": [0, -1],
    },
    paint: { "text-color": ["match", ["get", "class"], "cliff", argb("#666666"), argb("#888888")], ...mfHalo("#E5FFFFFF", 2) },
  },
];
