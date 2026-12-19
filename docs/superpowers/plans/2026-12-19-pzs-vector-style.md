# PZS-style vector map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the raster PZS map option with our own vector style that looks like the PZS hiking maps, at every zoom and everywhere in Slovenia.

**Architecture:** A second layer set (`metadata["elevate:style"] = "pzs"`) in the same `style.json`, built from new modules in `style/src/pzs-style/`, switched against the Elevate set by layer visibility in `web/src/basemap.ts`. New tile data: GURS REZI names (one-time download, converted to GeoJSON, read by tilemaker) and a `marked` flag on hiking trails. The match is measured against the raster PZS sheets (kept as a local dev reference) with `compare.ts` colour scores, checklist judging by a cheaper-model subagent, and the user's sign-off at three checkpoints.

**Tech Stack:** MapLibre GL JS 6.21 / style-spec 27 (`color-relief`, `hillshade`), tilemaker (Docker) with `tiles/process.lua`, Node 26 (TypeScript run directly), vitest, Playwright + Chromium (`compare.ts`, `render-ref.ts`), go-pmtiles, spreet.

**Spec:** `docs/superpowers/specs/2026-12-19-pzs-vector-style-design.md`

## Global Constraints

- Work on a feature branch (`feat/pzs-vector-style`); nothing reaches the public site until the user accepts the terrain checkpoint (Task 5). Task 6 is that first release.
- The Elevate layers must come out of `build-style.ts` unchanged apart from the new `metadata["elevate:style"] = "elevate"` tag (verified in Task 2).
- PZS layer ids start with `pzs-style-`; every PZS layer has `metadata["elevate:style"] = "pzs"`; the set is `visibility: none` in the built style.
- `BaseMode` stays `"terrain" | "ortho" | "pzs"`; localStorage key `elevate:base-map` unchanged.
- UI wording: option title **"Hiking map"**, small text **"In the style of PZS maps"**; keep the WIP badge until the user accepts the style.
- No PZS-owned material in the site, release or CI after Task 6: no tiles, scans or their symbol artwork. Symbols are our own SVGs.
- REZI: download once (no network in `make tiles`), keep `JEZIK = slv` and `DRZAVA = 5`, drop `TIP_DANOST` 5104 (streets) and the kinds OSM labels itself: 3101, 3102, 1101, 1102, 1103, 1104, 1204, 4101, 4102.
- REZI zoom by source scale (`MERILO`): 1 000 000 → z8, 250 000 → z10, 25 000 → z13, 5 000 → z15. A record's range ends where the same feature (`ID_DANOST`) has a finer-scale record.
- REZI dedupe: drop a name when any named OSM object within 1 km has the same name; name keys `name`, `name:sl`, `alt_name`, `old_name`, `loc_name`, `official_name`, `short_name`; compare lower-cased, NFC, whitespace collapsed.
- Attribution appended to the `openmaptiles` source: `Zemljepisna imena: © GURS, REZI, CC BY 4.0 (<file date>)`.
- Trail classes (starting mapping, to check against references): `sac_scale` grade 1–2 solid, 3–4 dashed, 5–6 dotted; marked trails red, unmarked black.
- Master references: Stol E, Storžič, Triglav E. Secondary: Kamniško-Savinjske Alpe W (older edition), Notranjska (colour only).
- The judging subagent uses a cheaper model (`haiku`, or `sonnet` if haiku's answers are unusable), answers only the rubric's narrow items, and never judges colour.
- Deleting `pzs.pmtiles` from the existing GitHub release needs the user's explicit approval at that step.

## Review Focus

1. **Switching modes back and forth** (pzs → ortho → terrain → pzs): every layer ends with the visibility the current mode implies; the app's own route/GPX/closures layers (no `elevate:style`) are never touched. Pinned by `setBaseMode cycles modes without drift` in Task 2.
2. **A visitor whose saved choice is `"pzs"` from the raster version** gets the vector style, with no archive check. Pinned by `loadBaseMode keeps a saved pzs` in Task 2.
3. **The PZS style outside the five sheets and at low zoom** (z6–10, Pohorje, Kras): no blank or garish areas. Pinned by the non-sheet views in `views.json` (Task 1) and rubric item "no blank areas" (Task 5).
4. **Odd REZI records**: a feature with only coarse and fine scales (gaps), several records of one feature at one scale (river names repeated along the river), empty names, null geometry. Pinned by `zoomBands` and `parseShp` tests in Task 7.
5. **Name matching edge cases**: case and spacing differences, a same-named OSM object just over 1 km away, names across the border. Pinned by `dedupeAgainstOsm` tests in Task 7.

---

### Task 1: Views with their own mode and zooms, PZS reference renders

**Files:**
- Create: `web/scripts/views.ts`
- Modify: `web/scripts/compare.ts`, `web/scripts/render-ref.ts`, `web/scripts/views.json`, `Makefile`
- Test: `web/test/views.test.ts`

**Interfaces:**
- Produces: `interface View { id: string; name: string; center: [number, number]; mode?: "terrain" | "ortho" | "pzs"; zooms?: number[]; hideLayers?: string[] }`, `interface Views { zooms: number[]; hideLayers?: string[]; viewport: { width: number; height: number }; views: View[] }`, `loadViews(): Views`, `viewZooms(view: View, config: Views): number[]`, `viewHideLayers(view: View, config: Views): string[]`, `viewMode(view: View): "terrain" | "ortho" | "pzs"`. Make target `ref-pzs`.

- [ ] **Step 1: Create the branch**

```bash
git switch -c feat/pzs-vector-style
```

- [ ] **Step 2: Write the failing tests** in `web/test/views.test.ts`

```ts
const config: Views = { zooms: [11, 13, 15], hideLayers: ["hillshade"], viewport: { width: 1200, height: 800 }, views: [] };
it("a view without its own zooms uses the global ones", () => expect(viewZooms({ id: "a", name: "a", center: [14, 46] }, config)).toEqual([11, 13, 15]));
it("a view's own zooms win", () => expect(viewZooms({ id: "a", name: "a", center: [14, 46], zooms: [12, 13, 14] }, config)).toEqual([12, 13, 14]));
it("a view's own hideLayers win, even empty", () => expect(viewHideLayers({ id: "a", name: "a", center: [14, 46], hideLayers: [] }, config)).toEqual([]));
it("a view without hideLayers uses the global list", () => expect(viewHideLayers({ id: "a", name: "a", center: [14, 46] }, config)).toEqual(["hillshade"]));
it("mode defaults to terrain", () => expect(viewMode({ id: "a", name: "a", center: [14, 46] })).toBe("terrain"));
it("views.json parses and every pzs view has zooms within 12-14", () => {
  for (const v of loadViews().views.filter((v) => viewMode(v) === "pzs")) expect(viewZooms(v, loadViews()).every((z) => z >= 12 && z <= 14)).toBe(true);
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `cd web && npx vitest run test/views.test.ts`
Expected: FAIL, cannot resolve `../scripts/views.ts`.

- [ ] **Step 4: Implement `web/scripts/views.ts`** with the interfaces above; `loadViews` reads `views.json` next to it. Move the `View`/`Views` interfaces out of `compare.ts` and `render-ref.ts` and use these helpers there:
  - `compare.ts`: per view, render `viewZooms`, hide `viewHideLayers`, and set the mode before the page loads with `page.addInitScript((m) => localStorage.setItem("elevate:base-map", m), viewMode(view))`.
  - `render-ref.ts`: per view, render `viewZooms`.

- [ ] **Step 5: Add the views** to `views.json`. All PZS views get `"mode": "pzs", "zooms": [12, 13, 14], "hideLayers": []`. The reference archive stops at tile zoom 15 and `render-ref.ts` reads tiles from map zoom + 1, so map zoom 14 is the highest usable.

| id | name | center |
|---|---|---|
| `pzs-triglav` | PZS Triglav E | `[13.8834, 46.3624]` |
| `pzs-stol` | PZS Stol E | `[14.2168, 46.4249]` |
| `pzs-storzic` | PZS Storžič | `[14.4236, 46.3833]` |
| `pzs-ksa` | PZS Kamniško-Savinjske W | `[14.6220, 46.3913]` |
| `pzs-notranjska` | PZS Notranjska | `[14.3145, 45.5766]` |
| `pzs-pohorje` | PZS style, Pohorje (no reference) | `[15.3311, 46.4536]`, zooms `[8, 11, 14]` |
| `pzs-kras` | PZS style, Kraški rob (no reference) | `[13.8800, 45.5530]`, zooms `[8, 11, 14]` |

- [ ] **Step 6: Add the `ref-pzs` target** to `Makefile` (add it to `.PHONY`):
  - `ref-pzs: $(PZS)`
  - It starts `pmtiles serve data/out --port 8487 --cors='*'` in the background and stops it on exit (`trap`).
  - It runs `cd web && REF_TILES='http://127.0.0.1:8487/pzs/{z}/{x}/{y}.webp' node scripts/render-ref.ts pzs-triglav pzs-stol pzs-storzic pzs-ksa pzs-notranjska`.
  - Comment it as dev-only: the PZS tiles never go to the site.

- [ ] **Step 7: Verify.** Run `cd web && npx vitest run test/views.test.ts`; expected PASS. Then run `make pzs ref-pzs`.
  - Expected: `data/ref/pzs-storzic-z13.png` and the other four views at 12–14 exist.
  - Each looks like the PZS map. Open one with the Read tool to check.
  - The tile request path is a guess: if tiles 404, check the `pmtiles serve` log for the real one and fix `REF_TILES`.

- [ ] **Step 8: Commit**

```bash
git add docs/superpowers/specs/2026-12-19-pzs-vector-style-design.md docs/superpowers/plans/2026-12-19-pzs-vector-style.md
git commit -m "docs: design and plan for the PZS-style vector map"
git add web/scripts/views.ts web/scripts/compare.ts web/scripts/render-ref.ts web/scripts/views.json web/test/views.test.ts Makefile
git commit -m "feat: per-view base mode and zooms, PZS reference renders"
```

### Task 2: Two layer sets in style.json, the app switches between them

**Files:**
- Create: `style/src/pzs-style/index.ts`
- Modify: `style/build-style.ts`, `style/src/sprites.ts`, `web/src/basemap.ts`, `web/src/main.ts`, `Makefile` (style deps: `$(wildcard style/src/pzs-style/*.ts)`, `$(wildcard style/pzs-res/*.svg)`)
- Delete: `style/src/pzs.ts`
- Test: `web/test/basemap.test.ts`

**Interfaces:**
- Produces:
  - `style/src/pzs-style/index.ts`:
    - `export const STYLE_KEY = "elevate:style"`
    - `export const PZS_PREFIX = "pzs-style-"`
    - `export function pzsStyleLayers(): Layer[]` (for now one `background` layer `pzs-style-background`; later tasks add modules)
  - `style/src/sprites.ts`: `img(file: string, height: number, dir: "elevate-res" | "pzs-res" = "elevate-res"): string`. The sprite loop in `build-style.ts` reads from that `dir`.
  - `web/src/basemap.ts`:
    - `setBaseMode(map, mode)` and `setBaseModeOnStyle(style, mode)`, with unchanged signatures
    - `loadBaseMode(): BaseMode` (a saved `"pzs"` is kept)
    - removed: `hasPzsArchive`, `dropPzs`, `resolveBaseMode`, `PZS_HIDE`, the zoom listener
    - `BaseMapControl`'s constructor drops `pzsAvailable`

- [ ] **Step 1: Save a baseline of the Elevate layers**

```bash
make style && jq '[.layers[] | select(.id != "pzs-map") | if .metadata then .metadata |= del(.["elevate:pzs-hide"]) | if .metadata == {} then del(.metadata) else . end else . end]' web/public/style.json > /tmp/elevate-before.json
```

- [ ] **Step 2: Rewrite the PZS tests** in `basemap.test.ts`.
  - Replace the `pzsLayer`, `pzsHideLayer`, `dropPzs`, `hasPzsArchive` and `resolveBaseMode` cases.
  - Fixtures: `elevateBase(id)` with `metadata: { "elevate:terrain-base": true, "elevate:style": "elevate" }`, `elevateOverlay(id)` with `metadata: { "elevate:style": "elevate" }`, `pzsLayer(id)` with `metadata: { "elevate:style": "pzs" }`, `appLayer(id)` with no metadata, and `orthoLayer()` as now.

```ts
it("pzs mode shows only the pzs set", () => {
  const s = setBaseModeOnStyle(styleOf(elevateBase("land"), elevateOverlay("road"), pzsLayer("pzs-style-x"), orthoLayer(), appLayer("route")), "pzs");
  expect(vis(s, "land")).toBe("none"); expect(vis(s, "road")).toBe("none");
  expect(vis(s, "pzs-style-x")).toBe("visible"); expect(vis(s, "orthophoto")).toBe("none");
  expect(vis(s, "route")).toBeUndefined();
});
it("terrain mode hides the pzs set and shows the elevate set", () => { /* land visible, road visible, pzs-style-x none, orthophoto none */ });
it("ortho mode hides terrain-base and the pzs set, keeps elevate overlays", () => { /* land none, road visible, pzs-style-x none, orthophoto visible */ });
it("setBaseMode cycles modes without drift", () => { /* pzs → ortho → terrain → pzs on a fake map; final visibilities equal a fresh pzs run; route never set */ });
it("loadBaseMode keeps a saved pzs", () => { localStorage.setItem("elevate:base-map", "pzs"); expect(loadBaseMode()).toBe("pzs"); });
it("the card offers Hiking map with the PZS note", () => { /* control's HTML contains "Hiking map" and "In the style of PZS maps" */ });
```

- [ ] **Step 3: Run to verify they fail**

Run: `cd web && npx vitest run test/basemap.test.ts`
Expected: FAIL (old pzs logic, missing wording).

- [ ] **Step 4: Change `basemap.ts`'s rules.** `modeVisibility` returns:
  - for `orthophoto`: visible only in ortho mode
  - for `elevate:style` `"pzs"`: visible only in pzs mode
  - for `"elevate"`: none in pzs mode; terrain-base layers none in ortho mode; otherwise visible
  - for anything else: `undefined`

  Also:
  - Update the header comment.
  - Card text: `<b>Hiking map <span class="elevate-basemap-wip">WIP</span></b><small>In the style of PZS maps</small>`.
  - `main.ts`: drop the archive check and `dropPzs`.

- [ ] **Step 5: Change the style build.**
  - `build-style.ts` tags every layer except `orthophoto` with `elevate:style: "elevate"`.
  - It inserts `...pzsStyleLayers()` after `ortho`, as one block.
  - It removes the `pzs` source, `pzs.ts` and the pzs-hide loop.
  - It fails the build if a layer whose id starts with `PZS_PREFIX` isn't tagged `"pzs"`, or isn't `visibility: none`.
  - Create `style/pzs-res/` (empty, with a `.gitkeep`) for later symbols.

- [ ] **Step 6: Verify tests and that the Elevate layers are unchanged**

```bash
cd web && npx vitest run && cd .. && make style
jq '[.layers[] | select(.metadata["elevate:style"] == "elevate" or .id == "orthophoto") | if .metadata then .metadata |= del(.["elevate:style"]) | if .metadata == {} then del(.metadata) else . end else . end]' web/public/style.json | diff - /tmp/elevate-before.json && echo SAME
```

Expected: all tests pass; `SAME`.

- [ ] **Step 7: Check in the browser.** Run `make dev` and switch to "Hiking map": the map shows the plain background colour and the route still draws. Switch back: the Elevate map is as before.

- [ ] **Step 8: Commit**

```bash
git add -A style web/src web/test Makefile
git commit -m "feat: PZS option switches to a second vector layer set"
```

### Task 3: Colour-fitting tool

**Files:**
- Create: `web/scripts/fit-pzs-colors.ts`, `web/scripts/fit-colors.ts` (pure helpers)
- Test: `web/test/fit-colors.test.ts`

**Interfaces:**
- Consumes: `loadViews`, `viewZooms` (Task 1); references `data/ref/<id>-z<zoom>.png` (Task 1).
- Produces:
  - `fit-colors.ts`:
    - `elevationFromProbe(r: number): number`, which decodes the probe encoding: elevation = `r * 10` metres (10 m steps)
    - `type Sample = { cls: string; elev: number; lab: [number, number, number] }`
    - `bandStats(samples: Sample[], bandM: number): { cls: string; band: number; n: number; median: [number, number, number]; hex: string }[]`
  - Output: `data/compare/fit/pzs-colors.json` (the `bandStats` rows, 100 m bands).
  - Usage: `node scripts/fit-pzs-colors.ts [view-id ...]` (default: all views with a `pzs-` id and a reference).

- [ ] **Step 1: Write failing tests**: `elevationFromProbe(0) === 0`, `elevationFromProbe(100) === 1000`, `elevationFromProbe(255) === 2550`. Also `bandStats` with 3 forest samples at 450/460/520 m and 100 m bands gives two rows (forest 400: n=2, forest 500: n=1). The median of `[[10,0,0],[20,0,0],[90,0,0]]` is `[20,0,0]`, and `hex` converts the median Lab back to sRGB.

- [ ] **Step 2: Run to verify they fail.** Run `cd web && npx vitest run test/fit-colors.test.ts`; expected FAIL.

- [ ] **Step 3: Implement `fit-colors.ts`** (Lab conversion as in `compare.ts`; share it by moving it into `fit-colors.ts` and importing it in `compare.ts`).

- [ ] **Step 4: Implement `fit-pzs-colors.ts`.** For each view and zoom, open the app as `compare.ts` does and render two probe images:
  - **Elevation probe:** hide all layers, then add a `color-relief` layer on the `dem` source with `color-relief-color` interpolating linearly from `rgb(0,0,0)` at 0 m to `rgb(255,0,0)` at 2550 m (keep the test and the encoding in sync).
  - **Class probe:** hide all layers, then add fill layers on `landcover`/`landuse`/`water`, one flat colour per class: `wood`, `grass`, `rock` with subclass `scree` or `bare_rock`, `scrub`, `farmland`, `residential`, `water`, and `none` for the background.

  Then pair the pixels with the reference image, skipping pixels where the reference shows lines or labels (reference colour more than ΔE 15 from the median of its 5×5 neighbourhood). Write the JSON and print a table of class × band.

- [ ] **Step 5: Verify.** Run `cd web && npx vitest run test/fit-colors.test.ts && node scripts/fit-pzs-colors.ts pzs-storzic`.
  - Expected: tests PASS.
  - `pzs-colors.json` has rows for `wood` and `grass` across several 100 m bands, and their hex colours resemble the reference image (check one by eye).

- [ ] **Step 6: Commit**

```bash
git add web/scripts/fit-pzs-colors.ts web/scripts/fit-colors.ts web/scripts/compare.ts web/test/fit-colors.test.ts
git commit -m "feat: fit PZS terrain colours against elevation and land cover"
```

### Task 4: Terrain layers of the PZS style

**Files:**
- Create: `style/src/pzs-style/palette.ts`, `style/src/pzs-style/terrain.ts`, SVG patterns in `style/pzs-res/` (`scree-dots.svg`, `dwarf-pine.svg`, `cliff-teeth.svg`, drawn by us)
- Modify: `style/src/pzs-style/index.ts`

**Interfaces:**
- Consumes: `pzs-colors.json` (Task 3), `img(..., "pzs-res")` (Task 2), sources `openmaptiles`, `dem`, `contours`.
- Produces: `pzsTerrain(): Layer[]`, appended first in `pzsStyleLayers()`. `palette.ts` exports `pzsColors` (named constants) and `pzsFonts` (font stacks; at this point `LiberationSerif-Italic` and `LiberationSans-*` only).

- [ ] **Step 1: Render the baseline.** Run `make compare`, then note the block ΔE for the five PZS reference views in `data/compare/scores.json`.

- [ ] **Step 2: Build the layers** in `terrain.ts`, bottom to top:
  - `pzs-style-background`
  - `pzs-style-relief`: `color-relief` on `dem`, the elevation ramp from the fitted open-ground (`grass`) colours
  - land-cover fills: `wood`, and `scrub` above about 1 400 m as the dwarf-pine pattern
  - rock and scree: `bare_rock` grey, `scree` with the dot pattern
  - water and waterways
  - `pzs-style-hillshade`: north-west light (315), with bluish shadow and warm highlight colours taken from the references
  - contours, index contours and contour labels: same `contours` source, PZS colours and widths
  - cliffs: `natural_line`, with the tooth pattern

  All values are constants in `palette.ts`, seeded from `pzs-colors.json`.

- [ ] **Step 3: Tune against the references.** Repeat until the block ΔE of the five PZS views stops improving:
  - run `make compare`
  - read the side-by-side sheets
  - adjust `palette.ts`

  Accept a change only if no PZS view's block ΔE gets worse by more than 0.5. The Elevate views' scores must be identical to the baseline from Step 1.

- [ ] **Step 4: Check the views with no reference.** Look at `pzs-pohorje` and `pzs-kras` (z8, 11, 14) in `data/compare/ours/`: no blank or garish areas, and lowland and karst read as plausible.

- [ ] **Step 5: Commit**

```bash
git add style/src/pzs-style style/pzs-res
git commit -m "feat: PZS-style terrain: elevation tint, shading, land cover, rock, contours"
```

### Task 5: Terrain checkpoint

**Files:**
- Create: `docs/superpowers/pzs-style-rubric.md`

**Interfaces:**
- Produces: the rubric file, reused by Tasks 9 and 10. It has three sections (Terrain, Trails and roads, Labels and names) of narrow yes/no items, plus the judge prompt below.

- [ ] **Step 1: Write the rubric.** Terrain items, each answered per PZS view:
  - "Forest and open ground are distinguishable as in the reference?"
  - "Above the treeline, rock reads as blue-grey/grey as in the reference?"
  - "Scree shows a dot texture?"
  - "Shading lit from the upper left, shadows bluish?"
  - "Contours similar density and weight?"
  - "Water lines and areas blue as in the reference?"
  - "Any blank, black or garish area?" (all views, including `pzs-pohorje` and `pzs-kras`)

  Judge prompt, stored in the file:

  > You compare two map images. For each numbered item answer PASS or FAIL and one short reason. Judge only what the item asks. Do not judge colour accuracy beyond the item's wording. Images: ours `<path>`, reference `<path>`.

- [ ] **Step 2: Run the judge.** Dispatch one subagent per PZS view (Agent tool, `model: "haiku"`) with the prompt, the terrain items and the two image paths at z13 (`data/compare/ours/<id>-z13.png`, `data/ref/<id>-z13.png`). Then:
  - Collect the answers into one table.
  - Fix clear FAILs in `palette.ts`/`terrain.ts`, then rerun `make compare` and the judge for the views affected.
  - If haiku's answers contradict what the images plainly show, rerun with `model: "sonnet"` and note it in the rubric.

- [ ] **Step 3: Get the user's verdict.** Show the user the side-by-side sheets for the five PZS views (z12–14), the two no-reference views, the score table and the judge table. Ask them to accept the terrain stage. Their changes go back to Step 2 of Task 4.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/pzs-style-rubric.md style/src/pzs-style
git commit -m "docs: PZS style rubric; terrain checkpoint accepted"
```

### Task 6: First release: vector style public, raster gone

**Files:**
- Modify: `Makefile` (`release` target and its comments), `.github/workflows/pages.yml` (download step and header comment), `README.md`

- [ ] **Step 1: Take the raster out of the release.** In the `release` target, remove `$(if $(PZS_SRC),$(PZS))` from the prerequisites and from `gh release upload`. Keep the `pzs` target and mark it dev-only in its comment ("reference for `make ref-pzs`; never uploaded").

- [ ] **Step 2: Take it out of CI.** In `pages.yml`, remove the step block that downloads `pzs.pmtiles` and its warning, and the "(map, DEM, PZS map)" wording in the header.

- [ ] **Step 3: Update the README.**
  - Replace the PZS map section: the option draws our own vector style in the style of the PZS maps (terrain so far).
  - `make pzs` + `make ref-pzs` are a dev-only reference workflow, with the files kept locally.
  - Remove the note about PZS tiles being on the site.

- [ ] **Step 4: Verify.**
  - `grep -n pzs.pmtiles Makefile .github/workflows/pages.yml` shows only the dev-only `pzs`/`ref-pzs` lines.
  - `make test` passes, and `cd web && npm run build` succeeds.

- [ ] **Step 5: Commit, push and open the PR**

```bash
git add Makefile .github/workflows/pages.yml README.md
git commit -m "feat: ship the PZS-style vector map, drop the raster PZS tiles from the site"
git push -u origin feat/pzs-vector-style
```

Open the PR with `pull_request_create`, merge it after the user approves, then run `make release`.

- [ ] **Step 6: Ask the user before deleting the old asset.** Ask them to approve deleting the old asset from the release. Only after a yes, run `gh release delete-asset <RELEASE_TAG> pzs.pmtiles --yes` (`RELEASE_TAG` from the Makefile). After the deploy, open the site and confirm that "Hiking map" shows the vector terrain and that no request goes to `pzs.pmtiles`.

- [ ] **Step 7: Start the next branch.** Run `git switch main && git pull && git switch -c feat/pzs-vector-style-2`; Tasks 7 to 11 continue there.

### Task 7: REZI download and conversion

**Files:**
- Create: `scripts/get-rezi.sh`, `web/scripts/rezi.ts` (pure functions), `web/scripts/build-rezi.ts` (CLI)
- Modify: `Makefile` (`REZI_ZIP := data/rezi/rezi.zip`, `REZI := data/shp/rezi/rezi.geojson`, targets `rezi`, `$(REZI_ZIP)`, `$(REZI)`; `$(MAP)` depends on `$(REZI)`)
- Test: `web/test/rezi.test.ts`

**Interfaces:**
- Consumes: `readPbf` from `web/scripts/osm-pbf.ts`.
- Produces (in `rezi.ts`):
  - `parseDbf(buf: Uint8Array, encoding: string): Record<string, string>[]`
  - `parseShp(buf: Uint8Array): ([number, number][] | null)[]`: the polyline vertices of each record's first part, or `null` for null shapes
  - `d96tmToWgs84(e: number, n: number): [number, number]` (lon, lat)
  - `kindOf(tip: string): string | null` (`null` = dropped)
  - `zoomBands(records: { feature: string; scale: number }[]): { minzoom: number; maxzoom: number }[]` (same order; `maxzoom` 99 = open)
  - `normName(s: string): string`
  - `dedupeAgainstOsm<T extends { name: string; lon: number; lat: number }>(names: T[], osm: { name: string; lon: number; lat: number }[], radiusM: number): T[]`
  - Output GeoJSON: points with properties `name`, `kind`, `minzoom`, `maxzoom`, written to one file per tile minzoom: `data/shp/rezi/rezi-z8.geojson`, `-z10`, `-z13`, `-z14`. z15 names go in the z14 file, since the tiles stop at z14 and the style filters by `minzoom`. `$(REZI)` is the z14 file, as the make target.

- [ ] **Step 1: Write the failing tests**

```ts
it("projects D96/TM like pyproj", () => {
  const close = (a: [number, number], b: [number, number]) => { expect(a[0]).toBeCloseTo(b[0], 6); expect(a[1]).toBeCloseTo(b[1], 6); };
  close(d96tmToWgs84(454051.8142, 134724.9458), [14.4029967, 46.3506761]);
  close(d96tmToWgs84(500000, 100000), [15.0, 46.0398026]);
  close(d96tmToWgs84(374000, 31000), [13.3903493, 45.4075925]);
  close(d96tmToWgs84(620000, 190000), [16.5732271, 46.8387149]);
});
it("zoom bands end where a finer scale of the same feature starts", () => {
  expect(zoomBands([{ feature: "168", scale: 1000000 }, { feature: "168", scale: 250000 }, { feature: "168", scale: 25000 }, { feature: "168", scale: 5000 }]))
    .toEqual([{ minzoom: 8, maxzoom: 10 }, { minzoom: 10, maxzoom: 13 }, { minzoom: 13, maxzoom: 15 }, { minzoom: 15, maxzoom: 99 }]);
});
it("a gap in scales skips to the next present one", () => {
  expect(zoomBands([{ feature: "a", scale: 250000 }, { feature: "a", scale: 5000 }])).toEqual([{ minzoom: 10, maxzoom: 15 }, { minzoom: 15, maxzoom: 99 }]);
});
it("repeated records of one feature at one scale share a band", () => {
  expect(zoomBands([{ feature: "r", scale: 25000 }, { feature: "r", scale: 25000 }])).toEqual([{ minzoom: 13, maxzoom: 99 }, { minzoom: 13, maxzoom: 99 }]);
});
it("kinds: streets and OSM-labelled kinds are dropped", () => {
  for (const t of ["5104", "3101", "3102", "1101", "1102", "1103", "1104", "1204", "4101", "4102"]) expect(kindOf(t)).toBeNull();
  expect(kindOf("4201")).toBe("field"); expect(kindOf("1201")).toBe("farmstead"); expect(kindOf("2102")).toBe("stream");
  expect(kindOf("3105")).toBe("saddle"); expect(kindOf("3104")).toBe("ridge");
});
it("names normalise case and spacing", () => expect(normName("  Prednje   Stene ")).toBe("prednje stene"));
it("dedupe drops a same-named OSM object within the radius only", () => {
  const rezi = [{ name: "Orlovec", lon: 14.4, lat: 46.38 }, { name: "Zali potok", lon: 14.4, lat: 46.38 }];
  const osm = [{ name: "orlovec", lon: 14.405, lat: 46.38 }, { name: "Zali potok", lon: 14.42, lat: 46.38 }]; // ~385 m and ~1.54 km
  expect(dedupeAgainstOsm(rezi, osm, 1000).map((r) => r.name)).toEqual(["Zali potok"]);
});
it("parseShp returns null for null shapes", () => { /* a hand-built 2-record buffer: one null shape, one 2-vertex polyline */ });
```

- [ ] **Step 2: Run to verify they fail.** Run `cd web && npx vitest run test/rezi.test.ts`; expected FAIL, module missing.

- [ ] **Step 3: Implement `rezi.ts`.**
  - **Projection:** inverse transverse Mercator for EPSG:3794: GRS80 (a = 6378137, f = 1/298.257222101), lon0 = 15°, k0 = 0.9999, false easting 500000, false northing −5000000. Use the Krüger series to n³; that reaches 1e-7°.
  - **`kindOf`:**
    - 4201 field; 1201 farmstead; 1202 church; 1203 castle; 1205 building
    - 2101, 2102 stream; 2103 spring; 2104 mouth; 2105 waterfall; 2201 lake; 2202 glacier; 2301–2303 sea
    - 3103, 3108, 3109 valley; 3104 ridge; 3105 saddle; 3106 rock; 3107 cave; 3201 island; 3202 cape
    - 5101, 5103, 5105, 5106, 5202 other
  - **Dedupe:** use a grid hash on 0.02° cells, with haversine distance.

- [ ] **Step 4: Write `scripts/get-rezi.sh`.** Download into `data/rezi/rezi.zip` only when it is missing:

```bash
api=https://ipi.eprostor.gov.si/jgp-service-api
url=$(curl -sSf "$api/display-views/groups/114/composite-products/350/file?filterParam=DRZAVA&filterValue=1" | node -e 'process.stdin.on("data",d=>process.stdout.write(JSON.parse(d).url))')
curl -sSfL -o "$out" "$url"
```

  Then unzip the outer zip and the inner `REZI_SLO_*.zip` into `data/rezi/`. Write the inner zip's date (`_YYYYMMDD` in its name) to `data/rezi/DATE`.

- [ ] **Step 5: Write `build-rezi.ts`.** Usage: `node scripts/build-rezi.ts <rezi-dir> <slovenia.osm.pbf> <out-dir>`. It:
  - reads the `.dbf` (encoding from `.cpg`) and the `.shp`
  - filters by language, country and kind
  - takes each line's midpoint vertex, projects it, and computes the zoom bands
  - dedupes against all named OSM nodes and ways (ways at their middle node, in two `readPbf` passes)
  - writes the four GeoJSON files
  - prints the counts kept and dropped per kind

- [ ] **Step 6: Verify.** Run `cd web && npx vitest run test/rezi.test.ts && cd .. && make rezi`.
  - Expected: tests PASS.
  - The four files exist, and the total kept is between 50 000 and 110 000. The comparison on 2026-12-19 found about 100 000 names with no same-named OSM object within 3 km, before dropping the excluded kinds.
  - `jq '.features[] | select(.properties.name=="Orlovec")' data/shp/rezi/rezi-z13.geojson` shows a point near `[14.41, 46.38]`.

- [ ] **Step 7: Commit**

```bash
git add scripts/get-rezi.sh web/scripts/rezi.ts web/scripts/build-rezi.ts web/test/rezi.test.ts Makefile
git commit -m "feat: download GURS REZI names once and convert them for the tile build"
```

### Task 8: REZI names and marked trails in the tiles

**Files:**
- Modify: `tiles/config.json`, `tiles/process.lua`, `style/build-style.ts` (attribution)
- Create: `web/scripts/query-features.ts`

**Interfaces:**
- Consumes: the REZI GeoJSON files (Task 7).
- Produces:
  - Tile layer `rezi_name` (point; `name`, `kind`, `minzoom`, `maxzoom`).
  - `transportation` features with `marked=1` (integer) on trails that belong to a hiking route.
  - `node scripts/query-features.ts <lon> <lat> <zoom> <source-layer> [filter-json]`: loads the app headless as `compare.ts` does, and prints the `querySourceFeatures` count and the first 5 features' properties.

- [ ] **Step 1: Add four layers to `tiles/config.json`:** `rezi_z8`, `rezi_z10`, `rezi_z13`, `rezi_z14`.
  - `source`: `rezi/rezi-z<N>.geojson` (relative to `data/shp`)
  - `minzoom` N, `maxzoom` 14
  - `source_columns`: `["name","kind","minzoom","maxzoom"]`
  - `write_to`: `"rezi_name"`
  - `attribute_function` passes these through unchanged.

- [ ] **Step 2: Add marked trails to `process.lua`.**
  - `relation_scan_function` also `Accept()`s relations with `type=route` and `route` in `hiking`, `foot`.
  - In `write_to_transportation_layer`, for path/track/footway classes, if the way belongs to such a relation, `AttributeInteger("marked", 1)`. Use `RestartRelations()` before the loop if `way_function` iterates relations elsewhere.
  - Keep the header comments on `way_memo_relations` true.

- [ ] **Step 3: Check what marks PZS trails in OSM data.** Write a throwaway count over the PBF with `readPbf`: route relations by `operator` and `osmc:symbol` inside the five sheets. If almost all hiking relations there carry the PZS waymark, keep "any hiking/foot route". If many non-PZS routes exist (e.g. cycling or thematic routes tagged `route=hiking`), restrict to `osmc:symbol` starting with `red:white:red_dot` or `operator` containing `PZS` / `Planinsk`. Record the counts and the decision in the commit message.

- [ ] **Step 4: Add the REZI attribution.** Append `Zemljepisna imena: © GURS, REZI, CC BY 4.0 (<DATE>)` to the `openmaptiles` source attribution in `build-style.ts`, reading the date from `data/rezi/DATE`. The build fails with a clear message if the file is missing.

- [ ] **Step 5: Check the tile size.** Run `make bench BENCH=before-rezi` on the previous tiles (keep a copy of `data/out/map.pmtiles`), then `make tiles`, then `make bench BENCH=after-rezi`, then `cd web && node scripts/bench.ts --compare before-rezi after-rezi`.
  - Expected: total bytes grow by at most 5 %.
  - If they grow more, stop and report: the spec says to move the names to their own archive.

- [ ] **Step 6: Verify the features.**
  - `node scripts/query-features.ts 14.42 46.38 13 rezi_name` lists names such as Orlovec.
  - `node scripts/query-features.ts 14.42 46.38 13 rezi_name '["==",["get","kind"],"field"]'` returns more than 0.
  - `node scripts/query-features.ts 13.85 46.37 14 transportation '["==",["get","marked"],1]'` returns more than 0.

- [ ] **Step 7: Commit**

```bash
git add tiles/config.json tiles/process.lua style/build-style.ts web/scripts/query-features.ts
git commit -m "feat: REZI names and marked hiking trails in the vector tiles"
```

### Task 9: Trails and roads, second checkpoint

**Files:**
- Create: `style/src/pzs-style/roads.ts`, trail and road symbols in `style/pzs-res/` as needed
- Modify: `style/src/pzs-style/index.ts`, `style/src/pzs-style/palette.ts`, `docs/superpowers/pzs-style-rubric.md`

**Interfaces:**
- Consumes: `transportation` with `sac_scale` (1–6) and `marked` (Task 8).
- Produces: `pzsRoads(): Layer[]`, added after the terrain in `pzsStyleLayers()`.

- [ ] **Step 1: Build the layers.**
  - Roads styled from the references: white with casing, and yellow for main roads.
  - Tracks.
  - Marked trails in red: solid for `sac_scale` 1–2 or missing, dashed for 3–4, dotted for 5–6.
  - Unmarked paths in black, dashed.
  - Via ferratas per the references.
  - Rail and lifts.

  Widths and dashes are constants in `palette.ts`.

- [ ] **Step 2: Tune and check.** Run `make compare` and read the PZS sheets at z13–14. Compare the trail colours and dashes with the references. The block ΔE of the PZS views must not get worse by more than 0.5.

- [ ] **Step 3: Extend the rubric.** Add the "Trails and roads" items:
  - "Marked trails red?"
  - "Difficult trails dashed and very difficult dotted, like the reference?"
  - "Unmarked paths black dashed?"
  - "Road hierarchy readable (main roads stand out)?"
  - "Trails stay readable over rock and forest?"

- [ ] **Step 4: Run the judge** as in Task 5 Step 2, with these items. Fix clear FAILs.

- [ ] **Step 5: Get the user's verdict.** Show the user the sheets and the judge table, and ask them to accept the trails and roads stage.

- [ ] **Step 6: Commit**

```bash
git add style/src/pzs-style style/pzs-res docs/superpowers/pzs-style-rubric.md
git commit -m "feat: PZS-style trails by difficulty and marking, and roads"
```

### Task 10: Labels and REZI names, third checkpoint

**Files:**
- Create: `style/src/pzs-style/labels.ts`
- Modify: `scripts/get-fonts.sh` (add `LiberationSerif-Regular` and `LiberationSerif-Bold` to `want`), `style/src/pzs-style/palette.ts` (`pzsFonts`), `style/src/pzs-style/index.ts`, `docs/superpowers/pzs-style-rubric.md`

**Interfaces:**
- Consumes: `rezi_name` (Task 8); the OMT layers `mountain_peak`, `place`, `water_name`, `poi`, `park`, `transportation_name`.
- Produces: `pzsLabels(): Layer[]`, added last in `pzsStyleLayers()`.

- [ ] **Step 1: Get the fonts.** Run `rm -f data/fonts/LiberationSerif-*.ttf && make glyphs` after editing `get-fonts.sh`. Expected: `web/public/glyphs/LiberationSerif-Regular/` and `LiberationSerif-Bold/` exist.

- [ ] **Step 2: Build the layers.**
  - Peaks: serif bold name, with the elevation in serif italic on a second line.
  - Huts and shelters: red bold, with their elevation.
  - Settlements: by rank.
  - Water names: blue italic.
  - Park names.
  - REZI names, filtered by `[">=", ["zoom"], ["get", "minzoom"]]` and `["<", ["zoom"], ["get", "maxzoom"]]`:
    - `field` and `ridge` letter-spaced serif italic
    - `stream` and `spring` blue italic
    - `valley` and `saddle` serif
    - `farmstead` small sans
    - the others small serif
  - Symbol sort keys: OSM peaks and huts win over REZI names.

- [ ] **Step 3: Tune and check.** Run `make compare` and read the sheets. The label density should be close to the references at z13–14, and no zoom from 8 to 14 should be crowded with REZI names.

- [ ] **Step 4: Extend the rubric.** Add the "Labels and names" items:
  - "Peak names serif with italic elevation?"
  - "Hut names red with elevation?"
  - "Field and ridge names letter-spaced?"
  - "Water names blue italic?"
  - "Label density similar to the reference?"
  - "Labels overlapping each other or trails badly?"

- [ ] **Step 5: Run the judge** as in Task 5 Step 2. Fix clear FAILs.

- [ ] **Step 6: Get the user's verdict.** Show the user the sheets and the judge table, and ask them to accept the labels and names stage.

- [ ] **Step 7: Commit**

```bash
git add scripts/get-fonts.sh style/src/pzs-style docs/superpowers/pzs-style-rubric.md
git commit -m "feat: PZS-style labels with REZI field, stream and valley names"
```

### Task 11: Docs and second release

**Files:**
- Modify: `README.md`, `web/src/basemap.ts` (WIP badge), `web/src/style.css` (`.elevate-basemap-pzs` swatch)

- [ ] **Step 1: Update the README.**
  - The PZS-style map section covers terrain, trails and labels.
  - Explain `make rezi`: a one-time download, its source and licence, and how to refresh it (delete `data/rezi/` and rerun).
  - Explain the reference workflow: `make pzs`, `make ref-pzs`, `make compare`, and the rubric with the judge prompt.
  - Add REZI to the Quick start list.

- [ ] **Step 2: Swap the swatch.** Replace the `.elevate-basemap-pzs` swatch in `web/src/style.css` with a small crop of the new style (from `data/compare/ours/pzs-storzic-z13.png`, cut to the swatch size and saved under `web/public/`). Check it in `make dev`.

- [ ] **Step 3: Ask about the WIP badge.** Ask the user whether the WIP badge goes. If yes, remove it from the card and update the card test in `basemap.test.ts`.

- [ ] **Step 4: Verify.** `make test` passes; `cd web && npm run build` succeeds; `make style` validates.

- [ ] **Step 5: Commit, push, open the PR, then release after the user approves**

```bash
git add README.md web/src/basemap.ts web/src/style.css web/public web/test/basemap.test.ts
git commit -m "docs: PZS-style map, REZI names and the reference workflow"
git push -u origin feat/pzs-vector-style-2
```
