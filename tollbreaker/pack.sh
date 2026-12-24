#!/usr/bin/env bash
# Makes tollbreaker-web.zip (for Builda) and dist/single.html (the whole game in one file, for sharing).
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist tollbreaker-web.zip
mkdir -p dist/web
cp index.html style.css engine.js hero.js view.js sound.js main.js dist/web/
cp -r fonts dist/web/
# Builda serves builda-sdk.js itself; only the uploaded copy asks for it.
sed -i 's#</head>#<script src="builda-sdk.js"></script></head>#' dist/web/index.html
(cd dist/web && python3 -m zipfile -c ../../tollbreaker-web.zip ./*)
python3 - <<'P'
import base64, re
rd = lambda f: open(f, encoding='utf8').read()
css = re.sub(r'url\((fonts/[^)]+)\)', lambda m: 'url(data:font/woff2;base64,' + base64.b64encode(open(m[1], 'rb').read()).decode() + ')', rd('style.css'))
html = rd('index.html').replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '</style>')
html = re.sub(r'<script src="([^"]+)"></script>', lambda m: '<script>\n' + rd(m[1]) + '</script>', html)
open('dist/single.html', 'w', encoding='utf8').write(html)
P
if [ -x ../game/.builda-agent/builda ]; then z="$PWD/tollbreaker-web.zip"; (cd ../game && ./.builda-agent/builda bundle-check "$z"); fi
