// End-to-end check of the route planner in headless Chromium, against
// the public BRouter server: about 10 routing requests per run.
//
//   node scripts/check-route.ts
//
// 0. The info panel (legend, how routing works) is closed at start; (i) opens it, Esc closes it.
// 0b. Place search: "/" focuses it; "triglav" lists the peak first; Enter flies there (in the
//     middle of the map right of the panel), marks it and opens its popup; Escape closes it.
//     Ctrl+K, then "vrsic" lists the Vršič pass (Prelaz Vršič) first.
// 1. Sets the trail limit to T4 (Triglav's summit ridge), clicks 6 waypoints of a Triglav loop;
//    all legs must be routed within 3 s, after one upload of elevate's BRouter profile.
// 2. Drags the middle waypoint: exactly 2 requests.
// 3. Undo/redo (Ctrl+Z, Ctrl+Shift+Z) back to the start and forward again: 0 requests.
// 3b. Click on the route inserts a waypoint (2 requests); clicking that waypoint opens a popup
//     whose "Delete point" removes it again, restoring the earlier leg from the cache (0 requests).
// 3c. Right-click menu: "Start here" and "Finish here" each move one end (1 request each).
// 3d. The panel shows the six totals, the elevation chart and the legend of way kinds.
// 3e. The chart's hover point on the map goes away when the route is undone to nothing.
// 3f. "Reduce climbing" re-routes with consider_elevation=1 (5 requests); undo is free.
// 3g. "Shortest" re-routes with shortest_way=1 alone (5 requests), disables the grade buttons and
//     "Reduce climbing", and is never longer than the normal route; undo is free.
// 4. Exports GPX: distance within 1 % of the panel's, elevations on every point.
// 5. Imports that GPX: same distance (±1 %) and ascent (±10 %).
// 6. Reloads without the map position (must open zoomed to the route) and with an unreachable
//    BRouter (?brouter=): every leg falls back to a straight line
//    and the panel says so.
// 7. Search "kredarica", pick it with the mouse, "Finish here": the route's end moves there.
// 8. With only point A set, a guide line runs to the pointer with the straight-line distance
//    (dashed like a routed leg, dotted with Shift held); right-click clears the point (Ctrl+Z
//    restores it); the line goes when B is set. Shift+click then adds a straight leg.
// 9. "Finish here" on an empty map sets B (kept in the link); the next click sets A before it.
// 10. Hovering a search result shows A and B buttons; they set the start and the finish.
// Writes data/route-check/{route.png,elevate.gpx}. Exits 1 on any failure.
// Env: CHROMIUM (default /usr/bin/chromium).
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const webDir = path.resolve(import.meta.dirname, "..");
const outDir = path.resolve(webDir, "../data/route-check");
mkdirSync(outDir, { recursive: true });

// Rudno polje → Vodnikov dom → Kredarica → Triglav → Dom Planika → Konjščica (approximate;
// BRouter snaps each to the nearest path).
const LOOP: [number, number][] = [
  [13.9386, 46.3519],
  [13.8889, 46.3561],
  [13.8494, 46.3787],
  [13.8367, 46.3783],
  [13.8447, 46.3715],
  [13.8985, 46.3445],
];

// Triglav's summit in the place index (OSM node 26864958).
const TRIGLAV: [number, number] = [13.83658, 46.3783];

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const server = await createServer({ root: webDir, logLevel: "error", server: { port: 5198 } });
await server.listen();
const origin = server.resolvedUrls!.local[0].replace(/\/$/, "");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

interface Summary {
  distance: number;
  ascent: number;
  descent: number;
  pending: number;
  failed: string[];
  points: number;
}

try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors: string[] = [];
  const brouter: string[] = [];
  const uploads: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("Failed to fetch") && errors.push(m.text()));
  page.on("request", (r) => {
    if (!r.url().includes("brouter")) return;
    (r.url().endsWith("/brouter/profile") ? uploads : brouter).push(r.url());
  });

  await page.goto(`${origin}/#map=12.2/46.365/13.875`);
  await page.waitForFunction(() => window.elevateRoute && window.elevateMap?.loaded(), null, { timeout: 30_000 });
  await idle(page);

  // 0. Info panel: closed at start, the (i) control opens it, Escape closes it.
  const info = page.locator(".elevate-info");
  check(await info.isHidden(), "info panel hidden at start");
  await page.click(".elevate-info-btn");
  check(await info.isVisible() && (await info.textContent())!.includes("T4 alpine hiking"), "the (i) button opens the legend");
  await page.keyboard.press("Escape");
  check(await info.isHidden(), "Escape closes it");

  // 0b. Place search.
  await page.keyboard.press("/");
  check(await page.evaluate(() => !!document.activeElement?.matches(".elevate-search input")), '"/" focuses the place search');
  await page.keyboard.type("triglav");
  const firstResult = page.locator(".elevate-search-list li").first();
  await firstResult.waitFor();
  const firstText = (await firstResult.locator("div").first().textContent()) ?? "";
  check(firstText.startsWith("Triglav") && firstText.includes("Peak · 2864 m"), `"triglav" lists the peak first ("${firstText}")`);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const m = window.elevateMap!;
    return !m.isMoving() && Math.abs(m.getZoom() - 14.5) < 0.01;
  }, null, { timeout: 30_000, polling: 100 });
  const view = await page.evaluate((triglav) => {
    const m = window.elevateMap!;
    const p = m.project(triglav);
    const panel = document.querySelector(".elevate-panel:not(.elevate-info)")!.getBoundingClientRect();
    const c = m.getContainer();
    return { x: p.x, y: p.y, free: (panel.right + c.clientWidth) / 2, h: c.clientHeight };
  }, TRIGLAV);
  check(Math.abs(view.x - view.free) < 40 && Math.abs(view.y - view.h / 2) < 40,
    `Enter flies to Triglav at zoom 14.5, centred right of the panel (${Math.round(view.x)},${Math.round(view.y)} vs ${Math.round(view.free)},${view.h / 2})`);
  check(await page.locator(".elevate-search-pin").isVisible() && (await page.locator(".elevate-place").textContent())!.includes("Start here"),
    "the spot is marked and its popup offers Start here");
  check(await page.evaluate(() => window.elevateRoute!.plan.waypoints.length === 0), "picking a place adds no waypoint");
  await page.keyboard.press("Escape");
  check(await page.locator(".elevate-place").count() === 0 && await page.locator(".elevate-search-pin").count() === 0, "Escape closes the popup and the mark");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("vrsic");
  await page.waitForFunction(() => document.querySelector(".elevate-search-list li b")?.textContent === "Prelaz Vršič", null, { timeout: 5_000 }).catch(() => {});
  const vrsic = await page.locator(".elevate-search-list li > div").first().textContent();
  check(!!vrsic?.startsWith("Prelaz Vršič"), `Ctrl+K, "vrsic" → the Vršič pass first ("${vrsic}")`);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape"); // close the list, clear, leave the box
  await page.evaluate(() => window.elevateMap!.jumpTo({ center: [13.875, 46.365], zoom: 12.2 }));
  await idle(page);

  // 1. T4 limit, then six clicks.
  await page.click('[data-sac="4"]');
  check((await page.getAttribute('[data-sac="4"]', "aria-pressed")) === "true", "T4 selected in the difficulty control");
  const t0 = Date.now();
  for (const p of LOOP) {
    const xy = await page.evaluate((p) => window.elevateMap!.project(p), p);
    await page.mouse.click(xy.x, xy.y);
    await page.waitForTimeout(150);
  }
  let s = await settled(page);
  const elapsed = (Date.now() - t0 - LOOP.length * 150) / 1000;
  check(s.pending === 0 && s.failed.length === 0, `6 waypoints → 5 routed legs (${fmt(s)})`);
  check(elapsed < 3, `routed in ${elapsed.toFixed(1)} s (< 3 s)`);
  check(brouter.length === 5, `5 BRouter requests (${brouter.length})`);
  check(uploads.length === 1 && brouter.every((u) => /[?&]profile=custom_\d+&/.test(u)), `profile uploaded once, every leg routed with it (${uploads.length} uploads)`);
  const original = s;

  // 2. Drag the middle waypoint (index 3).
  const before = brouter.length;
  const box = (await page.locator('.elevate-wp[data-index="3"]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width / 2 + i * 4, box.y + box.height / 2 + i * 3);
  await page.mouse.up();
  s = await settled(page);
  check(brouter.length - before === 2, `dragging the middle waypoint → 2 requests (${brouter.length - before})`);
  const dragged = s;

  // 3. Undo everything, redo everything.
  const beforeUndo = brouter.length;
  for (let i = 0; i < 10; i++) await page.keyboard.press("Control+z");
  const empty = await page.evaluate(() => window.elevateRoute!.plan.waypoints.length);
  // 7 = the T4 setting and the 6 clicks.
  for (let i = 0; i < 7; i++) await page.keyboard.press("Control+Shift+z");
  s = await settled(page);
  check(empty === 0, "10× undo empties the route");
  check(Math.abs(s.distance - original.distance) < 1, `7× redo restores the original route (${fmt(s)})`);
  check(brouter.length === beforeUndo, `undo/redo → 0 requests (${brouter.length - beforeUndo})`);
  await page.keyboard.press("Control+Shift+z");
  s = await settled(page);
  check(Math.abs(s.distance - dragged.distance) < 1 && brouter.length === beforeUndo, "redo of the drag → same route, 0 requests");

  // 3b. Insert on the route line, then remove that point.
  const ids0 = await page.evaluate(() => window.elevateRoute!.plan.waypoints.map((w) => w.id));
  const n0 = ids0.length;
  const d0 = s.distance;
  const r0 = brouter.length;
  const mid = await page.evaluate(() => {
    const s = window.elevateRoute!.summary()!;
    const i = s.dist.findIndex((d) => d > s.distance * 0.1);
    return window.elevateMap!.project(s.coords[i] as [number, number]);
  });
  await page.mouse.click(mid.x, mid.y);
  await page.waitForFunction((n) => window.elevateRoute!.plan.waypoints.length === n, n0 + 1);
  await settled(page);
  const n1 = await page.evaluate(() => window.elevateRoute!.plan.waypoints.length);
  check(n1 === n0 + 1 && brouter.length - r0 === 2, `click on the route inserts a waypoint (${n1 - n0} added, ${brouter.length - r0} requests)`);
  const inserted = await page.evaluate((ids0) => window.elevateRoute!.plan.waypoints.findIndex((w) => !ids0.includes(w.id)), ids0);
  const r1 = brouter.length;
  await page.locator(`.elevate-wp[data-index="${inserted}"]`).click();
  const popup = page.locator(".elevate-popup");
  await popup.waitFor();
  const title = await popup.locator(".elevate-pop-head").textContent();
  check(!!title?.includes(`Waypoint ${inserted}`), `clicking the waypoint opens its popup ("${title?.trim().replace(/\s+/g, " ")}")`);
  await popup.locator("[data-delete]").click();
  s = await settled(page);
  check((await page.evaluate(() => window.elevateRoute!.plan.waypoints.length)) === n0 && Math.abs(s.distance - d0) < 1, "popup's Delete point removes it, same route as before");
  check(brouter.length === r1, `removal → 0 requests, leg from cache (${brouter.length - r1})`);
  check(await popup.isHidden(), "the popup closes after deleting");

  // 3c. Right-click menu.
  for (const [act, label, at] of [["start", "Start here", [13.931, 46.3545]], ["finish", "Finish here", [13.905, 46.341]]] as const) {
    const r2 = brouter.length;
    const xy = await page.evaluate((p) => window.elevateMap!.project(p as [number, number]), at);
    await page.mouse.click(xy.x, xy.y, { button: "right" });
    const item = page.locator(`.elevate-menu [data-act=${act}]`);
    await item.waitFor();
    check((await item.textContent())?.trim() === label, `right-click menu offers "${label}"`);
    await item.click();
    const t = await settled(page);
    const ends = await page.evaluate(() => {
      const w = window.elevateRoute!.plan.waypoints;
      return { n: w.length, first: w[0].lngLat, last: w[w.length - 1].lngLat };
    });
    const end = act === "start" ? ends.first : ends.last;
    check(
      ends.n === n0 && Math.abs(end[0] - at[0]) < 5e-4 && Math.abs(end[1] - at[1]) < 5e-4 && brouter.length - r2 === 1 && t.failed.length === 0,
      `"${label}" moves the ${act} (${ends.n} points, ${brouter.length - r2} request)`,
    );
    check(await page.locator(".elevate-menu").count() === 0, "the menu closes");
    await page.keyboard.press("Control+z");
  }
  s = await settled(page);
  check(Math.abs(s.distance - d0) < 1, "undo of both restores the route");

  // 3d. Panel contents.
  const panel = await page.evaluate(() => ({
    stats: [...document.querySelectorAll("[data-stat]")].map((e) => `${e.closest(".elevate-stat")!.querySelector("small")!.textContent}: ${e.textContent}`),
    chart: !!document.querySelector(".elevate-panel .elevate-profile:not([hidden]) svg path.line"),
    colours: new Set([...document.querySelectorAll(".elevate-profile path.line")].map((e) => e.getAttribute("stroke"))).size,
    legend: document.querySelector("[data-legend]")!.textContent!.trim().replace(/\s+/g, " "),
  }));
  check(panel.stats.length === 6 && panel.stats.every((t) => !t.endsWith("–")), `six totals: ${panel.stats.join(", ")}`);
  check(panel.chart && panel.colours >= 2, `elevation chart in the panel, ${panel.colours} way colours`);
  check(/T3|T4/.test(panel.legend), `legend: ${panel.legend}`);

  // 3e. The chart's hover dot on the map follows route changes and goes away with the route.
  const chartBox = (await page.locator(".elevate-panel .elevate-profile svg").boundingBox())!;
  await page.mouse.move(chartBox.x + chartBox.width * 0.6, chartBox.y + chartBox.height / 2);
  check((await page.locator(".elevate-hover").count()) === 1, "hovering the chart shows the point on the map");
  let undos = 0;
  while ((await page.evaluate(() => window.elevateRoute!.plan.waypoints.length)) > 0 && undos < 20) {
    await page.keyboard.press("Control+z");
    undos++;
  }
  await page.waitForTimeout(100);
  check((await page.locator(".elevate-hover").count()) === 0, `deleting the route (${undos}× undo, pointer still on the chart) removes the point`);
  for (let i = 0; i < undos; i++) await page.keyboard.press("Control+Shift+z");
  await page.mouse.move(chartBox.x + chartBox.width * 0.6, chartBox.y + chartBox.height / 2 + 1);
  s = await settled(page);
  check(Math.abs(s.distance - d0) < 1 && (await page.locator(".elevate-hover").count()) === 1, "redo restores the route and the point");
  await page.mouse.move(700, 450);
  check((await page.locator(".elevate-hover").count()) === 0, "leaving the chart removes the point");

  // 3f. "Reduce climbing" re-routes every leg with consider_elevation; undo is free.
  const r3 = brouter.length;
  await page.click(".elevate-switch:has([data-avoid-climb])");
  await settled(page);
  const climbReqs = brouter.slice(r3);
  check(climbReqs.length === 5 && climbReqs.every((u) => u.includes("profile:consider_elevation=1") && /[?&]profile=custom_\d+&/.test(u)), `"Reduce climbing" → 5 requests with consider_elevation (${climbReqs.length})`);
  const r4 = brouter.length;
  await page.keyboard.press("Control+z");
  s = await settled(page);
  check(brouter.length === r4 && Math.abs(s.distance - d0) < 1 && !(await page.isChecked("[data-avoid-climb]")), "undo turns it off again, 0 requests");

  // 3g. "Shortest": distance alone, any grade; the limit and "Reduce climbing" are disabled.
  const r5 = brouter.length;
  await page.click(".elevate-switch:has([data-shortest])");
  const short = await settled(page);
  const shortReqs = brouter.slice(r5);
  check(
    shortReqs.length === 5 && shortReqs.every((u) => u.includes("profile:shortest_way=1") && !u.includes("SAC_scale_limit") && !u.includes("consider_elevation")),
    `"Shortest" → 5 requests with shortest_way alone (${shortReqs.length})`,
  );
  check(short.distance <= d0 + 1, `the shortest route is not longer (${(short.distance / 1000).toFixed(2)} km vs ${(d0 / 1000).toFixed(2)} km)`);
  check((await page.isDisabled("[data-sac='4']")) && (await page.isDisabled("[data-avoid-climb]")), "grade buttons and \"Reduce climbing\" are disabled");
  const r6 = brouter.length;
  await page.keyboard.press("Control+z");
  s = await settled(page);
  check(
    brouter.length === r6 && Math.abs(s.distance - d0) < 1 && !(await page.isChecked("[data-shortest]")) && !(await page.isDisabled("[data-sac='4']")) && !page.url().includes("l=1"),
    "undo turns it off again, 0 requests, controls and link restored",
  );

  // 4. GPX export.
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("[data-act=export]")]);
  const gpxPath = path.join(outDir, "elevate.gpx");
  await download.saveAs(gpxPath);
  const gpx = readFileSync(gpxPath, "utf8");
  const pts = [...gpx.matchAll(/<trkpt lat="([-\d.]+)" lon="([-\d.]+)"><ele>([-\d.]+)<\/ele><\/trkpt>/g)].map((m) => m.slice(1).map(Number));
  const allPts = (gpx.match(/<trkpt /g) ?? []).length;
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += haversine(pts[i - 1], pts[i]);
  check(allPts > 50 && pts.length === allPts, `GPX has ${allPts} track points, all with <ele>`);
  check(Math.abs(d - s.distance) / s.distance < 0.01, `GPX distance ${(d / 1000).toFixed(2)} km vs panel ${(s.distance / 1000).toFixed(2)} km (±1 %)`);
  check((gpx.match(/<wpt /g) ?? []).length === 6, "GPX has 6 waypoints");

  // 5. GPX import.
  await page.setInputFiles("input[type=file]", gpxPath);
  await page.waitForSelector("[data-import]:not([hidden])");
  const imp = await page.evaluate(() => {
    const t = document.querySelector("[data-import-name]")!.textContent!;
    return t;
  });
  const impKm = Number(/· ([\d.]+) km/.exec(imp)?.[1]);
  const impUp = Number(/↑ (\d+) m/.exec(imp)?.[1]);
  check(Math.abs(impKm * 1000 - s.distance) / s.distance < 0.01, `imported distance ${impKm} km (±1 %)`);
  check(Math.abs(impUp - s.ascent) / s.ascent < 0.1, `imported ascent ${impUp} m vs ${Math.round(s.ascent)} m (±10 %)`);
  await page.click("[data-act=close-import]");
  check(await page.locator("[data-import]").isHidden(), "closing the import hides it");
  await page.screenshot({ path: path.join(outDir, "route.png") });

  // 6. Unreachable BRouter: straight-line fallback.
  // Without the map position: the page must open zoomed to the route.
  const hashParams = new URLSearchParams(new URL(page.url()).hash.slice(1));
  hashParams.delete("map");
  const hash = `#${hashParams}`;
  await page.close(); // one WebGL page at a time: software rendering is slow
  const p2 = await context.newPage();
  p2.on("pageerror", (e) => errors.push(e.message));
  await p2.goto(`${origin}/?brouter=http://127.0.0.1:9/brouter${hash}`);
  await p2.waitForFunction(() => window.elevateRoute && window.elevateMap?.loaded(), null, { timeout: 60_000 });
  const f = await settled(p2);
  const fit = await p2.evaluate(() => {
    const m = window.elevateMap!;
    const b = m.getBounds();
    const w = window.elevateRoute!.plan.waypoints;
    return { zoom: m.getZoom(), inside: w.filter((p) => b.contains(p.lngLat)).length, n: w.length };
  });
  check(fit.inside === fit.n && fit.zoom > 11, `a link with a route and no map position opens on the route (zoom ${fit.zoom.toFixed(1)}, ${fit.inside}/${fit.n} points in view)`);
  const warn = await p2.locator("[data-warn]").textContent();
  check(f.failed.length === 5 && f.pending === 0, `unreachable BRouter → 5 straight legs (${f.failed.length})`);
  check(!!warn && warn.includes("not routed") && !warn.includes("difficulty limit"), `panel warns: "${warn?.slice(0, 80)}…"`);

  // 7. Search, pick with the mouse, "Finish here".
  const kredarica = await p2.evaluate(async () => (await window.elevateSearch!.ready()).search("kredarica")[0].place);
  await p2.click(".elevate-search input");
  await p2.keyboard.type("kredarica");
  await p2.locator(".elevate-search-list li").first().click();
  await p2.locator(".elevate-place [data-act=finish]").click();
  const end = await p2.evaluate(() => window.elevateRoute!.plan.waypoints.map((w) => w.lngLat));
  const [ex, ey] = end.at(-1)!;
  check(end.length === 6 && Math.abs(ex - kredarica.lngLat[0]) < 1e-4 && Math.abs(ey - kredarica.lngLat[1]) < 1e-4,
    `"Finish here" on ${kredarica.name} (${kredarica.kind}) moves the route's end there (${end.length} points)`);

  // 8. Guide line from a lone point A to the pointer.
  await p2.click("[data-act=clear]");
  await p2.mouse.click(700, 450);
  await p2.mouse.move(1000, 620, { steps: 4 });
  const label = p2.locator(".elevate-guide-label");
  const shown = await label.isVisible();
  const labelText = shown ? (await label.textContent()) ?? "" : "";
  const [a, b] = await p2.evaluate(() => {
    const pt = window.elevateMap!.unproject([1000, 620]);
    return [window.elevateRoute!.plan.waypoints[0].lngLat, [pt.lng, pt.lat]];
  });
  const want = haversine([a[1], a[0]], [b[1], b[0]]);
  const got = labelText.endsWith(" km") ? parseFloat(labelText) * 1000 : parseFloat(labelText);
  check(shown && Math.abs(got - want) <= Math.max(5, want * 0.005), `point A only: the pointer shows the straight-line distance ("${labelText}", ${Math.round(want)} m)`);
  const guideLayers = () => p2.evaluate(() => {
    const m = window.elevateMap!;
    const mid = [850, 535] as [number, number];
    return m.queryRenderedFeatures([[mid[0] - 4, mid[1] - 4], [mid[0] + 4, mid[1] + 4]], { layers: ["elevate-guide", "elevate-guide-dashed"] }).map((f) => f.layer.id);
  });
  await idle(p2);
  check((await guideLayers()).includes("elevate-guide"), "the guide line is dashed like a routed leg");
  await p2.keyboard.down("Shift");
  await p2.mouse.move(1000, 621);
  await idle(p2);
  check((await guideLayers()).includes("elevate-guide-dashed"), "with Shift held it is dotted like a straight leg");
  await p2.keyboard.up("Shift");
  await p2.mouse.click(1000, 620, { button: "right" });
  const dropped = await p2.evaluate(() => ({ n: window.elevateRoute!.plan.waypoints.length, menu: !!document.querySelector(".elevate-menu") }));
  check(dropped.n === 0 && !dropped.menu && await label.isHidden(), `right-click with the guide line showing clears the point, no menu (${dropped.n} points)`);
  await p2.keyboard.press("Control+z");
  await p2.mouse.move(1000, 622);
  check((await p2.evaluate(() => window.elevateRoute!.plan.waypoints.length)) === 1 && await label.isVisible(), "Ctrl+Z brings the point and the guide line back");
  await p2.mouse.click(1000, 620);
  await p2.waitForFunction(() => window.elevateRoute!.plan.waypoints.length === 2);
  await idle(p2);
  const left = await guideLayers();
  check(await label.isHidden() && left.length === 0, `setting B removes the guide line and the distance${left.length ? ` (${left})` : ""}`);
  await p2.keyboard.down("Shift");
  await p2.mouse.click(1150, 450);
  await p2.keyboard.up("Shift");
  const snaps = await p2.evaluate(() => window.elevateRoute!.plan.waypoints.map((w) => w.snap));
  check(snaps.length === 3 && snaps[2] === false, `Shift+click adds a point reached in a straight line (${snaps.length} points, snap ${snaps})`);

  // 9. "Finish here" on an empty map sets B; the next click sets A before it.
  await p2.click("[data-act=clear]");
  await p2.mouse.click(700, 450, { button: "right" });
  await p2.locator(".elevate-menu [data-act=finish]").click();
  const loneB = await p2.evaluate(() => ({
    finish: !!window.elevateRoute!.plan.loneFinish,
    marker: document.querySelector(".elevate-wp")?.textContent,
    end: !!document.querySelector(".elevate-wp.elevate-wp-end"),
    hash: location.hash,
  }));
  check(loneB.finish && loneB.marker === "B" && loneB.end && /[#&]f=1(&|$)/.test(loneB.hash),
    `"Finish here" on an empty map sets the finish, B (marker "${loneB.marker}", link ${loneB.hash.includes("f=1") ? "keeps" : "loses"} it)`);
  await p2.mouse.move(1000, 620, { steps: 4 });
  check(await label.isVisible(), `point B only: the pointer shows the distance too ("${await label.textContent()}")`);
  await p2.mouse.click(1000, 620);
  await settled(p2);
  const ab = await p2.evaluate(() => {
    const pt = window.elevateMap!.unproject([1000, 620]);
    const w = window.elevateRoute!.plan.waypoints;
    const order = [...document.querySelectorAll<HTMLElement>(".elevate-wp")].sort((x, y) => Number(x.dataset.index) - Number(y.dataset.index));
    return { n: w.length, first: w[0].lngLat, at: [pt.lng, pt.lat], labels: order.map((e) => e.textContent).join("") };
  });
  check(ab.n === 2 && Math.abs(ab.first[0] - ab.at[0]) < 1e-4 && Math.abs(ab.first[1] - ab.at[1]) < 1e-4 && ab.labels === "AB",
    `the next click sets the start, A, and routes to B (${ab.n} points, markers ${ab.labels})`);

  // 10. The A and B buttons on a hovered search result set the route's ends directly.
  await p2.click("[data-act=clear]");
  for (const [query, end] of [["triglav", "start"], ["kredarica", "finish"]] as const) {
    const want = await p2.evaluate(async (q) => (await window.elevateSearch!.ready()).search(q)[0].place, query);
    await p2.click(".elevate-search input");
    await p2.keyboard.press("Control+a");
    await p2.keyboard.type(query);
    const row = p2.locator(".elevate-search-list li").first();
    const button = row.locator(`[data-end=${end}]`);
    const hiddenBefore = await button.isHidden();
    await row.hover();
    const shownOnHover = await button.isVisible();
    await button.click();
    const got = await p2.evaluate(() => ({
      w: window.elevateRoute!.plan.waypoints.map((w) => w.lngLat),
      popup: !!document.querySelector(".elevate-place"),
      list: !document.querySelector<HTMLElement>(".elevate-search-list")!.hidden,
    }));
    const at = end === "start" ? got.w[0] : got.w.at(-1)!;
    check(hiddenBefore && shownOnHover && Math.abs(at[0] - want.lngLat[0]) < 1e-4 && Math.abs(at[1] - want.lngLat[1]) < 1e-4 && !got.popup && !got.list,
      `hovering the ${want.name} result shows "${end === "start" ? "A" : "B"}", which makes it the ${end} (${got.w.length} points, no popup)`);
  }
  await settled(p2);
  await p2.waitForTimeout(1500); // the fit animation
  const both = await p2.evaluate(() => {
    const b = window.elevateMap!.getBounds();
    return window.elevateRoute!.plan.waypoints.filter((w) => b.contains(w.lngLat)).length;
  });
  check(both === 2, `after setting B the map shows both ends (${both}/2 in view)`);

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join("; ")}` : ""}`);
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log(`\nall checks passed; screenshot ${path.join(outDir, "route.png")}`);

async function idle(page: Page) {
  await page.evaluate(() => new Promise<void>((r) => (window.elevateMap!.loaded() ? r() : window.elevateMap!.once("idle", () => r()))));
}

/**
 * Waits until no leg is pending, then returns the summary. The short wait first lets the last
 * input event reach the planner, so an earlier settled state does not count.
 */
async function settled(page: Page): Promise<Summary> {
  await page.waitForTimeout(150);
  await page.waitForFunction(() => {
    const s = window.elevateRoute!.summary();
    return !!s && s.pending === 0;
  }, null, { timeout: 30_000, polling: 50 });
  return page.evaluate(() => {
    const s = window.elevateRoute!.summary()!;
    return { distance: s.distance, ascent: s.ascent, descent: s.descent, pending: s.pending, failed: s.failed, points: s.coords.length };
  });
}

function fmt(s: Summary) {
  return `${(s.distance / 1000).toFixed(2)} km, ↑${Math.round(s.ascent)} ↓${Math.round(s.descent)} m`;
}

function haversine(a: number[], b: number[]) {
  const r = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
}
