# elevate

A static hiking map and route planner for Slovenia.

OSM vector tiles built with tilemaker into PMTiles, drawn by MapLibre GL JS in a port of the
[Elevate](https://www.openandromaps.org/en/legend/elevate-mountain-hike-theme) Mapsforge theme.
Routes come from [BRouter](https://brouter.de). There is no backend.

## Quick start

Needs Docker, curl, unzip, Node 26, [go-pmtiles](https://github.com/protomaps/go-pmtiles/releases)
and `cargo install spreet build_pbf_glyphs`.

```bash
make install    # npm ci in web/ and style/
make tiles      # data/out/map.pmtiles from the Slovenia OSM extract
make dem        # data/out/dem.pmtiles for hillshading, contours and elevations (~140 MB)
make places     # web/public/places.json, the place search index (~1 min)
make pzs        # optional: data/out/pzs.pmtiles from the OruxMaps files in data/pzs/ (see PZS map)
make dev        # glyphs, sprites, style.json, then http://localhost:5173
```

`make test` runs the unit tests and `make check-route` the end-to-end check of the place search
and route planner (about 10 requests to brouter.de).

## Place search

The box at the top left (`/` or Ctrl+K) finds peaks, passes and saddles, huts and bivouacs,
towns, villages and hamlets, lakes, waterfalls, caves, valleys and other named places.
Arrows and Enter pick a result, Esc closes the list. A pick flies to the place, marks it, and
opens a popup with *Start here*, *Finish here* and *Add to route*. Hovering a result shows A
and B buttons that make it the route's start or finish at once (on touch screens they are
always shown).

Searches never leave the browser. `make places` reads about 25 000 named places from the
same OSM extract as the tiles into `web/public/places.json` (1.6 MB, 0.43 MB gzipped), which is
loaded the first time the box is used. The build needs only Node: a small PBF reader
(`web/scripts/osm-pbf.ts`) makes three passes over the extract, the last two only for the
outlines of lakes, huts and other places mapped as areas. Which tags count and how places
are ranked is in `web/scripts/place-tags.ts`.

Matching ignores case and diacritics ("vrsic" finds Vršič), allows one typo and Slovene case
endings ("Kredarica" finds Triglavski dom na Kredarici), and also searches alternative and
English names. Results are ranked by how well the name matches plus the place's importance
(elevation for peaks and huts, rank for settlements, size for lakes, more for places with
a Wikipedia article), so "vrsic" puts the Vršič pass before the small peaks named Vršič.
Each result shows its kind, elevation and nearest town.

## Route planner

- Click to add a point, Shift+click for a straight off-trail leg, drag a point to move it,
  click the route to insert one. Clicking a point opens a popup with its elevation, a
  straight-line switch and Delete. Right-click for "Start here" / "Finish here".
- "Finish here" on an empty map sets the finish (B) first; the next click then sets the
  start (A). Deleting the start of a two-point route likewise leaves the finish as B.
- With only one end set (A or B), a line in the route's style follows the mouse and shows the
  straight-line distance (dotted while Shift is held, like the leg Shift+click would add).
  Right-click then removes that point (Ctrl+Z brings it back) instead of opening the menu.
- Ctrl+Z and Ctrl+Shift+Z undo and redo.
- The side panel shows distance, walking time (DIN 33466), ascent and descent, and an
  elevation profile coloured by trail grade and way type. Elevations come from `dem.pmtiles`.
- Routing uses elevate's own BRouter profile, `web/src/route/elevate.brf`, with three options that
  combine: the hardest allowed trail grade (T1–T6), "reduce climbing", and "shortest" (the
  profile's `shortest_way`: distance alone, still within the grade limit). The app
  uploads the profile to BRouter once per visit (`POST /brouter/profile`) and routes with the id
  it gets back, uploading again if the server has dropped it. The profile is BRouter's `hiking-mountain` with four changes:
  - each grade above T1 costs 30 % more per metre (`SAC_K2` 0.3; the original 0.6 makes a T6 metre
    cost 10× a T1 metre and sends routes on long detours even with T6 allowed);
  - via ferratas are graded like paths, so the grade limit applies to them (the original gives
    every via ferrata a flat cost and ignores the limit); one without `sac_scale` counts as T5,
    also for the limit;
  - every grade is allowed unless the request sets a lower limit;
  - `shortest_way` keeps to the grade limit (the original ignores it in that mode).
- GPX export and import. An imported track can be turned into a route.
- The route is saved in the URL hash and in localStorage. `?brouter=<url>` points at a
  BRouter server on localhost.
- A leg that fails to route is drawn as a red dotted straight line and retried on the next edit.

The (i) button opens a legend and a short explanation of the planner.

Code is in `web/src/route/`; the place search is in `web/src/search/`.

## PZS map

The base map button also offers the **PZS map**: the hiking map of Planinska zveza Slovenije
(*Karta Planinske zveze Slovenije*). In this mode our trails, symbols and labels are hidden, so
you see the PZS map as printed with only the planned route, GPX track and closures on top. Our
terrain, contours and water lie under the PZS tiles and show where they have none. Our trails
and labels do not come back there, so between regions the map is bare terrain colour. Below
zoom 11, where the archive has no tiles at all, our trails and labels show as usual.
The option is hidden on a site built without the archive.

The tiles are **not ours and not covered by this project's licence**: they are PZS's map, taken
from OruxMaps exports (`.sqlitedb`) and shown with PZS credited in the map's attribution.

Adding a region:

1. Put the OruxMaps `.sqlitedb` file in `data/pzs/` (any name; the folder is gitignored).
2. `make pzs` merges every file there into `data/out/pzs.pmtiles` (Node, `pmtiles` and ImageMagick;
   `web/scripts/pzs-mbtiles.ts`, `pzs-webp.ts`). Where regions overlap, the file that sorts last is
   composited over the earlier one: each export clips its region to an outline, so its edge tiles
   are mostly transparent.
3. `make release` uploads the archive with the other tiles, and the Pages workflow picks it up.
   A release without `pzs.pmtiles` only logs a warning.

The exports hold 256 px PNG tiles for real zoom 11–15, so the map is overzoomed beyond zoom 15.
`make pzs` re-encodes the tiles as WebP (lossy, quality 80, set with `PZS_WEBP_QUALITY=1..100`),
which needs ImageMagick 7 (`magick`, built with WebP). On the five regions so far that took the
tile data from 206 MB of PNG to 80 MB, 61 % smaller, with no visible change to trails and labels;
lossless WebP would save only 8 %, since the PNGs are already palette images. That is about 16 MB
a region, next to the 208 MB map and 136 MB DEM, under GitHub Pages' 1 GB limit.

## Deploying

`.github/workflows/pages.yml` builds the site and deploys it to GitHub Pages on a push to
`main` or a manual run. The tiles are too big for git, so they live on a GitHub Release
named `site-data`:

1. In Settings → Pages, set Source to "GitHub Actions".
2. Run `make release` (needs `gh auth login`) to upload the `.pmtiles` files (map, DEM and, if
   `data/pzs/` has files, the PZS map) and `web-assets.tar.gz` (style assets and the place index). Repeat after rebuilding tiles or
   changing the style.
3. Run the workflow. The site must stay under the 1 GB Pages limit.

For the custom domain, add `CNAME elevate → <user>.github.io` in DNS, then set the domain and
"Enforce HTTPS" in Settings → Pages.

## Style

The style is generated from `style/src/*.ts`; don't edit `web/public/style.json`.

| File | Draws |
|---|---|
| `palette.ts` | all colours and fonts |
| `base.ts` | landcover, landuse |
| `basemap.ts` | orthophoto base source and layer (GURS DOF025) |
| `pzs.ts` | PZS map raster source and layer |
| `water.ts` | lakes, rivers, streams |
| `transport.ts` | roads, tracks, paths, railways, aerialways |
| `contours.ts`, `terrain.ts` | contours, cliffs, ridges |
| `hillshade.ts` | hillshading (not part of Elevate) |
| `buildings.ts`, `boundaries.ts` | buildings, borders |
| `labels.ts` | places, peaks, POIs, road, water and park names |

The base map button (top right) switches between the vector terrain map, the GURS DOF025
orthophoto (aerial imagery, CC BY 4.0) and, where the site has it, the PZS map (below). Orthophoto tiles come from the public GURS WMS in the
browser (`web/src/basemap.ts`), so the site stays static and needs no API key; the choice is
saved in localStorage.

Colours, patterns, icons and rules are ported from Elevate 5.7 by Tobias Kühn, so the style
is licensed **CC BY-NC-SA 4.0** (see `style/LICENSE.md`). The Elevate SVGs are kept unchanged
in `style/elevate-res/`. Text is set in Liberation Sans and Serif. Contours and hillshading
use Mapterhorn terrain (ARSO lidar in Slovenia, CC BY 4.0). Both are drawn from `dem.pmtiles`
in the browser: [maplibre-contour](https://github.com/onthegomap/maplibre-contour) traces the
contour lines from the same tiles the hillshading uses, so they cost no extra download
(`web/src/dem.ts`).

### Download size

`make bench BENCH=before` drives the map through a fixed tour in headless Chromium (load, fly to
the views in `web/scripts/views.json`, zoom in, pan, zoom out) and saves the bytes downloaded
per file and per step to `data/bench/before.json`. Rebuild the tiles or the style, run
`make bench BENCH=after`, then `cd web && node scripts/bench.ts --compare before after`.
Text files are counted at their estimated gzipped size, as GitHub Pages sends them. Runs of the
same build differ by about 5 %, because animated moves load slightly different tiles.

### Comparing against Elevate

```bash
make ref-server   # Elevate tile server on 127.0.0.1:8486 (first run downloads ~1.2 GB, needs Java 11+)
make ref          # reference images in data/ref/
make compare      # our renders, scores and diff images in data/compare/index.html
```

Scores are the share of pixels within CIE ΔE 10 of the reference and the ΔE of 8×8-pixel
averages. Any 1200×800 screenshots saved as `data/ref/<view>-z<zoom>.png` work as references;
the views are in `web/scripts/views.json`. `make compare` also fails on page errors, 404s and
requests to other origins.
