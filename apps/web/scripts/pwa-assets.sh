#!/usr/bin/env bash
# Builds the home-screen icons and the iOS launch screens in public/pwa/ from
# the Nova mark (the same blue square with an N as public/favicon.svg).
# Needs rsvg-convert (macOS: brew install librsvg). Run from anywhere:
#   apps/web/scripts/pwa-assets.sh
# The PNGs are committed; rerun only when the mark or the colours change.
set -euo pipefail

out="$(cd "$(dirname "$0")/.." && pwd)/public/pwa"
mkdir -p "$out"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

signal="#1F5BD8"          # palettes.light.signal
paper_light="#F5F7F8"     # palettes.light.paper
paper_dark="#10171E"      # palettes.dark.paper

# The N from favicon.svg, drawn in a 32-unit box (it spans x 9..23, y 9..23).
n_path="M9 23V9h3.4l7.2 9.2V9H23v14h-3.4l-7.2-9.2V23z"

# icon <file> <px> <corner radius in 32-unit box>
icon() {
  cat > "$tmp/icon.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="$3" fill="$signal"/><path fill="#fff" d="$n_path"/></svg>
SVG
  rsvg-convert -w "$2" -h "$2" "$tmp/icon.svg" -o "$out/$1"
}

# Rounded icons for launchers that show the file as is.
icon icon-192.png 192 6
icon icon-512.png 512 6
# Full-bleed: Android masks it to its own shape, iOS rounds the corners itself.
# The N stays inside the 80 % safe zone (it covers the middle 44 %).
icon icon-maskable-512.png 512 0
icon apple-touch-icon.png 180 0

# splash <file> <width px> <height px> <dpr> <background>
# The mark is 96 pt wide in the middle of the screen, like the in-page splash.
splash() {
  local w=$2 h=$3 s=$(( 96 * $4 ))
  local x=$(( (w - s) / 2 )) y=$(( (h - s) / 2 ))
  cat > "$tmp/splash.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" width="$w" height="$h" viewBox="0 0 $w $h"><rect width="$w" height="$h" fill="$5"/><svg x="$x" y="$y" width="$s" height="$s" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="$signal"/><path fill="#fff" d="$n_path"/></svg></svg>
SVG
  rsvg-convert "$tmp/splash.svg" -o "$out/$1"
}

# iPhone portrait screens: CSS width, CSS height, device pixel ratio.
# Keep in sync with the apple-touch-startup-image links in index.html.
while read -r cw ch dpr; do
  w=$(( cw * dpr )) h=$(( ch * dpr ))
  splash "splash-${w}x${h}-light.png" "$w" "$h" "$dpr" "$paper_light"
  splash "splash-${w}x${h}-dark.png" "$w" "$h" "$dpr" "$paper_dark"
done <<SIZES
440 956 3
402 874 3
430 932 3
393 852 3
428 926 3
390 844 3
375 812 3
414 896 3
414 896 2
375 667 2
360 780 3
SIZES

echo "PWA assets written to $out"
