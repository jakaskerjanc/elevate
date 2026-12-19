import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { magickComposeOver, oruxToMbtiles, tmsRow } from "../scripts/pzs-mbtiles.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pzs-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

type Tile = [x: number, y: number, z: number, s: number, blob?: string];

/** A tiny OruxMaps file: meta(key,value) and tiles(x,y,z,s,image), like the real exports. */
function oruxFile(name: string, tiles: Tile[], attribution = "Karte Planinske zveze Slovenije"): string {
  const file = path.join(dir, name);
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)");
  db.exec("CREATE TABLE tiles (x int, y int, z int, s int, image blob, PRIMARY KEY (x,y,z,s))");
  db.prepare("INSERT INTO meta VALUES ('attribution', ?)").run(attribution);
  const insert = db.prepare("INSERT INTO tiles VALUES (?, ?, ?, ?, ?)");
  for (const [x, y, z, s, blob = "png"] of tiles) insert.run(x, y, z, s, Buffer.from(blob));
  db.close();
  return file;
}

const read = <T>(file: string, sql: string): T[] => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
};

describe("oruxToMbtiles", () => {
  it("maps stored zoom 2 to zoom_level 15 and flips the row", () => {
    const out = path.join(dir, "out.mbtiles");
    oruxToMbtiles([oruxFile("a.sqlitedb", [[17689, 11597, 2, 0]])], out);
    expect(read(out, "SELECT zoom_level z, tile_column x, tile_row y FROM tiles")).toEqual([
      { z: 15, x: 17689, y: tmsRow(15, 11597) },
    ]);
    expect(tmsRow(15, 11597)).toBe(2 ** 15 - 1 - 11597);
  });

  it("writes format, zoom range, bounds and attribution", () => {
    const out = path.join(dir, "out.mbtiles");
    const info = oruxToMbtiles([oruxFile("a.sqlitedb", [[17689, 11597, 2, 0], [1105, 724, 6, 0]])], out);
    const meta = Object.fromEntries(read<{ name: string; value: string }>(out, "SELECT name, value FROM metadata").map((r) => [r.name, r.value]));
    expect(meta.format).toBe("png");
    expect(meta.minzoom).toBe("11");
    expect(meta.maxzoom).toBe("15");
    expect(meta.attribution).toBe("Karte Planinske zveze Slovenije");
    // Bounds are the tile extents at the top zoom: tile 17689/11597 spans lon 14.3372.., lat ..46.4606.
    const [w, s, e, n] = meta.bounds.split(",").map(Number);
    expect(w).toBeCloseTo(14.3372, 3);
    expect(n).toBeCloseTo(46.4606, 3);
    expect(e).toBeGreaterThan(w);
    expect(n).toBeGreaterThan(s);
    expect(info).toMatchObject({ tiles: 2, skipped: 0, minzoom: 11, maxzoom: 15 });
    expect(info.bounds).toEqual([w, s, e, n]);
  });

  it("a later file replaces an overlapping tile", () => {
    const out = path.join(dir, "out.mbtiles");
    oruxToMbtiles(
      [oruxFile("a.sqlitedb", [[17689, 11597, 2, 0, "first"]]), oruxFile("b.sqlitedb", [[17689, 11597, 2, 0, "second"]])],
      out,
    );
    const rows = read<{ data: Uint8Array }>(out, "SELECT tile_data data FROM tiles");
    expect(rows).toHaveLength(1);
    expect(Buffer.from(rows[0].data).toString()).toBe("second");
  });

  it("composites an overlapping tile over the earlier one when given a compositor", () => {
    const out = path.join(dir, "out.mbtiles");
    const compose = (under: Uint8Array, over: Uint8Array) => Buffer.from(`${Buffer.from(under)}+${Buffer.from(over)}`);
    oruxToMbtiles(
      [
        oruxFile("a.sqlitedb", [[17689, 11597, 2, 0, "A"], [17690, 11597, 2, 0, "only-a"]]),
        oruxFile("b.sqlitedb", [[17689, 11597, 2, 0, "B"]]),
        oruxFile("c.sqlitedb", [[17689, 11597, 2, 0, "C"]]),
      ],
      out,
      { compose },
    );
    const rows = read<{ x: number; data: Uint8Array }>(out, "SELECT tile_column x, tile_data data FROM tiles ORDER BY x");
    expect(rows.map((r) => Buffer.from(r.data).toString())).toEqual(["A+B+C", "only-a"]);
  });

  it("skips tiles with s other than 0 and counts them", () => {
    const out = path.join(dir, "out.mbtiles");
    const info = oruxToMbtiles([oruxFile("a.sqlitedb", [[17689, 11597, 2, 0], [17690, 11597, 2, 1]])], out);
    expect(info.skipped).toBe(1);
    expect(info.tiles).toBe(1);
    expect(read(out, "SELECT 1 FROM tiles")).toHaveLength(1);
  });

  it("rejects a file without a tiles table naming the file", () => {
    const broken = path.join(dir, "broken.sqlitedb");
    const db = new DatabaseSync(broken);
    db.exec("CREATE TABLE other (a int)");
    db.close();
    const out = path.join(dir, "out.mbtiles");
    expect(() => oruxToMbtiles([broken], out)).toThrow(/broken\.sqlitedb/);
    expect(existsSync(out)).toBe(false);
  });

  it("joins different attributions and keeps a repeated one once", () => {
    const out = path.join(dir, "out.mbtiles");
    const same = oruxToMbtiles(
      [oruxFile("a.sqlitedb", [[1, 1, 2, 0]]), oruxFile("b.sqlitedb", [[2, 1, 2, 0]])],
      out,
    );
    expect(same.attribution).toBe("Karte Planinske zveze Slovenije");
    const mixed = oruxToMbtiles(
      [oruxFile("c.sqlitedb", [[1, 1, 2, 0]], "Map A"), oruxFile("d.sqlitedb", [[2, 1, 2, 0]], "Map B")],
      out,
    );
    expect(mixed.attribution).toBe("Map A · Map B");
  });
});

const hasMagick = (() => {
  try {
    execFileSync("magick", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe("magickComposeOver", () => {
  it.skipIf(!hasMagick)("keeps the earlier tile where the later one is transparent", () => {
    const under = execFileSync("magick", ["-size", "8x8", "xc:red", "png:-"]);
    // Left half transparent, right half blue.
    const over = execFileSync("magick", ["-size", "8x8", "xc:none", "-fill", "blue", "-draw", "rectangle 4,0 7,7", "png:-"]);
    const merged = Buffer.from(magickComposeOver(under, over));
    const pixel = (x: number) => execFileSync("magick", ["png:-", "-format", `%[pixel:p{${x},4}]`, "info:"], { input: merged }).toString();
    expect(pixel(1)).toMatch(/^(red|srgba?\(255,0,0)/);
    expect(pixel(6)).toMatch(/^(blue|srgba?\(0,0,255)/);
  });
});
