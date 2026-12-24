// Rules only, no graphics. One step() is 1/60 s. Works in the browser (window.Toll) and in node.
(function (root) {
  const BEAT = 30, WINDOW = 6;            // 120 bpm; a press this close to a beat counts as on it
  const W = 2000, CEIL = 60;
  const FLOORS = [
    { x: 300, w: 1400, y: 760, solid: true },
    { x: 440, w: 270, y: 610 }, { x: 1290, w: 270, y: 610 }, { x: 850, w: 300, y: 470 },
  ];
  const VOICE = 720, MUTE = 240;
  // s: windup, a: active, r: recovery (ticks)
  const LIGHTS = [
    { n: 'jab', s: 3, a: 2, r: 4, d: 14, reach: 96 }, { n: 'cross', s: 3, a: 2, r: 4, d: 14, reach: 96 },
    { n: 'jab', s: 3, a: 2, r: 4, d: 14, reach: 96 }, { n: 'kick', s: 4, a: 3, r: 6, d: 22, reach: 108 },
    { n: 'upper', s: 5, a: 3, r: 12, d: 36, reach: 100, launch: [5, -13] },
  ];
  const HEAVY = { n: 'smash', s: 11, a: 4, r: 16, d: 70, reach: 125 };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const near = (v, to, by) => v < to ? Math.min(to, v + by) : Math.max(to, v - by);

  function create() {
    return {
      tick: 0, freeze: 0, events: [], bolts: [], beam: null, combo: 0, comboT: 0, comboD: 0, prev: {}, buf: {},
      p: { x: 820, y: 760, vx: 0, vy: 0, dir: 1, ground: true, fly: false, act: null, t: 0, move: null, chain: 0, chainT: 0,
        landed: false, beat: false, res: 0, voice: 0, mute: 0, aim: 0, dashT: 0, dashCd: 0, vanish: 0, hover: 0, inv: 0, hp: 600, stun: 0, drop: 0, h: 118 },
      d: { x: 1160, y: 760, vx: 0, vy: 0, dir: -1, ground: true, hp: 600, stun: 0, launched: false, gone: 0, swing: 0, wait: 120, hover: 0, drop: 0, h: 112 },
      spar: false,
    };
  }
  const offBeat = tick => { const m = tick % BEAT; return Math.min(m, BEAT - m); };
  const body = o => o.y - 60;

  function gain(s, n) {
    const p = s.p; if (p.voice || p.mute) return;
    const was = p.res; p.res = Math.min(100, p.res + n);
    if (was < 100 && p.res === 100) s.events.push({ e: 'full' });
  }

  function strike(s, dmg, vx, vy, o) {
    const p = s.p, d = s.d; if (d.gone) return false;
    if (p.voice) dmg *= 1.3;
    if (o.beat) dmg *= 1.25;
    dmg = Math.round(dmg);
    d.hp = Math.max(0, d.hp - dmg); d.swing = 0; d.wait = 90;
    d.vx = vx; d.vy = vy; d.stun = o.stun || 26; d.launched = !!o.launch; d.hover = o.launch ? 0 : 14;
    if (vy < 0) d.ground = false;
    s.combo++; s.comboD += dmg; s.comboT = 80;
    s.freeze = Math.max(s.freeze, o.freeze == null ? 3 : o.freeze);
    gain(s, o.beat ? 12 : 3);
    s.events.push({ e: 'hit', x: (d.x * 2 + p.x) / 3, y: body(d), dir: p.dir, dmg, big: !!o.launch, beat: !!o.beat, kind: o.kind });
    if (d.hp === 0) { d.gone = 110; s.events.push({ e: 'break', x: d.x, y: body(d) }); }
    return true;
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
    if (o.y > 1250) { o.x = W / 2; o.y = 300; o.vx = o.vy = 0; o.fly = false; o.act = null; o.launched = false; o.stun = 0; s.events.push({ e: 'fell' }); }
  }

  function player(s, inp, hit) {
    const p = s.p, d = s.d;
    for (const k of ['mute', 'dashCd', 'hover', 'inv', 'chainT']) if (p[k] > 0) p[k]--;
    if (!p.chainT) p.chain = 0;
    if (p.voice && --p.voice === 0) { p.mute = MUTE; p.res = 0; s.events.push({ e: 'quiet' }); }
    const ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), ay = (inp.down ? 1 : 0) - (inp.up || inp.jump ? 1 : 0);

    if (p.stun > 0) { p.stun--; p.vx *= 0.9; move(s, p, true); return; }

    // Vanish: dash while the target is flying away from you. Works out of an attack's recovery.
    const canVanish = !d.gone && d.launched && d.stun > 0 && p.vanish < 3 && p.act !== 'beam';
    if (canVanish && hit('dash')) {
      s.events.push({ e: 'vanish', x: p.x, y: body(p) });
      const side = Math.sign(d.vx) || p.dir;
      p.x = clamp(d.x + side * 80 + d.vx * 2, 60, W - 60); p.y = d.y; p.vx = p.vy = 0; p.ground = false;
      p.dir = Math.sign(d.x - p.x) || -side; p.act = null; p.aim = 0; p.hover = 26; p.inv = 14; p.vanish++;
      d.vx *= 0.08; d.vy = -1; d.hover = 24; d.stun = 44;
      s.events.push({ e: 'appear', x: p.x, y: body(p) });
      s.events.push({ e: 'did', m: 'vanish' });
    }
    if (hit('voice', p.res >= 100 && !p.voice && !p.mute && !p.act)) {
      p.act = 'awaken'; p.t = 0; p.voice = VOICE; p.inv = 50; p.vx = p.vy = 0;
      s.events.push({ e: 'awaken', x: p.x, y: body(p) }, { e: 'did', m: 'voice' });
      if (!d.gone && Math.hypot(d.x - p.x, d.y - p.y) < 260) { d.vx = Math.sign(d.x - p.x) * 15; d.vy = -7; d.ground = false; d.launched = true; d.stun = 40; }
    }

    const a = p.act;
    if (a === 'light' || a === 'heavy') {
      const m = p.move; p.t++;
      if (p.t > m.s && p.t <= m.s + m.a && !p.landed && !d.gone) {
        const dx = (d.x - p.x) * p.dir;
        if (dx > -30 && dx < m.reach && Math.abs(d.y - p.y) < 95) {
          p.landed = true;
          if (a === 'heavy') {
            const v = p.voice ? 1.25 : 1;
            const [vx, vy] = inp.down && !d.ground ? [p.dir * 5, 24] : inp.up ? [p.dir * 3, -21] : [p.dir * 21, -5];
            strike(s, m.d, vx * v, vy * v, { launch: true, stun: 62, freeze: 9, beat: p.beat, kind: m.n });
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
    if (a === 'awaken') { if (++p.t > 48) p.act = null; return; }
    if (a === 'aim') {
      p.aim++; p.vx *= 0.8; p.vy *= 0.8;
      if (!d.gone && Math.abs(d.x - p.x) > 20) p.dir = Math.sign(d.x - p.x);
      if (p.aim === 14) s.events.push({ e: 'gather' });
      if (!inp.blast) {
        const dx = Math.max(60, (d.x - p.x) * p.dir), ang = d.gone ? 0 : clamp(Math.atan2(d.y - p.y, dx), -0.7, 0.7);
        const x = p.x + p.dir * 52, y = p.y - 74;
        if (p.aim < 14) {
          p.act = 'bolt'; p.t = 0;
          for (const da of p.voice ? [-0.14, 0, 0.14] : [0]) s.bolts.push({ x, y, vx: Math.cos(ang + da) * 19 * p.dir, vy: Math.sin(ang + da) * 19, life: 70 });
          s.events.push({ e: 'bolt' }, { e: 'did', m: 'bolt' });
        } else {
          const c = Math.min(1, p.aim / 70);
          p.act = 'beam'; p.t = 0;
          s.beam = { x, y, ang, dir: p.dir, len: 0, w: (24 + 46 * c) * (p.voice ? 1.5 : 1), c, t: 0, life: Math.round(34 + 30 * c) };
          s.events.push({ e: 'beam', c }, { e: 'did', m: 'beam' });
        }
        p.aim = 0;
      }
      move(s, p, false); return;
    }
    if (a === 'bolt') { p.vx *= 0.8; p.vy *= 0.8; if (++p.t > 9) p.act = null; move(s, p, false); return; }
    if (a === 'beam') { p.t++; p.vx = 0; p.vy = 0; if (!s.beam) p.act = null; return; }

    // Brace: takes a quarter of the damage and gathers Resonance.
    if (inp.brace && !p.voice) {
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
      const top = p.voice ? 9.5 : 7.5;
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

  function dummy(s) {
    const p = s.p, d = s.d;
    if (d.gone) { if (--d.gone === 0) { Object.assign(d, { x: p.x < W / 2 ? 1200 : 800, y: 300, vx: 0, vy: 0, hp: 600, stun: 0, launched: false, wait: 90 }); s.events.push({ e: 'recast', x: d.x, y: body(d) }); } return; }
    if (d.hover > 0) d.hover--;
    if (d.stun > 0) d.stun--; else if (d.ground) { d.launched = false; p.vanish = 0; }
    if (d.hover > 0) { d.vx *= 0.86; d.vy *= 0.8; } else d.vx *= d.ground ? 0.8 : 0.985;
    move(s, d, d.hover <= 0);
    if (d.stun || !d.ground) return;
    d.dir = Math.sign(p.x - d.x) || 1;
    if (!s.spar) return;
    const dx = Math.abs(p.x - d.x), close = dx < 125 && Math.abs(p.y - d.y) < 80;
    if (d.swing) {
      if (++d.swing === 32) {
        s.events.push({ e: 'swing', big: true });
        if (close && !p.inv) {
          const br = p.act === 'brace', dmg = br ? 12 : 48;
          p.hp = Math.max(0, p.hp - dmg); s.events.push({ e: 'hurt', x: p.x, y: body(p), dmg, br });
          if (!br) { p.stun = 24; p.act = null; p.aim = 0; p.fly = false; p.vx = d.dir * 10; p.vy = -5; }
          if (!p.hp) { p.hp = 600; p.res = 0; s.events.push({ e: 'down' }); }
        }
      }
      if (d.swing > 52) { d.swing = 0; d.wait = 50; }
    } else if (d.wait > 0) d.wait--;
    else if (close) d.swing = 1;
    else if (Math.abs(p.y - d.y) < 200) d.vx = near(d.vx, d.dir * 3.4, 1.2);
  }

  function shots(s) {
    const d = s.d;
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
    if (s.freeze > 0) { s.freeze--; return s; }
    const hit = (k, ok) => { const b = s.buf[k]; if (!b || ok === false) return null; s.buf[k] = null; return b; };
    player(s, inp, hit); dummy(s); shots(s);
    if (s.comboT > 0 && --s.comboT === 0) { s.combo = 0; s.comboD = 0; }
    return s;
  }
  const api = { create, step, offBeat, BEAT, WINDOW, VOICE, MUTE, FLOORS, LIGHTS, HEAVY, W };
  if (typeof module !== 'undefined') module.exports = api; else root.Toll = api;
})(this);
