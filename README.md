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
