# PZS Map Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the PZS hiking map (OruxMaps `.sqlitedb` exports) as a third base map option, "PZS map", built into the site, with a one-command way to add more regions.

**Architecture:** `make pzs` converts every `data/pzs/*.sqlitedb` into one MBTiles, then into `data/out/pzs.pmtiles` with go-pmtiles. The style gets a raster source and layer `pzs-map` right after the orthophoto layer. `basemap.ts` gets a `"pzs"` mode that shows `pzs-map` over the still-visible terrain base. The archive ships on the `site-data` release like `map.pmtiles` and `dem.pmtiles`.

**Tech Stack:** Node 26 (`node:sqlite`), go-pmtiles 1.31, MapLibre GL 6, vitest + happy-dom, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-19-pzs-map-layer-design.md`

## Global Constraints

- Source format: `tiles(x, y, z, s, image)`, stored `z` = `17 - realZoom` (the sample file holds 2..6 = real 15..11), `y` is already XYZ, only `s = 0` tiles are used. PNG, 256 px.
- MBTiles output: `zoom_level = 17 - z`, `tile_row = 2^zoom_level - 1 - y`, metadata `format=png`, `minzoom`, `maxzoom`, `bounds`, `name`, `attribution`.
- Later input files replace earlier tiles on overlap (files sorted by name).
- No new npm dependencies; no backend. Build tools are only Node and `pmtiles`.
- The orthophoto behaviour (hides terrain-base layers, WMS protocol, startup rule) must not change.
- Layer id `pzs-map`, source id `pzs`, archive `data/out/pzs.pmtiles` (served as `tiles/pzs.pmtiles`), localStorage value `"pzs"` under the existing key `elevate:base-map`.
- Attribution credits "Karta Planinske zveze Slovenije" (from the file's `meta` table). README states the data is not covered by the project's CC BY-NC-SA licence.
- UI language English; app name `elevate` lowercase.
- Do not commit `storzic_7_b.sqlitedb` or anything under `data/` (already gitignored). Move the file to `data/pzs/storzic_7_b.sqlitedb` in Task 1.

## Review Focus

- Corrupt or non-Orux `.sqlitedb` (no `tiles` table): the build stops with an error that names the file, instead of writing a partial archive.
- Tiles with `s != 0`: skipped, with a printed count, never mixed into the archive.
- Two regions overlapping at the border: the later file's tile wins and the build still succeeds.
- `make pzs` with no files in `data/pzs/`: fails with a message saying where to put them.
- Saved mode is `"pzs"` but the release has no `pzs.pmtiles` (or dev without `make pzs`): the map opens on Terrain and the PZS option is hidden, no tile errors.

---

### Task 1: Converter and `make pzs`

**Files:**
- Create: `web/scripts/pzs-mbtiles.ts`, `web/scripts/build-pzs.ts`, `web/test/pzs-mbtiles.test.ts`
- Modify: `Makefile`
- Move: `storzic_7_b.sqlitedb` → `data/pzs/storzic_7_b.sqlitedb`

**Interfaces:**
- Produces, in `pzs-mbtiles.ts`:
  - `export const ORUX_ZOOM_BASE = 17`
  - `export function tmsRow(zoom: number, y: number): number` (`2 ** zoom - 1 - y`)
  - `export interface PzsInfo { tiles: number; skipped: number; minzoom: number; maxzoom: number; bounds: [number, number, number, number]; attribution: string }`
  - `export function oruxToMbtiles(inputs: string[], out: string): PzsInfo` (inputs processed in the order given; `out` is overwritten)
- `build-pzs.ts` is the CLI: `node scripts/build-pzs.ts <out.pmtiles> <in.sqlitedb>...`. It writes a temporary `.mbtiles` next to the output, runs `pmtiles convert` on it, deletes the temporary file, and prints the `PzsInfo`.

- [ ] **Step 1: Write the failing tests** in `web/test/pzs-mbtiles.test.ts`. A helper makes a tiny Orux file in `os.tmpdir()` with `meta(key,value)` (`attribution`, `zooms`) and `tiles` rows given as `[x, y, z, s]` with a fixed fake PNG blob. Tests, with `DatabaseSync` reading the output:
  - `"maps stored zoom 2 to zoom_level 15 and flips the row"`: input tile `(x=17689, y=11597, z=2, s=0)` → output row `(zoom_level 15, tile_column 17689, tile_row 2**15-1-11597)`.
  - `"writes format, zoom range, bounds and attribution"`: `format` is `png`, `minzoom`/`maxzoom` are the real zooms, `bounds` is `[w,s,e,n]` of the tile extents at the top zoom (for the tile above: west ≈ 14.3372, north ≈ 46.4606, within 1e-3), `attribution` equals the input's.
  - `"a later file replaces an overlapping tile"`: two files with the same `(x,y,z)` and different blobs → output holds the second blob; `tiles` count is 1.
  - `"skips tiles with s other than 0 and counts them"`: `skipped === 1`.
  - `"rejects a file without a tiles table naming the file"`: `expect(...).toThrow(/broken\.sqlitedb/)`; no output file remains.
  - `"joins different attributions"` (two regions with the same attribution give it once).
- [ ] **Step 2: Run** `cd web && npx vitest run test/pzs-mbtiles.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `oruxToMbtiles`** in `web/scripts/pzs-mbtiles.ts` with `node:sqlite`. Use one transaction and `INSERT OR REPLACE` into `tiles(zoom_level, tile_column, tile_row, tile_data)` with the primary key; open inputs read-only; validate each input has `tiles` first; write to a temp path and rename on success so a failure leaves no partial output. Bounds come from the tile column/row extents at the highest zoom, converted with the standard Web Mercator tile-to-lon/lat formulas.
- [ ] **Step 4: Run** the same test command. Expected: PASS.
- [ ] **Step 5: Implement the CLI `web/scripts/build-pzs.ts`** (run `pmtiles convert` with `execFileSync`, no shell). Add a `Makefile` target:
  `PZS := data/out/pzs.pmtiles`, `PZS_SRC := $(sort $(wildcard data/pzs/*.sqlitedb))`, `pzs: $(PZS)`, and rule `$(PZS): $(PZS_SRC) web/scripts/build-pzs.ts web/scripts/pzs-mbtiles.ts` that first fails with `put OruxMaps .sqlitedb files in data/pzs/` when `PZS_SRC` is empty, then runs `cd web && node scripts/build-pzs.ts ../$@ $(addprefix ../,$(PZS_SRC))`. Add `pzs` to `.PHONY`, with a comment in the style of the other targets.
- [ ] **Step 6: Run on the real file.** `mkdir -p data/pzs && mv storzic_7_b.sqlitedb data/pzs/ && make pzs && pmtiles show data/out/pzs.pmtiles`. Expected: tile type png, min zoom 11, max zoom 15, 472 tiles, bounds about 14.337,46.309,14.503,46.461. Also run `make pzs` with `data/pzs/` empty (move the file out and back) and confirm the message.
- [ ] **Step 7: Run** `cd web && npm run typecheck && npm test`. Expected: PASS.
- [ ] **Step 8: Commit** `web/scripts/pzs-mbtiles.ts web/scripts/build-pzs.ts web/test/pzs-mbtiles.test.ts Makefile` as `feat: build a PZS PMTiles archive from OruxMaps files`.

---

### Task 2: The "PZS map" base mode

**Files:**
- Create: `style/src/pzs.ts`
- Modify: `style/build-style.ts`, `web/src/basemap.ts`, `web/src/main.ts`, `web/src/style.css`
- Test: `web/test/basemap.test.ts`

**Interfaces:**
- Consumes: `data/out/pzs.pmtiles` from Task 1 (for the manual check only).
- Produces:
  - `style/src/pzs.ts`: `export const PZS_SOURCE = "pzs"`, `export const PZS_LAYER = "pzs-map"`, `export const pzsSource: SourceSpecification` (raster, `url: "pmtiles://tiles/pzs.pmtiles"`, `tileSize: 256`, attribution crediting Karta Planinske zveze Slovenije), `export const pzs: Layer[]` (one raster layer, `layout.visibility: "none"`).
  - `basemap.ts`: `export type BaseMode = "terrain" | "ortho" | "pzs"`; `export const PZS_HIDE = "elevate:pzs-hide"` (layer metadata key); `export function resolveBaseMode(saved: BaseMode, pzsAvailable: boolean): BaseMode`; `BaseMapControl` constructor becomes `(initial: BaseMode = loadBaseMode(), pzsAvailable = true)`.

Mode rules (both `setBaseModeOnStyle` and `setBaseMode`), the only place they are defined:
- `orthophoto`: visible only in `ortho`. `pzs-map`: visible only in `pzs`.
- A layer with `elevate:terrain-base`: hidden in `ortho`, visible in `terrain` and `pzs`.
- A layer with `elevate:pzs-hide`: hidden in `pzs`, visible otherwise (unless it is also terrain-base, then the terrain-base rule applies outside `pzs`).
- Everything else is untouched.

- [ ] **Step 1: Write the failing tests** in `web/test/basemap.test.ts`, following its helpers (add `pzsLayer()` with id `pzs-map`, and a `pzsHideLayer(id)` carrying `metadata: {"elevate:pzs-hide": true}`):
  - `"shows the PZS map over the still-visible ground layers in pzs mode"`: layers `[orthoLayer, pzsLayer, baseLayer, overlayLayer]` → ortho `none`, pzs `visible`, base `visible`, overlay `undefined`.
  - `"hides pzs-hide layers in pzs mode and restores them in the other modes"`.
  - `"ortho mode still hides the ground layers and the PZS map"` and `"terrain mode hides both rasters"`.
  - `"setBaseMode applies the pzs rules to a live map"` (using `TestMap`).
  - `"saves and loads pzs"`: `saveBaseMode("pzs")` then `loadBaseMode() === "pzs"`.
  - `"resolveBaseMode falls back to terrain when pzs is saved but unavailable"`, and returns `ortho`/`terrain` unchanged.
  - Control: `"offers three radios when the PZS map is available"` and `"has no pzs radio when unavailable"` (use `new BaseMapControl("terrain", false)`); `"choosing PZS map saves it and switches the live map"` (mirror the existing ortho control test).
- [ ] **Step 2: Run** `cd web && npx vitest run test/basemap.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `style/src/pzs.ts`** in the pattern of `style/src/basemap.ts`; add `[PZS_SOURCE]: pzsSource` to `sources` and `...pzs` right after `...ortho` in `layers` in `style/build-style.ts`.
- [ ] **Step 4: Implement the mode rules** in `web/src/basemap.ts`, refactoring `updateLayer` and `setBaseMode` onto one shared function so both follow the rules above. `loadBaseMode` accepts `"pzs"`. `resolveBaseMode(saved, pzsAvailable)` returns `"terrain"` for `"pzs"` when `!pzsAvailable`. The control adds a third radio (label "PZS map", small text "Hiking map (PZS)") only when `pzsAvailable`; the other two radios are unchanged. Add `.elevate-basemap-pzs` swatch CSS next to the other swatches in `web/src/style.css` (cream background with a red dashed line and a thin brown contour, matching the card's swatch size).
- [ ] **Step 5: Run** the basemap tests. Expected: PASS. Run `cd web && npm test` for the rest.
- [ ] **Step 6: Wire `web/src/main.ts`.** Before creating the control, find out whether the archive exists: `fetch(new URL("tiles/pzs.pmtiles", document.baseURI), { method: "HEAD" })`, available if `ok`, false on any error. Pass it to `new BaseMapControl(resolveBaseMode(loadBaseMode(), available), available)` and use `resolveBaseMode(loadBaseMode(), available)` in the existing `map.once("load", ...)` call. The existing startup behaviour for the orthophoto is unchanged.
- [ ] **Step 7: Verify in the real app.** `make assets && cd web && npm run dev`; open the dev URL (use a headless Chromium via `playwright-core`, as `web/scripts/compare.ts` does, or the user's browser). Select PZS map, go to 14.42 E, 46.38 N at zoom 13: the PZS map shows, with our trails, labels and route on top. Pan outside the covered bounds: the terrain base shows instead of blank. Delete `data/out/pzs.pmtiles` temporarily: the PZS radio is gone and the map opens on Terrain.
- [ ] **Step 8: Run** `cd web && npm run typecheck && npm test && cd ../style && node build-style.ts ../web/public/style.json ../data/sprite-src`. Expected: all pass, no style validation errors.
- [ ] **Step 9: Commit** `style/src/pzs.ts style/build-style.ts web/src/basemap.ts web/src/main.ts web/src/style.css web/test/basemap.test.ts` as `feat: add the PZS map as a base map option`.

---

### Task 3: Hide doubled layers in PZS mode

**Files:**
- Modify: the `style/src/*.ts` modules whose layers look doubled (candidates: `hillshade.ts`, `buildings.ts`, `water.ts`)
- Test: `web/test/basemap.test.ts` (only if a rule changes; the mechanism is tested in Task 2)

**Interfaces:**
- Consumes: the `elevate:pzs-hide` metadata key from Task 2 (`PZS_HIDE` in `web/src/basemap.ts`; style modules write the string literal, as they do for `elevate:terrain-base`).

- [ ] **Step 1: Look.** With the dev app, PZS mode, take screenshots at zoom 11, 13 and 15 over the covered area (around 14.42 E, 46.38 N), and at 13 just outside its bounds. Note which of our layers visibly double or muddy the PZS map. Trails, labels, contours and the route must stay.
- [ ] **Step 2: Tag** each such layer with `metadata: { "elevate:pzs-hide": true }`, keeping its existing metadata. Prefer hiding as few layers as possible: a hidden layer also disappears outside the covered area. If hiding a layer makes the outside look wrong (for example lakes vanish), leave it visible and say so in the commit message.
- [ ] **Step 3: Rebuild the style and re-take the same screenshots.** Expected: PZS tiles read cleanly and the area outside the coverage still shows terrain.
- [ ] **Step 4: Run** `cd web && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** the style modules as `style: hide layers that double the PZS map`, listing the layers hidden and the ones deliberately kept.

---

### Task 4: Release, CI and docs

**Files:**
- Modify: `Makefile`, `.github/workflows/pages.yml`, `README.md`, `PRODUCT.md` (only if it lists base layers)

- [ ] **Step 1: Makefile `release`:** when `PZS_SRC` is non-empty, `release` depends on `$(PZS)` and uploads it with the other archives (`$(if $(PZS_SRC),$(PZS))` in the prerequisites and the `gh release upload` line). With an empty `data/pzs/`, `make -n release` must not mention it.
- [ ] **Step 2: `.github/workflows/pages.yml`:** a separate step downloads `pzs.pmtiles` into `data/out`, and on a release without it prints `::warning::` and continues. Update the workflow's header comment.
- [ ] **Step 3: README:** a "PZS map" section: what it is, the source (PZS exports in OruxMaps format, Karta Planinske zveze Slovenije), how to add a region (`data/pzs/`, `make pzs`, `make release`), the zoom limit (real zoom 11–15, overzoomed beyond), the size warning (about 19 MB per region against the 1 GB Pages limit with about 530 MB used, so re-encode to WebP before roughly 25 regions), and that the data is not covered by the project's CC BY-NC-SA licence. Update the base map paragraph and the build table (`pzs.ts`).
- [ ] **Step 4: Verify.** `make -n release` shows the upload with the file present. `cd web && npm run build` succeeds, and `web/dist/tiles` serves `pzs.pmtiles` (check how `dem.pmtiles` is served and match it).
- [ ] **Step 5: Commit** as `docs: ship the PZS archive with the release and document it`.

---

## Self-review

- **Spec coverage:** converter and `make pzs` (Task 1); style source and layer, third base option, card, terrain base staying visible, attribution, localStorage (Task 2); doubled-layer decision (Task 3); release, CI, README, licence note, size note (Task 4). The spec's "startup rule kept as is" holds: the saved mode is applied after the map's load event, same as the orthophoto.
- **Correction to the design doc:** it says the map keeps starting on Terrain. In fact `main.ts` applies the saved mode once the map has loaded, so a saved "PZS map" is restored, like the orthophoto. The plan keeps that behaviour.
- **Types:** `BaseMode`, `PZS_LAYER`, `PZS_HIDE`, `resolveBaseMode` and the `BaseMapControl` constructor are used the same way in Tasks 2 and 3.
