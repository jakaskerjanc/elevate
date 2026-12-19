#!/usr/bin/env bash
# Downloads the GURS register of geographical names (REZI, CC BY 4.0) once into data/rezi/:
# rezi.zip, then the unpacked shapefiles and data/rezi/DATE (the inner archive's date, for the
# attribution). Skips the download when data/rezi/rezi.zip exists; delete data/rezi/ to refresh.
# Usage: scripts/get-rezi.sh [out-dir]   (default data/rezi)
set -euo pipefail
cd "$(dirname "$0")/.."
dir=${1:-data/rezi}
out=$dir/rezi.zip
# The server answers curl's default User-Agent with a 407, so send a browser-like one.
ua="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
api=https://ipi.eprostor.gov.si/jgp-service-api
mkdir -p "$dir"
if [ ! -s "$out" ]; then
  # The API answers with a one-time download url.
  url=$(curl -sSf -A "$ua" "$api/display-views/groups/114/composite-products/350/file?filterParam=DRZAVA&filterValue=1" | node -e 'process.stdin.on("data",d=>process.stdout.write(JSON.parse(d).url))')
  curl -sSfL -A "$ua" -o "$out" "$url"
fi
unzip -oq "$out" -d "$dir"
inner=$(find "$dir" -maxdepth 2 -name 'REZI_SLO_*.zip' | head -n1)
[ -n "$inner" ] || { echo "no REZI_SLO_*.zip inside $out" >&2; exit 1; }
unzip -oq "$inner" -d "$dir"
date=$(basename "$inner" | grep -oE '[0-9]{8}' | head -n1)
echo "$date" > "$dir/DATE"
echo "REZI $date in $dir"
