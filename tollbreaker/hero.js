// Ondro Vale, drawn from a skeleton. Angles are degrees from straight down; positive swings forward.
const Hero = (() => {
  const INK = '#16211f', SKIN = ['#b97a4e', '#8d5636'], TEAL = ['#2f8f86', '#1d655f'], ASH = ['#ddd3b8', '#aa9e82'], APRON = ['#5a3a2c', '#3c251c'], BRONZE = ['#d39a45', '#8a5a22'], BOOT = ['#33403d', '#212b29'];
  const K = ['lean', 'head', 'fU', 'fL', 'bU', 'bL', 'tF', 'sF', 'tB', 'sB', 'hx'];
  const P = (...v) => Object.fromEntries(K.map((k, i) => [k, v[i] || 0]));
  const POSE = {
    idle: P(14, 4, 38, 118, -22, 96, 42, -8, -26, -48),
    fly: P(48, -26, -48, -28, -62, -34, -28, -62, -52, -84),
    hover: P(8, 0, 30, 92, -40, 40, 34, -46, -10, -44),
    jump: P(12, -6, 128, 150, -50, 20, 72, -22, -14, -62),
    fall: P(4, 8, 112, 140, -96, -60, 40, -14, -24, -60),
    dash: P(62, -40, -66, -40, -84, -50, 60, -30, -58, -82),
    jab: P(26, -6, 88, 90, -58, 48, 54, 4, -44, -60, 8), jabW: P(4, 4, -46, 76, 30, 110, 36, -8, -26, -46),
    cross: P(34, -10, -50, 40, 86, 89, 58, 6, -50, -62, 12), crossW: P(6, 4, 46, 120, -60, 70, 36, -8, -26, -46),
    kick: P(-34, 22, 30, 100, -60, -10, 98, 92, -6, -14, 6), kickW: P(-6, 8, 40, 116, -30, 70, 88, -30, -12, -24),
    upper: P(-12, -18, 160, 174, -40, 30, 30, -10, -20, -38), upperW: P(38, -8, -24, 44, 20, 100, 66, -26, -20, -70),
    smash: P(48, -20, 62, 48, 52, 40, 62, 2, -44, -66, 10), smashW: P(-26, -4, 196, 224, 176, 206, 40, -10, -28, -52),
    aim: P(-6, 4, -78, -18, 62, 24, 58, -6, -46, -56, -6), beam: P(14, 0, 90, 90, 70, 112, 64, 4, -56, -64, 4),
    brace: P(6, 2, -30, 52, -48, 34, 58, -20, -58, -6), awaken: P(-14, -26, 118, 100, -122, -96, 38, -6, -38, -14),
    hurt: P(-30, 18, 70, 40, -30, 30, 50, 0, -10, -46),
  };
  const D = Math.PI / 180, pt = (o, a, l) => ({ x: o.x + Math.sin(a * D) * l, y: o.y + Math.cos(a * D) * l });

  function target(p, tick) {
    const a = p.act, m = p.move;
    if (p.stun > 0) return [POSE.hurt, 0.5];
    if (a === 'light' || a === 'heavy') return p.t <= m.s ? [POSE[m.n + 'W'] || (m.n === 'upper' ? POSE.upperW : POSE.jabW), 0.6] : p.t <= m.s + m.a + (a === 'heavy' ? 8 : 5) ? [POSE[m.n], 0.9] : [POSE.idle, 0.25];
    if (a === 'aim') return [POSE.aim, 0.35]; if (a === 'bolt' || a === 'beam') return [POSE.beam, 0.8];
    if (a === 'brace') return [POSE.brace, 0.35]; if (a === 'awaken') return [p.t < 16 ? POSE.brace : POSE.awaken, 0.4];
    if (p.dashT > 0) return [POSE.dash, 0.6];
    if (!p.ground) {
      if (p.fly || p.hover > 0) return [Math.abs(p.vx) > 4 ? POSE.fly : POSE.hover, 0.22];
      return [p.vy < 2 ? POSE.jump : POSE.fall, 0.3];
    }
    if (Math.abs(p.vx) > 1.5) {
      const c = p.x * p.dir * 0.03, s = Math.sin(c), q = Math.cos(c);
      return [P(26, -8, -52 * s, -52 * s + 78, 52 * s, 52 * s + 78, 54 * s + 8, 54 * s - 34 - 34 * q, -54 * s + 8, -54 * s - 34 + 34 * q), 0.6];
    }
    const b = Math.sin(tick / 30 * Math.PI) * 2.5, o = Object.assign({}, POSE.idle); o.lean += b; o.fL += b * 2; o.bL -= b * 2; o.sF -= b; o.sB += b; return [o, 0.3];
  }

  const create = () => ({ now: Object.assign({}, POSE.idle), tails: [0, 1].map(() => Array.from({ length: 5 }, () => ({ x: 0, y: 0 }))), set: false });
  function tick(h, p, t) { const [to, k] = target(p, t); for (const n of K) h.now[n] += (to[n] - h.now[n]) * k; }

  function joints(q, foot) {
    const T = 31, S = 33, hip = { x: q.hx, y: 0 };
    const kF = pt(hip, q.tF, T), aF = pt(kF, q.sF, S), kB = pt({ x: hip.x - 5, y: 0 }, q.tB, T), aB = pt(kB, q.sB, S);
    const up = foot ? Math.max(aF.y, aB.y) + 6 : 62;
    for (const o of [hip, kF, aF, kB, aB]) o.y -= up;
    const chest = pt(hip, 180 - q.lean, 38), neck = pt(hip, 180 - q.lean, 45), head = pt(neck, 180 - q.lean - q.head, 15);
    const sF = pt(chest, q.lean + 90, 5), sB = pt(chest, q.lean - 90, 6);
    const eF = pt(sF, q.fU, 21), wF = pt(eF, q.fL, 20), eB = pt(sB, q.bU, 21), wB = pt(eB, q.bL, 20);
    return { hip, kF, aF, kB, aB, chest, neck, head, sF, sB, eF, wF, eB, wB };
  }

  // A limb: two rounded ends joined, inked, with a shadow strip along its lower side.
  function limb(c, a, b, w1, w2, col) {
    const r = Math.atan2(b.y - a.y, b.x - a.x), n = r + Math.PI / 2;
    const path = () => { c.beginPath(); c.arc(a.x, a.y, w1, r + Math.PI / 2, r - Math.PI / 2); c.arc(b.x, b.y, w2, r - Math.PI / 2, r + Math.PI / 2); c.closePath(); };
    c.lineWidth = 5; c.strokeStyle = INK; path(); c.stroke(); c.fillStyle = col[0]; c.fill();
    c.save(); path(); c.clip(); const k = Math.cos(r) >= 0 ? 1 : -1, sx = Math.cos(n) * k, sy = Math.sin(n) * k;
    c.strokeStyle = col[1]; c.lineWidth = w1 * 0.95; c.beginPath(); c.moveTo(a.x + sx * w1, a.y + sy * w1); c.lineTo(b.x + sx * w2, b.y + sy * w2); c.stroke(); c.restore();
  }
  const poly = (c, pts, fill, lw = 2.5) => { c.beginPath(); pts.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.closePath(); c.fillStyle = fill; c.fill(); if (lw) { c.lineWidth = lw; c.strokeStyle = INK; c.stroke(); } };
  const at = (c, o, a, f) => { c.save(); c.translate(o.x, o.y); c.rotate(a); f(); c.restore(); };

  function boot(c, a, ang) { at(c, a, -ang * D * 0.6, () => { poly(c, [[-9, -9], [7, -9], [9, 0], [19, 3], [20, 9], [-9, 9]], BOOT[0]); c.fillStyle = '#d39a45'; c.fillRect(-7, -7, 13, 3); }); }
  function wraps(c, a, b) { c.strokeStyle = ASH[1]; c.lineWidth = 2; for (const t of [0.35, 0.58, 0.8]) { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, r = Math.atan2(b.y - a.y, b.x - a.x) + 1.25; c.beginPath(); c.moveTo(x - Math.cos(r) * 7, y - Math.sin(r) * 7); c.lineTo(x + Math.cos(r) * 7, y + Math.sin(r) * 7); c.stroke(); } }

  function gauntlet(c, e, w, voice, glow) {
    const r = Math.atan2(w.y - e.y, w.x - e.x);
    at(c, w, r, () => {
      if (glow) { c.shadowColor = '#fff3b0'; c.shadowBlur = 24 * glow; }
      poly(c, [[-25, -13], [-17, -9], [2, -11], [2, 11], [-17, 9], [-25, 13]], BRONZE[0], 3); c.shadowBlur = 0;
      poly(c, [[-24, 5], [-17, 3], [2, 4], [2, 10], [-17, 8], [-24, 12]], BRONZE[1], 0);
      c.beginPath(); c.roundRect(0, -13, 23, 26, 8); c.fillStyle = BRONZE[0]; c.fill(); c.lineWidth = 3; c.strokeStyle = INK; c.stroke();
      c.fillStyle = BRONZE[1]; c.beginPath(); c.roundRect(2, 4, 19, 7, 3); c.fill();
      c.strokeStyle = INK; c.lineWidth = 2; for (const y of [-6, 0, 6]) { c.beginPath(); c.moveTo(13, y); c.lineTo(22, y); c.stroke(); }
      c.fillStyle = '#ffe3a0'; c.fillRect(3, -10, 9, 3);
      if (voice) { c.strokeStyle = '#fff1a8'; c.shadowColor = '#ff7a3d'; c.shadowBlur = 10; c.lineWidth = 2.6; c.beginPath(); c.moveTo(-22, -5); c.lineTo(-13, 1); c.lineTo(-8, -5); c.lineTo(1, 3); c.lineTo(8, -3); c.lineTo(12, 7); c.moveTo(-8, -5); c.lineTo(-4, -10); c.stroke(); c.shadowBlur = 0; }
    });
  }

  function face(c, o, ang, st) {
    at(c, o, ang, () => {
      c.beginPath(); c.moveTo(-13, -4); c.bezierCurveTo(-14, -20, 13, -21, 14, -4); c.lineTo(15, 3); c.lineTo(12, 13); c.lineTo(4, 17); c.lineTo(-7, 9); c.closePath();
      c.lineWidth = 5; c.strokeStyle = INK; c.stroke(); c.fillStyle = SKIN[0]; c.fill();
      c.save(); c.clip(); c.fillStyle = SKIN[1]; c.beginPath(); c.moveTo(-15, -14); c.lineTo(-5, -2); c.lineTo(-3, 9); c.lineTo(8, 18); c.lineTo(-15, 18); c.fill();
      c.fillStyle = 'rgba(30,38,36,.6)'; c.beginPath(); c.ellipse(-3, -14, 9, 4, -0.3, 0, 7); c.fill(); c.fillRect(6, 5, 7, 2.5); c.restore(); // forge soot
      c.fillStyle = SKIN[1]; c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.ellipse(-4, 1, 3.4, 5, 0, 0, 7); c.fill(); c.stroke();
      c.strokeStyle = '#e8b45c'; c.beginPath(); c.arc(-4, 8, 3, 0, 7); c.stroke();
      c.strokeStyle = INK; c.lineWidth = 3.6; c.beginPath(); c.moveTo(3, -5); c.lineTo(13, -2.4); c.stroke();
      c.fillStyle = st.voice ? '#fff1a8' : '#fff'; c.beginPath(); c.moveTo(5, -1.5); c.lineTo(13, -0.5); c.lineTo(12, 3); c.lineTo(6, 2.5); c.fill();
      if (!st.voice) { c.fillStyle = INK; c.fillRect(9.5, -1, 2.6, 3.8); }
      c.fillStyle = st.yell ? '#5b1d18' : INK; c.beginPath(); if (st.yell) c.ellipse(10, 10, 3.4, 4, 0, 0, 7); else c.rect(7, 9.5, 6, 2); c.fill();
      if (st.voice) { c.strokeStyle = '#fff1a8'; c.lineWidth = 2; c.beginPath(); c.moveTo(-7, -13); c.lineTo(-2, -8); c.lineTo(-5, -3); c.lineTo(0, 6); c.stroke(); }
    });
  }

  // o: { voice, yell, glow, flat } ; flat draws a one-colour afterimage.
  function draw(c, h, x, y, dir, foot, o = {}) {
    const q = h.now, j = joints(q, foot), v = !!o.voice, lean = q.lean * D;
    c.save(); c.translate(x, y); c.scale(dir * 1.08, 1.08); c.lineJoin = c.lineCap = 'round';
    if (o.flat) {
      c.strokeStyle = c.fillStyle = o.flat;
      for (const [a, b, w] of [[j.hip, j.kF, 17], [j.kF, j.aF, 15], [j.hip, j.kB, 17], [j.kB, j.aB, 15], [j.hip, j.chest, 30], [j.sF, j.eF, 13], [j.eF, j.wF, 20], [j.sB, j.eB, 13], [j.eB, j.wB, 12]]) { c.lineWidth = w; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
      c.beginPath(); c.arc(j.head.x, j.head.y, 15, 0, 7); c.fill(); c.restore(); return j;
    }
    // apron strings: simple followers, in local space
    const anchor = pt(j.hip, 180 - q.lean, 10), sway = o.wind || 0, tm = o.time || 0;
    for (const [i, len] of [[0, 13], [1, 10]]) {
      let a = { x: anchor.x - 13, y: anchor.y }; const pts = [a];
      for (let n = 0; n < 5; n++) { const g = -28 - sway * 60 + Math.sin(tm / 7 - n * 0.9 + i * 1.7) * (10 + sway * 12) - i * 14; a = pt(a, g, len); pts.push(a); }
      for (const [w, col] of [[9, INK], [5, v ? '#ffe58f' : '#e9dfc4']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach((z, n) => n ? c.lineTo(z.x, z.y) : c.moveTo(z.x, z.y)); c.stroke(); }
    }
    limb(c, j.sB, j.eB, 8, 6.5, SKIN); limb(c, j.eB, j.wB, 6.5, 5, ['#e9dfc4', '#b9ad90']); limb(c, j.wB, pt(j.wB, q.bL, 5), 7, 6.5, SKIN);
    limb(c, { x: j.hip.x - 5, y: j.hip.y }, j.kB, 12, 9, ASH); limb(c, j.kB, j.aB, 8.5, 6, ASH); wraps(c, j.kB, j.aB); boot(c, j.aB, q.sB);
    limb(c, j.hip, j.kF, 12.5, 9.5, ASH); limb(c, j.kF, j.aF, 9, 6, ASH); wraps(c, j.kF, j.aF); boot(c, j.aF, q.sF);
    // torso: sleeveless shirt, leather apron, rope belt
    at(c, j.hip, lean, () => {
      poly(c, [[-13, 3], [-19, -36], [-10, -45], [9, -45], [19, -35], [13, 3]], TEAL[0], 3); poly(c, [[-12, 2], [-17, -35], [-8, -43], [-3, -20], [-4, 2]], TEAL[1], 0);
      poly(c, [[-7, 3], [-3, -34], [15, -36], [18, -30], [13, 3]], APRON[0], 2.5);
      c.strokeStyle = APRON[0]; c.lineWidth = 4; c.beginPath(); c.moveTo(0, -34); c.lineTo(-7, -45); c.stroke();
      c.strokeStyle = '#8b6148'; c.lineWidth = 1.6; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(0, -30); c.lineTo(14, -32); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#d39a45'; c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(3, -15); c.quadraticCurveTo(4, -25, 7, -25); c.quadraticCurveTo(11, -25, 11, -15); c.closePath(); c.fill(); c.stroke(); // foundry mark
    });
    const sk = (q.tF * 0.55 + q.tB * 0.1), a1 = pt({ x: j.hip.x + 11, y: j.hip.y }, sk + 6, 30), a2 = pt({ x: j.hip.x - 6, y: j.hip.y }, sk - 10, 27);
    poly(c, [[j.hip.x - 10, j.hip.y - 1], [j.hip.x + 14, j.hip.y - 1], [a1.x, a1.y], [a2.x, a2.y]], APRON[0], 2.5);
    poly(c, [[j.hip.x - 9, j.hip.y], [j.hip.x - 2, j.hip.y], [a2.x + 5, a2.y], [a2.x, a2.y]], APRON[1], 0);
    at(c, j.hip, lean, () => { c.lineWidth = 9; c.strokeStyle = INK; c.beginPath(); c.moveTo(-13, 0); c.lineTo(14, 0); c.stroke(); c.lineWidth = 5; c.strokeStyle = '#e9dfc4'; c.stroke(); });
    limb(c, pt(j.hip, 180 - q.lean, 40), j.head, 7, 7, SKIN);
    face(c, j.head, lean + q.head * D, { voice: v, yell: o.yell });
    limb(c, j.sF, j.eF, 9.5, 7.5, SKIN);
    if (v) { c.strokeStyle = '#fff1a8'; c.shadowColor = '#ff7a3d'; c.shadowBlur = 8; c.lineWidth = 2.4; const m = { x: (j.sF.x + j.eF.x) / 2 + 3, y: (j.sF.y + j.eF.y) / 2 - 3 }; c.beginPath(); c.moveTo(j.sF.x, j.sF.y); c.lineTo(m.x, m.y); c.lineTo(j.eF.x, j.eF.y); c.stroke(); c.shadowBlur = 0; }
    limb(c, j.eF, j.wF, 7.5, 7, SKIN); gauntlet(c, j.eF, j.wF, v, o.glow);
    c.restore(); return j;
  }
  return { create, tick, draw, POSE, INK };
})();
