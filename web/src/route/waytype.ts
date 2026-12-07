// What kind of way each part of a route follows, from BRouter's per-section OSM tags, with the
// map's colours (style/src/palette.ts), so the elevation chart reads like the map.

export type WayKind =
  | "t1" | "t2" | "t3" | "t4" | "t5" | "t6" | "ferrata" | "path" | "track" | "road" | "major" | "straight" | "failed";

/** `dots`: white dots over the colour, as the map marks T5 and T6. */
export const WAY_KINDS: Record<WayKind, { label: string; color: string; dots?: boolean }> = {
  t1: { label: "T1 hiking", color: "#FFAA00" },
  t2: { label: "T2 mountain", color: "#3052FF" },
  t3: { label: "T3 demanding", color: "#FF0000" },
  t4: { label: "T4 alpine", color: "#000000" },
  t5: { label: "T5 demanding alpine", color: "#000000", dots: true },
  t6: { label: "T6 difficult alpine", color: "#000000", dots: true },
  // highway=via_ferrata, grey as the map draws it whatever its SAC grade.
  ferrata: { label: "Via ferrata", color: "#666666" },
  path: { label: "Path", color: "#9C6800" },
  track: { label: "Track", color: "#925D3A" },
  road: { label: "Minor road", color: "#A0A4AA" },
  major: { label: "Main road", color: "#555B63" },
  straight: { label: "Off-trail", color: "#B000D6" },
  // Drawn straight because routing failed (the map draws these legs red too).
  failed: { label: "Not routed", color: "#D32F2F" },
};

const SAC: Record<string, WayKind> = {
  hiking: "t1",
  mountain_hiking: "t2",
  demanding_mountain_hiking: "t3",
  alpine_hiking: "t4",
  demanding_alpine_hiking: "t5",
  difficult_alpine_hiking: "t6",
};
const MAJOR = new Set(["motorway", "trunk", "primary", "secondary", "tertiary"]);
const PATHS = new Set(["path", "footway", "bridleway", "steps", "cycleway", "pedestrian"]);

/** Kind of way from BRouter's WayTags ("highway=path sac_scale=mountain_hiking ..."). */
export function wayKind(wayTags: string): WayKind {
  const tags = new Map(wayTags.split(" ").map((t) => t.split("=") as [string, string]));
  const highway = (tags.get("highway") ?? "").replace(/_link$/, "");
  const sac = SAC[tags.get("sac_scale") ?? ""];
  if (highway === "via_ferrata") return "ferrata";
  if (PATHS.has(highway)) return sac ?? "path";
  if (highway === "track") return sac ?? "track";
  if (MAJOR.has(highway)) return "major";
  return sac ?? "road";
}

/**
 * Way tags per coordinate from BRouter's "messages" table: each row ends a section at one of
 * the route's coordinates (lon/lat in micro-degrees) and carries that section's WayTags. The
 * result gives, for coordinate i > 0, the tags of the segment from i − 1 to i.
 */
export function tagsPerCoordinate(coords: readonly (readonly number[])[], messages: unknown): (string | undefined)[] {
  const out = new Array<string | undefined>(coords.length).fill(undefined);
  if (!Array.isArray(messages) || messages.length < 2) return out;
  const header = messages[0] as string[];
  const iLon = header.indexOf("Longitude");
  const iLat = header.indexOf("Latitude");
  const iTags = header.indexOf("WayTags");
  if (iLon < 0 || iLat < 0 || iTags < 0) return out;
  let from = 0;
  for (const row of messages.slice(1) as string[][]) {
    const lon = Number(row[iLon]);
    const lat = Number(row[iLat]);
    let j = from + 1;
    while (j < coords.length && (Math.round(coords[j][0] * 1e6) !== lon || Math.round(coords[j][1] * 1e6) !== lat)) j++;
    if (j >= coords.length) continue;
    for (let k = from + 1; k <= j; k++) out[k] = row[iTags];
    from = j;
  }
  // Anything after the last row belongs to the last section.
  for (let k = from + 1; k < coords.length; k++) out[k] = out[from];
  return out;
}
