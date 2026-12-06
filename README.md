# potka

Static hiking map and route planner for Slovenia. "Potka" is Slovene for a small trail.

Vector tiles (OSM, tilemaker, PMTiles) drawn by MapLibre GL JS in a port of the
[Elevate](https://www.openandromaps.org/en/legend/elevate-mountain-hike-theme) Mapsforge theme,
with BRouter-based route planning. No backend of its own.

See [PLAN.md](PLAN.md) for architecture, milestones and license notes.

## Quick start

Needs Docker, curl, unzip, Node 26, [go-pmtiles](https://github.com/protomaps/go-pmtiles/releases) on `PATH`,
and two Rust tools: `cargo install spreet build_pbf_glyphs`.

```bash
make install        # npm ci in web/ and style/
make tiles          # downloads Slovenia + shapefiles into data/, builds data/out/map.pmtiles (~260 MB)
make contours       # reads Mapterhorn terrain tiles (~1000 z12 tiles), builds data/out/contours.pmtiles
make dem            # cuts Slovenia out of Mapterhorn's terrain archive: data/out/dem.pmtiles (~140 MB, hillshade)
make dev            # builds glyphs, sprites and style.json, then serves http://localhost:5173
```

## Route planner

Click the map to add points; the route between them comes from [BRouter](https://brouter.de)
(public server, one request per leg, at most 2 at a time). Shift+click adds a straight-line leg
(off-trail). Drag a point to move it (only its two legs are re-routed); click it for a popup
with its elevation, a "straight line to here" switch and Delete. Click the route to insert a
point. Right-click the map for "Start here" / "Finish here". Ctrl+Z / Ctrl+Shift+Z undo and
redo without new requests.

The side panel shows total distance, walking time, elevation gain and loss, and distance
uphill and downhill (50 m steps that climb or drop at least 2 %), then the elevation chart.
The chart and the legend under it are coloured by the kind of way, as on the map (T1 orange,
T2 blue, T3 red, T4+ black, path, track, road), from the OSM tags BRouter returns per segment.

- One routing profile, BRouter's `hiking-mountain`, with two settings in the panel:
  **Difficulty** T1…T6, the hardest trail grade the route may use (`SAC_scale_limit`; T6 is
  the default, so nothing is ruled out, and easier trails are still preferred), and **Reduce
  climbing** (`consider_elevation=1`,
  which routes like BRouter's plain hiking profile). Off-trail sections are per point
  (Shift+click, or the popup's straight-line switch).
- Elevations come from `dem.pmtiles` (the hillshade's DEM) for every point, so routes and
  imported tracks get the same profile. Time is DIN 33466 (4 km/h, 300 m/h up, 500 m/h down).
- GPX ↓ exports a track with elevations and the waypoints; GPX ↑ shows a track and its
  profile, and "Use as route" turns it into about 20 waypoints and routes them.
- The plan lives in the URL (`#map=…&r=<polyline>&d=<limit>&c=1&s=<straight legs>`)
  and in localStorage. Opening a route zooms to it, unless the link's own map position
  already shows part of it. `?brouter=<url>` uses a BRouter server on
  this machine (localhost only, e.g. a self-hosted one).
- The route is a purple dashed line, each dash with a thin white edge; the trail colour
  underneath shows through the gaps. Straight legs are purple dots. A leg that cannot be routed (BRouter error, 8 s
  timeout, unreachable) is drawn as a red dotted straight line and the panel says why; it is retried on the next edit.

The (i) button under the zoom controls opens an info panel on the right (closed by default):
legend of trail grades T1–T6, trail visibility dashes, marked hiking routes and the route
line, and a short explanation of routing, difficulty, reduce climbing, times and elevations
(`web/src/info.ts`).

Code: `web/src/route/` (`plan.ts` state and undo, `router.ts` engines, `planner.ts` map and
leg cache, `elevation.ts` DEM sampling, `profile.ts` chart, `waytype.ts` way kinds and colours, `icons.ts`, `gpx.ts`,
`index.ts` panel).
`make test` runs the unit tests; `make check-route` runs the end-to-end check.

## GitHub Pages

`.github/workflows/pages.yml` builds the app and deploys it to GitHub Pages (Actions tab →
"Deploy to GitHub Pages" → Run, or a push to `main`). The tiles and the generated style
assets are not in git (each tile file is over GitHub's 100 MB limit), so they live on a
GitHub Release, `site-data`, which the workflow downloads:

1. Push the repository to GitHub; in Settings → Pages set Source to "GitHub Actions".
2. `make release` (needs `gh auth login`): uploads `map/contours/dem.pmtiles` and
   `web-assets.tar.gz` (style.json, glyphs, sprites). Re-run it after rebuilding tiles or
   changing the style.
3. Run the workflow. The site is about 530 MB (Pages allows 1 GB); the app uses relative
   URLs, so it works at the root of a domain or at `https://<user>.github.io/<repo>/`.

Custom domain `potka.jakas.si`: add a DNS record `CNAME potka → <user>.github.io`, then in
Settings → Pages enter the domain and tick "Enforce HTTPS" once the certificate is issued.
With an Actions deployment the domain is a repository setting; no `CNAME` file is needed.
Verifying `jakas.si` in the account's Pages settings stops other repositories from claiming
its subdomains.

## Style

The style is generated: edit `style/src/*.ts`, never `web/public/style.json`.

| File | What it draws |
|---|---|
| `style/src/palette.ts` | every colour and font, in one place |
| `style/src/base.ts` | ground: landcover, landuse, protected areas |
| `style/src/water.ts` | lakes, rivers, streams |
| `style/src/transport.ts` | roads, tracks, paths, railways, aerialways |
| `style/src/routes.ts` | marked hiking routes (iwn/nwn/rwn/lwn) and their refs |
| `style/src/contours.ts`, `terrain.ts` | contour lines and labels; cliffs, ridges |
| `style/src/hillshade.ts` | hillshading from `dem.pmtiles` (not in Elevate; hidden by `make compare`) |
| `style/src/buildings.ts`, `boundaries.ts` | buildings, borders |
| `style/src/labels.ts` | places, peaks, POIs, road and water names |

Colours, patterns, icons and rules are ported from Elevate 5.7 by Tobias Kühn, so the style is a
derivative and is licensed **CC BY-NC-SA 4.0** (non-commercial; see `style/LICENSE.md`). The
Elevate SVGs the style uses are in `style/elevate-res/`, unchanged; the style build writes them at
the sizes it needs and `spreet` packs them into the sprite. Text uses Liberation Sans/Serif (OFL),
the fonts Mapsforge renders Elevate with on Linux. Contours come from Mapterhorn terrain tiles (ARSO lidar DMR in Slovenia, CC BY 4.0).

### Comparing against Elevate

A local Elevate renderer gives the reference images. The OpenAndroMaps map and the rendered
references stay on your machine (`data/` is never committed).

```bash
make ref-server     # terminal 1: Elevate tile server on 127.0.0.1:8486 (first run downloads ~1.2 GB, needs Java 11+)
make ref            # terminal 2: renders data/ref/<view>-z<zoom>.png for the 5 test views × z11/13/15
make compare        # renders ours, writes data/compare/index.html with scores and difference images
```

`make compare` scores each view by colour difference (CIE ΔE): *pixel match* is the share of
pixels within ΔE 10 of the reference, *area ΔE* compares 8×8-pixel averages, so it measures
overall colours rather than exact line and label positions. Scores are also written to
`data/compare/scores.json`. Any other map works as a reference too: save 1200×800
screenshots as `data/ref/<view>-z<zoom>.png` (views are listed in `web/scripts/views.json`).
`make compare` also fails if the page logs errors, gets a 404, or requests anything outside
its own origin.
