// Re-encodes the PNG tiles of an MBTiles file as WebP, in place (see build-pzs.ts). The PZS exports
// are 8-bit palette PNGs, which lossless WebP barely improves (about 8 %); lossy WebP at quality 80
// is about 64 % smaller with no visible change to the thin trail lines and small labels.
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { tmsRow } from "./pzs-mbtiles.ts";

export const DEFAULT_WEBP_QUALITY = 80;

export type TileEncoder = (png: Uint8Array) => Promise<Uint8Array>;

export interface WebpResult {
  tiles: number;
  bytesBefore: number;
  bytesAfter: number;
}

/** The PZS_WEBP_QUALITY setting: a whole number from 1 to 100, 80 when unset. */
export function parseWebpQuality(value: string | undefined): number {
  if (value === undefined) return DEFAULT_WEBP_QUALITY;
  const quality = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(quality >= 1 && quality <= 100)) throw new Error(`PZS_WEBP_QUALITY must be a whole number from 1 to 100, got "${value}"`);
  return quality;
}

/** Encodes with ImageMagick 7 (`magick`, built with libwebp), one process per tile through pipes. */
export function magickWebpEncoder(quality: number): TileEncoder {
  return (png) =>
    new Promise((resolve, reject) => {
      const child = spawn("magick", ["png:-", "-define", "webp:method=4", "-quality", String(quality), "webp:-"], { stdio: ["pipe", "pipe", "pipe"] });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
      child.on("error", (e) => reject(new Error(`cannot run magick (ImageMagick 7 is needed to build the PZS archive): ${e.message}`)));
      child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`magick exited with ${code}: ${Buffer.concat(err).toString().trim()}`))));
      child.stdin.on("error", () => {}); // a failed magick closes stdin early; "close" reports it
      child.stdin.end(png);
    });
}

/**
 * Replaces every tile of the MBTiles file with `encode(tile)` and sets the metadata format to
 * "webp". Encodes run `concurrency` at a time; nothing is written unless all of them succeed.
 */
export async function reencodeMbtilesToWebp(
  file: string,
  options: { encode: TileEncoder; concurrency: number },
): Promise<WebpResult> {
  const db = new DatabaseSync(file);
  try {
    const keys = db.prepare("SELECT zoom_level z, tile_column x, tile_row r FROM tiles").all() as { z: number; x: number; r: number }[];
    const select = db.prepare("SELECT tile_data d FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?");
    const encoded: Uint8Array[] = new Array(keys.length);
    let bytesBefore = 0;
    let bytesAfter = 0;
    let next = 0;
    let failure: Error | undefined;
    const worker = async () => {
      while (!failure && next < keys.length) {
        const i = next++;
        const { z, x, r } = keys[i];
        try {
          const png = (select.get(z, x, r) as { d: Uint8Array }).d;
          bytesBefore += png.length;
          encoded[i] = await options.encode(png);
          bytesAfter += encoded[i].length;
        } catch (err) {
          failure ??= new Error(`tile ${z}/${x}/${tmsRow(z, r)}: ${(err as Error).message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, worker));
    if (failure) throw failure;
    db.exec("BEGIN");
    const update = db.prepare("UPDATE tiles SET tile_data = ? WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?");
    keys.forEach(({ z, x, r }, i) => update.run(encoded[i], z, x, r));
    db.exec("UPDATE metadata SET value = 'webp' WHERE name = 'format'");
    db.exec("COMMIT");
    return { tiles: keys.length, bytesBefore, bytesAfter };
  } finally {
    db.close();
  }
}
