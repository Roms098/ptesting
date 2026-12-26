#!/bin/bash
# film.sh <scene> <seed> <seconds> <out folder>: draws a fight in parts side by side, then makes a gif and an mp4
cd "$(dirname "$0")"; s=$1 seed=$2 T=$3 O=$4 X=${5:-}; F=$O/$s; rm -rf "$F"; mkdir -p "$F"; N=$((T*20)); P=$(nproc); STEP=$(( (N+P-1)/P ))
for ((i=0;i<P;i++)); do a=$((i*STEP)); b=$((a+STEP)); ((b>N)) && b=$N; node shot.js "duel.html?s=$s&seed=$seed&from=$a$X&secs=$(awk "BEGIN{print $b/20}")" "$F" & done; wait
ffmpeg -v error -y -framerate 20 -i "$F/f%04d.png" -vf scale=iw*3:-2:flags=neighbor -c:v libx264 -crf 17 -pix_fmt yuv420p "$O/$s.mp4"
ffmpeg -v error -y -framerate 20 -i "$F/f%04d.png" -vf "scale=iw*2:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" "$O/$s.gif"
ls "$F" | wc -l; ls -la "$O/$s".*
