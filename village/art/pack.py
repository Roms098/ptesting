# python3 -I pack.py <bake folder> <pics folder> [land folder] [rooms folder]: puts each person's frames on one sheet, 1024 wide, with a list of where they are.
import sys, json, glob, os
from PIL import Image
src, dst = sys.argv[1:3]; os.makedirs(dst, exist_ok=True); total = 0; every = json.loads(open(f'{dst}/meta.js').read()[len('window.PICS='):-2]) if os.path.exists(f'{dst}/meta.js') else {}
for who in sorted({os.path.basename(f).split('.')[0] for f in glob.glob(src + '/*.json')} if src != '-' else []):  # '-': only the land
    parts = [(Image.open(f'{src}/{who}.{p}.png').convert('RGBA'), json.load(open(f'{src}/{who}.{p}.json'))) for p in range(4)]
    fr = sorted(((im, m) for im, ms in parts for m in ms), key=lambda q: -q[1][4]); W, x, y, row, pos = 1024, 0, 0, 0, []
    for im, m in fr:
        if x + m[3] > W: x, y, row = 0, y + row + 1, 0
        pos.append((x, y)); x += m[3] + 1; row = max(row, m[4])
    sheet = Image.new('RGBA', (W, y + row)); meta = {}
    for (im, m), (X, Y) in zip(fr, pos):
        sheet.paste(im.crop((m[1], m[2], m[1] + m[3], m[2] + m[4])), (X, Y)); marks = [v for q in m[8] for v in q]
        meta[m[0]] = [X, Y, *m[3:7], *(m[7] or [0, 0, 0, 0]), *marks]
    q = sheet.quantize(240 if who == 'ride' else 72, method=Image.Quantize.FASTOCTREE, dither=0).convert('RGBA'); q.putalpha(sheet.getchannel('A').point(lambda a: 255 if a > 127 else 0))
    f = f'{dst}/{who}.webp'; q.save(f, lossless=True, quality=100, method=6); total += os.path.getsize(f)
    every[who] = meta; print(who, len(fr), sheet.size, os.path.getsize(f) // 1024, 'KB')
def calm(im, dim=1):  # real leaves are duller and darker than drawn ones
    im = im.copy(); q = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = q[x, y]
            if a and g > b * 1.25 and g > r * .9: m = r * .3 + g * .59 + b * .11; q[x, y] = tuple(round((m + (c - m) * .62) * k * dim) for c, k in ((r, .84), (g, .76), (b, .74))) + (a,)
    if dim < 1:  # the white bark too, or it glows
        for y in range(im.height):
            for x in range(im.width):
                r, g, b, a = q[x, y]
                if a and r > 95 and b > r * .72: q[x, y] = (round(r * .66), round(g * .63), round(b * .6), a)
    return im
if len(sys.argv) > 3 and sys.argv[3] != '-':  # the land: one ground, and one sheet with everything that stands on it
    L = sys.argv[3]; M = json.load(open(L + '/meta.json')); [Image.open(f'{L}/{n}.png').convert('RGB').save(f'{dst}/{n}.webp', lossless=True, method=6) for n in ('map', 'grass', 'soil')]  # map.png comes from map.html
    ims = [(n, Image.open(f'{L}/{n}.png').convert('RGBA'), M[n]) for n in M] + [(n + '_lit', Image.open(f'{L}/{n}_lit.png').convert('RGBA'), M[n]) for n in M if os.path.exists(f'{L}/{n}_lit.png')]
    ims.sort(key=lambda q: -q[1].height); x = y = row = 0; land = {}; sheet = Image.new('RGBA', (1024, 5200))
    for n, im, m in ims:
        b = im.getbbox(); im = im.crop(b)
        if x + im.width > 1024: x, y, row = 0, y + row + 1, 0
        if n in ('tree5', 'tree9', 'birch'): im = calm(im, .7 if n == 'birch' else 1)
        sheet.paste(im, (x, y)); land[n] = [x, y, im.width, im.height, m[2] - b[0], m[3] - b[1]] if n != 'flame' else [x, y, 26, im.height, m[2], m[3] - b[1], b[0]]; x += im.width + 1; row = max(row, im.height)
    sheet.crop((0, 0, 1024, y + row)).save(dst + '/land.webp', lossless=True, method=6); every['land'] = land
    for n in ('map', 'land', 'grass', 'soil'): total += os.path.getsize(f'{dst}/{n}.webp')
if len(sys.argv) > 4:  # the rooms: one sheet, and where the fires burn. '-' as the land folder leaves the land alone
    L = sys.argv[4]; M = json.load(open(L + '/meta.json')); ims = []; rooms = {n: v for n, v in M.items() if n.endswith('.fires')}
    for n in M:
        if n in rooms: continue
        im = Image.open(f'{L}/{n}.png').convert('RGBA'); b = im.getbbox(); ims.append((n, im.crop(b), M[n][2] - b[0], M[n][3] - b[1]))
    ims.sort(key=lambda q: -q[1].height); x = y = row = 0; sheet = Image.new('RGBA', (1024, 3000))
    for n, im, ax, ay in ims:
        if x + im.width > 1024: x, y, row = 0, y + row + 1, 0
        sheet.paste(im, (x, y)); rooms[n] = [x, y, im.width, im.height, ax, ay]; x += im.width + 1; row = max(row, im.height)
    sheet = sheet.crop((0, 0, 1024, y + row)); q = sheet.quantize(200, method=Image.Quantize.FASTOCTREE, dither=0).convert('RGBA'); q.putalpha(sheet.getchannel('A')); q.save(dst + '/rooms.webp', lossless=True, quality=100, method=6); every['rooms'] = rooms; total += os.path.getsize(dst + '/rooms.webp'); print('rooms', sheet.size, os.path.getsize(dst + '/rooms.webp') // 1024, 'KB')
open(f'{dst}/meta.js', 'w').write('window.PICS=' + json.dumps(every, separators=(',', ':')) + ';\n'); print(total // 1024, 'KB', os.path.getsize(f'{dst}/meta.js') // 1024, 'KB of places')
