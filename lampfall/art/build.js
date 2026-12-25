// Draws every sprite and writes ../sprites.js. Needs the Codixel skill: git clone https://github.com/mankidev/codixel ~/.claude/skills/codixel
// Run: node art/build.js
const fs = require('fs'), path = require('path'), G = require('./giants.js'), D = require('./delver.js'), M = require('./trader.js'), P = G.P;
const url = b => 'data:image/png;base64,' + Buffer.from(P.png(b)).toString('base64');
function sheet(frames, ox, oy, cols) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; const W = frames[0].w, H = frames[0].h;
  for (const f of frames) for (let i = 0; i < f.px.length; i++) if (f.px[i] >>> 24) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x0 === 0 || y0 === 0 || x1 === W - 1 || y1 === H - 1) throw new Error('A sprite touches the edge of its frame: ' + [x0, y0, x1, y1]);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = new P.Buf(w * cols, h * Math.ceil(frames.length / cols));
  frames.forEach((f, n) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.px[(Math.floor(n / cols) * h + y) * out.w + (n % cols) * w + x] = f.px[(y + y0) * W + x + x0]; });
  return { buf: out, w, h, cols, ox: x0 + ox, oy: y0 + oy, crop: [x0, y0] };
}
const starts = seq => { let n = 0; return Object.fromEntries(Object.entries(seq).map(([k, a]) => { const r = [n, a.length]; n += a.length; return [k, r]; })); };
const giants = G.GIANTS.map((g, n) => {
  const states = Object.values(g.seq).flat(), frames = states.map(s => { const b = g.draw(s); if (s.angry) { const m = new Map(Object.entries(G.RED).map(([a, c]) => [P.col(a), P.col(c)])); for (let i = 0; i < b.px.length; i++) b.px[i] = m.get(b.px[i]) || b.px[i]; } return b; });
  const lit = new Set(G.LIT[n].flatMap(c => [P.col(c), G.RED[c] ? P.col(G.RED[c]) : P.col(c)])), s = sheet(frames, G.OX, G.OY, 8), glow = new P.Buf(s.buf.w, s.buf.h);
  s.buf.px.forEach((c, i) => { if (lit.has(c)) glow.px[i] = c; });
  return { img: url(s.buf), glow: url(glow), w: s.w, h: s.h, cols: 8, ox: s.ox, oy: s.oy, stride: g.stride, charge: g.chargeStride || 0, seq: starts(g.seq) };
});
const r1 = v => Math.round(v * 10) / 10, sets = [false, true].map(coat => { const f = D.all.map(q => D.delver({ ...q, coat })); return { f: [...f.map(q => q.buf), D.lying(coat)], at: f.map(q => Object.fromEntries(Object.entries(q.at).map(([k, v]) => [k, v.map(r1)]))) }; });
const both = sheet([...sets[0].f, ...sets[1].f], D.OX, D.OY, 10), lamps = [0, 1, 2].map(D.lamp), lb = new P.Buf(27, 11); lamps.forEach((l, i) => lb.sprite(l, i * 9, 0));
const delver = { img: url(both.buf), lamp: url(lb), w: both.w, h: both.h, cols: 10, ox: both.ox, oy: both.oy, n: sets[0].f.length, seq: { ...starts(D.seq), out: [D.all.length, 1] }, at: sets[0].at };
const ts = sheet(M.frames, D.OX, D.OY, 3), trader = { img: url(ts.buf), w: ts.w, h: ts.h, cols: 3, ox: ts.ox, oy: ts.oy };
fs.writeFileSync(path.join(__dirname, '../sprites.js'), '// Made by art/build.js. Do not edit by hand.\nwindow.Sprites = ' + JSON.stringify({ giants, delver, trader }) + ';\n');
console.log('sprites.js', Math.round(fs.statSync(path.join(__dirname, '../sprites.js')).size / 1024) + ' KB');
if (process.argv[2]) { // a contact sheet to look at
  const it = [...sets[0].f.map((b, i) => ({ buf: b, label: 'D' + i })), { buf: sets[1].f[0], label: 'COAT' }, { buf: sets[1].f[8], label: 'COAT' }, { buf: lb, label: 'LAMP' }, ...M.frames.map(b => ({ buf: b, label: 'PYM' }))]; P.save(P.sheet(it, { cols: 8, scale: 4 }), path.join(process.argv[2], 'delver.png'));
  P.save(P.sheet(G.GIANTS.flatMap((g, n) => { const pick = { 0: ['stand', 'blow', 'sleep', 'rise'], 1: ['stand', 'blow'], 2: ['stand', 'blow', 'charge'], 3: ['blow', 'standHalf', 'standShut'], 4: ['walk', 'blow'] }[n]; return pick.flatMap(k => (k === 'blow' ? [0, 1] : k === 'charge' ? [0, 3] : [0]).map(i => ({ buf: g.draw(g.seq[k][i]), label: k + i }))); }), { cols: 5, scale: 2 }), path.join(process.argv[2], 'poses.png'));
}
