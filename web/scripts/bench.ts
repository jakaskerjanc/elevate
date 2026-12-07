// Network benchmark: drives the map through a fixed tour (load, fly to the views in views.json,
// zoom in, pan around) in headless Chromium and records every request, so tile and style changes
// can be compared by the bytes a visitor downloads.
//
//   node scripts/bench.ts [label]            run the tour, write data/bench/<label>.json (default "latest")
//   node scripts/bench.ts --compare a b      print the difference between two saved runs
//
// Bytes are what went over the wire (headers + body as received). The .pmtiles range requests
// carry tiles that are already gzipped, so their numbers are what GitHub Pages serves too. The
// dev server does not compress text (JS, style.json, places.json), so for those the "gzip" column
// estimates what Pages would send. The browser cache starts empty on every run.
// Env: CHROMIUM (default /usr/bin/chromium).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { chromium, type Request } from "playwright-core";
import { createServer } from "vite";

interface Bucket {
  requests: number;
  bytes: number;
  gzip: number;
}
interface Step {
  name: string;
  ms: number;
  buckets: Record<string, Bucket>;
}
interface Run {
  label: string;
  date: string;
  steps: Step[];
  total: Record<string, Bucket>;
}

const webDir = path.resolve(import.meta.dirname, "..");
const benchDir = path.resolve(webDir, "../data/bench");
const views: { id: string; center: [number, number] }[] = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "views.json"), "utf8"),
).views;

const args = process.argv.slice(2);
if (args[0] === "--compare") {
  compare(load(args[1]), load(args[2]));
  process.exit(0);
}
const label = args[0] ?? "latest";

function load(name: string): Run {
  return JSON.parse(readFileSync(path.join(benchDir, `${name}.json`), "utf8"));
}

// Which file a request belongs to: the archive name for tiles, else a coarse kind.
function bucketOf(url: string): string {
  const u = new URL(url);
  const p = u.pathname;
  if (p.endsWith(".pmtiles")) return path.basename(p);
  if (p.includes("/glyphs/")) return "glyphs";
  if (p.includes("/sprites/")) return "sprites";
  if (p.endsWith("style.json")) return "style.json";
  if (p.endsWith("places.json")) return "places.json";
  if (/\.(m?js|ts|css)$/.test(p) || p.includes("/@") || p.includes("/node_modules/")) return "app code";
  return "other";
}

const add = (to: Record<string, Bucket>, key: string, b: Bucket) => {
  const t = (to[key] ??= { requests: 0, bytes: 0, gzip: 0 });
  t.requests += b.requests;
  t.bytes += b.bytes;
  t.gzip += b.gzip;
};

const server = await createServer({ root: webDir, logLevel: "error", server: { port: 5198 } });
await server.listen();
const origin = server.resolvedUrls!.local[0].replace(/\/$/, "");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });

let current: Record<string, Bucket> = {};
const pending = new Set<Promise<void>>();
const problems: string[] = [];
page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
page.on("requestfailed", (r) => problems.push(`request failed (${r.failure()?.errorText}): ${r.url()}`));
page.on("requestfinished", (r: Request) => {
  const into = current;
  const job = (async () => {
    const url = r.url();
    if (!url.startsWith("http")) return;
    const sizes = await r.sizes();
    const bytes = sizes.responseHeadersSize + sizes.responseBodySize;
    const bucket = bucketOf(url);
    let gzip = bytes;
    // Text the dev server sends uncompressed: estimate the gzipped size Pages would send.
    if (!bucket.endsWith(".pmtiles") && !/\.(png|webp|pbf)$/.test(new URL(url).pathname)) {
      const body = await r.response().then((res) => res?.body()).catch(() => undefined);
      if (body) gzip = sizes.responseHeadersSize + gzipSync(body).length;
    }
    add(into, bucket, { requests: 1, bytes, gzip });
  })();
  pending.add(job);
  job.finally(() => pending.delete(job));
});

// Run one step: perform the action, wait until the map is idle and the network has settled.
const steps: Step[] = [];
async function step(name: string, action: () => Promise<unknown>) {
  current = {};
  const t0 = performance.now();
  await action();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const map = window.elevateMap!;
        if (map.loaded() && !map.isMoving()) {
          // Already idle unless something is still loading; give tiles a frame to start.
          requestAnimationFrame(() => (map.areTilesLoaded() ? resolve() : map.once("idle", () => resolve())));
        } else map.once("idle", () => resolve());
      }),
  );
  await page.waitForLoadState("networkidle").catch(() => {});
  await Promise.all(pending);
  const ms = performance.now() - t0;
  steps.push({ name, ms, buckets: current });
  const kb = Object.values(current).reduce((s, b) => s + b.bytes, 0) / 1024;
  console.log(`${name.padEnd(36)} ${kb.toFixed(0).padStart(7)} KB  ${(ms / 1000).toFixed(1).padStart(5)} s`);
}

// Animated camera moves, like a visitor's, so intermediate zooms load too.
const move = (opts: Record<string, unknown>) =>
  page.evaluate(
    (o) =>
      new Promise<void>((resolve) => {
        const map = window.elevateMap!;
        map.once("moveend", () => resolve());
        map.easeTo({ duration: 1500, ...o });
      }),
    opts,
  );

const pan = (x: number, y: number) =>
  page.evaluate(
    (by) =>
      new Promise<void>((resolve) => {
        const map = window.elevateMap!;
        map.once("moveend", () => resolve());
        map.panBy(by, { duration: 1500 });
      }),
    [x, y] as [number, number],
  );

try {
  await step("load (Slovenia, z8)", async () => {
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.elevateMap?.loaded(), null, { timeout: 60_000 });
  });
  for (const v of views) {
    await step(`${v.id}: fly to z11`, () =>
      page.evaluate(
        (center) =>
          new Promise<void>((resolve) => {
            const map = window.elevateMap!;
            map.once("moveend", () => resolve());
            map.flyTo({ center, zoom: 11, duration: 2500 });
          }),
        v.center,
      ),
    );
    await step(`${v.id}: zoom to z13`, () => move({ zoom: 13 }));
    await step(`${v.id}: zoom to z15`, () => move({ zoom: 15 }));
    await step(`${v.id}: pan east`, () => pan(800, 0));
    await step(`${v.id}: pan south`, () => pan(0, 600));
    await step(`${v.id}: zoom out to z12`, () => move({ zoom: 12 }));
  }
} finally {
  await browser.close();
  await server.close();
}

if (problems.length) console.warn(`\n${problems.length} problem(s):\n  ${problems.slice(0, 10).join("\n  ")}`);

const total: Record<string, Bucket> = {};
for (const s of steps) for (const [k, b] of Object.entries(s.buckets)) add(total, k, b);
const run: Run = { label, date: new Date().toISOString(), steps, total };
mkdirSync(benchDir, { recursive: true });
const out = path.join(benchDir, `${label}.json`);
writeFileSync(out, JSON.stringify(run, null, 1));
console.log();
printTotals(run);
console.log(`\nwrote ${path.relative(process.cwd(), out)}`);

function mb(n: number) {
  return (n / 1e6).toFixed(2);
}

function printTotals(r: Run) {
  console.log(`${"file".padEnd(18)} ${"requests".padStart(8)} ${"MB".padStart(8)} ${"gzip MB".padStart(8)}`);
  const rows = Object.entries(r.total).sort((a, b) => b[1].gzip - a[1].gzip);
  for (const [k, b] of rows) console.log(`${k.padEnd(18)} ${String(b.requests).padStart(8)} ${mb(b.bytes).padStart(8)} ${mb(b.gzip).padStart(8)}`);
  const sum = rows.reduce((s, [, b]) => ({ requests: s.requests + b.requests, bytes: s.bytes + b.bytes, gzip: s.gzip + b.gzip }), { requests: 0, bytes: 0, gzip: 0 });
  console.log(`${"total".padEnd(18)} ${String(sum.requests).padStart(8)} ${mb(sum.bytes).padStart(8)} ${mb(sum.gzip).padStart(8)}`);
  console.log(`time to idle, all steps: ${(r.steps.reduce((s, x) => s + x.ms, 0) / 1000).toFixed(1)} s`);
}

function compare(a: Run, b: Run) {
  const pct = (x: number, y: number) => (x ? `${(((y - x) / x) * 100).toFixed(0)} %` : "new");
  console.log(`${a.label} (${a.date}) → ${b.label} (${b.date}), sizes as Pages would send them (gzip MB)\n`);
  console.log(`${"file".padEnd(18)} ${a.label.padStart(10)} ${b.label.padStart(10)} ${"change".padStart(8)}`);
  const keys = [...new Set([...Object.keys(a.total), ...Object.keys(b.total)])];
  const g = (r: Run, k: string) => r.total[k]?.gzip ?? 0;
  keys.sort((x, y) => Math.max(g(a, y), g(b, y)) - Math.max(g(a, x), g(b, x)));
  let sa = 0, sb = 0;
  for (const k of keys) {
    sa += g(a, k);
    sb += g(b, k);
    console.log(`${k.padEnd(18)} ${mb(g(a, k)).padStart(10)} ${mb(g(b, k)).padStart(10)} ${pct(g(a, k), g(b, k)).padStart(8)}`);
  }
  console.log(`${"total".padEnd(18)} ${mb(sa).padStart(10)} ${mb(sb).padStart(10)} ${pct(sa, sb).padStart(8)}`);
  console.log(`\n${"step".padEnd(36)} ${"KB".padStart(8)} ${"KB".padStart(8)} ${"s".padStart(6)} ${"s".padStart(6)}`);
  const kb = (s?: Step) => (s ? Object.values(s.buckets).reduce((t, x) => t + x.gzip, 0) / 1024 : 0);
  for (let i = 0; i < Math.max(a.steps.length, b.steps.length); i++) {
    const x = a.steps[i], y = b.steps[i];
    console.log(
      `${(x ?? y).name.padEnd(36)} ${kb(x).toFixed(0).padStart(8)} ${kb(y).toFixed(0).padStart(8)} ${((x?.ms ?? 0) / 1000).toFixed(1).padStart(6)} ${((y?.ms ?? 0) / 1000).toFixed(1).padStart(6)}`,
    );
  }
}
