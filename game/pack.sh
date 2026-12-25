#!/usr/bin/env bash
# Collects just the game files into dist/ and zips them for upload.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist dreadlings-web.zip
mkdir dist
cp index.html style.css fonts.css three.min.js engine.js rules.js bank.js online.js mail.js lesson.js art.js ink.js lore.js lang.js sound.js scene.js home.js main.js dist/
cp -r fonts dist/
mkdir -p dist/vendor/builda-online/client-sdk/h5/dist
cp -r vendor/cysj-logic dist/vendor/
cp vendor/builda-online/client-sdk/h5/dist/*.js dist/vendor/builda-online/client-sdk/h5/dist/
(cd dist && python3 -m zipfile -c ../dreadlings-web.zip ./*)
if [ -x .builda-agent/builda ]; then ./.builda-agent/builda bundle-check dreadlings-web.zip; fi
