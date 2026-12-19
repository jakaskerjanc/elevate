# Build pipeline.
# Requires: docker, curl, unzip, pmtiles (go-pmtiles), node/npm,
#           spreet and build_pbf_glyphs (cargo install spreet build_pbf_glyphs).
include region.env
export

TILEMAKER_IMAGE ?= ghcr.io/systemed/tilemaker:master
PBF  := data/$(REGION).osm.pbf
SHP  := data/shp/coastline/water_polygons.shp
MAP  := data/out/map.pmtiles
REZI_ZIP := data/rezi/rezi.zip
REZI := data/shp/rezi/rezi-z14.geojson
DEM         := data/out/dem.pmtiles
PZS         := data/out/pzs.pmtiles
PZS_SRC     := $(sort $(wildcard data/pzs/*.sqlitedb))
MAPTERHORN  ?= https://download.mapterhorn.com/planet.pmtiles

PUBLIC  := web/public
FONTS   := $(addprefix data/fonts/,LiberationSans-Regular.ttf LiberationSans-Bold.ttf LiberationSans-Italic.ttf LiberationSans-BoldItalic.ttf LiberationSerif-Italic.ttf LiberationSerif-BoldItalic.ttf CrimsonText-Regular.ttf CrimsonText-Italic.ttf CrimsonText-Bold.ttf CrimsonText-BoldItalic.ttf PTSans-Regular.ttf PTSans-Italic.ttf PTSans-Bold.ttf PTSans-BoldItalic.ttf PTSansNarrow-Bold.ttf)
GLYPHS  := $(PUBLIC)/glyphs/.built
SPRITE_SRC := data/sprite-src
SPRITES := $(PUBLIC)/sprites/sprite.json $(PUBLIC)/sprites/sprite@2x.json
BORDER  := data/border/slovenia.geojson
STYLE   := $(PUBLIC)/style.json
PLACES  := $(PUBLIC)/places.json

.PHONY: all pbf shp border rezi tiles dem pzs places show install web-install style-install assets glyphs sprites style dev test check-route compare bench ref-server ref clean-tiles release ref-pzs

all: tiles dem assets places

pbf: $(PBF)
$(PBF):
	mkdir -p data
	curl -fL -o $@.part https://download.geofabrik.de/$(GEOFABRIK)-latest.osm.pbf
	mv $@.part $@

shp: $(SHP)
$(SHP):
	scripts/get-shapefiles.sh

# tilemaker runs in Docker (it is AUR-only on Arch). The working directory is data/shp
# because the OMT config names its shapefiles by relative path (coastline/..., landcover/...).
# GURS REZI geographical names (CC BY 4.0): downloaded once (delete data/rezi/ to refresh), converted to
# point GeoJSON per tile zoom (rezi-z8/10/13/14.geojson, $(REZI) is the last) for tilemaker.
rezi: $(REZI)
$(REZI_ZIP):
	scripts/get-rezi.sh
$(REZI): $(REZI_ZIP) $(PBF) web/scripts/build-rezi.ts web/scripts/rezi.ts
	cd web && node scripts/build-rezi.ts ../data/rezi ../$(PBF) ../data/shp/rezi

# Slovenia's state border from the extract, for the style's outside-the-country mask.
border: $(BORDER)
$(BORDER): $(PBF) web/scripts/build-border.ts web/scripts/osm-pbf.ts
	mkdir -p $(dir $@)
	cd web && node scripts/build-border.ts ../$(PBF) ../$@

tiles: $(MAP)
$(MAP): $(PBF) $(SHP) $(REZI) tiles/config.json tiles/process.lua
	mkdir -p data/out data/tmp
	docker run --rm --user $$(id -u):$$(id -g) -v "$(CURDIR):/work" -w /work/data/shp $(TILEMAKER_IMAGE) \
		--input /work/$(PBF) --output /work/$@ \
		--config /work/tiles/config.json --process /work/tiles/process.lua \
		--bbox $(BBOX) --store /work/data/tmp
	rm -rf data/tmp
	# Tiles in Hilbert order with a compact directory: fewer, smaller index reads in the browser.
	pmtiles cluster $@

# Terrain for hillshading, contour lines (traced in the browser, web/src/dem.ts) and route
# elevations: the region cut out of Mapterhorn's
# planet archive, z0-12 Terrarium WebP, 512 px tiles (~13 m cells in Slovenia, ARSO lidar).
# Range requests only (~50), ~140 MB.
dem: $(DEM)
$(DEM):
	mkdir -p data/out
	pmtiles extract $(MAPTERHORN) $@ --bbox=$(BBOX) --maxzoom=12

# PZS hiking map: OruxMaps .sqlitedb exports in data/pzs/ (several regions, later files go over earlier on
# overlap, composited) merged into one raster archive of WebP tiles, real zoom 11-15 (web/scripts/pzs-mbtiles.ts,
# pzs-webp.ts). Needs Node, pmtiles and ImageMagick 7 (magick, with WebP); PZS_WEBP_QUALITY sets the
# quality (default 80). The map is Planinska zveza Slovenije's, not covered by our licence. Dev-only: the
# reference for `make ref-pzs` and `make compare`; never uploaded or shown on the site.
pzs: $(PZS)
$(PZS): $(PZS_SRC) web/scripts/build-pzs.ts web/scripts/pzs-mbtiles.ts web/scripts/pzs-webp.ts
	@test -n "$(PZS_SRC)" || { echo "put OruxMaps .sqlitedb files in data/pzs/" >&2; exit 1; }
	mkdir -p data/out
	cd web && node scripts/build-pzs.ts ../$@ $(addprefix ../,$(PZS_SRC))

# Place search index: named peaks, passes, huts, settlements, lakes, ... with kind, elevation and
# importance, read from the same extract as the tiles (~1 min, ~0.4 MB gzipped). Plain Node, no
# native tools: see web/scripts/build-places.ts.
places: $(PLACES)
$(PLACES): $(PBF) web/scripts/build-places.ts web/scripts/place-tags.ts web/scripts/osm-pbf.ts web/src/search/kinds.ts web/src/search/places.ts
	cd web && node scripts/build-places.ts ../$(PBF) ../$@

show: $(MAP)
	pmtiles show $(MAP)

# ---- style assets (all generated into web/public, gitignored)
assets: glyphs sprites style

$(FONTS):
	scripts/get-fonts.sh

# Font stacks are named after the TTF file names: LiberationSans-Regular, LiberationSans-Bold, ...
glyphs: $(GLYPHS)
$(GLYPHS): $(FONTS)
	mkdir -p $(PUBLIC)/glyphs
	build_pbf_glyphs data/fonts $(PUBLIC)/glyphs
	touch $@

# The style build also writes the sprite's source SVGs (the Elevate images its layers use).
sprites: $(SPRITES)
$(SPRITES) &: $(STYLE)
	mkdir -p $(PUBLIC)/sprites
	spreet --minify-index-file $(SPRITE_SRC) $(PUBLIC)/sprites/sprite
	spreet --minify-index-file --retina $(SPRITE_SRC) $(PUBLIC)/sprites/sprite@2x

style: $(STYLE)
$(STYLE): style/build-style.ts $(BORDER) data/rezi/DATE $(wildcard style/src/*.ts) $(wildcard style/src/pzs-style/*.ts) $(wildcard style/elevate-res/*.svg) $(wildcard style/pzs-res/*.svg)
	cd style && node build-style.ts ../$(STYLE) ../$(SPRITE_SRC)

# ---- GitHub Pages data: the tiles, generated style assets and place index go on a GitHub Release, which
# .github/workflows/pages.yml downloads at build time (needs the gh CLI, logged in).
RELEASE_TAG ?= site-data
release: assets $(PLACES) $(MAP) $(DEM)
	mkdir -p data/release
	tar -czf data/release/web-assets.tar.gz -C $(PUBLIC) style.json glyphs sprites places.json
	gh release view $(RELEASE_TAG) >/dev/null 2>&1 || gh release create $(RELEASE_TAG) --title "Site data" --notes "Tiles and generated style assets for the GitHub Pages build (make release)."
	gh release upload $(RELEASE_TAG) --clobber $(MAP) $(DEM) data/release/web-assets.tar.gz

# ---- app
install: web-install style-install
web-install:
	cd web && npm ci
style-install:
	cd style && npm ci

dev: assets places
	cd web && npm run dev

# Unit tests of the route planner and place search logic (vitest).
test:
	cd web && npm test

# End-to-end route planner check in headless Chromium against brouter.de (~12 requests):
# place search, routing, drag/undo request counts, GPX export/import, fallback.
# See web/scripts/check-route.ts.
check-route: assets places $(MAP) $(DEM)
	cd web && node scripts/check-route.ts

# Renders the test views (web/scripts/views.json) into data/compare/ and writes a
# side-by-side sheet, difference images and scores against the images in data/ref/.
compare: assets $(MAP) $(DEM)
	cd web && node scripts/compare.ts

# Network benchmark: a fixed tour of the map in headless Chromium, bytes downloaded per file and
# step, saved to data/bench/$(BENCH).json. Compare two runs with
# `cd web && node scripts/bench.ts --compare before after`.
BENCH ?= latest
bench: assets $(MAP) $(DEM)
	cd web && node scripts/bench.ts $(BENCH)

# Private Elevate reference: `make ref-server` (foreground; downloads mapsforgesrv, the
# Elevate theme and the OpenAndroMaps Slovenia map into data/ on first run, ~1.2 GB),
# then `make ref` in another terminal renders data/ref/<view>-z<zoom>.png from it.
ref-server:
	scripts/elevate-server.sh

ref:
	cd web && node scripts/render-ref.ts

# Dev-only: renders the raster PZS sheets as data/ref/pzs-*-z<zoom>.png, the reference the PZS-style
# vector map is tuned against. The PZS tiles never go to the site.
ref-pzs: $(PZS)
	@pmtiles serve data/out --port 8487 --cors='*' & pid=$$!; trap "kill $$pid" EXIT; sleep 2; \
	cd web && REF_TILES='http://127.0.0.1:8487/pzs/{z}/{x}/{y}.webp' node scripts/render-ref.ts pzs-triglav pzs-stol pzs-storzic pzs-ksa pzs-notranjska

clean-tiles:
	rm -f $(MAP)
