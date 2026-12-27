import sys, glob, re
from PIL import Image
d, who = sys.argv[1:3]; n = {}
for f in glob.glob(f'{d}/{who}/*.png'): a, i = re.match(r'.*/([a-z]+\d?)(\d+)\.png', f).groups() if not re.match(r'.*/cut', f) else re.match(r'.*/(cut\d)(\d+)\.png', f).groups(); n.setdefault(a, []).append((int(i), f))
im = Image.open(next(iter(n.values()))[0][1]); w, h = im.width // 3, im.height // 3; C = max(len(v) for v in n.values()); o = Image.new('RGB', (w * C, h * len(n)), '#2a3038')
for r, (a, v) in enumerate(sorted(n.items())):
    for i, f in v: t = Image.open(f).convert('RGBa').resize((w, h), Image.Resampling.BOX).convert('RGBA'); o.paste(t, (i * w, r * h), t)
o = o.resize((o.width * 2 if o.width < 900 else int(o.width * 1.5), o.height * 2 if o.width < 900 else int(o.height * 1.5)), 0); o.save(f'{d}/{who}.png'); print(o.size, list(sorted(n)))
