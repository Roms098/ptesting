#!/usr/bin/env bash
# Collects just the game files into dist/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp index.html style.css folk.js kin.js realm.js raid.js county.js fight.js battle.js town.js land.js rooms.js village.js moves.js icons.js draw.js view.js sound.js main.js dist/
cp -r pics sound fonts dist/
