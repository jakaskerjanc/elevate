// Extracts Slovenia's state border from the OSM extract the tiles are made from, as a GeoJSON
// polygon: the relation boundary=administrative, admin_level=2, ISO3166-1=SI. The style build
// (style/build-style.ts) turns it into the mask that hides the terrain, hiking map and elevation
// layers outside the country, like the orthophoto (which GURS only covers inside it).
//
//   node scripts/build-border.ts <extract.osm.pbf> <out.geojson>
import { writeFileSync } from "node:fs";
import { listBlocks, readPbf } from "./osm-pbf.ts";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/build-border.ts <extract.osm.pbf> <out.geojson>");
  process.exit(2);
}

const blocks = listBlocks(input);
let memberIds: number[] | undefined;
const infos = readPbf(input, {
  relation(r) {
    if (r.tags.boundary === "administrative" && r.tags.admin_level === "2" && r.tags["ISO3166-1"] === "SI") {
      memberIds = r.members.filter((m) => m.type === "way" && m.role !== "inner").map((m) => m.ref);
    }
  },
}, blocks);
if (!memberIds) throw new Error("the extract holds no Slovenia border relation");

const wanted = new Set(memberIds);
const wayRefs = new Map<number, number[]>();
const wantedNodes = new Set<number>();
readPbf(input, {
  way(w) {
    if (!wanted.has(w.id)) return;
    wayRefs.set(w.id, w.refs);
    for (const r of w.refs) wantedNodes.add(r);
  },
}, infos.filter((b) => b.ways));
const missing = memberIds.filter((id) => !wayRefs.has(id));
if (missing.length) throw new Error(`${missing.length} border ways are not in the extract (e.g. ${missing[0]})`);

const coords = new Map<number, [number, number]>();
readPbf(input, {
  node(id, lon, lat) {
    if (wantedNodes.has(id)) coords.set(id, [lon, lat]);
  },
}, infos.filter((b) => b.nodes));

// Chain the member ways end to end into closed rings.
const pending = memberIds.map((id) => [...wayRefs.get(id)!]);
const rings: number[][] = [];
while (pending.length) {
  let ring = pending.pop()!;
  for (let grew = true; grew && ring[0] !== ring[ring.length - 1]; ) {
    grew = false;
    for (let i = 0; i < pending.length; i++) {
      const w = pending[i];
      const tail = ring[ring.length - 1];
      const head = ring[0];
      if (w[0] === tail) ring = ring.concat(w.slice(1));
      else if (w[w.length - 1] === tail) ring = ring.concat(w.slice(0, -1).reverse());
      else if (w[w.length - 1] === head) ring = w.concat(ring.slice(1));
      else if (w[0] === head) ring = w.slice(1).reverse().concat(ring);
      else continue;
      pending.splice(i, 1);
      grew = true;
      break;
    }
  }
  if (ring[0] !== ring[ring.length - 1]) throw new Error("the border ways do not close into a ring");
  rings.push(ring);
}
const polygons = rings.map((ring) => ring.map((id) => coords.get(id)!));
if (polygons.some((p) => p.some((c) => !c))) throw new Error("a border node is missing from the extract");

const area = (p: [number, number][]) => p.reduce((a, c, i) => a + (p[(i + 1) % p.length][0] - c[0]) * (p[(i + 1) % p.length][1] + c[1]), 0) / 2;
// The mainland is the largest ring; others (exclaves, islands) are kept as extra polygons.
const geometry = { type: "MultiPolygon", coordinates: polygons.map((p) => [p]) };
writeFileSync(output, JSON.stringify({ type: "Feature", properties: { name: "Slovenia" }, geometry }));
console.log(`${polygons.length} ring(s), ${polygons.map((p) => p.length).join("+")} points, largest area ${Math.max(...polygons.map((p) => Math.abs(area(p)))).toFixed(3)} deg² -> ${output}`);
