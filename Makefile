# Build pipeline. See PLAN.md §5.
# Requires: docker, curl, unzip, pmtiles (go-pmtiles), node/npm,
#           spreet and build_pbf_glyphs (cargo install spreet build_pbf_glyphs).
include region.env
export

TILEMAKER_IMAGE ?= ghcr.io/systemed/tilemaker:master
PBF  := data/$(REGION).osm.pbf
SHP  := data/shp/coastline/water_polygons.shp
MAP  := data/out/map.pmtiles

PUBLIC  := web/public
FONTS   := $(addprefix data/fonts/NotoSans-,Regular.ttf Bold.ttf Italic.ttf)
GLYPHS  := $(PUBLIC)/glyphs/.built
ICONS   := $(wildcard style/icons/*.svg)
SPRITES := $(PUBLIC)/sprites/sprite.json $(PUBLIC)/sprites/sprite@2x.json
STYLE   := $(PUBLIC)/style.json

.PHONY: all pbf shp tiles show install web-install style-install assets glyphs sprites style dev compare clean-tiles

all: tiles assets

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

show: $(MAP)
	pmtiles show $(MAP)

# ---- style assets (all generated into web/public, gitignored)
assets: glyphs sprites style

$(FONTS):
	scripts/get-fonts.sh

# Font stacks are named after the TTF file names: NotoSans-Regular, NotoSans-Bold, NotoSans-Italic.
glyphs: $(GLYPHS)
$(GLYPHS): $(FONTS)
	mkdir -p $(PUBLIC)/glyphs
	build_pbf_glyphs data/fonts $(PUBLIC)/glyphs
	touch $@

sprites: $(SPRITES)
$(SPRITES) &: $(ICONS)
	mkdir -p $(PUBLIC)/sprites
	spreet --sdf --minify-index-file style/icons $(PUBLIC)/sprites/sprite
	spreet --sdf --minify-index-file --retina style/icons $(PUBLIC)/sprites/sprite@2x

style: $(STYLE)
$(STYLE): style/build-style.ts $(wildcard style/src/*.ts)
	cd style && node build-style.ts ../$(STYLE)

# ---- app
install: web-install style-install
web-install:
	cd web && npm ci
style-install:
	cd style && npm ci

dev: assets
	cd web && npm run dev

# Renders the test views (web/scripts/views.json) into data/compare/ and writes a
# side-by-side sheet against any reference images in data/ref/.
compare: assets $(MAP)
	cd web && node scripts/compare.ts

clean-tiles:
	rm -f $(MAP)
