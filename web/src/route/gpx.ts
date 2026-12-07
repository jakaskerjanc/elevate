// GPX 1.1 export and a small GPX reader (tracks, routes and waypoints).

export interface GpxTrack {
  name?: string;
  /** [lng, lat] or [lng, lat, ele]. */
  coords: number[][];
}

export interface GpxData {
  name?: string;
  tracks: GpxTrack[];
  waypoints: { lngLat: [number, number]; name?: string }[];
}

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pt = (tag: string, c: readonly number[], inner = "") =>
  `<${tag} lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${c[2] !== undefined && Number.isFinite(c[2]) ? `<ele>${c[2].toFixed(1)}</ele>` : ""}${inner}</${tag}>`;

export function toGpx(data: GpxData, creator = "elevate"): string {
  const name = data.name ? `<metadata><name>${esc(data.name)}</name></metadata>` : "";
  const wpts = data.waypoints.map((w, i) => pt("wpt", w.lngLat, `<name>${esc(w.name ?? String(i + 1))}</name>`));
  const trks = data.tracks.map(
    (t) =>
      `<trk>${t.name ? `<name>${esc(t.name)}</name>` : ""}<trkseg>\n${t.coords.map((c) => pt("trkpt", c)).join("\n")}\n</trkseg></trk>`,
  );
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="${esc(creator)}" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    [name, ...wpts, ...trks].filter(Boolean).join("\n") +
    `\n</gpx>\n`
  );
}

/** Reads trk/trkseg/trkpt (each segment a track), rte/rtept (each route a track) and wpt. */
export function parseGpx(text: string): GpxData {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("not a valid GPX (XML) file");
  const root = doc.documentElement;
  if (root.localName !== "gpx") throw new Error("not a GPX file");
  const child = (el: Element, name: string) => Array.from(el.children).find((c) => c.localName === name);
  // By local name, so GPX 1.0, 1.1 and unprefixed files all work.
  const all = (el: Element, name: string) => Array.from(el.getElementsByTagName("*")).filter((e) => e.localName === name);
  const text_ = (el: Element | undefined) => el?.textContent?.trim() || undefined;
  const coord = (el: Element): number[] | undefined => {
    const lat = Number(el.getAttribute("lat"));
    const lon = Number(el.getAttribute("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
    const ele = Number(text_(child(el, "ele")));
    return text_(child(el, "ele")) !== undefined && Number.isFinite(ele) ? [lon, lat, ele] : [lon, lat];
  };
  const points = (els: Element[]) => els.map(coord).filter((c): c is number[] => !!c);

  const tracks: GpxTrack[] = [];
  for (const trk of all(root, "trk")) {
    const name = text_(child(trk, "name"));
    for (const seg of all(trk, "trkseg")) {
      const coords = points(all(seg, "trkpt"));
      if (coords.length >= 2) tracks.push({ name, coords });
    }
  }
  for (const rte of all(root, "rte")) {
    const coords = points(all(rte, "rtept"));
    if (coords.length >= 2) tracks.push({ name: text_(child(rte, "name")), coords });
  }
  const waypoints = Array.from(root.children)
    .filter((c) => c.localName === "wpt")
    .flatMap((w) => {
      const c = coord(w);
      return c ? [{ lngLat: [c[0], c[1]] as [number, number], name: text_(child(w, "name")) }] : [];
    });
  const metadata = child(root, "metadata");
  return { name: text_(metadata && child(metadata, "name")) ?? tracks[0]?.name, tracks, waypoints };
}
