// The kinds of place in the search index: label, the zoom a pick flies to, and the result icon.
// Shared by the index build (web/scripts/build-places.ts) and the search box.

export const KINDS = {
  town: { label: "Town", zoom: 13, icon: "town" },
  village: { label: "Village", zoom: 14, icon: "town" },
  suburb: { label: "District", zoom: 14, icon: "town" },
  hamlet: { label: "Hamlet", zoom: 15, icon: "town" },
  locality: { label: "Locality", zoom: 15, icon: "pin" },
  peak: { label: "Peak", zoom: 14.5, icon: "peak" },
  ridge: { label: "Ridge", zoom: 14, icon: "peak" },
  range: { label: "Mountains", zoom: 11, icon: "peak" },
  pass: { label: "Pass", zoom: 14, icon: "pass" },
  saddle: { label: "Saddle", zoom: 15, icon: "pass" },
  hut: { label: "Mountain hut", zoom: 15.5, icon: "hut" },
  bivouac: { label: "Bivouac", zoom: 15.5, icon: "hut" },
  shelter: { label: "Shelter", zoom: 16, icon: "hut" },
  lake: { label: "Lake", zoom: 14, icon: "water" },
  waterfall: { label: "Waterfall", zoom: 16, icon: "water" },
  spring: { label: "Spring", zoom: 16, icon: "water" },
  valley: { label: "Valley", zoom: 13.5, icon: "pin" },
  gorge: { label: "Gorge", zoom: 15, icon: "pin" },
  cave: { label: "Cave", zoom: 16, icon: "pin" },
  viewpoint: { label: "Viewpoint", zoom: 16, icon: "pin" },
  island: { label: "Island", zoom: 15, icon: "pin" },
  castle: { label: "Castle", zoom: 16, icon: "pin" },
  campsite: { label: "Campsite", zoom: 16, icon: "pin" },
  ski: { label: "Ski area", zoom: 13, icon: "pin" },
} as const;

export type Kind = keyof typeof KINDS;
export type KindIcon = (typeof KINDS)[Kind]["icon"];

export const isKind = (k: string): k is Kind => Object.hasOwn(KINDS, k);
