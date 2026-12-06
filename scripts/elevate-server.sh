#!/usr/bin/env bash
# Private reference renderer: serves Elevate-styled tiles of the OpenAndroMaps Slovenia map
# on http://127.0.0.1:8486/{z}/{x}/{y}.png?task=elevate, for `make ref` / `make compare`.
# Everything lives in gitignored data/. Elevate (CC BY-NC-SA / CC BY-ND) and the OAM map are
# used only to render local reference images; nothing from them is copied into the style.
# Requires Java 11+.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
d="$root/data"
mkdir -p "$d/tools" "$d/elevate" "$d/oam" "$d/elevate-srv/tasks"

[ -f "$d/tools/mapsforgesrv.jar" ] || curl -sSfL -o "$d/tools/mapsforgesrv.jar" \
  https://github.com/telemaxx/mapsforgesrv/releases/download/v0.31.0.0/mapsforgesrv-fatjar.jar
if ! [ -f "$d/elevate/Elevate.xml" ]; then
  curl -sSfL -o "$d/elevate/Elevate.zip" https://www.openandromaps.org/wp-content/users/tobias/Elevate.zip
  (cd "$d/elevate" && unzip -o -q Elevate.zip)
fi
if ! [ -f "$d/oam/Slovenia_oam.osm.map" ]; then
  curl -sSfL -o "$d/oam/Slovenia.zip" https://ftp.gwdg.de/pub/misc/openstreetmap/openandromaps/mapsV5/europe/Slovenia.zip
  (cd "$d/oam" && unzip -o -q Slovenia.zip)
fi

cat > "$d/elevate-srv/server.properties" <<PROPS
host=127.0.0.1
port=8486
PROPS
# No hillshading: our style has none until M2.
cat > "$d/elevate-srv/tasks/elevate.properties" <<PROPS
mapfiles=$d/oam/Slovenia_oam.osm.map
themefile=$d/elevate/Elevate.xml
style=elv-hiking
PROPS

exec java -jar "$d/tools/mapsforgesrv.jar" -c "$d/elevate-srv"
