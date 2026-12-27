# python3 -I pack.py <folder with map0.png, map1.png> : takes only what this game shows from the village's painted people, and writes ../pics and ../sound.
import sys, json, os, shutil
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); V = here + '/../../village/'; out = here + '/../pics/'; os.makedirs(out, exist_ok=True); os.makedirs(here + '/../sound', exist_ok=True)
P = json.loads(open(V + 'pics/meta.js').read()[len('window.PICS='):-2]); num = lambda a, n: [a + str(i) for i in range(n)]
FIGHT = num('w', 4) + num('h', 5) + num('b', 4); BODY = ['g0', 'e0', 'e1', 'hurt', 'hurth'] + num('r', 8) + num('g', 9); FALL = num('d', 6) + num('t', 6); LEAP = ['lh', 'l0', 'l1', 'l2', 'l3', 'k2']; YIELD = ['yh', 'y0', 'y1']
WANT = {'wystan-sword': BODY + FIGHT + FALL + ['parry', 'parryh', 'dash', 'k1', 'c0', 'c1'], 'wystan-bow': ['g0'] + FIGHT, 'goblin': BODY + FIGHT + FALL, 'gobbow': BODY + FIGHT + FALL, 'orclord': BODY + FIGHT + FALL + LEAP, 'captain': BODY + FIGHT + FALL + LEAP,
        'raider': BODY + FIGHT + FALL + YIELD, 'doorman': BODY + FIGHT + FALL + YIELD + ['block', 'blockh'], 'hild': BODY + FIGHT + FALL + ['c0', 'c1'], 'corin': BODY + FIGHT + FALL + ['c0', 'c1'], 'levy_spear': BODY + FIGHT + FALL + ['c0', 'c1'], 'levy_bow': BODY + FIGHT + FALL + ['c0', 'c1'], 'oswin': BODY + FIGHT + FALL + ['block', 'blockh', 'c0', 'c1']}
def pack(job):
    who, frames = job
    im = Image.open(V + f'pics/{who}.webp').convert('RGBA'); keys = sorted({f'{f}_{d}' for f in frames for d in range(8) if f'{f}_{d}' in P[who]}, key=lambda k: (-P[who][k][3], k)); W, x, y, row, pos = 1024, 0, 0, 0, []
    for k in keys:
        m = P[who][k]
        if x + m[2] > W: x, y, row = 0, y + row + 1, 0
        pos.append((k, m, x, y)); x += m[2] + 1; row = max(row, m[3])
    s = Image.new('RGBA', (W, y + row)); meta = {}
    for k, m, X, Y in pos: s.paste(im.crop((m[0], m[1], m[0] + m[2], m[1] + m[3])), (X, Y)); meta[k] = [X, Y, *m[2:10]]
    s.save(out + who + '.webp', lossless=True, quality=100, method=6); size = os.path.getsize(out + who + '.webp'); print(who, len(keys), s.size, size // 1024, 'KB')
    return who, meta
# the biggest pictures first, one on each core
from multiprocessing import Pool
with Pool(4) as pool: done = dict(pool.imap_unordered(pack, sorted(WANT.items(), key=lambda j: -len(j[1]))))
meta = {who: done[who] for who in WANT}
f = P['land']['flame']; Image.open(V + 'pics/land.webp').convert('RGBA').crop((f[0], f[1], f[0] + 208, f[1] + f[3])).save(out + 'flame.webp', lossless=True)
maps = []
for i in (0, 1): Image.open(f'{sys.argv[1]}/map{i}.png').convert('RGB').save(out + f'map{i}.webp', quality=88, method=6); maps.append(json.load(open(f'{sys.argv[1]}/map{i}.json.json'))); print('map', i, os.path.getsize(out + f'map{i}.webp') // 1024, 'KB')
for n in ('wystan', 'hild', 'captain'): Image.open(V + f'art/dark/story/{n}-face.png').convert('RGB').save(out + f'face-{n}.webp', lossless=True, method=6)
open(out + 'meta.js', 'w').write('window.PICS=' + json.dumps(meta, separators=(',', ':')) + ';\nwindow.MAPS=' + json.dumps(maps, separators=(',', ':')) + ';\n')
for n in 'steel shield pain cheer chime night battle flesh swing bow wave horn roar goblin'.split(): shutil.copy(V + f'sound/{n}.mp3', here + '/../sound/')
print(sum(os.path.getsize(out + n) for n in os.listdir(out)) // 1024, 'KB of pictures')
