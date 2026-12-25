// Everything on the canvas. Reads the world, never changes it. Units are tiles; y grows downward.
// The world is drawn small (16 pixels a tile), lit pixel by pixel with grain, then blown up.
(function (root) {
  'use strict';
  const { Cave, World, Body } = root;
  const INK = '#08090d', TAU = Math.PI * 2, T = 16;
  // Five layers, each its own place. void is the light that comes in through holes in the wall.
  const PAL = [
    { rock: '#6f7568', deep: '#3b4038', rim: '#8fb65c', rim2: '#5b7d43', wall: '#41463d', wall2: '#31362f', void: '#7f95ea', glow: '#7dfbe0' },
    { rock: '#66778a', deep: '#374351', rim: '#6fb3a4', rim2: '#457a78', wall: '#3b4853', wall2: '#2b3640', void: '#6fb6ee', glow: '#7fe4ff' },
    { rock: '#7c86a4', deep: '#454c66', rim: '#dce9f5', rim2: '#93aed0', wall: '#454d68', wall2: '#343b52', void: '#a9c4ff', glow: '#a5dcff' },
    { rock: '#85647f', deep: '#4b3549', rim: '#f0a08a', rim2: '#a9596f', wall: '#4f3a50', wall2: '#3b2a3d', void: '#d58be0', glow: '#ffb36b' },
    { rock: '#5d5a66', deep: '#2f2d38', rim: '#b7b2c4', rim2: '#726d82', wall: '#34323e', wall2: '#26242f', void: '#d9d2f2', glow: '#ff6f7e' },
  ];
  const parse = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const RGB = PAL.map(p => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, parse(v)])));
  const EDGE = [1, 2, 3, 4].map(i => Cave.TOP + i * 3 * Cave.GAP - 6);
  // How far into which layer y is, blended over a few tiles.
  function rgb(key, y) { for (let i = 0; i < 4; i++) { const t = (y - EDGE[i] + 2) / 4; if (t < 0) return RGB[i][key]; if (t < 1) return RGB[i][key].map((v, j) => v + (RGB[i + 1][key][j] - v) * t); } return RGB[4][key]; }
  const tone = (key, y) => `rgb(${rgb(key, y).map(Math.round).join()})`;
  const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  let cv, ctx, lo, g0, li, lx, out, ox2, W = 0, H = 0, dpr = 1, LW = 0, LH = 0, scale = 2, cave = null, holes = [], chunks = new Map(), view0 = { ox: 0, oy: 0 };
  const CH = 8, cam = { x: 28, y: 6, shake: 0, sx: 0, look: 0 };
  const canvas2 = read => { const c = document.createElement('canvas'); return [c, c.getContext('2d', { willReadFrequently: !!read })]; };

  function init(canvas) { cv = canvas; ctx = cv.getContext('2d'); [lo, g0] = canvas2(true); [li, lx] = canvas2(true); [out, ox2] = canvas2(false); resize(); }
  function resize() {
    W = innerWidth; H = innerHeight; dpr = Math.min(3, devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    // Far enough out to feel small, near enough to read.
    scale = Math.max(1, Math.round(Math.min(cv.height / 205, cv.width / 215)));
    LW = Math.ceil(cv.width / scale); LH = Math.ceil(cv.height / scale);
    lo.width = out.width = LW; lo.height = out.height = LH; li.width = LW >> 1; li.height = LH >> 1;
  }

  // ---- Rock ----
  // Nearest of the jittered points: gives loose stones and cracked slabs.
  function stone(x, y, s) {
    const cx = Math.floor(x / s), cy = Math.floor(y / s); let a = 9e9, b = 9e9, id = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const h = hash(cx + i, cy + j), px = (cx + i + 0.15 + h * 0.7) * s, py = (cy + j + 0.15 + hash(cy + j, cx + i) * 0.7) * s, d = Math.abs(px - x) + Math.abs(py - y); if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d; }
    return [id, b - a];
  }
  const S = (x, y) => Cave.solid(cave, Math.floor(x), Math.floor(y));
  // Ragged edges, but floors stay where your feet are.
  function rockAt(px, py) {
    const h = hash(px >> 1, py >> 1) - 0.5, k = hash((py >> 2) + 7, (px >> 2) + 3) - 0.5, x = (px + 0.5) / T, y = (py + 0.5) / T;
    return S(x + h * 0.12 + k * 0.22, y + (k > 0 ? 0 : k * 0.18));
  }
  const hole = (x, y) => { for (const q of holes) { const dx = x - q.x, dy = (y - q.y) * 1.25; if (Math.abs(dx) > q.r + 1 || Math.abs(dy) > q.r + 1) continue; const a = Math.atan2(dy, dx), r = q.r * (0.78 + 0.16 * Math.sin(a * 3 + q.s) + 0.1 * Math.sin(a * 7 + q.s * 2)) + (hash(Math.floor(x * 8), Math.floor(y * 8)) - 0.5) * 0.35; const d = r - Math.hypot(dx, dy); if (d > 0) return d; } return 0; };
  const booth = (x, y) => Math.abs(x - cave.lift.x) < 3.3 && y < cave.lift.y && y > cave.lift.y - 5.4 + Math.max(0, Math.abs(x - cave.lift.x) - 1.6) * 1.1;

  function chunk(cx, cy) {
    const key = cx + ',' + cy; let c = chunks.get(key);
    if (c) { chunks.delete(key); chunks.set(key, c); return c; }
    const N = CH * T, X0 = cx * N, Y0 = cy * N, pad = 1, mask = new Uint8Array((N + 2) * (N + 2));
    for (let j = -pad; j < N + pad; j++) for (let i = -pad; i < N + pad; i++) mask[(j + 1) * (N + 2) + i + 1] = rockAt(X0 + i, Y0 + j) ? 1 : 0;
    const M = (i, j) => mask[(j + 1) * (N + 2) + i + 1];
    const [bc, bg] = canvas2(false), [fc, fg] = canvas2(false); bc.width = bc.height = fc.width = fc.height = N;
    const B = bg.createImageData(N, N), F = fg.createImageData(N, N), put = (D, i, j, c3, m) => { const o = (j * N + i) * 4; D.data[o] = c3[0] * m; D.data[o + 1] = c3[1] * m; D.data[o + 2] = c3[2] * m; D.data[o + 3] = 255; };
    for (let j = 0; j < N; j++) {
      const py = Y0 + j, y = (py + 0.5) / T, L = Cave.layerAt(y), rock = rgb('rock', y), deep = rgb('deep', y), wall = rgb('wall', y), wall2 = rgb('wall2', y), rim = rgb('rim', y), rim2 = rgb('rim2', y), vd = rgb('void', y);
      for (let i = 0; i < N; i++) {
        const px = X0 + i, x = (px + 0.5) / T;
        if (M(i, j)) {
          const [id, gap] = stone(px, py, 7), top = !S(x, y - 1) && (y - Math.floor(y)) * T < 5 && S(x, y);
          const d = (y - Math.floor(y)) * T, col = hash(px >> 1, 5);
          if (top && d < 1.5 + col * 1.5) put(F, i, j, rim, 1); else if (top && d < 2.5 + col * 3) put(F, i, j, rim2, 1);
          else if (gap < 1.1) put(F, i, j, deep, 0.62); else put(F, i, j, id < 0.5 ? rock : deep, (id < 0.5 ? 0.62 : 1.05) + (id * 7 % 1) * 0.35 + (hash(px, py) - 0.5) * 0.1);
          if (!M(i - 1, j) || !M(i + 1, j) || !M(i, j + 1)) put(F, i, j, deep, 0.5);
          continue;
        }
        // Tufts, ice and buds growing up from the floor
        const fy = Math.ceil(y), up = (fy - y) * T, h = hash(px, fy * 3 + 1);
        if (up < 8 && S(x, fy + 0.1) && Cave.at(cave, Math.floor(x), Math.floor(y)) === 0 && h < [0.4, 0.22, 0.14, 0.2, 0.05][L] && up < 1 + hash(fy, px) * [6, 5, 4, 7, 5][L]) { put(F, i, j, L === 3 && up > 3 ? [255, 170, 120] : h < 0.1 ? rim : rim2, 1); continue; }
        const hl = hole(x, y);
        if (cave.lift && booth(x, y)) { const gx = ((px % 8) + 8) % 8, gy = ((py % 8) + 8) % 8; put(B, i, j, gx === 0 || gy === 0 ? [70, 78, 120] : [128, 138, 190], 0.85 + hash(px >> 3, py >> 3) * 0.25); }
        else if (hl) { // The open Fall behind the wall: pale, with far ledges across the drop
          const far = Math.sin(x * 0.9 + L) * 0.9 + Math.sin(x * 2.3) * 0.35, step = (y / 4 + far * 0.13) % 1; put(B, i, j, vd.map(v => v * v / 255), hl < 0.13 ? 0.35 : step > 0.66 && hl > 0.25 ? 0.36 : 0.52 + 0.12 * Math.min(1, hl));
        } else {
          const row = py >> 3, sx = px + (row % 2) * 7 + Math.floor(hash(row, 3) * 5), brick = hash(Math.floor(sx / 14), row), mort = sx % 14 === 0 || py % 8 === 0;
          const [, g2] = stone(px, py, 13), crack = L >= 2 || brick < 0.35;
          put(B, i, j, crack ? (g2 < 1 ? wall2 : wall) : mort ? wall2 : wall, (mort && !crack ? 0.72 : 0.82) + brick * 0.28 + (hash(px, py) - 0.5) * 0.08);
        }
      }
    }
    bg.putImageData(B, 0, 0); fg.putImageData(F, 0, 0);
    // Leftovers of the old town on the back wall
    bg.save(); bg.scale(T, T); bg.translate(-cx * CH, -cy * CH);
    for (const R of cave.rooms) for (let x = R.a + 1; x < R.b - 3; x += 6) { const y = R.base - 4, qx = x + hash(y, x) * 2; if (y < cy * CH + CH + 6 && y > cy * CH - 7 && x < cx * CH + CH + 5 && x > cx * CH - 6 && hash(x, y) < 0.7 && !hole(qx + 1.5, y + 1.5) && !(R.i === 0 && Math.abs(qx + 1.5 - cave.lift.x) < 5)) backdrop(bg, qx, y); }
    bg.restore(); bg.drawImage(fc, 0, 0); c = bc;
    chunks.set(key, c); if (chunks.size > 40) chunks.delete(chunks.keys().next().value);
    return c;
  }
  function backdrop(g, x, y) {
    const d = Cave.layerAt(y); g.save(); g.translate(x, y); g.fillStyle = g.strokeStyle = tone('wall2', y); g.lineCap = 'butt';
    if (d < 2) {
      if (hash(x * 7 + 3, y) < 0.55) { g.fillRect(0, 0, 3.4, 3); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { g.fillStyle = tone('deep', y); g.globalAlpha = 0.55; g.fillRect(0.14 + i * 0.64, 0.14 + j * 0.7, 0.52, 0.56); if (hash(i + Math.floor(x), j + y) < 0.3) { g.fillStyle = tone('glow', y); g.globalAlpha = 0.3; g.fillRect(0.2 + i * 0.64, 0.5 + j * 0.7, 0.4, 0.14); } g.globalAlpha = 1; } }
      else { g.beginPath(); g.arc(1.4, 1.4, 1.3, Math.PI, 0); g.lineTo(2.7, 4); g.lineTo(0.1, 4); g.fill(); }
    } else if (d === 2) { g.lineWidth = 0.42; g.beginPath(); g.moveTo(0, -1); g.lineTo(0, 2.4); g.lineTo(4, 2.4); g.lineTo(4, 5); g.stroke(); g.fillRect(-0.32, 0.4, 0.64, 0.5); g.fillRect(1.9, 2.1, 0.5, 0.64); }
    else if (d === 3) { g.lineWidth = 0.13; for (let i = 0; i < 4; i++) { const a = i * 1.05, r = 0.5 + hash(Math.floor(x) + i, y) * 0.7; g.beginPath(); g.moveTo(a, 4); g.lineTo(a + 0.2, 2.4 - r * 2); g.stroke(); g.beginPath(); g.moveTo(a + 0.2 - r * 0.7, 2.5 - r * 2); g.lineTo(a + 0.2, 1.6 - r * 2); g.lineTo(a + 0.2 + r * 0.7, 2.5 - r * 2); g.lineTo(a + 0.2, 3 - r * 2); g.fill(); } }
    else { for (let i = 0; i < 3; i++) { g.fillRect(i * 1.3, 0.8 + hash(i, y), 0.7, 4); g.fillRect(i * 1.3 - 0.15, 0.6 + hash(i, y), 1, 0.25); } }
    g.restore();
  }

  function setCave(c) {
    cave = c; chunks.clear(); cam.x = c.lift.x; cam.y = c.lift.y - 2; holes = [];
    for (const R of c.rooms) for (let n = 0; n < 2; n++) { const h = hash(c.seed + R.i * 3 + n, R.a * 7), k = hash(R.b, c.seed + n * 5 + R.i), x = R.a + 3 + k * (R.b - R.a - 6); if (h < (n ? 0.4 : 0.85) && !(R.i === 0 && Math.abs(x - c.lift.x) < 7)) holes.push({ x, y: R.base - 2.6 - h, r: 1.5 + hash(R.i, n + c.seed) * 1.5, s: h * 20 }); }
  }

  // ---- Small drawing helpers ----
  function shape(g, fill, fn, lw) { g.beginPath(); fn(); if (fill) { g.fillStyle = fill; g.fill(); } if (lw !== 0) { g.strokeStyle = INK; g.lineWidth = lw || 0.055; g.stroke(); } }
  function limb(g, pts, w, col) { g.lineCap = g.lineJoin = 'round'; for (const [lw, c] of [[w + 0.09, INK], [w, col]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) g.lineTo(...pts[i]); g.stroke(); } }
  const box = (g, x, y, w, h, r) => { g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

  // Things nobody can explain. Each one shines a little, brighter the deeper it was.
  const SHINE = ['', '#ff8a6b', '#7fd8ff', '#ffc75a', '#9fe08a', '#b79bff', '#fff3b8', '#ff9fc4', '#6fe0d0', '#ffd45e', '#8fc4ff', '#ff7a5a', '#e6d2b0', '#9dffb8', '#c58bff', '#ffb03a', '#ffe27a', '#8fe06a', '#ff9a6b', '#bfe6ff', '#e79bff', '#ffd6f2'];
  function relic(g, x, y, q, s) {
    const n = q.kind, c = SHINE[n], poly = (f, ...p) => shape(g, f, () => { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); }), dot = (f, a, b, r) => shape(g, f, () => g.arc(a, b, r, 0, TAU), 0.04);
    g.save(); g.translate(x, y); g.scale(s || 1, s || 1); g.lineCap = g.lineJoin = 'round';
    if (q.final) { shape(g, '#c98a34', () => g.rect(-0.26, -0.12, 0.52, 0.12)); shape(g, '#fff0b0', () => box(g, -0.2, -0.58, 0.4, 0.46, 0.06)); poly('#c98a34', -0.28, -0.56, 0, -0.8, 0.28, -0.56); shape(g, '#ff9d3a', () => g.ellipse(0, -0.3, 0.08, 0.14, 0, 0, TAU), 0.03); shape(g, null, () => g.arc(0, -0.84, 0.12, Math.PI, 0), 0.06); }
    if (n === 1) poly(c, -0.26, -0.12, -0.14, -0.42, 0.14, -0.46, 0.28, -0.16, 0.1, 0, -0.16, 0);
    if (n === 2) { limb(g, [[-0.24, -0.42], [0.1, -0.42], [0.18, -0.24]], 0.12, '#a9b6bd'); dot(c, 0.18, -0.08, 0.08); }
    if (n === 3) { limb(g, [[-0.08, -0.3], [0.3, -0.06]], 0.08, c); limb(g, [[0.2, -0.12], [0.14, 0]], 0.07, c); shape(g, null, () => g.arc(-0.16, -0.36, 0.15, 0, TAU), 0.17); g.strokeStyle = c; g.lineWidth = 0.09; g.stroke(); }
    if (n === 4) { limb(g, [[-0.28, -0.04], [0.02, -0.42], [0.2, -0.24], [-0.12, -0.12], [0.3, -0.03]], 0.1, '#8a5f3a'); dot(c, 0.04, -0.46, 0.08); }
    if (n === 5) { shape(g, '#7d7f90', () => g.rect(-0.25, -0.34, 0.5, 0.34)); shape(g, c, () => g.ellipse(0, -0.42, 0.18, 0.12, 0, 0, TAU), 0.04); }
    if (n === 6) shape(g, c, () => { g.moveTo(-0.2, 0); g.quadraticCurveTo(-0.3, -0.5, 0.22, -0.68); g.quadraticCurveTo(0.24, -0.2, -0.2, 0); });
    if (n === 7) { poly(c, -0.3, 0, -0.3, -0.26, -0.04, -0.26, -0.04, 0); poly('#ffe3ee', 0.02, -0.14, 0.2, -0.34, 0.38, -0.14, 0.2, 0.02); g.fillStyle = INK; g.fillRect(-0.21, -0.17, 0.08, 0.08); g.fillRect(0.17, -0.2, 0.07, 0.07); }
    if (n === 8) { shape(g, '#f1d9c4', () => { g.moveTo(-0.3, -0.04); g.quadraticCurveTo(-0.24, -0.48, 0.06, -0.48); g.quadraticCurveTo(0.34, -0.4, 0.3, -0.04); g.closePath(); }); shape(g, c, () => g.ellipse(0.06, -0.14, 0.18, 0.09, 0, 0, TAU), 0.03); }
    if (n === 9) { shape(g, c, () => { g.moveTo(-0.26, -0.06); g.quadraticCurveTo(-0.14, -0.2, -0.12, -0.42); g.lineTo(0.12, -0.42); g.quadraticCurveTo(0.14, -0.2, 0.26, -0.06); g.closePath(); }); dot('#fff', 0, -0.02, 0.06); }
    if (n === 10) { poly('#33405c', -0.28, 0, -0.2, -0.3, 0.1, -0.36, 0.28, -0.12, 0.2, 0); poly(c, -0.08, -0.28, 0.02, -0.64, 0.14, -0.3); }
    if (n === 11) { dot('#c9b27a', 0, -0.28, 0.27); dot('#1c2030', 0, -0.28, 0.18); poly(c, -0.03, -0.2, 0.14, -0.42, 0.05, -0.18); }
    if (n === 12) { shape(g, c, () => { g.moveTo(-0.24, -0.56); g.lineTo(0.24, -0.56); g.quadraticCurveTo(0.28, -0.1, 0, 0); g.quadraticCurveTo(-0.28, -0.1, -0.24, -0.56); }); g.fillStyle = INK; g.fillRect(-0.15, -0.4, 0.1, 0.07); g.fillRect(0.05, -0.4, 0.1, 0.07); g.fillRect(-0.08, -0.17, 0.16, 0.05); }
    if (n === 13) { dot('#e9f7ee', 0, -0.26, 0.25); dot(c, 0, -0.18, 0.13); dot(INK, 0, -0.14, 0.05); }
    if (n === 14) { shape(g, '#2b1d4a', () => box(g, -0.2, -0.44, 0.4, 0.44, 0.1)); shape(g, c, () => g.rect(-0.16, -0.2, 0.32, 0.16), 0); g.fillStyle = '#ffd98a'; g.fillRect(-0.1, -0.33, 0.06, 0.06); g.fillRect(0.06, -0.27, 0.05, 0.05); shape(g, '#c9a06a', () => g.rect(-0.08, -0.6, 0.16, 0.15)); }
    if (n === 15) { for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; limb(g, [[Math.cos(a) * 0.2, -0.32 + Math.sin(a) * 0.2], [Math.cos(a) * 0.33, -0.32 + Math.sin(a) * 0.33]], 0.05, c); } dot('#fff0a8', 0, -0.32, 0.2); }
    if (n === 16) { poly(c, -0.3, 0, -0.34, -0.42, -0.14, -0.2, 0, -0.52, 0.14, -0.2, 0.34, -0.42, 0.3, 0); dot('#ff6f8f', 0, -0.12, 0.06); }
    if (n === 17) { shape(g, c, () => { g.moveTo(-0.24, -0.34); g.quadraticCurveTo(-0.2, 0, 0, 0.02); g.quadraticCurveTo(0.2, 0, 0.24, -0.34); g.closePath(); }); shape(g, '#7a5233', () => { g.arc(0, -0.34, 0.29, Math.PI, 0); g.closePath(); }); limb(g, [[0, -0.62], [0.06, -0.74]], 0.05, '#7a5233'); }
    if (n === 18) { poly(c, -0.3, 0, -0.32, -0.3, -0.08, -0.62, 0.3, -0.66, 0.06, -0.42, 0.12, 0); poly('#ffe0cc', -0.18, -0.08, -0.18, -0.26, -0.04, -0.4, -0.02, -0.08); }
    if (n === 19) { limb(g, [[-0.1, 0], [0, -0.36], [-0.16, -0.7]], 0.09, c); limb(g, [[0, -0.36], [0.24, -0.62]], 0.08, c); limb(g, [[-0.05, -0.2], [0.24, -0.3]], 0.07, c); }
    if (n === 20) { shape(g, c, () => { g.moveTo(0, -0.68); g.quadraticCurveTo(0.34, -0.2, 0, 0); g.quadraticCurveTo(-0.34, -0.2, 0, -0.68); }); dot('#fff', -0.05, -0.2, 0.05); }
    if (n === 21) { poly('#2a2140', 0, 0, -0.3, -0.36, 0, -0.7, 0.3, -0.36); poly(c, 0, -0.14, -0.16, -0.36, 0, -0.54, 0.16, -0.36); dot('#7fe4ff', 0, -0.36, 0.06); }
    g.restore();
  }
  // Wick, the lamp-moth. Blue when all is well, red when something is close.
  const wick = { x: 0, y: 0, red: 0 };
  function moth(g, w, time, dt) {
    const p = w.p, near = !w.over && w.creatures.some(c => Math.hypot(c.x - p.x, c.y - p.y) < (c.kind === 'giant' ? 10 : 7.5));
    const tx = p.x - p.face * 0.9 + Math.sin(time * 1.3) * 0.5, ty = p.y - 1.75 + Math.sin(time * 2.1) * 0.25;
    if (Math.hypot(tx - wick.x, ty - wick.y) > 12) { wick.x = tx; wick.y = ty; }
    const k = Math.min(1, dt * 2.6); wick.x += (tx - wick.x) * k; wick.y += (ty - wick.y) * k; wick.red += ((near ? 1 : 0) - wick.red) * Math.min(1, dt * 5);
    const X = Math.round(wick.x * T) / T, Y = Math.round(wick.y * T) / T, u = 1 / T, up = Math.sin(time * (near ? 34 : 18)) > 0, c = wick.red > 0.5 ? '#ff6a6a' : '#a8ecff';
    g.fillStyle = c; for (const s of [-1, 1]) { g.fillRect(X + (s > 0 ? u : -2 * u), Y - (up ? 2 : 0) * u, 2 * u, 2 * u); g.fillRect(X + (s > 0 ? 2 : -2) * u, Y + (up ? -3 : 1) * u, u, 2 * u); }
    g.fillStyle = '#fff'; g.fillRect(X, Y - u, u, 3 * u);
  }
  // Draws one pack item in a box one unit wide, standing on y = 0.
  function icon(g, kind) {
    g.lineCap = g.lineJoin = 'round';
    if (kind === 'bandage') { shape(g, '#f3ead6', () => g.ellipse(0, -0.26, 0.27, 0.24, 0, 0, TAU)); shape(g, '#d8cbb0', () => g.ellipse(0, -0.26, 0.1, 0.09, 0, 0, TAU), 0.04); shape(g, '#f3ead6', () => { g.moveTo(0.1, -0.05); g.lineTo(0.42, -0.02); g.lineTo(0.42, -0.14); g.lineTo(0.22, -0.18); }, 0.045); }
    if (kind === 'splint') { limb(g, [[-0.22, -0.06], [0.1, -0.6]], 0.1, '#c28b4e'); limb(g, [[-0.02, -0.02], [0.3, -0.56]], 0.1, '#a87038'); limb(g, [[-0.16, -0.24], [0.14, -0.1]], 0.05, '#f3ead6'); limb(g, [[0, -0.52], [0.3, -0.38]], 0.05, '#f3ead6'); }
    if (kind === 'cleaner') { shape(g, '#5bb6b0', () => box(g, -0.2, -0.44, 0.4, 0.44, 0.07)); shape(g, '#e9e0cc', () => g.rect(-0.08, -0.6, 0.16, 0.16)); shape(g, '#fff6df', () => g.rect(-0.2, -0.32, 0.4, 0.2), 0.03); g.fillStyle = '#c8442f'; g.fillRect(-0.03, -0.3, 0.06, 0.16); g.fillRect(-0.08, -0.25, 0.16, 0.06); }
    if (kind === 'needle') { limb(g, [[-0.28, -0.04], [0.22, -0.54]], 0.05, '#dfe7ea'); g.strokeStyle = '#d2546a'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(0.2, -0.5); g.bezierCurveTo(0.5, -0.3, -0.1, -0.2, 0.3, -0.02); g.stroke(); }
    if (kind === 'water') { shape(g, '#6fc3e8', () => box(g, -0.16, -0.46, 0.32, 0.46, 0.08)); shape(g, '#e9e0cc', () => g.rect(-0.08, -0.6, 0.16, 0.14)); g.fillStyle = '#d8f3ff'; g.fillRect(-0.08, -0.36, 0.06, 0.24); }
    if (kind === 'antidote') { shape(g, '#8fdc6a', () => { g.moveTo(-0.08, -0.5); g.lineTo(-0.24, -0.08); g.lineTo(-0.18, 0); g.lineTo(0.18, 0); g.lineTo(0.24, -0.08); g.lineTo(0.08, -0.5); g.closePath(); }); shape(g, '#c9a06a', () => g.rect(-0.09, -0.64, 0.18, 0.15)); }
    if (kind === 'press') { limb(g, [[-0.2, -0.2], [0.14, -0.2]], 0.24, '#f3cda6'); for (const y of [-0.42, -0.32, -0.2, -0.1]) limb(g, [[0.1, -0.24], [0.34, y]], 0.07, '#f3cda6'); }
    if (kind === 'pills') { shape(g, '#e8b43c', () => box(g, -0.17, -0.42, 0.34, 0.42, 0.06)); shape(g, '#fff6df', () => box(g, -0.2, -0.54, 0.4, 0.15, 0.04)); shape(g, '#fff6df', () => g.ellipse(0.3, -0.06, 0.1, 0.06, 0.3, 0, TAU), 0.035); }
    if (kind === 'tin') { shape(g, '#a9b6bd', () => { g.moveTo(-0.24, -0.45); g.lineTo(-0.24, -0.06); g.quadraticCurveTo(0, 0.05, 0.24, -0.06); g.lineTo(0.24, -0.45); g.closePath(); }); shape(g, '#d5653b', () => g.rect(-0.24, -0.36, 0.48, 0.2), 0.035); shape(g, '#d9e2e6', () => g.ellipse(0, -0.45, 0.24, 0.08, 0, 0, TAU), 0.045); }
    if (kind === 'oil') { shape(g, '#d98a2b', () => { g.moveTo(-0.22, 0); g.lineTo(-0.22, -0.36); g.lineTo(-0.06, -0.48); g.lineTo(-0.06, -0.6); g.lineTo(0.08, -0.6); g.lineTo(0.08, -0.48); g.lineTo(0.22, -0.36); g.lineTo(0.22, 0); g.closePath(); }); shape(g, '#ffd36b', () => { g.moveTo(0, -0.34); g.quadraticCurveTo(0.14, -0.16, 0, -0.08); g.quadraticCurveTo(-0.14, -0.16, 0, -0.34); }, 0.03); }
    if (kind === 'pebble') { shape(g, '#9aa3a8', () => g.ellipse(-0.05, -0.14, 0.2, 0.14, -0.2, 0, TAU)); shape(g, '#c3cacd', () => g.ellipse(0.14, -0.09, 0.12, 0.09, 0.2, 0, TAU), 0.045); }
  }

  // ---- The explorer ----
  function explorer(g, w, time) {
    const p = w.p, b = w.body, P = b.parts, f = p.face, sp = Math.abs(p.vx), lame = ['shin', 'thigh', 'foot'].some(k => P[k + 'L'].broken || P[k + 'R'].broken), limbOf = (names, s) => { const q = names.map(n => P[n + s]); return { broken: q.some(a => a.broken), splinted: q.some(a => a.splinted), bandaged: q.some(a => a.bandaged), cut: Math.max(...q.map(a => (a.bandaged ? 0 : a.cut))) }; }, LG = ['thigh', 'shin', 'foot'], AR = ['upArm', 'foreArm', 'hand'];
    const out = b.faint > 0 || (w.over && !w.over.home) || p.stun > 0.25 || b.asleep;
    g.save(); g.translate(p.x, p.y);
    if (out) { g.translate(0, -0.18); g.rotate(-f * 1.45); g.translate(0, 0.1); }
    g.scale(f, 1);
    const climb = !!p.vine, air = !p.ground && !climb && !p.mantle, ph = climb ? p.step * 3.4 : p.step * 2.9;
    const walk = p.ground && sp > 0.25, bob = walk ? Math.abs(Math.sin(ph)) * 0.05 * (lame ? 2 : 1) : Math.sin(time * 2.2) * 0.012;
    const busy = p.treat ? 0.14 : 0, hip = -0.42 + busy - bob, lean = walk ? 0.05 * Math.min(1, sp / 4) : 0;
    const coat = b.coat ? '#8c5a3c' : '#3f5f86', dark = b.coat ? '#6d4329' : '#2f4868', skin = '#f3cda6';

    // Relics ride on the back, so you can see what you stand to lose.
    let sy = hip - 0.12; const pile = w.carried.filter(q => !q.final);
    for (let i = 0; i < pile.length; i++) { relic(g, -0.34 - (i % 2) * 0.05, sy + 0.12, pile[i], 0.62); sy -= 0.23; }

    const leg = (k, off, front) => {
      const q = limbOf(LG, k); let s = walk ? Math.sin(ph + off) : 0, x = front ? 0.09 : -0.09, fx = x + s * 0.24, fy = walk ? -Math.max(0, Math.cos(ph + off)) * 0.16 : 0;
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
    leg('L', Math.PI, false);
    // Far arm
    const armY = hip - 0.36; let hx, hy;
    const arm = (k, x, tx, ty, col) => { const ex = (x + tx) / 2 - 0.02, ey = Math.max(armY, ty) - Math.abs(armY - ty) * 0.35 + 0.08; limb(g, [[x, armY], [ex, ey], [tx, ty]], 0.12, col); shape(g, '#c8963f', () => g.arc(tx, ty, 0.07, 0, TAU), 0.04); wrap(limbOf(AR, k), ex, ey, 0); };
    if (climb) arm('L', -0.02, 0.1, armY - 0.18 - Math.sin(ph) * 0.16, dark); else if (air && p.vy > 4) arm('L', -0.05, -0.32, armY - 0.25, dark); else arm('L', -0.05, -0.12 - Math.sin(ph) * (walk ? 0.16 : 0), armY + 0.28, dark);
    // Coat
    g.save(); g.translate(0, hip); g.rotate(lean);
    shape(g, coat, () => { g.moveTo(-0.15, -0.45); g.quadraticCurveTo(-0.24, -0.1, -0.25, 0.1); g.quadraticCurveTo(0, 0.17, 0.25, 0.09); g.quadraticCurveTo(0.2, -0.2, 0.15, -0.45); g.closePath(); });
    g.strokeStyle = dark; g.lineWidth = 0.04; g.beginPath(); g.moveTo(0.06, -0.38); g.lineTo(0.09, 0.1); g.stroke();
    g.fillStyle = '#e8c25a'; for (const y of [-0.28, -0.13, 0.01]) { g.beginPath(); g.arc(0.14, y, 0.025, 0, TAU); g.fill(); }
    if (P.chest.cut || P.belly.cut || P.chest.muscle < 50) { g.fillStyle = '#c4342e'; g.globalAlpha = 0.8; g.beginPath(); g.ellipse(-0.05, -0.2, 0.08, 0.06, 0, 0, TAU); g.fill(); g.globalAlpha = 1; }
    limb(g, [[-0.13, -0.42], [0.2, 0.02]], 0.05, '#8a5a34');
    g.restore();
    leg('R', 0, true);
    // Head
    const hy0 = hip - 0.72, tilt = p.treat ? 0.25 : b.faint > 0 ? 0.2 : lean * 0.6 - (p.vy > 6 ? 0.2 : 0);
    g.save(); g.translate(0.03 + lean, hy0 + 0.1); g.rotate(tilt); g.scale(0.86, 0.88);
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
    else { shape(g, '#7a5233', () => { g.moveTo(-0.34, 0.06); g.quadraticCurveTo(-0.44, -0.42, -0.02, -0.42); g.quadraticCurveTo(0.34, -0.4, 0.3, -0.1); g.lineTo(-0.16, -0.08); g.closePath(); }); limb(g, [[-0.34, -0.17], [0.3, -0.17]], 0.05, '#3d2a1c'); shape(g, '#8fe3f0', () => g.arc(0.16, -0.19, 0.1, 0, TAU), 0.05); }
    g.restore();
    // Scarf, trailing behind
    const flap = Math.sin(time * 7) * 0.05 + Math.min(0.25, sp * 0.05), rise = Math.max(-0.2, Math.min(0.3, -p.vy * 0.03));
    limb(g, [[-0.08, hip - 0.45], [-0.28 - flap, hip - 0.4 + rise * -1], [-0.45 - flap, hip - 0.3 - rise - flap]], 0.09, '#eed9a0');
    limb(g, [[-0.13, hip - 0.46], [0.15, hip - 0.45]], 0.12, '#f4e3b2');
    // Near arm with the lamp
    if (climb) { hx = 0.12; hy = armY - 0.18 + Math.sin(ph) * 0.16; } else if (p.treat) { hx = 0.2; hy = armY + 0.22 + Math.sin(time * 14) * 0.03; } else { hx = 0.3; hy = armY + 0.02 + (walk ? Math.sin(ph) * 0.03 : 0); }
    const lp = [hx + (climb ? 0.02 : 0.16), hy - (climb ? 0.02 : 0.06)];
    if (!climb) limb(g, [[hx - 0.03, hy + 0.06], [hx + 0.17, hy - 0.16]], 0.045, '#8a5a34');
    arm('R', 0.06, hx, hy, coat);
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
    if (c.hold) relic(g, 0.02, -0.68, c.hold, 0.7);
    for (const x of [-0.17, 0.14]) shape(g, '#6b4638', () => g.ellipse(x + (walk ? Math.sin(ph * 2 + x * 9) * 0.1 : 0), -0.05, 0.1, 0.06, 0, 0, TAU), 0.045);
    shape(g, '#9c6b4f', () => { g.ellipse(0, -0.36, 0.36, 0.34, 0, 0, TAU); }); shape(g, '#f0dcb4', () => g.ellipse(0.1, -0.26, 0.2, 0.18, 0, 0, TAU), 0);
    for (const x of [-0.18, 0.2]) shape(g, '#9c6b4f', () => { g.moveTo(x - 0.1, -0.62); g.lineTo(x + 0.02, -0.86); g.lineTo(x + 0.12, -0.6); }, 0.05);
    for (const x of [0.02, 0.25]) { shape(g, '#fff6df', () => g.arc(x, -0.45, 0.11, 0, TAU), 0.04); g.fillStyle = INK; g.beginPath(); g.arc(x + 0.02 + (dazed ? Math.sin(time * 9 + x * 20) * 0.04 : 0), -0.45, 0.06, 0, TAU); g.fill(); }
    shape(g, '#3b2620', () => g.ellipse(0.17, -0.33, 0.05, 0.035, 0, 0, TAU), 0);
    if (c.hold) for (const x of [-0.24, 0.26]) limb(g, [[x, -0.45], [x * 0.7, -0.74]], 0.07, '#6b4638');
    g.restore();
  }
  function quillback(g, c, time) {
    const up = c.mode === 'bristle', j = up ? Math.sin(time * 55) * 0.03 : 0;
    g.save(); g.translate(c.x + j, c.y); g.scale(c.face, 1);
    for (let i = 0; i < 11; i++) { const a = Math.PI * (1.02 + i * 0.088), r = (up ? 1.15 : 0.8) * (0.85 + hash(i, 9) * 0.35); limb(g, [[Math.cos(a) * 0.3, -0.3 + Math.sin(a) * 0.2], [Math.cos(a) * r, -0.3 + Math.sin(a) * r * 0.9]], 0.05, i % 2 ? '#c98bd8' : '#e9d2ee'); }
    for (const x of [-0.3, 0, 0.3]) limb(g, [[x, -0.15], [x + 0.06, 0]], 0.09, '#3a2b42');
    shape(g, '#5b4168', () => { g.moveTo(-0.5, -0.06); g.quadraticCurveTo(-0.5, -0.6, 0.05, -0.55); g.quadraticCurveTo(0.45, -0.5, 0.68, -0.14); g.quadraticCurveTo(0.4, 0, -0.5, -0.06); });
    g.fillStyle = up ? '#ff5f8f' : '#d9c26a'; for (const [x, y] of [[0.34, -0.32], [0.46, -0.25], [0.3, -0.2]]) g.fillRect(x, y, 0.07, 0.07);
    g.restore();
  }
  // ---- The giants ----
  // h: how high the hips are. legs: where each one hangs. glow: the light they give off.
  const GIANT = [
    { h: 1.5, legs: [-1.7, -0.7, 0.9, 1.8], leg: '#6d6a4c', w: 0.52, glow: '150,230,120', reach: 0.35 },
    { h: 1.7, legs: [-2.3, -1.6, -0.9, 0.9, 1.6, 2.3], leg: '#b56a4e', w: 0.24, glow: '255,190,110', reach: 0.4, bend: 0.8 },
    { h: 2.5, legs: [-1.1, -0.8, 0.8, 1.1], leg: '#cfdcf0', w: 0.2, glow: '150,205,255', reach: 0.8 },
    { h: 2.7, legs: [-0.3, 0.35], leg: '#c08bd0', w: 0.16, glow: '235,140,255', reach: 0.7 },
    { h: 2.7, legs: [], glow: '190,160,255' },
  ];
  // glowing = true draws only the parts that shine in the dark, in the same place.
  function giant(g, c, time, glowing, flat) {
    const G = GIANT[c.n], up = c.up ?? 1, gait = c.gait || 0, go = Math.min(1, Math.abs(c.vx || 0) / 1.2), wind = c.mode === 'wind', hit = c.mode === 'strike', shut = c.n === 0 && c.mode === 'idle';
    const ground = x => { if (flat) return c.y; let y = Math.floor(c.y - 3); while (y < c.y + 4 && Cave.at(cave, Math.floor(x), y) === 0) y++; return y > c.y + 2.6 ? c.y : y; };
    const by = c.y - G.h * (0.42 + 0.58 * up) + Math.sin(gait * 2) * 0.07 * go + Math.sin(time * 1.4) * 0.05 + (wind ? -0.35 : hit ? 0.45 : 0), bx = c.x + (wind ? Math.sin(time * 50) * 0.04 : 0);
    const leg = (o, i, col) => { const ph = gait + i * 2.1, fx = c.x + o * c.face + Math.cos(ph) * G.reach * go, fy = ground(fx) - Math.max(0, Math.sin(ph)) * 0.5 * go, hx = bx + o * c.face * 0.72; limb(g, [[hx, by], [(hx + fx) / 2 + Math.sign(o) * c.face * (G.bend || 0.22), (by + fy) / 2 - (G.bend ? 0.9 : 0.05)], [fx, fy - 0.06]], G.w, col); if (c.n === 0) shape(g, col, () => g.ellipse(fx, fy - 0.12, 0.4, 0.18, 0, 0, TAU)); };
    g.lineCap = g.lineJoin = 'round';
    if (!glowing) G.legs.forEach((o, i) => { if (i % 2) leg(o, i, G.leg); });
    g.save(); g.translate(bx, by); g.scale(c.face, 1); g.rotate((wind ? -0.09 : hit ? 0.13 : 0));
    const eye = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }, angry = wind || hit || c.mode === 'charge';
    if (c.n === 0) {
      const hx = 2.9 + (hit ? 0.4 : 0), hy = shut ? 0.42 : -0.35;
      if (!glowing) {
        limb(g, [[1.8, 0], [2.4, hy * 0.6 + 0.1], [hx, hy]], 0.5, '#7c7857');
        shape(g, '#7c7857', () => g.ellipse(hx + 0.2, hy, 0.62, 0.42, 0.1, 0, TAU)); g.strokeStyle = INK; g.lineWidth = 0.05; g.beginPath(); g.moveTo(hx + 0.3, hy + 0.14); g.lineTo(hx + 0.76, hy + 0.1); g.stroke();
        shape(g, '#5c6350', () => { g.moveTo(-2.5, 0.35); g.quadraticCurveTo(-2.3, -2, 0, -2.2); g.quadraticCurveTo(2.1, -2, 2.3, 0.35); g.quadraticCurveTo(0, 0.75, -2.5, 0.35); }, 0.08);
        for (const [x, y, r] of [[-1.3, -0.6, 0.55], [0, -0.95, 0.65], [1.25, -0.6, 0.5], [-0.6, 0, 0.42], [0.75, 0.02, 0.42]]) shape(g, '#717a60', () => { for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i * TAU / 6) * r, y + Math.sin(i * TAU / 6) * r * 0.8); g.closePath(); }, 0.05);
        shape(g, '#7ba24e', () => { g.moveTo(-2.1, -1); g.quadraticCurveTo(-1.4, -2.35, 0, -2.4); g.quadraticCurveTo(1.4, -2.3, 1.95, -1); g.quadraticCurveTo(1.3, -1.5, 0.9, -1.25); g.quadraticCurveTo(0.3, -1.75, -0.3, -1.4); g.quadraticCurveTo(-1.1, -1.7, -2.1, -1); });
        limb(g, [[-0.8, -2.2], [-0.9, -3.1]], 0.12, '#7a5233'); shape(g, '#8fb65c', () => { g.arc(-0.9, -3.3, 0.5, 0, TAU); }); limb(g, [[0.7, -2.2], [0.75, -2.8]], 0.09, '#7a5233'); shape(g, '#a3c96c', () => { g.arc(0.78, -2.95, 0.32, 0, TAU); });
        if (shut) { g.strokeStyle = INK; g.lineWidth = 0.06; g.beginPath(); g.arc(hx + 0.32, hy - 0.12, 0.1, 0.2, Math.PI - 0.2); g.stroke(); }
      } else { if (!shut) eye(hx + 0.34, hy - 0.12, 0.11, angry ? '#ff6a4a' : '#ffe27a'); for (const [x, y] of [[-1.7, -1.35], [0.1, -2.35], [1.5, -1.5]]) eye(x, y, 0.07, '#7dfbe0'); }
    }
    if (c.n === 1) {
      if (!glowing) {
        shape(g, '#8f9aa2', () => { g.moveTo(-1.5, 0); g.lineTo(-1.4, -1.8); g.lineTo(-0.6, -1.9); g.lineTo(-0.6, -2.7); g.lineTo(0.5, -2.7); g.lineTo(0.5, -1.7); g.lineTo(1.2, -1.5); g.lineTo(1.4, 0); g.closePath(); }, 0.08);
        shape(g, '#6b4a4a', () => { g.moveTo(-0.85, -2.65); g.lineTo(-0.05, -3.4); g.lineTo(0.75, -2.65); g.closePath(); });
        g.strokeStyle = '#67727a'; g.lineWidth = 0.05; g.beginPath(); for (const y of [-0.5, -1, -1.5]) { g.moveTo(-1.42, y); g.lineTo(1.3, y); } g.stroke();
        for (const [x, y] of [[-1.05, -0.75], [0.1, -0.75], [0.85, -0.7], [-0.05, -2]]) shape(g, '#1b1d28', () => { g.arc(x, y - 0.2, 0.2, Math.PI, 0); g.lineTo(x + 0.2, y + 0.25); g.lineTo(x - 0.2, y + 0.25); g.closePath(); }, 0.05);
        shape(g, '#c9785a', () => { g.moveTo(-2.1, 0.1); g.quadraticCurveTo(-1.6, -0.5, 0, -0.45); g.quadraticCurveTo(1.7, -0.5, 2.2, 0.1); g.quadraticCurveTo(0, 0.95, -2.1, 0.1); }, 0.08);
        for (const [y, l] of [[-0.1, 1], [0.12, 0.8]]) { g.strokeStyle = '#e8a583'; g.lineWidth = 0.06; g.beginPath(); g.moveTo(2, y); g.quadraticCurveTo(2.7, y - 0.8, 2.6 + l, y - 0.5 + Math.sin(time * 3 + y * 9) * 0.2); g.stroke(); }
        const cy = hit ? 0.7 : wind ? -1.5 : -0.2; limb(g, [[1.8, 0.1], [2.6, cy * 0.4 + 0.2], [2.9, cy]], 0.3, '#b56a4e'); shape(g, '#d98a66', () => { g.moveTo(2.6, cy + 0.2); g.quadraticCurveTo(2.5, cy - 0.7, 3.3, cy - 0.9); g.quadraticCurveTo(3.1, cy - 0.5, 3.2, cy - 0.25); g.quadraticCurveTo(3.4, cy - 0.5, 3.75, cy - 0.5); g.quadraticCurveTo(3.6, cy + 0.3, 2.6, cy + 0.2); }, 0.07);
      } else { g.fillStyle = angry ? '#ff7a4a' : '#ffcf7a'; for (const [x, y] of [[-1.05, -0.75], [0.85, -0.7], [-0.05, -2]]) g.fillRect(x - 0.11, y - 0.18, 0.22, 0.34); }
    }
    if (c.n === 2) {
      const hy = hit || c.mode === 'charge' ? -0.5 : -1.5, hx = hit || c.mode === 'charge' ? 2.3 : 1.9, ant = [[[0, 0], [-0.3, -0.7], [0.1, -1.3], [-0.1, -1.8]], [[-0.2, -0.6], [-0.9, -1], [-1, -1.5]], [[0, -1.1], [0.6, -1.5]], [[-0.7, -0.9], [-1.3, -1]]];
      if (!glowing) {
        shape(g, '#dfe9f8', () => { g.moveTo(-1.6, -0.2); g.quadraticCurveTo(-1.5, -0.9, -0.4, -0.75); g.quadraticCurveTo(0.7, -1, 1.2, -0.8); g.lineTo(hx - 0.3, hy - 0.1); g.lineTo(hx + 0.1, hy + 0.3); g.lineTo(1.4, 0); g.quadraticCurveTo(0.9, 0.5, 0, 0.32); g.quadraticCurveTo(-1.2, 0.5, -1.6, -0.2); }, 0.08);
        for (let i = 0; i < 5; i++) shape(g, '#b7c9e6', () => { const x = 0.75 + i * 0.16, y = 0.1 - i * 0.1; g.moveTo(x, y - 0.3); g.lineTo(x + 0.2, y + 0.6 + (i % 2) * 0.2); g.lineTo(x + 0.3, y - 0.3); }, 0.03);
        shape(g, '#eef4ff', () => { g.moveTo(hx - 0.35, hy - 0.25); g.lineTo(hx + 0.2, hy - 0.3); g.lineTo(hx + 0.85, hy + 0.12); g.lineTo(hx + 0.7, hy + 0.32); g.lineTo(hx - 0.1, hy + 0.28); g.closePath(); }, 0.07);
        limb(g, [[-1.6, -0.3], [-1.95, 0.1]], 0.16, '#dfe9f8');
      }
      g.save(); g.translate(hx - 0.1, hy - 0.25); for (const b of ant) { if (!glowing) limb(g, b, 0.13, '#a5dcff'); else { g.strokeStyle = angry ? '#ffb0a0' : '#c9efff'; g.lineWidth = 0.07; g.beginPath(); b.forEach(q => g.lineTo(...q)); g.stroke(); } } g.restore();
      if (glowing) eye(hx + 0.22, hy - 0.06, 0.08, angry ? '#ff5a5a' : '#8fdcff');
    }
    if (c.n === 3) {
      const hx = hit ? 2.3 : 1.05, hy = hit ? 0.6 : wind ? -2.3 : -1.7, o = c.eye ?? 1;
      if (!glowing) {
        for (let i = 0; i < 4; i++) shape(g, i % 2 ? '#8b5fa0' : '#a878bd', () => { g.moveTo(-0.5, -0.2 + i * 0.1); g.lineTo(-2.3 + i * 0.25, 0.25 + i * 0.28); g.lineTo(-0.3, 0.3 + i * 0.06); g.closePath(); }, 0.05);
        shape(g, '#b98bcd', () => { g.moveTo(-1, 0); g.quadraticCurveTo(-0.8, -0.95, 0.2, -0.8); g.quadraticCurveTo(1, -0.6, 0.85, 0); g.quadraticCurveTo(0.2, 0.7, -1, 0); }, 0.08);
        for (const [x, y] of [[-0.5, -0.3], [0, -0.5], [0, 0], [0.4, -0.2]]) shape(g, '#d8b2e6', () => { g.moveTo(x, y - 0.17); g.lineTo(x + 0.16, y); g.lineTo(x, y + 0.17); g.lineTo(x - 0.16, y); g.closePath(); }, 0.03);
        limb(g, [[0.6, -0.4], [1.3, -0.8], [0.6, -1.4], [hx, hy]], 0.24, '#c79ada');
        for (const a of [-2.3, -1.8, -1.3, -0.8]) limb(g, [[hx, hy], [hx + Math.cos(a) * 1.05, hy + Math.sin(a) * 1.05]], 0.07, '#e79bff');
        shape(g, '#d8b2e6', () => g.arc(hx, hy, 0.62, 0, TAU), 0.08); shape(g, '#8b5fa0', () => { g.moveTo(hx + 0.5, hy + 0.1); g.lineTo(hx + 1.35, hy + 0.32); g.lineTo(hx + 0.4, hy + 0.45); g.closePath(); }, 0.05);
        g.strokeStyle = INK; g.lineWidth = 0.07; g.beginPath(); g.moveTo(hx - 0.4, hy); g.quadraticCurveTo(hx, hy + 0.2, hx + 0.42, hy); g.stroke();
      } else if (o > 0.05) { shape(g, '#fff6ff', () => g.ellipse(hx, hy, 0.48, 0.44 * o, 0, 0, TAU), 0); shape(g, angry ? '#ff3f5f' : '#c13fe0', () => g.ellipse(hx + 0.08, hy, 0.24, 0.3 * o, 0, 0, TAU), 0); shape(g, INK, () => g.ellipse(hx + 0.1, hy, 0.08, 0.26 * o, 0, 0, TAU), 0); }
    }
    if (c.n === 4) {
      const f = Math.sin(time * (angry ? 9 : 3.2)), wing = (s, len, drop, col) => shape(g, col, () => { g.moveTo(0, -0.3); g.quadraticCurveTo(s * len * 0.5, -1.7 - f * 0.7, s * len, -1.3 - f * 0.9); g.quadraticCurveTo(s * len * 1.05, -0.2, s * len * 0.7, drop * 0.5); g.lineTo(s * len * 0.62, drop); g.lineTo(s * len * 0.4, drop * 0.6); g.lineTo(s * len * 0.25, drop * 0.9); g.closePath(); }, 0.08);
      if (!glowing) {
        for (const s of [-1, 1]) { wing(s, 2, 1.7, '#3a2d58'); wing(s, 3.1, 0.7, '#54437c'); }
        for (const s of [-1, 1]) for (let i = 1; i < 4; i++) { g.strokeStyle = '#7d6aac'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(0, -0.3); g.lineTo(s * i * 0.85, -1.2 - f * 0.25 * i + i * 0.2); g.stroke(); }
        shape(g, '#d9d2f2', () => g.ellipse(0, 0.35, 0.4, 1.1, 0, 0, TAU), 0.08); for (let i = 0; i < 4; i++) { g.strokeStyle = '#9a8fc0'; g.lineWidth = 0.06; g.beginPath(); g.moveTo(-0.34, 0.2 + i * 0.28); g.lineTo(0.34, 0.2 + i * 0.28); g.stroke(); }
        shape(g, '#f1ecff', () => g.ellipse(0, -0.65, 0.62, 0.4, 0, 0, TAU), 0.07); shape(g, '#d9d2f2', () => g.arc(0, -1.05, 0.36, 0, TAU), 0.07);
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) limb(g, [[s * 0.14, -1.35], [s * (0.35 + i * 0.16), -1.75 - i * 0.12 + (i % 2) * 0.12]], 0.05, '#d9d2f2');
      } else { for (const s of [-1, 1]) { eye(s * 0.16, -1.08, 0.12, angry ? '#ff5a7a' : '#fff'); eye(s * 1.9, -0.65 - f * 0.45, 0.3, angry ? '#ff5a7a' : '#ffb7ec'); eye(s * 1.9, -0.65 - f * 0.45, 0.14, '#201833'); } }
    }
    g.restore();
    if (!glowing) G.legs.forEach((o, i) => { if (!(i % 2)) leg(o, i, G.leg); });
  }
  function giantImage(n) { const c = document.createElement('canvas'); c.width = c.height = 72; const g = c.getContext('2d'); g.translate(34, 66); g.scale(9.4, 9.4); const q = { n, x: 0, y: 0, face: 1, up: 1, eye: 1, mode: '' }; giant(g, q, 0.4, false, true); giant(g, q, 0.4, true, true); return c.toDataURL(); }
  function gloom(g, c, time) {
    g.save(); g.translate(c.x, c.y); const q = c.seed;
    for (const [s, a] of [[1.25, 0.25], [1, 0.9]]) { g.globalAlpha = a; g.fillStyle = '#0a0812'; g.beginPath(); g.moveTo(-0.5 * s, 0); g.bezierCurveTo(-0.55 * s, -0.85 * s, 0.55 * s, -0.85 * s, 0.5 * s, 0); for (let i = 5; i >= -5; i--) g.lineTo(i * 0.1 * s, (i % 2 ? 0.75 : 0.42) * s + Math.sin(time * 3 + i + q) * 0.1); g.closePath(); g.fill(); }
    g.globalAlpha = 0.8; g.strokeStyle = '#4a3a68'; g.lineWidth = 0.04; g.beginPath(); g.arc(0, -0.12, 0.44, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.restore();
  }
  function shine(g, w, time) {
    for (const c of w.creatures) {
      const d = Math.hypot(c.x - w.p.x, c.y - w.p.y); if (c.kind === 'giant') { if (d < 20) { g.globalAlpha = 1; giant(g, c, time, true); } continue; } if (d > 13) continue;
      g.globalAlpha = Math.min(1, (13 - d) / 5) * (c.kind === 'gloom' ? 0.95 : 0.55);
      if (c.kind === 'gloom') { const o = c.mode === 'touch' ? 0.13 : 0.095, bl = (time * 0.4 + c.seed) % 1 < 0.05 ? 0.15 : 1; g.strokeStyle = c.mode === 'flee' ? '#9d8fc4' : '#f1ecff'; g.lineWidth = 0.05; for (const x of [-0.16, 0.16]) { g.beginPath(); g.ellipse(c.x + x + c.face * 0.06, c.y - 0.18, o, o * bl, 0, 0, TAU); g.stroke(); } }
      if (c.kind === 'quill' && c.mode === 'bristle') { g.fillStyle = '#ff5f8f'; g.globalAlpha = 1; for (const [x, y] of [[0.34, -0.32], [0.46, -0.25], [0.3, -0.2]]) g.fillRect(c.x + x * c.face, c.y + y, 0.08, 0.08); }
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
    while (t < max) { if (tx < ty) { t = tx; tx += ix; cx += sx; } else { t = ty; ty += iy; cy += sy; } if (Cave.solid(cave, cx, cy)) return Math.min(max, t + 0.75); }
    return max;
  }
  // Adds coloured light, stopped by rock.
  function light(x, y, r, c, power, soft) {
    const q = lx.createRadialGradient(x, y, 0, x, y, r), a = k => `rgba(${c},${power * k})`;
    q.addColorStop(0, a(1)); q.addColorStop(0.25, a(0.66)); q.addColorStop(0.55, a(0.27)); q.addColorStop(1, a(0));
    lx.fillStyle = q; lx.beginPath();
    if (soft || Cave.solid(cave, Math.floor(x), Math.floor(y))) lx.arc(x, y, soft ? r : Math.min(r, 1.6), 0, TAU);
    else for (let i = 0; i < 130; i++) { const an = i / 130 * TAU, d = ray(x, y, an + 1e-4, r); lx.lineTo(x + Math.cos(an) * d, y + Math.sin(an) * d); }
    lx.fill();
  }

  function frame(w, time, dt, view) {
    view = view || {};
    const p = w.p, b = w.body, g = g0;
    cam.sx += ((view.shift || 0) - cam.sx) * Math.min(1, dt * 6);
    cam.look += ((view.look || 0) * 3.6 - cam.look) * Math.min(1, dt * 4);
    const vw = LW / T, vh = LH / T, tx = p.x + p.face * 0.9, ty = p.y - 1.2 + cam.look + Math.max(0, Math.min(2.5, p.vy * 0.14));
    cam.x += (tx - cam.x) * Math.min(1, dt * 3.2); cam.y += (ty - cam.y) * Math.min(1, dt * 6);
    if (Math.hypot(tx - cam.x, ty - cam.y) > 16) { cam.x = tx; cam.y = ty; }
    cam.shake = Math.max(w.quake * 0.16, cam.shake - dt * 0.6);
    let ox = cam.x - vw / 2 + cam.sx * vw + Math.sin(time * 61) * cam.shake, oy = cam.y - vh * 0.52 + Math.cos(time * 53) * cam.shake;
    ox = Math.round(ox * T) / T; oy = Math.round(oy * T) / T; view0 = { ox, oy };
    const on = (x, y, m) => x > ox - m && x < ox + vw + m && y > oy - m && y < oy + vh + m;

    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, LW, LH);
    for (let cy = Math.max(0, Math.floor(oy / CH)); cy <= Math.floor((oy + vh) / CH) && cy * CH < Cave.H; cy++) for (let cx = Math.max(0, Math.floor(ox / CH)); cx <= Math.floor((ox + vw) / CH) && cx * CH < Cave.W; cx++) g.drawImage(chunk(cx, cy), Math.round((cx * CH - ox) * T), Math.round((cy * CH - oy) * T));
    g.setTransform(T, 0, 0, T, -ox * T, -oy * T); g.lineCap = g.lineJoin = 'round';

    // The lift home
    const lf = cave.lift; if (on(lf.x, lf.y, 6)) {
      g.strokeStyle = '#20262e'; g.lineWidth = 0.09; g.beginPath(); g.moveTo(lf.x, 0); g.lineTo(lf.x, lf.y - 2.3); g.stroke();
      shape(g, '#59402c', () => box(g, lf.x - 0.95, lf.y - 0.14, 1.9, 0.16, 0.04)); shape(g, '#8a5a34', () => { g.moveTo(lf.x - 1, lf.y - 2.1); g.lineTo(lf.x, lf.y - 2.55); g.lineTo(lf.x + 1, lf.y - 2.1); g.closePath(); });
      for (const s of [-0.88, 0.88]) limb(g, [[lf.x + s, lf.y - 0.14], [lf.x + s, lf.y - 2.1]], 0.1, '#8a5a34');
      shape(g, '#c8442f', () => box(g, lf.x - 0.42, lf.y - 2.38, 0.84, 0.26, 0.05), 0.04); g.fillStyle = '#fff6df'; g.font = '0.24px Pixel, sans-serif'; g.textAlign = 'center'; g.fillText('BRIM', lf.x, lf.y - 2.18);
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
      const y = q.y, c = tone('glow', y), d = Cave.layerAt(y), sw = Math.sin(time * 1.2 + q.x) * 0.04;
      for (const [dx, h] of [[-0.18, 0.5], [0.04, 0.85], [0.24, 0.4]]) {
        const x = q.x + dx * q.s, t = h * q.s; g.strokeStyle = tone('rim2', y); g.lineWidth = 0.06; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x - 0.05, y - t * 0.5, x + sw, y - t); g.stroke();
        if (d === 0 || d === 4) shape(g, c, () => { g.arc(x + sw, y - t, 0.15 * q.s, Math.PI, 0); g.closePath(); }, 0.04);
        else if (d === 1 || d === 2) shape(g, c, () => { g.moveTo(x + sw, y - t - 0.24); g.lineTo(x + sw + 0.1, y - t); g.lineTo(x + sw, y - t + 0.12); g.lineTo(x + sw - 0.1, y - t); g.closePath(); }, 0.04);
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
    for (const q of cave.relics) if (on(q.x, q.y, 1)) relic(g, q.x, q.y, q, 1);
    for (const q of cave.pages) if (on(q.x, q.y, 1)) { g.save(); g.translate(q.x, q.y - 0.12 + Math.sin(time * 2) * 0.05); g.rotate(-0.12); shape(g, '#f3e6c4', () => g.rect(-0.2, -0.5, 0.4, 0.5), 0.05); g.fillStyle = '#7a5a3a'; for (let i = 0; i < 4; i++) g.fillRect(-0.13, -0.41 + i * 0.1, i === 3 ? 0.14 : 0.26, 0.04); g.restore(); }
    for (const q of cave.rocks) if (on(q.x, q.y, 2)) { const j = q.state === 1 ? Math.sin(time * 70) * 0.06 : 0; shape(g, tone('rock', q.y), () => { g.moveTo(q.x - 0.38 + j, q.y - 0.08); g.lineTo(q.x + 0.38 + j, q.y - 0.08); g.lineTo(q.x + 0.18 + j, q.y + 0.5); g.lineTo(q.x + 0.02 + j, q.y + 0.95); g.lineTo(q.x - 0.2 + j, q.y + 0.45); g.closePath(); }, 0.07); g.strokeStyle = INK; g.lineWidth = 0.035; g.beginPath(); g.moveTo(q.x - 0.1 + j, q.y); g.lineTo(q.x + 0.02 + j, q.y + 0.25); g.lineTo(q.x - 0.06 + j, q.y + 0.45); g.stroke(); }
    for (const q of w.pebbles) shape(g, '#c3cacd', () => g.arc(q.x, q.y - 0.08, 0.1, 0, TAU), 0.04);
    for (const c of w.creatures) if (on(c.x, c.y, c.kind === 'giant' ? 7 : 2)) ({ giant, listener, thief, gloom, quill: quillback })[c.kind](g, c, time);
    explorer(g, w, time);
    for (const q of w.quills) { const a = Math.atan2(q.vy, q.vx); limb(g, [[q.x - Math.cos(a) * 0.3, q.y - Math.sin(a) * 0.3], [q.x + Math.cos(a) * 0.15, q.y + Math.sin(a) * 0.15]], 0.06, '#ff8fc0'); }
    for (let y = Math.max(1, Math.floor(oy)); y < Math.min(Cave.H, oy + vh + 1); y++) for (let x = Math.max(0, Math.floor(ox)); x < Math.min(Cave.W, ox + vw + 1); x++) if (Cave.at(cave, x, y) === Cave.WATER) {
      const top = Cave.at(cave, x, y - 1) !== Cave.WATER; g.fillStyle = tone('glow', y);
      for (let i = 0; i < T; i++) { const wx = x + i / T, s = top ? 2 + Math.round(Math.sin(wx * 2.2 + time * 1.8) * 0.9) : 0; g.globalAlpha = 0.3; g.fillRect(wx, y + s / T, 1 / T, 1 - s / T); if (top) { g.globalAlpha = 0.95; g.fillRect(wx, y + s / T, 1 / T, 1 / T); } }
      g.globalAlpha = 1;
    }
    motes(g, time, ox, oy, vw, vh);
    for (const q of sparks) { g.globalAlpha = Math.max(0, q.t / q.life); g.fillStyle = q.c; g.fillRect(q.x, q.y, q.s, q.s); } g.globalAlpha = 1;

    // Light: black everywhere, then each source adds its colour.
    const L = lx, k = T / 2, lev = World.lampLevel(w), amb = view.title ? 16 : 7;
    L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'source-over'; L.fillStyle = `rgb(${amb},${amb},${amb + 4})`; L.fillRect(0, 0, li.width, li.height);
    L.setTransform(k, 0, 0, k, -ox * k, -oy * k); L.globalCompositeOperation = 'lighter';
    const at = p.lampAt && !Cave.solid(cave, Math.floor(p.lampAt[0]), Math.floor(p.lampAt[1])) ? p.lampAt : [p.x, p.y - 0.8];
    const low = b.oil < 15 && lev !== 'off' ? 0.8 + Math.sin(time * 17) * Math.sin(time * 5.3) * 0.18 : 1;
    if (lev === 'off') light(p.x, p.y - 0.8, 1.7, '110,115,135', 0.3); else light(at[0], at[1], World.LIGHT[lev] * 1.2 * low, '255,196,120', (lev === 'bright' ? 0.95 : 0.6) * low);
    for (const f of cave.camps) if (f.lit > 0 && on(f.x, f.y, 7)) light(f.x, f.y - 0.6, 6.5 * Math.min(1, 0.5 + f.lit / 20) * (1 + Math.sin(time * 11) * 0.03), '255,138,60', 1);
    for (const q of cave.glows) if (on(q.x, q.y, 4)) light(q.x, q.y - 0.5, 3.1 * q.s, rgb('glow', q.y).map(Math.round), 0.62 + Math.sin(time * 1.3 + q.x) * 0.08, 1);
    for (const q of holes) if (on(q.x, q.y, 8)) { const c = rgb('void', q.y).map(Math.round); light(q.x, q.y, q.r * 1.7, c, 0.5, 1); light(q.x, q.y, q.r + 4, c, 0.3); }
    for (const q of cave.relics) if (on(q.x, q.y, 4)) light(q.x, q.y - 0.3, q.final ? 5 : 1.1 + q.value * 0.4, q.final ? '255,200,120' : parse(SHINE[q.kind]), q.final ? 1 : 0.3 + q.value * 0.1, 1);
    for (const c of w.creatures) if (c.kind === 'giant' && on(c.x, c.y, 8)) { light(c.x, c.y - 2.2, 5.2, GIANT[c.n].glow, 0.4, 1); if (c.n === 3 && c.eye > 0.2) light(c.x + c.face, c.y - 4, 7, '255,170,255', 0.45 * c.eye, 1); }
    for (const q of cave.pages) if (on(q.x, q.y, 4)) light(q.x, q.y - 0.4, 2, '255,235,190', 0.6, 1);
    light(wick.x, wick.y, 1.6, wick.red > 0.5 ? '255,90,90' : '130,215,255', 0.42, 1);
    if (on(lf.x, lf.y, 9)) { light(lf.x, lf.y - 4.4, 7.5, '150,168,255', 1); light(lf.x, lf.y - 4.4, 1.4, '220,230,255', 0.9, 1); }
    shade(w, time, view);

    // Things that shine on their own, drawn after the dark
    const s = ox2; s.setTransform(T, 0, 0, T, -ox * T, -oy * T); s.lineCap = s.lineJoin = 'round';
    shine(s, w, time); moth(s, w, time, dt);
    for (const q of cave.relics) if (on(q.x, q.y, 1) && Math.hypot(q.x - p.x, q.y - p.y) < 11) { const z = (time * 0.6 + q.id * 0.37) % 1; if (z < 0.18) { s.fillStyle = '#fff3c4'; const X = q.x + 0.15, Y = q.y - 0.45, a = z < 0.06 || z > 0.12 ? 0 : 1; s.fillRect(X, Y, 1 / T, 1 / T); if (a) { s.fillRect(X - 2 / T, Y, 5 / T, 1 / T); s.fillRect(X, Y - 2 / T, 1 / T, 5 / T); } } }
    for (const n of w.noises) if (!n.quiet || n.r > 3) { const q = n.t / 0.6; s.globalAlpha = (1 - q) * (n.quiet ? 0.13 : 0.4); s.strokeStyle = '#cfd6ff'; s.lineWidth = 1 / T; s.beginPath(); s.arc(n.x, n.y - 0.3, n.r * (0.15 + 0.85 * q), 0, TAU); s.stroke(); }
    s.globalAlpha = 1;
    if (p.treat) { const q = p.treat.t / p.treat.time; s.fillStyle = '#000'; s.fillRect(p.x - 0.75, p.y - 2.1, 1.5, 0.25); s.fillStyle = '#5ff0a5'; s.fillRect(p.x - 0.69, p.y - 2.04, 1.38 * q, 0.13); }
    if (view.compass) { const c = view.compass, a = Math.atan2(c.y - p.y, c.x - p.x); s.save(); s.translate(p.x + Math.cos(a) * 1.9, p.y - 0.8 + Math.sin(a) * 1.9); s.rotate(a); shape(s, '#e8c25a', () => { s.moveTo(0.2, 0); s.lineTo(-0.12, -0.14); s.lineTo(-0.12, 0.14); s.closePath(); }, 0.04); s.restore(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(out, 0, 0, LW * scale, LH * scale);
  }

  // One pass over every pixel: light times paint, with grain, and the ways a hurt head sees it.
  let grain = null, img = null;
  function shade(w, time, view) {
    if (!grain) { grain = new Float32Array(16384); for (let i = 0; i < 16384; i++) grain[i] = Math.random() - 0.5; }
    if (!img || img.width !== LW || img.height !== LH) img = ox2.createImageData(LW, LH);
    const A = g0.getImageData(0, 0, LW, LH).data, B = lx.getImageData(0, 0, li.width, li.height).data, O = img.data, lw = li.width, lh = li.height;
    const b = w.body, fx = view.title ? 0 : 1, jolt = fx * Math.min(1, view.jolt || 0), daze = fx * Math.max(0, (75 - b.mind) / 75), dizzy = fx * (w.p.dizzy > 0 ? 0.7 : 0), sickly = fx * b.venom / 100;
    const split = Math.round(jolt * 4 + daze * 3 + dizzy * 2 + sickly * 2 * (1 + Math.sin(time * 2))), blur = Math.round(daze * 3 + dizzy + (b.asleep ? 1 : 0)), sway = (daze + dizzy + sickly) * 3;
    const tunnel = fx * Math.max(0, (52 - b.blood) / 52, (60 - b.air) / 60, (Body.pain(b) - 55) / 60, b.energy < 12 ? 0.4 : 0), cx = (w.p.x - view0.ox) * T, cy = (w.p.y - 0.8 - view0.oy) * T, rr = LH * (0.95 - 0.68 * Math.min(1, tunnel));
    const seed = (Math.floor(time * 9) * 7919) & 16383;
    for (let y = 0; y < LH; y++) {
      const ly = Math.min(lh - 1, y >> 1) * lw, off = sway ? Math.round(Math.sin(y * 0.05 + time * 2.4) * sway) : 0, row = y * LW, dy = y - cy;
      for (let x = 0; x < LW; x++) {
        let sx = x + off; sx = sx < 0 ? 0 : sx >= LW ? LW - 1 : sx;
        const o = (row + x) * 4, i = (row + sx) * 4, n = grain[(x * 37 + y * 113 + seed + ((x * y) & 63)) & 16383];
        let xr = i, xb = i; if (split) { xr = (row + (sx + split >= LW ? LW - 1 : sx + split)) * 4; xb = (row + (sx - split < 0 ? 0 : sx - split)) * 4; }
        let r = A[xr], gr = A[i + 1], bl = A[xb + 2];
        const l0 = (ly + Math.min(lw - 1, sx >> 1)) * 4, lR = split ? (ly + Math.min(lw - 1, (xr / 4 - row) >> 1)) * 4 : l0, lB = split ? (ly + Math.min(lw - 1, (xb / 4 - row) >> 1)) * 4 : l0;
        if (blur) { const u = (Math.max(0, y - blur) * LW + sx) * 4, d = (Math.min(LH - 1, y + blur) * LW + sx) * 4, e = (row + Math.max(0, sx - blur)) * 4, f = (row + Math.min(LW - 1, sx + blur)) * 4; r = (r + A[u] + A[d] + A[e] + A[f]) / 5; gr = (gr + A[u + 1] + A[d + 1] + A[e + 1] + A[f + 1]) / 5; bl = (bl + A[u + 2] + A[d + 2] + A[e + 2] + A[f + 2]) / 5; }
        // Light falls off in rough steps, so the edge of the dark crawls.
        let R = B[lR], G = B[l0 + 1], Q = B[lB + 2];
        const m = R > G ? (R > Q ? R : Q) : G > Q ? G : Q, st = Math.floor(m / 21 + n * 1.25 + 0.5) * 21, q = m ? (st < 0 ? 0 : st) / m : 0;
        let kk = q * 0.0068;
        if (tunnel) { const dx = x - cx, d = Math.sqrt(dx * dx + dy * dy) / rr + n * 0.25; if (d > 0.6) kk *= d > 1.25 ? 0.04 : 1 - (d - 0.6) * 1.47; }
        O[o] = r * R * kk; O[o + 1] = gr * G * kk; O[o + 2] = bl * Q * kk; O[o + 3] = 255;
      }
    }
    ox2.setTransform(1, 0, 0, 1, 0, 0); ox2.putImageData(img, 0, 0);
  }

  // Drifting life: spores, bubbles, snow, petals, ash.
  function motes(g, time, ox, oy, vw, vh) {
    for (let i = 0; i < 40; i++) {
      const L = Cave.layerAt(cam.y), h = hash(i, 77), sp = [-0.12, -0.2, 0.5, 0.25, 0.1][L], x = ox + ((h * 97 + Math.sin(time * 0.4 + i) * 0.5 - ox * 0.9) % vw + vw) % vw, y = oy + ((hash(i, 5) * 61 + time * sp * (0.5 + h) - oy * 0.9) % vh + vh) % vh;
      if (Cave.solid(cave, Math.floor(x), Math.floor(y))) continue;
      g.fillStyle = tone('glow', y); g.fillRect(x, y, 1 / T, 1 / T);
    }
  }
  let sparks = [];
  function burst(x, y, n, c, sp) { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = Math.random() * (sp || 3); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, t: 0.6, life: 0.6, s: (1 + (Math.random() > 0.6 ? 1 : 0)) / T, c }); } }
  function particles(dt) { for (const q of sparks) { q.t -= dt; q.vy += 9 * dt; q.x += q.vx * dt; q.y += q.vy * dt; } sparks = sparks.filter(q => q.t > 0); }
  function itemImage(kind) { const c = document.createElement('canvas'); c.width = c.height = 24; const g = c.getContext('2d'); g.translate(11.5, 21); g.scale(27, 27); icon(g, kind); return c.toDataURL(); }
  function relicImage(n) { const c = document.createElement('canvas'); c.width = c.height = 24; const g = c.getContext('2d'); g.translate(12, 21); g.scale(27, 27); relic(g, 0, 0, { kind: n, final: !n }); return c.toDataURL(); }
  const toScreen = (x, y) => [(x - view0.ox) * T * scale / dpr, (y - view0.oy) * T * scale / dpr];

  root.Draw = { init, resize, setCave, frame, burst, particles, itemImage, relicImage, giantImage, toScreen, shake: v => { cam.shake = Math.max(cam.shake, v); }, isWide: () => W > H };
})(this);
