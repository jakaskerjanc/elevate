#!/usr/bin/env bash
# Downloads the Noto Sans TTFs (SIL OFL 1.1) the style's glyphs are built from into data/fonts/.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$root/data/fonts"
cd "$root/data/fonts"
base=https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/hinted/ttf
for style in Regular Bold Italic; do
  [ -f "NotoSans-$style.ttf" ] || curl --proto '=https' -sSfL -o "NotoSans-$style.ttf" "$base/NotoSans-$style.ttf"
done
echo "fonts ready in data/fonts/"
