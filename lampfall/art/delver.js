// The delver: a grown explorer with messy dark hair, a yellow scarf, a blue jacket and a pack. Origin = the ground between the feet, facing right.
const { P } = require('./giants.js');
const W = 60, H = 52, OX = -30, OY = -44, TAU = Math.PI * 2, cap = P.cap, ell = P.ell;
const buf = () => { const b = new P.Buf(W, H); b.ox = OX; b.oy = OY; return b; };
const skin = P.hueRamp(6, { hue: 22, sat: .5, light: [.42, .84], shift: 8 }), hair = P.hueRamp(5, { hue: 14, sat: .38, light: [.09, .4], shift: 25 }), denim = P.hueRamp(7, { hue: 208, sat: .42, light: [.13, .66], shift: 30 }), slate = P.hueRamp(6, { hue: 255, sat: .14, light: [.12, .5], shift: 30 }), hide = P.hueRamp(7, { hue: 24, sat: .42, light: [.1, .56], shift: 30 }), wool = P.hueRamp(6, { hue: 44, sat: .68, light: [.24, .74], shift: 25 });
const INK = '#0b0c13';
function part(dst, prims, cols, o = {}) { const b = buf(); P.solid(b, prims, cols, { ambient: .3, cut: .05, ...o }); if (o.after) o.after(b); dst.sprite(o.raw ? b : P.selout(b, cols[1], INK), OX - (o.raw ? 0 : 1), OY - (o.raw ? 0 : 1)); }
const inside = (pts, x, y) => { let r = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
function flat(dst, pts, cols, val) { const b = buf(); for (let y = OY; y < OY + H; y++) for (let x = OX; x < OX + W; x++) if (inside(pts, x + .5, y + .5)) b.pset(x, y, cols[P.band(val(x, y), cols.length, x, y, .3)]); dst.sprite(P.selout(b, cols[1], INK), OX - 1, OY - 1); }
const step = (ph, stride, lift, duty) => { ph = ((ph % 1) + 1) % 1; if (ph < duty) return [stride * (.5 - ph / duty), 0]; const u = (ph - duty) / (1 - duty); return [stride * (-.5 + P.ease.sine(u)), -Math.sin(u * Math.PI) * lift]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ik = (...a) => { const q = P.ik(...a); return Array.isArray(q) ? q : [q.x, q.y]; };

// q: hip, lean (how far the chest is ahead of the hip), feet and hands, wave, fly (scarf and hair in the wind), coat, shut (eyes)
function delver(q) {
  const b = buf(), at = {}, hip = q.hip, ch = [hip[0] + q.lean, hip[1] - (q.rise ?? 7)], head = [ch[0] + 1 + (q.hx || 0), ch[1] - 6.6 + (q.hy || 0)], cloth = q.coat ? hide : denim, wv = q.wave || 0;
  const len = Math.hypot(ch[0] - hip[0], ch[1] - hip[1]), d = [(ch[0] - hip[0]) / len, (ch[1] - hip[1]) / len], n = [d[1], -d[0]], on = (u, v) => [hip[0] + d[0] * u + n[0] * v, hip[1] + d[1] * u + n[1] * v]; // u up the spine, v out of the back
  const leg = (foot, s, back) => { const h = [hip[0] + (back ? .7 : -.5), hip[1] + .4], heel = [foot[0] - .6, foot[1] - 2.4], k = ik(...h, ...heel, 5.4, 5.2, 1), o = { dark: back ? .55 : 1 }, tip = q.toe || 0; part(b, [cap(...h, ...k, 2.4, 1.9), cap(...k, ...heel, 1.8, 1.5)], slate, o); part(b, [cap(...mid(k, heel), ...heel, 1.8, 1.7), cap(heel[0], heel[1] + 1, foot[0] + 2 - tip, foot[1] - 1.1, 1.4, 1.2)], hide, o); at['thigh' + s] = mid(h, k); at['shin' + s] = mid(k, heel); at['foot' + s] = [foot[0], foot[1] - 1]; };
  const arm = (hand, s, back) => { const h = [ch[0] + (back ? 1.2 : -.4), ch[1] + .4], e = ik(...h, ...hand, 4.4, 4.4, -1), o = { dark: back ? .55 : 1.08 }; part(b, [cap(...h, ...e, 1.9, 1.6), cap(...e, ...hand, 1.5, 1.2)], cloth, o); part(b, [ell(...hand, 1.4, 1.4)], back ? skin.slice(0, 4) : skin, { ...o, raw: 1 }); at['upArm' + s] = mid(h, e); at['foreArm' + s] = mid(e, hand); at['hand' + s] = hand; };
  arm(q.handF, 'L', 1); leg(q.footF, 'L', 1);
  // Pack with a rolled blanket on top
  part(b, [cap(...on(1.6, 4), ...on(5.6, 4), 2.6, 2.4)], hide); part(b, [cap(...on(8.6, 3.2), ...on(8.6, 5), 1.5, 1.5)], wool.slice(0, 5));
  leg(q.footN, 'R', 0);
  part(b, [cap(...hip, ...ch, 2.7, 3)], cloth);
  if (q.coat) part(b, [cap(hip[0] - .6, hip[1] + 2.6, ...ch, 3.6, 3.1)], hide, { after: s => { for (let i = 0; i < 3; i++) s.pset(...on(i * 2.4, -2), wool[4]); } });
  else { const w0 = on(0, 2.4), w1 = on(0, -2.4); b.line(...w0, ...w1, hide[2]); b.pset(...w1, wool[4]); }
  b.line(...on(7, -1.6), ...on(3, 2), hide[5]);
  // Scarf end, then the head
  const sc = [ch[0] - 1.6, ch[1] - 2.4]; flat(b, [[sc[0], sc[1] - 1.2], [sc[0] - 4.5, sc[1] - .4 - wv - q.fly * 2], [sc[0] - 8, sc[1] + 1.8 + wv - q.fly * 5], [sc[0] - 7, sc[1] + 3.8 + wv - q.fly * 5], [sc[0] - 4, sc[1] + 2.2 - wv - q.fly * 2], [sc[0], sc[1] + 1.6]], wool, (x, y) => .75 + (x - sc[0]) * .035);
  const [hx, hy] = head.map(Math.round), up = q.shut ? 1 : 0;
  part(b, [ell(hx + .4, hy, 3.9, 4.2), cap(hx + .6, hy + 2, hx + 1.6, hy + 2.4, 2, 1.8)], skin, { ambient: .75, after: s => { s.pset(hx + 4, hy + 1, skin[4]); s.pset(hx + 3, hy + 3, skin[0]); s.pset(hx + 2, hy + 3, skin[1]); s.pset(hx - 1, hy + 1, skin[2]); s.pset(hx - 1, hy, skin[3]); } });
  const f = q.fly * 1.4 + wv * .3; flat(b, [[hx + 4.6, hy - 1.4], [hx + 2.6, hy - 2.2], [hx + 2, hy - .8], [hx + .4, hy - 2], [hx - .6, hy - .4], [hx - 2, hy - .2], [hx - 1.8, hy + 2.8], [hx - 3.4, hy + 3.4], [hx - 5.4 - f, hy + 2.6 - f], [hx - 4.4, hy + .8], [hx - 6.2 - f, hy - .4 - f], [hx - 4.6, hy - 2], [hx - 5.4 - f * .6, hy - 4.2 - f * .5], [hx - 2.6, hy - 4.6], [hx - 1.6, hy - 6.4 - f * .3], [hx + .6, hy - 5.2], [hx + 3, hy - 5.8], [hx + 3.4, hy - 4.2], [hx + 5, hy - 3.6]], hair, (x, y) => .82 - (y - hy + 5) * .07 + (x - hx) * .03);
  const ex = hx + 2, ey = hy - 1 + up;
  if (q.shut) b.rect(ex, ey + 1, ex + 2, ey + 2, hair[0]); else { b.pset(ex, ey, '#f4f1ea'); b.pset(ex, ey + 1, '#f4f1ea'); b.pset(ex + 1, ey, INK); b.pset(ex + 1, ey + 1, '#2f5a6e'); }
  part(b, [cap(ch[0] - 1.8, ch[1] - 2.7, ch[0] + 2.2, ch[1] - 2.2, 1.6, 1.5)], wool);
  arm(q.handN, 'R', 0);
  Object.assign(at, { eye: [ex, ey], head: [hx, hy], belly: on(2.4, -.5), chest: on(6, -.5), back: on(3, 5.5) });
  return { buf: b, at };
}
const S = i => Math.sin(i * TAU);
const base = { hip: [0, -12], lean: .5, fly: 0, footN: [-1.6, 0], footF: [2.4, 0], handN: [6, -13], handF: [2.6, -11] };
const mk = (n, f) => Array.from({ length: n }, (_, i) => ({ ...base, ...f(i / n) }));
const seq = {
  stand: mk(4, t => ({ hip: [0, -12 + Math.round(S(t)) * .5], wave: S(t), handN: [6, -13 + S(t) * .4] })),
  walk: mk(8, t => { const a = step(t, 9, 2.6, .6), c = step(t + .5, 9, 2.6, .6); return { hip: [0, -11.8 - Math.abs(S(t)) * .7], lean: 1.2, footN: a, footF: [c[0] + .6, c[1]], handN: [6.6, -13 + S(t * 2) * .5], handF: [1.6 - S(t) * 4, -11.4], wave: S(t), fly: .3 }; }),
  run: mk(8, t => { const a = step(t, 17, 6, .4), c = step(t + .5, 17, 6, .4); return { hip: [0, -11.2 - Math.abs(S(t + .1)) * 1.6], lean: 3, hy: .4, hx: .6, footN: a, footF: [c[0] + .6, c[1]], handN: [8.4, -14 + S(t * 2) * .8], handF: [3 - S(t) * 5.5, -13 - Math.max(0, S(t)) * 2], wave: S(t * 2), fly: .9 }; }),
  air: [{ ...base, hip: [0, -12.5], lean: 1.6, footN: [-4, -2.5], footF: [4, -5], handN: [7, -17], handF: [4.5, -16], fly: .1 }, { ...base, hip: [0, -12], lean: .8, footN: [-2, -1], footF: [4, -3], handN: [6.5, -21], handF: [-5, -21], fly: 1.6 }],
  climb: mk(4, t => ({ hip: [-1.5, -11], lean: 1, footN: [2.8, -2 + S(t) * 2.4], footF: [3.2, -2 - S(t) * 2.4], handN: [4.6, -23 + S(t) * 2.8], handF: [4.6, -23 - S(t) * 2.8], hx: -.4, wave: S(t) })),
  treat: mk(2, t => ({ hip: [-2, -6], lean: 2, footN: [1.6, 0], footF: [4.6, 0], hy: .8, hx: .6, handN: [5, -6 + t * 2], handF: [6, -5 - t], wave: t })),
};
const all = Object.values(seq).flat();
// Knocked out: flat on the belly
const lying = coat => delver({ ...base, hip: [-4, -3], lean: 8, rise: .6, hx: 3.6, hy: 5.8, footN: [-14.5, 0], footF: [-12.5, 0], handN: [10, -1], handF: [12, -1.4], toe: 3, shut: 1, coat }).buf;
// The lamp in the hand: off, dim, bright
function lamp(k) { const b = new P.Buf(9, 11), G = [['#2c2d36', '#3a3b46', '#2c2d36'], ['#a8541c', '#ffa63c', '#c9701f'], ['#ffb347', '#fff6d0', '#ffd873']][k]; b.rect(1, 1, 8, 11, INK); b.rect(3, 0, 6, 2, INK); b.rect(4, 0, 5, 1, '#8b93a0'); b.rect(2, 2, 7, 3, '#8b93a0'); b.rect(3, 2, 6, 3, '#b4bcc6'); b.rect(2, 9, 7, 10, '#6d7580'); b.rect(2, 3, 7, 9, G[0]); b.rect(3, 4, 6, 8, G[2]); b.rect(4, 4, 5, 8, G[1]); b.pset(2, 3, '#e6edf5'); return b; }
module.exports = { part, flat, buf, INK, delver, seq, all, lying, lamp, W, H, OX, OY };
