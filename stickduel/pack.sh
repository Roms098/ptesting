#!/usr/bin/env bash
# Collects just the game files into dist/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist; mkdir dist
cp index.html style.css moves.js sim.js pose.js view.js sound.js main.js dist/
cp -r lib fonts sound dist/
du -sh dist
