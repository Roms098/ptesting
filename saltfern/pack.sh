#!/usr/bin/env bash
# Collects just the game files into dist/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp index.html style.css num.js isle.js kinds.js sim.js dino.js skin.js ferns.js sun.js air.js spray.js plants.js wood.js view.js sound.js main.js dist/
cp -r pics sound fonts lib dist/
du -sh dist
