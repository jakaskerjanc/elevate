# potka

Static hiking map and route planner for Slovenia. "Potka" is Slovene for a small trail.

Vector tiles (OSM, tilemaker, PMTiles) drawn by MapLibre GL JS in an Elevate-inspired style, with BRouter-based route planning. No backend of its own.

See [PLAN.md](PLAN.md) for architecture, milestones and license notes.

## Quick start

Needs Docker, curl, unzip, Node 26, [go-pmtiles](https://github.com/protomaps/go-pmtiles/releases) on `PATH`,
and two Rust tools: `cargo install spreet build_pbf_glyphs`.

```bash
make install        # npm ci in web/ and style/
make tiles          # downloads Slovenia + shapefiles into data/, builds data/out/map.pmtiles (~260 MB)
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
| `style/src/buildings.ts`, `boundaries.ts` | buildings, borders |
| `style/src/labels.ts` | places, peaks, POIs, road and water names |

Icons are CC0 Maki SVGs in `style/icons/`, built into an SDF sprite so the style colours them.

### Comparing against a reference

```bash
make compare        # renders 5 test views × z11/13/15 into data/compare/, opens no browser
```

Then open `data/compare/index.html`. To compare against Elevate (or any other map), save
screenshots at the same centre and zoom, 1200×800, as `data/ref/<view>-z<zoom>.png`
(views are listed in `web/scripts/views.json`). `data/` is never committed, so the
reference images stay private. `make compare` also fails if the page logs errors, gets a
404, or requests anything outside its own origin.
