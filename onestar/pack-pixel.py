"""Puts the pixel art sample into one page: python3 pack-pixel.py"""
import base64, os, re
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('dist', exist_ok=True)
h = open('pixel/index.html').read()
h = re.sub(r'url\(\.\./(fonts/[^)]+)\)', lambda m: 'url(data:font/woff2;base64,' + base64.b64encode(open(m[1], 'rb').read()).decode() + ')', h)
h = re.sub(r'<script src="([^"]+)"></script>', lambda m: '<script>' + open(os.path.join('pixel', m[1])).read() + '</script>', h)
open('dist/pixel.html', 'w').write(h)
