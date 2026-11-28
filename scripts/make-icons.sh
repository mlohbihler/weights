#!/usr/bin/env bash
# Regenerates the PNG icons in public/icons from scripts/icon.svg (needs rsvg-convert).
set -euo pipefail
cd "$(dirname "$0")/.."
out=public/icons
for size in 192 512; do
  rsvg-convert -w "$size" -h "$size" scripts/icon.svg -o "$out/icon-$size.png"
done
cp "$out/icon-512.png" "$out/maskable-512.png"
rsvg-convert -w 180 -h 180 scripts/icon.svg -o "$out/apple-touch-icon.png"
# Rounded corners for the browser tab / favicon.
sed 's/rx="0"/rx="112"/' scripts/icon.svg > "$out/favicon.svg"
