#!/usr/bin/env bash
# Makes onestar-web.zip for upload, and dist/one-file.html, the same game in a single page.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist onestar-web.zip; mkdir dist
cp index.html style.css three.min.js sim.js models.js portrait.js sprites.js crowd.js view.js sound.js main.js dist/; cp -r fonts dist/; mkdir dist/art; cp art/world.js dist/art/
(cd dist && python3 -m zipfile -c ../onestar-web.zip ./*)
python3 - <<'PY'
import re, base64
h = open('index.html').read(); css = re.sub(r'url\((fonts/[^)]+)\)', lambda m: 'url(data:font/woff2;base64,' + base64.b64encode(open(m[1], 'rb').read()).decode() + ')', open('style.css').read())
h = h.replace('<link rel="stylesheet" href="style.css">', '<style>' + css + '</style>').replace('<script src="builda-sdk.js"></script>', '')
h = re.sub(r'<script src="([^"]+)"></script>', lambda m: '<script>' + open(m[1]).read().replace('</script', '<\\/script') + '</script>', h)
open('dist/one-file.html', 'w').write(h)
PY
# Builda's own check, borrowed from the other game's folder.
if [ -x ../game/.builda-agent/builda ]; then (cd ../game && ./.builda-agent/builda bundle-check ../onestar/onestar-web.zip); fi
