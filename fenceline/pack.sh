#!/usr/bin/env bash
# Collects just the game files into dist/ and zips them for upload.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist fenceline-web.zip
mkdir dist
cp index.html style.css three.min.js map.js sim.js models.js scene.js sound.js main.js dist/
cp command.html command.css cmd-map.js cmd-heavy.js cmd-talk.js cmd-voice.js cmd-ride.js cmd-wounds.js cmd-call.js cmd-smoke.js cmd-trees.js cmd-lands.js cmd.js cmd-models.js cmd-house.js cmd-scene.js cmd-main.js dist/
cp -r fonts dist/
(cd dist && python3 -m zipfile -c ../fenceline-web.zip ./*)
# Builda's checker only runs from the project it was installed in.
if [ -x ../game/.builda-agent/builda ]; then zip="$PWD/fenceline-web.zip"; (cd ../game && ./.builda-agent/builda bundle-check "$zip"); fi
