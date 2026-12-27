#!/usr/bin/env bash
# build.sh <codixel/core/pixel.js> <people folder> <world folder> : makes everything the look page shows
set -e; cd "$(dirname "$0")"; T=$(mktemp -d); node land.js "$1" "$3" $T/art & node pack.js "$1" "$2" $T/people > /dev/null; wait $!; mkdir -p ../look/art ../look/people
python3 -I - $T <<'P'
import glob, os, sys
from PIL import Image
for d in ('art', 'people'):
    for f in glob.glob(f'{sys.argv[1]}/{d}/*.png'): Image.open(f).save(f'../look/{d}/' + os.path.basename(f)[:-3] + 'webp', lossless=True, quality=60, method=4)
P
cp $T/people/people.js ../look/people/; cp ../level.js ../look/; rm -r $T; du -sh ../look
