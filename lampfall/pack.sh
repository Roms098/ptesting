#!/usr/bin/env bash
# Collects just the game files into dist/ and zips them for upload.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist lampfall-web.zip
mkdir dist
cp index.html style.css body.js cave.js world.js lore.js sprites.js draw.js sound.js main.js dist/
cp -r fonts dist/
(cd dist && python3 -m zipfile -c ../lampfall-web.zip ./*)
# Builda's checker only runs from the project it was installed in.
if [ -x ../game/.builda-agent/builda ]; then zip="$PWD/lampfall-web.zip"; (cd ../game && ./.builda-agent/builda bundle-check "$zip"); fi
