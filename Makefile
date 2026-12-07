# Build pipeline.
# Requires: docker, curl, unzip, pmtiles (go-pmtiles), node/npm,
#           spreet and build_pbf_glyphs (cargo install spreet build_pbf_glyphs).
include region.env
export

TILEMAKER_IMAGE ?= ghcr.io/systemed/tilemaker:master
PBF  := data/$(REGION).osm.pbf
SHP  := data/shp/coastline/water_polygons.shp
MAP  := data/out/map.pmtiles
CONTOUR_SHP := data/dem/contours-10.shp
CONTOURS    := data/out/contours.pmtiles
DEM         := data/out/dem.pmtiles
MAPTERHORN  ?= https://download.mapterhorn.com/planet.pmtiles

PUBLIC  := web/public
FONTS   := $(addprefix data/fonts/,LiberationSans-Regular.ttf LiberationSans-Bold.ttf LiberationSans-Italic.ttf LiberationSans-BoldItalic.ttf LiberationSerif-Italic.ttf LiberationSerif-BoldItalic.ttf)
GLYPHS  := $(PUBLIC)/glyphs/.built
SPRITE_SRC := data/sprite-src
SPRITES := $(PUBLIC)/sprites/sprite.json $(PUBLIC)/sprites/sprite@2x.json
STYLE   := $(PUBLIC)/style.json
PLACES  := $(PUBLIC)/places.json

.PHONY: all pbf shp tiles contours dem places show install web-install style-install assets glyphs sprites style dev test check-route compare ref-server ref clean-tiles release

all: tiles contours dem assets places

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
tiles: $(MAP)
$(MAP): $(PBF) $(SHP) tiles/config.json tiles/process.lua
	mkdir -p data/out data/tmp
	docker run --rm --user $$(id -u):$$(id -g) -v "$(CURDIR):/work" -w /work/data/shp $(TILEMAKER_IMAGE) \
		--input /work/$(PBF) --output /work/$@ \
		--config /work/tiles/config.json --process /work/tiles/process.lua \
		--bbox $(BBOX) --store /work/data/tmp
	rm -rf data/tmp

# Contour lines from the Mapterhorn terrain tiles (ARSO lidar in Slovenia), as their own archive (the DEM does not change with OSM).
# tilemaker needs an OSM input; contours.lua ignores every OSM object.
$(CONTOUR_SHP):
	scripts/build-contours.sh

contours: $(CONTOURS)
$(CONTOURS): $(PBF) $(CONTOUR_SHP) tiles/contours.json tiles/contours.lua
	mkdir -p data/out data/tmp
	docker run --rm --user $$(id -u):$$(id -g) -v "$(CURDIR):/work" -w /work $(TILEMAKER_IMAGE) \
		--input /work/$(PBF) --output /work/$@ \
		--config /work/tiles/contours.json --process /work/tiles/contours.lua \
		--bbox $(BBOX) --store /work/data/tmp
	rm -rf data/tmp

# Terrain for hillshading (and later GPX elevations): the region cut out of Mapterhorn's
# planet archive, z0-12 Terrarium WebP, 512 px tiles (~13 m cells in Slovenia, ARSO lidar).
# Range requests only (~50), ~140 MB.
dem: $(DEM)
$(DEM):
	mkdir -p data/out
	pmtiles extract $(MAPTERHORN) $@ --bbox=$(BBOX) --maxzoom=12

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
$(STYLE): style/build-style.ts $(wildcard style/src/*.ts) $(wildcard style/elevate-res/*.svg)
	cd style && node build-style.ts ../$(STYLE) ../$(SPRITE_SRC)

# ---- GitHub Pages data: the tiles, generated style assets and place index go on a GitHub Release, which
# .github/workflows/pages.yml downloads at build time (needs the gh CLI, logged in).
RELEASE_TAG ?= site-data
release: assets $(PLACES) $(MAP) $(CONTOURS) $(DEM)
	mkdir -p data/release
	tar -czf data/release/web-assets.tar.gz -C $(PUBLIC) style.json glyphs sprites places.json
	gh release view $(RELEASE_TAG) >/dev/null 2>&1 || gh release create $(RELEASE_TAG) --title "Site data" --notes "Tiles and generated style assets for the GitHub Pages build (make release)."
	gh release upload $(RELEASE_TAG) --clobber $(MAP) $(CONTOURS) $(DEM) data/release/web-assets.tar.gz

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
check-route: assets places $(MAP) $(CONTOURS) $(DEM)
	cd web && node scripts/check-route.ts

# Renders the test views (web/scripts/views.json) into data/compare/ and writes a
# side-by-side sheet, difference images and scores against the images in data/ref/.
compare: assets $(MAP) $(CONTOURS) $(DEM)
	cd web && node scripts/compare.ts

# Private Elevate reference: `make ref-server` (foreground; downloads mapsforgesrv, the
# Elevate theme and the OpenAndroMaps Slovenia map into data/ on first run, ~1.2 GB),
# then `make ref` in another terminal renders data/ref/<view>-z<zoom>.png from it.
ref-server:
	scripts/elevate-server.sh

ref:
	cd web && node scripts/render-ref.ts

clean-tiles:
	rm -f $(MAP)
