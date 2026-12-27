#!/usr/bin/env bash
# Collects just the game files into dist/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist; mkdir dist
cp index.html style.css data.js sim.js sound.js main.js view.js parts.js bodies.js dist/
cp -r lib fonts sound dist/
du -sh dist
