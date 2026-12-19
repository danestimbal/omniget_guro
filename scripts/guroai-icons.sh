#!/usr/bin/env bash
# Cuts the Guro_Ai art in art/guroai/<set>/*.png out of its flat background
# (a "-m" before .png means magenta, otherwise green) and writes the 32/64/128
# WebP files the app loads. Usage: bash scripts/guroai-icons.sh [set...]
set -euo pipefail
cd "$(dirname "$0")/.."
for set in "${@:-menu}"; do
  for src in art/guroai/"$set"/*.png; do
    name=$(basename "$src" .png)
    key="colorkey=0x00FF00:0.30:0.08,despill=green"
    if [[ $name == *-m ]]; then
      name=${name%-m}
      key="colorkey=0xFF00FF:0.30:0.08,format=rgba,geq=r='r(X,Y)':b='b(X,Y)':a='alpha(X,Y)':g='if(gt(r(X,Y)-g(X,Y),30)*gt(b(X,Y)-g(X,Y),30),(r(X,Y)+b(X,Y))*0.47,g(X,Y))'"
    fi
    for size in 32 64 128; do
      ffmpeg -v error -y -i "$src" -vf "$key,format=rgba,scale=$size:$size:flags=lanczos" \
        -c:v libwebp -lossless 1 -frames:v 1 "static/icons/$set/$name-$size.webp"
    done
  done
done
