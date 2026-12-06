# potka

A static hiking map and route planner for Slovenia ("potka" is Slovene for a small trail).

OSM vector tiles built with tilemaker into PMTiles, drawn by MapLibre GL JS in a port of the
[Elevate](https://www.openandromaps.org/en/legend/elevate-mountain-hike-theme) Mapsforge theme.
Routes come from [BRouter](https://brouter.de). There is no backend.

## Quick start

Needs Docker, curl, unzip, Node 26, [go-pmtiles](https://github.com/protomaps/go-pmtiles/releases)
and `cargo install spreet build_pbf_glyphs`.

```bash
make install    # npm ci in web/ and style/
make tiles      # data/out/map.pmtiles from the Slovenia OSM extract (~260 MB)
make contours   # data/out/contours.pmtiles from Mapterhorn terrain tiles
make dem        # data/out/dem.pmtiles for hillshading and elevations (~140 MB)
make dev        # glyphs, sprites, style.json, then http://localhost:5173
```

`make test` runs the unit tests and `make check-route` the end-to-end route planner check
(about 10 requests to brouter.de).

## Route planner

- Click to add a point, Shift+click for a straight off-trail leg, drag a point to move it,
  click the route to insert one. Clicking a point opens a popup with its elevation, a
  straight-line switch and Delete. Right-click for "Start here" / "Finish here".
- Ctrl+Z and Ctrl+Shift+Z undo and redo.
- The side panel shows distance, walking time (DIN 33466), ascent and descent, and an
  elevation profile coloured by trail grade and way type. Elevations come from `dem.pmtiles`.
- Routing uses BRouter's `hiking-mountain` profile with two options: the hardest allowed
  trail grade (T1–T6) and "reduce climbing".
- GPX export and import. An imported track can be turned into a route.
- The route is saved in the URL hash and in localStorage. `?brouter=<url>` points at a
  BRouter server on localhost.
- A leg that fails to route is drawn as a red dotted straight line and retried on the next edit.

The (i) button opens a legend and a short explanation of the planner.

Code is in `web/src/route/`.

## Deploying

`.github/workflows/pages.yml` builds the site and deploys it to GitHub Pages on a push to
`main` or a manual run. The tiles are too big for git, so they live on a GitHub Release
named `site-data`:

1. In Settings → Pages, set Source to "GitHub Actions".
2. Run `make release` (needs `gh auth login`) to upload the three `.pmtiles` files and
   `web-assets.tar.gz`. Repeat after rebuilding tiles or changing the style.
3. Run the workflow. The site is about 530 MB, under the 1 GB Pages limit.

For the custom domain, add `CNAME potka → <user>.github.io` in DNS, then set the domain and
"Enforce HTTPS" in Settings → Pages.

## Style

The style is generated from `style/src/*.ts`; don't edit `web/public/style.json`.

| File | Draws |
|---|---|
| `palette.ts` | all colours and fonts |
| `base.ts` | landcover, landuse, protected areas |
| `water.ts` | lakes, rivers, streams |
| `transport.ts` | roads, tracks, paths, railways, aerialways |
| `routes.ts` | marked hiking routes and their refs |
| `contours.ts`, `terrain.ts` | contours, cliffs, ridges |
| `hillshade.ts` | hillshading (not part of Elevate) |
| `buildings.ts`, `boundaries.ts` | buildings, borders |
| `labels.ts` | places, peaks, POIs, road and water names |

Colours, patterns, icons and rules are ported from Elevate 5.7 by Tobias Kühn, so the style
is licensed **CC BY-NC-SA 4.0** (see `style/LICENSE.md`). The Elevate SVGs are kept unchanged
in `style/elevate-res/`. Text is set in Liberation Sans and Serif. Contours and hillshading
use Mapterhorn terrain (ARSO lidar in Slovenia, CC BY 4.0).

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
