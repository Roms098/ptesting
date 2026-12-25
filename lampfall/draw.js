// Everything on the canvas. Reads the world, never changes it. Units are tiles; y grows downward.
(function (root) {
  'use strict';
  const { Cave, World, Body } = root;
  const INK = '#0f1119', TAU = Math.PI * 2;
  // Each depth is its own place: mossy halls, blue ice, plum and gold.
  const PAL = [
    { rock: '#2f4542', deep: '#1c2b2c', rim: '#8fbf5f', rim2: '#5d8f4e', wall: '#35605a', wall2: '#2a4d4b', dark: [6, 14, 18], glow: '#7df0c0' },
    { rock: '#3f4f74', deep: '#232e4b', rim: '#dcecf7', rim2: '#8fb4d8', wall: '#4a6796', wall2: '#3b5480', dark: [7, 10, 24], glow: '#8fd8ff' },
    { rock: '#54304f', deep: '#301b33', rim: '#f2b05e', rim2: '#c9684c', wall: '#7a3f63', wall2: '#62304f', dark: [18, 7, 20], glow: '#ffc861' },
  ];
  const mixHex = (a, b, t) => { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join()})`; };
  const EDGE = [Cave.TOP + 5 * Cave.GAP - 6, Cave.TOP + 10 * Cave.GAP - 6];
  // How far into which depth y is, blended over a few tiles.
  function where(y) { for (let i = 0; i < 2; i++) { const t = (y - EDGE[i] + 2) / 4; if (t < 0) return [i, i, 0]; if (t < 1) return [i, i + 1, t]; } return [2, 2, 0]; }
  const tone = (key, y) => { const [a, b, t] = where(y); return t ? mixHex(PAL[a][key], PAL[b][key], t) : PAL[a][key]; };
  const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  let cv, ctx, lc, lx, W = 0, H = 0, dpr = 1, tile = 40, chunkPx = 40, cave = null, outline = null, chunks = new Map(), tick = 0;
  const CH = 8;
  const cam = { x: 28, y: 6, shake: 0, sx: 0, look: 0 };

  function init(canvas) { cv = canvas; ctx = cv.getContext('2d'); lc = document.createElement('canvas'); lx = lc.getContext('2d'); resize(); }
  function resize() {
    W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    tile = Math.max(30, Math.min(74, Math.min(H / 9.2, W / 11)));
    chunkPx = Math.min(92, Math.round(tile * dpr));
    lc.width = Math.ceil(W / 4); lc.height = Math.ceil(H / 4);
    chunks.clear();
  }

  // ---- Rock ----
  function trace(c) {
    const S = (x, y) => Cave.solid(c, x, y), from = new Map(), add = (x0, y0, x1, y1) => { const k = y0 * 1000 + x0; if (!from.has(k)) from.set(k, []); from.get(k).push([x1, y1]); };
    for (let y = 0; y < Cave.H; y++) for (let x = 0; x < Cave.W; x++) {
      if (S(x, y)) continue;
      if (S(x, y - 1)) add(x, y, x + 1, y); if (S(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (S(x, y + 1)) add(x + 1, y + 1, x, y + 1); if (S(x - 1, y)) add(x, y + 1, x, y);
    }
    const path = new Path2D(), jx = (x, y) => x + (hash(x, y) - 0.5) * 0.26;
    for (const [k, list] of from) while (list.length) {
      let x = k % 1000, y = Math.floor(k / 1000); const pts = [[jx(x, y), y]], sx = x, sy = y;
      for (;;) { const l = from.get(y * 1000 + x), n = l.pop(); x = n[0]; y = n[1]; if (x === sx && y === sy) break; pts.push([jx(x, y), y]); }
      const n = pts.length, mid = i => [(pts[i % n][0] + pts[(i + 1) % n][0]) / 2, (pts[i % n][1] + pts[(i + 1) % n][1]) / 2];
      path.moveTo(...mid(0));
      for (let i = 1; i <= n; i++) path.quadraticCurveTo(...pts[i % n], ...mid(i));
      path.closePath();
    }
    return path; // the open space
  }

  function backdrop(g, x, y) {
    // Leftovers of the old post office, painted on the back wall.
    const d = Cave.depthAt(y), h = hash(x * 7 + 3, y * 13 + 5);
    g.save(); g.translate(x, y); g.lineWidth = 0.05; g.strokeStyle = tone('wall2', y); g.fillStyle = tone('wall2', y);
    if (d === 0) {
      if (h < 0.5) { g.fillRect(0, 0, 3.4, 3); g.fillStyle = tone('deep', y); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { g.globalAlpha = 0.55; g.fillRect(0.14 + i * 0.64, 0.14 + j * 0.7, 0.52, 0.56); if (hash(i + x, j + y) < 0.3) { g.globalAlpha = 0.5; g.fillStyle = '#c9b98f'; g.save(); g.translate(0.2 + i * 0.64, 0.5 + j * 0.7); g.rotate(-0.15); g.fillRect(0, 0, 0.42, 0.14); g.restore(); g.fillStyle = tone('deep', y); } } }
      else { g.beginPath(); g.arc(1.4, 1.4, 1.3, Math.PI, 0); g.lineTo(2.7, 4); g.lineTo(0.1, 4); g.fill(); g.globalAlpha = 0.5; g.fillStyle = tone('deep', y); g.beginPath(); g.arc(1.4, 1.5, 0.95, Math.PI, 0); g.lineTo(2.35, 4); g.lineTo(0.45, 4); g.fill(); }
    } else if (d === 1) {
      g.lineWidth = 0.42; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -1); g.lineTo(0, 1.4); g.quadraticCurveTo(0, 2.4, 1, 2.4); g.lineTo(3.2, 2.4); g.quadraticCurveTo(4, 2.4, 4, 3.4); g.lineTo(4, 5); g.stroke();
      g.globalAlpha = 0.35; g.strokeStyle = tone('rim', y); g.lineWidth = 0.06; g.beginPath(); g.moveTo(-0.1, -1); g.lineTo(-0.1, 1.4); g.moveTo(1, 2.28); g.lineTo(3.2, 2.28); g.stroke();
      g.globalAlpha = 0.6; g.fillStyle = tone('wall2', y); for (const [a, b] of [[0, 0.6], [2.1, 2.4]]) { g.beginPath(); g.arc(a, b, 0.34, 0, TAU); g.fill(); }
    } else {
      for (let i = 0; i < 4; i++) { g.globalAlpha = 0.55; g.beginPath(); const a = i * 1.05, r = 0.5 + hash(x + i, y) * 0.7; g.moveTo(a, 4); g.quadraticCurveTo(a - 0.4, 2, a + 0.3, 2.6 - r * 2); g.stroke(); g.beginPath(); g.ellipse(a + 0.3, 2.6 - r * 2, r * 0.8, r * 0.42, 0.2, 0, TAU); g.fill(); g.globalAlpha = 0.3; g.fillStyle = tone('rim', y); g.beginPath(); g.ellipse(a + 0.3, 2.5 - r * 2, r * 0.5, r * 0.16, 0.2, 0, TAU); g.fill(); g.fillStyle = tone('wall2', y); }
    }
    g.restore();
  }

  function chunk(cx, cy) {
    const key = cx + ',' + cy; let c = chunks.get(key);
    if (c) { chunks.delete(key); chunks.set(key, c); return c; }
    c = document.createElement('canvas'); c.width = c.height = CH * chunkPx;
    const g = c.getContext('2d'), x0 = cx * CH, y0 = cy * CH;
    g.scale(chunkPx, chunkPx); g.translate(-x0, -y0);
    const grad = k => { const q = g.createLinearGradient(0, y0, 0, y0 + CH); for (let i = 0; i <= 4; i++) q.addColorStop(i / 4, tone(k, y0 + i * CH / 4)); return q; };
    g.fillStyle = grad('rock'); g.fillRect(x0, y0, CH, CH);
    // Rock texture: loose brush marks and buried stones.
    g.lineCap = 'round';
    for (let y = y0 - 1; y <= y0 + CH; y++) for (let x = x0 - 1; x <= x0 + CH; x++) {
      const h = hash(x, y), k = hash(y, x);
      g.strokeStyle = g.fillStyle = tone('deep', y); g.globalAlpha = 0.45;
      if (h < 0.4) { g.lineWidth = 0.09; g.beginPath(); g.moveTo(x + k, y + 0.3); g.quadraticCurveTo(x + k + 0.4, y + 0.2, x + k + 0.7, y + 0.5); g.stroke(); }
      else if (h < 0.52) { g.beginPath(); g.ellipse(x + k, y + 0.5, 0.2 + h * 0.4, 0.16 + h * 0.2, k * 3, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1;
    // The open space, with its back wall.
    g.save(); g.clip(outline, 'evenodd');
    g.fillStyle = grad('wall'); g.fillRect(x0, y0, CH, CH);
    for (let y = y0 - 1; y <= y0 + CH; y++) for (let x = x0 - 1; x <= x0 + CH; x++) { const h = hash(x + 91, y + 17); if (h < 0.35) { g.globalAlpha = 0.4; g.fillStyle = tone('wall2', y); g.beginPath(); g.ellipse(x + h * 2, y + 0.5, 0.5 + h, 0.3 + h * 0.6, h * 9, 0, TAU); g.fill(); } }
    g.globalAlpha = 1;
    for (const R of cave.rooms) for (let x = R.a + 1; x < R.b - 3; x += 6) { const y = R.base - 4; if (y < y0 + CH + 6 && y > y0 - 7 && x < x0 + CH + 5 && x > x0 - 6 && hash(x, y) < 0.75) backdrop(g, x + hash(y, x) * 2, y); }
    g.strokeStyle = grad('deep'); g.globalAlpha = 0.55; g.lineWidth = 0.7; g.stroke(outline); g.globalAlpha = 1;
    g.restore();
    // Growth along the floors, drips along the ceilings.
    for (let y = y0 - 1; y <= y0 + CH + 1; y++) for (let x = x0 - 1; x <= x0 + CH; x++) {
      const here = Cave.solid(cave, x, y); if (!here) continue;
      const d = Cave.depthAt(y), h = hash(x + 5, y + 9);
      if (!Cave.solid(cave, x, y - 1) && Cave.at(cave, x, y - 1) !== Cave.WATER) {
        const l = Cave.solid(cave, x - 1, y) && !Cave.solid(cave, x - 1, y - 1) ? 0 : 0.14, r = Cave.solid(cave, x + 1, y) && !Cave.solid(cave, x + 1, y - 1) ? 1 : 0.86;
        g.fillStyle = tone('rim2', y); g.beginPath(); g.moveTo(x + l, y - 0.03); g.lineTo(x + r, y - 0.03); g.lineTo(x + r, y + 0.16); g.quadraticCurveTo(x + 0.75, y + 0.2 + h * 0.2, x + 0.5, y + 0.17); g.quadraticCurveTo(x + 0.25, y + 0.42 - h * 0.2, x + l, y + 0.16); g.fill();
        g.fillStyle = tone('rim', y); g.fillRect(x + l, y - 0.04, r - l, 0.1);
        g.strokeStyle = tone('rim', y); g.lineWidth = 0.055;
        if (d === 0 && h < 0.7) for (let i = 0; i < 4; i++) { const a = x + 0.15 + i * 0.22, t = 0.12 + hash(x * 4 + i, y) * 0.24; g.beginPath(); g.moveTo(a, y); g.quadraticCurveTo(a, y - t, a + (h - 0.35) * 0.4, y - t); g.stroke(); }
        if (d === 1 && h < 0.35) { g.fillStyle = tone('rim', y); for (let i = 0; i < 2; i++) { const a = x + 0.3 + i * 0.32, t = 0.2 + hash(x + i, y) * 0.3; g.beginPath(); g.moveTo(a - 0.09, y); g.lineTo(a + 0.05, y - t); g.lineTo(a + 0.12, y); g.fill(); } }
        if (d === 2 && h < 0.5) for (let i = 0; i < 3; i++) { const a = x + 0.2 + i * 0.3, t = 0.14 + hash(x + i, y) * 0.26; g.beginPath(); g.moveTo(a, y); g.lineTo(a, y - t); g.stroke(); g.fillStyle = i % 2 ? tone('rim', y) : '#ff8f6b'; g.beginPath(); g.arc(a, y - t, 0.07, 0, TAU); g.fill(); }
      }
      if (!Cave.solid(cave, x, y + 1) && h < 0.6) {
        const t = 0.2 + h * 0.6; g.fillStyle = d === 1 ? tone('rim2', y) : tone('rock', y); g.strokeStyle = INK; g.lineWidth = 0.05;
        g.beginPath(); g.moveTo(x + 0.2, y + 0.95); g.quadraticCurveTo(x + 0.42, y + 1.1, x + 0.5, y + 1 + t); g.quadraticCurveTo(x + 0.6, y + 1.1, x + 0.8, y + 0.95); g.fill(); g.stroke();
      }
    }
    g.strokeStyle = INK; g.lineWidth = 0.085; g.lineJoin = 'round'; g.stroke(outline);
    chunks.set(key, c);
    if (chunks.size > 34) chunks.delete(chunks.keys().next().value);
    return c;
  }

  function setCave(c) { cave = c; outline = trace(c); chunks.clear(); cam.x = c.lift.x; cam.y = c.lift.y - 2; }

  // ---- Small drawing helpers ----
  function shape(g, fill, fn, lw) { g.beginPath(); fn(); if (fill) { g.fillStyle = fill; g.fill(); } if (lw !== 0) { g.strokeStyle = INK; g.lineWidth = lw || 0.055; g.stroke(); } }
  function limb(g, pts, w, col) { g.lineCap = g.lineJoin = 'round'; for (const [lw, c] of [[w + 0.09, INK], [w, col]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) g.lineTo(...pts[i]); g.stroke(); } }
  const box = (g, x, y, w, h, r) => { g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

  const STAMP = ['#7fae5a', '#7fae5a', '#5f9fd8', '#e08a3c', '#c8445a'];
  function parcel(g, x, y, q, s) {
    g.save(); g.translate(x, y); g.scale(s || 1, s || 1);
    if (q.final) {
      g.rotate(-0.08); shape(g, '#fff6df', () => box(g, -0.4, -0.55, 0.8, 0.52, 0.04)); shape(g, null, () => { g.moveTo(-0.4, -0.53); g.lineTo(0, -0.24); g.lineTo(0.4, -0.53); }, 0.04); shape(g, '#d2392f', () => g.arc(0, -0.24, 0.12, 0, TAU), 0.04);
    } else {
      const w = 0.56 + (q.value - 1) * 0.05, h = 0.42 + (q.id % 3) * 0.05;
      shape(g, ['#cf9f62', '#d9b07a', '#b98550'][q.id % 3], () => box(g, -w / 2, -h, w, h, 0.05));
      g.strokeStyle = '#7a4a2a'; g.lineWidth = 0.045; g.beginPath(); g.moveTo(-w * 0.12, -h); g.lineTo(-w * 0.12, 0); g.moveTo(-w / 2, -h * 0.5); g.lineTo(w / 2, -h * 0.5); g.stroke();
      shape(g, STAMP[Math.min(4, q.value)], () => g.rect(w * 0.14, -h * 0.9, 0.15, 0.17), 0.025);
    }
    g.restore();
  }
  // Draws one pack item in a box one unit wide, standing on y = 0.
  function icon(g, kind) {
    g.lineCap = g.lineJoin = 'round';
    if (kind === 'bandage') { shape(g, '#f3ead6', () => g.ellipse(0, -0.26, 0.27, 0.24, 0, 0, TAU)); shape(g, '#d8cbb0', () => g.ellipse(0, -0.26, 0.1, 0.09, 0, 0, TAU), 0.04); shape(g, '#f3ead6', () => { g.moveTo(0.1, -0.05); g.lineTo(0.42, -0.02); g.lineTo(0.42, -0.14); g.lineTo(0.22, -0.18); }, 0.045); }
    if (kind === 'splint') { limb(g, [[-0.22, -0.06], [0.1, -0.6]], 0.1, '#c28b4e'); limb(g, [[-0.02, -0.02], [0.3, -0.56]], 0.1, '#a87038'); limb(g, [[-0.16, -0.24], [0.14, -0.1]], 0.05, '#f3ead6'); limb(g, [[0, -0.52], [0.3, -0.38]], 0.05, '#f3ead6'); }
    if (kind === 'cleaner') { shape(g, '#5bb6b0', () => box(g, -0.2, -0.44, 0.4, 0.44, 0.07)); shape(g, '#e9e0cc', () => g.rect(-0.08, -0.6, 0.16, 0.16)); shape(g, '#fff6df', () => g.rect(-0.2, -0.32, 0.4, 0.2), 0.03); g.fillStyle = '#c8442f'; g.fillRect(-0.03, -0.3, 0.06, 0.16); g.fillRect(-0.08, -0.25, 0.16, 0.06); }
    if (kind === 'pills') { shape(g, '#e8b43c', () => box(g, -0.17, -0.42, 0.34, 0.42, 0.06)); shape(g, '#fff6df', () => box(g, -0.2, -0.54, 0.4, 0.15, 0.04)); shape(g, '#fff6df', () => g.ellipse(0.3, -0.06, 0.1, 0.06, 0.3, 0, TAU), 0.035); }
    if (kind === 'tin') { shape(g, '#a9b6bd', () => { g.moveTo(-0.24, -0.45); g.lineTo(-0.24, -0.06); g.quadraticCurveTo(0, 0.05, 0.24, -0.06); g.lineTo(0.24, -0.45); g.closePath(); }); shape(g, '#d5653b', () => g.rect(-0.24, -0.36, 0.48, 0.2), 0.035); shape(g, '#d9e2e6', () => g.ellipse(0, -0.45, 0.24, 0.08, 0, 0, TAU), 0.045); }
    if (kind === 'oil') { shape(g, '#d98a2b', () => { g.moveTo(-0.22, 0); g.lineTo(-0.22, -0.36); g.lineTo(-0.06, -0.48); g.lineTo(-0.06, -0.6); g.lineTo(0.08, -0.6); g.lineTo(0.08, -0.48); g.lineTo(0.22, -0.36); g.lineTo(0.22, 0); g.closePath(); }); shape(g, '#ffd36b', () => { g.moveTo(0, -0.34); g.quadraticCurveTo(0.14, -0.16, 0, -0.08); g.quadraticCurveTo(-0.14, -0.16, 0, -0.34); }, 0.03); }
    if (kind === 'pebble') { shape(g, '#9aa3a8', () => g.ellipse(-0.05, -0.14, 0.2, 0.14, -0.2, 0, TAU)); shape(g, '#c3cacd', () => g.ellipse(0.14, -0.09, 0.12, 0.09, 0.2, 0, TAU), 0.045); }
  }

  // ---- The courier ----
  function courier(g, w, time) {
    const p = w.p, b = w.body, P = b.parts, f = p.face, sp = Math.abs(p.vx), lame = P.legL.broken || P.legR.broken;
    const out = b.faint > 0 || (w.over && !w.over.home) || p.stun > 0.25;
    g.save(); g.translate(p.x, p.y);
    if (out) { g.translate(0, -0.18); g.rotate(-f * 1.45); g.translate(0, 0.1); }
    g.scale(f, 1);
    const climb = !!p.vine, air = !p.ground && !climb && !p.mantle, ph = climb ? p.step * 3.4 : p.step * 2.9;
    const walk = p.ground && sp > 0.25, bob = walk ? Math.abs(Math.sin(ph)) * 0.05 * (lame ? 2 : 1) : Math.sin(time * 2.2) * 0.012;
    const busy = p.treat ? 0.14 : 0, hip = -0.42 + busy - bob, lean = walk ? 0.05 * Math.min(1, sp / 4) : 0;
    const coat = b.coat ? '#8c5a3c' : '#3f5f86', dark = b.coat ? '#6d4329' : '#2f4868', skin = '#f3cda6';

    // Parcels ride on the back, so you can see what you stand to lose.
    let sy = hip - 0.12; const pile = w.carried.filter(q => !q.final);
    for (let i = 0; i < pile.length; i++) { parcel(g, -0.34 - (i % 2) * 0.05, sy + 0.12, pile[i], 0.62); sy -= 0.23; }

    const leg = (k, off, front) => {
      const q = P[k]; let s = walk ? Math.sin(ph + off) : 0, x = front ? 0.09 : -0.09, fx = x + s * 0.24, fy = walk ? -Math.max(0, Math.cos(ph + off)) * 0.16 : 0;
      if (q.broken && walk) { fx = x + 0.04; fy = 0; }
      if (air) { fx = x + (front ? 0.14 : -0.1); fy = p.vy < 0 ? -0.1 : 0.02; }
      if (climb) { fx = x + 0.05; fy = -0.12 + Math.sin(ph + off) * 0.12; }
      const kx = (x + fx) / 2 + 0.05 + busy, ky = (hip + fy) / 2 + 0.02;
      limb(g, [[x, hip], [kx, ky], [fx, fy - 0.07]], 0.13, front ? '#4b4a5e' : '#3a3a4c');
      shape(g, front ? '#7a4a2a' : '#5f3820', () => { g.moveTo(fx - 0.09, fy - 0.12); g.lineTo(fx + 0.07, fy - 0.12); g.quadraticCurveTo(fx + 0.2, fy - 0.08, fx + 0.17, fy); g.lineTo(fx - 0.09, fy); g.closePath(); }, 0.045);
      wrap(q, kx, ky, (fx - x) * 0.6);
    };
    const wrap = (q, x, y, slant) => {
      if (q.splinted) { limb(g, [[x - 0.09, y - 0.14], [x - 0.07, y + 0.15]], 0.04, '#d9a565'); limb(g, [[x + 0.09, y - 0.14], [x + 0.1, y + 0.15]], 0.04, '#d9a565'); }
      if (q.bandaged || q.splinted) limb(g, [[x - 0.07, y - 0.02], [x + 0.08, y + 0.02 + slant * 0.1]], 0.08, '#f7f0df');
      else if (q.cut) { g.fillStyle = '#c4342e'; g.beginPath(); g.ellipse(x, y, 0.07, 0.05 + q.cut * 0.02, 0.4, 0, TAU); g.fill(); }
    };
    leg('legL', Math.PI, false);
    // Far arm
    const armY = hip - 0.36; let hx, hy;
    const arm = (k, x, tx, ty, col) => { const ex = (x + tx) / 2 - 0.02, ey = Math.max(armY, ty) - Math.abs(armY - ty) * 0.35 + 0.08; limb(g, [[x, armY], [ex, ey], [tx, ty]], 0.12, col); shape(g, '#c8963f', () => g.arc(tx, ty, 0.07, 0, TAU), 0.04); wrap(P[k], ex, ey, 0); };
    if (climb) arm('armL', -0.02, 0.1, armY - 0.18 - Math.sin(ph) * 0.16, dark); else if (air && p.vy > 4) arm('armL', -0.05, -0.32, armY - 0.25, dark); else arm('armL', -0.05, -0.12 - Math.sin(ph) * (walk ? 0.16 : 0), armY + 0.28, dark);
    // Coat
    g.save(); g.translate(0, hip); g.rotate(lean);
    shape(g, coat, () => { g.moveTo(-0.15, -0.45); g.quadraticCurveTo(-0.24, -0.1, -0.25, 0.1); g.quadraticCurveTo(0, 0.17, 0.25, 0.09); g.quadraticCurveTo(0.2, -0.2, 0.15, -0.45); g.closePath(); });
    g.strokeStyle = dark; g.lineWidth = 0.04; g.beginPath(); g.moveTo(0.06, -0.38); g.lineTo(0.09, 0.1); g.stroke();
    g.fillStyle = '#e8c25a'; for (const y of [-0.28, -0.13, 0.01]) { g.beginPath(); g.arc(0.14, y, 0.025, 0, TAU); g.fill(); }
    if (P.chest.cut || P.chest.hurt > 50) { g.fillStyle = '#c4342e'; g.globalAlpha = 0.8; g.beginPath(); g.ellipse(-0.05, -0.2, 0.08, 0.06, 0, 0, TAU); g.fill(); g.globalAlpha = 1; }
    limb(g, [[-0.13, -0.42], [0.2, 0.02]], 0.05, '#8a5a34');
    g.restore();
    leg('legR', 0, true);
    // Head
    const hy0 = hip - 0.72, tilt = p.treat ? 0.25 : b.faint > 0 ? 0.2 : lean * 0.6 - (p.vy > 6 ? 0.2 : 0);
    g.save(); g.translate(0.03 + lean, hy0 + 0.06); g.rotate(tilt);
    shape(g, '#5a3626', () => { g.ellipse(-0.07, 0, 0.32, 0.3, 0, 0, TAU); });
    shape(g, skin, () => { g.ellipse(0.04, 0.03, 0.27, 0.25, 0, 0, TAU); });
    g.fillStyle = 'rgba(224,110,84,.45)'; g.beginPath(); g.ellipse(0.17, 0.12, 0.06, 0.035, 0, 0, TAU); g.ellipse(-0.06, 0.12, 0.05, 0.035, 0, 0, TAU); g.fill();
    const hurt = Body.pain(b) > 38, blink = (time * 0.31) % 1 < 0.035;
    g.strokeStyle = g.fillStyle = INK; g.lineWidth = 0.04; g.lineCap = 'round';
    for (const ex of [0.0, 0.18]) { g.beginPath(); if (out) { g.moveTo(ex - 0.04, 0); g.lineTo(ex + 0.04, 0.06); g.moveTo(ex + 0.04, 0); g.lineTo(ex - 0.04, 0.06); g.stroke(); } else if (blink || p.dizzy > 0 && Math.sin(time * 9) > 0) { g.moveTo(ex - 0.035, 0.03); g.lineTo(ex + 0.035, 0.03); g.stroke(); } else { g.ellipse(ex, 0.03, 0.034, 0.055, 0, 0, TAU); g.fill(); } }
    if (hurt) { g.beginPath(); g.moveTo(-0.05, -0.07); g.lineTo(0.04, -0.045); g.moveTo(0.23, -0.07); g.lineTo(0.15, -0.045); g.stroke(); }
    g.beginPath(); if (hurt) { g.moveTo(0.06, 0.17); g.quadraticCurveTo(0.1, 0.13, 0.14, 0.17); } else { g.moveTo(0.06, 0.14); g.quadraticCurveTo(0.1, 0.17, 0.14, 0.14); } g.stroke();
    if (P.head.cut && !P.head.bandaged) { g.strokeStyle = '#c4342e'; g.lineWidth = 0.045; g.beginPath(); g.moveTo(0.1, 0.1); g.lineTo(0.1, 0.16 + P.head.cut * 0.03); g.stroke(); }
    if (P.head.bandaged) limb(g, [[-0.22, -0.08], [0.28, -0.06]], 0.08, '#f7f0df');
    if (b.helmet) { shape(g, '#d9b13b', () => { g.arc(-0.01, -0.09, 0.32, Math.PI, 0); g.lineTo(0.42, -0.06); g.lineTo(-0.36, -0.06); g.closePath(); }); shape(g, '#fff3b8', () => g.arc(0.2, -0.24, 0.07, 0, TAU), 0.04); }
    else { shape(g, '#c8442f', () => { g.moveTo(-0.32, -0.08); g.quadraticCurveTo(-0.46, -0.4, -0.06, -0.42); g.quadraticCurveTo(0.36, -0.42, 0.29, -0.1); g.closePath(); }); shape(g, '#7e2320', () => { g.moveTo(0.02, -0.12); g.quadraticCurveTo(0.34, -0.18, 0.44, -0.03); g.quadraticCurveTo(0.24, -0.06, 0.02, -0.05); g.closePath(); }, 0.045); shape(g, '#e8c25a', () => box(g, 0.07, -0.33, 0.14, 0.11, 0.02), 0.03); }
    g.restore();
    // Scarf, trailing behind
    const flap = Math.sin(time * 7) * 0.05 + Math.min(0.25, sp * 0.05), rise = Math.max(-0.2, Math.min(0.3, -p.vy * 0.03));
    limb(g, [[-0.08, hip - 0.45], [-0.28 - flap, hip - 0.4 + rise * -1], [-0.45 - flap, hip - 0.3 - rise - flap]], 0.09, '#eed9a0');
    limb(g, [[-0.13, hip - 0.46], [0.15, hip - 0.45]], 0.12, '#f4e3b2');
    // Near arm with the lamp
    if (climb) { hx = 0.12; hy = armY - 0.18 + Math.sin(ph) * 0.16; } else if (p.treat) { hx = 0.2; hy = armY + 0.22 + Math.sin(time * 14) * 0.03; } else { hx = 0.3; hy = armY + 0.02 + (walk ? Math.sin(ph) * 0.03 : 0); }
    const lp = [hx + (climb ? 0.02 : 0.16), hy - (climb ? 0.02 : 0.06)];
    if (!climb) limb(g, [[hx - 0.03, hy + 0.06], [hx + 0.17, hy - 0.16]], 0.045, '#8a5a34');
    arm('armR', 0.06, hx, hy, coat);
    const L = climb ? [-0.22, hip + 0.02] : [lp[0], lp[1] - 0.03], on = World.lampLevel(w);
    g.save(); g.translate(L[0], L[1]); g.rotate(Math.sin(time * 3) * 0.08 + (walk ? Math.sin(ph) * 0.12 : 0));
    shape(g, on === 'off' ? '#4a4a50' : on === 'dim' ? '#d98a2b' : '#ffe28a', () => box(g, -0.09, 0.05, 0.18, 0.2, 0.04), 0.045);
    if (on !== 'off') { g.fillStyle = '#fff8dd'; g.beginPath(); g.ellipse(0, 0.16, 0.035, 0.06, 0, 0, TAU); g.fill(); }
    shape(g, '#59616b', () => { g.moveTo(-0.11, 0.06); g.lineTo(0, -0.05); g.lineTo(0.11, 0.06); g.closePath(); }, 0.04); shape(g, '#59616b', () => g.rect(-0.11, 0.24, 0.22, 0.05), 0.04);
    g.restore(); g.restore();
    p.lampAt = [p.x + f * L[0], p.y + L[1] + 0.15];
  }

  // ---- Creatures ----
  function listener(g, c, time) {
    const bite = c.mode === 'bite', walk = Math.abs(c.vx) > 0.3, ph = c.x * 3.2;
    g.save(); g.translate(c.x, c.y); g.scale(c.face, 1); if (bite) g.translate(0, Math.sin(time * 60) * 0.02);
    const body = '#e6dccb', shade = '#b9a996';
    for (const [x, o, far] of [[-0.42, 0, 1], [0.3, 2, 1], [-0.5, Math.PI, 0], [0.22, 5, 0]]) { const s = walk ? Math.sin(ph + o) * 0.22 : 0, l = walk ? Math.max(0, Math.cos(ph + o)) * 0.14 : 0; limb(g, [[x, -0.62], [x + (x < 0 ? -0.16 : 0.14) + s * 0.4, -0.36], [x + s, -0.03 - l]], 0.1, far ? shade : body); }
    shape(g, body, () => { g.moveTo(-0.62, -0.62); g.quadraticCurveTo(-0.5, -1, 0, -0.9); g.quadraticCurveTo(0.42, -0.95, 0.42, -0.62); g.quadraticCurveTo(0, -0.42, -0.62, -0.62); });
    g.strokeStyle = shade; g.lineWidth = 0.05; for (const x of [-0.35, -0.18, 0]) { g.beginPath(); g.moveTo(x, -0.86); g.quadraticCurveTo(x + 0.06, -0.72, x, -0.58); g.stroke(); }
    g.translate(0.46, bite ? -1.05 : -0.84); g.rotate(bite ? -0.35 : Math.sin(time * 1.3 + c.id) * 0.1);
    // Ears like old gramophone horns, turned to whatever it heard.
    const perk = c.mode === 'hunt' ? 0.35 : 0;
    for (const [r, far] of [[-2.35 + perk, 1], [-1.35 + perk, 0]]) { g.save(); g.rotate(r + Math.PI / 2); shape(g, far ? shade : body, () => { g.moveTo(-0.05, 0); g.quadraticCurveTo(-0.07, -0.4, -0.3, -0.62); g.lineTo(0.3, -0.62); g.quadraticCurveTo(0.07, -0.4, 0.05, 0); g.closePath(); }); shape(g, '#c9684c', () => g.ellipse(0, -0.62, 0.3, 0.1, 0, 0, TAU), 0.05); g.restore(); }
    shape(g, body, () => { g.moveTo(-0.24, -0.02); g.quadraticCurveTo(-0.18, -0.26, 0.14, -0.2); g.quadraticCurveTo(0.52, -0.12, 0.56, 0.02); g.quadraticCurveTo(0.2, 0.08, -0.1, 0.18); g.closePath(); });
    const open = bite ? 0.5 : 0.06; g.save(); g.translate(-0.02, 0.06); g.rotate(open); shape(g, body, () => { g.moveTo(-0.12, 0); g.lineTo(0.5, 0.02); g.quadraticCurveTo(0.3, 0.17, -0.06, 0.15); g.closePath(); }); if (bite) { g.fillStyle = '#fff'; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0.1 + i * 0.1, 0.02); g.lineTo(0.14 + i * 0.1, -0.09); g.lineTo(0.18 + i * 0.1, 0.02); g.fill(); } } g.restore();
    g.strokeStyle = shade; g.lineWidth = 0.035; g.beginPath(); g.moveTo(0.06, -0.1); g.quadraticCurveTo(0.13, -0.05, 0.2, -0.09); g.stroke();
    g.restore();
  }
  function thief(g, c, time) {
    const ph = c.x * 5, walk = Math.abs(c.vx) > 0.4, dazed = c.mode === 'stunned', hop = walk ? Math.abs(Math.sin(ph)) * 0.12 : 0;
    g.save(); g.translate(c.x, c.y - hop); g.scale(c.face, 1); if (dazed) g.rotate(Math.sin(time * 8) * 0.1);
    for (let i = 0; i < 5; i++) shape(g, i % 2 ? '#f0dcb4' : '#6b4638', () => g.ellipse(-0.36 - i * 0.1, -0.25 - i * i * 0.035 - Math.sin(time * 4 + i) * 0.02, 0.12, 0.1, 0.5, 0, TAU), 0.045);
    if (c.hold) parcel(g, 0.02, -0.68, c.hold, 0.7);
    for (const x of [-0.17, 0.14]) shape(g, '#6b4638', () => g.ellipse(x + (walk ? Math.sin(ph * 2 + x * 9) * 0.1 : 0), -0.05, 0.1, 0.06, 0, 0, TAU), 0.045);
    shape(g, '#9c6b4f', () => { g.ellipse(0, -0.36, 0.36, 0.34, 0, 0, TAU); }); shape(g, '#f0dcb4', () => g.ellipse(0.1, -0.26, 0.2, 0.18, 0, 0, TAU), 0);
    for (const x of [-0.18, 0.2]) shape(g, '#9c6b4f', () => { g.moveTo(x - 0.1, -0.62); g.lineTo(x + 0.02, -0.86); g.lineTo(x + 0.12, -0.6); }, 0.05);
    for (const x of [0.02, 0.25]) { shape(g, '#fff6df', () => g.arc(x, -0.45, 0.11, 0, TAU), 0.04); g.fillStyle = INK; g.beginPath(); g.arc(x + 0.02 + (dazed ? Math.sin(time * 9 + x * 20) * 0.04 : 0), -0.45, 0.06, 0, TAU); g.fill(); }
    shape(g, '#3b2620', () => g.ellipse(0.17, -0.33, 0.05, 0.035, 0, 0, TAU), 0);
    if (c.hold) for (const x of [-0.24, 0.26]) limb(g, [[x, -0.45], [x * 0.7, -0.74]], 0.07, '#6b4638');
    g.restore();
  }
  function gloom(g, c, time) {
    g.save(); g.translate(c.x, c.y); const q = c.seed;
    for (const [s, a] of [[1.25, 0.25], [1, 0.9]]) { g.globalAlpha = a; g.fillStyle = '#0a0812'; g.beginPath(); g.moveTo(-0.5 * s, 0); g.bezierCurveTo(-0.55 * s, -0.85 * s, 0.55 * s, -0.85 * s, 0.5 * s, 0); for (let i = 5; i >= -5; i--) g.lineTo(i * 0.1 * s, (i % 2 ? 0.75 : 0.42) * s + Math.sin(time * 3 + i + q) * 0.1); g.closePath(); g.fill(); }
    g.globalAlpha = 0.8; g.strokeStyle = '#4a3a68'; g.lineWidth = 0.04; g.beginPath(); g.arc(0, -0.12, 0.44, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.restore();
  }
  function shine(g, w, time) {
    for (const c of w.creatures) {
      const d = Math.hypot(c.x - w.p.x, c.y - w.p.y); if (d > 13) continue;
      g.globalAlpha = Math.min(1, (13 - d) / 5) * (c.kind === 'gloom' ? 0.95 : 0.55);
      if (c.kind === 'gloom') { const o = c.mode === 'touch' ? 0.13 : 0.095, bl = (time * 0.4 + c.seed) % 1 < 0.05 ? 0.15 : 1; g.strokeStyle = c.mode === 'flee' ? '#9d8fc4' : '#f1ecff'; g.lineWidth = 0.05; for (const x of [-0.16, 0.16]) { g.beginPath(); g.ellipse(c.x + x + c.face * 0.06, c.y - 0.18, o, o * bl, 0, 0, TAU); g.stroke(); } }
      if (c.kind === 'thief' && d > 3.4) { g.fillStyle = '#ffe9a8'; for (const x of [0.02, 0.25]) { g.beginPath(); g.arc(c.x + x * c.face, c.y - 0.45, 0.05, 0, TAU); g.fill(); } }
    }
    g.globalAlpha = 1;
  }

  // ---- Light ----
  // Walks a line through the grid and says how far light gets.
  function ray(x, y, a, max) {
    const dx = Math.cos(a), dy = Math.sin(a); let cx = Math.floor(x), cy = Math.floor(y);
    const sx = Math.sign(dx), sy = Math.sign(dy), ix = Math.abs(1 / dx), iy = Math.abs(1 / dy);
    let tx = dx > 0 ? (cx + 1 - x) * ix : (x - cx) * ix, ty = dy > 0 ? (cy + 1 - y) * iy : (y - cy) * iy, t = 0;
    while (t < max) { if (tx < ty) { t = tx; tx += ix; cx += sx; } else { t = ty; ty += iy; cy += sy; } if (Cave.solid(cave, cx, cy)) return Math.min(max, t + 0.55); }
    return max;
  }
  function light(x, y, r, power, core) {
    const g = lx, q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(0,0,0,${power})`); q.addColorStop(core || 0.45, `rgba(0,0,0,${power * 0.86})`); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.beginPath();
    if (Cave.solid(cave, Math.floor(x), Math.floor(y))) { g.arc(x, y, Math.min(r, 1.6), 0, TAU); } else for (let i = 0; i < 150; i++) { const a = i / 150 * TAU, d = ray(x, y, a + 1e-4, r); g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
    g.fill();
  }

  function frame(w, time, dt, view) {
    view = view || {}; tick = time;
    const p = w.p, busy = view.shift || 0;
    cam.sx += (busy - cam.sx) * Math.min(1, dt * 6);
    cam.look += ((view.look || 0) * 3.2 - cam.look) * Math.min(1, dt * 4);
    const tx = p.x + p.face * 0.9, ty = p.y - 1.4 + cam.look + Math.max(0, Math.min(2, p.vy * 0.12));
    cam.x += (tx - cam.x) * Math.min(1, dt * 3.2); cam.y += (ty - cam.y) * Math.min(1, dt * 6);
    if (Math.hypot(tx - cam.x, ty - cam.y) > 16) { cam.x = tx; cam.y = ty; }
    cam.shake = Math.max(w.quake * 0.16, cam.shake - dt * 0.6);
    const vw = W / tile, vh = H / tile;
    let ox = cam.x - vw / 2 + cam.sx * vw, oy = cam.y - vh * 0.52;
    ox += Math.sin(time * 61) * cam.shake; oy += Math.cos(time * 53) * cam.shake;
    ox = Math.round(ox * tile * dpr) / (tile * dpr); oy = Math.round(oy * tile * dpr) / (tile * dpr);
    const on = (x, y, m) => x > ox - m && x < ox + vw + m && y > oy - m && y < oy + vh + m, g = ctx, S = tile * dpr;

    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0b0f15'; g.fillRect(0, 0, cv.width, cv.height);
    let made = 0;
    for (let cy = Math.max(0, Math.floor(oy / CH)); cy <= Math.floor((oy + vh) / CH) && cy * CH < Cave.H; cy++) for (let cx = Math.max(0, Math.floor(ox / CH)); cx <= Math.floor((ox + vw) / CH) && cx * CH < Cave.W; cx++) {
      const x0 = Math.round((cx * CH - ox) * S), y0 = Math.round((cy * CH - oy) * S), x1 = Math.round(((cx + 1) * CH - ox) * S), y1 = Math.round(((cy + 1) * CH - oy) * S);
      g.drawImage(chunk(cx, cy), x0, y0, x1 - x0, y1 - y0); made++;
    }
    g.setTransform(S, 0, 0, S, -ox * S, -oy * S); g.lineCap = g.lineJoin = 'round';

    // The lift home
    const lf = cave.lift; if (on(lf.x, lf.y, 6)) {
      g.strokeStyle = '#20262e'; g.lineWidth = 0.09; g.beginPath(); g.moveTo(lf.x, 0); g.lineTo(lf.x, lf.y - 2.3); g.stroke();
      shape(g, '#59402c', () => box(g, lf.x - 0.95, lf.y - 0.14, 1.9, 0.16, 0.04)); shape(g, '#8a5a34', () => { g.moveTo(lf.x - 1, lf.y - 2.1); g.lineTo(lf.x, lf.y - 2.55); g.lineTo(lf.x + 1, lf.y - 2.1); g.closePath(); });
      for (const s of [-0.88, 0.88]) limb(g, [[lf.x + s, lf.y - 0.14], [lf.x + s, lf.y - 2.1]], 0.1, '#8a5a34');
      shape(g, '#c8442f', () => box(g, lf.x - 0.42, lf.y - 2.38, 0.84, 0.26, 0.05), 0.04); g.fillStyle = '#fff6df'; g.font = '0.2px Londrina, sans-serif'; g.textAlign = 'center'; g.fillText('POST', lf.x, lf.y - 2.18);
      shape(g, '#e8c25a', () => { g.moveTo(lf.x + 0.52, lf.y - 1.72); g.quadraticCurveTo(lf.x + 0.66, lf.y - 2.05, lf.x + 0.8, lf.y - 1.72); g.closePath(); }, 0.04);
    }
    for (const v of cave.vines) if (v.x > ox - 1 && v.x < ox + vw + 1 && v.y1 > oy && v.y0 < oy + vh) {
      const top = v.y0 - 0.2, col = tone('rim2', Math.max(v.y0, oy)), pull = p.vine === v ? 0.05 : 0;
      for (const [lw, c, o] of [[0.21, INK, 0], [0.12, '#7d5a3a', 0], [0.05, '#b08a5a', -0.03]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(v.x + o, top); for (let y = Math.max(top, oy - 2); y <= Math.min(v.y1, oy + vh + 2); y += 0.5) g.lineTo(v.x + o + Math.sin(y * 1.7 + time * 0.8) * (0.05 + pull), y); g.stroke(); }
      for (let y = Math.ceil(Math.max(top + 0.5, oy - 1)); y < Math.min(v.y1, oy + vh + 1); y++) { const s = y % 2 ? 1 : -1, x = v.x + Math.sin(y * 1.7 + time * 0.8) * 0.05; shape(g, col, () => { g.moveTo(x, y); g.quadraticCurveTo(x + s * 0.12, y - 0.24, x + s * 0.34, y - 0.12); g.quadraticCurveTo(x + s * 0.2, y + 0.08, x, y); }, 0.04); }
    }
    for (const q of cave.planks) if (!q.gone && on(q.x0 + 1, q.y, 3)) {
      const j = q.t ? Math.sin(time * 70) * 0.03 : 0;
      for (let i = 0; i < 2; i++) shape(g, q.weak ? '#8b7f6e' : '#a8743f', () => box(g, q.x0 - 0.12 + i * 1.12, q.y + j - 0.01, 1.1, 0.17, 0.03), 0.05);
      if (q.weak) { g.strokeStyle = INK; g.lineWidth = 0.04; g.beginPath(); g.moveTo(q.x0 + 0.4, q.y); g.lineTo(q.x0 + 0.5, q.y + 0.08); g.lineTo(q.x0 + 0.42, q.y + 0.16); g.moveTo(q.x0 + 1.4, q.y); g.lineTo(q.x0 + 1.54, q.y + 0.07); g.lineTo(q.x0 + 1.46, q.y + 0.16); g.stroke(); }
    }
    for (const q of cave.glows) if (on(q.x, q.y, 1)) {
      const y = q.y, c = tone('glow', y), d = Cave.depthAt(y), sw = Math.sin(time * 1.2 + q.x) * 0.04;
      for (const [dx, h] of [[-0.18, 0.5], [0.04, 0.85], [0.24, 0.4]]) {
        const x = q.x + dx * q.s, t = h * q.s; g.strokeStyle = tone('rim2', y); g.lineWidth = 0.06; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x - 0.05, y - t * 0.5, x + sw, y - t); g.stroke();
        if (d === 0) shape(g, c, () => { g.arc(x + sw, y - t, 0.15 * q.s, Math.PI, 0); g.closePath(); }, 0.04);
        else if (d === 1) shape(g, c, () => { g.moveTo(x + sw, y - t - 0.24); g.lineTo(x + sw + 0.1, y - t); g.lineTo(x + sw, y - t + 0.12); g.lineTo(x + sw - 0.1, y - t); g.closePath(); }, 0.04);
        else shape(g, c, () => { for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.3; g.moveTo(x + sw, y - t); g.ellipse(x + sw + Math.cos(a) * 0.1, y - t + Math.sin(a) * 0.1, 0.08, 0.05, a, 0, TAU); } }, 0.03);
      }
    }
    for (const f of cave.camps) if (on(f.x, f.y, 2)) {
      for (const a of [-0.35, 0.3]) limb(g, [[f.x - 0.42, f.y - 0.05 - (a > 0 ? 0 : 0.12)], [f.x + 0.42, f.y - 0.05 - (a > 0 ? 0.12 : 0)]], 0.13, '#6d4329');
      for (const s of [-0.62, 0.62]) shape(g, tone('rock', f.y), () => g.ellipse(f.x + s, f.y - 0.08, 0.16, 0.12, 0, 0, TAU));
      if (f.lit > 0) for (const [s, c] of [[1, '#e2552d'], [0.7, '#ffa836'], [0.38, '#fff0a8']]) { const k = s * Math.min(1, 0.4 + f.lit / 15); g.fillStyle = c; g.beginPath(); g.moveTo(f.x - 0.34 * k, f.y - 0.1); g.quadraticCurveTo(f.x - 0.4 * k, f.y - 0.5 * k, f.x + Math.sin(time * 9 + s * 4) * 0.1, f.y - (0.95 + Math.sin(time * 13 + s) * 0.1) * k); g.quadraticCurveTo(f.x + 0.42 * k, f.y - 0.45 * k, f.x + 0.34 * k, f.y - 0.1); g.fill(); }
    }
    for (const q of cave.thorns) if (on(q.x, q.y, 1)) for (const [dx, h, a] of [[-0.28, 0.42, -0.3], [0, 0.6, 0.05], [0.26, 0.38, 0.35]]) shape(g, h > 0.5 ? '#ff9db0' : '#d85f84', () => { g.moveTo(q.x + dx - 0.12, q.y + 0.04); g.lineTo(q.x + dx + a * 0.5, q.y - h); g.lineTo(q.x + dx + 0.12, q.y + 0.04); g.closePath(); }, 0.045);
    for (const q of cave.items) if (on(q.x, q.y, 1)) { g.save(); g.translate(q.x, q.y); g.scale(0.85, 0.85); icon(g, q.kind); g.restore(); }
    for (const q of cave.parcels) if (on(q.x, q.y, 1)) parcel(g, q.x, q.y, q, 1);
    for (const q of cave.rocks) if (on(q.x, q.y, 2)) { const j = q.state === 1 ? Math.sin(time * 70) * 0.06 : 0; shape(g, tone('rim2', q.y), () => { g.moveTo(q.x - 0.38 + j, q.y - 0.08); g.lineTo(q.x + 0.38 + j, q.y - 0.08); g.lineTo(q.x + 0.18 + j, q.y + 0.5); g.lineTo(q.x + 0.02 + j, q.y + 0.95); g.lineTo(q.x - 0.2 + j, q.y + 0.45); g.closePath(); }, 0.07); g.strokeStyle = INK; g.lineWidth = 0.035; g.beginPath(); g.moveTo(q.x - 0.1 + j, q.y); g.lineTo(q.x + 0.02 + j, q.y + 0.25); g.lineTo(q.x - 0.06 + j, q.y + 0.45); g.stroke(); }
    for (const q of w.pebbles) shape(g, '#c3cacd', () => g.arc(q.x, q.y - 0.08, 0.1, 0, TAU), 0.04);
    for (const c of w.creatures) if (on(c.x, c.y, 2)) { if (c.kind === 'listener') listener(g, c, time); else if (c.kind === 'thief') thief(g, c, time); else gloom(g, c, time); }
    courier(g, w, time);
    // Water, in front of whoever is in it
    for (let y = Math.max(1, Math.floor(oy)); y < Math.min(Cave.H, oy + vh + 1); y++) for (let x = Math.max(0, Math.floor(ox)); x < Math.min(Cave.W, ox + vw + 1); x++) if (Cave.at(cave, x, y) === Cave.WATER) {
      const top = Cave.at(cave, x, y - 1) !== Cave.WATER; g.fillStyle = tone('glow', y); g.globalAlpha = 0.3;
      if (top) { const s = k => y + 0.14 + Math.sin(k * 2 + time * 1.8) * 0.045; g.beginPath(); g.moveTo(x, s(x)); g.quadraticCurveTo(x + 0.5, s(x + 0.5) * 2 - (s(x) + s(x + 1)) / 2, x + 1, s(x + 1)); g.lineTo(x + 1, y + 1.01); g.lineTo(x, y + 1.01); g.fill(); g.globalAlpha = 0.9; g.strokeStyle = '#eafff6'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(x, s(x)); g.quadraticCurveTo(x + 0.5, s(x + 0.5) * 2 - (s(x) + s(x + 1)) / 2, x + 1, s(x + 1)); g.stroke(); } else g.fillRect(x, y, 1, 1.01);
      g.globalAlpha = 1;
    }
    motes(g, w, time, ox, oy, vw, vh);
    for (const q of sparks) { g.globalAlpha = Math.max(0, q.t / q.life); g.fillStyle = q.c; g.beginPath(); g.arc(q.x, q.y, q.s, 0, TAU); g.fill(); } g.globalAlpha = 1;

    // Darkness, with the lamplight cut out of it
    const L = lx, k = tile / 4, [a, b2, t] = where(p.y), dk = PAL[a].dark.map((v, i) => Math.round(v + (PAL[b2].dark[i] - v) * t));
    L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'source-over'; L.clearRect(0, 0, lc.width, lc.height);
    L.fillStyle = `rgba(${dk},${view.title ? 0.86 : 0.93})`; L.fillRect(0, 0, lc.width, lc.height);
    L.setTransform(k, 0, 0, k, -ox * k, -oy * k); L.globalCompositeOperation = 'destination-out';
    const lev = World.lampLevel(w), at = p.lampAt && !Cave.solid(cave, Math.floor(p.lampAt[0]), Math.floor(p.lampAt[1])) ? p.lampAt : [p.x, p.y - 0.8];
    const low = w.body.oil < 15 && lev !== 'off' ? 0.85 + Math.sin(time * 17) * Math.sin(time * 5.3) * 0.12 : 1, r = World.LIGHT[lev] * (1 + Math.sin(time * 8) * 0.012) * low;
    light(at[0], at[1], Math.max(1.5, r * 1.12), lev === 'off' ? 0.45 : 1, 0.5);
    if (lev !== 'off') { const q = L.createRadialGradient(at[0], at[1], 0, at[0], at[1], r * 0.5); q.addColorStop(0, 'rgba(0,0,0,.5)'); q.addColorStop(1, 'rgba(0,0,0,0)'); L.fillStyle = q; L.beginPath(); L.arc(at[0], at[1], r * 0.5, 0, TAU); L.fill(); }
    for (const f of cave.camps) if (f.lit > 0 && on(f.x, f.y, 7)) light(f.x, f.y - 0.6, 5.5 * Math.min(1, 0.5 + f.lit / 20), 0.95);
    const pool = (x, y, rr, pw) => { const q = L.createRadialGradient(x, y, 0, x, y, rr); q.addColorStop(0, `rgba(0,0,0,${pw})`); q.addColorStop(1, 'rgba(0,0,0,0)'); L.fillStyle = q; L.beginPath(); L.arc(x, y, rr, 0, TAU); L.fill(); };
    for (const q of cave.glows) if (on(q.x, q.y, 3)) pool(q.x, q.y - 0.4, 2.1 * q.s, 0.62);
    for (const q of cave.parcels) if (q.final && on(q.x, q.y, 4)) pool(q.x, q.y - 0.3, 3.4, 0.9);
    if (on(lf.x, lf.y, 6)) pool(lf.x, lf.y - 1.4, 3.6, 0.7);
    g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(lc, 0, 0, cv.width, cv.height);
    g.setTransform(S, 0, 0, S, -ox * S, -oy * S);
    g.globalCompositeOperation = 'lighter';
    const warm = (x, y, rr, c, al) => { const q = g.createRadialGradient(x, y, 0, x, y, rr); q.addColorStop(0, `rgba(${c},${al})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); };
    if (lev !== 'off') warm(at[0], at[1], r * 0.75, '255,170,70', lev === 'bright' ? 0.27 : 0.18);
    for (const f of cave.camps) if (f.lit > 0 && on(f.x, f.y, 5)) warm(f.x, f.y - 0.5, 3.6, '255,130,50', 0.3);
    for (const q of cave.glows) if (on(q.x, q.y, 2)) warm(q.x, q.y - 0.5, 1.3 * q.s, [[90, 230, 170], [120, 200, 255], [255, 190, 80]][Cave.depthAt(q.y)], 0.22);
    g.globalCompositeOperation = 'source-over';
    shine(g, w, time);
    for (const q of cave.parcels) if (on(q.x, q.y, 1)) { const s = (time * 0.6 + q.id * 0.37) % 1; if (s < 0.25) { const z = Math.sin(s * 4 * Math.PI) * 0.17, x = q.x + 0.18, y = q.y - 0.45; g.fillStyle = '#fff3c4'; g.beginPath(); for (let i = 0; i < 8; i++) { const a2 = i * TAU / 8, rr = i % 2 ? z * 0.25 : z; g.lineTo(x + Math.cos(a2) * rr, y + Math.sin(a2) * rr); } g.fill(); } }
    // Sound you make, drawn as rings. Listeners hear what the ring touches.
    for (const n of w.noises) if (!n.quiet || n.r > 3) { const q = n.t / 0.6; g.globalAlpha = (1 - q) * (n.quiet ? 0.16 : 0.42); g.strokeStyle = '#fff6df'; g.lineWidth = 0.05; g.beginPath(); g.arc(n.x, n.y - 0.3, n.r * (0.15 + 0.85 * q), 0, TAU); g.stroke(); }
    g.globalAlpha = 1;
    if (p.treat) { const q = p.treat.t / p.treat.time; g.lineWidth = 0.16; g.strokeStyle = INK; g.beginPath(); g.arc(p.x, p.y - 2, 0.3, 0, TAU); g.stroke(); g.lineWidth = 0.09; g.strokeStyle = '#8fe08a'; g.beginPath(); g.arc(p.x, p.y - 2, 0.3, -Math.PI / 2, -Math.PI / 2 + q * TAU); g.stroke(); }
    if (view.compass) { const c = view.compass, a2 = Math.atan2(c.y - p.y, c.x - p.x), x = p.x + Math.cos(a2) * 1.7, y = p.y - 0.8 + Math.sin(a2) * 1.7; g.save(); g.translate(x, y); g.rotate(a2); g.globalAlpha = 0.8; shape(g, '#e8c25a', () => { g.moveTo(0.2, 0); g.lineTo(-0.12, -0.13); g.lineTo(-0.05, 0); g.lineTo(-0.12, 0.13); g.closePath(); }, 0.04); g.restore(); }
  }

  // Drifting life: spores up high, snow in the middle, lost letters at the bottom.
  function motes(g, w, time, ox, oy, vw, vh) {
    for (let i = 0; i < 34; i++) {
      const d = Cave.depthAt(cam.y), h = hash(i, 77), sp = d === 1 ? 0.5 : -0.12, x = ox + ((h * 97 + Math.sin(time * 0.4 + i) * 0.5 - ox * 0.9) % vw + vw) % vw, y = oy + ((hash(i, 5) * 61 + time * sp * (0.5 + h) - oy * 0.9) % vh + vh) % vh;
      if (Cave.solid(cave, Math.floor(x), Math.floor(y))) continue;
      g.globalAlpha = 0.55;
      if (d === 2 && i % 4 === 0) { g.save(); g.translate(x, y); g.rotate(Math.sin(time * 0.7 + i) * 0.8); g.fillStyle = '#f7e6bd'; g.fillRect(-0.13, -0.08, 0.26, 0.16); g.strokeStyle = '#b98550'; g.lineWidth = 0.02; g.beginPath(); g.moveTo(-0.13, -0.08); g.lineTo(0, 0.02); g.lineTo(0.13, -0.08); g.stroke(); g.restore(); }
      else { g.fillStyle = tone('glow', y); g.beginPath(); g.arc(x, y, 0.025 + h * 0.03, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1;
  }
  let sparks = [];
  function burst(x, y, n, c, sp) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = Math.random() * (sp || 3); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, t: 0.6, life: 0.6, s: 0.03 + Math.random() * 0.06, c }); } }
  function particles(dt) { for (const q of sparks) { q.t -= dt; q.vy += 9 * dt; q.x += q.vx * dt; q.y += q.vy * dt; } sparks = sparks.filter(q => q.t > 0); }
  function itemImage(kind) { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); g.translate(46, 84); g.scale(108, 108); if (kind === 'parcel') parcel(g, 0, 0, { id: 0, value: 2 }, 1.1); else if (kind === 'final') parcel(g, 0, 0, { final: true }, 0.95); else icon(g, kind); return c.toDataURL(); }

  root.Draw = { init, resize, setCave, frame, burst, particles, itemImage, tone, shake: v => { cam.shake = Math.max(cam.shake, v); }, isWide: () => W > H };
})(this);
