# Static hiking map + route planner: implementation plan

Status: **M0 and M1 done** (2026-12-06); see "M0 results" and "M1 results" under §3. Plan date: 2026-12-06.
Region is a **parameter** (`REGION`, `BBOX`). The examples assume **Slovenia** (`BBOX=13.37,45.42,16.61,46.88`).
Legend for facts: **[V]** = verified by me today (curl/fetch, output checked). **[S]** = taken from a cited source but not tested. **[A]** = assumption or estimate.

---

## Decisions confirmed by the user (2026-12-06)

1. **Region:** Slovenia only (`BBOX=13.37,45.42,16.61,46.88`).
2. **Public site.** Add attributions (OSM, OpenMapTiles, DEM source, BRouter); tiles go to R2 (§M5); route requests must stay polite toward brouter.de.
   **Changed later the same day:** the style is a **derivative of Elevate** (its colours, patterns, icons and rules are ported), licensed **CC BY-NC-SA 4.0** with attribution, so the site must stay non-commercial. This replaces "write from scratch, CC0 icons only". See `style/LICENSE.md`.
3. **Desktop only for now.** Skip the PWA/offline phase and client-side routing; no touch/mobile layout work.
4. **Labels: both languages.** Primary line is the Slovenian `name`; a second smaller line shows `name_en` when it exists and differs. Peaks add `ele`. Implement as a MapLibre `format` expression in M1. **Correction from M0 [V]:** stock tilemaker writes the OSM `name` only to `name:latin` (no `name`, no `name_en`). Set `additional_languages = { "en" }` in `process.lua` to get `name:en`, then format over `name:latin` + `name:en`.

---

## 0. Decisions in one screen

| Concern | Choice | Why |
|---|---|---|
| Vector tiles | **tilemaker 3.x** (AUR only, so run via Docker `ghcr.io/systemed/tilemaker:master` [V M0]) with its bundled OpenMapTiles config, extended in Lua. Output is a single `.pmtiles`. | One binary, no JVM, native `.pmtiles` output. Its Lua API supports route relations (`relation_scan_function`, `NextRelation`, `FindInRelation`) [S: tilemaker docs/RELATIONS.md]. The bundled OMT config means existing OMT styles work on day one. Planetiler would also work, but its YAML schema has no relation support, so you would have to write a Java profile. |
| Schema base | **OpenMapTiles (OMT)**, plus extra attributes and two extra layers | The OMT `transportation` layer has `mtb_scale` and `surface` but **no `sac_scale`, `trail_visibility` or hiking route relations** [V: openmaptiles transportation.yaml]. Add those yourself. OMT has the most ready-made styles. Shortbread is the cleaner alternative, but has fewer hiking-ready styles. |
| Starter style | **OSM Liberty** (BSD style JSON, OMT schema) [V: LICENSE.md]. Restyle colours toward Elevate. | Permissive, OMT-native and small. Reference for Lua tricks: `hikeratlas/basemap` (Apache-2.0, tilemaker-based hiking basemap) [V]. |
| DEM / hillshade / contours | **Mapterhorn** Terrarium WebP tiles. Slovenia data is **ARSO DMR, 1 m source, CC BY 4.0**. Contours are generated in the browser by **maplibre-contour**. | [V] `tiles.mapterhorn.com` answers with `access-control-allow-origin: *`. `planet.pmtiles` covers z0–12. The regional archive `6-34-22.pmtiles` covers z13–17 over bbox 11.25,45.09–16.88,48.92, so it contains all of Slovenia. Contours need no storage and no build step. |
| Renderer | **MapLibre GL JS 6.x** (latest 6.21.0, BSD-3) [V npm] + **pmtiles 4.x** (4.5.0) [V npm] | |
| Routing primary | **Public BRouter `brouter.de`**, per leg | [V] Returns `Access-Control-Allow-Origin: *` on GET and OPTIONS. GeoJSON coordinates include elevation (`[13.8368, 46.3782, 2853.25]`). `profile=hiking-mountain` works, and `profile:<var>=` overrides change the cost. GPX output works. |
| Routing fallback | **openrouteservice `foot-hiking`** at the **new base URL** `https://api.heigit.org/openrouteservice/v2/...` with a free API key | [V] `api.openrouteservice.org` now returns **410 Gone**. The HeiGIT page says it was deprecated 2026-04-28 and removed 2026-11-24. A preflight to the new URL returns `204` with ACAO `*` and allows the `authorization` header. A real request was **not** tested (needs a key). Quotas: [A] check the current HeiGIT plan page. |
| Geocoding (optional) | **Photon** (`photon.komoot.io`) or Nominatim | [V] both return ACAO `*`. Nominatim policy: max 1 req/s and no autocomplete [S]. |
| App build | Vite + TypeScript, no framework (or Preact if UI grows) | Static `dist/`. |

---

## 1. Architecture

```
BUILD TIME (your Linux PC)                                  RUN TIME (browser, static host)
──────────────────────────                                  ───────────────────────────────
Geofabrik  REGION.osm.pbf ─┐                                 index.html + app.js (Vite build)
(Slovenia 315 MB [V])      │                                   │
coastline/landcover shp ───┼─► tilemaker + process.lua ─►  map.pmtiles ─(HTTP Range)─► MapLibre vector source "omt"
                           │   (OMT + hiking extensions)                               │
                                                                                       ├─ style.json (Elevate-like)
Mapterhorn planet.pmtiles ─┐                                                           ├─ sprites  (spreet → sprite.png/json @1x/@2x)
(z0-12)                    ├─► pmtiles extract --bbox ─► dem.pmtiles (optional;        ├─ glyphs   (static PBF ranges)
6-34-22.pmtiles (z13-17)  ─┘   or use tiles.mapterhorn.com live)  ─(Range)─► raster-dem ─┬─ hillshade layer
                                                                                         └─ maplibre-contour (worker) → contour lines + labels
SVG icons (CC0 sets + own) ─► spreet ─► sprites/                                       │
Noto Sans TTF ─► font-maker / build_pbf_glyphs ─► glyphs/                               Route planner module
                                                                                         ├─ waypoints[] + legs[] state, undo stack
                                                                                         ├─ route(from,to,opts) ── fetch ─► brouter.de  (primary)
                                                                                         │                                 └► api.heigit.org ORS (fallback)
                                                                                         ├─ elevation profile (route z, else DEM sampling)
                                                                                         └─ GPX import (@tmcw/togeojson) / export (hand-written GPX 1.1)
```

Data flow at run time: MapLibre requests byte ranges from `map.pmtiles` and `dem.pmtiles` through the `pmtiles://` protocol. Neither file needs a tile server. Routing is the only call to a dynamic third-party service. It sits behind one function (see §M4), so it can be swapped.

---

## 2. Stack and versions to check (latest seen 2026-12-06 [V])

| Tool | Version | License | Arch source |
|---|---|---|---|
| tilemaker | v3.2.0 | FTWPL/BSD-ish (check) | **not in `extra`** (AUR only) [V M0]; used via Docker `ghcr.io/systemed/tilemaker:master` |
| go-pmtiles CLI | v1.31.2 | BSD-3 | GitHub release binary (not in repos) |
| MapLibre GL JS | 6.21.0 | BSD-3 | npm |
| pmtiles (JS) | 4.5.0 | BSD-3 | npm |
| maplibre-contour | 0.2.0 (npm) / v0.1.1 tag | BSD-3 | npm |
| @tmcw/togeojson | 7.1.4 | BSD-2 | npm |
| spreet (sprites) | latest | MIT | `cargo install spreet` |
| font-maker / build_pbf_glyphs | latest | BSD-3 / MIT-ish | web app, or `cargo install build_pbf_glyphs` |
| Node | 26.x (already installed via mise) | | |
| Java | not needed with tilemaker (JDK 27 already present, needed only if you switch to Planetiler v0.11.1) | | |
| Optional: gdal 3.13 | for DEM work if you ever pre-render contours | | `extra` |
| Optional: caddy | static server that supports Range for local preview | | `extra` [A] |

---

## 3. Milestones with acceptance checks

### M0: hello-world PMTiles + MapLibre on localhost (≈0.5 day)
- Download the region PBF and build it with **stock** tilemaker OMT config (`config-openmaptiles.json` + `process-openmaptiles.lua`).
- Vite app with `pmtiles` protocol registered, OSM Liberty style pointed at `pmtiles://./tiles/map.pmtiles`.
- **Accept:** `pmtiles show data/out/map.pmtiles` lists the OMT layers at z0–14. The map renders Ljubljana and Triglav at z14 with labels. DevTools shows `206 Partial Content` for the tile requests. Note the file size here; it replaces the estimate in §5.

**M0 results (2026-12-06) [V]:**
- `make tiles` (Docker tilemaker 3.2.0, stock OMT config, `--store`) builds Slovenia in **31 s**. `map.pmtiles` = **261 MB (249 MiB)**, 13,279 addressed tiles, 16 OMT layers at z0–14 (`mountain_peak` from z11, `poi` z12+, `building` z13+, `housenumber` z14).
- Vite dev and `vite preview` both answer `206` with `Content-Range` for `/tiles/map.pmtiles` (served through the `web/public/tiles → ../../data/out` symlink).
- Headless Chromium: Ljubljana at z14 shows streets, POIs and labels with č/š/ž. Triglav at z14 shows "Triglav 2864 m" and the surrounding peaks.
- Deviations from the plan:
  - tilemaker needs the coastline and Natural Earth shapefiles. `scripts/get-shapefiles.sh` puts them in gitignored `data/shp/`, not `tiles/shp/`; the water polygons alone are ~900 MB unzipped.
  - Labels: OSM Liberty reads `{name}`/`{name_en}`, but stock tilemaker only writes `name:latin`. The M0 style reads `name:latin` instead.
  - OSM Liberty has no `mountain_peak` layer, so M0 adds a minimal peak label layer (name + `ele`).
  - MapLibre 6 loads `maplibre-gl-worker.mjs` relative to its own module. Vite's dep pre-bundling breaks that, so `main.ts` passes the worker in with `setWorkerUrl(… ?url)`.
  - Sprites and glyphs still come from maputnik.github.io / orangemug.github.io; M1 self-hosts them.
  - `vite build` copies `public/tiles` (the whole archive) into `dist/`; M5 has to exclude it.

### M1: base hiking style (≈2–3 days)
- Fork OSM Liberty into `style/src/`. Strip urban clutter. Set Elevate-like base colours (pale landuse, light green forest, strong water blue, grey rock/scree, glacier).
- Generate the style from small TS/JSON modules (one file per layer group) → `style.json`, so the colour palette lives in one place.
- Self-host glyphs (Noto Sans Regular/Bold/Italic, ranges 0–511 at minimum for č/š/ž) and sprites.
- **Accept:** no request leaves the origin except DEM and routing. Labels show `name` (Slovenian) with Latin-Extended characters correct. Lighthouse shows no 404s. Style passes `npx @maplibre/maplibre-gl-style-spec gl-style-validate style.json` (the package ships the validator [A: check bin name]).

**M1 results (2026-12-06) [V]:**
- **Written from scratch instead of forking OSM Liberty.** `style/src/` holds `palette.ts` (every colour and font), `base.ts`, `water.ts`, `transport.ts`, `buildings.ts`, `boundaries.ts` and `labels.ts`. `style/build-style.ts` assembles them (Node 26 runs the TypeScript directly), validates with `validateStyleMin` and writes `web/public/style.json`. That gives 70 layers.
- **Labels:** the local name, plus a smaller italic `name:en` line when it differs (`process.lua`: `additional_languages = { "en" }`). Peaks and saddles add `ele`. Label priority, highest first: settlements, huts and shelters, peaks, other POIs, localities and hamlets. Peaks show only with their label (no bare triangles), and unnamed peaks appear from z13.
- **Trails earlier:** `process.lua` writes `highway=track|path|bridleway` from z12 (stock: track z13, path z14). Town footways and cycleways stay at z14. The archive grew from 261 to **265 MB**.
- **Self-hosted assets:** glyphs come from Noto Sans TTFs (`scripts/get-fonts.sh`, OFL) via `build_pbf_glyphs`, all 256 ranges, ~2.3 MB per font. The font stacks are named after the files: `NotoSans-Regular`, `NotoSans-Bold`, `NotoSans-Italic`. Sprites are 20 CC0 Maki icons in `style/icons/`, built by `spreet --sdf`, so the style tints them per kind. Generated assets are gitignored; `make assets` rebuilds them and `make dev` depends on it.
- **Comparison tool:** `make compare` renders the 5 test views × z11/13/15 at 1200×800 (`web/scripts/views.json`) into `data/compare/ours/` and writes a side-by-side sheet against `data/ref/<view>-z<zoom>.png`. It fails on page errors, HTTP errors, failed requests and off-origin requests.
- **Acceptance:**
  - `make compare` reports no errors, no 404s and no off-origin requests (DEM and routing don't exist yet).
  - `gl-style-validate` passes (the bin name is `gl-style-validate`, from `@maplibre/maplibre-gl-style-spec` 27.1).
  - č/š/ž render in every view.
- **Known issue:** MapLibre 6.21 reports `Failed to fetch` for z15 tile `15/17718/11619` (and sometimes `15/17720/11619`) at the Velika planina view. It happens on every run, in both dev and `vite preview`, and the area still renders. Chromium logs no failed request, which fits MapLibre's worker handing the `pmtiles://` URL to plain `fetch()` (`makeRequest`, worker branch). `make compare` reports it as a warning. Revisit when upgrading MapLibre or pmtiles.
- **Not done yet:**
  - The Elevate reference screenshots, which need the user (Locus + OAM Slovenia + Elevate, saved to `data/ref/`).
  - Rock, scree and glacier patterns.
  - Path styling by difficulty (M3).

**Elevate port (2026-12-06) [V]:** a local Elevate reference renderer (`make ref-server`, `make ref`: mapsforgesrv + OAM Slovenia + Elevate 5.7, elv-hiking with Elevate's default overlays) replaced the manual screenshots. The style now ports Elevate's rules (Mapsforge zoom Z = MapLibre Z−1; stroke widths ×1.5 per zoom above Z12; dashes unscaled; Liberation fonts; Elevate SVGs as sprite images), giving 211 layers. Added tile layers: `hiking_route` (best network + ref per way), `natural_line` (cliffs, ridges), park label points, SAC scale / trail_visibility / tracktype attributes. Score against the 15 reference images went from 24.7 % pixel match / area ΔE 11.6 (M1 style) to about 76–78 % / 3.3. What remains is mostly spatial: contour positions (different DEM), label placement, and OSM data age.

**Contours (part of M2, done differently) [V]:** pre-built vector contours instead of maplibre-contour: `scripts/build-contours.sh` reads the Mapterhorn z12 Terrarium tiles over the bbox through GDAL's TMS client (~1000 tiles, cached in `data/dem/mapterhorn-cache/`, 4 connections), decodes them (`gdal raster calc`), runs `gdal_contour -i 10` and splits into 500/50/10 m shapefiles; `make contours` → `data/out/contours.pmtiles` (z8–14). Copernicus GLO-30 was tried first and dropped: its voids on steep north faces are filled by interpolation, so cirques and cliff bands (Triglav north face) came out as smooth slopes. Styled like Elevate's "mountains" contours. **Hillshade [V]:** `make dem` runs `pmtiles extract` on Mapterhorn's `planet.pmtiles` (bbox, z0–12, ~50 range requests) → `data/out/dem.pmtiles`, 136 MB of Terrarium WebP 512 px tiles. The style draws a `raster-dem` source from it with one `hillshade` layer (`igor` method, translucent warm shadow, exaggeration 0.45 → 0.25 from z6 to z15) above landcover and below contours, water and roads. Elevate has no hillshade, so `views.json` `hideLayers` hides it when scoring (`compare.ts --all-layers` shows it). z13 from the regional archive would add 340 MB; not needed so far. The same archive is the elevation source for M4 (GPX tracks without `<ele>`, profiles): decode Terrarium in the browser.

### M2: hillshade + contours (≈1 day)
- `raster-dem` source, `encoding: "terrarium"`, `tileSize: 512`. In dev use `https://tiles.mapterhorn.com/{z}/{x}/{y}.webp` (z ≤ 17 over SI); in prod use `pmtiles://dem.pmtiles`.
- Hillshade layer: try `hillshade-method` `multidirectional`/`igor` (in MapLibre 5.x+ [A: check style spec]) to get the soft Elevate shading.
- maplibre-contour `DemSource` (shared with hillshade via `sharedDemProtocolUrl`): thresholds such as z12→[50,250], z13→[20,100], z14→[10,50], z15+→[10,50], with labels on index lines in brown.
- **Accept:** contours at 10 m (z15) run cleanly over Triglav without tile seams. The elevation label on a known peak contour matches the OSM `ele` within about 10 m. Panning shows no main-thread jank (contour work runs in the worker).

### M3: Elevate-like trail styling + POIs (≈4–7 days, the largest milestone)
Extend `process.lua`:
1. `transportation` for `highway=path|footway|track|steps|via_ferrata`: add `sac_scale`, `trail_visibility`, `smoothness`, `tracktype`, `surface` (raw value, not only paved/unpaved), `foot`, `bridge`/`tunnel` (already present), `ladder`/`safety_rope` [A: rare tags].
2. New layer **`hiking_route`**: `relation_scan_function` accepts `type=route` + `route=hiking|foot|mountain_hiking`. Write relation geometries from z8 for `iwn/nwn`, z10 for `rwn`, and z12 for `lwn`. Attributes: `network, ref, name, colour, osmc_symbol, operator`.
3. New layer **`outdoor_poi`** (z12+, peaks from z9 by prominence/ele): `natural=peak|saddle|spring|cave_entrance|cliff`, `tourism=alpine_hut|wilderness_hut|viewpoint|information(guidepost|board|map)`, `amenity=shelter|drinking_water|bench`, `man_made=cross|water_well`, `waterway=waterfall`, `emergency=phone`. Attributes: `kind, name, ele, access, opening_hours`. Also drop OMT `housenumber` and limit buildings to z14 to save space.

Style rules (imitating the **look** from the public Elevate legend PDF, written from scratch; see §6):
- Path line colour/dash by `sac_scale` (T1 … T6) and width by zoom. Use dot density/opacity for `trail_visibility`.
- Hiking routes: a translucent coloured casing under the path, coloured by network. `osmc:symbol` shields along the line are drawn by `map.on('styleimagemissing')`. That handler parses `waycolor:background:foreground[:text]` and paints a 20×20 canvas (Slovenia is dominated by `red:white:red_dot`, the Knafelc marker [A]).
- POIs: icons with peak `name` + `ele` labels, plus priority (`symbol-sort-key`) so huts and peaks win over benches.
- **Accept:** side-by-side screenshots of 5 fixed test views (Triglav, Velika planina, Pohorje, Snežnik, the Kras edge) against Locus/OAM Elevate. Checklist: T1–T6 paths are distinguishable, marked routes are visible at z11, huts/peaks/springs/viewpoints are present at z14, and the peak label shows elevation. The `map.pmtiles` size stays within budget (§5).

### M4: routing + elevation profile + GPX + undo (≈4–6 days)
**Swappable router (the single seam):**
```ts
type LngLat = [number, number];
interface Leg { coords: [number, number, number?][]; distance_m: number; ascent_m?: number;
                descent_m?: number; time_s?: number; engine: string; }
interface RouteOpts { profile: string; params?: Record<string, string|number>; signal?: AbortSignal; }
type Router = (from: LngLat, to: LngLat, opts: RouteOpts) => Promise<Leg>;
// engines: brouterRouter(base='https://brouter.de/brouter'), orsRouter(apiKey), straightRouter, (later) localGraphRouter
```
- BRouter request: `GET {base}?lonlats=lng,lat|lng,lat&profile=hiking-mountain&alternativeidx=0&format=geojson[&profile:var=value]`. Parse `features[0].geometry.coordinates` (includes elevation) and `properties["track-length"|"filtered ascend"|"total-time"]` (verified field names).
- Profiles in the UI: `hiking-mountain` (SAC up to T3 by default per its header [V]), `hiking-beta`, `shortest`, plus a **straight line** mode for off-trail legs. Expose two toggles via `profile:` params: `hiking_routes_preference` and `consider_elevation`.
- State: `waypoints: {id, lngLat, snap: boolean}[]` and `legs: Map<legKey, Leg>` keyed by `fromLngLat|toLngLat|profile`, which doubles as a cache.
  - Add: click on the map appends, and a click on the route line inserts between legs.
  - Drag: route only on `dragend`; abort in-flight requests with `AbortController`. Only the 2 adjacent legs are recomputed.
  - Remove: right-click or a button. Only one leg is recomputed.
  - **Undo/redo:** an immutable snapshot stack of `waypoints` (legs come back from the cache, so undo never re-requests). Ctrl+Z / Ctrl+Shift+Z.
- Failure policy: a BRouter error/timeout (8 s) makes that leg fall back to ORS if a key is set, else to a straight line marked "not routed".
- Elevation profile: use leg z values. For legs or imported tracks without z, sample the DEM: decode Terrarium in JS as `h = R*256 + G + B/256 - 32768` from fetched z14 tiles (or use `map.queryTerrainElevation` with terrain on). Smooth with a 5-point median plus a hysteresis of about 5 m for ascent/descent. Show the chart in uPlot or a hand-made SVG. Hovering the chart moves a marker on the map, and the reverse also works.
- GPX export: GPX 1.1 with `<trk>` (with `<ele>`) and `<wpt>` for waypoints, saved through a Blob download. GPX import: `@tmcw/togeojson` shows it as a track, with an option "convert to waypoints" (Douglas–Peucker to about 20 points, then re-route) [A].
- Persist the current plan in `localStorage` and in the URL hash (`#r=<polyline-encoded waypoints>&p=profile`).
- **Accept:** a 6-waypoint Triglav loop routes in under 3 s. Dragging the middle waypoint fires exactly 2 requests (Network tab). 10× undo restores the original with 0 requests. Exported GPX opens in Locus/GPXSee with matching distance (±1 %) and ascent (±10 %). Importing that GPX shows the same profile. Setting the BRouter base URL to an invalid host shows the fallback behaviour.

**M4 results (2026-12-06) [V]:** route planner in `web/src/route/`, as specified above, with these differences:
- **Fallback:** straight line only (marked red, with the reason, retried on the next edit). The ORS fallback is not built: it needs a key in a static app.
- **Elevations from our DEM** (`dem.pmtiles`, sampled bilinearly in the browser, Terrarium decoded from WebP with colour management off) for routed legs too, not BRouter's z: one source for routes and imported tracks, and lidar quality in Slovenia. Engine z only where the DEM has no data.
- **Time:** DIN 33466 from distance/ascent/descent instead of BRouter's `total-time`, so straight legs and imports get times too.
- **Added a trail limit (T1–T6)** for `hiking-mountain` (`profile:SAC_scale_limit`): with BRouter's default T3, Kredarica → Triglav fails ("pass1 timeout after 7 seconds"); T4 routes it in 0.2 s. The limit is part of each leg's cache key and of the URL (`d=`).
- **Profiles simplified:** only `hiking-mountain`. The panel has a T1–T6 difficulty control (segmented, each grade underlined in its trail colour) and a "Reduce climbing" switch (`profile:consider_elevation=1`; BRouter rejects `=true`). Dropped: `hiking-beta` (same as mountain at T3 plus climb avoidance: Rudno polje → Kredarica gives 13.83 km / 1412 m with either), `shortest` (ignores sac_scale, can route over T5/T6), and the all-straight profile (straight legs are per waypoint). Old links with `p=` still open. Default difficulty is T6 (sent as `SAC_scale_limit=6`; BRouter's own default is 3): nothing ruled out, the profile still prefers easier grades; the URL's `d=` is written only for T1–T5, so older links without `d` (then T3) now open at T6. `hiking_routes_preference` is not exposed.
- **UI pass:** one card/button style for panel, popup, right-click menu and map controls; GPX export/import as icon buttons in the panel header; route purple (#B000D6: no trail, road or area on the map uses it) and drawn dashed, each dash with a white edge (a white line 8 px under the 5 px route, its dash pattern scaled 5/8 so they line up; widths are fixed for that reason), so the trail colour shows through the gaps; straight legs dotted the same way; panel accents neutral grey, so purple means only the route and its waypoints (cyan, navy and azure were tried: cyan too faint, navy too close to T4 black, blues blend with T2); six totals with icons (distance, time, gain, loss, uphill and downhill distance); elevation chart inside the panel, coloured per section by the kind of way (from BRouter's per-segment `WayTags`: sac_scale, via_ferrata, highway), with a legend in km; waypoint popup (elevation, straight-line switch, Delete); right-click Start here / Finish here.
- **Info panel** (`web/src/info.ts`): an (i) map control opens a right-hand panel, closed by default, with the legend (SAC grades in the style's colours, trail-visibility dashes, hiking-route networks, the route line and markers) and how routing, difficulty, reduce climbing, DIN time and DEM elevations work. Swatches are inline SVG with the style's colours (`style/src/palette.ts`).
- **Attribution:** none shown anywhere in the app (user's choice, 2026-12-06): potka is a private project, not published. The sources' `attribution` strings stay in `style.json`. If the site is ever made public, attribution has to come back (OSM ODbL, OpenMapTiles, Elevate CC BY-NC-SA, ARSO CC BY; see the licence notes below).
- URL: MapLibre's hash is named (`#map=z/lat/lng`) so the plan can sit next to it (`r`, `d`, `c`, `s`).
- **Acceptance** (`make check-route`, headless Chromium against brouter.de): 6-point Triglav loop at T4 routed in 1.4–2.0 s with 5 requests; dragging the middle point → 2 requests; 10× undo and redo → 0 requests; click on the route inserts a point (2 requests) and its popup's Delete removes it again from cache (0 requests); the right-click menu's Start here / Finish here move one end (1 request each); the panel shows six totals, the chart and the legend; exported GPX distance equals the panel's and every point has `<ele>`; the re-imported GPX gives the same distance and ascent; with an unreachable `?brouter=` every leg falls back with a warning. Unit tests: `make test` (33, vitest). Not checked here: opening the GPX in Locus/GPXSee.

### M5: hosting + optional PWA (≈1–2 days hosting; +3–5 days PWA)
- **Local only:** `vite preview` or `caddy file-server --root dist --listen :8080` (both serve Range [A: verify with `curl -r 0-99 -I`]). Python's `http.server` does **not** support Range, so do not use it.
- **Public/private web:** host the app on Cloudflare Pages and the PMTiles in **Cloudflare R2** (free tier about 10 GB storage, no egress fees [S, re-check]). Set an R2 CORS rule that allows `GET, HEAD` and the `Range` header, and exposes `ETag`, `Content-Range` and `Content-Length`. Pages per-file limits (about 25 MiB [A]) rule out putting PMTiles on Pages itself. **GitHub Pages** is unsuitable for the tiles: git rejects files >100 MB and sites should stay ≤1 GB [S/A]. It is fine for the app alone.
- PWA (optional): app-shell service worker, plus a "download region" button. The button streams `map.pmtiles` (and a z≤13 `dem.pmtiles`) into **OPFS**, then swaps sources to a `pmtiles` `FileSource`. Offline routing would need the client-side router (§4, option D).
- **Accept:** cold load of the hosted app under 3 s on 4G throttling. The second visit shows tiles from cache. With the PWA, airplane mode still shows the map for the downloaded region.

---

## 4. Routing evaluation (primary + fallback)

| Option | Verified | Pros | Cons | Verdict |
|---|---|---|---|---|
| **A. Public BRouter (brouter.de)** | CORS `*` on GET/OPTIONS. GeoJSON + GPX work. Elevation in coords. `hiking-mountain` and `profile:` overrides work. Same engine/shape Locus uses. | Best hiking routing (SAC-aware, osmc/route preference). No key. Elevation included. | **No published usage policy found** [S: search found only a privacy link]. It is a volunteer server with no SLA. Etiquette: route per leg, only on drop, cache, ≤1 req/s, no batch jobs. | **Primary** |
| **B. openrouteservice (HeiGIT)** | Old host is 410. New host preflight OK (CORS `*`, `authorization` allowed). Real call untested. | Official free tier. `foot-hiking` profile. Elevation option. | Needs an API key (it will be visible in a static app; acceptable for personal use, restrict it if HeiGIT allows). Weaker SAC handling. Quotas unknown. | **Fallback** |
| C. Self-hosted BRouter | Not tested. | Full control, custom profiles. Can run **on localhost via Docker** (no VPS) for a personal desktop app; segments for SI are the `E10_N45` and `E15_N45` rd5 files. | A VPS is needed for a public/mobile app. Weekly segment updates. | Fallback #2 (local Docker is cheap to add: same Router, different base URL) |
| D. Client-side graph + A* | n/a | Works offline, no dependency. | You must build an extractor (osmium → compact edge list with SAC/surface costs → binary, [A] ~20–60 MB for SI) and a JS/WASM A*. Route quality is below BRouter. About 1–2 weeks of work. | Later, only together with the PWA/offline phase |

---

## 5. Directory layout and build commands (Arch/Omarchy)

```
hikemap/
├── region.env                 # REGION=slovenia GEOFABRIK=europe/slovenia BBOX=13.37,45.42,16.61,46.88 MAXZOOM_DEM=13
├── Makefile                   # pbf, tiles, dem, sprites, glyphs, style, web, all
├── tiles/
│   ├── config.json            # copy of tilemaker resources/config-openmaptiles.json + hiking_route, outdoor_poi layers
│   ├── process.lua            # copy of process-openmaptiles.lua + extensions (§M3)
│   └── shp/                   # coastline + landcover from tilemaker get-coastline.sh / get-landcover.sh
├── style/
│   ├── src/{palette,base,paths,routes,pois,contours}.ts → build-style.ts → dist/style.json
│   ├── icons/*.svg            # CC0 sets (Maki, Temaki, OSMIC [A: verify each]) + own drawings
│   └── fonts/*.ttf            # Noto Sans (OFL)
├── web/                       # Vite + TS
│   ├── src/main.ts  map.ts  contours.ts
│   ├── src/route/{router.ts, brouter.ts, ors.ts, straight.ts, state.ts, undo.ts}
│   ├── src/profile/{elevation.ts, chart.ts}
│   ├── src/gpx/{import.ts, export.ts}
│   └── public/{tiles/ (symlinks → ../data/out), sprites/, glyphs/, style.json}
└── data/                      # gitignored: *.osm.pbf, *.pmtiles, tmp
```

Commands (run when ready; nothing has been installed or downloaded yet):
```bash
# one-time tools
sudo pacman -S --needed tilemaker nodejs npm caddy rust     # caddy, rust optional
cargo install spreet                                        # sprites
# go-pmtiles: download the v1.31.2 linux x86_64 release from github.com/protomaps/go-pmtiles/releases → ~/.local/bin/pmtiles

source region.env
mkdir -p data/out
# 1. OSM extract (Slovenia ≈315 MB on 2026-12-05 [V])
curl -L -o data/$REGION.osm.pbf https://download.geofabrik.de/$GEOFABRIK-latest.osm.pbf
# 2. vector tiles (tilemaker 3 writes .pmtiles directly when the output ends in .pmtiles [S])
tilemaker --input data/$REGION.osm.pbf --output data/out/map.pmtiles \
          --config tiles/config.json --process tiles/process.lua --bbox $BBOX
pmtiles show data/out/map.pmtiles
# 3. DEM extract (optional; dev can use tiles.mapterhorn.com directly)
pmtiles extract https://download.mapterhorn.com/planet.pmtiles   data/out/dem-lo.pmtiles --bbox=$BBOX --maxzoom=12
pmtiles extract https://download.mapterhorn.com/6-34-22.pmtiles  data/out/dem-hi.pmtiles --bbox=$BBOX --maxzoom=$MAXZOOM_DEM
#   → two raster-dem sources (minzoom split at 13), or merge with `pmtiles` tooling [A: check for a merge/cluster command]
# 4. sprites + glyphs
spreet style/icons web/public/sprites/sprite && spreet --retina style/icons web/public/sprites/sprite@2x
#   glyphs: maplibre/font-maker (web) or build_pbf_glyphs style/fonts web/public/glyphs
# 5. style + app
(cd style && npx tsx build-style.ts > ../web/public/style.json)
(cd web && npm i maplibre-gl pmtiles maplibre-contour @tmcw/togeojson && npm run dev)
# 6. local range check
curl -s -r 0-126 -o /dev/null -w '%{http_code}\n' http://localhost:5173/tiles/map.pmtiles   # expect 206
```

**Size estimates for Slovenia** ([A] unless noted; re-measure in M0):
- `map.pmtiles` z0–14: **measured 261 MB (249 MiB) with stock OMT [V M0]; 265 MB with trails from z12 and `name:en` [V M1]** (estimate was 300–600 MB). The SI building and address imports dominate. Dropping `housenumber` and z13 buildings should give about 200–400 MB. Hiking additions add <5 %.
- DEM: z0–12 about **60–120 MB**. z13 adds about 0.4 GB, z14 about 1.5–2 GB. The basis is one z12 Mapterhorn tile = 131 KB [V], and 512 px tiles over the bbox. **Recommendation: z≤13** (overzoom is fine for hillshade; maplibre-contour at z13 gives clean 10–20 m contours), or z≤12 for the PWA download.
- Contours: 0 bytes (client-generated).
- Build: tilemaker on SI needs a few minutes and a few GB of RAM [A]. Use `--store /tmp/...` if RAM is low.

---

## 6. Risks, open questions, license notes

**Risks**
1. **brouter.de** has no published policy or SLA. Mitigations: cache, route per leg, the ORS key fallback, and a local Docker BRouter.
2. **ORS migration**: the API moved hosts in Nov 2026 [V]. Its docs and quotas may still be in flux.
3. M3 effort: `osmc:symbol` parsing and Elevate look-alike tuning can grow without bound. Time-box it to the 5 test views.
4. The tilemaker OMT config may lag upstream OMT. You own `process.lua` after forking.
5. MapLibre v6 API churn vs. plugins (maplibre-contour 0.2.0). Pin versions and test the contour/hillshade combination early (M2).
6. DEM size balloons if z14+ gets extracted. Keep `MAXZOOM_DEM` as a knob.

**Open questions for you (short)**
1. Region: Slovenia only, or Slovenia + Julian Alps across the IT/AT border? This changes `BBOX` and the DEM archive.
2. Will the site be public (anyone with the URL) or private/localhost? This decides hosting and how strictly the Elevate licence matters.
3. Do you need offline/mobile (PWA + client routing), or desktop-online only?
4. Labels: Slovenian `name` only, or `name:en` fallback?

**License notes (not legal advice)**
- **Elevate theme** [V: licenses.txt]: dual-licensed. **CC BY-NC-SA 4.0** applies to non-commercial reuse, and the author allows reuse "of everything I made" with attribution, NC and share-alike. **CC BY-ND 4.0** applies to commercial use, and only for the *unmodified complete* theme. The changelog entry "4.2.6.1 08/12/18 – changed license to allow commercial usage" [V] *added* that commercial/ND option. It is not a later relaxation to something permissive. Latest changelog entry: 5.5 (2024-11-17) [S].
  - *Copying* Elevate's render rules, colour tables, patterns or icons into your style makes a derivative. Your style must then be CC BY-NC-SA 4.0, attributed ("symbols/patterns/code based on Elevate theme by Tobias Kühn", link), non-commercial, with the commercial clause removed. That is fine for a personal or public non-commercial site. It is not fine for anything monetised.
  - *Imitating the look* (similar hues and the idea of colouring paths by SAC scale) while writing your own MapLibre JSON and using your own/CC0 icons generally does not copy protected expression. Recommended route: write from scratch, use CC0 icons, and add a courtesy credit "inspired by Elevate". The specific Elevate icons (peaks, huts, via ferrata, etc.) are CC BY-NC-SA, so do not reuse them unless you accept NC-SA.
  - Private/localhost use: licence obligations are triggered mainly by sharing or distribution, so private use is low-risk either way. Public hosting means the attribution and NC-SA terms apply to anything you copied.
- **OSM data**: ODbL. Show "© OpenStreetMap contributors" on the map. The tiles are a produced work; if you share the PMTiles themselves, ODbL share-alike applies to the database.
- **OpenMapTiles schema**: code BSD-3 [V]. The OMT project also requires "© OpenMapTiles" attribution for the schema/design [A: from memory; confirm in OMT LICENSE.md before going public].
- **OSM Liberty**: BSD style [V]. Its bundled icons carry their own licences, so check them before reuse.
- **DEM**: Mapterhorn adds no licence of its own [V FAQ]. The Slovenian source is **ARSO DMR, CC BY 4.0**, and outside SI it is **Copernicus GLO-30** with the DLR/Copernicus notice [V attribution.json]. Attribute "Terrain: Mapterhorn; ARSO (CC BY 4.0); © DLR e.V./Airbus, Copernicus".
- **Routing**: BRouter output derives from OSM (ODbL), so add "Routing: BRouter (brouter.de)". ORS terms apply if it is used.
- Do not ship a Locus/OAM-branded look-alike (name, logo).

**Fallbacks if vector + MapLibre gets blocked** (not recommended otherwise): render OAM `.map` files with the real Elevate XML via a Mapsforge tile server or pre-render to raster PMTiles (pixel-exact Elevate, but Elevate's NC-SA licence then applies to what you publish). Or run VTM in the browser (immature).

---

## 7. Effort summary (single developer, comfortable with TS)

| Milestone | Estimate |
|---|---|
| M0 hello world | 0.5 day |
| M1 base style, fonts, sprites | 2–3 days |
| M2 hillshade + contours | 1 day |
| M3 trail styling + POIs + osmc shields | 4–7 days |
| M4 routing, profile, GPX, undo | 4–6 days |
| M5 hosting | 1–2 days (+3–5 days PWA; +1–2 weeks offline client routing) |
| **Total to M5 (no PWA)** | **≈ 13–20 days** |

---

## Sources
- Elevate licence and changelog: https://osm.mathematik.tu-darmstadt.de/pub/openstreetmap/openandromaps/themes/elevate/licenses.txt, …/changelog.txt, legend https://www.openandromaps.org/en/legend/elevate-mountain-hike-theme
- BRouter: https://brouter.de/brouter (live tests), profiles https://brouter.de/brouter/profiles2/, https://wiki.openstreetmap.org/wiki/BRouter, Docker/self-host https://github.com/abrensch/brouter
- openrouteservice move: https://api.openrouteservice.org/ (410 page), https://api.heigit.org/openrouteservice/
- Nominatim policy: https://operations.osmfoundation.org/policies/nominatim/ ; Photon: https://photon.komoot.io
- tilemaker relations: https://github.com/systemed/tilemaker/blob/master/docs/RELATIONS.md ; Planetiler custom YAML: https://github.com/onthegomap/planetiler/tree/main/planetiler-custommap
- OMT transportation fields: https://github.com/openmaptiles/openmaptiles/blob/master/layers/transportation/transportation.yaml
- Styles: https://github.com/maputnik/osm-liberty , https://github.com/hikeratlas/basemap , https://github.com/protomaps/basemaps , https://github.com/versatiles-org/versatiles-style , https://github.com/sletuffe/OpenHikingMap (Mapnik; licence unclear), https://github.com/gpxstudio/styles (licence unclear), MapTiler Outdoor schema for field ideas https://docs.maptiler.com/schema/outdoor/
- Mapterhorn: https://mapterhorn.com/data-access/ , https://mapterhorn.com/faq/ , https://download.mapterhorn.com/attribution.json
- maplibre-contour: https://github.com/onthegomap/maplibre-contour ; MapLibre contour example https://maplibre.org/maplibre-gl-js/docs/examples/contour-lines/
- Copernicus DEM licence: https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM
- OSM hiking tagging: https://wiki.openstreetmap.org/wiki/Key:osmc:symbol , https://wiki.openstreetmap.org/wiki/Hiking
- Sprites/glyphs: https://github.com/flother/spreet , https://github.com/maplibre/font-maker
