#!/usr/bin/env bash
# Contour lines for the region from the Mapterhorn terrain tiles: reads the z12 Terrarium WebP
# tiles covering BBOX (512 px, ~13 m cells in Slovenia; cached in data/dem/mapterhorn-cache/),
# decodes them to elevation and writes data/dem/contours-{500,50,10}.shp (10 m contours split
# by interval, attribute ele, WGS84).
# GDAL runs in Docker (ghcr.io/osgeo/gdal). Terrain: Mapterhorn (https://mapterhorn.com);
# Slovenia from ARSO lidar DMR (CC BY 4.0), elsewhere mostly Copernicus GLO-30 (© DLR e.V.
# 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the
# European Union and ESA).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
source "$root/region.env"
d="$root/data/dem"
mkdir -p "$d"
IFS=, read -r west south east north <<<"$BBOX"

# GDAL's TMS client fetches the tiles (at most 4 at a time) and caches them.
cat >"$d/mapterhorn.xml" <<'EOF'
<GDAL_WMS>
  <Service name="TMS"><ServerUrl>https://tiles.mapterhorn.com/${z}/${x}/${y}.webp</ServerUrl></Service>
  <DataWindow>
    <UpperLeftX>-20037508.34</UpperLeftX><UpperLeftY>20037508.34</UpperLeftY>
    <LowerRightX>20037508.34</LowerRightX><LowerRightY>-20037508.34</LowerRightY>
    <TileLevel>12</TileLevel><TileCountX>1</TileCountX><TileCountY>1</TileCountY><YOrigin>top</YOrigin>
  </DataWindow>
  <Projection>EPSG:3857</Projection>
  <BlockSizeX>512</BlockSizeX><BlockSizeY>512</BlockSizeY>
  <BandsCount>3</BandsCount><DataType>Byte</DataType>
  <MaxConnections>4</MaxConnections>
  <Cache><Path>/d/mapterhorn-cache</Path></Cache>
</GDAL_WMS>
EOF

gdal() { docker run --rm --user "$(id -u):$(id -g)" -v "$d:/d" -w /d ghcr.io/osgeo/gdal:alpine-small-latest "$@"; }
gdal gdal_translate -q -projwin_srs EPSG:4326 -projwin "$west" "$north" "$east" "$south" \
  -co COMPRESS=DEFLATE -co TILED=YES mapterhorn.xml terrarium.tif
# Terrarium: elevation = R·256 + G + B/256 − 32768 metres.
gdal gdal raster calc -q --overwrite -i A=terrarium.tif --calc "A[1]*256 + A[2] + A[3]/256 - 32768" \
  --flatten --ot Float32 --co COMPRESS=DEFLATE --co TILED=YES -o dem.tif
rm -f "$d"/contours.{shp,shx,dbf,prj,cpg}
gdal gdal_contour -q -i 10 -a ele -f "ESRI Shapefile" dem.tif contours.shp
# Split by interval and reproject to WGS84: tiles/contours.json gives each its own minimum zoom.
# (tilemaker's per-feature _minzoom from attribute_function leaks into the whole layer's
# minzoom, so it can't be used.)
split() { gdal ogr2ogr -overwrite -t_srs EPSG:4326 -sql "SELECT CAST(ele AS integer) AS ele FROM contours WHERE $2" "contours-$1.shp" contours.shp; }
split 500 "CAST(ele AS integer) % 500 = 0"
split 50 "CAST(ele AS integer) % 50 = 0 AND CAST(ele AS integer) % 500 <> 0"
split 10 "CAST(ele AS integer) % 50 <> 0"
echo "contours: $d/contours-{500,50,10}.shp"
