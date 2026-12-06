# Build pipeline. See PLAN.md §5. Requires: docker, curl, unzip, pmtiles (go-pmtiles), node/npm.
include region.env
export

TILEMAKER_IMAGE ?= ghcr.io/systemed/tilemaker:master
PBF  := data/$(REGION).osm.pbf
SHP  := data/shp/coastline/water_polygons.shp
MAP  := data/out/map.pmtiles

.PHONY: all pbf shp tiles show web-install dev clean-tiles

all: tiles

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

web-install:
	cd web && npm ci

dev:
	cd web && npm run dev

clean-tiles:
	rm -f $(MAP)
