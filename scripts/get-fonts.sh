#!/usr/bin/env bash
# Downloads the Liberation fonts (SIL OFL 1.1) the style's glyphs are built from into data/fonts/.
# Liberation Sans is what Mapsforge draws Elevate's labels with on Linux, so labels match it.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/data/fonts"
cd "$root/data/fonts"
version=2.1.5
want=(LiberationSans-Regular LiberationSans-Bold LiberationSans-Italic LiberationSans-BoldItalic LiberationSerif-Regular LiberationSerif-Bold LiberationSerif-Italic LiberationSerif-BoldItalic)
missing=0
for f in "${want[@]}"; do [ -f "$f.ttf" ] || missing=1; done
if [ "$missing" = 1 ]; then
  curl --proto '=https' -sSfL \
    "https://github.com/liberationfonts/liberation-fonts/files/7261482/liberation-fonts-ttf-$version.tar.gz" |
    tar -xz --strip-components=1 $(printf "liberation-fonts-ttf-$version/%s.ttf " "${want[@]}")
fi
rm -f NotoSans-*.ttf
echo "fonts ready in data/fonts/"
