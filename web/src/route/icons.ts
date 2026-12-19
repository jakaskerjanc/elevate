// Line icons for the route UI (24 × 24, drawn in currentColor), one set for panel, popup and menu.

const paths = {
  distance: '<path d="M3 12h17M16 8l4 4-4 4"/><path d="M3 8v8"/>',
  time: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.8 2.2M9.5 3h5M12 3v3M18.5 6.5l1.5-1.5"/>',
  gain: '<path d="M2 20l6-9 3.5 5 2.5-3.5L18 20z"/><path d="M19 11V3M16 6l3-3 3 3"/>',
  loss: '<path d="M2 20l6-9 3.5 5 2.5-3.5L18 20z"/><path d="M19 3v8M16 8l3 3 3-3"/>',
  uphill: '<path d="M3 19h18V8z" fill="currentColor" fill-opacity=".18"/><path d="M3 19 21 8"/>',
  downhill: '<path d="M3 8v11h18z" fill="currentColor" fill-opacity=".18"/><path d="M3 8l18 11"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  reverse: '<path d="M7 3 3 7l4 4M3 7h13M17 21l4-4-4-4M21 17H8"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  // a file with an arrow going into it: open a file into the map (not "download")
  import: '<path d="M8 8V4.5A1.5 1.5 0 0 1 9.5 3H15l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 8 19.5V16"/><path d="M15 3v5h5"/><path d="M2.5 12H13M10 9l3 3-3 3"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  start: '<circle cx="12" cy="12" r="8"/><path d="M10 8.5 15.5 12 10 15.5z" fill="currentColor"/>',
  finish: '<path d="M5 21V4"/><path d="M5 4h13l-2.5 4.5L18 13H5" fill="currentColor" fill-opacity=".18"/>',
  straight: '<circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><path d="M6.5 17.5l11-11" stroke-dasharray="2.5 2.5"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  warning: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  layers: '<path d="M12 3 2.5 8 12 13l9.5-5z"/><path d="m2.5 12 9.5 5 9.5-5"/><path d="m2.5 16 9.5 5 9.5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v9A1.5 1.5 0 0 0 5 15.5h3.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  file: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/>',
  // place kinds (search results)
  peak: '<path d="M2 20 9.5 6.5 14 14l2.5-3.5L22 20z"/><path d="m7.4 10.3 2.1 1.7 2-1.6"/>',
  pass: '<path d="M2 20 7 6l5 8 5-8 5 14"/><path d="M12 17.5v2.5"/>',
  hut: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
  town: '<path d="M3 20V10.5l5-3 5 3V20"/><path d="M13 20V6.5l4-2.5 4 2.5V20"/><path d="M2 20h20M6 13.5h4M16 10h2M16 14h2"/>',
  water: '<path d="M2 9.5c2.5-2 4.5-2 7 0s4.5 2 7 0 4-1.5 6 0"/><path d="M2 15.5c2.5-2 4.5-2 7 0s4.5 2 7 0 4-1.5 6 0"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
} as const;

export type IconName = keyof typeof paths;

export function icon(name: IconName, size = 18): string {
  return `<svg class="elevate-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
