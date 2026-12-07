// Renders the test views from views.json with headless Chromium and writes a side-by-side
// sheet against reference screenshots.
//
//   node scripts/compare.ts [--all-layers] [view-id ...]
//
// Layers listed in views.json "hideLayers" (hillshade: the Elevate references have none) are
// hidden while rendering, unless --all-layers is given.
// Output: data/compare/ours/<id>-z<zoom>.png, data/compare/index.html, and for every view
// with a reference: data/compare/diff/<id>-z<zoom>.png and a score in data/compare/scores.json.
// References (optional, never committed): data/ref/<id>-z<zoom>.png, same viewport size;
// `make ref` renders them from the local Elevate server.
//
// Scores (CIE76 colour difference ΔE in Lab, per pixel):
//   pixel match  share of pixels with ΔE ≤ 10 (10 ≈ clearly the same colour family)
//   area ΔE      mean ΔE after averaging 8×8 blocks: how far the overall colours are apart,
//                ignoring exact line and label positions (lower is better; < 5 is close)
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
  hideLayers?: string[];
  viewport: { width: number; height: number };
  views: View[];
}

const webDir = path.resolve(import.meta.dirname, "..");
const dataDir = path.resolve(webDir, "../data");
const oursDir = path.join(dataDir, "compare/ours");
const diffDir = path.join(dataDir, "compare/diff");
const refDir = path.join(dataDir, "ref");
const config: Views = JSON.parse(readFileSync(path.join(import.meta.dirname, "views.json"), "utf8"));

const args = process.argv.slice(2);
const allLayers = args.includes("--all-layers");
const only = args.filter((a) => !a.startsWith("--"));
const views = only.length ? config.views.filter((v) => only.includes(v.id)) : config.views;
if (!views.length) throw new Error(`no views match ${only.join(", ")}`);
mkdirSync(oursDir, { recursive: true });
mkdirSync(diffDir, { recursive: true });

interface Score {
  pixelMatch: number;
  areaDeltaE: number;
}
const scores: Record<string, Score> = {};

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
  // Hiking routes are off by default in the app (web/src/layers.ts); the references show them.
  await page.addInitScript(() => localStorage.setItem("potka:layers", JSON.stringify({ routes: true })));
  await page.goto(origin + "/");
  await page.waitForFunction(() => window.potkaMap?.loaded(), null, { timeout: 30_000 });
  // The references are bare map images: hide zoom buttons, scale bar, attribution and the
  // route planner's panel and profile.
  await page.addStyleTag({ content: ".maplibregl-control-container, .potka-panel, .potka-search, .potka-profile { display: none !important; }" });
  if (!allLayers) {
    await page.evaluate((ids) => ids.forEach((id) => window.potkaMap!.setLayoutProperty(id, "visibility", "none")), config.hideLayers ?? []);
  }
  // Collect MapLibre errors ourselves (a listener also stops MapLibre logging them to the console).
  // Tile load errors are warnings: MapLibre 6 workers occasionally hand a pmtiles:// URL to plain
  // fetch() ("Failed to fetch"); the area still renders from neighbouring zooms.
  await page.evaluate(() => {
    const w = window as unknown as { potkaErrors: string[] };
    w.potkaErrors = [];
    window.potkaMap!.on("error", (ev) => {
      const e = ev as unknown as { error?: Error; sourceId?: string; tile?: { tileID: { canonical: { z: number; x: number; y: number } } } };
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

  // Score each render against its reference, in the browser (canvas does the PNG decoding).
  const scorer = await browser.newPage();
  for (const v of views) {
    for (const z of config.zooms) {
      const name = `${v.id}-z${z}.png`;
      if (!existsSync(path.join(refDir, name))) continue;
      const dataUrl = (dir: string) => "data:image/png;base64," + readFileSync(path.join(dir, name)).toString("base64");
      const result = await scorer.evaluate(scoreImages, { ours: dataUrl(oursDir), ref: dataUrl(refDir) });
      writeFileSync(path.join(diffDir, name), Buffer.from(result.diff.split(",")[1], "base64"));
      scores[name] = { pixelMatch: result.pixelMatch, areaDeltaE: result.areaDeltaE };
    }
  }
} finally {
  await browser.close();
  await server.close();
}

// Side-by-side sheet.
const fmt = (s: Score) => `pixel match ${(s.pixelMatch * 100).toFixed(1)} %<br>area ΔE ${s.areaDeltaE.toFixed(1)}`;
const rows = views.flatMap((v) =>
  config.zooms.map((z) => {
    const name = `${v.id}-z${z}.png`;
    const score = scores[name];
    const ref = existsSync(path.join(refDir, name))
      ? `<img src="../ref/${name}">`
      : `<div class="missing">no reference<br><code>data/ref/${name}</code></div>`;
    const diff = score ? `<img src="diff/${name}">` : "";
    const osm = `https://www.openstreetmap.org/#map=${z + 1}/${v.center[1]}/${v.center[0]}`;
    return `<tr><th>${v.name} · z${z}<br><a href="${osm}">osm.org</a>${score ? `<p>${fmt(score)}</p>` : ""}</th><td><img src="ours/${name}"></td><td>${ref}</td><td>${diff}</td></tr>`;
  }),
);
const scored = Object.values(scores);
const mean = (f: (s: Score) => number) => scored.reduce((a, s) => a + f(s), 0) / scored.length;
const overall = scored.length ? { pixelMatch: mean((s) => s.pixelMatch), areaDeltaE: mean((s) => s.areaDeltaE) } : undefined;
writeFileSync(path.join(dataDir, "compare/scores.json"), JSON.stringify({ overall, views: scores }, null, 1) + "\n");
writeFileSync(
  path.join(dataDir, "compare/index.html"),
  `<!doctype html><meta charset="utf-8"><title>potka style comparison</title>
<style>
  body { font: 14px system-ui, sans-serif; margin: 16px; }
  table { border-collapse: collapse; } th { text-align: left; vertical-align: top; padding: 8px; width: 10em; }
  td { padding: 4px; vertical-align: top; } img { width: 600px; display: block; border: 1px solid #ccc; }
  .missing { width: 600px; height: 400px; display: grid; place-items: center; text-align: center; background: #f4f4f4; color: #777; }
</style>
${overall ? `<p><b>Overall</b> (${scored.length} views): ${fmt(overall).replace("<br>", " · ")}</p>` : ""}
<table><tr><th></th><th>potka</th><th>reference</th><th>difference (white = same, red = far)</th></tr>
${rows.join("\n")}
</table>
`,
);
console.log(`sheet: ${path.join(dataDir, "compare/index.html")}`);
if (overall) console.log(`overall vs reference (${scored.length} views): pixel match ${(overall.pixelMatch * 100).toFixed(1)} %, area ΔE ${overall.areaDeltaE.toFixed(1)}`);

if (warnings.length) console.warn(`\n${warnings.length} warning(s):\n` + warnings.map((w) => `  ${w}`).join("\n"));
if (external.size) problems.push(`off-origin requests: ${[...external].join(", ")}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + [...new Set(problems)].map((p) => `  ${p}`).join("\n"));
  process.exit(1);
}
console.log("no errors, no 404s, no off-origin requests");

/** Runs in the browser: colour difference between two same-sized PNGs (data URLs). */
async function scoreImages({ ours, ref }: { ours: string; ref: string }) {
  const load = async (src: string) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  };
  const a = await load(ours);
  const b = await load(ref);
  if (a.width !== b.width || a.height !== b.height) throw new Error(`size mismatch: ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  const { width: w, height: h } = a;

  // sRGB → CIELAB (D65).
  const lin = (u: number) => ((u /= 255) <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const lab = (d: Uint8ClampedArray, i: number): [number, number, number] => {
    const r = lin(d[i]), g = lin(d[i + 1]), bl = lin(d[i + 2]);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const dE = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

  const out = new ImageData(w, h);
  let close = 0;
  for (let i = 0; i < w * h * 4; i += 4) {
    const e = dE(lab(a.data, i), lab(b.data, i));
    if (e <= 10) close++;
    const t = Math.min(e / 50, 1);
    out.data[i] = 255;
    out.data[i + 1] = out.data[i + 2] = Math.round(255 * (1 - t));
    out.data[i + 3] = 255;
  }

  // Mean colour of 8×8 blocks, compared block by block.
  const B = 8;
  let sum = 0, n = 0;
  for (let by = 0; by + B <= h; by += B) {
    for (let bx = 0; bx + B <= w; bx += B) {
      const ma = [0, 0, 0], mb = [0, 0, 0];
      for (let y = by; y < by + B; y++) {
        for (let x = bx; x < bx + B; x++) {
          const i = (y * w + x) * 4;
          const la = lab(a.data, i), lb = lab(b.data, i);
          for (let k = 0; k < 3; k++) { ma[k] += la[k]; mb[k] += lb[k]; }
        }
      }
      sum += dE(ma.map((v) => v / (B * B)), mb.map((v) => v / (B * B)));
      n++;
    }
  }

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.putImageData(out, 0, 0);
  return { pixelMatch: close / (w * h), areaDeltaE: sum / n, diff: c.toDataURL("image/png") };
}
