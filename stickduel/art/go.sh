#!/usr/bin/env bash
# art/go.sh <folder> '<query>' ... : scenes side by side on one sheet
set -e; cd "$(dirname "$0")/.."; d=$1; shift; mkdir -p "$d"; a=(); i=0; for q in "$@"; do a+=("$d/$i.png" "$q"); i=$((i+1)); done; node art/scene.js "${a[@]}"; python3 - "$d" $i <<'P'
import sys; from PIL import Image
d,n=sys.argv[1],int(sys.argv[2]); a=[Image.open(f'{d}/{i}.png') for i in range(n)]; o=Image.new('RGB',(a[0].width*n,a[0].height)); [o.paste(x,(i*x.width,0)) for i,x in enumerate(a)]; o.resize((o.width//2,o.height//2)).save(f'{d}/all.png')
P
