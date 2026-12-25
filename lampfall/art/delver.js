// The delver: a small grey creature with torn ears, one big eye you can see, and a pale tail. Origin = the ground between the feet, facing right.
const { P } = require('./giants.js');
const W = 60, H = 52, OX = -30, OY = -44, TAU = Math.PI * 2, cap = P.cap, ell = P.ell;
const buf = () => { const b = new P.Buf(W, H); b.ox = OX; b.oy = OY; return b; };
const fur = P.hueRamp(7, { hue: 235, sat: .13, light: [.11, .74], shift: 45 }), pale = P.hueRamp(6, { hue: 18, sat: .5, light: [.3, .9], shift: 30 }), hide = P.hueRamp(7, { hue: 24, sat: .42, light: [.1, .56], shift: 30 }), wool = P.hueRamp(6, { hue: 44, sat: .68, light: [.24, .74], shift: 25 });
const INK = '#0b0c13';
function part(dst, prims, cols, o = {}) { const b = buf(); P.solid(b, prims, cols, { ambient: .3, cut: .05, ...o }); if (o.after) o.after(b); dst.sprite(o.raw ? b : P.selout(b, cols[1], INK), OX - (o.raw ? 0 : 1), OY - (o.raw ? 0 : 1)); }
const inside = (pts, x, y) => { let r = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
function flat(dst, pts, cols, val) { const b = buf(); for (let y = OY; y < OY + H; y++) for (let x = OX; x < OX + W; x++) if (inside(pts, x + .5, y + .5)) b.pset(x, y, cols[P.band(val(x, y), cols.length, x, y, .3)]); dst.sprite(P.selout(b, cols[1], INK), OX - 1, OY - 1); }
const step = (ph, stride, lift, duty) => { ph = ((ph % 1) + 1) % 1; if (ph < duty) return [stride * (.5 - ph / duty), 0]; const u = (ph - duty) / (1 - duty); return [stride * (-.5 + P.ease.sine(u)), -Math.sin(u * Math.PI) * lift]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ik = (...a) => { const q = P.ik(...a); return Array.isArray(q) ? q : [q.x, q.y]; };

// q: hip, lean (how far the chest is ahead of the hip), feet and hands, ears (0 back, 1 up), tail (its lift), wave, coat, shut
function delver(q) {
  const b = buf(), at = {}, hip = q.hip, ch = [hip[0] + q.lean, hip[1] - (q.rise ?? 7)], head = [ch[0] + 2.5 + (q.hx || 0), ch[1] - 5.5 + (q.hy || 0)], cloth = q.coat ? hide : fur, wv = q.wave || 0;
  // Two bends, like a hare: knee forward, heel back and off the ground
  const leg = (foot, s, back) => { const h = [hip[0] + (back ? .8 : -.6), hip[1] + .5], heel = [foot[0] - 2.6, foot[1] - 3.2], k = ik(...h, ...heel, 5, 4.6, 1), o = { dark: back ? .55 : 1 }; part(b, [cap(...h, ...k, 2.9, 2)], fur, o); part(b, [cap(...k, ...heel, 1.8, 1.2), cap(...heel, foot[0] - .5, foot[1] - 1, 1.2, 1.1)], fur, o); part(b, [cap(foot[0] - .8, foot[1] - 1.1, foot[0] + 1.8, foot[1] - .9, 1.15, 1)], back ? pale.slice(0, 4) : pale, { ...o, raw: 1 }); at['thigh' + s] = mid(h, k); at['shin' + s] = mid(k, heel); at['foot' + s] = [foot[0], foot[1] - 1]; };
  const arm = (hand, s, back) => { const h = [ch[0] + (back ? 1.4 : -.4), ch[1] + .6], e = ik(...h, ...hand, 4.2, 4.2, -1), o = { dark: back ? .55 : 1.05 }; part(b, [cap(...h, ...e, 1.9, 1.5), cap(...e, ...hand, 1.4, 1.1)], cloth, o); part(b, [ell(...hand, 1.5, 1.4)], back ? pale.slice(0, 4) : pale, { ...o, raw: 1 }); at['upArm' + s] = mid(h, e); at['foreArm' + s] = mid(e, hand); at['hand' + s] = hand; };
  const ear = (back) => { const r = [head[0] - (back ? .2 : 2), head[1] - 2.6], a = Math.PI * (1.13 + q.ears * .22) + (back ? .2 : 0) + wv * .05, l = back ? 11 : 12.5, d = [Math.cos(a), Math.sin(a)], n = [-d[1], d[0]], p = (u, v) => [r[0] + d[0] * l * u + n[0] * v, r[1] + d[1] * l * u + n[1] * v]; flat(b, [p(-.1, 1.8), p(-.1, -1.8), p(.35, -2.9), p(.55, -1.7), p(.68, -2.3), p(1, -.4), p(.8, .4), p(.86, 1.5), p(.55, 1), p(.3, 2.2)], back ? fur.slice(0, 4) : fur, (x, y) => { const v = (x + .5 - r[0]) * n[0] + (y + .5 - r[1]) * n[1], u = (x + .5 - r[0]) * d[0] + (y + .5 - r[1]) * d[1]; return .72 + v * -.12 - u * .012; }); if (!back) for (let u = .2; u < .7; u += .08) b.pset(...p(u, -.2), pale[1]); };
  // Tail: thick, then a torn pale brush
  const t0 = [hip[0] - 2, hip[1] - .5], t1 = [t0[0] - 5, t0[1] + 1.5 - q.tail * .4], t2 = [t0[0] - 9.5, t0[1] - 1 - q.tail + wv]; part(b, [cap(...t0, ...t1, 2.4, 2.6), cap(...t1, ...t2, 2.6, 2.6)], fur); flat(b, [[t2[0] + 1.5, t2[1] + 3], [t2[0] - 1, t2[1] + 4.6], [t2[0] - 1.6, t2[1] + 2.4], [t2[0] - 4.6, t2[1] + 3], [t2[0] - 3.2, t2[1] + .3], [t2[0] - 5.4, t2[1] - 2.4 + wv * .5], [t2[0] - 2.4, t2[1] - 2.2], [t2[0] - 2, t2[1] - 5.2 + wv * .5], [t2[0] + .6, t2[1] - 2.8], [t2[0] + 2, t2[1] - 3]], pale, (x, y) => .92 - (y - t2[1] + 4) * .055);
  arm(q.handF, 'L', 1); leg(q.footF, 'L', 1); ear(1);
  part(b, [cap(...hip, ...ch, 3.6, 3), ell(hip[0], hip[1] - .4, 3.7, 3.4)], fur);
  if (q.coat) part(b, [cap(hip[0], hip[1] + .5, ...ch, 4.2, 3.4)], hide, { after: s => { for (let i = 0; i < 3; i++) s.pset(hip[0] + q.lean * i / 3 + 2.6, hip[1] - 1 - i * 2.4, wool[4]); } });
  leg(q.footN, 'R', 0);
  // Strap and pouch
  b.line(ch[0] - 2.5, ch[1] - .5, hip[0] + 2, hip[1] - 1, hide[4]); part(b, [ell(hip[0] - 1.6, hip[1] - 1.4, 1.9, 1.7)], hide);
  // Scarf ends, then head
  const sc = [ch[0] - 1.6, ch[1] - 2]; flat(b, [[sc[0], sc[1] - 1.2], [sc[0] - 5, sc[1] - .6 - wv - q.fly * 2], [sc[0] - 9, sc[1] + 1.4 + wv - q.fly * 5], [sc[0] - 8, sc[1] + 3.4 + wv - q.fly * 5], [sc[0] - 4.4, sc[1] + 2 - wv - q.fly * 2], [sc[0], sc[1] + 1.6]], wool, (x, y) => .75 + (x - sc[0]) * .035);
  part(b, [ell(...head, 4.7, 4.3), cap(head[0] + 2, head[1] + .8, head[0] + 5.6, head[1] + 1.7, 2.7, 1.5)], fur, { after: s => { s.pset(head[0] + 7, head[1] + 1, INK); s.pset(head[0] + 6, head[1] + 1, INK); for (let i = 2; i < 6; i++) s.pset(head[0] + i, head[1] + 3, fur[1]); s.pset(head[0] - 1, head[1] + 2, fur[5]); } });
  const ex = Math.round(head[0] + 1), ey = Math.round(head[1] - 2);
  if (q.shut) { b.rect(ex, ey + 2, ex + 3, ey + 3, INK); } else { b.rect(ex - 1, ey, ex + 3, ey + 3, INK); b.rect(ex, ey, ex + 2, ey + 3, '#ff4a48'); b.pset(ex + 1, ey + 2, '#a3142c'); b.pset(ex, ey, '#ffffff'); b.pset(ex + 1, ey, '#ffd0c8'); }
  ear(0);
  part(b, [cap(ch[0] - 1.8, ch[1] - 2.6, ch[0] + 2.4, ch[1] - 1.9, 1.7, 1.6)], wool);
  arm(q.handN, 'R', 0);
  Object.assign(at, { eye: [ex, ey], head, belly: mid(hip, [hip[0], hip[1] - 3]), chest: ch, back: [hip[0] - 4, hip[1] - 2] });
  return { buf: b, at };
}
const S = i => Math.sin(i * TAU);
const base = { hip: [0, -9], lean: 1, ears: .45, tail: 2, fly: 0, footN: [-1.5, 0], footF: [3, 0], handN: [6.5, -11], handF: [3, -8] };
const mk = (n, f) => Array.from({ length: n }, (_, i) => ({ ...base, ...f(i / n) }));
const seq = {
  stand: mk(4, t => ({ hip: [0, -9 + Math.round(S(t)) * .5], wave: S(t), handN: [6.5, -11 + S(t) * .4] })),
  walk: mk(8, t => { const a = step(t, 9, 3, .6), c = step(t + .5, 9, 3, .6); return { hip: [0, -9 - Math.abs(S(t)) * .8], lean: 2, footN: a, footF: [c[0] + 1, c[1]], handN: [7, -11 + S(t * 2) * .5], handF: [2.5 - S(t) * 3, -8], wave: S(t), fly: .3, ears: .35 }; }),
  run: mk(8, t => { const a = step(t, 17, 5.5, .4), c = step(t + .5, 17, 5.5, .4); return { hip: [0, -9.4 - Math.abs(S(t + .1)) * 1.6], lean: 4, hy: .5, footN: a, footF: [c[0] + 1, c[1]], handN: [8.5, -11 + S(t * 2) * .8], handF: [3.5 - S(t) * 5, -9 - Math.max(0, S(t)) * 1.5], wave: S(t * 2), fly: .9, ears: 0, tail: 3 }; }),
  air: [{ ...base, hip: [0, -10], lean: 2, footN: [-4, -2.5], footF: [4, -4.5], handN: [7, -14], handF: [4.5, -13], ears: .1, tail: -1, fly: .1 }, { ...base, hip: [0, -9.5], lean: 1, footN: [-1.5, -1], footF: [4, -2], handN: [6.5, -17], handF: [-4, -17], ears: 1, tail: 6, fly: 1.7 }],
  climb: mk(4, t => ({ hip: [-1.5, -8.5], lean: 1.5, footN: [2.6, -1.5 + S(t) * 2.2], footF: [3, -1.5 - S(t) * 2.2], handN: [4, -19 + S(t) * 2.6], handF: [4, -19 - S(t) * 2.6], hx: -.6, ears: .5, wave: S(t), tail: 0 })),
  treat: mk(2, t => ({ hip: [-2, -5.5], lean: 2, footN: [1, 0], footF: [4.5, 0], hy: 1, handN: [4.5, -5 + t * 2], handF: [5.5, -4 - t], ears: .15, tail: -1, wave: t })),
};
const all = Object.values(seq).flat();
// Knocked out: flat on the belly
const lying = coat => delver({ ...base, hip: [-4, -3.4], lean: 7, rise: 1, hx: 2.2, hy: 4.6, footN: [-11, 0], footF: [-8, 0], handN: [9, -1], handF: [11, -1.4], ears: -.35, tail: -1, shut: 1, coat }).buf;
// The lamp in the hand: off, dim, bright
function lamp(k) { const b = new P.Buf(9, 11), G = [['#2c2d36', '#3a3b46', '#2c2d36'], ['#a8541c', '#ffa63c', '#c9701f'], ['#ffb347', '#fff6d0', '#ffd873']][k]; b.rect(1, 1, 8, 11, INK); b.rect(3, 0, 6, 2, INK); b.rect(4, 0, 5, 1, '#8b93a0'); b.rect(2, 2, 7, 3, '#8b93a0'); b.rect(3, 2, 6, 3, '#b4bcc6'); b.rect(2, 9, 7, 10, '#6d7580'); b.rect(2, 3, 7, 9, G[0]); b.rect(3, 4, 6, 8, G[2]); b.rect(4, 4, 5, 8, G[1]); b.pset(2, 3, '#e6edf5'); return b; }
module.exports = { delver, seq, all, lying, lamp, W, H, OX, OY };
