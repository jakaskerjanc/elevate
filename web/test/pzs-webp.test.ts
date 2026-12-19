import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { magickWebpEncoder, parseWebpQuality, reencodeMbtilesToWebp } from "../scripts/pzs-webp.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pzs-webp-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A small PNG-format MBTiles like oruxToMbtiles writes: three tiles, `format` png. */
function mbtiles(): string {
  const file = path.join(dir, "in.mbtiles");
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE metadata (name TEXT, value TEXT);
    CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
    CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
    INSERT INTO metadata VALUES ('format', 'png'), ('name', 'PZS map');`);
  const insert = db.prepare("INSERT INTO tiles VALUES (?, ?, ?, ?)");
  insert.run(15, 17689, 21170, Buffer.from("png-one"));
  insert.run(15, 17690, 21170, Buffer.from("png-two!"));
  insert.run(14, 8844, 10585, Buffer.from("png-three"));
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

const fake = async (png: Uint8Array): Promise<Uint8Array> => Buffer.from(`webp:${Buffer.from(png).toString()}`);

describe("reencodeMbtilesToWebp", () => {
  it("replaces every tile with the encoder's output, sets format webp and reports the byte totals", async () => {
    const file = mbtiles();
    const result = await reencodeMbtilesToWebp(file, { encode: fake, concurrency: 2 });
    const rows = read<{ z: number; x: number; y: number; data: Uint8Array }>(file, "SELECT zoom_level z, tile_column x, tile_row y, tile_data data FROM tiles ORDER BY z, x");
    expect(rows.map((r) => [r.z, r.x, r.y, Buffer.from(r.data).toString()])).toEqual([
      [14, 8844, 10585, "webp:png-three"],
      [15, 17689, 21170, "webp:png-one"],
      [15, 17690, 21170, "webp:png-two!"],
    ]);
    expect(read<{ value: string }>(file, "SELECT value FROM metadata WHERE name = 'format'")).toEqual([{ value: "webp" }]);
    expect(read<{ value: string }>(file, "SELECT value FROM metadata WHERE name = 'name'")).toEqual([{ value: "PZS map" }]);
    expect(result).toEqual({ tiles: 3, bytesBefore: 7 + 8 + 9, bytesAfter: 12 + 13 + 14 });
  });

  it("never runs more encodes at once than the concurrency", async () => {
    let running = 0;
    let peak = 0;
    const slow = async (png: Uint8Array) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return png;
    };
    await reencodeMbtilesToWebp(mbtiles(), { encode: slow, concurrency: 2 });
    expect(peak).toBe(2);
  });

  it("leaves the file untouched and names the tile when an encode fails", async () => {
    const file = mbtiles();
    const failing = async (png: Uint8Array) => {
      if (Buffer.from(png).toString() === "png-two!") throw new Error("bad image");
      return Buffer.from("x");
    };
    await expect(reencodeMbtilesToWebp(file, { encode: failing, concurrency: 2 })).rejects.toThrow(/15\/17690\/.*bad image/);
    expect(read<{ n: number }>(file, "SELECT count(*) n FROM tiles WHERE tile_data = CAST('x' AS BLOB)")[0].n).toBe(0);
    expect(read<{ value: string }>(file, "SELECT value FROM metadata WHERE name = 'format'")).toEqual([{ value: "png" }]);
  });
});

describe("parseWebpQuality", () => {
  it("defaults to 80 and accepts whole numbers from 1 to 100", () => {
    expect(parseWebpQuality(undefined)).toBe(80);
    expect(parseWebpQuality("90")).toBe(90);
    expect(parseWebpQuality("1")).toBe(1);
    expect(parseWebpQuality("100")).toBe(100);
  });

  it("rejects anything else, naming the value", () => {
    for (const bad of ["0", "101", "80.5", "high", ""]) expect(() => parseWebpQuality(bad)).toThrow(new RegExp(`PZS_WEBP_QUALITY.*${bad}`));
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

describe("magickWebpEncoder", () => {
  it.skipIf(!hasMagick)("turns a PNG into a WebP", async () => {
    const png = execFileSync("magick", ["-size", "16x16", "xc:red", "png:-"]);
    const webp = Buffer.from(await magickWebpEncoder(80)(png));
    expect(webp.subarray(0, 4).toString()).toBe("RIFF");
    expect(webp.subarray(8, 12).toString()).toBe("WEBP");
  });

  it.skipIf(!hasMagick)("rejects bytes that are not an image", async () => {
    await expect(magickWebpEncoder(80)(Buffer.from("not an image"))).rejects.toThrow();
  });
});
