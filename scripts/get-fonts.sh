#!/usr/bin/env bash
# Downloads the Liberation fonts (SIL OFL 1.1) the style's glyphs are built from into data/fonts/.
# Liberation Sans is what Mapsforge draws Elevate's labels with on Linux, so labels match it.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/data/fonts"
cd "$root/data/fonts"
version=2.1.5
want=(LiberationSans-Regular LiberationSans-Bold LiberationSans-Italic LiberationSans-BoldItalic LiberationSerif-Italic LiberationSerif-BoldItalic)
missing=0
for f in "${want[@]}"; do [ -f "$f.ttf" ] || missing=1; done
if [ "$missing" = 1 ]; then
  curl --proto '=https' -sSfL \
    "https://github.com/liberationfonts/liberation-fonts/files/7261482/liberation-fonts-ttf-$version.tar.gz" |
    tar -xz --strip-components=1 $(printf "liberation-fonts-ttf-$version/%s.ttf " "${want[@]}")
fi

# The PZS-style map's lettering: Crimson Text (a Minion-like serif) and PT Sans / PT Sans Narrow (a
# Myriad-like humanist sans), both SIL OFL 1.1, from the Google Fonts repository. Saved under the
# file names the style's font stacks use.
gf=https://raw.githubusercontent.com/google/fonts/main/ofl
pzs_fonts=(
  "crimsontext/CrimsonText-Regular.ttf CrimsonText-Regular.ttf"
  "crimsontext/CrimsonText-Italic.ttf CrimsonText-Italic.ttf"
  "crimsontext/CrimsonText-Bold.ttf CrimsonText-Bold.ttf"
  "crimsontext/CrimsonText-BoldItalic.ttf CrimsonText-BoldItalic.ttf"
  "ptsans/PT_Sans-Web-Regular.ttf PTSans-Regular.ttf"
  "ptsans/PT_Sans-Web-Italic.ttf PTSans-Italic.ttf"
  "ptsans/PT_Sans-Web-Bold.ttf PTSans-Bold.ttf"
  "ptsans/PT_Sans-Web-BoldItalic.ttf PTSans-BoldItalic.ttf"
  "ptsansnarrow/PT_Sans-Narrow-Web-Bold.ttf PTSansNarrow-Bold.ttf"
)
for entry in "${pzs_fonts[@]}"; do
  read -r src dst <<<"$entry"
  [ -f "$dst" ] || curl --proto '=https' -sSfL -o "$dst" "$gf/$src"
done

rm -f NotoSans-*.ttf
echo "fonts ready in data/fonts/"
