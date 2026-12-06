// Renders the test views from views.json with headless Chromium and writes a side-by-side
// sheet against reference screenshots.
//
//   node scripts/compare.ts [view-id ...]
//
// Output: data/compare/ours/<id>-z<zoom>.png and data/compare/index.html.
// References (optional, never committed): data/ref/<id>-z<zoom>.png, same viewport size.
// Exits 1 if the page logged errors, got HTTP errors, or requested anything off-origin.
// Env: CHROMIUM (default /usr/bin/chromium).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

interface View {
  id: string;
  name: string;
  center: [number, number];
}
interface Views {
  zooms: number[];
  viewport: { width: number; height: number };
  views: View[];
}

const webDir = path.resolve(import.meta.dirname, "..");
const dataDir = path.resolve(webDir, "../data");
const oursDir = path.join(dataDir, "compare/ours");
const refDir = path.join(dataDir, "ref");
const config: Views = JSON.parse(readFileSync(path.join(import.meta.dirname, "views.json"), "utf8"));

const only = process.argv.slice(2);
const views = only.length ? config.views.filter((v) => only.includes(v.id)) : config.views;
if (!views.length) throw new Error(`no views match ${only.join(", ")}`);
mkdirSync(oursDir, { recursive: true });

const server = await createServer({ root: webDir, logLevel: "error", server: { port: 5199 } });
await server.listen();
const origin = server.resolvedUrls!.local[0].replace(/\/$/, "");

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: config.viewport });

const problems: string[] = [];
const warnings: string[] = [];
const external = new Set<string>();
page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()} (${m.location().url}:${m.location().lineNumber})`));
page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
page.on("request", (r) => {
  const u = new URL(r.url());
  if (u.protocol.startsWith("http") && u.origin !== origin) external.add(u.host);
});
page.on("response", (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()} ${r.url()}`));
page.on("requestfailed", (r) => problems.push(`request failed (${r.failure()?.errorText}): ${r.method()} ${r.url()} ${r.headers()["range"] ?? ""}`));

try {
  await page.goto(origin + "/");
  await page.waitForFunction(() => window.potkaMap?.loaded(), null, { timeout: 30_000 });
  // Collect MapLibre errors ourselves (a listener also stops MapLibre logging them to the console).
  // Tile load errors are warnings: MapLibre 6 workers occasionally hand a pmtiles:// URL to plain
  // fetch() ("Failed to fetch"); the area still renders from neighbouring zooms. See PLAN.md M1.
  await page.evaluate(() => {
    const w = window as unknown as { potkaErrors: string[] };
    w.potkaErrors = [];
    window.potkaMap!.on("error", (e: { error?: Error; sourceId?: string; tile?: { tileID: { canonical: { z: number; x: number; y: number } } } }) => {
      const c = e.tile?.tileID.canonical;
      w.potkaErrors.push(c ? `tile ${e.sourceId} ${c.z}/${c.x}/${c.y}: ${e.error?.message}` : `map: ${e.error?.message}`);
    });
  });

  for (const view of views) {
    for (const zoom of config.zooms) {
      await page.evaluate(
        ({ center, zoom }) =>
          new Promise<void>((resolve) => {
            const map = window.potkaMap!;
            map.once("idle", () => resolve());
            map.jumpTo({ center, zoom, bearing: 0, pitch: 0 });
          }),
        { center: view.center, zoom },
      );
      const file = path.join(oursDir, `${view.id}-z${zoom}.png`);
      await page.screenshot({ path: file });
      console.log(`rendered ${path.relative(dataDir, file)}`);
    }
  }
  for (const e of await page.evaluate(() => (window as unknown as { potkaErrors: string[] }).potkaErrors)) {
    (e.startsWith("tile ") ? warnings : problems).push(e);
  }
} finally {
  await browser.close();
  await server.close();
}

// Side-by-side sheet.
const rows = views.flatMap((v) =>
  config.zooms.map((z) => {
    const name = `${v.id}-z${z}.png`;
    const ref = existsSync(path.join(refDir, name))
      ? `<img src="../ref/${name}">`
      : `<div class="missing">no reference<br><code>data/ref/${name}</code></div>`;
    const osm = `https://www.openstreetmap.org/#map=${z + 1}/${v.center[1]}/${v.center[0]}`;
    return `<tr><th>${v.name} · z${z}<br><a href="${osm}">osm.org</a></th><td><img src="ours/${name}"></td><td>${ref}</td></tr>`;
  }),
);
writeFileSync(
  path.join(dataDir, "compare/index.html"),
  `<!doctype html><meta charset="utf-8"><title>potka style comparison</title>
<style>
  body { font: 14px system-ui, sans-serif; margin: 16px; }
  table { border-collapse: collapse; } th { text-align: left; vertical-align: top; padding: 8px; width: 10em; }
  td { padding: 4px; vertical-align: top; } img { width: 600px; display: block; border: 1px solid #ccc; }
  .missing { width: 600px; height: 400px; display: grid; place-items: center; text-align: center; background: #f4f4f4; color: #777; }
</style>
<table><tr><th></th><th>potka</th><th>reference</th></tr>
${rows.join("\n")}
</table>
`,
);
console.log(`sheet: ${path.join(dataDir, "compare/index.html")}`);

if (warnings.length) console.warn(`\n${warnings.length} warning(s):\n` + warnings.map((w) => `  ${w}`).join("\n"));
if (external.size) problems.push(`off-origin requests: ${[...external].join(", ")}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + [...new Set(problems)].map((p) => `  ${p}`).join("\n"));
  process.exit(1);
}
console.log("no errors, no 404s, no off-origin requests");
