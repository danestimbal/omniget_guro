#!/usr/bin/env bash
# Renders art/guroai/sprites.mjs into the World sheet and the pet strip.
# Needs ffmpeg and a Chromium browser in $BROWSER.
set -euo pipefail
cd "$(dirname "$0")/.."
BROWSER="${BROWSER:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
work="$(pwd -W 2>/dev/null || pwd)/art/guroai/.out"
mkdir -p "$work"
node art/guroai/sprites.mjs "$work"
render() {
  "$BROWSER" --headless --disable-gpu --user-data-dir="$work/profile-$1" --hide-scrollbars \
    --default-background-color=00000000 --window-size="$2" --screenshot="$work/$1.png" \
    "file:///${work// /%20}/$1.html" >/dev/null 2>&1
  sleep 2
  ffmpeg -v error -y -i "$work/$1.png" -vf "scale=$3:flags=area" -frames:v 1 -update 1 "$4"
}
render atlas 4096,4096 1024:1024 static/world/omni/omni-0.png
render strip 4992,256 1248:64 static/omni/poses/omni-strip.png
