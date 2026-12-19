// Converts OruxMaps tile databases (the .sqlitedb exports of the PZS hiking map) into one MBTiles
// file, which `pmtiles convert` turns into the archive the site reads (see build-pzs.ts).
//
// Orux layout: tiles(x, y, z, s, image) with the stored z = 17 - realZoom, y already counted from
// the top like XYZ tiles (MBTiles counts rows from the bottom), and s always 0 in the files seen.
import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const ORUX_ZOOM_BASE = 17;

/** The MBTiles (TMS) row of an XYZ row. */
export const tmsRow = (zoom: number, y: number): number => 2 ** zoom - 1 - y;

export interface PzsInfo {
  /** Tiles in the output. */
  tiles: number;
  /** Input tiles left out because their s was not 0. */
  skipped: number;
  minzoom: number;
  maxzoom: number;
  /** [west, south, east, north] in degrees. */
  bounds: [number, number, number, number];
  attribution: string;
}

const tileToLon = (x: number, zoom: number): number => (x / 2 ** zoom) * 360 - 180;
const tileToLat = (y: number, zoom: number): number => {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
};

/** Puts a later tile over an earlier one at the same position: how overlapping regions merge. */
export type TileCompositor = (under: Uint8Array, over: Uint8Array) => Uint8Array;

/**
 * Composites with ImageMagick 7 (`magick`). Each export clips its region to an outline, so the
 * tiles along its edge are mostly transparent: replacing the neighbour's tile with one would
 * leave a hole where the neighbour has the map.
 */
export const magickComposeOver: TileCompositor = (under, over) => {
  const dir = mkdtempSync(path.join(tmpdir(), "pzs-compose-"));
  try {
    writeFileSync(path.join(dir, "under.png"), under);
    writeFileSync(path.join(dir, "over.png"), over);
    return execFileSync("magick", ["under.png", "over.png", "-compose", "over", "-composite", "png:-"], { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

function openOrux(file: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const has = (name: string) => db!.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    if (!has("tiles")) throw new Error("no tiles table");
    // Selecting the columns proves the layout before anything is written.
    db.prepare("SELECT x, y, z, s, image FROM tiles LIMIT 1").get();
    return db;
  } catch (err) {
    db?.close();
    throw new Error(`${file}: not an OruxMaps tile database (${(err as Error).message})`);
  }
}

/**
 * Writes `out` (overwritten) from the given OruxMaps files. Inputs are applied in order. A tile
 * at a position an earlier file already has goes over it with `options.compose`, or replaces it
 * when none is given. Nothing is left at `out` if an input is rejected.
 */
export function oruxToMbtiles(inputs: string[], out: string, options: { compose?: TileCompositor } = {}): PzsInfo {
  const part = `${out}.part`;
  rmSync(part, { force: true });
  const db = new DatabaseSync(part);
  const attributions: string[] = [];
  let skipped = 0;
  try {
    db.exec(`
      CREATE TABLE metadata (name TEXT, value TEXT);
      CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
      CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
      BEGIN;`);
    const insert = db.prepare("INSERT OR REPLACE INTO tiles VALUES (?, ?, ?, ?)");
    const existing = db.prepare("SELECT tile_data d FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?");
    for (const file of inputs) {
      const src = openOrux(file);
      try {
        const attribution = src.prepare("SELECT value FROM meta WHERE key = 'attribution'").get() as { value?: string } | undefined;
        if (attribution?.value && !attributions.includes(attribution.value)) attributions.push(attribution.value);
        skipped += Number((src.prepare("SELECT count(*) n FROM tiles WHERE s <> 0").get() as { n: number }).n);
        for (const t of src.prepare("SELECT x, y, z, image FROM tiles WHERE s = 0").iterate() as Iterable<{ x: number; y: number; z: number; image: Uint8Array }>) {
          const zoom = ORUX_ZOOM_BASE - t.z;
          if (zoom < 0) throw new Error(`${file}: tile with stored zoom ${t.z} is above the Orux base ${ORUX_ZOOM_BASE}`);
          const row = tmsRow(zoom, t.y);
          const under = options.compose ? (existing.get(zoom, t.x, row) as { d: Uint8Array } | undefined) : undefined;
          insert.run(zoom, t.x, row, under ? options.compose!(under.d, t.image) : t.image);
        }
      } finally {
        src.close();
      }
    }
    const stats = db.prepare("SELECT count(*) n, min(zoom_level) lo, max(zoom_level) hi FROM tiles").get() as { n: number; lo: number | null; hi: number | null };
    if (!stats.n || stats.lo === null || stats.hi === null) throw new Error("the input files hold no tiles");
    const top = db
      .prepare("SELECT min(tile_column) x0, max(tile_column) x1, min(tile_row) r0, max(tile_row) r1 FROM tiles WHERE zoom_level = ?")
      .get(stats.hi) as { x0: number; x1: number; r0: number; r1: number };
    // XYZ rows run from the top: the northmost row is the largest TMS row.
    const yNorth = tmsRow(stats.hi, top.r1);
    const ySouth = tmsRow(stats.hi, top.r0);
    const bounds: PzsInfo["bounds"] = [
      tileToLon(top.x0, stats.hi),
      tileToLat(ySouth + 1, stats.hi),
      tileToLon(top.x1 + 1, stats.hi),
      tileToLat(yNorth, stats.hi),
    ];
    const attribution = attributions.join(" · ");
    const meta: Record<string, string> = {
      name: "PZS map",
      type: "baselayer",
      version: "1",
      format: "png",
      minzoom: String(stats.lo),
      maxzoom: String(stats.hi),
      bounds: bounds.join(","),
      attribution,
    };
    const addMeta = db.prepare("INSERT INTO metadata VALUES (?, ?)");
    for (const [name, value] of Object.entries(meta)) addMeta.run(name, value);
    db.exec("COMMIT");
    db.close();
    renameSync(part, out);
    return { tiles: stats.n, skipped, minzoom: stats.lo, maxzoom: stats.hi, bounds, attribution };
  } catch (err) {
    try {
      db.close();
    } catch {
      // Already closed.
    }
    rmSync(part, { force: true });
    throw err;
  }
}
