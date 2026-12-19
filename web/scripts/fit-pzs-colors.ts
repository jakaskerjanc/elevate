// Fits PZS terrain colours: for each reference view, pairs every pixel's land cover class and
// elevation (two probe renders of our own tiles) with the colour of the PZS reference image, and
// writes the median colour per class and 100 m elevation band.
//
//   node scripts/fit-pzs-colors.ts [view-id ...]   (default: every pzs- view with a reference)
//
// Needs data/ref/<id>-z<zoom>.png (make ref-pzs). Output: data/compare/fit/pzs-colors.json.
// Pixels where the reference shows lines or labels (colour more than ΔE 15 from the median of its
// 5×5 neighbourhood) are skipped. Env: CHROMIUM (default /usr/bin/chromium).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import { bandStats, elevationFromProbe, rgbToLab, type Lab, type Sample } from "./fit-colors.ts";
import { loadViews, viewMode, viewZooms } from "./views.ts";

const webDir = path.resolve(import.meta.dirname, "..");
const dataDir = path.resolve(webDir, "../data");
const config = loadViews();
const only = process.argv.slice(2);
const views = config.views.filter((v) => (only.length ? only.includes(v.id) : v.id.startsWith("pzs-")));
if (!views.length) throw new Error(`no views match ${only.join(", ")}`);

/** One flat probe colour per land cover class; `none` is the background. */
const CLASSES: { cls: string; color: [number, number, number]; layer?: string; filter?: unknown }[] = [
  { cls: "wood", color: [255, 0, 0], layer: "landcover", filter: ["==", ["get", "class"], "wood"] },
  { cls: "grass", color: [0, 255, 0], layer: "landcover", filter: ["==", ["get", "class"], "grass"] },
  { cls: "rock", color: [0, 0, 255], layer: "landcover", filter: ["all", ["==", ["get", "class"], "rock"], ["in", ["get", "subclass"], ["literal", ["bare_rock", "rock"]]]] },
  { cls: "scree", color: [255, 0, 255], layer: "landcover", filter: ["all", ["==", ["get", "class"], "rock"], ["!", ["in", ["get", "subclass"], ["literal", ["bare_rock", "rock"]]]]] },
  { cls: "scrub", color: [255, 255, 0], layer: "landcover", filter: ["in", ["get", "subclass"], ["literal", ["scrub", "shrubbery"]]] },
  { cls: "farmland", color: [0, 255, 255], layer: "landcover", filter: ["==", ["get", "class"], "farmland"] },
  { cls: "residential", color: [255, 128, 0], layer: "landuse", filter: ["in", ["get", "class"], ["literal", ["residential", "suburb", "quarter", "neighbourhood"]]] },
  { cls: "water", color: [128, 0, 255], layer: "water" },
  { cls: "none", color: [0, 0, 0] },
];
const MATCH = 12;

const server = await createServer({ root: webDir, logLevel: "error", server: { port: 5198 } });
await server.listen();
const origin = server.resolvedUrls!.local[0].replace(/\/$/, "");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const samples: Sample[] = [];
try {
  const page = await browser.newPage({ viewport: config.viewport });
  const decoder = await browser.newPage();
  for (const view of views) {
    await page.addInitScript((m) => localStorage.setItem("elevate:base-map", m), viewMode(view));
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.elevateMap?.loaded(), null, { timeout: 30_000 });
    await page.addStyleTag({ content: ".maplibregl-control-container, .elevate-panel, .elevate-search, .elevate-profile { display: none !important; }" });
    await addProbes(page);
    for (const zoom of viewZooms(view, config)) {
      const refFile = path.join(dataDir, "ref", `${view.id}-z${zoom}.png`);
      if (!existsSync(refFile)) continue;
      await page.evaluate(({ center, zoom }) => new Promise<void>((r) => { const m = window.elevateMap!; m.once("idle", () => r()); m.jumpTo({ center, zoom, bearing: 0, pitch: 0 }); }), { center: view.center, zoom });
      const elev = await probe(page, "elevation");
      const klass = await probe(page, "class");
      const [E, K, R] = await Promise.all([decode(decoder, elev), decode(decoder, klass), decode(decoder, readFileSync(refFile))]);
      const before = samples.length;
      pair(E, K, R);
      console.log(`${view.id} z${zoom}: ${samples.length - before} samples`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}

const rows = bandStats(samples, 100);
mkdirSync(path.join(dataDir, "compare/fit"), { recursive: true });
writeFileSync(path.join(dataDir, "compare/fit/pzs-colors.json"), JSON.stringify(rows, null, 1) + "\n");
console.log("\nclass        band(m)      n  colour");
for (const r of rows.filter((r) => r.n >= 200)) console.log(`${r.cls.padEnd(12)} ${String(r.band).padStart(6)} ${String(r.n).padStart(7)}  ${r.hex}`);

type Img = { w: number; h: number; data: Uint8Array };

/** Adds the probe layers (hidden) once the app has loaded. */
async function addProbes(page: Page): Promise<void> {
  await page.evaluate(
    ({ classes }) => {
      const map = window.elevateMap!;
      for (const l of map.getStyle().layers) map.setLayoutProperty(l.id, "visibility", "none");
      const rgb = (c: number[]) => `rgb(${c.join(",")})`;
      map.addLayer({ id: "probe-bg", type: "background", paint: { "background-color": "#000" }, layout: { visibility: "none" } });
      // Red = elevation / 10 m (keep in sync with elevationFromProbe).
      map.addLayer({
        id: "probe-elev",
        type: "color-relief",
        source: "dem",
        paint: { "color-relief-color": ["interpolate", ["linear"], ["elevation"], 0, "rgb(0,0,0)", 2550, "rgb(255,0,0)"] },
        layout: { visibility: "none" },
      } as never);
      for (const c of classes) {
        if (!c.layer) continue;
        map.addLayer({ id: `probe-${c.cls}`, type: "fill", source: "openmaptiles", "source-layer": c.layer, ...(c.filter ? { filter: c.filter } : {}), paint: { "fill-color": rgb(c.color), "fill-antialias": false }, layout: { visibility: "none" } } as never);
      }
    },
    { classes: CLASSES },
  );
}

async function probe(page: Page, kind: "elevation" | "class"): Promise<Buffer> {
  await page.evaluate(
    ({ kind, classes }) =>
      new Promise<void>((resolve) => {
        const map = window.elevateMap!;
        const set = (id: string, on: boolean) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
        set("probe-bg", true);
        set("probe-elev", kind === "elevation");
        for (const c of classes) if (c.layer) set(`probe-${c.cls}`, kind === "class");
        map.once("idle", () => resolve());
        map.triggerRepaint();
      }),
    { kind, classes: CLASSES },
  );
  return page.screenshot();
}

async function decode(page: Page, png: Buffer): Promise<Img> {
  const b64 = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let s = "";
    for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
    return { w: c.width, h: c.height, s: btoa(s) };
  }, "data:image/png;base64," + png.toString("base64"));
  return { w: b64.w, h: b64.h, data: Uint8Array.from(Buffer.from(b64.s, "base64")) };
}

function pair(E: Img, K: Img, R: Img): void {
  const { w, h } = R;
  if (E.w !== w || K.w !== w || E.h !== h) throw new Error("size mismatch between probe and reference");
  const lab = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) lab.set(rgbToLab(R.data[i * 4], R.data[i * 4 + 1], R.data[i * 4 + 2]), i * 3);
  const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  for (let y = 2; y < h - 2; y += 2) {
    for (let x = 2; x < w - 2; x += 2) {
      const i = y * w + x;
      const cls = classOf(K.data, i * 4);
      const elevation = elevationFromProbe(E.data[i * 4]);
      if (!cls || elevation <= 0) continue;
      const nb: number[][] = [[], [], []];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let k = 0; k < 3; k++) nb[k].push(lab[((y + dy) * w + x + dx) * 3 + k]);
      const m: Lab = [med(nb[0]), med(nb[1]), med(nb[2])];
      const own: Lab = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]];
      if (Math.hypot(own[0] - m[0], own[1] - m[1], own[2] - m[2]) > 15) continue;
      samples.push({ cls, elev: elevation, lab: own });
    }
  }
}

function classOf(d: Uint8Array, o: number): string | undefined {
  for (const c of CLASSES) if (Math.hypot(d[o] - c.color[0], d[o + 1] - c.color[1], d[o + 2] - c.color[2]) <= MATCH) return c.cls;
  return undefined;
}
