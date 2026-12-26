# python3 -I pack.py <bake folder> <pics folder>: puts each person's frames on one sheet, 1024 wide, with a list of where they are.
import sys, json, glob, os
from PIL import Image
src, dst = sys.argv[1:3]; os.makedirs(dst, exist_ok=True); total = 0
for who in sorted({os.path.basename(f).split('.')[0] for f in glob.glob(src + '/*.json')}):
    parts = [(Image.open(f'{src}/{who}.{p}.png').convert('RGBA'), json.load(open(f'{src}/{who}.{p}.json'))) for p in range(4)]
    fr = sorted(((im, m) for im, ms in parts for m in ms), key=lambda q: -q[1][4]); W, x, y, row, pos = 1024, 0, 0, 0, []
    for im, m in fr:
        if x + m[3] > W: x, y, row = 0, y + row + 1, 0
        pos.append((x, y)); x += m[3] + 1; row = max(row, m[4])
    sheet = Image.new('RGBA', (W, y + row)); meta = {}
    for (im, m), (X, Y) in zip(fr, pos):
        sheet.paste(im.crop((m[1], m[2], m[1] + m[3], m[2] + m[4])), (X, Y)); marks = [v for q in m[8] for v in q]
        meta[m[0]] = [X, Y, *m[3:7], *(m[7] or [0, 0, 0, 0]), *marks]
    q = sheet.quantize(72, method=Image.Quantize.FASTOCTREE, dither=0).convert('RGBA'); q.putalpha(sheet.getchannel('A').point(lambda a: 255 if a > 127 else 0))
    f = f'{dst}/{who}.webp'; q.save(f, lossless=True, quality=100, method=6); total += os.path.getsize(f)
    open(f'{dst}/{who}.js', 'w').write(f'PICS.{who}=' + json.dumps(meta, separators=(',', ':')) + ';\n'); print(who, len(fr), sheet.size, os.path.getsize(f) // 1024, 'KB')
print(total // 1024, 'KB')
