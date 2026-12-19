// Prints what the vector tiles hold around a point: the number of features of a source layer
// that MapLibre has loaded there, and the properties of the first five.
//
//   node scripts/query-features.ts <lon> <lat> <zoom> <source-layer> [filter-json]
//   node scripts/query-features.ts 14.42 46.38 13 rezi_name '["==",["get","kind"],"field"]'
//
// With AGG=<property> it prints a histogram of that property instead of the first five features.
// Loads the app headless like compare.ts does. Env: CHROMIUM (default /usr/bin/chromium).
import path from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const [lon, lat, zoom, sourceLayer, filterJson] = process.argv.slice(2);
if (!lon || !lat || !zoom || !sourceLayer) {
  console.error("usage: node scripts/query-features.ts <lon> <lat> <zoom> <source-layer> [filter-json]");
  process.exit(2);
}
const filter = filterJson ? JSON.parse(filterJson) : undefined;

const server = await createServer({ root: path.resolve(import.meta.dirname, ".."), logLevel: "error", server: { port: 5197 } });
await server.listen();
const origin = server.resolvedUrls!.local[0].replace(/\/$/, "");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await page.goto(origin + "/");
  await page.waitForFunction(() => window.elevateMap?.loaded(), null, { timeout: 30_000 });
  const result = await page.evaluate(
    ({ center, zoom, sourceLayer, filter, agg }) =>
      new Promise<{ count: number; first: unknown[]; counts: Record<string, number> }>((resolve) => {
        const map = window.elevateMap!;
        map.once("idle", () => {
          const features = map.querySourceFeatures("openmaptiles", { sourceLayer, ...(filter ? { filter } : {}) });
          const counts: Record<string, number> = {};
          if (agg) for (const f of features) counts[String(f.properties?.[agg])] = (counts[String(f.properties?.[agg])] ?? 0) + 1;
          resolve({ count: features.length, first: features.slice(0, 5).map((f) => f.properties), counts });
        });
        map.jumpTo({ center, zoom, bearing: 0, pitch: 0 });
      }),
    { center: [Number(lon), Number(lat)] as [number, number], zoom: Number(zoom), sourceLayer, filter, agg: process.env.AGG ?? "" },
  );
  console.log(`${result.count} features in ${sourceLayer}`);
  if (process.env.AGG) console.log(JSON.stringify(Object.entries(result.counts).sort((a, b) => b[1] - a[1])));
  else for (const p of result.first) console.log(JSON.stringify(p));
} finally {
  await browser.close();
  await server.close();
}
