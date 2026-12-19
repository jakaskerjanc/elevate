// Converts the GURS REZI shapefile (scripts/get-rezi.sh) into point names for the tiles.
//
//   node scripts/build-rezi.ts <rezi-dir> <slovenia.osm.pbf> <out-dir>
//
// Keeps Slovene names of Slovenia, drops streets and the kinds OSM labels itself, takes the
// midpoint vertex of each label-placement line, works out the zoom range from the source scale,
// and drops names an OSM object of the same name already carries within 1 km. Writes
// <out-dir>/rezi-z8|z10|z13|z14.geojson (names from zoom 15 go in the z14 file: the tiles stop
// at zoom 14 and the style filters by the minzoom property).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { listBlocks, readPbf, type Tags } from "./osm-pbf.ts";
import { d96tmToWgs84, dedupeAgainstOsm, kindOf, parseDbf, parseShp, zoomBands } from "./rezi.ts";

const [reziDir, pbf, outDir] = process.argv.slice(2);
if (!reziDir || !pbf || !outDir) {
  console.error("usage: node scripts/build-rezi.ts <rezi-dir> <slovenia.osm.pbf> <out-dir>");
  process.exit(2);
}

const NAME_KEYS = ["name", "name:sl", "alt_name", "old_name", "loc_name", "official_name", "short_name"];
const NAME_FIELDS = ["BESEDILO", "IME", "NAZIV", "IME_DANOST", "GEOGR_IME", "NAME"];

function findShp(dir: string): string {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.toLowerCase().endsWith(".shp") ? [path.join(d, e.name)] : []));
  for (const shp of walk(dir)) {
    const dbf = shp.replace(/\.shp$/i, ".dbf");
    if (!existsSync(dbf)) continue;
    const row = parseDbf(readFileSync(dbf), "utf-8")[0];
    if (row && "MERILO" in row && "TIP_DANOST" in row) return shp;
  }
  throw new Error(`no REZI shapefile (with MERILO and TIP_DANOST) under ${dir}: run scripts/get-rezi.sh`);
}

const shp = findShp(reziDir);
const base = shp.replace(/\.shp$/i, "");
const cpg = existsSync(base + ".cpg") ? readFileSync(base + ".cpg", "utf8").trim() : "utf-8";
const encoding = /1250/.test(cpg) ? "windows-1250" : /8859-2/.test(cpg) ? "iso-8859-2" : "utf-8";
const rows = parseDbf(readFileSync(base + ".dbf"), encoding);
const geoms = parseShp(readFileSync(shp));
if (rows.length !== geoms.length) throw new Error(`${rows.length} dbf rows but ${geoms.length} shapes`);
const nameField = NAME_FIELDS.find((f) => f in rows[0]);
if (!nameField) throw new Error(`no name field among ${NAME_FIELDS.join(", ")}; fields: ${Object.keys(rows[0]).join(", ")}`);
console.log(`${rows.length} records, name field ${nameField}, encoding ${encoding}`);

// ------------------------------------------------------------ filter and project
const dropped = new Map<string, number>();
const drop = (why: string) => dropped.set(why, (dropped.get(why) ?? 0) + 1);
type Rec = { name: string; kind: string; lon: number; lat: number; feature: string; scale: number };
const recs: Rec[] = [];
rows.forEach((row, i) => {
  if (row.JEZIK !== "slv") return drop("language");
  if (row.DRZAVA !== "5") return drop("country");
  const name = row[nameField]?.trim();
  if (!name) return drop("empty name");
  const kind = kindOf(row.TIP_DANOST);
  if (!kind) return drop(`kind ${row.TIP_DANOST}`);
  const pts = geoms[i];
  if (!pts) return drop("null geometry");
  const [lon, lat] = d96tmToWgs84(...pts[Math.floor(pts.length / 2)]);
  recs.push({ name, kind, lon, lat, feature: row.ID_DANOST, scale: Number(row.MERILO) });
});

// ------------------------------------------------------------ OSM names
const osmNames: { name: string; lon: number; lat: number }[] = [];
const namesOf = (t: Tags) => NAME_KEYS.map((k) => t[k]).filter(Boolean).flatMap((v) => v.split(";"));
const blocks = listBlocks(pbf);
const wayMiddle: { id: number; names: string[]; mid: number }[] = [];
readPbf(pbf, {
  node: (_id, lon, lat, tags) => tags && namesOf(tags).forEach((name) => osmNames.push({ name, lon, lat })),
  way: (w) => {
    const names = namesOf(w.tags);
    if (names.length && w.refs.length) wayMiddle.push({ id: w.id, names, mid: w.refs[w.refs.length >> 1] });
  },
}, blocks);
const mids = new Map(wayMiddle.map((w) => [w.mid, w]));
readPbf(pbf, { node: (id, lon, lat) => {
  const w = mids.get(id);
  if (w) w.names.forEach((name) => osmNames.push({ name, lon, lat }));
} }, blocks);
console.log(`${osmNames.length} OSM names to dedupe against`);

const kept = dedupeAgainstOsm(recs, osmNames, 1000);
const bands = zoomBands(kept);

// ------------------------------------------------------------ write
const files: Record<string, object[]> = { "8": [], "10": [], "13": [], "14": [] };
const perKind = new Map<string, number>();
kept.forEach((r, i) => {
  const { minzoom, maxzoom } = bands[i];
  files[String(Math.min(minzoom, 14))]?.push({
    type: "Feature",
    geometry: { type: "Point", coordinates: [+r.lon.toFixed(6), +r.lat.toFixed(6)] },
    properties: { name: r.name, kind: r.kind, minzoom, maxzoom },
  });
  perKind.set(r.kind, (perKind.get(r.kind) ?? 0) + 1);
});
mkdirSync(outDir, { recursive: true });
for (const [z, features] of Object.entries(files)) writeFileSync(path.join(outDir, `rezi-z${z}.geojson`), JSON.stringify({ type: "FeatureCollection", features }));
console.log(`kept ${kept.length} of ${recs.length} (${recs.length - kept.length} duplicate an OSM name)`);
console.log("kept per kind:", Object.fromEntries([...perKind].sort()));
console.log("dropped:", Object.fromEntries([...dropped].sort()));
