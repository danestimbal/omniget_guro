#!/usr/bin/env bash
# Renders art/guroai/compose.mjs (icons drawn from the Guro_Ai cutout) into the
# app's WebP files. Needs ffmpeg and a Chromium browser in $BROWSER.
set -euo pipefail
cd "$(dirname "$0")/.."
BROWSER="${BROWSER:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
work="${WORK:-$(pwd -W 2>/dev/null || pwd)/art/guroai/.out}"
mkdir -p "$work"
node art/guroai/compose.mjs > "$work/cells.txt" 2> "$work/size.txt"
base="file:///$( (pwd -W 2>/dev/null || pwd) | sed 's/ /%20/g')/art/guroai"
shot() {
  "$BROWSER" --headless --disable-gpu --user-data-dir="$work/profile-$1" --allow-file-access-from-files \
    --hide-scrollbars --default-background-color=00000000 --window-size="$2" \
    --screenshot="$work/$1.png" "$base/$1.html" >/dev/null 2>&1
}
shot compose "$(tr -d '\r\n' < "$work/size.txt")" & shot hero 996,689 & wait
sleep 2
webp() { ffmpeg -v error -y -i "$1" -vf "$2,format=rgba" -c:v libwebp -lossless 1 -frames:v 1 "$3"; }
while read -r name x y; do
  y=${y%$'\r'}
  if [[ $name == music/* ]]; then
    webp "$work/compose.png" "crop=512:512:$x:$y" "static/$name.webp" &
  else
    for size in 32 64 128; do
      webp "$work/compose.png" "crop=512:512:$x:$y,scale=$size:$size:flags=lanczos" "static/$name-$size.webp" &
    done
  fi
  while (( $(jobs -rp | wc -l) > 8 )); do wait -n || true; done
done < "$work/cells.txt"
webp "$work/hero.png" "null" static/telegram/hero.webp &
wait
