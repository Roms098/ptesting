#!/usr/bin/env bash
# Collects just the game files into dist/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp index.html style.css folk.js fight.js battle.js town.js draw.js sound.js main.js dist/
cp -r pics sound fonts dist/
