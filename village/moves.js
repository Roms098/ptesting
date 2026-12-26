// Which picture shows this moment of a body, and where that body is between two steps of the clock. No drawing here.
// The same lists tell art/bake.js which moments to paint, so the painted moment and the shown one cannot drift apart.
(root => {
  // [picture, how far the phase has gone, 0 to 1]. The nearest one is shown.
// The arm waits and then flies, so most pictures of a blow lie in its last half.
  const WIND = [['w0', .18], ['w1', .38], ['w2', .56], ['w3', .85]], HIT = [['h0', .42], ['h1', .62], ['h2', .76], ['h3', .88], ['h4', 1]], BACK = [['b0', .25], ['b1', .48], ['b2', .62], ['b3', .78]], STOP = [['q0', .3], ['q1', .62]], FALL = [.12, .32, .45, .58, .74, 1], WALK = 8, RUN = 8, HALF = .5;
  const near = (L, u) => { let b = L[0]; for (const q of L) if (Math.abs(q[1] - u) < Math.abs(b[1] - u)) b = q; return b[0]; }, wrap = v => (v % 1 + 1) % 1, smooth = t => t * t * (3 - 2 * t), cl = v => Math.max(0, Math.min(1, v));
  const HIT0 = [['h4', 0], ...BACK, ['g0', 1]], STOP0 = [['h1', 0], ...STOP, ['g0', 1]], FALLS = FALL.map((u, i) => [i, u]);
  // How far into an answer (a dodge, a guard, a hurt) the body is: fast in, slow out. The study skeleton uses the same curve.
  const deep = a => { const u = cl(a.t / a.T); return a.n === 'hurt' ? Math.min(1, a.t / .07) * (1 - smooth(cl(u * 2 - 1))) : Math.sin(Math.min(1, u * 1.5 + .12) * Math.PI / 2) * (1 - smooth(cl(u * 2.6 - 1.6))); };
  // m: what this body showed before, so that nothing flickers on a border.
  function frame(f, t, has, m) {
    const a = f.a, v = f.moved || 0, or = (n, k) => has(n) ? n : k, s = wrap(f.step), run = Math.floor(s * RUN);
    if (f.state === 'dead') return (a && a.back ? 't' : 'd') + (a ? near(FALLS, a.t / 1.05) : 5);
    if (f.state === 'yield') { const k = f.kneel || 0; return k > .75 ? 'y1' : k > .38 ? 'y0' : 'yh'; }
    if (f.state === 'flee') return (f.ran > .25 ? 'f' : 'r') + run;
    if (!a) {
      if (f.rest && v < 1.2) return 'tired'; if (f.done > 1) return 'c' + Math.floor(t * 3 + f.id * .4) % 2;
      m.go = v > (m.go ? .16 : .28); m.run = v > (m.run ? 2 : 2.4); if (m.run) return 'r' + run;
      if (m.go) { const on = f.vx * Math.sin(f.face) + f.vy * Math.cos(f.face) < -.05; return 'g' + (1 + Math.floor((on ? wrap(1 - s) : s) * WALK) % WALK); }
      return ['g0', 'e0', 'g0', 'e1'][Math.floor(t * (1.5 + (1 - f.stam) * 2) + f.id * 1.3) % 4]; // he breathes
    }
    if (a.w) {
      const u = a.t / (a[a.phase] || .14); if (a.w.move === 'shove') return a.phase === 'wind' ? u < .4 ? 'g0' : 'p0' : a.phase === 'hit' || u < .3 ? 'p1' : u < .7 ? 'p2' : 'g0';
      if (a.w.leap && a.phase !== 'back') return a.phase === 'wind' ? u < .4 ? or('lh', 'w1') : or('l0', 'w2') : u < .62 ? or('l1', 'h0') : u < .88 ? or('l2', 'h2') : or('l3', 'h4');
      if (a.phase === 'wind') return near(WIND, u); if (a.phase === 'draw') return u < .5 ? 'w2' : 'w0'; if (a.phase === 'hit') return near(HIT, u);
      return near(a.stop && has('q0') ? STOP0 : HIT0, u);
    }
    if (a.n === 'bind') return a.t < .1 || a.t > a.T - .1 ? 'yh' : a.t < .25 || a.t > a.T - .22 ? 'y0' : 'y1';
    if (a.n === 'awaken') return a.t < .2 ? 'yh' : a.t < .85 ? or('k0', 'y0') : or('k1', 'c1'); if (a.n === 'charge') return or('k2', 'w1'); if (a.n === 'dash') return or('dash', 'r1');
    const n = a.n === 'block' || a.n === 'parry' ? or('block', 'parry') : a.n; if (!has(n)) return 'g0'; const e = deep(a); return e > .75 ? n : e > .25 ? n + 'h' : 'g0';
  }
  // One of eight sides. He keeps the side he shows until he has clearly turned.
  function side(m, face) { const q = face / (Math.PI / 4); if (m.side === undefined || Math.abs(((q - m.side) % 8 + 12) % 8 - 4) > .62) m.side = (Math.round(q) % 8 + 8) % 8; return m.side; }
  // The clock goes in even steps, the screen does not. So each body is drawn between its last place and this one.
  function mark(L) { for (const o of L) { o.x0 = o.x; o.y0 = o.y; } }
  function between(L, k, draw) { const real = []; for (const o of L) { if (o.x0 === undefined || Math.hypot(o.x - o.x0, o.y - o.y0) > 1) continue; real.push(o, o.x, o.y); o.x = o.x0 + (o.x - o.x0) * k; o.y = o.y0 + (o.y - o.y0) * k; } try { draw(); } finally { for (let i = 0; i < real.length; i += 3) { real[i].x = real[i + 1]; real[i].y = real[i + 2]; } } }
  const out = { Moves: { WIND, HIT, BACK, STOP, FALL, WALK, RUN, HALF, frame, side, mark, between } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
