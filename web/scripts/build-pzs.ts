// Builds the PZS map archive: every OruxMaps .sqlitedb given is merged into one PMTiles file.
// Usage: node scripts/build-pzs.ts <out.pmtiles> <in.sqlitedb>...   (see `make pzs`)
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { oruxToMbtiles } from "./pzs-mbtiles.ts";

const [out, ...inputs] = process.argv.slice(2);
if (!out || inputs.length === 0) {
  console.error("usage: node build-pzs.ts <out.pmtiles> <in.sqlitedb>...");
  process.exit(2);
}

const mbtiles = `${out}.mbtiles`;
try {
  const info = oruxToMbtiles(inputs, mbtiles);
  // convert refuses to overwrite and writes a clustered archive, like `pmtiles cluster` does for the map.
  rmSync(out, { force: true });
  execFileSync("pmtiles", ["convert", mbtiles, out], { stdio: "inherit" });
  console.log(
    `${out}: ${info.tiles} tiles from ${inputs.length} file(s), zoom ${info.minzoom}-${info.maxzoom}, ` +
      `bounds ${info.bounds.map((n) => n.toFixed(4)).join(",")}` +
      (info.skipped ? `, skipped ${info.skipped} tiles with s != 0` : ""),
  );
} catch (err) {
  console.error((err as Error).message);
  rmSync(out, { force: true });
  process.exitCode = 1;
} finally {
  rmSync(mbtiles, { force: true });
}
