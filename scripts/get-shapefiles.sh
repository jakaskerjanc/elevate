#!/usr/bin/env bash
# Downloads the shapefiles tilemaker's OpenMapTiles config reads (ocean, urban areas,
# glaciers, ice shelves) into data/shp/. Adapted from tilemaker's get-coastline.sh and
# get-landcover.sh. Idempotent: existing zips are reused.
set -euo pipefail

# Downloads to <file>.part and renames it only when complete, so an interrupted download is
# fetched again on the next run instead of being reused as a broken zip.
fetch() { # fetch <file> <url>...
  local out="$1" url; shift
  for url in "$@"; do
    curl --proto '=https' -sSfL -o "$out.part" "$url" && { mv "$out.part" "$out"; return; }
  done
  rm -f "$out.part"
  return 1
}

root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/data/shp/coastline" "$root/data/shp/landcover"

cd "$root/data/shp/coastline"
if ! [ -f water_polygons.shp ]; then
  if ! [ -f water-polygons-split-4326.zip ]; then
    fetch water-polygons-split-4326.zip \
      https://osmdata.openstreetmap.de/download/water-polygons-split-4326.zip \
      https://www.osmdata.org/download/water-polygons-split-4326.zip
  fi
  unzip -o -j -q water-polygons-split-4326.zip
fi

cd "$root/data/shp/landcover"
for item in physical/ne_10m_antarctic_ice_shelves_polys cultural/ne_10m_urban_areas physical/ne_10m_glaciated_areas; do
  name="${item#*/}"
  [ -f "$name/$name.shp" ] && continue
  [ -f "$name.zip" ] || fetch "$name.zip" "https://naciscdn.org/naturalearth/10m/$item.zip"
  mkdir -p "$name"
  unzip -o -q "$name.zip" -d "$name"
done
echo "shapefiles ready in data/shp/"
