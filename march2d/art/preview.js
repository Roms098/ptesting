// node preview.js <codixel/core/pixel.js> <people folder> <world folder> <out folder> : turns the Blender pictures into pixel art with codixel and puts people into the world
const [, , core, PEOPLE, WORLD, OUT] = process.argv, P = require(core), fs = require('fs'), LEVEL = require('../level.js'), PX = 42; fs.mkdirSync(OUT, { recursive: true });
const half = (b, n) => P.resize(b, Math.round(b.w / n), Math.round(b.h / n)), memo = {};
function person(who, names) { // every picture of one person with the same colours
  const M = JSON.parse(fs.readFileSync(`${PEOPLE}/${who}/meta.json`)), raw = names.map(n => half(P.load(`${PEOPLE}/${who}/${n}.png`), 3)), all = new P.Buf(M.w, M.h * raw.length); raw.forEach((b, i) => all.px.set(b.px, i * M.w * M.h));
  const pal = P.quantize(all, 30).palette, out = {}; raw.forEach((b, i) => { const q = P.cleanup(P.quantize(b, 30, { palette: pal, dither: true }).buf, { tol: 18 }); const o = P.outline(q, '#0b0a10'); o.foot = M.foot; o.meta = M; out[names[i]] = o; }); return out;
}
const put = (b, s, x, y, flip) => { const ox = Math.round(x - s.w / 2), oy = Math.round(y - s.h + s.foot + 1); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const c = s.px[j * s.w + (flip ? s.w - 1 - i : i)]; if (c >>> 24) b.pset(ox + i, oy + j, c); } };
const over = (b, s, x, y, haze, col) => { const h = P.unpack ? P.unpack(P.col(col || '#000')) : 0; for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const c = s.px[j * s.w + i]; if (!(c >>> 24)) continue; b.pset(x + i, y + j, haze ? P.mix(c, P.col(col), typeof haze === 'function' ? haze(j / s.h) : haze) : c); } };
const land = i => memo[i] || (memo[i] = (() => { const b = half(P.load(`${WORLD}/land${i}.png`), 2), q = P.cleanup(P.quantize(b, 72, { dither: true }).buf, { tol: 14 }); return q; })()), far = i => memo['f' + i] || (memo['f' + i] = P.quantize(P.load(`${WORLD}/far${i}.png`), 14).buf);
const SKY = { wood: { sky: ['#141a2b', '#1f2a40', '#33415a', '#51607a', '#7c8797'], haze: '#4d5c74', glow: '#7c8797' }, town: { sky: ['#17131f', '#33202c', '#602c2c', '#9b4a2c', '#d98240'], haze: '#6b3c35', glow: '#d98240' }, keep: { sky: ['#15121d', '#2b1c29', '#4d2730', '#7b3a35', '#a95c40'], haze: '#4c2c35', glow: '#a95c40' } };
function scene(kind, x0, w, h, t = 0, yTop = 9.2) { // left edge in metres, size in art pixels
  const b = new P.Buf(w, h), K = SKY[kind], C = Math.round(x0 * PX), y = m => Math.round((yTop - m) * PX); // y of a height in metres
  P.sky(b, { cols: K.sky, y0: 0, y1: y(.8) }); const mx = Math.round(w * .74), my = Math.round(h * .2); if (kind === 'wood') for (let j = -17; j <= 17; j++) for (let i = -17; i <= 17; i++) if (i * i + j * j < 280) b.pset(mx + i, my + j, P.col((i * i + j * j > 200 ? '#b9c1c6' : P.fbm(i * .16 + 9, j * .16) > .56 ? '#aab3ba' : '#d5d9d4')));
  P.clouds(b, { t, T: 60, base: Math.round(h * .46), h: Math.round(h * .3), cols: [K.sky[0], K.sky[1], K.sky[2], K.sky[3]], seed: kind.length + 3, amount: .55, haze: .25, hazeCol: K.sky[2] });
  for (const [i, k, z, d] of [[0, .12, .62, .5], [1, .4, .42, .1]]) { const f = far(i), s = Math.round(C * k) % f.w; for (const o of [-s, f.w - s]) over(b, f, o, y(13) + Math.round(d * PX), v => Math.min(.96, z + Math.max(0, v - .45) * 1.0), K.haze); }
  P.mist(b, { x: 0, y: y(2.6), w, h: y(-.6) - y(2.6), t, T: 60, col: K.glow, strength: .5 });
  for (let i = Math.floor(x0 / 24); i <= Math.floor((x0 + w / PX) / 24); i++) if (fs.existsSync(`${WORLD}/land${i}.png`)) over(b, land(i), i * 24 * PX - C, y(13)); b.at = (m, up) => [m * PX - C, y(up)]; b.xy = [C, y]; return b;
}
function fires(b, x0, n = 40) { for (const [fx, fy, s] of LEVEL.fires) { const [x, y] = b.at(fx, fy); if (x < -40 || x > b.w + 40) continue; const f = new P.Flame({ height: 34 * s, width: 13 * s, speed: 2, rough: 1, swayAmp: 5, bits: .3, cols: ['#4a0f08', '#8f2a0e', '#d2571a', '#f59a35', '#ffdf8f'] }); for (let t = n; t < n + 1; t++) f.draw(b, Math.round(x), Math.round(y + 3), t); } }
module.exports = { P, person, put, scene, fires, PX, LEVEL, OUT, half };
if (require.main === module) {
  const cast = { hero: ['idle0', 'cut35', 'run2'], spear: ['idle0', 'wall0', 'hit4'], bow: ['idle0', 'hit4'], raider: ['idle0', 'hit3', 'block0'], rbow: ['hit4'], goblin: ['idle0', 'hit3', 'run3'], orc: ['idle0', 'hit4'], captain: ['idle0', 'hit4'] }, S = {}; for (const k in cast) S[k] = person(k, cast[k]);
  const shots = { wood: ['wood', 32.4, [['rbow', 'hit4', 38.3, 3.8, 1], ['goblin', 'run3', 40.3, 1, 1], ['goblin', 'hit3', 39.2, 1, 1], ['bow', 'hit4', 34.0, 1], ['spear', 'hit4', 36.0, 1], ['hero', 'cut35', 37.3, 1]]],
    town: ['town', 84.4, [['raider', 'idle0', 95.2, 0, 1], ['raider', 'hit3', 93.6, 0, 1], ['raider', 'block0', 92.8, 0, 1], ['rbow', 'hit4', 92.4, 3.3, 1], ['bow', 'hit4', 87.0, 0], ['bow', 'idle0', 87.9, 0], ['spear', 'wall0', 89.4, 0], ['spear', 'wall0', 90.1, 0], ['spear', 'hit4', 90.9, 0], ['hero', 'run2', 88.7, 0]]],
    keep: ['keep', 171.4, [['captain', 'idle0', 180.2, 1.2, 1], ['orc', 'hit4', 178.2, 1.2, 1], ['raider', 'idle0', 181.8, 1.2, 1], ['spear', 'wall0', 174.6, 1.2], ['spear', 'wall0', 175.3, 1.2], ['hero', 'idle0', 176.3, 1.2]]] };
  for (const n in shots) { const [k, x0, list] = shots[n], b = scene(k, x0, 480, 400, 8, 8.4); for (const [w, a, x, y, f] of list) put(b, S[w][a], ...b.at(x, y), f); fires(b, x0); P.save(b.scaled(3), `${OUT}/${n}.png`); console.log(n, P.colorCount(b).length, 'colours'); }
  P.save(P.sheet(Object.entries(S).flatMap(([k, v]) => Object.entries(v).filter(([n]) => cast[k].indexOf(n) < 2).map(([n, b]) => ({ buf: P.trim(b, 2), label: k.toUpperCase() }))), { cols: 5, scale: 3, gap: 10 }), `${OUT}/people.png`);
}
