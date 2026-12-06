#!/usr/bin/env bash
# Downloads the shapefiles tilemaker's OpenMapTiles config reads (ocean, urban areas,
# glaciers, ice shelves) into data/shp/. Adapted from tilemaker's get-coastline.sh and
# get-landcover.sh. Idempotent: existing zips are reused.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/data/shp/coastline" "$root/data/shp/landcover"

cd "$root/data/shp/coastline"
if ! [ -f water_polygons.shp ]; then
  if ! [ -f water-polygons-split-4326.zip ]; then
    curl --proto '=https' -sSfLO https://osmdata.openstreetmap.de/download/water-polygons-split-4326.zip \
      || curl --proto '=https' -sSfLO https://www.osmdata.org/download/water-polygons-split-4326.zip
  fi
  unzip -o -j -q water-polygons-split-4326.zip
fi

cd "$root/data/shp/landcover"
for item in physical/ne_10m_antarctic_ice_shelves_polys cultural/ne_10m_urban_areas physical/ne_10m_glaciated_areas; do
  name="${item#*/}"
  [ -f "$name/$name.shp" ] && continue
  [ -f "$name.zip" ] || curl --proto '=https' -sSfLO "https://naciscdn.org/naturalearth/10m/$item.zip"
  mkdir -p "$name"
  unzip -o -q "$name.zip" -d "$name"
done
echo "shapefiles ready in data/shp/"
