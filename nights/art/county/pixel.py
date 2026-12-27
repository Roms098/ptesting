# python3 -I pixel.py <folder> : the render in few colours, and all small pictures on one sheet
import sys, json, numpy as np
from PIL import Image
d = sys.argv[1]; J = json.load(open(f'{d}/county.json')); a = np.asarray(Image.open(f'{d}/county.png').convert('RGB')).astype(float) / 255
def grade(a): # late, cold and dark: less colour, blue in the shadows, red flags and windows keep theirs
    keep = np.clip((a.max(-1, keepdims=True) - a.min(-1, keepdims=True) * 2.2 - .42) * 6, 0, 1) * (a.max(-1, keepdims=True) > .6); g = a.mean(-1, keepdims=True); b = g + (a - g) * .74; b = b ** .98 * [.96, .95, .97]; b = b + (b - .34) * .16; b = b + np.clip(.34 - g, 0, 1) * [-.05, .0, .13]; return (np.clip(b * (1 - keep) + a * keep, 0, 1) * 255).astype('uint8')
big = Image.fromarray(grade(a)); P = big.quantize(80, method=Image.Quantize.MEDIANCUT, kmeans=3).getpalette()[:240]
P += sum(([int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in 'b3272b 7d1c22 3f63a8 2b467c ffc35a f08a34 5a2f30 8a4a44'.split()), []); pal = Image.new('P', (1, 1)); pal.putpalette((P * 4)[:768]); q = lambda im: im.quantize(palette=pal, dither=0).convert('RGB')
im = q(big); b = np.asarray(im).copy()
# single stray pixels go
def lone(b):
    n = np.zeros(b.shape[:2], int)
    for y, x in ((0, 1), (0, -1), (1, 0), (-1, 0)): n += (np.abs(b.astype(int) - np.roll(b, (y, x), (0, 1))).sum(-1) < 40)
    m = np.sort(np.stack([np.roll(b, s, (0, 1)) for s in ((0, 1), (0, -1), (1, 0), (-1, 0))]).astype(int), 0)[1:3].mean(0).astype('uint8'); bright = b.max(-1) > 200; return np.where(((n == 0) & ~bright)[..., None], m, b)
b = np.asarray(q(Image.fromarray(lone(b)))); Image.fromarray(b).save('county.webp', lossless=True, method=6)
w = np.asarray(Image.open(f'{d}/water.png').convert('L')) > 128; Image.fromarray(np.dstack([np.full(w.shape, 255, 'uint8')] * 3 + [w.astype('uint8') * 255])).save('water.webp', lossless=True, method=6)
W = max(c[2] for c in J['crop'].values()) * 8; H = sum(c[3] for c in J['crop'].values()); s = Image.new('RGB', (W, H)); y = 0; J['turn'] = {}
for n, c in J['crop'].items():
    for i in range(8): p = q(Image.fromarray(grade(np.asarray(Image.open(f'{d}/{n}{i}.png').convert('RGB')).astype(float) / 255))); s.paste(p, (i * c[2], y))
    J['turn'][n] = [*c, y]; y += c[3]
# the people of the game, a third of their size
M = open('../../pics/meta.js').read(); M = json.loads(M[len('window.PICS='):M.index(';\nwindow.MAPS')]); WHO = ['wystan-sword', 'levy_spear', 'levy_bow', 'goblin', 'raider']; cw, ch = 30, 30; m = Image.new('RGBA', (cw * 32, ch * len(WHO)))
for r, who in enumerate(WHO):
    sh = Image.open(f'../../pics/{who}.webp').convert('RGBA')
    for d_ in range(8):
        for f in range(4):
            c = M[who][f'g{1 + f * 2}_{d_}']; t = Image.new('RGBA', (cw * 3, ch * 3)); t.paste(sh.crop((c[0], c[1], c[0] + c[2], c[1] + c[3])), (cw * 3 // 2 - c[4], ch * 3 - 9 - c[5])); z = np.asarray(t.convert('RGBa').resize((cw, ch), Image.Resampling.BOX).convert('RGBA')).copy(); z[..., 3] = (z[..., 3] > 95) * 255; z[..., :3] = np.clip(z[..., :3] * 1.25 + 8, 0, 255); m.paste(Image.fromarray(z), ((d_ * 4 + f) * cw, r * ch))
m.quantize(96).save('men.webp', lossless=True, method=6)
s.save('turn.webp', lossless=True, method=6); del J['crop']; open('county.js', 'w').write('window.LAND=' + json.dumps(J, separators=(',', ':')) + ';\n'); im = Image.open('county.webp'); im.resize((im.width * 2, im.height * 2), 0).save(f'{d}/v.png')
