#!/usr/bin/env bash
# build.sh <codixel/core/pixel.js> : draws all pictures of the pixel road
set -e; cd "$(dirname "$0")"; T=$(mktemp -d); node land.js "$1" $T/art & node folk.js "$1" $T/people; wait $!; mkdir -p ../art/pics ../people
python3 -I - $T <<'P'
import glob, os, sys
from PIL import Image
for d, o in (('art', '../pics'), ('people', '../people')):
    os.makedirs(o, exist_ok=True)
    for f in glob.glob(f'{sys.argv[1]}/{d}/*.png'): Image.open(f).save(o + '/' + os.path.basename(f)[:-3] + 'webp', lossless=True, quality=100, method=6)
P
cp $T/people/people.js ../people/; cp ../../level.js ..; rm -r $T; rmdir ../art/pics 2>/dev/null; du -shc ../pics ../people
