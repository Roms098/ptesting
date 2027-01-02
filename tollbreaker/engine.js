// Rules only, no graphics. One step() is 1/60 s. Works in the browser (window.Toll) and in node.
(function (root) {
  const BEAT = 30, WINDOW = 6;            // 120 bpm; a press this close to a beat counts as on it
  const W = 2000, CEIL = 60;
  const FLOORS = [
    { x: 300, w: 1400, y: 760, solid: true },
    { x: 440, w: 270, y: 610 }, { x: 1290, w: 270, y: 610 }, { x: 850, w: 300, y: 470 },
  ];
  const VOICE = 720, MUTE = 240, CINE = 110;      // Second Voice, the silence after it, the transformation scene
  const READY = 100, KO = 150, ROUND = 90 * 60;
  const GIANT = 540, CLASH = 240;                 // the third form's time, the longest beam clash
  const HEROES = { ondro: { speed: 1, power: 1, vanish: 3 }, bram: { speed: 1.2, power: 0.93, vanish: 4 } };
  // think: ticks between choices. push: strength in a beam clash. escape: hits taken in a row before slipping away. guard: chance to brace against an attack. shot: chance to shoot from afar.
  const RIVALS = {
    bell: { hp: 700, power: 2, think: 40, escape: 99, guard: 0, shot: 0, push: 0, speed: 3.4 },
    sabine: { hp: 1300, power: 2.6, think: 13, escape: 5, guard: 0.5, shot: 0.45, push: 0.0085, speed: 7.6 },
    oriel: { hp: 1400, power: 2.4, think: 11, escape: 5, guard: 0.6, shot: 0.5, push: 0.0105, speed: 6.6 },
  };
  const FOE_LIGHTS = [
    { n: 'jab', s: 9, a: 3, r: 7, d: 26, reach: 100 }, { n: 'cross', s: 6, a: 3, r: 7, d: 26, reach: 100 },
    { n: 'kick', s: 8, a: 3, r: 18, d: 44, reach: 112, launch: [13, -7] },
  ];
  const FOE_HEAVY = { n: 'smash', s: 24, a: 4, r: 24, d: 92, reach: 128, launch: [17, -6] };
  // s: windup, a: active, r: recovery (ticks)
  const LIGHTS = [
    { n: 'jab', s: 3, a: 2, r: 4, d: 14, reach: 96 }, { n: 'cross', s: 3, a: 2, r: 4, d: 14, reach: 96 },
    { n: 'jab', s: 3, a: 2, r: 4, d: 14, reach: 96 }, { n: 'kick', s: 4, a: 3, r: 6, d: 22, reach: 108 },
    { n: 'upper', s: 5, a: 3, r: 12, d: 36, reach: 100, launch: [5, -13] },
  ];
  const HEAVY = { n: 'smash', s: 11, a: 4, r: 16, d: 70, reach: 125 };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const near = (v, to, by) => v < to ? Math.min(to, v + by) : Math.max(to, v - by);

  function create(o = {}) {
    const R = RIVALS[o.rival], s = {
      tick: 0, freeze: 0, events: [], bolts: [], beam: null, combo: 0, comboT: 0, comboD: 0, prev: {}, buf: {},
      p: { x: 820, y: 760, vx: 0, vy: 0, dir: 1, ground: true, fly: false, act: null, t: 0, move: null, chain: 0, chainT: 0,
        landed: false, beat: false, res: 0, voice: 0, mute: 0, aim: 0, dashT: 0, dashCd: 0, vanish: 0, hover: 0, inv: 0, hp: 600, stun: 0, drop: 0, h: 118 },
      d: { x: 1160, y: 760, vx: 0, vy: 0, dir: -1, ground: true, hp: 600, stun: 0, launched: false, gone: 0, swing: 0, wait: 120, hover: 0, drop: 0, h: 112 },
      spar: false, needles: [], cine: 0, clash: null, phase: 'free', seed: 7,
    };
    s.p.who = o.hero || 'ondro'; s.H = HEROES[s.p.who]; Object.assign(s.p, { stage: 0, max: 600 }); Object.assign(s.d, { max: 600, act: null, t: 0, move: null, chain: 0, inv: 0, brace: 0, fly: false, dashT: 0, aim: 0, think: 0, want: 0, rage: false, who: o.rival || 'bell' });
    if (R) { s.R = R; s.wins = [0, 0]; s.round = 0; s.spar = true; s.p.max = 900; s.d.max = R.hp; round(s); }
    return s;
  }
  function round(s) {
    const base = { y: 760, vx: 0, vy: 0, ground: true, fly: false, act: null, t: 0, stun: 0, inv: 0, hover: 0, drop: 0, dashT: 0, aim: 0, brace: 0 };
    Object.assign(s.p, base, { x: 820, dir: 1, hp: s.p.max, voice: 0, stage: 0, mute: 0, vanish: 0, chain: 0 });
    Object.assign(s.d, base, { x: 1180, dir: -1, hp: s.d.max, launched: false, gone: 0, swing: 0, wait: 50, think: 0, want: 0, rage: false });
    Object.assign(s, { phase: 'ready', left: READY, time: ROUND, beam: null, bolts: [], needles: [], combo: 0, comboD: 0, comboT: 0, buf: {}, freeze: 0, cine: 0, clash: null });
    s.round++; s.events.push({ e: 'round', n: s.round });
  }
  const rnd = s => (s.seed = (s.seed * 16807) % 2147483647) / 2147483647;
  function endRound(s, pWins) {
    s.wins[pWins ? 0 : 1]++; s.phase = 'ko'; s.left = KO; s.won = pWins; s.beam = null; s.cine = 0;
    s.events.push({ e: 'ko', x: (pWins ? s.d : s.p).x, y: body(pWins ? s.d : s.p), won: pWins });
  }
  const offBeat = tick => { const m = tick % BEAT; return Math.min(m, BEAT - m); };
  const body = o => o.y - 60;

  function gain(s, n) {
    const p = s.p; if (p.stage === 3 || p.mute) return; if (p.stage) n *= 2;
    const was = p.res; p.res = Math.min(100, p.res + n);
    if (was < 100 && p.res === 100) s.events.push({ e: 'full' });
  }

  function strike(s, dmg, vx, vy, o) {
    const p = s.p, d = s.d; if (d.gone || d.inv > 0 || s.phase === 'ko') return false;
    dmg *= [1, 1.3, 1.6, 2][p.stage] * s.H.power;
    if (o.beat) dmg *= 1.25;
    if (d.brace > 0 && !o.smash) {
      dmg = Math.ceil(dmg * 0.2); d.hp = Math.max(1, d.hp - dmg); d.vx = Math.sign(vx) * 4; s.freeze = Math.max(s.freeze, 2);
      s.events.push({ e: 'block', x: (d.x + p.x) / 2, y: body(d) }); return true;
    }
    if (s.R && d.who !== 'bell') dmg *= Math.max(0.35, 1 - s.combo * 0.07); // long combos fade
    dmg = Math.max(1, Math.round(dmg));
    if (d.act === 'heavy' && !o.smash && d.t <= d.move.s && d.hp > dmg) { // armoured wind-up
      d.hp -= dmg; s.combo++; s.comboD += dmg; s.comboT = 80; gain(s, 3); s.events.push({ e: 'block', x: (d.x + p.x) / 2, y: body(d) }); return true;
    }
    d.brace = 0; d.act = null; d.aim = 0; d.dashT = 0; d.fly = false;
    d.hp = Math.max(0, d.hp - dmg); d.swing = 0; d.wait = 90;
    d.vx = vx; d.vy = vy; d.stun = o.stun || 26; d.launched = !!o.launch; d.hover = o.launch ? 0 : 14;
    if (vy < 0) d.ground = false;
    s.combo++; s.comboD += dmg; s.comboT = 80;
    s.freeze = Math.max(s.freeze, o.freeze == null ? 3 : o.freeze);
    gain(s, o.beat ? 12 : 3);
    s.events.push({ e: 'hit', x: (d.x * 2 + p.x) / 3, y: body(d), dir: p.dir, dmg, big: !!o.launch, beat: !!o.beat, kind: o.kind });
    if (d.hp === 0 && s.phase === 'free') { d.gone = 110; s.events.push({ e: 'break', x: d.x, y: body(d) }); }
    return true;
  }

  // The player takes a hit. Bronze Voice and a beam in progress are not interrupted.
  function hurt(s, dmg, vx, vy, stun) {
    const p = s.p; if (p.inv > 0 || s.cine || s.phase === 'ko') return false;
    const br = p.act === 'brace'; dmg = Math.round(br ? dmg * 0.25 : dmg);
    p.hp = Math.max(0, p.hp - dmg); s.freeze = Math.max(s.freeze, br ? 2 : 5); gain(s, 2);
    s.events.push({ e: 'hurt', x: p.x, y: body(p), dmg, br });
    if (br) p.vx = vx * 0.4;
    else if (p.stage < 2 && p.act !== 'beam') { p.stun = stun; p.act = null; p.aim = 0; p.fly = false; p.dashT = 0; p.vx = vx; p.vy = vy; if (vy < -4) p.inv = stun + 22; }
    if (!p.hp && s.phase === 'free') { p.hp = p.max; p.res = 0; s.events.push({ e: 'down' }); }
    return true;
  }

  // Two beams meet. Taps push one way, the rival pushes the other.
  function startClash(s) {
    const p = s.p, d = s.d; p.dir = Math.sign(d.x - p.x) || 1; d.dir = -p.dir;
    Object.assign(p, { act: 'beam', t: 0, aim: 0, vx: 0, vy: 0, stun: 0 }); Object.assign(d, { act: 'beam', t: 0, aim: 0, vx: 0, vy: 0, stun: 0, brace: 0, dashT: 0, launched: false });
    s.beam = null; s.bolts = []; s.needles = []; s.clash = { t: 0, pos: 0 }; s.events.push({ e: 'clash' });
  }
  function clashStep(s, hit) {
    const k = s.clash, p = s.p, d = s.d; k.t++;
    for (const b of ['light', 'heavy', 'blast']) { const h = hit(b); if (h) { k.pos += h.beat ? 0.11 : 0.085; s.events.push({ e: 'shove' }); } }
    k.pos -= s.R.push * (1 + k.t / CLASH * 0.5);
    if (Math.abs(k.pos) < 1 && k.t < CLASH) return;
    const won = k.pos > 0; s.clash = null; p.act = d.act = null; s.buf = {}; d.wait = 30;
    s.events.push({ e: 'clashend', won, x: (won ? d : p).x, y: body(won ? d : p) }); if (won) s.events.push({ e: 'did', m: 'clash' });
    if (won) { d.inv = 0; s.combo = 0; strike(s, 180, p.dir * 24, -8, { launch: true, smash: true, stun: 60, freeze: 12, kind: 'beam' }); }
    else { p.inv = 0; hurt(s, 170, d.dir * 20, -8, 40); }
  }

  function begin(s, name, move, beat) {
    const p = s.p, d = s.d, dx = d.x - p.x, dy = d.y - p.y;
    p.act = name; p.move = move; p.t = 0; p.landed = false; p.beat = beat; p.chainT = 40;
    // Attacks home in on a close target, so strings hold together in the air.
    if (!d.gone && Math.abs(dx) < 330 && Math.abs(dy) < 230 && (Math.abs(dx) < 130 || Math.sign(dx) === p.dir)) {
      if (dx) p.dir = Math.sign(dx);
      const n = move.s + 1, gap = dx - p.dir * 70;
      p.vx = clamp(gap / n, -30, 30);
      if (!p.ground || Math.abs(dy) > 40) { p.vy = clamp(dy / n, -24, 24); if (p.vy < 0) p.ground = false; }
    } else p.vx += p.dir * 3;
    s.events.push({ e: 'swing', big: name === 'heavy' });
  }

  function move(s, o, gravity) {
    if (gravity) o.vy = Math.min(17, o.vy + 0.75);
    const py = o.y; o.x += o.vx; o.y += o.vy; o.ground = false;
    if (o.x < 50 || o.x > W - 50) {
      o.x = clamp(o.x, 50, W - 50);
      if (o.launched && Math.abs(o.vx) > 9) s.events.push({ e: 'wall', x: o.x, y: body(o) });
      o.vx *= o.launched ? -0.55 : 0;
    }
    if (o.y < CEIL + o.h) { o.y = CEIL + o.h; if (o.vy < 0) o.vy = 0; }
    for (const f of FLOORS) {
      if (o.x < f.x - 14 || o.x > f.x + f.w + 14 || o.vy < 0 || py > f.y + 0.01 || o.y < f.y) continue;
      if (!f.solid && o.drop > 0) continue;
      o.y = f.y; o.ground = true;
      if (o.launched && o.vy > 12) { s.events.push({ e: 'slam', x: o.x, y: f.y }); o.vy *= -0.45; o.ground = false; } else o.vy = 0;
      break;
    }
    if (o.drop > 0) o.drop--;
    if (o.y > 1250) { if (s.phase === 'fight') o.hp = Math.max(1, o.hp - 80); o.x = W / 2; o.y = 300; o.vx = o.vy = 0; o.fly = false; o.act = null; o.launched = false; o.stun = 0; s.events.push({ e: 'fell' }); }
  }

  function quiet(s) { const p = s.p; p.mute = MUTE; p.res = 0; p.stage = 0; s.events.push({ e: 'quiet' }); }

  function player(s, inp, hit) {
    const p = s.p, d = s.d;
    for (const k of ['mute', 'dashCd', 'hover', 'inv', 'chainT']) if (p[k] > 0) p[k]--;
    if (!p.chainT) p.chain = 0;
    if (p.voice && --p.voice === 0) quiet(s);
    const ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), ay = (inp.down ? 1 : 0) - (inp.up || inp.jump ? 1 : 0);

    if (p.stun > 0) { p.stun--; p.vx *= 0.9; move(s, p, true); return; }

    // Vanish: dash while the target is flying away from you. Works out of an attack's recovery.
    const canVanish = !d.gone && d.launched && d.stun > 0 && p.vanish < s.H.vanish + (p.stage >= 2 ? 3 : 0) && p.act !== 'beam';
    if (canVanish && hit('dash')) {
      s.events.push({ e: 'vanish', x: p.x, y: body(p) });
      const side = Math.sign(d.vx) || p.dir;
      p.x = clamp(d.x + side * 80 + d.vx * 2, 60, W - 60); p.y = d.y; p.vx = p.vy = 0; p.ground = false;
      p.dir = Math.sign(d.x - p.x) || -side; p.act = null; p.aim = 0; p.hover = 26; p.inv = 14; p.vanish++;
      d.vx *= 0.08; d.vy = -1; d.hover = 24; d.stun = 44;
      s.events.push({ e: 'appear', x: p.x, y: body(p) });
      s.events.push({ e: 'did', m: 'vanish' });
    }
    if (p.stage >= 2 && !(p.stage === 2 && p.res >= 100) && hit('voice', p.act !== 'beam' && p.act !== 'toll')) {
      p.act = 'toll'; p.t = 0; p.aim = 0; p.inv = 80; p.vx = p.vy = 0; if (!d.gone && d.x !== p.x) p.dir = Math.sign(d.x - p.x);
      s.events.push({ e: 'raise', x: p.x, y: body(p) });
    } else if (hit('voice', p.res >= 100 && p.stage < 3 && !p.mute && p.act !== 'beam')) {
      p.act = 'awaken'; p.t = 0; p.aim = 0; p.stage++; p.res = 0; p.voice = p.stage === 3 ? GIANT : VOICE; p.inv = 40; p.vx = p.vy = 0; s.cine = CINE;
      s.events.push({ e: 'awaken', x: p.x, y: body(p), stage: p.stage }, { e: 'did', m: ['', 'voice', 'bronze', 'giant'][p.stage] }); return;
    }

    const a = p.act;
    if (a === 'light' || a === 'heavy') {
      const m = p.move; p.t++;
      if (p.t > m.s && p.t <= m.s + m.a && !p.landed && !d.gone) {
        const dx = (d.x - p.x) * p.dir;
        if (dx > -30 && dx < m.reach + (p.stage === 3 ? 45 : 0) && Math.abs(d.y - p.y) < (p.stage === 3 ? 140 : 95)) {
          p.landed = true;
          if (a === 'heavy') {
            const v = p.voice ? 1.25 : 1;
            const [vx, vy] = inp.down && !d.ground ? [p.dir * 5, 24] : inp.up ? [p.dir * 3, -21] : [p.dir * 21, -5];
            strike(s, m.d, vx * v, vy * v, { launch: true, smash: true, stun: 62, freeze: 9, beat: p.beat, kind: m.n });
            s.events.push({ e: 'did', m: 'smash' });
          } else if (m.launch) {
            strike(s, m.d, p.dir * m.launch[0], m.launch[1], { launch: true, stun: 52, freeze: 7, beat: p.beat, kind: m.n });
            s.events.push({ e: 'did', m: 'flurry' });
          } else strike(s, m.d, p.dir * 2.2, d.ground ? 0 : -1, { stun: 24, beat: p.beat, kind: m.n });
        }
      }
      if (p.t > m.s) p.vx *= 0.7; if (p.t > m.s) p.vy *= 0.7;
      if (a === 'light' && p.t > m.s + m.a && p.chain < LIGHTS.length) {
        const pressed = hit('light');
        if (pressed || inp.light) begin(s, 'light', LIGHTS[p.chain++], pressed && pressed.beat);
      }
      if (p.act && p.t >= p.move.s + p.move.a + p.move.r) { p.act = null; p.chainT = 14; }
      if (p.act === 'light' && p.t > p.move.s + p.move.a) { const h = hit('heavy'); if (h) begin(s, 'heavy', HEAVY, h.beat); }
      move(s, p, p.t > p.move.s + p.move.a + 6 && !p.fly);
      return;
    }
    if (a === 'awaken') { if (++p.t > 14) p.act = null; return; }
    if (a === 'toll') { // the form's one finisher
      if (++p.t === 50) {
        s.events.push({ e: 'toll', x: p.x, y: body(p) }, { e: 'did', m: 'toll' });
        if (!d.gone && Math.hypot(d.x - p.x, d.y - p.y) < 720) { d.inv = 0; strike(s, p.stage === 3 ? 260 : 190, (Math.sign(d.x - p.x) || p.dir) * 24, -9, { launch: true, smash: true, stun: 70, freeze: 14, kind: 'toll' }); }
      }
      if (p.t > 70) { p.act = null; p.voice = 0; quiet(s); } return;
    }
    if (a === 'aim') {
      p.aim++; p.vx *= 0.8; p.vy *= 0.8;
      if (!d.gone && Math.abs(d.x - p.x) > 20) p.dir = Math.sign(d.x - p.x);
      if (p.aim === 14) s.events.push({ e: 'gather' });
      if (!inp.blast) {
        const dx = Math.max(60, (d.x - p.x) * p.dir), ang = d.gone ? 0 : clamp(Math.atan2(d.y - p.y, dx), -0.7, 0.7);
        const x = p.x + p.dir * [52, 52, 60, 78][p.stage], y = p.y - [74, 74, 84, 112][p.stage];
        if (p.aim < 14) {
          p.act = 'bolt'; p.t = 0;
          for (const da of p.voice ? [-0.14, 0, 0.14] : p.who === 'bram' ? [-0.06, 0.06] : [0]) s.bolts.push({ x, y, vx: Math.cos(ang + da) * 19 * p.dir, vy: Math.sin(ang + da) * 19, life: 70 });
          s.events.push({ e: 'bolt' }, { e: 'did', m: 'bolt' });
        } else {
          const c = Math.min(1, p.aim / 70);
          p.act = 'beam'; p.t = 0;
          s.beam = { x, y, ang, dir: p.dir, len: 0, w: (24 + 46 * c) * (p.voice ? 1.5 : 1), c, t: 0, life: Math.round(34 + 30 * c) };
          s.events.push({ e: 'beam', c }, { e: 'did', m: 'beam' });
          if (s.phase === 'fight' && d.who !== 'bell' && c > 0.4 && !d.stun && d.inv <= 0 && Math.abs(d.x - p.x) > 260 && rnd(s) < 0.55) { p.aim = 0; startClash(s); return; }
        }
        p.aim = 0;
      }
      move(s, p, false); return;
    }
    if (a === 'bolt') { p.vx *= 0.8; p.vy *= 0.8; if (++p.t > 9) p.act = null; move(s, p, false); return; }
    if (a === 'beam') { p.t++; p.vx = 0; p.vy = 0; if (!s.beam) p.act = null; return; }

    // Brace: takes a quarter of the damage and gathers Resonance.
    if (inp.brace && p.stage < 2) {
      if (p.act !== 'brace') { p.act = 'brace'; p.t = 0; }
      p.t++; p.vx *= 0.8; p.vy *= 0.8; gain(s, 0.45);
      if (p.t % 20 === 1) s.events.push({ e: 'hum', x: p.x, y: p.y });
      if (p.t === 40) s.events.push({ e: 'did', m: 'brace' });
      move(s, p, !p.fly && !p.ground && p.hover <= 0); return;
    }
    if (p.act === 'brace') p.act = null;

    if (p.dashT > 0) {
      p.dashT--; p.vx = p.dashX * 20; p.vy = p.dashY * 20; if (p.dashT === 0) { p.vx *= 0.4; p.vy *= 0.4; }
      move(s, p, false);
    } else {
      const top = [7.5, 9.5, 10.5, 10][p.stage] * s.H.speed;
      if (ax) p.dir = ax;
      p.vx = near(p.vx, ax * top * (p.fly ? 1.25 : 1), p.ground ? 1.1 : 0.7);
      if (p.fly) p.vy = near(p.vy, ay * top, 0.8);
      const j = hit('jump');
      if (j) {
        if (p.ground && inp.down && p.y !== FLOORS[0].y) { p.drop = 14; p.ground = false; p.y += 1; p.vy = 3; }
        else if (p.ground) { p.vy = -15.5; p.ground = false; s.events.push({ e: 'jump', x: p.x, y: p.y }); }
        else { p.fly = !p.fly; if (p.fly) { p.vy = -4; s.events.push({ e: 'fly', x: p.x, y: p.y }, { e: 'did', m: 'fly' }); } }
      }
      if (p.hover > 0 && !ax) { p.vy = 0; p.vx = 0; }
      const wasAir = !p.ground;
      move(s, p, !p.fly && p.hover <= 0);
      if (p.ground && p.fly) p.fly = false;
      if (p.ground && wasAir && p.vy === 0) s.events.push({ e: 'land', x: p.x, y: p.y });
    }
    if (p.dashCd === 0 && hit('dash')) {
      const l = Math.hypot(ax, ay) || 1; p.dashX = ax || ay ? ax / l : p.dir; p.dashY = p.ground ? Math.min(0, ay / l) : ay / l;
      p.dashT = 9; p.dashCd = 26; p.inv = 9; s.events.push({ e: 'dash', x: p.x, y: body(p), dir: p.dir });
    }
    let h;
    if ((h = hit('heavy'))) { p.dashT = 0; begin(s, 'heavy', HEAVY, h.beat); }
    else if ((h = hit('light')) || (inp.light && p.chainT === 0)) { p.dashT = 0; if (p.chain >= LIGHTS.length) p.chain = 0; begin(s, 'light', LIGHTS[p.chain++], h && h.beat); }
    else if (hit('blast', !p.mute)) { p.dashT = 0; p.act = 'aim'; p.aim = 0; }
  }

  function foe(s) {
    const p = s.p, d = s.d;
    if (d.gone) { if (--d.gone === 0) { Object.assign(d, { x: p.x < W / 2 ? 1200 : 800, y: 300, vx: 0, vy: 0, hp: d.max, stun: 0, launched: false, wait: 90 }); s.events.push({ e: 'recast', x: d.x, y: body(d) }); } return; }
    for (const k of ['hover', 'inv', 'brace', 'wait']) if (d[k] > 0) d[k]--;
    const smart = d.who !== 'bell';
    if (smart && s.combo >= s.R.escape && d.stun > 0 && d.hp > 0 && s.phase === 'fight') { // no endless combos
      s.events.push({ e: 'escape', x: d.x, y: body(d) }); s.combo = s.comboD = 0; p.vanish = 0;
      d.x = clamp(p.x - p.dir * 260, 340, 1660); d.y = Math.min(p.y, 700); Object.assign(d, { stun: 0, launched: false, inv: 34, vx: 0, vy: 0, fly: true, hover: 0, wait: 0, think: 1 });
    }
    if (d.stun > 0) d.stun--; else if (d.ground || smart) { d.launched = false; if (d.ground || d.fly) p.vanish = 0; }
    if (d.stun > 0 || !smart || s.phase !== 'fight') {
      if (d.hover > 0) { d.vx *= 0.86; d.vy *= 0.8; } else d.vx *= d.ground ? 0.8 : 0.985;
      move(s, d, d.hover <= 0);
      if (!smart && !d.stun && d.ground && s.spar && s.phase !== 'ko' && s.phase !== 'done') bellTurn(s);
      return;
    }
    rival(s);
  }

  function bellTurn(s) {
    const p = s.p, d = s.d; d.dir = Math.sign(p.x - d.x) || 1;
    const close = Math.abs(p.x - d.x) < 125 && Math.abs(p.y - d.y) < 80;
    if (d.swing) {
      if (++d.swing === 32) { s.events.push({ e: 'swing', big: true }); if (close) hurt(s, 48 * (s.R ? s.R.power : 1), d.dir * 10, -5, 24); }
      if (d.swing > 52) { d.swing = 0; d.wait = 50; }
    } else if (d.wait > 0) return;
    else if (close) d.swing = 1;
    else if (Math.abs(p.y - d.y) < 200) d.vx = near(d.vx, d.dir * 3.4, 1.2);
  }

  // Sabine and Oriel: the same body rules as the player, driven by a few weighted choices.
  function rival(s) {
    const p = s.p, d = s.d, R = s.R, power = R.power * (d.rage ? 1.2 : 1), pace = d.rage ? 0.7 : 1;
    if (d.who === 'oriel' && !d.rage && d.hp < d.max / 2) { d.rage = true; d.inv = 50; d.act = null; d.wait = 50; s.events.push({ e: 'rage', x: d.x, y: body(d) }); if (Math.abs(p.x - d.x) < 240) hurt(s, 20, Math.sign(p.x - d.x) * 14, -7, 26); }
    const dx = p.x - d.x, dy = p.y - d.y, far = Math.abs(dx);
    const start = (act, m) => { d.act = act; d.move = m; d.t = 0; d.landed = false; if (dx) d.dir = Math.sign(dx); };

    if (d.act === 'light' || d.act === 'heavy') {
      const m = d.move; d.t++;
      if (d.t === m.s) s.events.push({ e: 'swing', big: d.act === 'heavy' });
      if (d.t <= m.s && far > 78) d.vx = clamp((far - 70) / 5, 0, 9) * Math.sign(dx); else d.vx *= 0.7;
      d.vy = d.ground ? 0 : clamp(dy / 6, -8, 8);
      if (d.t > m.s && d.t <= m.s + m.a && !d.landed && dx * d.dir > -30 && dx * d.dir < m.reach && Math.abs(dy) < 95) {
        d.landed = hurt(s, m.d * power, d.dir * (m.launch ? m.launch[0] : 3), m.launch ? m.launch[1] : -1, m.launch ? 34 : 22);
      }
      if (d.t >= m.s + m.a + m.r) {
        d.act = null; d.wait = Math.round((m.launch ? 34 : 12) * pace);
        if (!m.launch && far < 190) start('light', FOE_LIGHTS[++d.chain % 3]);
      }
      move(s, d, !d.fly && !d.ground && d.t > m.s + m.a); return;
    }
    if (d.act === 'aim') {
      d.aim++; d.vx *= 0.8; d.vy *= 0.8; if (dx) d.dir = Math.sign(dx);
      if (d.aim > 26 * pace) {
        const a = Math.atan2(dy, far || 1), n = d.who === 'oriel' ? (d.rage ? 5 : 3) : (d.hp < d.max / 2 ? 3 : 1), v = d.who === 'oriel' ? 9 : 15;
        for (let i = 0; i < n; i++) { const q = a + (i - (n - 1) / 2) * 0.24; s.needles.push({ x: d.x + d.dir * 44, y: d.y - 74, vx: Math.cos(q) * v * d.dir, vy: Math.sin(q) * v, life: 110, who: d.who }); }
        d.act = 'bolt'; d.t = 0; d.aim = 0; s.events.push({ e: 'bolt' });
      }
      move(s, d, false); return;
    }
    if (d.act === 'bolt') { d.vx *= 0.8; if (++d.t > 14) { d.act = null; d.wait = Math.round(24 * pace); } move(s, d, false); return; }

    if (d.brace > 0) { d.act = 'brace'; d.vx *= 0.8; d.vy *= 0.8; if (dx) d.dir = Math.sign(dx); move(s, d, !d.fly); return; }
    if (d.act === 'brace') d.act = null;
    if (--d.think <= 0) {
      d.think = Math.round(R.think * pace); const q = rnd(s), threat = (p.act === 'light' || p.act === 'heavy' || p.act === 'aim') && far < 260;
      d.want = far < 130 ? (q < 0.3 ? -1 : 0) : q < 0.8 ? 1 : 0;
      if (threat && rnd(s) < R.guard) { d.brace = 26; return; }
      if (d.wait <= 0 && p.stun <= 0) {
        if (far < 150 && Math.abs(dy) < 110) { d.chain = 0; if (q < 0.5) start('light', FOE_LIGHTS[0]); else if (q < 0.95 || p.act === 'brace') start('heavy', FOE_HEAVY); }
        else if (far > 240 && q < R.shot) { start('aim', null); d.aim = 0; }
        else if (far > 300 && q > 0.75) { d.dashT = 11; d.inv = 6; if (dx) d.dir = Math.sign(dx); s.events.push({ e: 'dash', x: d.x, y: body(d) }); }
      }
      if (d.act) return;
    }
    if (d.dashT > 0) { d.dashT--; d.vx = d.dir * 19; d.vy = clamp(dy / 8, -10, 10); move(s, d, false); if (!d.dashT) d.vx *= 0.4; return; }
    if (dx) d.dir = Math.sign(dx);
    const over = d.x > 290 && d.x < 1710;
    if (!d.fly && (dy < -120 || !over || d.y > 780)) { d.fly = true; d.ground = false; d.vy = -7; }
    if (d.fly) d.vy = near(d.vy, over || dy < 0 ? clamp(dy / 14, -8, 8) : clamp((700 - d.y) / 10, -9, 5), 0.8);
    d.vx = near(d.vx, d.want * d.dir * R.speed * (d.rage ? 1.25 : 1), 0.9);
    move(s, d, !d.fly); if (d.ground) d.fly = false;
  }

  function shots(s) {
    const d = s.d, p = s.p;
    s.needles = s.needles.filter(b => {
      const py = b.y; b.x += b.vx; b.y += b.vy;
      if (b.x < 40 || b.x > W - 40) { b.vx *= -1; b.x = clamp(b.x, 40, W - 40); s.events.push({ e: 'ping', x: b.x, y: b.y }); }
      const f = FLOORS[0]; if (b.vy > 0 && py <= f.y && b.y > f.y - 6 && b.x > f.x && b.x < f.x + f.w) { b.y = f.y - 6; b.vy *= -1; s.events.push({ e: 'ping', x: b.x, y: b.y }); }
      if (Math.abs(b.x - p.x) < 34 && Math.abs(b.y - body(p)) < 58 && p.inv <= 0) { hurt(s, (b.who === 'oriel' ? 38 : 34) * (s.R ? s.R.power : 1), Math.sign(b.vx) * 6, -3, 20); return false; }
      return --b.life > 0;
    });
    s.bolts = s.bolts.filter(b => {
      b.x += b.vx; b.y += b.vy;
      if (!d.gone && Math.abs(b.x - d.x) < 46 && Math.abs(b.y - body(d)) < 66) { strike(s, 18, Math.sign(b.vx) * 4, d.ground ? 0 : -2, { stun: 22, freeze: 1, kind: 'bolt' }); return false; }
      return --b.life > 0 && b.x > 0 && b.x < W;
    });
    const b = s.beam; if (!b) return;
    b.t++; b.len = Math.min(1300, b.len + 62);
    if (!d.gone && b.t % 5 === 0) {
      const dx = (d.x - b.x) * b.dir, dy = body(d) - b.y, along = dx * Math.cos(b.ang) + dy * Math.sin(b.ang), off = Math.abs(dy * Math.cos(b.ang) - dx * Math.sin(b.ang));
      if (along > -20 && along < b.len && off < b.w + 45) {
        const last = b.t > b.life - 6;
        strike(s, 9 + 9 * b.c, b.dir * (last ? 17 : 6) * Math.cos(b.ang), last ? -8 : Math.sin(b.ang) * 6 - 0.8, { stun: last ? 50 : 20, launch: last, freeze: last ? 6 : 0, kind: 'beam' });
      }
    }
    if (b.t >= b.life) s.beam = null;
  }

  const KEYS = ['jump', 'light', 'heavy', 'blast', 'dash', 'voice'];
  function step(s, inp) {
    s.events.length = 0; s.tick++;
    if (s.tick % BEAT === 0) s.events.push({ e: 'beat', n: s.tick / BEAT });
    // Presses wait up to 9 ticks for the fighter to be free. The beat is judged when pressed.
    for (const k of KEYS) {
      if (inp[k] && !s.prev[k]) s.buf[k] = { left: 9, beat: offBeat(s.tick) <= WINDOW };
      else if (s.buf[k] && !s.freeze && --s.buf[k].left <= 0) s.buf[k] = null;
    }
    s.prev = Object.assign({}, inp);
    if (s.phase === 'done') return s;
    if (s.phase === 'ready') { s.buf = {}; if (--s.left <= 0) { s.phase = 'fight'; s.events.push({ e: 'fight' }); } return s; }
    if (s.phase === 'ko') {
      if (--s.left <= 0) {
        if (Math.max(...s.wins) >= 2) { s.phase = 'done'; s.winner = s.wins[0] > s.wins[1] ? 'p' : 'd'; s.events.push({ e: 'done', won: s.winner === 'p' }); } else round(s);
        return s;
      }
      if (s.left % 2 && s.left > KO - 60) return s; // half speed at first
      s.p.act = null; s.p.aim = 0; const o = s.won ? s.d : s.p; o.stun = 2; o.act = null; s.needles = []; s.bolts = [];
      for (const q of [s.p, s.d]) { q.vx *= q.ground ? 0.8 : 0.99; move(s, q, true); } return s;
    }
    if (s.cine > 0) { // the world holds its breath while Ondro changes
      if (--s.cine === 0) {
        const p = s.p, d = s.d; s.events.push({ e: 'burst', x: p.x, y: body(p), stage: p.stage });
        if (!d.gone && Math.hypot(d.x - p.x, d.y - p.y) < 420) { Object.assign(d, { vx: (Math.sign(d.x - p.x) || p.dir) * 17, vy: -7, ground: false, launched: true, stun: 40, act: null, brace: 0, hover: 0 }); }
      }
      return s;
    }
    if (s.freeze > 0) { s.freeze--; return s; }
    const hit = (k, ok) => { const b = s.buf[k]; if (!b || ok === false) return null; s.buf[k] = null; return b; };
    if (s.clash) clashStep(s, hit); else {
    player(s, inp, hit); foe(s); shots(s); }
    const gap = s.d.x - s.p.x;
    if (!s.d.gone && s.p.ground && s.d.ground && s.p.y === s.d.y && Math.abs(gap) < 54) { const push = Math.min(3, (54 - Math.abs(gap)) / 2) * (gap < 0 ? -1 : 1); s.d.x = clamp(s.d.x + push, 50, W - 50); s.p.x = clamp(s.p.x - push, 50, W - 50); }
    if (s.phase === 'fight') {
      if (s.d.hp <= 0) endRound(s, true); else if (s.p.hp <= 0) endRound(s, false);
      else if (!s.clash && --s.time <= 0) endRound(s, s.p.hp / s.p.max >= s.d.hp / s.d.max);
    }
    if (s.comboT > 0 && --s.comboT === 0) { s.combo = 0; s.comboD = 0; }
    return s;
  }
  const api = { create, step, hurt, startClash, GIANT, CLASH, HEROES, CINE, READY, KO, RIVALS, offBeat, BEAT, WINDOW, VOICE, MUTE, FLOORS, LIGHTS, HEAVY, W };
  if (typeof module !== 'undefined') module.exports = api; else root.Toll = api;
})(this);
