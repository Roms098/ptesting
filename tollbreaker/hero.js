// Ondro, Sabine and Oriel, drawn from one skeleton. Angles are degrees from straight down; positive swings forward.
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
    toll: P(-20, -20, 172, 178, 160, 172, 34, -6, -34, -16), tollHit: P(40, -14, 74, 60, 66, 52, 70, 4, -46, -66, 8),
    hurt: P(-30, 18, 70, 40, -30, 30, 50, 0, -10, -46),
  };
  const D = Math.PI / 180, pt = (o, a, l) => ({ x: o.x + Math.sin(a * D) * l, y: o.y + Math.cos(a * D) * l });

  function target(p, tick, cine) {
    const a = p.act, m = p.move;
    if (p.stun > 0) return [POSE.hurt, 0.5];
    if (a === 'light' || a === 'heavy') return p.t <= m.s ? [POSE[m.n + 'W'] || (m.n === 'upper' ? POSE.upperW : POSE.jabW), 0.6] : p.t <= m.s + m.a + (a === 'heavy' ? 8 : 5) ? [POSE[m.n], 0.9] : [POSE.idle, 0.25];
    if (a === 'aim') return [POSE.aim, 0.35]; if (a === 'bolt' || a === 'beam') return [POSE.beam, 0.8];
    if (a === 'brace') return [POSE.brace, 0.35]; if (a === 'awaken') return [cine > 34 ? POSE.brace : POSE.awaken, cine > 34 ? 0.2 : 0.6];
    if (a === 'toll') return [p.t < 46 ? POSE.toll : POSE.tollHit, p.t < 46 ? 0.25 : 0.85];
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
  function tick(h, p, t, cine = 0) { const [to, k] = target(p, t, cine); for (const n of K) h.now[n] += (to[n] - h.now[n]) * k; }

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
      if (st.big) { poly(c, [[-13, -4], [-9, -17], [3, -18], [4, -6], [0, -1], [4, 5], [1, 14], [-7, 9]], BRONZE[0], 2.5); poly(c, [[-12, -4], [-8, -14], [-4, -4], [-5, 9]], BRONZE[1], 0); c.fillStyle = '#ffe3a0'; c.fillRect(-5, -15, 7, 2.5); }
      if (st.voice) { c.strokeStyle = '#fff1a8'; c.lineWidth = 2; c.beginPath(); c.moveTo(-7, -13); c.lineTo(-2, -8); c.lineTo(-5, -3); c.lineTo(0, 6); c.stroke(); }
    });
  }

  const PLUM = ['#7d3357', '#56203c'], ROSE = ['#e8b9a0', '#c08d76'], HAIR = ['#1f8f8a', '#12605e'], IVORY = ['#efe6cf', '#c4b796'], SLATE = ['#39454f', '#252e36'], GOLD = '#e2b04a';
  function ribbon(c, a, base, len, n, w, col, tm, wind) { // a tapering tail made of n followers
    const pts = [a]; for (let i = 0; i < n; i++) { a = pt(a, base - wind * 55 + Math.sin(tm / 8 - i * 0.8) * (8 + wind * 10), len); pts.push(a); }
    for (const [e, s] of [[5, INK], [0, col[0]]]) for (let i = 0; i < n; i++) { c.strokeStyle = s; c.lineWidth = Math.max(2, w * (1 - i / n * 0.6)) + e; c.beginPath(); c.moveTo(pts[i].x, pts[i].y); c.lineTo(pts[i + 1].x, pts[i + 1].y); c.stroke(); }
    return pts;
  }
  function fork(c, w, ang, hot) { at(c, w, -ang * D, () => { for (const [e, s] of [[5, INK], [0, hot ? '#eafff8' : '#c3ced0']]) { c.strokeStyle = s; c.lineWidth = 3.4 + e; c.beginPath(); c.moveTo(0, -6); c.lineTo(0, 9); c.moveTo(-6, 30); c.lineTo(-6, 13); c.quadraticCurveTo(-6, 9, 0, 9); c.quadraticCurveTo(6, 9, 6, 13); c.lineTo(6, 30); c.stroke(); } }); }

  function sabine(c, q, j, o) {
    const lean = q.lean * D, tm = o.time || 0, wd = o.wind || 0, back = { x: j.hip.x - 6, y: j.hip.y - 4 };
    const braid = ribbon(c, { x: j.head.x - 11, y: j.head.y - 3 }, -34, 15, 6, 13, HAIR, tm, wd);
    c.fillStyle = GOLD; c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.arc(braid[5].x, braid[5].y, 5, 0, 7); c.fill(); c.stroke();
    ribbon(c, back, -22, 13, 4, 17, [PLUM[1]], tm, wd);
    limb(c, j.sB, j.eB, 7, 5.5, PLUM); limb(c, j.eB, j.wB, 5.5, 4.5, PLUM); fork(c, j.wB, q.bL, o.glow); limb(c, j.wB, pt(j.wB, q.bL, 4), 5.5, 5, ROSE);
    limb(c, { x: j.hip.x - 4, y: j.hip.y }, j.kB, 9.5, 7, SLATE); limb(c, j.kB, j.aB, 7, 5, SLATE); boot(c, j.aB, q.sB);
    limb(c, j.hip, j.kF, 10, 7.5, SLATE); limb(c, j.kF, j.aF, 7.5, 5, SLATE); boot(c, j.aF, q.sF);
    ribbon(c, { x: j.hip.x + 2, y: j.hip.y - 2 }, -6 + q.tF * 0.4, 12, 4, 18, PLUM, tm + 9, wd * 0.7);
    at(c, j.hip, lean, () => {
      poly(c, [[-10, 4], [-9, -14], [-14, -38], [-6, -45], [8, -45], [14, -36], [9, -14], [11, 4]], PLUM[0], 3); poly(c, [[-9, 3], [-8, -14], [-13, -37], [-4, -43], [-3, 3]], PLUM[1], 0);
      poly(c, [[2, -44], [9, -43], [7, -22]], '#f4ead2', 2); c.fillStyle = GOLD; for (const y of [-16, -9, -2]) c.fillRect(5, y, 4, 3);
      c.fillStyle = INK; c.fillRect(-11, -3, 23, 5);
    });
    limb(c, pt(j.hip, 180 - q.lean, 41), j.head, 4.5, 4.5, ROSE);
    at(c, j.head, lean + q.head * D, () => {
      c.beginPath(); c.moveTo(-11, -4); c.bezierCurveTo(-12, -17, 12, -18, 12, -3); c.lineTo(13, 3); c.lineTo(9, 12); c.lineTo(3, 14); c.lineTo(-7, 7); c.closePath(); c.lineWidth = 5; c.strokeStyle = INK; c.stroke(); c.fillStyle = ROSE[0]; c.fill();
      poly(c, [[-14, 6], [-16, -8], [-9, -19], [5, -21], [15, -13], [14, -5], [6, -10], [-1, -7], [-4, 1], [-8, 9]], HAIR[0], 3); poly(c, [[-13, 5], [-14, -8], [-8, -16], [-7, -4], [-8, 7]], HAIR[1], 0);
      c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(4, -3.5); c.lineTo(12, -2); c.stroke(); c.fillStyle = '#fff'; c.fillRect(6, -1.5, 6, 4); c.fillStyle = PLUM[0]; c.fillRect(8.5, -1.5, 3, 4); c.fillStyle = INK; c.fillRect(6, 8, 5, 1.8);
      c.strokeStyle = GOLD; c.lineWidth = 2; c.beginPath(); c.moveTo(-4, 3); c.lineTo(-4, 10); c.stroke();
    });
    limb(c, j.sF, j.eF, 7.5, 6, PLUM); limb(c, j.eF, j.wF, 6, 5, PLUM); fork(c, j.wF, q.fL, o.glow); limb(c, j.wF, pt(j.wF, q.fL, 4), 6, 5.5, ROSE);
  }

  function oriel(c, q, j, o) {
    const lean = q.lean * D, tm = o.time || 0, wd = o.wind || 0, hot = o.rage;
    // a broken bell rim hangs behind the head
    c.save(); c.translate(j.head.x - 4, j.head.y - 4); c.rotate(Math.sin(tm / 40) * 0.12 + (hot ? tm / 30 : 0)); for (const [w, s] of [[11, INK], [6, hot ? '#ff6d5a' : GOLD]]) { c.strokeStyle = s; c.lineWidth = w; for (const [a, b] of [[-2.6, -1.1], [-0.7, 0.5], [1, 2.9]]) { c.beginPath(); c.arc(0, 0, 32, a, b); c.stroke(); } } c.restore();
    limb(c, j.sB, j.eB, 9, 10, IVORY); limb(c, j.eB, j.wB, 10, 12, IVORY); limb(c, j.wB, pt(j.wB, q.bL, 7), 5, 5, SLATE);
    limb(c, j.kB, j.aB, 7, 5.5, SLATE); boot(c, j.aB, q.sB); limb(c, j.kF, j.aF, 7, 5.5, SLATE); boot(c, j.aF, q.sF);
    const sw = Math.sin(tm / 11) * 4 - wd * 16, f = { x: Math.max(j.kF.x, j.hip.x + 8) + 9, y: j.kF.y + 16 }, b = { x: Math.min(j.kB.x, j.hip.x - 8) - 12 + sw, y: j.kB.y + 20 };
    poly(c, [[j.hip.x - 13, j.hip.y - 4], [j.hip.x + 13, j.hip.y - 4], [f.x, f.y], [(f.x + b.x) / 2 + 6, f.y - 9], [(f.x + b.x) / 2 - 7, b.y + 3], [b.x, b.y]], IVORY[0], 3);
    poly(c, [[j.hip.x - 12, j.hip.y - 3], [j.hip.x - 3, j.hip.y - 3], [(f.x + b.x) / 2 - 8, b.y], [b.x + 3, b.y - 2]], IVORY[1], 0);
    at(c, j.hip, lean, () => { poly(c, [[-13, 3], [-19, -38], [-9, -47], [9, -47], [18, -37], [13, 3]], IVORY[0], 3); poly(c, [[-12, 2], [-17, -37], [-8, -45], [-3, 2]], IVORY[1], 0); poly(c, [[0, -46], [10, -46], [9, 3], [2, 3]], hot ? '#b8322f' : '#7a2333', 2); c.fillStyle = GOLD; c.fillRect(-14, -4, 28, 6); });
    at(c, j.head, lean + q.head * D, () => {
      poly(c, [[-15, 17], [-18, -6], [-9, -21], [6, -21], [15, -10], [12, 16]], SLATE[0], 3.5); poly(c, [[-13, 15], [-15, -6], [-8, -17], [-6, 15]], SLATE[1], 0);
      c.beginPath(); c.moveTo(0, -14); c.quadraticCurveTo(16, -13, 15, 1); c.quadraticCurveTo(13, 15, 5, 16); c.quadraticCurveTo(-2, 8, 0, -14); c.fillStyle = '#fdfaf2'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = INK; c.stroke();
      c.fillStyle = hot ? '#e0392c' : INK; c.beginPath(); c.moveTo(6, -3); c.lineTo(13, -1); c.lineTo(8, 1.5); c.fill(); c.strokeStyle = hot ? '#e0392c' : INK; c.lineWidth = 1.6; c.beginPath(); c.moveTo(4, -13); c.lineTo(7, -8); c.lineTo(4, -4); if (hot) { c.lineTo(6, 4); c.lineTo(3, 10); } c.stroke();
    });
    limb(c, j.sF, j.eF, 9.5, 10, IVORY); limb(c, j.eF, j.wF, 10, 13, IVORY); limb(c, j.wF, pt(j.wF, q.fL, 8), 5.5, 5.5, SLATE);
  }

  const STORM = ['#3f6fa8', '#28497a'], CLOUD = ['#eef3f7', '#aebfd0'], WOOL = ['#f0c14b', '#b98524'], CLAY = ['#8a5a3c', '#5f3b26'], CURL = ['#7a2f22', '#54190f'], REED = ['#c9d6d8', '#7d9196'], SKY = '#a9ecff';
  // Bram Galewright: storm-blue coat, long scarf, flat cap with goggles, organ pipes on both forearms.
  function bram(c, q, j, o) {
    const lean = q.lean * D, tm = o.time || 0, st = o.stage || 0, wd = Math.min(1.4, (o.wind || 0) + st * 0.25), coat = st >= 2 ? CLOUD : STORM, hot = !!o.voice;
    const neck = pt(j.hip, 180 - q.lean, 42);
    if (st === 3) { c.save(); c.translate(j.chest.x - 4, j.chest.y - 14); for (let i = 0; i < 3; i++) { c.save(); c.rotate(tm / (22 + i * 9) + i * 2); for (const [e, s] of [[6, INK], [0, i % 2 ? SKY : '#fff']]) { c.strokeStyle = s; c.lineWidth = 6 - i + e; c.beginPath(); c.arc(0, 0, 40 + i * 9, 0, 2.1); c.stroke(); } c.restore(); } c.restore(); }
    ribbon(c, { x: neck.x - 7, y: neck.y }, -40, 17, 6, 13, hot ? [SKY] : WOOL, tm, wd); ribbon(c, { x: neck.x - 7, y: neck.y + 4 }, -24, 14, 5, 11, hot ? ['#fff'] : [WOOL[1]], tm + 12, wd);
    ribbon(c, { x: j.hip.x - 7, y: j.hip.y - 4 }, -20, 13, 4, 22, [coat[1]], tm + 5, wd * 0.8);
    const pipes = (e, w) => at(c, { x: (e.x + w.x) / 2, y: (e.y + w.y) / 2 }, Math.atan2(w.y - e.y, w.x - e.x), () => { for (const [y, l] of [[-9, 12], [-3, 16], [3, 10]]) { c.beginPath(); c.roundRect(-11, y - 3, 11 + l, 6.5, 2); c.fillStyle = REED[0]; c.fill(); c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke(); c.fillStyle = hot || o.glow ? SKY : REED[1]; c.fillRect(l - 6, y - 1.5, 4, 3.5); } });
    limb(c, j.sB, j.eB, 8, 6.5, coat); limb(c, j.eB, j.wB, 6.5, 6, coat); limb(c, j.wB, pt(j.wB, q.bL, 5), 6, 6, CLAY); pipes(j.eB, j.wB);
    limb(c, { x: j.hip.x - 5, y: j.hip.y }, j.kB, 11, 8, SLATE); limb(c, j.kB, j.aB, 8, 6, SLATE); boot(c, j.aB, q.sB);
    limb(c, j.hip, j.kF, 11.5, 8.5, SLATE); limb(c, j.kF, j.aF, 8.5, 6, SLATE); boot(c, j.aF, q.sF);
    ribbon(c, { x: j.hip.x + 3, y: j.hip.y - 2 }, -2 + q.tF * 0.45, 12, 4, 22, coat, tm + 9, wd * 0.6);
    at(c, j.hip, lean, () => {
      poly(c, [[-13, 4], [-17, -36], [-8, -45], [9, -45], [17, -35], [13, 4]], coat[0], 3); poly(c, [[-12, 3], [-15, -35], [-7, -43], [-3, 3]], coat[1], 0);
      poly(c, [[2, -44], [10, -44], [10, 3], [4, 3]], '#f3ead6', 2); c.fillStyle = INK; for (const y of [-28, -18, -8]) c.fillRect(-1, y, 4, 3); c.fillStyle = CLAY[1]; c.fillRect(-14, -3, 28, 6);
      if (hot) { c.strokeStyle = SKY; c.lineWidth = 2.5; c.beginPath(); c.arc(-3, -24, 7, 0.4, 5); c.arc(1, -22, 3, 5, 1, true); c.stroke(); }
    });
    limb(c, pt(j.hip, 180 - q.lean, 41), j.head, 6, 6, CLAY);
    limb(c, { x: neck.x - 7, y: neck.y - 1 }, { x: neck.x + 8, y: neck.y + 1 }, 7.5, 7, hot ? [SKY, '#5fb4d6'] : WOOL);
    at(c, j.head, lean + q.head * D, () => {
      c.fillStyle = CURL[0]; c.strokeStyle = INK; c.lineWidth = 2.5; for (const [x, y, r] of [[-11, 3, 6], [-13, -4, 6], [-8, 9, 5]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.stroke(); }
      c.beginPath(); c.moveTo(-11, -5); c.lineTo(13, -6); c.lineTo(14, 4); c.quadraticCurveTo(13, 14, 4, 15); c.quadraticCurveTo(-6, 13, -9, 6); c.closePath(); c.lineWidth = 4.5; c.stroke(); c.fillStyle = CLAY[0]; c.fill();
      c.fillStyle = CLAY[1]; c.beginPath(); c.moveTo(-10, -4); c.lineTo(-3, -4); c.lineTo(0, 14); c.lineTo(-8, 7); c.fill(); for (const [x, y] of [[3, 5], [6, 6.5], [4.5, 8]]) c.fillRect(x, y, 1.6, 1.6);
      c.fillStyle = CURL[0]; for (const [x, y, r] of [[-3, -6, 5], [4, -7, 4.5]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
      poly(c, [[-14, -6], [-13, -15], [-3, -20], [10, -17], [22, -8], [12, -7]], coat[0], 3); poly(c, [[-13, -7], [-12, -14], [-5, -17], [-4, -7]], coat[1], 0);
      for (const x of [1, 10]) { c.beginPath(); c.arc(x, -12, 4.6, 0, 7); c.fillStyle = hot ? SKY : '#9fd3cb'; c.fill(); c.lineWidth = 2.4; c.strokeStyle = INK; c.stroke(); }
      c.fillStyle = hot ? SKY : '#fff'; c.beginPath(); c.ellipse(9, 0, 3.6, 3.8, 0, 0, 7); c.fill(); if (!hot) { c.fillStyle = INK; c.beginPath(); c.arc(10.4, 0.4, 2, 0, 7); c.fill(); }
      c.strokeStyle = INK; c.lineWidth = 2.2; c.beginPath(); if (o.yell) { c.ellipse(9, 9, 3.6, 3.4, 0, 0, 7); c.fillStyle = '#5b1d18'; c.fill(); } else { c.arc(8, 5.5, 4.6, 0.3, 2.2); c.stroke(); }
    });
    limb(c, j.sF, j.eF, 9, 7, coat); limb(c, j.eF, j.wF, 7, 6.5, coat); limb(c, j.wF, pt(j.wF, q.fL, 6), 6.5, 6.5, CLAY); pipes(j.eF, j.wF);
    if (st >= 2) at(c, j.sF, lean, () => { c.fillStyle = CLOUD[0]; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.arc(-9, -2, 8, 1.6, 5); c.arc(1, -8, 9, 3.4, 6); c.arc(10, 0, 7, 4.6, 1.4); c.closePath(); c.fill(); c.stroke(); });
  }

  // First Bell: a cracked bell rim turns behind the giant.
  function halo(c, o, tm) { c.save(); c.translate(o.x - 3, o.y - 3); c.rotate(tm / 60); for (const [w, s] of [[13, INK], [8, '#ffd98a']]) { c.strokeStyle = s; c.lineWidth = w; c.beginPath(); c.arc(0, 0, 36, 0.35, 5.9); c.stroke(); } c.strokeStyle = '#fff1a8'; c.lineWidth = 3; c.shadowColor = '#ff7a3d'; c.shadowBlur = 12; c.beginPath(); c.arc(0, 0, 36, 0.4, 5.85); c.stroke(); c.restore(); }

  // Bronze Voice: cast plates over the chest, shoulders and half the face.
  function plates(c, q, j, lean) {
    const seam = f => { c.strokeStyle = '#fff1a8'; c.shadowColor = '#ff7a3d'; c.shadowBlur = 9; c.lineWidth = 2.4; c.beginPath(); f(); c.stroke(); c.shadowBlur = 0; };
    at(c, j.hip, lean, () => {
      poly(c, [[-14, -12], [-20, -38], [-9, -47], [10, -47], [20, -36], [15, -12]], BRONZE[0], 3); poly(c, [[-13, -13], [-18, -37], [-8, -45], [-3, -13]], BRONZE[1], 0);
      poly(c, [[-13, 2], [-13, -10], [14, -10], [14, 2]], BRONZE[0], 3); seam(() => { c.moveTo(3, -46); c.lineTo(7, -33); c.lineTo(1, -26); c.lineTo(8, -12); c.moveTo(7, -33); c.lineTo(17, -30); });
    });
  }
  function pauldron(c, o, r) { at(c, o, r, () => { c.beginPath(); c.moveTo(-15, 7); c.quadraticCurveTo(-13, -16, 1, -16); c.quadraticCurveTo(14, -16, 17, 7); c.closePath(); c.fillStyle = BRONZE[0]; c.fill(); c.lineWidth = 3; c.strokeStyle = INK; c.stroke(); c.fillStyle = BRONZE[1]; c.fillRect(-12, 2, 26, 4); c.fillStyle = '#ffe3a0'; c.fillRect(-4, -12, 9, 3); }); }

  // o: { who, stage, rage, voice, yell, glow, flat } ; flat draws a one-colour afterimage.
  function draw(c, h, x, y, dir, foot, o = {}) {
    const q = h.now, j = joints(q, foot), v = !!o.voice, lean = q.lean * D, big = o.stage >= 2, k = o.stage === 3 ? 1.62 : o.stage === 2 ? 1.24 : o.who ? 1.04 : 1.08, LEG = o.stage === 3 ? BRONZE : ASH;
    c.save(); c.translate(x, y); c.scale(dir * k, k); c.lineJoin = c.lineCap = 'round';
    if (o.flat) {
      c.strokeStyle = c.fillStyle = o.flat;
      for (const [a, b, w] of [[j.hip, j.kF, 17], [j.kF, j.aF, 15], [j.hip, j.kB, 17], [j.kB, j.aB, 15], [j.hip, j.chest, 30], [j.sF, j.eF, 13], [j.eF, j.wF, 20], [j.sB, j.eB, 13], [j.eB, j.wB, 12]]) { c.lineWidth = w; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
      c.beginPath(); c.arc(j.head.x, j.head.y, 15, 0, 7); c.fill(); c.restore(); return j;
    }
    if (o.who) { ({ sabine, oriel, bram })[o.who](c, q, j, o); c.restore(); return j; }
    if (o.stage === 3) halo(c, j.head, o.time || 0);
    // apron strings: simple followers, in local space
    const anchor = pt(j.hip, 180 - q.lean, 10), sway = o.wind || 0, tm = o.time || 0;
    for (const [i, len] of [[0, 13], [1, 10]]) {
      let a = { x: anchor.x - 13, y: anchor.y }; const pts = [a];
      for (let n = 0; n < 5; n++) { const g = -28 - sway * 60 + Math.sin(tm / 7 - n * 0.9 + i * 1.7) * (10 + sway * 12) - i * 14; a = pt(a, g, len); pts.push(a); }
      for (const [w, col] of [[9, INK], [5, v ? '#ffe58f' : '#e9dfc4']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach((z, n) => n ? c.lineTo(z.x, z.y) : c.moveTo(z.x, z.y)); c.stroke(); }
    }
    limb(c, j.sB, j.eB, 8, 6.5, SKIN); limb(c, j.eB, j.wB, 6.5, 5, ['#e9dfc4', '#b9ad90']); if (big) gauntlet(c, j.eB, j.wB, true, o.glow); else limb(c, j.wB, pt(j.wB, q.bL, 5), 7, 6.5, SKIN);
    limb(c, { x: j.hip.x - 5, y: j.hip.y }, j.kB, 12, 9, LEG); limb(c, j.kB, j.aB, 8.5, 6, LEG); if (LEG === ASH) wraps(c, j.kB, j.aB); boot(c, j.aB, q.sB);
    limb(c, j.hip, j.kF, 12.5, 9.5, LEG); limb(c, j.kF, j.aF, 9, 6, LEG); if (LEG === ASH) wraps(c, j.kF, j.aF); boot(c, j.aF, q.sF);
    // torso: sleeveless shirt, leather apron, rope belt
    at(c, j.hip, lean, () => {
      poly(c, [[-13, 3], [-19, -36], [-10, -45], [9, -45], [19, -35], [13, 3]], TEAL[0], 3); poly(c, [[-12, 2], [-17, -35], [-8, -43], [-3, -20], [-4, 2]], TEAL[1], 0);
      poly(c, [[-7, 3], [-3, -34], [15, -36], [18, -30], [13, 3]], APRON[0], 2.5);
      c.strokeStyle = APRON[0]; c.lineWidth = 4; c.beginPath(); c.moveTo(0, -34); c.lineTo(-7, -45); c.stroke();
      c.strokeStyle = '#8b6148'; c.lineWidth = 1.6; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(0, -30); c.lineTo(14, -32); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#d39a45'; c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(3, -15); c.quadraticCurveTo(4, -25, 7, -25); c.quadraticCurveTo(11, -25, 11, -15); c.closePath(); c.fill(); c.stroke(); // foundry mark
    });
    const sk = (q.tF * 0.55 + q.tB * 0.1), a1 = pt({ x: j.hip.x + 11, y: j.hip.y }, sk + 6, 30), a2 = pt({ x: j.hip.x - 6, y: j.hip.y }, sk - 10, 27);
    if (big) plates(c, q, j, lean); else {
    poly(c, [[j.hip.x - 10, j.hip.y - 1], [j.hip.x + 14, j.hip.y - 1], [a1.x, a1.y], [a2.x, a2.y]], APRON[0], 2.5);
    poly(c, [[j.hip.x - 9, j.hip.y], [j.hip.x - 2, j.hip.y], [a2.x + 5, a2.y], [a2.x, a2.y]], APRON[1], 0); }
    at(c, j.hip, lean, () => { c.lineWidth = 9; c.strokeStyle = INK; c.beginPath(); c.moveTo(-13, 0); c.lineTo(14, 0); c.stroke(); c.lineWidth = 5; c.strokeStyle = '#e9dfc4'; c.stroke(); });
    limb(c, pt(j.hip, 180 - q.lean, 40), j.head, 7, 7, SKIN);
    face(c, j.head, lean + q.head * D, { voice: v, yell: o.yell, big });
    limb(c, j.sF, j.eF, 9.5, 7.5, SKIN);
    if (v) { c.strokeStyle = '#fff1a8'; c.shadowColor = '#ff7a3d'; c.shadowBlur = 8; c.lineWidth = 2.4; const m = { x: (j.sF.x + j.eF.x) / 2 + 3, y: (j.sF.y + j.eF.y) / 2 - 3 }; c.beginPath(); c.moveTo(j.sF.x, j.sF.y); c.lineTo(m.x, m.y); c.lineTo(j.eF.x, j.eF.y); c.stroke(); c.shadowBlur = 0; }
    limb(c, j.eF, j.wF, 7.5, 7, SKIN); gauntlet(c, j.eF, j.wF, v, o.glow); if (big) pauldron(c, j.sF, lean * 0.6);
    c.restore(); return j;
  }
  return { create, tick, draw, POSE, INK };
})();
