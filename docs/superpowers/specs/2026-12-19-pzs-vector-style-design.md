# PZS-style vector map

## Intent

The base map card's **PZS map** option today shows raster tiles cut from PZS's printed maps
(`docs/superpowers/specs/2026-12-19-pzs-map-layer-design.md`). It covers five sheets, stops at
zoom 15, ships PZS's copyrighted map on a public site, and hides our own trails and labels.

The user wants a map that *looks like* the PZS hiking maps but is our own drawing: a second
vector style built from the data we already have (OSM tiles, the DEM) plus the GURS register of
geographical names (REZI). It must work at every zoom and everywhere in Slovenia. The five PZS
sheets stay on the developer's machine as references for tuning the look; visitors never see them.

Why this matters (from the conversation): mountaineers recognise the PZS look; the raster option
covers almost nothing and carries a licence risk; OSM is missing most of the field, stream and
valley names that give the PZS map its character (REZI fills that, see "Names" below).

## Goals

- The **PZS map** option shows the new vector style instead of the raster tiles, everywhere in
  the region's bounds, at every zoom the map allows.
- Its look matches the PZS reference sheets in the things that make the map recognisable:
  the terrain colouring (green-to-pale-to-blue-grey with soft shading), trail styles by
  difficulty, label typography (serif, italic spot heights, letter-spaced area names, red hut
  names), and many local names.
- The planner's route, GPX track and closures draw on top, as in the other modes.
- A repeatable way to measure the match on all five sheets (colour scores plus checklist
  judging by a cheaper model), so tuning one area doesn't quietly break another.
- The raster PZS archive leaves the site, the release and CI. It stays a local dev reference.

## Non-goals

- Copying PZS's data (their trail register, their hand-drawn rock). Everything drawn comes from
  OSM, the DEM and GURS open data.
- Changing the Elevate (Terrain) look, the Orthophoto mode, or the route planner.
- A printed or PDF output.
- DTK 50V or the 1:5 000 GURS topographic dataset (possible later; REZI is where the clear gain is).
- A legend for the new style (the existing (i) legend describes the Elevate look; extending it is
  later work).

## Anti-goals (would make this a failure even if it works)

- The Elevate look changes or regresses while the PZS style is tuned.
- The style is tuned to one sheet and looks wrong elsewhere (Notranjska karst, lowlands, Pohorje).
- Chasing the colour score until it copies quirks of the PZS scans (JPEG noise, print
  registration) or looks worse where no reference exists.
- Anything PZS-owned reaches visitors: tiles, scans, their symbol artwork.

## Constraints

- **One `style.json`, two layer sets (decided).** The PZS-style layers are a second set in the
  same style, built by `style/build-style.ts`, and switched by layer visibility like the
  Orthophoto mode (`web/src/basemap.ts`, `setBaseMode`). No `setStyle`, so switching is instant
  and the app's route layers are untouched. `style.json` is 133 KB today and will roughly double.
- **Separate modules (decided).** The PZS layers live in their own modules under
  `style/src/pzs-style/`, sharing helpers from `style/src/util.ts` and `palette.ts` where useful,
  not by adding a theme parameter to the Elevate modules. The Elevate modules must produce the
  same layers as today (the generated Elevate part of `style.json` is unchanged apart from the
  metadata tag below).
- **Data sources.** OpenMapTiles-schema vector tiles from tilemaker (`tiles/process.lua`,
  `tiles/config.json`), the DEM `dem.pmtiles` (raster-dem, terrarium, z0–12, served as `dem://`)
  and the in-browser contours (`contours://`, z8–14). MapLibre GL JS 6.21 and style-spec 27,
  which support `color-relief` (elevation tint from raster-dem) and the `hillshade` colour and
  method options.
- **REZI is a one-time download.** Like the coastline and land-cover shapefiles (`make shp`,
  `scripts/get-shapefiles.sh`), it is fetched once into `data/`, and every `make tiles` reads it.
  No network access during `make tiles`. Licence CC BY 4.0, attribution "Geodetska uprava
  Republike Slovenije" with the data type and date.
- **Licence of the look.** The style imitates PZS's cartographic conventions (colours, line
  styles, type) with our own data and our own symbols. The UI must not present it as a PZS
  product (see "UI").
- Node 26, go-pmtiles, Docker tilemaker (`ghcr.io/systemed/tilemaker:master`) as today; no GDAL.

## Approaches considered

1. **Second layer set in the same style.json, switched by visibility (chosen by the user).**
   Instant switch, the app's mode mechanism is reused, `compare.ts` needs only a mode per view.
   Cost: a bigger style.json; two layer sets to build.
2. A separate `style-pzs.json` swapped in with `setStyle`. Clean separation, but switching
   reloads the map, the app must re-add its route, GPX and closures layers each time, and
   `compare.ts` must render two styles. Rejected.
3. The same layers recoloured at runtime from a theme table. Breaks down because the PZS look
   needs layers Elevate doesn't have (REZI names, elevation tint, rock and scree patterns),
   so it becomes approach 1 plus runtime patching. Rejected.

## Design

### Style build

- `style/src/pzs-style/` holds the PZS layer modules (terrain tint and shading, land cover,
  water, contours, rock and scree, roads and trails, symbols, labels, REZI names). Each layer's
  id is prefixed `pzs-style-` and carries `metadata["elevate:style"] = "pzs"`.
- Every existing Elevate layer gets `metadata["elevate:style"] = "elevate"` except the
  Orthophoto layer and the app's own layers. In `build-style.ts` the PZS set is inserted as one
  block; its internal order is the PZS modules' business.
- The PZS set is `visibility: none` in the built style; the Elevate set stays visible as today.
- The raster `pzs` source and `pzs-map` layer (`style/src/pzs.ts`) and the
  `elevate:pzs-hide` tagging are removed.

### App (`web/src/basemap.ts`, `web/src/main.ts`)

- `BaseMode` stays `"terrain" | "ortho" | "pzs"`; the saved value `"pzs"` now means the vector
  style, so saved choices carry over.
- `setBaseMode`: in `pzs` mode the `elevate` set hides and the `pzs` set shows; in the other
  modes the reverse. Orthophoto behaviour is unchanged (it uses the Elevate set).
- Removed: `hasPzsArchive`, `dropPzs`, `resolveBaseMode`'s archive check, the zoom listener
  that brought our labels back below the archive's minzoom, and the "WIP" badge once the
  style is accepted (keep the badge until then).
- UI: the option is labelled **"Hiking map"** with the small text **"In the style of PZS maps"**
  (my call; the user can change the wording). Its swatch is a crop of the new style.
- The (i) legend is unchanged.

### Tiles (`tiles/process.lua`, `tiles/config.json`)

- **Marked trails.** PZS draws marked trails in red and unmarked paths in black. OSM records
  marking mostly through `route=hiking` relations (and `osmc:symbol`) on the ways. Paths and
  tracks that belong to such a relation get an attribute (e.g. `marked=1`) in
  `transportation`. How exactly "marked" is decided (any hiking route; only `operator` PZS or
  the PZS waymark `osmc:symbol`; also `trail_visibility`) is the builder's call, checked
  against the reference sheets.
- `sac_scale` is already in the tiles as grades 1–6. PZS distinguishes three classes; the
  proposed mapping is T1–T2 easy (solid), T3–T4 difficult (dashed), T5–T6 very difficult
  (dotted), to be checked against the references.
- Land cover already keeps `subclass` (scree vs bare_rock, scrub), which the rock, scree and
  dwarf-pine patterns need. Anything else the PZS style needs from the tiles is added the same
  way, without changing what the Elevate layers see.
- **REZI layer.** A new tile layer `rezi_name` in `map.pmtiles` (a shapefile-style layer in
  `tiles/config.json`, like the coastline), from the converted REZI file (see Names): one point
  per name with `name`, `kind` (a grouped class: field, farmstead, stream, spring, valley,
  saddle, ridge, rock, cave, …) and the zoom range from its source scale. *My call:* one archive
  and one tilemaker run rather than a separate `rezi.pmtiles`; the Elevate and Orthophoto modes
  then download these names without showing them. Check the cost with `make bench` (tile
  bytes at z13–14 in the test views); if the archive or those tiles grow by more than about
  5 %, move the names to their own archive and source instead.

### Names (REZI)

- `scripts/get-rezi.sh` (or a Node script called from make) downloads REZI once through the GURS
  JGP API (`https://ipi.eprostor.gov.si/jgp-service-api`, group 114, composite product 350,
  `filterParam=DRZAVA&filterValue=1`; the endpoint returns a JSON `{url}` with a one-time token,
  then that url gives a ~20 MB zip). Make target `rezi`, output under `data/`, fetched only when
  missing; `make tiles` depends on it.
- A Node conversion script reads the shapefile (D96/TM, EPSG:3794) without GDAL, converts to
  WGS84, and writes the file tilemaker reads (GeoJSON if tilemaker's build supports it,
  otherwise a WGS84 shapefile).
  - Keep only `JEZIK = slv` and `DRZAVA = 5` (Slovenia), and drop streets (`TIP_DANOST` 5104).
  - *My call:* also drop REZI peaks, huts, settlements and other kinds OSM already labels with
    their own style (mountain ranges, peaks, huts and shelters, settlements, hamlets, parts of
    settlements, countries, regions), even where OSM lacks them. REZI has no elevations, so
    those names could not use the spot-height label, and a second peak style would look
    inconsistent. The 21 % of REZI peaks missing from OSM are a possible later addition.
  - Geometry: REZI stores label *lines* (where the name was placed on each source map). Use a
    point on the line (its midpoint) for now; curved line labels are later work.
  - Zoom range from `MERILO` (source scale) per feature (`ID_DANOST` links the same feature
    across scales): 1:1 000 000 from z8, 1:250 000 from z10, 1:25 000 from z13, 1:5 000 from z15
    (starting values to tune). A coarser record's range ends where the same feature's finer
    record begins, so a name shows once at any zoom.
  - **Dedupe against OSM:** drop a REZI name when an OSM feature with the same name lies within
    about 1 km (the method of the comparison script from the conversation: name keys `name`,
    `name:sl`, `alt_name`, `old_name`, `loc_name`, `official_name`, `short_name`, case and space
    normalised). *My call:* compare against every named OSM object in the extract (read from
    the PBF as `web/scripts/build-places.ts` does), not only those our tiles label: simpler,
    and a name OSM has nearby is rarely a different place.
- Measured on 2026-12-19: 158 547 Slovene REZI names in Slovenia, 65 % with no same-named OSM
  feature within ~3 km (fields 90 %, farmsteads 93 %, streams and springs 56 %, valleys and
  saddles 67 %, peaks 21 %).
- Attribution, added to the OSM tile source's attribution string in `build-style.ts`:
  "Zemljepisna imena: © GURS, REZI, CC BY 4.0" with the file's date.

### Look (to be matched to the references)

Starting description from the reference tiles (Stol E, Storžič, Triglav E share one edition and
are the master references; Kamniško-Savinjske Alpe W is an older/bolder edition and is used only
as a secondary check; Notranjska is exported at a smaller scale and is only a colour reference
for karst and lowland):

- Terrain: elevation tint (green low, pale yellow-green mid, blue-grey high rock zones) via
  `color-relief`, under a soft shading lit from the north-west with bluish shadows.
- Forest vs open land as a green vs pale tint; scree as dot patterns; bare rock grey; dwarf pine
  (scrub at high elevation) as small green circles; cliffs as toothed lines.
- Contours dense and thin, index contours labelled; intervals as in the references.
- Trails: red, solid / dashed / dotted by class; unmarked paths black dashed; roads per the
  references (white with casing, yellow main roads).
- Labels: serif, italic spot heights for peaks; letter-spaced area names; blue italic water
  names; huts in red with their elevation.
- Symbols are our own drawings (or existing sprite images), not copied from PZS artwork.

### Measuring the match

- **References.** The raster archive is still built locally by `make pzs` into
  `data/out/pzs.pmtiles` (unchanged scripts), served by `pmtiles serve` and rendered by
  `web/scripts/render-ref.ts` (its `REF_TILES` setting) into `data/ref/`. The archive has tiles
  only up to zoom 15, and `render-ref.ts` takes tiles from map zoom + 1, so PZS reference views
  use map zooms 12–14.
- **Views.** New views in `web/scripts/views.json` inside the sheets, each tagged with the base
  mode to render: at least Triglav E (rock and high alpine), Stol E, Storžič (forest slope and
  treeline), Kamniško-Savinjske Alpe W, Notranjska (karst plateau). Views carry their own
  zooms where they differ from the global list, and their own `hideLayers`.
- **Colour score.** `compare.ts` already scores per-pixel and 8×8-block ΔE. The block ΔE is the
  colour measure; it is recorded per view and must not get worse on other views when one is tuned.
- **Fitting colours.** A one-off script samples the reference tiles against elevation, slope
  and land-cover class and proposes the tint ramp and shading colours. How land cover is known
  per pixel is the builder's call (for example rendering a flat-colour class map of the same
  view in headless Chromium). The fitted values go into `style/src/pzs-style/` as constants;
  the script is a tool, not a build step.
- **Checklist judging.** A rubric file (`docs/superpowers/pzs-style-rubric.md`) lists narrow,
  checkable questions per view (e.g. "trail dashes similar length?", "peak labels italic
  serif?", "rock zone blue-grey above the treeline?", "field names present and letter-spaced?").
  A cheaper-model subagent (Haiku or Sonnet) reads the side-by-side sheets and answers each item
  pass / fail with a one-line note. It never judges colour (the score does) and never answers
  "does it match?" overall. The user makes the final call at checkpoints: terrain done, trails
  and roads done, labels and names done.

### Release order (decided: the user picked "after the terrain checkpoint")

- The work happens on a feature branch. Nothing reaches the public site until the user has
  accepted the terrain checkpoint (elevation tint, shading, land cover, water, contours, rock).
- That first release swaps the raster for the vector style in one go: the PZS option shows the
  vector style (with the WIP badge), and the raster archive leaves the site, release and CI in
  the same release. Trails, roads, labels and REZI names may follow in later releases.
- Until then the public site keeps the raster PZS option exactly as it is.

### Release, CI, docs

- `make release` stops uploading `pzs.pmtiles`; `.github/workflows/pages.yml` stops downloading
  it; `web/public/tiles` no longer gets it. Deleting the asset from the existing GitHub release
  is an outward action: the plan lists it as a step for the user to approve.
- README: the PZS map section describes the vector style, REZI (`make rezi`, licence) and the
  reference workflow (`make pzs` is dev-only); the licence note about PZS tiles on the site goes.
- `make pzs`, `build-pzs.ts`, `pzs-mbtiles.ts`, `pzs-webp.ts` and their tests stay (dev tool).

## Left to the builder

- Exact layer list and order inside the PZS set, colours, widths, dash patterns, fonts (open
  fonts the glyph build can produce), contour intervals, label priorities and densities.
- How "marked trail" is decided from OSM, after checking what Slovenian OSM data actually uses.
- REZI `kind` grouping, zoom thresholds and the dedupe radius (start: 1 km).
- GeoJSON vs shapefile for tilemaker input, after checking the tilemaker build.
- The swatch image and the exact wording of the card (proposal above).
- How the colour-fitting script gets land cover per pixel.
- Which tests: at least unit tests for the REZI conversion (projection on a known point, zoom
  ranges across scales, dedupe) and for `setBaseMode` with the two layer sets; `make compare`
  runs on all PZS views.
