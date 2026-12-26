// Command mode's houses: one to three floors outside, and each floor furnished inside. A floor is shown with everything above it lifted off.
(function (root) {
  'use strict';
  const T = root.THREE, F = root.FModels, M = root.CMap, { Kit } = F, H = M.FLOOR, BASE = 0.2;
  const PAINT = [['#8f8a78', '#c6bfa8', '#46403c'], ['#6e7b78', '#b9bdb0', '#50423a'], ['#8a6f55', '#c2ae8c', '#3b3d42'], ['#6f2f24', '#b9ae98', '#4b4a48']], W1 = '#8a6848', W2 = '#644b36', STEEL = '#b9bdbb', WHITE = '#dcdcd2', DARK = '#1b2023', GLOW = '#8fb7c4';
  const dim = (hex, n) => '#' + new T.Color(hex).multiplyScalar(n).getHexString();
  const at = (k, x, y, z, ry, f) => { const m = k.m.clone(); k.m.multiply(new T.Matrix4().makeRotationY(ry).setPosition(x, y, z)); f(); k.m.copy(m); };
  const isDoor = (p, w, fl) => fl === 0 && w.dx === p.door[0] && w.dz === p.door[1] && Math.abs(w.dx ? w.z : w.x) < 0.9;

  function pane(k, trim, w, p, y, boards) {
    const x = w.dx ? w.dx * p.hw : w.x, z = w.dx ? w.z : w.dz * p.hd; at(k, x, y + 1.42, z, w.dx ? w.dx * Math.PI / 2 : w.dz > 0 ? 0 : Math.PI, () => {
      k.box(1.2, 1.3, 0.24, trim, 0, 0, 0); k.box(1, 1.1, 0.28, '#1a2226', 0, 0, 0); k.box(0.05, 1.1, 0.3, trim, 0, 0, 0); k.box(1, 0.05, 0.3, trim, 0, 0.1, 0); k.box(1.35, 0.09, 0.42, trim, 0, -0.68, 0.04);
      if (boards && k.r() < 0.45) for (const [b, a] of [[0.28, 0.1], [-0.3, -0.12]]) k.box(1.35, 0.18, 0.05, '#ad8c62', 0, b, 0.17, 0, 0, a, 0.3);
    });
  }
  function door(k, p, trim, roof) {
    const [dx, dz] = p.door; at(k, dx * p.hw, 0, dz * p.hd, Math.atan2(dx, dz), () => { k.box(1.4, 2.45, 0.24, trim, 0, 1.4, 0); k.box(1.1, 2.2, 0.3, '#4a2f20', 0, 1.35, 0); k.box(0.09, 0.09, 0.1, '#8d9396', 0.4, 1.3, 0.18); k.box(2, 0.14, 1.1, '#6a6862', 0, 0.07, 0.55); k.box(2.2, 0.08, 1.3, roof, 0, 2.75, 0.66, 0.16); for (const s of [-1, 1]) k.box(0.1, 2.7, 0.1, trim, s * 0.95, 1.35, 1.16); });
  }
  function storey(k, p, fl) { // one closed floor from outside
    const [wall, trim, roof] = PAINT[p.tone], y = BASE + fl * H, w = p.hw * 2, d = p.hd * 2; k.box(w, H, d, wall, 0, y + H / 2, 0); for (let i = 1; i < 10; i++) k.box(w + 0.04, 0.035, d + 0.04, dim(wall, 0.74), 0, y + i * 0.27, 0);
    k.box(w + 0.16, 0.16, d + 0.16, dim(trim, 0.9), 0, y + H - 0.04, 0); for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(0.22, H, 0.22, trim, x * p.hw, y + H / 2, z * p.hd); for (const s of M.slots(p)) if (!isDoor(p, s, fl)) pane(k, trim, s, p, y, true); if (!fl) door(k, p, trim, roof);
  }
  function base(k, p) { k.box(p.hw * 2 + 0.2, 0.36, p.hd * 2 + 0.2, '#5c5a55', 0, 0.02, 0); }
  function gable(k, p, t) {
    const [wall, , roof] = PAINT[p.tone], up = p.hd * 0.62, sl = Math.atan2(up, p.hd), w = p.hw * 2, len = Math.hypot(up, p.hd) + 0.55;
    for (const s of [-1, 1]) { const x = s * p.hw; s > 0 ? k.tri([x, t, p.hd], [x, t, -p.hd], [x, t + up, 0], wall) : k.tri([x, t, -p.hd], [x, t, p.hd], [x, t + up, 0], wall); k.box(w + 0.9, 0.14, len, roof, 0, t + up / 2 - 0.05, s * (p.hd / 2 + 0.12), s * sl); for (let i = 1; i < 7; i++) k.box(w + 0.92, 0.03, 0.05, '#2c2a29', 0, t + up - i / 7 * (up + 0.26) + 0.1, s * (i / 7 * (p.hd + 0.4)), s * sl); }
    k.box(w + 0.95, 0.12, 0.25, '#2f2d2c', 0, t + up + 0.06, 0); k.box(0.7, 1.7, 0.7, '#6d4a3d', p.hw * 0.5, t + up * 0.8, -p.hd * 0.35); k.box(0.82, 0.14, 0.82, '#4d4946', p.hw * 0.5, t + up * 0.8 + 0.9, -p.hd * 0.35);
  }
  function flat(k, p, t) { // tall houses: a flat roof with a parapet, a tank, an air conditioner and an aerial
    const [wall, trim] = PAINT[p.tone]; k.box(p.hw * 2, 0.1, p.hd * 2, '#55524c', 0, t + 0.05, 0); for (const s of [-1, 1]) { k.box(p.hw * 2 + 0.2, 0.6, 0.22, wall, 0, t + 0.3, s * p.hd); k.box(p.hw * 2 + 0.3, 0.09, 0.34, trim, 0, t + 0.63, s * p.hd); k.box(0.22, 0.6, p.hd * 2, wall, s * p.hw, t + 0.3, 0); k.box(0.34, 0.09, p.hd * 2, trim, s * p.hw, t + 0.63, 0); }
    k.box(1.7, 1.9, 1.7, dim(wall, 0.92), -p.hw + 1.5, t + 1, -p.hd + 1.5); k.box(1.9, 0.12, 1.9, '#46403c', -p.hw + 1.5, t + 2, -p.hd + 1.5); k.box(0.8, 1.6, 0.06, '#4a2f20', -p.hw + 1.5, t + 0.9, -p.hd + 2.36);
    for (const [x, z] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) k.box(0.08, 0.7, 0.08, '#3c4043', p.hw - 1.5 + x, t + 0.4, -p.hd + 1.5 + z); k.cyl(0.62, 0.62, 1.1, '#7f8b8c', p.hw - 1.5, t + 1.3, -p.hd + 1.5, 0, 0, 12); k.cyl(0.05, 0.66, 0.22, '#5d6768', p.hw - 1.5, t + 1.96, -p.hd + 1.5, 0, 0, 12);
    k.box(1.1, 0.75, 0.8, STEEL, p.hw - 1.5, t + 0.45, p.hd - 1.3); k.cyl(0.28, 0.28, 0.04, DARK, p.hw - 1.5, t + 0.84, p.hd - 1.3, 0, 0, 12); k.cyl(0.03, 0.03, 2.4, '#8d9396', 0.4, t + 1.2, -p.hd + 0.6, 0, 0, 5); for (let i = 0; i < 4; i++) k.box(0.9 - i * 0.16, 0.03, 0.03, '#8d9396', 0.4, t + 1.6 + i * 0.22, -p.hd + 0.6);
  }
  // ---------- damage ----------
  const SOOT = '#1a1613', near = (p, m) => { const a = p.hw - Math.abs(m.x), b = p.hd - Math.abs(m.z); return a < b ? { x: Math.sign(m.x || 1) * p.hw, z: Math.max(-p.hd + 1, Math.min(p.hd - 1, m.z)), ry: Math.PI / 2, s: Math.sign(m.x || 1), side: 'x' } : { x: Math.max(-p.hw + 1, Math.min(p.hw - 1, m.x)), z: Math.sign(m.z || 1) * p.hd, ry: 0, s: Math.sign(m.z || 1), side: 'z' }; };
  // A ragged hole blown through the nearest wall, soot above it and the bricks lying below. top: how high the wall still stands here.
  function hole(k, p, m, y, top, ground) {
    const w = near(p, m), brick = dim(PAINT[p.tone][0], 0.8), r = m.r; at(k, w.x, y, w.z, w.ry, () => {
      const cy = Math.min(1.35, top * 0.6), fit = (bw, bh, by, d, c, x, a) => { const lo = Math.max(0.05, by - bh / 2), hi = Math.min(top - 0.02, by + bh / 2); if (hi - lo > 0.04) k.box(bw, hi - lo, d, c, x, (lo + hi) / 2, 0, 0, 0, a || 0); };
      fit(r * 2.1, r * 2.2, cy + r * 0.3, 0.27, '#3a332c', 0); fit(r * 1.3, r * 1.3, cy + r * 1.05, 0.275, '#2a2521', (k.r() - 0.5) * 0.4); for (let i = 0; i < 7; i++) fit(r * (0.5 + k.r() * 0.5), r * (0.45 + k.r() * 0.6), cy + (k.r() - 0.5) * r, 0.33, '#0b0a09', (k.r() - 0.5) * r * 1.1, (k.r() - 0.5) * 0.7);
      for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28, by = cy + Math.sin(a) * r * 0.72; if (by < top - 0.1 && by > 0.05) k.box(0.2 + k.r() * 0.18, 0.13, 0.36, i % 3 ? brick : '#8a4a36', Math.cos(a) * r * 0.78, by, 0, 0, 0, k.r() * 1.2 - 0.6, 0.3); }
      const g = ground ? -y + 0.1 : 0.08; for (let i = 0; i < 9 * r; i++) k.box(0.15 + k.r() * 0.35, 0.1 + k.r() * 0.2, 0.15 + k.r() * 0.25, i % 3 ? brick : '#5c5a55', (k.r() - 0.5) * r * 2.4, g + k.r() * 0.12, w.s * (w.side === 'x' ? 1 : 1) * (0.3 + k.r() * 0.9), k.r(), k.r() * 3, k.r(), 0.3);
    });
  }
  function scorch(k, m, y) { // where it went off inside a room
    const r = m.r; for (let i = 0; i < 6; i++) k.box(r * (0.7 + k.r() * 0.7), 0.012, r * (0.6 + k.r() * 0.6), SOOT, m.x * 0.86 + (k.r() - 0.5) * r * 0.9, y + 0.075 + i * 0.002, m.z * 0.86 + (k.r() - 0.5) * r * 0.9, 0, k.r() * 3); for (let i = 0; i < 20 * r; i++) k.box(0.1 + k.r() * 0.45, 0.05 + k.r() * 0.14, 0.08 + k.r() * 0.18, [W2, '#3a2a1c', '#5c5a55', '#8f8a78', SOOT][i % 5], m.x * 0.86 + (k.r() - 0.5) * r * 2.6, y + 0.12 + k.r() * 0.12, m.z * 0.86 + (k.r() - 0.5) * r * 2.6, k.r() - 0.5, k.r() * 3, k.r() - 0.5, 0.3);
  }
  function roofHole(k, h, t) { const p = h.p, up = p.hd * 0.62, sl = h.floors > 2 ? 0 : Math.atan2(up, p.hd), y = h.floors > 2 ? t + 0.12 : t + up / 2 + 0.04, z = h.floors > 2 ? 0.6 : p.hd / 2; for (let i = 0; i < 7; i++) k.box(1 + k.r() * 1.3, 0.14, 0.8 + k.r() * 1.1, i ? '#0d0b0a' : SOOT, -0.6 + (k.r() - 0.5) * 1.8, y + 0.02 + i * 0.004, z + (k.r() - 0.5) * 1, sl, 0, 0); for (let i = 0; i < 5; i++) k.box(0.13, 0.13, 2.2, '#2a211a', -1.7 + i * 0.55, y + 0.16 + k.r() * 0.15, z, sl + (k.r() - 0.5) * 0.35, (k.r() - 0.5) * 0.4, 0); }
  // hurt: { marks, bad } from the battle. bad: below half, so the roof has gone in too.
  function whole(h, hurt) { const k = new Kit(), p = h.p, t = BASE + h.floors * H; k.r = M.rng(h.i + 3); base(k, p); for (let i = 0; i < h.floors; i++) storey(k, p, i); (h.floors > 2 ? flat : gable)(k, p, t); if (hurt) { for (const m of hurt.marks) hole(k, p, m, BASE + m.fl * H, H, true); if (hurt.bad) roofHole(k, h, t); } return k.done(); }
  function barn(h, hurt, open) { const k = new Kit(); k.r = M.rng(h.i + 3); if (!open) F.PROP.house(k, h.p); for (const m of hurt.marks) { hole(k, h.p, m, 0.2, open ? 1.1 : 3.4, true); if (open) scorch(k, m, 0.2); } return k.done(); }

  // Things that stand against a wall: the wall is behind them at z = 0 and they face +z.
  const screen = (k, w, y, z) => { k.box(w, w * 0.62, 0.07, DARK, 0, y, z); k.box(w - 0.1, w * 0.62 - 0.1, 0.02, GLOW, 0, y, z + 0.04); }, SPINE = ['#7a3b34', '#3f5a6b', '#8a7547', '#4f6547', '#6b5577'];
  const THINGS = {
    fridge(k) { k.box(0.85, 1.75, 0.7, WHITE, 0, 0.88, 0.4); k.box(0.87, 0.03, 0.72, '#8d9396', 0, 1.2, 0.4); for (const y of [1.45, 0.85]) k.box(0.05, 0.4, 0.06, '#7d8486', 0.3, y, 0.78); k.box(0.2, 0.16, 0.02, '#c8412c', -0.15, 1.45, 0.76); },
    stove(k) { k.box(0.9, 0.9, 0.7, STEEL, 0, 0.45, 0.4); k.box(0.7, 0.42, 0.03, DARK, 0, 0.42, 0.76); k.box(0.7, 0.04, 0.05, WHITE, 0, 0.7, 0.79); k.box(0.86, 0.02, 0.66, '#2b2e2c', 0, 0.91, 0.4); for (const x of [-0.22, 0.22]) for (const z of [0.24, 0.55]) k.cyl(0.13, 0.13, 0.03, '#4c5052', x, 0.93, z, 0, 0, 10); k.cyl(0.15, 0.13, 0.17, '#c8412c', -0.22, 1.03, 0.24, 0, 0, 10); for (let i = 0; i < 4; i++) k.cyl(0.035, 0.035, 0.04, DARK, -0.27 + i * 0.18, 0.8, 0.77, Math.PI / 2, 0, 6); k.box(0.9, 0.16, 0.5, '#7d8486', 0, 1.85, 0.28); k.box(0.34, 0.6, 0.3, STEEL, 0, 2.2, 0.18); },
    sink(k) { k.box(1.5, 0.85, 0.65, '#a9793f', 0, 0.43, 0.36); k.box(1.55, 0.06, 0.7, '#cfcabb', 0, 0.88, 0.37); k.box(0.55, 0.03, 0.42, '#6f7779', -0.35, 0.92, 0.38); k.cyl(0.025, 0.025, 0.3, STEEL, -0.35, 1.05, 0.14, 0, 0, 6); k.box(0.04, 0.04, 0.2, STEEL, -0.35, 1.2, 0.22); k.box(0.6, 0.34, 0.4, DARK, 0.36, 1.08, 0.3); k.box(0.36, 0.22, 0.02, GLOW, 0.28, 1.08, 0.51); for (const x of [-0.38, 0.38]) k.box(0.66, 0.68, 0.02, '#8f6433', x, 0.43, 0.7); },
    washer(k) { k.box(0.8, 0.95, 0.7, WHITE, 0, 0.48, 0.4); k.cyl(0.27, 0.27, 0.05, '#8d9396', 0, 0.44, 0.76, Math.PI / 2, 0, 16); k.cyl(0.2, 0.2, 0.06, '#26333a', 0, 0.44, 0.77, Math.PI / 2, 0, 16); k.box(0.7, 0.13, 0.02, '#7d8486', 0, 0.84, 0.76); k.box(0.45, 0.2, 0.35, '#5f86a0', 0, 1.05, 0.4); },
    tv(k) { k.box(1.5, 0.45, 0.45, W2, 0, 0.23, 0.32); k.box(0.3, 0.08, 0.2, DARK, 0, 0.5, 0.3); screen(k, 1.25, 0.95, 0.3); k.box(0.4, 0.09, 0.28, DARK, -0.45, 0.5, 0.35); },
    sofa(k) { k.box(1.8, 0.4, 0.8, '#5d7355', 0, 0.26, 0.45); k.box(1.8, 0.55, 0.22, '#4f6547', 0, 0.68, 0.14); for (const x of [-0.85, 0.85]) k.box(0.2, 0.6, 0.8, '#4f6547', x, 0.36, 0.45); k.box(0.4, 0.34, 0.14, '#c9a24a', -0.5, 0.62, 0.34, -0.25); },
    books(k) { k.box(1.2, 1.9, 0.35, W2, 0, 0.95, 0.2); for (let y = 0; y < 4; y++) { k.box(1.08, 0.38, 0.3, '#33261b', 0, 0.3 + y * 0.45, 0.24); for (let i = 0; i < 9; i++) if (k.r() < 0.85) k.box(0.09, 0.24 + k.r() * 0.1, 0.24, SPINE[Math.floor(k.r() * 5)], -0.47 + i * 0.115, 0.26 + y * 0.45, 0.29); } },
    lamp(k) { k.cyl(0.18, 0.2, 0.05, DARK, 0, 0.03, 0.4, 0, 0, 10); k.cyl(0.025, 0.025, 1.4, '#8d9396', 0, 0.7, 0.4, 0, 0, 6); k.cyl(0.16, 0.28, 0.32, '#e8cf8a', 0, 1.5, 0.4, 0, 0, 12); k.box(0.5, 0.45, 0.4, '#7a3b34', 0.6, 0.23, 0.4); },
    heater(k) { for (let i = 0; i < 9; i++) k.box(0.09, 0.65, 0.12, WHITE, -0.48 + i * 0.12, 0.42, 0.16); k.box(1.1, 0.05, 0.05, '#8d9396', 0, 0.14, 0.16); },
    bed(k) { k.box(1.15, 0.32, 2, W2, 0, 0.2, 1.05); k.box(1.1, 0.2, 1.9, WHITE, 0, 0.45, 1.05); k.box(1.16, 0.16, 1.25, '#5f86a0', 0, 0.5, 1.4); k.box(0.75, 0.14, 0.4, '#f0ece0', 0, 0.6, 0.35); k.box(1.2, 0.95, 0.09, W1, 0, 0.5, 0.06); },
    wardrobe(k) { k.box(1.2, 1.95, 0.6, W1, 0, 0.98, 0.34); k.box(0.03, 1.8, 0.02, '#3a2a1c', 0, 0.98, 0.65); for (const x of [-0.1, 0.1]) k.box(0.03, 0.2, 0.04, STEEL, x, 1, 0.66); k.box(0.7, 0.25, 0.45, '#7d6a4a', 0.1, 2.08, 0.34); },
    dresser(k) { k.box(1.2, 0.8, 0.5, W1, 0, 0.4, 0.3); for (const y of [0.2, 0.42, 0.64]) { k.box(1.1, 0.17, 0.02, W2, 0, y, 0.56); k.box(0.2, 0.03, 0.03, STEEL, 0, y, 0.58); } k.box(0.8, 0.75, 0.05, W2, 0, 1.25, 0.1); k.box(0.68, 0.63, 0.02, '#a9c0c6', 0, 1.25, 0.135); },
    bath(k) { k.box(1.7, 0.55, 0.8, WHITE, 0, 0.28, 0.45); k.box(1.45, 0.04, 0.56, '#7fa8b4', 0, 0.55, 0.45); k.cyl(0.03, 0.03, 0.25, STEEL, 0.7, 0.68, 0.45, 0, 0, 6); k.box(1.9, 0.01, 1.3, '#b7bdb8', 0, 0.012, 0.65); },
    toilet(k) { k.box(1.7, 0.01, 1.3, '#b7bdb8', 0, 0.012, 0.65); k.box(0.42, 0.45, 0.2, WHITE, -0.4, 0.68, 0.14); k.cyl(0.22, 0.15, 0.42, WHITE, -0.4, 0.21, 0.42, 0, 0, 12); k.cyl(0.23, 0.23, 0.05, '#c9c9bf', -0.4, 0.44, 0.42, 0, 0, 12); k.cyl(0.08, 0.12, 0.75, WHITE, 0.4, 0.38, 0.28, 0, 0, 8); k.box(0.55, 0.16, 0.42, WHITE, 0.4, 0.82, 0.3); k.box(0.38, 0.02, 0.26, '#7fa8b4', 0.4, 0.9, 0.32); k.box(0.5, 0.6, 0.03, '#a9c0c6', 0.4, 1.5, 0.12); },
    desk(k) { k.box(1.5, 0.06, 0.7, W1, 0, 0.76, 0.42); for (const x of [-0.68, 0.68]) k.box(0.07, 0.74, 0.62, W2, x, 0.37, 0.42); k.box(0.2, 0.1, 0.16, DARK, -0.1, 0.84, 0.25); screen(k, 0.66, 1.12, 0.25); k.box(0.5, 0.03, 0.17, '#3a3f42', -0.1, 0.81, 0.56); k.box(0.24, 0.5, 0.5, '#33383a', 0.48, 0.26, 0.4); k.box(0.46, 0.07, 0.46, '#7a3b34', -0.1, 0.48, 1.05); k.box(0.46, 0.5, 0.06, '#7a3b34', -0.1, 0.78, 1.28); k.cyl(0.04, 0.04, 0.45, DARK, -0.1, 0.23, 1.05, 0, 0, 6); },
    fan(k) { k.cyl(0.2, 0.22, 0.05, WHITE, 0, 0.03, 0.45, 0, 0, 10); k.cyl(0.03, 0.03, 1, STEEL, 0, 0.5, 0.45, 0, 0, 6); k.cyl(0.32, 0.32, 0.1, '#7f8b8c', 0, 1.2, 0.5, Math.PI / 2, 0, 16); k.cyl(0.28, 0.28, 0.11, DARK, 0, 1.2, 0.505, Math.PI / 2, 0, 16); for (let i = 0; i < 3; i++) k.box(0.5, 0.11, 0.02, STEEL, 0, 1.2, 0.565, 0, 0, i * 1.05); },
    boiler(k) { k.cyl(0.32, 0.32, 1.35, WHITE, 0, 0.85, 0.42, 0, 0, 14); k.cyl(0.33, 0.33, 0.06, '#c0793c', 0, 1.2, 0.42, 0, 0, 14); k.cyl(0.04, 0.04, 0.9, '#c0793c', 0.12, 1.95, 0.42, 0, 0, 6); k.box(0.2, 0.16, 0.06, DARK, 0, 0.6, 0.74); k.box(0.5, 0.2, 0.5, '#5c5a55', 0, 0.1, 0.42); },
    radio(k) { k.box(1.3, 0.06, 0.6, '#5a6142', 0, 0.74, 0.38); for (const x of [-0.55, 0.55]) k.box(0.06, 0.72, 0.5, '#3f452f', x, 0.36, 0.38); k.box(0.6, 0.38, 0.35, '#4a5236', -0.25, 0.96, 0.3); k.box(0.3, 0.12, 0.02, '#e8a43c', -0.33, 1.02, 0.49); for (const x of [-0.12, -0.02]) k.cyl(0.04, 0.04, 0.04, DARK, x, 0.9, 0.49, Math.PI / 2, 0, 8); k.cyl(0.012, 0.012, 1.1, STEEL, -0.48, 1.6, 0.25, 0, 0, 4); k.box(0.5, 0.02, 0.36, '#cbb98a', 0.32, 0.78, 0.4, 0, 0.15); },
    crates(k) { k.box(0.8, 0.6, 0.6, '#7f6345', -0.25, 0.3, 0.4, 0, 0.1); k.box(0.7, 0.45, 0.5, '#6d6a4a', -0.2, 0.83, 0.4, 0, -0.15); k.box(0.6, 0.5, 0.5, '#8a6848', 0.55, 0.25, 0.4, 0, -0.1); }
  };
  const ROOMS = [['fridge', 'stove', 'sink', 'washer', 'tv', 'books', 'sofa', 'heater', 'boiler', 'lamp', 'crates', 'fan'], ['bed', 'wardrobe', 'bath', 'toilet', 'dresser', 'bed', 'heater', 'lamp', 'washer', 'tv', 'books', 'fan'], ['desk', 'books', 'radio', 'bed', 'crates', 'fan', 'sofa', 'tv', 'heater', 'wardrobe', 'lamp', 'crates']], WOOD = [['#8a7a5c', '#7c6d50'], ['#7d6144', '#6d5439'], ['#6f6250', '#615542']];

  function flight(k, fl, y) { const s = M.steps(fl), n = 11; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; k.box(3.2 / n + 0.03, 0.07, 1, W1, s.foot + (s.head - s.foot) * t, y + (i + 1) * H / n - 0.04, s.z, 0, 0, 0, 0.12); } for (const z of [-0.52, 0.52]) k.box(Math.hypot(3.2, H), 0.16, 0.06, W2, 0, y + H / 2 - 0.05, s.z + z, 0, 0, -Math.atan2(H, 3.2)); }
  function shown(h, fl, hurt) { // this floor open, the ones below closed
    const k = new Kit(), p = h.p, [wall, trim] = PAINT[p.tone], y = BASE + fl * H; k.r = M.rng(h.i * 9 + fl + 5); base(k, p); for (let i = 0; i < fl; i++) storey(k, p, i);
    const n = Math.round(p.hw * 2 / 0.42), w = p.hw * 2 / n; for (let i = 0; i < n; i++) k.box(w - 0.02, 0.05, p.hd * 2 - 0.2, WOOD[fl][i % 2], -p.hw + (i + 0.5) * w, y + 0.035, 0, 0, 0, 0, 0.14);
    for (const [axis, s] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]]) { // far walls stay up, near ones are cut low
      const along = axis === 'x' ? p.hw : p.hd, off = (axis === 'x' ? p.hd : p.hw) * s, high = s < 0 ? H - 0.1 : 0.72, gate = fl === 0 && (axis === 'x' ? p.door[1] : p.door[0]) === s, bit = (a, b) => { const l = b - a, m = (a + b) / 2, x = axis === 'x' ? m : off, z = axis === 'x' ? off : m, bw = axis === 'x' ? l : 0.2, d = axis === 'x' ? 0.2 : l; k.box(bw, high, d, wall, x, y + high / 2, z); k.box(bw + 0.02, 0.07, d + 0.1, trim, x, y + high, z); if (s < 0) { k.box(axis === 'x' ? l : 0.04, high - 0.05, axis === 'x' ? 0.04 : l, dim(['#c9bb98', '#a9b8b4', '#c4a98a'][fl], 0.92), axis === 'x' ? m : off + 0.12, y + high / 2, axis === 'x' ? off + 0.12 : m); k.box(axis === 'x' ? l : 0.08, 0.14, axis === 'x' ? 0.08 : l, trim, axis === 'x' ? m : off + 0.14, y + 0.1, axis === 'x' ? off + 0.14 : m); } };
      if (gate) { bit(-along, -0.7); bit(0.7, along); } else bit(-along, along);
    }
    for (const s of M.slots(p)) if (s.dx + s.dz < 0 && !isDoor(p, s, fl)) pane(k, trim, s, p, y, false);
    // Furniture goes between the windows, so nobody stands in a cupboard.
    const by = {}, spots = []; for (const s of M.slots(p)) (by[s.dx + ',' + s.dz] = by[s.dx + ',' + s.dz] || []).push(s); for (const id of ['0,-1', '-1,0', '0,1', '1,0']) { const l = by[id]; for (let i = 0; i + 1 < l.length; i++) { const a = l[i], x = (a.x + l[i + 1].x) / 2, z = (a.z + l[i + 1].z) / 2; if (fl === 0 && a.dx === p.door[0] && a.dz === p.door[1] && Math.abs(a.dx ? z : x) < 1.7) continue; spots.push({ x: a.dx ? a.dx * (p.hw - 0.14) : x, z: a.dz ? a.dz * (p.hd - 0.14) : z, ry: Math.atan2(-a.dx, -a.dz) }); } }
    const marks = hurt ? hurt.marks : [], blown = q => marks.some(m => m.fl === fl && Math.hypot(m.x - q.x, m.z - q.z) < m.r + 0.7); spots.forEach((q, i) => blown(q) ? 0 : at(k, q.x, y + 0.055, q.z, q.ry, () => THINGS[ROOMS[fl][i % 12]](k)));
    for (const m of marks) { if (m.fl > fl) continue; const w = near(p, m); hole(k, p, m, BASE + m.fl * H, m.fl < fl ? H : w.s < 0 ? H - 0.1 : 0.72, m.fl < fl); if (m.fl === fl) scorch(k, m, y); }
    const far = p.hd - 2.05; k.box(2.6, 0.02, 1.3, ['#7a3b34', '#3f5a6b', '#5d7355'][fl], 0, y + 0.07, far); if (fl !== 1 && !blown({ x: 0, z: far })) { k.box(1.3, 0.07, 0.75, W1, 0, y + 0.72, far); for (const x of [-0.55, 0.55]) for (const z of [-0.28, 0.28]) k.box(0.07, 0.7, 0.07, W2, x, y + 0.36, far + z); for (const x of [-0.95, 0.95]) { k.box(0.42, 0.06, 0.42, W2, x, y + 0.45, far); k.box(0.06, 0.5, 0.42, W2, x + Math.sign(x) * 0.19, y + 0.7, far); k.box(0.36, 0.42, 0.36, '#3a2a1c', x, y + 0.22, far); } k.cyl(0.13, 0.13, 0.02, WHITE, -0.3, y + 0.77, far, 0, 0, 10); k.cyl(0.05, 0.05, 0.12, '#c8412c', 0.25, y + 0.82, far + 0.1, 0, 0, 8); }
    if (fl + 1 < h.floors) flight(k, fl, y); if (fl) { const s = M.steps(fl - 1); k.box(3.2, 0.02, 1, '#14110e', 0, y + 0.07, s.z); for (let i = 0; i < 5; i++) k.box(0.27, 0.02, 0.94, dim(W1, 0.75 - i * 0.12), s.head + 0.16 + i * 0.3, y + 0.085, s.z); for (const x of [-0.9, 0.3, 1.55]) k.box(0.06, 0.8, 0.06, W2, x, y + 0.42, s.z + Math.sign(s.z) * 0.54); k.box(2.55, 0.06, 0.08, W1, 0.33, y + 0.84, s.z + Math.sign(s.z) * 0.54); }
    return k.done();
  }
  root.CHouse = { whole, shown, barn };
})(this);
