# python3 -I pack.py <folder with ground.png, things.png>: writes the sample's pictures next to index.html, with Wystan, Hild and two fallen knights from the village.
import sys, json, os
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); S = sys.argv[1]; V = here + '/../../../village/pics/'; P = json.loads(open(V + 'meta.js').read()[len('window.PICS='):-2]); F = json.load(open(S + '/forest.json.json'))
Image.open(S + '/ground.png').convert('RGB').save(here + '/ground.webp', quality=88, method=6); Image.open(S + '/things.png').save(here + '/things.webp', lossless=True, method=6)
keys = [(w, f'{n}_{d}') for w in ('wystan-sword', 'hild', 'levy_spear', 'levy_bow', 'corin', 'oswin') for n in ['g0', 'e0', 'e1'] + [f'g{i}' for i in range(1, 9)] + [f'r{i}' for i in range(8)] for d in range(8)] + [('footman', 'd5_1'), ('knight', 't5_6'), ('captain', 'd5_5')]; im = {w: Image.open(V + w + '.webp').convert('RGBA') for w in {k[0] for k in keys}}
keys.sort(key=lambda k: -P[k[0]][k[1]][3]); sheet = Image.new('RGBA', (1024, 3400)); x = y = row = 0; M = {}
for w, k in keys:
    m = P[w][k]
    if x + m[2] > 1024: x, y, row = 0, y + row + 1, 0
    sheet.paste(im[w].crop((m[0], m[1], m[0] + m[2], m[1] + m[3])), (x, y)); M[f'{w.split("-")[0]}.{k}'] = [x, y, m[2], m[3], m[4], m[5]]; x += m[2] + 1; row = max(row, m[3])
sheet.crop((0, 0, 1024, y + row)).save(here + '/people.webp', lossless=True, method=6); F['people'] = M; json.dump(F, open(here + '/forest.json', 'w'), separators=(',', ':')); print({n: os.path.getsize(f'{here}/{n}') // 1024 for n in ('ground.webp', 'things.webp', 'people.webp', 'forest.json')}, len(F['put']))
