# potka

Static hiking map and route planner for Slovenia. "Potka" is Slovene for a small trail.

Vector tiles (OSM, tilemaker, PMTiles) drawn by MapLibre GL JS in an Elevate-inspired style, with BRouter-based route planning. No backend of its own.

See [PLAN.md](PLAN.md) for architecture, milestones and license notes.

## Quick start

Needs Docker, curl, unzip, Node 26 and [go-pmtiles](https://github.com/protomaps/go-pmtiles/releases) on `PATH`.

```bash
make tiles          # downloads Slovenia + shapefiles into data/, builds data/out/map.pmtiles (~260 MB)
make show           # pmtiles show data/out/map.pmtiles
make web-install    # npm ci in web/
make dev            # http://localhost:5173
```
