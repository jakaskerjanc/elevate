// Builds the place search index (web/public/places.json) from the OSM extract the tiles are made
// from: named peaks, passes, huts, settlements, lakes and other outdoor places, with kind,
// elevation, an importance score and the nearest town.
//
//   node scripts/build-places.ts <extract.osm.pbf> <out.json>
//
// Three passes over the file (osm-pbf.ts, no native tools): tagged nodes, ways and relations;
// then the member ways of relations (lakes are often multipolygons); then the coordinates of the
// nodes those ways use, reading only the blocks whose id range can hold them.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { KINDS, type Kind } from "../src/search/kinds.ts";
import { normalize, type IndexFile, type IndexRow } from "../src/search/places.ts";
import { listBlocks, readPbf, type Tags } from "./osm-pbf.ts";
import { aliases, classify, importance, parseEle } from "./place-tags.ts";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/build-places.ts <extract.osm.pbf> <out.json>");
  process.exit(2);
}

// ---------------------------------------------------------------- read
interface Candidate {
  name: string;
  kind: Kind;
  tags: Tags;
  lon: number;
  lat: number;
  /** Extent in metres (areas and lines); 0 for points. */
  extent: number;
  area: number;
}
interface Shape { kind: Kind; tags: Tags; refs?: number[]; ways?: number[] }

const t0 = Date.now();
const log = (msg: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${msg}`);
const candidates: Candidate[] = [];
const ways = new Map<number, Shape>();
const relations = new Map<number, Shape>();
const memberWays = new Map<number, number[]>(); // way id → its node ids (relation members)
const wantedNodes = new Set<number>();

const blocks = listBlocks(input);
const infos = readPbf(input, {
  node(_id, lon, lat, tags) {
    if (!tags?.name) return;
    const kind = classify(tags);
    if (kind) candidates.push({ name: tags.name, kind, tags, lon, lat, extent: 0, area: 0 });
  },
  way(w) {
    if (!w.tags.name) return;
    const kind = classify(w.tags);
    if (!kind) return;
    ways.set(w.id, { kind, tags: w.tags, refs: w.refs });
    for (const r of w.refs) wantedNodes.add(r);
  },
  relation(r) {
    if (!r.tags.name || (r.tags.type !== "multipolygon" && r.tags.type !== "boundary")) return;
    const kind = classify(r.tags);
    if (!kind) return;
    const outer = r.members.filter((m) => m.type === "way" && m.role !== "inner").map((m) => m.ref);
    relations.set(r.id, { kind, tags: r.tags, ways: outer });
    for (const id of outer) memberWays.set(id, []);
  },
}, blocks);
log(`pass 1: ${candidates.length} nodes, ${ways.size} ways, ${relations.size} relations`);

if (memberWays.size) {
  readPbf(input, {
    way(w) {
      if (!memberWays.has(w.id)) return;
      memberWays.set(w.id, w.refs);
      for (const r of w.refs) wantedNodes.add(r);
    },
  }, infos.filter((b) => b.ways));
  log(`pass 2: ${memberWays.size} relation member ways`);
}

const wanted = Float64Array.from(wantedNodes).sort();
const holdsWanted = (min: number, max: number) => {
  let lo = 0;
  let hi = wanted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (wanted[mid] < min) lo = mid + 1;
    else hi = mid;
  }
  return lo < wanted.length && wanted[lo] <= max;
};
const coords = new Map<number, [number, number]>();
readPbf(input, {
  node(id, lon, lat) {
    if (wantedNodes.has(id)) coords.set(id, [lon, lat]);
  },
}, infos.filter((b) => b.nodes && holdsWanted(b.minNode, b.maxNode)));
log(`pass 3: ${coords.size} of ${wantedNodes.size} way nodes`);

// ---------------------------------------------------------------- geometry
const R = 6371008.8;
const rad = Math.PI / 180;

/** Label point, extent and area of a ring or line. */
function shapeOf(pts: [number, number][], closed: boolean): { lon: number; lat: number; extent: number; area: number } | undefined {
  if (!pts.length) return undefined;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  const kx = R * rad * Math.cos(((s + n) / 2) * rad);
  const ky = R * rad;
  const extent = Math.max((e - w) * kx, (n - s) * ky);
  if (closed && pts.length >= 4) {
    // Area centroid (shoelace) in local metres around the first point.
    const [x0, y0] = pts[0];
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const x1 = (pts[i][0] - x0) * kx, y1 = (pts[i][1] - y0) * ky;
      const x2 = (pts[i + 1][0] - x0) * kx, y2 = (pts[i + 1][1] - y0) * ky;
      const f = x1 * y2 - x2 * y1;
      a += f;
      cx += (x1 + x2) * f;
      cy += (y1 + y2) * f;
    }
    if (Math.abs(a) > 1e-6) {
      return { lon: x0 + cx / (3 * a) / kx, lat: y0 + cy / (3 * a) / ky, extent, area: Math.abs(a) / 2 };
    }
  }
  // A line (ridge, valley): its middle vertex, so the point lies on it.
  const [lon, lat] = pts[Math.floor(pts.length / 2)];
  return { lon, lat, extent, area: closed ? (extent * extent) / 2 : 0 };
}

const pointsOf = (refs: number[]) => refs.flatMap((r) => (coords.has(r) ? [coords.get(r)!] : []));

for (const shape of ways.values()) {
  const refs = shape.refs!;
  const g = shapeOf(pointsOf(refs), refs.length > 3 && refs[0] === refs.at(-1));
  if (g) candidates.push({ name: shape.tags.name, kind: shape.kind, tags: shape.tags, ...g });
}
for (const shape of relations.values()) {
  // Outer rings may be split over several ways: their vertices' bounding box gives the extent,
  // the vertex average the label point, half the box the area (only used for ranking lakes).
  const pts = shape.ways!.flatMap((id) => pointsOf(memberWays.get(id) ?? []));
  const g = shapeOf(pts, false);
  if (!g) continue;
  const lon = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const lat = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  candidates.push({ name: shape.tags.name, kind: shape.kind, tags: shape.tags, lon, lat, extent: g.extent, area: (g.extent * g.extent) / 2 });
}
log(`${candidates.length} candidates`);

// ---------------------------------------------------------------- rank, dedupe, nearest town
interface Entry extends Candidate { ele?: number; imp: number; norm: string }
let entries: Entry[] = candidates.map((c) => {
  const ele = parseEle(c.tags.ele);
  return { ...c, ele, imp: importance(c.kind, c.tags, ele, c.area), norm: normalize(c.name) };
});
// Most important first: the order of the file, and which duplicate survives.
entries.sort((a, b) => b.imp - a.imp || (b.ele ?? 0) - (a.ele ?? 0) || a.name.localeCompare(b.name));

const metres = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
  Math.hypot((a.lon - b.lon) * Math.cos(((a.lat + b.lat) / 2) * rad), a.lat - b.lat) * R * rad;

// One entry per name and spot: a hut drawn as a node and as a building, or a peak that is also
// tagged as a viewpoint. Same name within 500 m (2 km for places that are areas).
const byName = new Map<string, Entry[]>();
entries = entries.filter((e) => {
  const same = byName.get(e.norm) ?? [];
  const limit = Math.max(500, e.extent / 2, 0);
  if (same.some((o) => metres(o, e) < Math.max(limit, o.extent / 2))) return false;
  same.push(e);
  byName.set(e.norm, same);
  return true;
});

// "near <town>" tells apart places that share a name.
const towns = entries.filter((e) => e.kind === "town");
const nearest = (e: Entry) => {
  let best: Entry | undefined;
  let bestD = 25_000;
  for (const t of towns) {
    const d = metres(e, t);
    if (d < bestD) [best, bestD] = [t, d];
  }
  return best;
};

/** Zoom that shows an area or line whole in about 400 px (MapLibre's 512 px tiles). */
function flyZoom(e: Entry): number | undefined {
  if (!e.extent) return undefined;
  const z = Math.log2((40075016 * Math.cos(e.lat * rad) * 400) / (512 * e.extent));
  const zoom = Math.round(Math.min(KINDS[e.kind].zoom, Math.max(9, z)) * 2) / 2;
  return zoom < KINDS[e.kind].zoom ? zoom : undefined;
}

const rows: IndexRow[] = entries.map((e) => {
  const alias = aliases(e.tags);
  const near = e.kind === "town" ? undefined : nearest(e);
  return [
    e.name,
    e.kind,
    Math.round(e.lon * 1e5),
    Math.round(e.lat * 1e5),
    e.ele ?? null,
    e.imp,
    flyZoom(e) ?? null,
    near && near.name !== e.name ? near.name : null,
    alias.length ? alias.join(";") : null,
  ];
});
// Trailing nulls are dropped to keep the file small.
for (const r of rows) while (r.length > 6 && r.at(-1) === null) r.pop();

const file: IndexFile = { version: 1, source: input.split("/").at(-1)!, places: rows };
const json = JSON.stringify(file).replace(/\],\[/g, "],\n[");
writeFileSync(output, json);
const counts = Object.entries(Object.groupBy(entries, (e) => e.kind)).map(([k, v]) => `${k} ${v!.length}`).join(", ");
log(`${rows.length} places → ${output}: ${(json.length / 1024).toFixed(0)} KiB, ${(gzipSync(json).length / 1024).toFixed(0)} KiB gzipped`);
log(counts);
