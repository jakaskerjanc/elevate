// Renders reference images of the test views from a raster tile server (by default the
// local Elevate server, scripts/elevate-server.sh) into data/ref/<view>-z<zoom>.png.
//
//   node scripts/render-ref.ts [view-id ...]
//
// The images match `compare.ts` exactly: same viewport, same centre, same ground scale.
// MapLibre zoom z draws the world 512·2^z px wide, so the raster tiles (256 px) are taken
// from zoom z+1.
// Env: REF_TILES (default http://127.0.0.1:8486/{z}/{x}/{y}.png?task=elevate),
//      CHROMIUM (default /usr/bin/chromium).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { loadViews, viewZooms, type View } from "./views.ts";

const TILE = 256;
const tiles = process.env.REF_TILES ?? "http://127.0.0.1:8486/{z}/{x}/{y}.png?task=elevate";
const refDir = path.resolve(import.meta.dirname, "../../data/ref");
const config = loadViews();
const only = process.argv.slice(2);
const views = only.length ? config.views.filter((v) => only.includes(v.id)) : config.views;
if (!views.length) throw new Error(`no views match ${only.join(", ")}`);
mkdirSync(refDir, { recursive: true });

/** Web Mercator pixel position of lon/lat in a world `world` px wide. */
function project([lon, lat]: [number, number], world: number): [number, number] {
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * world, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world];
}

function mosaic(view: View, zoom: number): string {
  const { width, height } = config.viewport;
  const z = zoom + 1;
  const [cx, cy] = project(view.center, TILE * 2 ** z);
  const left = cx - width / 2;
  const top = cy - height / 2;
  const imgs: string[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width - 1) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height - 1) / TILE); ty++) {
      const url = tiles.replace("{z}", String(z)).replace("{x}", String(tx)).replace("{y}", String(ty));
      imgs.push(`<img src="${url}" style="left:${tx * TILE - left}px;top:${ty * TILE - top}px">`);
    }
  }
  return `<!doctype html><style>
    body { margin: 0; width: ${width}px; height: ${height}px; position: relative; overflow: hidden; background: #fff; }
    img { position: absolute; width: ${TILE}px; height: ${TILE}px; }
  </style>${imgs.join("")}`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
try {
  const page = await browser.newPage({ viewport: config.viewport });
  for (const view of views) {
    for (const zoom of viewZooms(view, config)) {
      await page.setContent(mosaic(view, zoom));
      // Tiles are rendered on request, so this can take a while on first load.
      await page.waitForFunction(
        () => [...document.images].every((i) => i.complete),
        null,
        { timeout: 180_000 },
      );
      const imgCount = await page.evaluate(() => document.images.length);
      const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src));
      // A PZS archive covers only its sheets: tiles beyond the edge stay blank (white). Only a
      // view with no tile at all means the server is not running.
      if (broken.length === imgCount) throw new Error(`no tile loaded (is the server running? make ref-server):\n  ${broken.slice(0, 5).join("\n  ")}`);
      if (broken.length) console.warn(`  ${view.id} z${zoom}: ${broken.length} of ${imgCount} tiles missing (left blank)`);
      const file = path.join(refDir, `${view.id}-z${zoom}.png`);
      await page.screenshot({ path: file });
      console.log(`reference ${path.relative(path.dirname(refDir), file)}`);
    }
  }
} finally {
  await browser.close();
}
