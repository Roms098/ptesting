// Everything on the canvas: the sky, the arena, the practice bell, effects and the camera.
const View = (() => {
  const INK = Hero.INK, cv = document.getElementById('game'), c = cv.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, hero = Hero.create(), foe = Hero.create(), fx = [], ghosts = [], cam = { x: 1000, y: 640, z: 1 }, shake = 0, flash = 0, clock = 0, ring = 0, dents = 0, chase = 0;
  const who = p => p.who === 'ondro' ? undefined : p.who, airy = p => p.who === 'bram';
  const rnd = (a, b) => a + Math.random() * (b - a);
  const size = () => { const r = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; c.setTransform(r, 0, 0, r, 0, 0); };
  addEventListener('resize', size); size();

  const add = (kind, x, y, life, o) => fx.push(Object.assign({ kind, x, y, life, t: 0 }, o));
  const sparks = (x, y, n, v, col, dir = 0) => { for (let i = 0; i < n; i++) { const a = rnd(0, 6.28), s = rnd(v * 0.3, v); add('spark', x, y, rnd(12, 30), { vx: Math.cos(a) * s + dir * v * 0.6, vy: Math.sin(a) * s, col, r: rnd(2, 5) }); } };
  const debris = (x, y, n) => { for (let i = 0; i < n; i++) add('rock', x + rnd(-40, 40), y, rnd(30, 60), { vx: rnd(-5, 5), vy: rnd(-13, -4), r: rnd(4, 10), a: rnd(0, 6) }); };

  function react(s) {
    for (const e of s.events) {
      if (e.e === 'round') { foe = Hero.create(); chase = 0; fx = fx.filter(f => f.kind === 'toll'); }
      else if (e.e === 'hit') {
        ring = 1; add('burst', e.x, e.y + rnd(-14, 14), e.big ? 15 : 8, { r: e.big ? 88 : 42, a: rnd(0, 6), col: e.beat ? '#fff3b0' : '#fff' });
        add('wave', e.x, e.y, e.big ? 26 : 14, { r: e.big ? 190 : 70, col: e.beat ? '#ffe58f' : '#dffaf2' }); sparks(e.x, e.y, e.big ? 16 : 5, e.big ? 13 : 7, '#ffd98a', e.dir);
        shake = Math.max(shake, e.big ? 15 : 3); if (e.big && !calm) flash = 0.35;
        if (e.beat) add('word', e.x, e.y - 90, 34, { text: 'On beat' });
      } else if (e.e === 'vanish') { add('slice', e.x, e.y, 14, {}); ghosts.push({ x: s.p.x, y: e.y + 60, life: 1, dir: s.p.dir }); }
      else if (e.e === 'appear') { add('wave', e.x, e.y, 18, { r: 90, col: '#fff' }); add('slice', e.x, e.y, 10, {}); chase = 26; }
      else if (e.e === 'awaken') { shake = 6; if (s.p.ground) add('crack', e.x, s.p.y, 320, { seed: 7.3 }); }
      else if (e.e === 'burst' || e.e === 'toll') { const n = e.e === 'toll' || e.stage >= 2 ? 7 : 4; for (let i = 0; i < n; i++) add('wave', e.x, e.y, 40 + i * 10, { r: 260 + i * 150, col: i % 2 ? '#ffe58f' : '#fff' }); if (!calm) flash = 0.9; shake = 30; debris(e.x, s.p.y, 20); if (s.p.ground) add('dust', e.x, s.p.y, 34, { r: 190 }); }
      else if (e.e === 'raise') add(airy(s.p) ? 'gale' : 'bell', e.x, e.y, 52, { big: s.p.stage === 3 ? 1.5 : 1 });
      else if (e.e === 'clash') { shake = 20; if (!calm) flash = 0.6; }
      else if (e.e === 'shove') shake = Math.max(shake, 8);
      else if (e.e === 'clashend') { for (let i = 0; i < 5; i++) add('wave', e.x, e.y, 34 + i * 8, { r: 240 + i * 130, col: i % 2 ? '#ffe58f' : '#fff' }); if (!calm) flash = 0.9; shake = 30; }
      else if (e.e === 'escape') { add('slice', s.d.x, s.d.y - 60, 14, {}); add('slice', e.x, e.y, 14, {}); add('wave', s.d.x, s.d.y - 60, 20, { r: 100, col: '#fff' }); }
      else if (e.e === 'block') { add('wave', e.x, e.y, 12, { r: 50, col: '#bff5ea' }); sparks(e.x, e.y, 4, 7, '#eafff8'); }
      else if (e.e === 'ping') add('wave', e.x, e.y, 12, { r: 34, col: '#fff' });
      else if (e.e === 'rage') { for (let i = 0; i < 4; i++) add('wave', e.x, e.y, 34 + i * 8, { r: 200 + i * 120, col: i % 2 ? '#ff6d5a' : '#fff' }); if (!calm) flash = 0.6; shake = 22; }
      else if (e.e === 'ko') { add('burst', e.x, e.y, 26, { r: 170, a: 0.4, col: '#fff' }); add('wave', e.x, e.y, 46, { r: 520, col: '#ffe58f' }); if (!calm) flash = 0.7; shake = 26; }
      else if (e.e === 'beam') { shake = 12 + e.c * 12; if (!calm) flash = 0.25 + e.c * 0.4; add('wave', s.beam.x, s.beam.y, 24, { r: 200, col: '#fff' }); }
      else if (e.e === 'wall') { add('wave', e.x, e.y, 24, { r: 200, col: '#fff' }); shake = 14; sparks(e.x, e.y, 14, 11, '#ffd98a'); }
      else if (e.e === 'slam') { shake = 18; debris(e.x, e.y, 14); add('crack', e.x, e.y, 200, { seed: Math.random() * 99 }); add('dust', e.x, e.y, 30, { r: 110 }); }
      else if (e.e === 'jump' || e.e === 'land') add('dust', e.x, e.y, 18, { r: 44 });
      else if (e.e === 'fly') add('wave', e.x, e.y, 22, { r: 90, col: '#fff' });
      else if (e.e === 'dash') add('slice', e.x, e.y, 9, {});
      else if (e.e === 'hum') add('pull', e.x, e.y - 60, 26, { r: 130 });
      else if (e.e === 'break') { for (let i = 0; i < 16; i++) add('shard', e.x, e.y, 80, { vx: rnd(-14, 14), vy: rnd(-17, 2), r: rnd(9, 22), a: rnd(0, 6) }); add('wave', e.x, e.y, 40, { r: 420, col: '#ffe58f' }); shake = 26; if (!calm) flash = 0.7; }
      else if (e.e === 'recast') { add('wave', e.x, e.y, 26, { r: 130, col: '#ffe58f' }); dents = 0; }
      else if (e.e === 'hurt') { add('burst', e.x, e.y, 10, { r: 55, a: 1, col: e.br ? '#bff5ea' : '#ff8f70' }); shake = 10; }
      else if (e.e === 'beat') add('toll', 0, 0, 30, {});
    }
  }

  function tick(s) {
    clock++; react(s);
    if (!s.freeze && !(s.phase === 'ko' && s.left > Toll.KO - 60 && clock % 3)) { Hero.tick(hero, s.p, s.tick, s.cine); if (s.d.who !== 'bell') Hero.tick(foe, s.d, s.tick + 11); }
    if (s.cine) { const k = 1 - s.cine / Toll.CINE; shake = Math.max(shake, 2 + k * 9); if (clock % 3 === 0 && s.p.ground) add('rock', s.p.x + rnd(-150, 150), s.p.y, 60, { vx: 0, vy: rnd(-13, -6) - k * 4, r: rnd(4, 11), a: rnd(0, 6) }); if (clock % (s.p.stage >= 2 ? 7 : 11) === 0) add('pull', s.p.x, s.p.y - 64, 24, { r: 230 }); }
    const quick = s.p.dashT > 0 || s.p.voice > 0 && Math.hypot(s.p.vx, s.p.vy) > 5 || Math.hypot(s.p.vx, s.p.vy) > 14;
    if (quick && clock % 3 === 0) ghosts.push({ x: s.p.x, y: s.p.y, dir: s.p.dir, life: 0.7, now: Object.assign({}, hero.now), foot: s.p.ground });
    ghosts = ghosts.filter(g => (g.life -= 0.055) > 0);
    fx = fx.filter(f => { f.t++; if (f.vx != null) { f.x += f.vx; f.y += f.vy; if (f.kind === 'spark') { f.vx *= 0.9; f.vy *= 0.9; } else { f.vy += 0.7; f.a += 0.1; } } return f.t < f.life; });
    shake *= 0.86; flash *= 0.82; ring *= 0.93; if (chase > 0) chase--; dents = 1 - s.d.hp / s.d.max;
    if (s.p.act === 'brace' && s.p.ground && clock % 9 === 0) add('rock', s.p.x + rnd(-70, 70), s.p.y, 45, { vx: 0, vy: rnd(-9, -5), r: rnd(3, 6), a: 1 });
    const d = s.d.gone ? s.p : s.d, wide = Math.abs(d.x - s.p.x), tall = Math.abs(d.y - s.p.y), portrait = H > W;
    const room = portrait ? 0.62 : 0.94;                       // touch controls cover the bottom in portrait
    const z = Math.max(0.42, Math.min(1.5, W / Math.max(portrait ? 430 : 720, wide + (document.body.classList.contains('touch') && !portrait ? 640 : 330)), H * room / Math.max(430, tall + 330)));
    const slow = 0.1, low = y => Math.min(y, 800); cam.z += (z - cam.z) * 0.06;
    if (s.cine || s.p.act === 'toll' && s.p.t < 50) { const giant = s.p.stage === 3, q = (portrait ? 1.35 : Math.min(2.5, H / 300)) * (giant ? 0.68 : 1); cam.z += (q - cam.z) * 0.07; cam.x += (s.p.x - cam.x) * 0.12; cam.y += (s.p.y - (giant ? 120 : 78) - cam.y) * 0.12; return; }
    cam.x += ((s.p.x * 0.55 + d.x * 0.45) - cam.x) * slow;
    cam.y += ((low(s.p.y) * 0.55 + low(d.y) * 0.45) - 70 - cam.y) * slow;
  }

  function bell(x, y, k, body, dark, mouth) {
    c.save(); c.translate(x, y); c.scale(k, k); c.beginPath(); c.moveTo(-30, -118); c.quadraticCurveTo(0, -140, 30, -118); c.bezierCurveTo(56, -96, 40, -30, 82, 0); c.lineTo(-82, 0); c.bezierCurveTo(-40, -30, -56, -96, -30, -118); c.closePath(); c.fillStyle = body; c.fill();
    c.save(); c.clip(); c.fillStyle = dark; c.beginPath(); c.moveTo(-90, 10); c.lineTo(-90, -150); c.lineTo(-22, -150); c.bezierCurveTo(-34, -60, -10, -30, -38, 10); c.fill(); c.fillRect(-90, -22, 180, 5); c.fillRect(-60, -98, 120, 4); c.restore();
    if (mouth) { c.fillStyle = mouth; c.beginPath(); c.ellipse(0, 0, 82, 11, 0, 0, 7); c.fill(); } c.restore();
  }

  function sky(s) {
    const g = c.createLinearGradient(0, 0, 0, H), v = s.p.voice > 0 && s.cine < 6;
    if (v) { g.addColorStop(0, '#3b1730'); g.addColorStop(0.6, '#a83c3a'); g.addColorStop(1, '#f0a45a'); } else { g.addColorStop(0, '#12696b'); g.addColorStop(0.55, '#5bb5a4'); g.addColorStop(1, '#f3e3b3'); }
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const at = (x, y, p) => [W / 2 + (x - cam.x) * p * cam.z, H * 0.46 + (y - cam.y) * p * cam.z];
    // the First Bell, cracked, with a ring leaving it on every beat
    const [bx, by] = at(1120, 560, 0.18), bk = Math.max(W / 1000, H / 620) * (0.9 + cam.z * 0.9);
    c.fillStyle = v ? '#ffcf8a' : '#fff4d2'; c.globalAlpha = 0.5; c.beginPath(); c.arc(bx, by - 60 * bk, 125 * bk, 0, 7); c.fill(); c.globalAlpha = 1;
    for (const f of fx) if (f.kind === 'toll') { const k = f.t / f.life; c.globalAlpha = (1 - k) * 0.4; c.strokeStyle = '#fff'; c.lineWidth = 5 * bk * (1 - k); c.beginPath(); c.arc(bx, by - 60 * bk, (95 + k * 130) * bk, 0, 7); c.stroke(); } c.globalAlpha = 1;
    c.fillStyle = v ? '#5e2436' : '#2c7a74'; c.fillRect(bx - 4 * bk, 0, 8 * bk, Math.max(0, by - 125 * bk));
    bell(bx, by, bk, v ? '#8f3b3f' : '#3f918a', v ? '#5e2436' : '#2c7a74', v ? '#451a2c' : '#205d59');
    c.strokeStyle = v ? '#ffd98a' : '#d5f3df'; c.lineWidth = 3 * bk; c.beginPath(); c.moveTo(bx + 34 * bk, by); c.lineTo(bx + 20 * bk, by - 28 * bk); c.lineTo(bx + 31 * bk, by - 46 * bk); c.lineTo(bx + 14 * bk, by - 78 * bk); c.stroke();
    // floating villages
    for (const [x, y, k, p, seed] of [[380, 620, 0.8, 0.3, 1], [1750, 520, 0.6, 0.26, 2], [2100, 880, 1.1, 0.4, 3], [-100, 900, 1.2, 0.42, 4]]) {
      const [X, Y] = at(x, y, p), z = k * bk * 0.7; c.save(); c.translate(X, Y); c.scale(z, z); c.fillStyle = v ? '#7a3040' : '#78bfae';
      c.beginPath(); c.moveTo(-110, 0); c.lineTo(110, 0); c.lineTo(60, 40); c.lineTo(20, 48); c.lineTo(-8, 92); c.lineTo(-40, 44); c.lineTo(-80, 34); c.fill();
      for (let i = 0; i < 5; i++) { const h = 26 + (i * 37 * seed) % 40, q = -84 + i * 38; c.fillRect(q, -h, 26, h); c.beginPath(); c.moveTo(q - 7, -h); c.lineTo(q + 13, -h - 20); c.lineTo(q + 33, -h); c.fill(); }
      c.fillRect(-2, -400, 3, 400); c.restore();
    }
    // cloud banks
    for (let i = 0; i < 7; i++) { const p = 0.5, x = ((i * 430 - cam.x * p * cam.z + clock * 0.12) % (W + 700) + W + 700) % (W + 700) - 350, y = H * (0.8 + (i % 3) * 0.07) + (640 - cam.y) * 0.3; c.fillStyle = v ? 'rgba(255,196,130,.4)' : 'rgba(255,250,230,.7)'; c.beginPath(); c.ellipse(x, y, 210, 30, 0, 0, 7); c.ellipse(x - 60, y - 18, 90, 30, 0, 0, 7); c.ellipse(x + 50, y - 26, 100, 38, 0, 0, 7); c.fill(); }
  }

  function arena() {
    c.lineJoin = 'round';
    for (const f of Toll.FLOORS) {
      const x = f.x, y = f.y, w = f.w;
      if (f.solid) {
        c.beginPath(); c.moveTo(x - 20, y); c.lineTo(x + w + 20, y); c.lineTo(x + w - 40, y + 70); c.lineTo(x + w - 230, y + 110); c.lineTo(x + w - 330, y + 210); c.lineTo(x + w / 2 + 90, y + 190); c.lineTo(x + w / 2 - 40, y + 330); c.lineTo(x + w / 2 - 190, y + 180); c.lineTo(x + 260, y + 170); c.lineTo(x + 140, y + 90); c.lineTo(x + 20, y + 60); c.closePath();
        c.fillStyle = '#4b5f57'; c.fill(); c.lineWidth = 6; c.strokeStyle = INK; c.stroke();
        c.save(); c.clip(); c.fillStyle = '#374842'; for (let i = 0; i < 9; i++) { const q = x + i * 170; c.beginPath(); c.moveTo(q, y + 50); c.lineTo(q + 80, y + 40); c.lineTo(q + 40, y + 330); c.lineTo(q - 60, y + 330); c.fill(); }
        c.fillStyle = '#d8c897'; c.fillRect(x - 30, y, w + 60, 26); c.fillStyle = '#a8966a'; c.fillRect(x - 30, y + 18, w + 60, 10); c.strokeStyle = INK; c.lineWidth = 3; for (let i = 0; i < w; i += 88) { c.beginPath(); c.moveTo(x + i, y); c.lineTo(x + i - 8, y + 28); c.stroke(); } c.beginPath(); c.moveTo(x - 30, y + 28); c.lineTo(x + w + 30, y + 28); c.stroke(); c.restore();
      } else {
        c.strokeStyle = INK; c.lineWidth = 9; for (const q of [x + 24, x + w - 24]) { c.beginPath(); c.moveTo(q, y); c.lineTo(q, y - 1400); c.stroke(); } c.strokeStyle = '#c9954a'; c.lineWidth = 4; c.setLineDash([13, 7]); for (const q of [x + 24, x + w - 24]) { c.beginPath(); c.moveTo(q, y); c.lineTo(q, y - 1400); c.stroke(); } c.setLineDash([]);
        c.beginPath(); c.moveTo(x - 8, y); c.lineTo(x + w + 8, y); c.lineTo(x + w - 12, y + 24); c.lineTo(x + 12, y + 24); c.closePath(); c.fillStyle = '#d39a45'; c.fill(); c.lineWidth = 5; c.strokeStyle = INK; c.stroke(); c.fillStyle = '#8a5a22'; c.fillRect(x + 8, y + 14, w - 16, 7); c.fillStyle = '#ffe3a0'; c.fillRect(x + 6, y + 4, w - 12, 3);
      }
    }
  }

  function rival(s) {
    const d = s.d, wind = Math.min(1, Math.hypot(d.vx, d.vy) / 12 + (d.rage ? 0.4 : 0)), warn = d.act === 'heavy' && d.t <= d.move.s, aim = d.act === 'aim';
    if (d.inv > 0 && !d.stun && clock % 4 < 2 && s.phase === 'fight') c.globalAlpha = 0.45;
    if (d.rage) for (let i = 0; i < 3; i++) { const k = ((clock + i * 17) % 51) / 51; c.strokeStyle = '#ff6d5a'; c.lineWidth = 4; c.save(); c.globalAlpha *= Math.sin(k * Math.PI); c.beginPath(); c.ellipse(d.x, d.y - k * 150, 58, 13, 0, 0, 7); c.stroke(); c.restore(); }
    Hero.draw(c, foe, d.x, d.y, d.dir, d.ground, { who: d.who, rage: d.rage, wind, time: clock, glow: aim ? 1 : 0 }); c.globalAlpha = 1;
    if (warn || aim) { const k = warn ? 1 - d.t / d.move.s : 1 - Math.min(1, d.aim / 26); c.strokeStyle = warn ? '#ff5b3a' : '#eafff8'; c.lineWidth = 5; c.beginPath(); c.arc(d.x, d.y - 66, 64 + k * 60, 0, 7); c.stroke(); }
    if (d.brace > 0) { c.strokeStyle = '#eafff8'; c.lineWidth = 5; c.beginPath(); c.ellipse(d.x + d.dir * 40, d.y - 64, 15, 70, 0, 0, 7); c.stroke(); }
  }

  // The practice bell: a cast bronze body on timber legs.
  function dummy(s) {
    const d = s.d; if (d.gone) return;
    const sw = d.swing, wob = ring * Math.sin(clock * 0.9) * 0.16, spin = d.launched && !d.ground ? Math.max(-1.2, Math.min(1.2, d.vx * 0.045)) : 0;
    c.save(); c.translate(d.x, d.y); c.translate(0, -56); c.rotate(spin + wob); c.translate(0, 56); c.scale(d.dir, 1); c.lineCap = c.lineJoin = 'round';
    const leg = (x, k) => { for (const [w, col] of [[14, INK], [8, '#a5774c']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x, -34); c.lineTo(x + k, -5); c.lineTo(x + k + 9, -4); c.stroke(); } };
    const air = d.ground ? 0 : 10; leg(-15, -8 - air); leg(15, 6 + air);
    const arm = (x, a, big) => { const e = { x: x + Math.sin(a) * 34, y: -70 + Math.cos(a) * 34 }; for (const [w, col] of [[14, INK], [8, '#a5774c']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x, -70); c.lineTo(e.x, e.y); c.stroke(); } if (big) { c.fillStyle = '#7d8f88'; c.strokeStyle = INK; c.lineWidth = 4; c.beginPath(); c.arc(e.x, e.y, 14, 0, 7); c.fill(); c.stroke(); } };
    arm(-24, -0.7, false);
    c.save(); c.translate(0, -26); bell(0, 0, 0.66, '#c98f3e', '#8a5a22'); c.scale(0.66, 0.66); c.beginPath(); c.moveTo(-30, -118); c.quadraticCurveTo(0, -140, 30, -118); c.bezierCurveTo(56, -96, 40, -30, 82, 0); c.lineTo(-82, 0); c.bezierCurveTo(-40, -30, -56, -96, -30, -118); c.closePath(); c.lineWidth = 6; c.strokeStyle = INK; c.stroke();
    if (ring > 0.6) { c.globalAlpha = (ring - 0.5) * 1.4; c.fillStyle = '#fff'; c.fill(); c.globalAlpha = 1; } c.restore();
    c.strokeStyle = INK; c.lineWidth = 4; c.beginPath(); c.moveTo(6, -84); c.lineTo(14, -78); c.moveTo(14, -84); c.lineTo(6, -78); c.moveTo(-13, -84); c.lineTo(-5, -78); c.moveTo(-5, -84); c.lineTo(-13, -78); c.moveTo(-6, -62); c.lineTo(9, -62); c.stroke();
    if (dents > 0.25) { c.lineWidth = 3; c.beginPath(); c.moveTo(20, -30); c.lineTo(14, -46); c.lineTo(23, -56); if (dents > 0.6) { c.lineTo(15, -72); c.moveTo(-34, -32); c.lineTo(-22, -46); c.lineTo(-28, -60); } c.stroke(); }
    const a = sw ? (sw < 32 ? 0.7 + sw / 32 * 2.3 : Math.max(1.2, 3 - (sw - 31) * 0.5)) : 0.6; arm(24, a, true);
    c.restore();
    if (sw && sw < 32) { c.strokeStyle = '#ff5b3a'; c.lineWidth = 5; c.beginPath(); c.arc(d.x, d.y - 60, 70 + (32 - sw) * 1.6, 0, 7); c.stroke(); }
  }

  function aura(s) {
    const p = s.p, v = p.voice > 0; if (!v && p.act !== 'brace' && p.act !== 'aim') return;
    const col = airy(p) ? (v ? '#a9ecff' : '#eafaff') : v ? '#ffe58f' : '#d9fff3', y = p.y - 64;
    // sound, not fire: stacked standing-wave rings around the body
    for (let i = 0; i < 4; i++) { const k = ((clock * (v ? 1.3 : 1) + i * 13) % 52) / 52; c.globalAlpha = Math.sin(k * Math.PI) * 0.85; c.strokeStyle = col; c.lineWidth = v ? 5 : 3.5; c.beginPath(); const w = (v ? 62 : 50) + Math.sin(k * 9) * 8; c.ellipse(p.x, p.y - k * 150, w, w * 0.24, 0, 0, 7); c.stroke(); }
    c.globalAlpha = 0.28; const g = c.createRadialGradient(p.x, y, 10, p.x, y, 120); g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(p.x - 130, y - 130, 260, 260); c.globalAlpha = 1;
  }

  const TINT = { bronze: ['#ff8a4a', '#ffe07a', '#fff1a8'], teal: ['#36b3a2', '#a9f0dd', '#fff'], gale: ['#4a86d8', '#a9ecff', '#fff'], sabine: ['#b23a72', '#ffc4dc', '#fff'], oriel: ['#d23a33', '#ffb39c', '#fff'] };
  const tint = p => airy(p) ? 'gale' : p.voice ? 'bronze' : 'teal';
  function beam(b, hue) {
    const [A, B, C] = TINT[hue];
    const k = Math.min(1, b.t / 5) * Math.min(1, (b.life - b.t) / 7 + 0.1), w = b.w * k * (1 + Math.sin(clock * 1.7) * 0.06);
    c.save(); c.translate(b.x, b.y); c.scale(b.dir, 1); c.rotate(b.ang);
    const shape = (q, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, -q * 0.45); c.quadraticCurveTo(60, -q, 130, -q); c.lineTo(b.len - q, -q); c.arc(Math.max(q, b.len - q), 0, q, -Math.PI / 2, Math.PI / 2); c.lineTo(130, q); c.quadraticCurveTo(60, q, 0, q * 0.45); c.fill(); };
    shape(w + 7, INK); shape(w, A); shape(w * 0.72, B); shape(w * 0.4, '#fff');
    c.lineWidth = 6; for (let x = (clock * 26) % 74; x < b.len; x += 74) { const q = w * (1.15 + 0.3 * Math.sin(x * 0.03 - clock * 0.4)) * Math.min(1, x / 110 + 0.35); c.strokeStyle = INK; c.lineWidth = 9; c.beginPath(); c.ellipse(x, 0, q * 0.26, q, 0, -1.6, 1.6); c.stroke(); c.strokeStyle = C; c.lineWidth = 4; c.stroke(); }
    c.restore();
  }

  function effects(front) {
    for (const f of fx) {
      const k = f.t / f.life, out = 1 - Math.pow(1 - k, 3); if (front !== (f.kind !== 'crack' && f.kind !== 'dust')) continue;
      c.globalAlpha = 1;
      if (f.kind === 'wave') { c.globalAlpha = 1 - k; c.strokeStyle = f.col; c.lineWidth = 12 * (1 - k) + 1; c.beginPath(); c.arc(f.x, f.y, f.r * out, 0, 7); c.stroke(); }
      else if (f.kind === 'pull') { c.globalAlpha = k * 0.8; c.strokeStyle = '#eafff8'; c.lineWidth = 3; c.beginPath(); c.arc(f.x, f.y, f.r * (1 - k) + 20, 0, 7); c.stroke(); }
      else if (f.kind === 'burst') { const n = 9, r = f.r * (0.6 + out * 0.5); for (const [m, col] of [[1.18, INK], [1, f.col], [0.5, '#ffd06a']]) { c.fillStyle = col; c.beginPath(); for (let i = 0; i < n * 2; i++) { const a = f.a + i * Math.PI / n, q = r * m * (i % 2 ? 0.42 : 0.75 + ((i * 7) % 5) / 10) * (1 - k * 0.5); c.lineTo(f.x + Math.cos(a) * q, f.y + Math.sin(a) * q); } c.fill(); } }
      else if (f.kind === 'spark') { c.strokeStyle = f.col; c.lineWidth = f.r * (1 - k); c.lineCap = 'round'; c.beginPath(); c.moveTo(f.x, f.y); c.lineTo(f.x - f.vx * 2.4, f.y - f.vy * 2.4); c.stroke(); }
      else if (f.kind === 'rock' || f.kind === 'shard') { c.save(); c.translate(f.x, f.y); c.rotate(f.a); c.fillStyle = f.kind === 'rock' ? '#d8c897' : '#d39a45'; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(-f.r, -f.r * 0.5); c.lineTo(f.r * 0.6, -f.r); c.lineTo(f.r, f.r * 0.5); c.lineTo(-f.r * 0.4, f.r * 0.8); c.closePath(); c.fill(); c.stroke(); c.restore(); }
      else if (f.kind === 'slice') { c.fillStyle = INK; for (let i = 0; i < 5; i++) { const y = f.y - 44 + i * 22, w = 60 * (1 - k); c.fillRect(f.x - w + (i % 2 ? 1 : -1) * k * 46, y, w * 2, 6 * (1 - k)); c.fillStyle = i % 2 ? INK : '#fff'; } }
      else if (f.kind === 'dust') { c.globalAlpha = (1 - k) * 0.8; c.fillStyle = '#fff4d2'; for (const q of [-1, -0.5, 0.5, 1]) { c.beginPath(); c.arc(f.x + q * f.r * out, f.y - 6 - 8 * out, f.r * 0.2 * (1 - k * 0.5), 0, 7); c.fill(); } }
      else if (f.kind === 'crack') { c.globalAlpha = Math.min(1, (1 - k) * 3); c.strokeStyle = INK; c.lineWidth = 4; for (let i = 0; i < 6; i++) { const a = -70 + i * 28; c.beginPath(); c.moveTo(f.x, f.y + 3); c.lineTo(f.x + a * 0.6, f.y + 9 + (i * f.seed) % 8); c.lineTo(f.x + a * 1.3, f.y + 5 + (i * 5) % 14); c.stroke(); } }
      else if (f.kind === 'bell') { const q = Math.min(1, k * 1.5), sz = 0.6 + q * 0.7; c.globalAlpha = 0.4 + q * 0.6; bell(f.x, f.y - 104 - 26 * q, sz, '#ffd98a', '#d3873a', '#fff3b0'); c.globalAlpha = 1; }
      else if (f.kind === 'gale') { const q = Math.min(1, k * 1.4) * f.big; for (let i = 0; i < 8; i++) { const w = (30 + i * 17) * q, y = f.y + 50 - i * 27 * q, g = clock * 0.3 + i; for (const [e, col] of [[7, INK], [0, i % 2 ? '#a9ecff' : '#fff']]) { c.strokeStyle = col; c.lineWidth = 7 + e; c.lineCap = 'round'; c.beginPath(); c.ellipse(f.x + Math.sin(g) * 6, y, w, w * 0.24, 0, g, g + 4.4); c.stroke(); } } }
      else if (f.kind === 'word') { c.globalAlpha = 1 - k * k; c.font = '26px Dela'; c.textAlign = 'center'; c.lineWidth = 7; c.strokeStyle = INK; c.strokeText(f.text, f.x, f.y - out * 26); c.fillStyle = '#fff3b0'; c.fillText(f.text, f.x, f.y - out * 26); }
    } c.globalAlpha = 1;
  }

  function lines(s) { // ink speed lines during a chase or a beam
    if (calm || !(chase || s.beam || s.clash)) return; const n = 26, R = Math.hypot(W, H) / 2; c.fillStyle = 'rgba(255,255,255,.75)';
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + ((clock >> 1) * 1.7 + i * i) % 0.2, r = R * (0.62 + ((i * 53 + (clock >> 1) * 31) % 30) / 100), q = 0.011; c.beginPath(); c.moveTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r); c.lineTo(W / 2 + Math.cos(a - q) * R * 1.1, H / 2 + Math.sin(a - q) * R * 1.1); c.lineTo(W / 2 + Math.cos(a + q) * R * 1.1, H / 2 + Math.sin(a + q) * R * 1.1); c.fill(); }
  }

  function swoosh(s) { // smear behind fast strikes
    const p = s.p, m = p.move; if ((p.act !== 'light' && p.act !== 'heavy') || p.t <= m.s || p.t > m.s + m.a + 4) return;
    const k = (p.t - m.s) / (m.a + 4), big = p.act === 'heavy'; c.save(); c.translate(p.x, p.y - 74); c.scale(p.dir, 1); c.globalAlpha = 1 - k; c.fillStyle = p.voice ? '#ffe58f' : '#fff';
    c.beginPath();
    if (big || m.n === 'upper') { const r = big ? 112 : 92, up = m.n === 'upper'; c.arc(0, 0, r, up ? 1.2 : -2, up ? -1.4 : 0.8, up); c.arc(up ? 8 : -12, up ? 14 : -8, r * 0.78, up ? -1.4 : 0.8, up ? 1.2 : -2, !up); }
    else { c.moveTo(10, -13); c.lineTo(104, 0); c.lineTo(10, 13); c.moveTo(24, -36); c.lineTo(86, -28); c.lineTo(24, -26); c.moveTo(24, 28); c.lineTo(84, 24); c.lineTo(24, 36); }
    c.fill(); c.restore();
  }

  function draw(s) {
    const p = s.p, portrait = H > W, menu = !document.body.classList.contains('playing'), keep = cam;
    // Behind the start card the camera frames the hero in whatever space the card leaves.
    const card = Math.min(430, W - 48) + W * 0.05, midX = menu && !portrait ? (W + card) / 2 : W / 2, midY = H * (menu ? (portrait ? 0.14 : 0.55) : portrait ? 0.4 : 0.52);
    const star = document.body.dataset.menu === 'vs' ? s.d : p;
    if (menu) cam = { x: star.x, y: star.y - 62, z: portrait ? Math.max(1, H / 640) : Math.min(3, H / 270, (W - card) / 200) };
    sky(s);
    c.save(); c.translate(midX + rnd(-shake, shake) * (calm ? 0 : 0.6), midY + rnd(-shake, shake) * (calm ? 0 : 0.6)); c.scale(cam.z, cam.z); c.translate(-cam.x, -cam.y);
    arena(); effects(false); if (s.d.who === 'bell') dummy(s); else rival(s);
    for (const g of ghosts) { c.globalAlpha = g.life * 0.6; Hero.draw(c, g.now ? { now: g.now } : hero, g.x, g.y, g.dir, g.foot, { flat: airy(p) ? '#cfeeff' : p.voice ? '#ffb35c' : '#c9fff0', stage: p.stage, who: who(p) }); } c.globalAlpha = 1;
    aura(s);
    const charge = p.act === 'aim' ? Math.min(1, p.aim / 70) : 0, wind = Math.min(1, Math.hypot(p.vx, p.vy) / 12 + (p.voice || charge ? 0.5 : 0));
    const seen = s.cine > 6 ? p.stage - 1 : p.stage, j = Hero.draw(c, hero, p.x + (s.cine ? rnd(-2, 2) * (1 - s.cine / Toll.CINE) : 0) + (charge ? rnd(-1, 1) * charge * 2 : 0), p.y, p.dir, p.ground, { who: who(p), stage: seen, voice: seen > 0 || s.cine > 0 && s.cine < 70, yell: p.act === 'beam' || p.act === 'awaken' || p.act === 'heavy' || p.act === 'toll', glow: charge || (p.act === 'beam' ? 1 : 0), wind, time: clock });
    if (charge) { const x = p.x + j.wF.x * 1.08 * p.dir, y = p.y + j.wF.y * 1.08, r = 8 + charge * 26 + Math.sin(clock) * 2; for (const [q, col] of [[r + 4, INK], [r, p.voice ? '#ffb35c' : '#7fe3cf'], [r * 0.6, '#fff']]) { c.fillStyle = col; c.beginPath(); c.arc(x, y, q, 0, 7); c.fill(); } }
    swoosh(s);
    if (s.beam) beam(s.beam, tint(p));
    if (s.clash) { // both beams end where they meet
      const d = s.d, a = { x: p.x + p.dir * 52, y: p.y - 74 }, b = { x: d.x + d.dir * 52, y: d.y - 74 }, k = 0.5 + s.clash.pos * 0.38, m = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      for (const [o, dir, hue] of [[a, p.dir, tint(p)], [b, d.dir, d.who]]) beam({ x: o.x, y: o.y, dir, ang: Math.atan2(m.y - o.y, Math.abs(m.x - o.x) || 1), len: Math.hypot(m.x - o.x, m.y - o.y), w: 44, t: 20, life: 99 }, hue);
      const r = 74 + Math.sin(clock * 1.3) * 9; for (const [q, col] of [[r + 9, INK], [r, '#ffe58f'], [r * 0.68, '#fff']]) { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 22; i++) { const g = i * Math.PI / 11 + clock * 0.08, z = q * (i % 2 ? 0.74 : 1.08); c.lineTo(m.x + Math.cos(g) * z, m.y + Math.sin(g) * z); } c.fill(); }
      if (clock % 2) sparks(m.x, m.y, 2, 16, '#fff3b0');
    }
    for (const b of s.needles) { c.save(); c.translate(b.x, b.y); c.lineCap = 'round'; if (b.who === 'oriel') { c.rotate(clock * 0.2); for (const [w, col] of [[13, INK], [7, '#ff6d5a']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(0, 0, 14, 0, 4.4); c.stroke(); } } else { c.rotate(Math.atan2(b.vy, b.vx)); for (const [w, col] of [[11, INK], [5, '#ffc4dc']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(-34, 0); c.lineTo(20, 0); c.stroke(); } } c.restore(); }
    for (const b of s.bolts) { c.save(); c.translate(b.x, b.y); c.rotate(Math.atan2(b.vy, b.vx)); for (const [w, col] of [[11, INK], [6, p.voice ? '#ffe58f' : '#d9fff3']]) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; for (const q of [0, -16]) { c.beginPath(); c.ellipse(q, 0, 7, 19 + q * 0.5, 0, -1.4, 1.4); c.stroke(); } } c.restore(); }
    effects(true); c.restore(); lines(s);
    if (flash > 0.02) { c.fillStyle = `rgba(255,250,225,${flash})`; c.fillRect(0, 0, W, H); }
    cam = keep;
  }
  return { tick, draw, hero, reset() { fx = []; ghosts = []; } };
})();
