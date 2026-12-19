// Builds the PZS map archive: every OruxMaps .sqlitedb given is merged into one PMTiles file of
// WebP tiles (the exports' PNGs re-encoded, see pzs-webp.ts; needs ImageMagick 7 `magick`).
// PZS_WEBP_QUALITY (1-100, default 80) sets the WebP quality.
// Usage: node scripts/build-pzs.ts <out.pmtiles> <in.sqlitedb>...   (see `make pzs`)
import { execFileSync } from "node:child_process";
import { rmSync, statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { magickComposeOver, oruxToMbtiles } from "./pzs-mbtiles.ts";
import { magickWebpEncoder, parseWebpQuality, reencodeMbtilesToWebp } from "./pzs-webp.ts";

const [out, ...inputs] = process.argv.slice(2);
if (!out || inputs.length === 0) {
  console.error("usage: node build-pzs.ts <out.pmtiles> <in.sqlitedb>...");
  process.exit(2);
}

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const mbtiles = `${out}.mbtiles`;
try {
  const quality = parseWebpQuality(process.env.PZS_WEBP_QUALITY);
  const info = oruxToMbtiles(inputs, mbtiles, { compose: magickComposeOver });
  console.log(`merged ${info.tiles} tiles from ${inputs.length} file(s); re-encoding as WebP, quality ${quality}...`);
  const webp = await reencodeMbtilesToWebp(mbtiles, { encode: magickWebpEncoder(quality), concurrency: availableParallelism() });
  // convert refuses to overwrite and writes a clustered archive, like `pmtiles cluster` does for the map.
  rmSync(out, { force: true });
  execFileSync("pmtiles", ["convert", mbtiles, out], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(
    `${out}: ${info.tiles} tiles, zoom ${info.minzoom}-${info.maxzoom}, bounds ${info.bounds.map((n) => n.toFixed(4)).join(",")}` +
      (info.skipped ? `, skipped ${info.skipped} tiles with s != 0` : ""),
  );
  console.log(
    `tile data: PNG ${mb(webp.bytesBefore)} -> WebP ${mb(webp.bytesAfter)} (${((1 - webp.bytesAfter / webp.bytesBefore) * 100).toFixed(0)} % smaller); ` +
      `archive ${mb(statSync(out).size)}`,
  );
} catch (err) {
  console.error((err as Error).message);
  rmSync(out, { force: true });
  process.exitCode = 1;
} finally {
  rmSync(mbtiles, { force: true });
}
