#!/usr/bin/env bash
# Collects just the game files into dist/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp index.html style.css moves.js data.js sim.js sound.js view.js main.js dist/
cp -r pics sound fonts dist/
