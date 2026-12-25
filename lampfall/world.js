// One run through the cave: movement, creatures, hazards. No graphics in here.
// step(w, input, dt) moves everything on; w.events says what happened, for sound and messages.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined';
  const Body = node ? require('./body.js') : root.Body, Cave = node ? require('./cave.js') : root.Cave;
  const PW = 0.56, PH = 1.3, GRAV = 26, JUMP = 10.8, RUN = 5, CLIMB = 3.6, REACH = 1.45;
  const COLD = [0.1, 0.2, 0.33], DRAG = [0, 3.2, 5.5];
  const LIGHT = { bright: 7.5, dim: 2.8, off: 1 };
  const EMPTY = { mx: 0, my: 0 };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // Skills grow by doing. The numbers are practice; five levels each.
  const SKILL = [12, 32, 65, 115, 180], level = xp => SKILL.filter(n => xp >= n).length;
  function gain(w, k, n) {
    const was = level(w.skills[k]); w.skills[k] += n; const now = level(w.skills[k]);
    if (now > was) { w.body.tough = 1 - 0.05 * level(w.skills.tough); emit(w, 'skill', { k, level: now }); }
  }

  function create(seed, gear, skills, opt) {
    gear = gear || {}; skills = Object.assign({ climb: 0, tough: 0, heal: 0 }, skills);
    const cave = Cave.build(seed, opt), body = Body.create(gear); body.tough = 1 - 0.05 * level(skills.tough);
    const bag = { bandage: 3 + (gear.bandage ? 2 : 0), needle: 1, splint: gear.splint ? 2 : 1, cleaner: 0, antidote: 0, pills: 0, tin: 1, water: 1, oil: 0, pebble: 3, fibre: 0, wood: 0, cap: 0 };
    return {
      cave, body, bag, gear, skills, weather: { n: -1, phase: 'calm', t: 0, k: 0, dir: 1 }, snuffed: false, rnd: Cave.rng(seed ^ 0x5bd1e995), t: 0, events: [], noises: [], pebbles: [], quills: [], carried: [],
      room: gear.satchel ? 6 : 4, deepest: 0, over: null, quake: 0, quakeIn: 6, action: null,
      p: { x: cave.lift.x, y: cave.lift.y, vx: 0, vy: 0, face: 1, ground: true, vine: null, off: 0, mantle: null, coyote: 0, lamp: 'bright', step: 0, treat: null, refY: cave.lift.y, apex: cave.lift.y, water: false, invuln: 0, slip: 0, dizzy: 0, stun: 0, snare: null },
      creatures: cave.creatures.map((c, i) => Object.assign({ id: i, vx: 0, vy: 0, face: 1, ground: false, mode: 'idle', t: 0, cool: 0, tx: c.x, hold: null, seed: i * 7.3 }, c)),
    };
  }

  const emit = (w, t, o) => w.events.push(Object.assign({ t }, o));
  function noise(w, x, y, r, quiet) { w.noises.push({ x, y, r, t: 0, quiet: !!quiet }); emit(w, 'noise', { x, y, r }); }
  const storeyAt = y => clamp(Math.floor((y - Cave.TOP + Cave.GAP - 2.5) / Cave.GAP), 0, Cave.STOREYS - 1);
  const isSolid = (w, x, y) => Cave.solid(w.cave, Math.floor(x), Math.floor(y));
  const isWater = (w, x, y) => Cave.at(w.cave, Math.floor(x), Math.floor(y)) === Cave.WATER || (w.weather.n === 1 && w.weather.k > 0 && flooded(w, x, y));

  // ---- Each layer has its own danger ----
  // Gardens: grabweed. Halls: the tide. Stair: the white wind. Orchard: hanging glass. Quiet: the Hush.
  // Three of them come and go. calm: seconds between. warn: how long the signs last. on: how long it lasts.
  const ZONE = { 1: { calm: 26, warn: 3, on: 18 }, 2: { calm: 20, warn: 2.6, on: 6 }, 4: { calm: 17, warn: 2.4, on: 4.5 } };
  const zoneAt = y => { const i = storeyAt(y); return i % 3 < 2 ? Math.floor(i / 3) : -1; };
  const nookAt = (w, x, y) => w.cave.nooks.find(q => x > q.x0 && x < q.x1 && y <= q.y + 0.1 && y > q.y - 4) || null;
  // Where the tide stands in a room, or null. It drains away down the shaft.
  const tide = (w, i) => (w.weather.n === 1 && w.weather.k > 0 && (i === 3 || i === 4) ? w.cave.rooms[i].base + 1.2 - 3.4 * w.weather.k : null);
  function flooded(w, x, y) {
    const i = Math.floor((y - Cave.TOP + 6.5) / Cave.GAP), top = tide(w, i); if (top === null || y < top) return false;
    const R = w.cave.rooms[i], c = Math.floor(x);
    return c >= R.a && c <= R.b && !((c === R.down || c === R.down + 1) && y > R.floor[c]);
  }
  // Out of the wind: rock close by on the side it blows from, a fire, or a safe room.
  function sheltered(w) {
    const p = w.p, d = -w.weather.dir; if (w.byFire || nookAt(w, p.x, p.y)) return true;
    for (let k = 0.5; k <= 1.8; k += 0.3) if (isSolid(w, p.x + d * k, p.y - 0.7)) return true;
    return false;
  }
  const inZone = (w, n) => w.weather.n === n && w.weather.phase === 'on' && zoneAt(w.p.y) === n;
  function weather(w, dt) {
    const q = w.weather, n = zoneAt(w.p.y);
    if (q.phase === 'calm') {
      q.k = 0; if (!ZONE[n]) return;
      if (q.n !== n) { q.n = n; q.t = 9 + w.rnd() * 4; }
      if ((q.t -= dt) <= 0) { q.phase = 'warn'; q.t = ZONE[n].warn; q.dir = w.rnd() < 0.5 ? -1 : 1; emit(w, 'omen', { n }); if (w.body.asleep && !nookAt(w, w.p.x, w.p.y)) { w.body.asleep = false; emit(w, 'wake', { alarm: true }); } }
      return;
    }
    const Z = ZONE[q.n]; q.t -= dt;
    if (q.phase === 'warn') { if (q.t <= 0) { q.phase = 'on'; q.t = Z.on; emit(w, 'weather', { n: q.n }); } return; }
    q.k = q.n === 1 ? clamp(Math.min((Z.on - q.t) / 6, q.t / 5), 0, 1) : clamp(Math.min((Z.on - q.t) / 0.5, q.t / 0.8), 0, 1);
    if (q.t <= 0) { q.phase = 'calm'; q.k = 0; q.t = (Z.calm + w.rnd() * 10) * [1.8, 1, 0.55][w.cave.opt.dangers + 1]; return; }
    // The Hush puts out any bright flame. A dimmed lamp is covered, so it lives.
    if (inZone(w, 4) && q.k > 0.9 && lampLevel(w) === 'bright' && !nookAt(w, w.p.x, w.p.y)) { w.snuffed = true; emit(w, 'snuff'); }
  }
  // Grabweed holds a foot until you pull free. It bites twice, then lets go.
  function snare(w, inp, dt) {
    const p = w.p, s = p.snare; s.t += dt; s.tug += (Math.abs(inp.mx || 0) > 0.3 ? dt * 0.55 : 0) + (inp.jump ? 0.3 : 0);
    if (s.t > 0.9 + s.bites * 2) { s.bites++; wound(w, pick(w, ['foot', 'shin']), 6, { cut: 1, why: 'grabweed' }); }
    if (s.tug >= 1 || s.bites > 1) { s.weed.shut = 14; p.snare = null; p.invuln = 0.6; emit(w, 'free'); }
  }

  function hits(w, x, y, bw, bh) {
    const e = 1e-4;
    for (let cy = Math.floor(y - bh + e); cy <= Math.floor(y - e); cy++) for (let cx = Math.floor(x - bw / 2 + e); cx <= Math.floor(x + bw / 2 - e); cx++) if (Cave.solid(w.cave, cx, cy)) return true;
    return false;
  }
  // Moves a box through the cave. Returns what it ran into.
  function move(w, o, bw, bh, dt, through) {
    const res = { wall: 0, land: false, head: false, plank: null };
    if (o.vx) {
      const nx = o.x + o.vx * dt;
      if (!hits(w, nx, o.y, bw, bh)) o.x = nx;
      else { res.wall = Math.sign(o.vx); o.x = res.wall > 0 ? Math.floor(nx + bw / 2) - bw / 2 : Math.floor(nx - bw / 2) + 1 + bw / 2; if (hits(w, o.x, o.y, bw, bh)) o.x = nx - o.vx * dt; o.vx = 0; }
    }
    const ny = o.y + o.vy * dt;
    if (o.vy >= 0 && !through) for (const p of w.cave.planks) if (!p.gone && o.y <= p.y + 0.001 && ny >= p.y && o.x + bw / 2 > p.x0 && o.x - bw / 2 < p.x1) { o.y = p.y; res.land = true; res.plank = p; return res; }
    if (!hits(w, o.x, ny, bw, bh)) o.y = ny;
    else if (o.vy >= 0) { o.y = Math.floor(ny - 1e-4); if (hits(w, o.x, o.y, bw, bh)) o.y = ny - o.vy * dt; res.land = true; }
    else { o.y = Math.floor(ny - bh) + 1 + bh; o.vy = 0; res.head = true; }
    return res;
  }
  function sees(w, x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d * 2.5);
    for (let i = 1; i < n; i++) if (isSolid(w, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
    return true;
  }
  const lampLevel = w => (w.body.oil <= 0 || w.over || w.snuffed ? 'off' : w.p.lamp);
  const carriedLoad = w => w.carried.reduce((n, q) => n + (q.final ? 0 : 1), 0);

  const pick = (w, list) => list[Math.floor(w.rnd() * list.length)] + (w.rnd() < 0.5 ? 'L' : 'R');
  const ARMS = ['upArm', 'foreArm', 'foreArm', 'hand'], LOWER = ['shin', 'shin', 'thigh', 'foot'];
  function wound(w, part, amount, o) {
    Body.hurt(w.body, part, amount, o);
    w.p.treat = null; if (!w.body.dead) gain(w, 'tough', amount / 8);
    emit(w, 'hurt', { part, amount, cut: !!(o && o.cut), broken: !!(o && o.broken) });
  }

  function ledge(w, dir) {
    const p = w.p, tx = Math.floor(p.x + dir * (PW / 2 + 0.12)), own = Math.floor(p.x);
    if (tx === own) return null;
    for (let L = Math.floor(p.y - 0.05); L >= p.y - REACH; L--) {
      if (!Cave.solid(w.cave, tx, L) || Cave.solid(w.cave, tx, L - 1) || Cave.solid(w.cave, tx, L - 2)) continue;
      if (Cave.solid(w.cave, own, L - 1) || Cave.solid(w.cave, own, L - 2)) continue;
      return { y: L, x: dir > 0 ? tx + 0.32 : tx + 0.68 };
    }
    return null;
  }
  function findVine(w, x, y) { return w.cave.vines.find(v => Math.abs(v.x - x) < 0.62 && y - PH * 0.9 > v.y0 && y - 0.5 < v.y1); }

  function dropOne(w, x, y) {
    let q = null;
    for (const c of w.carried) if (!c.final && (!q || c.value < q.value)) q = c;
    if (!q) return null;
    w.carried.splice(w.carried.indexOf(q), 1);
    q.x = x; q.y = y; q.wait = 1; w.cave.relics.push(q);
    return q;
  }

  function player(w, inp, dt) {
    const p = w.p, b = w.body, c = w.cave;
    p.off = Math.max(0, p.off - dt); p.invuln = Math.max(0, p.invuln - dt); p.dizzy = Math.max(0, p.dizzy - dt); p.stun = Math.max(0, p.stun - dt);
    const down = b.faint > 0 || p.stun > 0;
    if (down) { inp = EMPTY; p.treat = null; if (b.faint > 0 && p.vine) { p.vine = null; p.off = 1; p.apex = p.y; } }
    let mx = clamp(inp.mx || 0, -1, 1), my = clamp(inp.my || 0, -1, 1);
    // Sleep: only on solid ground, and any press or knock wakes you.
    if (inp.sleep && p.ground && !p.treat && !down) { b.asleep = !b.asleep; emit(w, b.asleep ? 'sleep' : 'wake'); }
    if (b.asleep && (Math.abs(mx) > 0.2 || Math.abs(my) > 0.4 || inp.jump || inp.throw || b.energy >= 100 || w.near)) { b.asleep = false; emit(w, 'wake', { alarm: !!w.near }); }
    if (b.asleep) mx = my = 0;
    if (inp.lamp && w.snuffed) { w.snuffed = false; p.lamp = 'bright'; b.oil = Math.max(0, b.oil - 3); emit(w, 'lamp', { on: true }); }
    else if (inp.lamp) { p.lamp = p.lamp === 'bright' ? 'dim' : 'bright'; emit(w, 'lamp', { on: p.lamp === 'bright' }); }
    const load = 1 - 0.035 * w.carried.length, legs = Body.legs(b), arms = Body.arms(b), slow = p.dizzy > 0 ? 0.6 : 1;

    // Treating: stand still until it is done.
    if (inp.treat && !p.treat && p.ground && !Body.refuse(b, inp.treat.item, inp.treat.part) && (w.bag[inp.treat.item] > 0 || Body.ITEMS[inp.treat.item].free)) { b.asleep = false; p.treat = { item: inp.treat.item, part: inp.treat.part, t: 0, time: Body.ITEMS[inp.treat.item].time * (1.7 - 0.7 * Body.hands(b)) * (1 - 0.07 * level(w.skills.heal)) }; emit(w, 'treating', p.treat); }
    if (inp.make && !p.treat && p.ground && Body.MAKE[inp.make] && Body.canMake(w.bag, inp.make) && w.bag[inp.make] < 9) { b.asleep = false; p.treat = { item: inp.make, make: true, t: 0, time: 3 * (1.7 - 0.7 * Body.hands(b)) * (1 - 0.07 * level(w.skills.heal)) }; emit(w, 'making', p.treat); }
    if (p.treat) {
      if (Math.abs(mx) > 0.3 || inp.jump || !p.ground) { p.treat = null; emit(w, 'stopped'); }
      else if ((p.treat.t += dt) >= p.treat.time) {
        const k = p.treat; p.treat = null;
        const free = Body.ITEMS[k.item].free;
        if (k.make) { if (Body.canMake(w.bag, k.item)) { for (const [m, n] of Object.entries(Body.MAKE[k.item])) w.bag[m] -= n; w.bag[k.item]++; gain(w, 'heal', 1); emit(w, 'made', k); } }
        else if ((free || w.bag[k.item] > 0) && Body.treat(b, k.item, k.part)) { if (!free) w.bag[k.item]--; if (k.part) gain(w, 'heal', 2); emit(w, 'treated', k); if (k.item === 'cleaner' || k.item === 'needle') noise(w, p.x, p.y, 8); }
      }
    }

    if (p.snare) { snare(w, inp, dt); mx = 0; p.vx = 0; inp = Object.assign({}, inp, { jump: false }); if (!p.ground) p.snare = null; }
    if (p.mantle) {
      const m = p.mantle; m.t += dt;
      const k = clamp(m.t / m.time, 0, 1);
      p.y = m.y0 + (m.y1 - m.y0) * Math.min(1, k * 1.5); p.x = m.x0 + (m.x1 - m.x0) * Math.max(0, k * 2 - 1);
      p.apex = p.y;
      if (k >= 1) { p.mantle = null; p.vx = p.vy = 0; p.ground = true; }
      return;
    }

    p.water = isWater(w, p.x, p.y - 0.2);
    const wantVine = Math.abs(my) > 0.4 || (!p.ground && !p.water);
    if (!p.vine && !p.off && !down && wantVine) {
      const v = findVine(w, p.x, p.y + (p.ground && my > 0 ? 0.6 : 0));
      if (v && !(p.ground && my > 0 && isSolid(w, v.x - 0.1, p.y + 0.1))) {
        if (p.vy > 12) wound(w, pick(w, ['hand', 'upArm']), (p.vy - 10) * 4, { why: 'a long fall' });
        p.vine = v; p.vx = p.vy = 0; p.slip = 0; p.treat = null; emit(w, 'grab');
      }
    }
    if (p.vine) {
      const v = p.vine; p.ground = false; p.apex = p.y;
      p.x += clamp(v.x - p.x, -dt * 6, dt * 6);
      if (hits(w, p.x, p.y, PW, PH)) p.x -= clamp(v.x - p.x, -dt * 6, dt * 6);
      const sp = my < 0 ? CLIMB * arms * load * slow * (1 + 0.05 * level(w.skills.climb)) : CLIMB * 1.6 * Math.max(0.6, arms);
      p.slide = Math.max(0, (p.slide || 0) - dt);
      const ny = Math.max(v.y0 + PH, p.y + (p.slide ? 6 : my * sp) * dt);
      if (!hits(w, p.x, ny, PW, PH)) { if (ny < p.y) gain(w, 'climb', (p.y - ny) / 3); p.y = ny; }
      else if (my > 0 || p.slide) { p.vine = null; p.y = Math.floor(ny - 1e-4); p.ground = true; }
      if (p.y - 0.4 > v.y1) { p.vine = null; p.off = 0.3; }
      p.step += Math.abs(my) * sp * dt;
      if (arms < 0.62 && Math.abs(my) > 0.3 && (p.slip += dt) > 2.5) { p.slip = -w.rnd() * 3; p.slide = 0.4; emit(w, 'slip'); }
      const side = Math.sign(mx);
      if (p.vine && inp.jump) {
        p.vine = null; p.off = side ? 0.3 : 0.55;
        if (side) { p.vx = side * RUN * Math.max(0.65, legs); p.vy = -JUMP * 0.72 * Math.max(0.75, legs); p.face = side; }
      } else if (p.vine && Math.abs(mx) > 0.6 && Math.abs(my) < 0.4) {
        // Step off sideways. Feet a little below the edge still count.
        const top = Math.floor(p.y), tx = v.x + (side > 0 ? 1.32 : -1.32);
        if (!hits(w, p.x + side * 0.9, p.y, PW, PH)) { p.vine = null; p.off = 0.3; p.vx = side * 4; p.vy = -4.5; p.face = side; }
        else for (const L of [top, top - 1]) if (p.y - L < 1.3 && !hits(w, tx, L, PW, PH) && !hits(w, p.x, L, PW, PH) && isSolid(w, tx, L + 0.1)) {
          p.vine = null; p.off = 0.3; p.face = side;
          p.mantle = { t: 0, time: (0.14 + 0.17 * (p.y - L)) / Math.max(0.4, arms), x0: p.x, y0: p.y, x1: tx, y1: L };
          break;
        }
      }
      return;
    }

    if (inp.sneak) mx = clamp(mx, -0.4, 0.4);
    const gale = mx && inZone(w, 2) && !sheltered(w) ? w.weather.dir * 1.3 * w.weather.k : 0;
    const want = mx * RUN * legs * load * slow * (p.water ? 0.6 : 1) + gale, acc = p.ground ? 42 : 20;
    p.vx += clamp(want - p.vx, -acc * dt, acc * dt);
    if (Math.abs(mx) > 0.05) p.face = Math.sign(mx);

    p.coyote = p.ground ? 0.1 : Math.max(0, p.coyote - dt);
    if (p.water) {
      const swim = my < -0.3 || inp.jumpHeld || inp.jump;
      p.vy += (swim ? -22 : 7) * dt; p.vy = clamp(p.vy, -3.6, 2.6); p.apex = p.y;
      if (inp.jump && !isWater(w, p.x, p.y - 1)) p.vy = -7;
    } else {
      if (inp.jump && p.coyote > 0) { p.vy = -JUMP * (0.45 + 0.55 * legs) * (1 - 0.012 * w.carried.length); p.coyote = 0; p.ground = false; emit(w, 'jump'); noise(w, p.x, p.y, 3.5, true); }
      p.vy = Math.min(28, p.vy + GRAV * (p.vy < 0 && !inp.jumpHeld ? 1.5 : 1) * dt);
    }

    const wasAir = !p.ground, speed = p.vy;
    if (p.y < p.apex || !wasAir) p.apex = p.y;
    const r = move(w, p, PW, PH, dt, my > 0.6);
    p.ground = r.land;
    if (r.land) {
      if (wasAir && !p.water && speed > 5) {
        const h = p.y - p.apex, before = Body.PARTS.filter(k => b.parts[k].broken).length;
        const over = Body.fall(b, h, w.rnd);
        emit(w, 'land', { h });
        noise(w, p.x, p.y, clamp(2 + h * 1.6, 3, 12), h < 1.5);
        if (over) { p.treat = null; if (!b.dead) gain(w, 'tough', over * 1.5); p.stun = Math.min(1.1, 0.2 + over * 0.15); emit(w, 'hurt', { part: 'shin' + (b.parts.shinL.muscle < b.parts.shinR.muscle ? 'L' : 'R'), amount: over * 13, broken: Body.PARTS.filter(k => b.parts[k].broken).length > before, fall: true }); }
      }
      p.vy = 0; p.apex = p.y;
      if (r.plank && r.plank.weak && !r.plank.gone) { r.plank.t = (r.plank.t || 0) + dt; if (r.plank.t === dt) emit(w, 'creak'); if (r.plank.t > 0.75) { r.plank.gone = true; p.ground = false; emit(w, 'snap'); noise(w, p.x, p.y, 9); } }
    }
    // Pull up onto a ledge: one step is automatic, two needs a jump first.
    if (!down && Math.abs(mx) > 0.25 && p.vy < 13) {
      const L = ledge(w, Math.sign(mx));
      if (L && (r.wall || p.vx === 0 || p.water) && p.y - L.y > 0.05 && (!p.ground || p.y - L.y < 1.1)) {
        const rise = p.y - L.y;
        p.mantle = { t: 0, time: (0.1 + 0.17 * rise) / Math.max(0.4, arms), x0: p.x, y0: p.y, x1: L.x, y1: L.y };
        p.vx = p.vy = 0; if (rise > 1.1) noise(w, p.x, p.y, 2.5, true);
      }
    }
    if (p.ground && Math.abs(p.vx) > 0.2) {
      p.step += Math.abs(p.vx) * dt;
      if ((p.foot = (p.foot || 0) + Math.abs(p.vx) * dt) > 1.35) { p.foot = 0; const loud = Math.abs(p.vx) > 2.3; emit(w, 'step', { loud }); noise(w, p.x, p.y, loud ? 6.5 : 1.4, true); }
    }
    for (const q of c.thorns) if (!p.invuln && p.ground && (Math.abs(p.vx) > 2.4 || (wasAir && speed > 5)) && Math.abs(q.x - p.x) < 0.38 && Math.abs(q.y - p.y) < 0.3) { p.invuln = 1.1; wound(w, pick(w, ['foot', 'shin']), 9, { cut: 1, why: 'a cut from glass thorns' }); }
    for (const q of c.weeds) if (!p.snare && !p.invuln && p.ground && !q.shut && Math.abs(q.x - p.x) < 0.42 && Math.abs(q.y - p.y) < 0.3) { p.snare = { weed: q, t: 0, tug: 0, bites: 0 }; p.vx = 0; p.treat = null; emit(w, 'snare'); }
  }

  function gather(w, inp) {
    const p = w.p, c = w.cave, b = w.body; w.action = null;
    const near = (o, r) => Math.abs(o.x - p.x) < r && Math.abs(o.y - p.y) < 1.1;
    for (let i = c.items.length - 1; i >= 0; i--) { const o = c.items[i]; if (near(o, 0.7) && w.bag[o.kind] < 9) { w.bag[o.kind]++; c.items.splice(i, 1); emit(w, 'item', { kind: o.kind }); } }
    for (let i = c.relics.length - 1; i >= 0; i--) {
      const o = c.relics[i];
      if (o.wait > 0 || !near(o, 0.75)) continue;
      if (o.final || carriedLoad(w) < w.room) { c.relics.splice(i, 1); w.carried.push(o); emit(w, 'relic', { relic: o }); if (o.final) { w.quake = 1.5; emit(w, 'final'); } }
      else {
        const low = Math.min(...w.carried.filter(q => !q.final).map(q => q.value));
        if (low < o.value) w.action = { kind: 'swap', label: 'Swap for a better relic', o }; else emit(w, 'full');
      }
    }
    for (let i = c.pages.length - 1; i >= 0; i--) if (near(c.pages[i], 0.75)) emit(w, 'page', { n: c.pages.splice(i, 1)[0].n });
    for (const f of c.camps) if (near(f, 1.7) && f.lit <= 0) { const wood = w.bag.wood >= 2; w.action = { kind: 'fire', wood, label: wood ? 'Light fire (2 wood)' : b.oil > 12 ? 'Light fire (12 oil)' : 'Need 2 wood or 12 oil', o: f, no: !wood && b.oil <= 12 }; }
    for (const q of c.weeds) if (near(q, 1.3) && q.shut > 0 && !p.snare) w.action = { kind: 'weed', label: 'Cut the grabweed (2 fibre)', o: q };
    for (const q of c.nooks) if (near(q, 2)) { w.action = { kind: 'trade', label: 'Trade with Pym', o: q }; if (!q.met) { q.met = true; emit(w, 'pym', { n: c.nooks.filter(o => o.met).length }); } }
    if (!w.action && b.water < 85 && p.ground && [-1.2, 0, 1.2].some(d => isWater(w, p.x + d, p.y + 0.3) || isWater(w, p.x + d, p.y - 0.3))) w.action = { kind: 'drink', label: 'Drink from the pool (risky)' };
    if (near(c.lift, 1.7)) w.action = { kind: 'lift', label: w.carried.length ? `Ride home with ${w.carried.length}` : 'Ride home empty-handed' };
    if (inp.action && w.action && !w.action.no && w.body.faint === 0) {
      const a = w.action; w.action = null;
      if (a.kind === 'weed') { c.weeds.splice(c.weeds.indexOf(a.o), 1); w.bag.fibre = Math.min(9, w.bag.fibre + 2); emit(w, 'item', { kind: 'fibre' }); }
      if (a.kind === 'trade') emit(w, 'trade', { nook: a.o });
      if (a.kind === 'fire') { a.o.lit = 60; if (a.wood) w.bag.wood -= 2; else w.body.oil -= 12; emit(w, 'fire'); }
      if (a.kind === 'drink') { b.water = Math.min(100, b.water + 40); if (w.rnd() < 0.35) b.sick = 40; emit(w, 'drink'); }
      if (a.kind === 'swap') { dropOne(w, p.x, p.y); c.relics.splice(c.relics.indexOf(a.o), 1); w.carried.push(a.o); emit(w, 'relic', { relic: a.o }); }
      if (a.kind === 'lift') { w.over = { home: true, final: w.carried.some(q => q.final) }; emit(w, 'home'); }
    }
  }

  // Pym gives credit for a relic, by how strange it is. Credit stays at that table.
  const PRICE = { bandage: 1, tin: 1, water: 1, oil: 2, splint: 2, cleaner: 2, needle: 2, pills: 2, antidote: 3 };
  const worth = q => (q.final ? 0 : q.value + 1);
  function sell(w, nook, q) { const i = w.carried.indexOf(q); if (i < 0 || !worth(q)) return false; w.carried.splice(i, 1); nook.credit += worth(q); return true; }
  function buy(w, nook, k) { if (!(nook.stock[k] > 0) || nook.credit < PRICE[k] || w.bag[k] >= 9) return false; nook.stock[k]--; nook.credit -= PRICE[k]; w.bag[k]++; return true; }

  function throwPebble(w) {
    const p = w.p;
    if (w.bag.pebble < 1 || p.mantle || w.body.faint > 0 || w.body.asleep) return;
    w.bag.pebble--;
    w.pebbles.push({ x: p.x + p.face * 0.2, y: p.y - 0.9, vx: p.face * 10 + p.vx * 0.4, vy: -5, hops: 0 });
    emit(w, 'throw');
  }
  function pebbles(w, dt) {
    for (let i = w.pebbles.length - 1; i >= 0; i--) {
      const q = w.pebbles[i]; q.vy += GRAV * 0.8 * dt;
      const vx = q.vx, vy = q.vy, r = move(w, q, 0.16, 0.16, dt);
      let hit = false;
      for (const c of w.creatures) if (c.kind !== 'gloom' && c.kind !== 'giant' && !q.spent && Math.hypot(c.x - q.x, c.y - 0.6 - q.y) < 0.8) { hit = true; q.spent = true; if (c.kind === 'thief') { release(w, c); c.mode = 'stunned'; c.t = 3; } else if (c.kind === 'listener') { c.mode = 'hunt'; c.t = 3; c.tx = w.p.x; } emit(w, 'bonk', { x: q.x, y: q.y }); }
      if (r.wall) q.vx = -vx * 0.4;
      if (r.land || r.wall || hit) {
        if (q.hops++ < 3) { noise(w, q.x, q.y, q.hops === 1 ? 11 : 4); emit(w, 'tick', { x: q.x, y: q.y }); }
        for (const o of w.cave.weeds) if (!o.shut && Math.abs(o.x - q.x) < 0.8 && Math.abs(o.y - q.y) < 0.6 && !(w.p.snare && w.p.snare.weed === o)) { o.shut = 14; emit(w, 'snapweed', { x: o.x, y: o.y }); }
        if (r.land) { q.vy = -Math.abs(vy) * 0.35; q.vx *= 0.55; }
      }
      if (q.hops >= 4 || q.y > Cave.H) { w.pebbles.splice(i, 1); w.cave.items.push({ id: 'p' + w.t, x: q.x, y: Math.ceil(q.y - 0.01), kind: 'pebble' }); }
    }
  }

  function quills(w, dt) {
    const p = w.p;
    for (let i = w.quills.length - 1; i >= 0; i--) {
      const q = w.quills[i]; q.x += q.vx * dt; q.y += q.vy * dt; q.t -= dt;
      const hit = Math.abs(q.x - p.x) < 0.36 && q.y < p.y && q.y > p.y - PH;
      if (hit) { const f = (p.y - q.y) / PH, part = f > 0.78 ? 'head' : f > 0.45 ? pick(w, ['upArm', 'foreArm']) : pick(w, ['thigh', 'shin']); wound(w, part, 7, { cut: 1, why: 'Quillback poison' }); Body.sting(w.body, part, 26); emit(w, 'venom', { part }); }
      if (hit || q.t <= 0 || isSolid(w, q.x, q.y)) w.quills.splice(i, 1);
    }
  }
  function rocks(w, dt) {
    const p = w.p;
    for (let i = w.cave.rocks.length - 1; i >= 0; i--) {
      const q = w.cave.rocks[i];
      if (q.state === 0 && q.glass) {
        // Glass listens: anything loud on this floor nearby brings it down.
        if (w.noises.some(n => n.t === 0 && n.r > 6 && Math.abs(n.x - q.x) < 3.2 && n.y > q.y && n.y - q.y < 7)) { q.state = 1; q.t = 0.65; emit(w, 'chime', { x: q.x, y: q.y }); }
      } else if (q.state === 0) {
        if (Math.abs(p.x - q.x) < 1 && p.y > q.y && p.y - q.y < 7 && Math.abs(p.vx) > 2.4 && sees(w, q.x, q.y + 0.3, p.x, p.y - 0.8)) { q.state = 1; q.t = 0.55; emit(w, 'crack', { x: q.x, y: q.y }); }
      } else if (q.state === 1) { if ((q.t -= dt) <= 0) q.state = 2; }
      else {
        q.vy += GRAV * dt; q.y += q.vy * dt;
        if (!q.hit && Math.abs(p.x - q.x) < 0.62 && q.y + 0.7 > p.y - PH && q.y < p.y) { q.hit = true; const head = Math.abs(p.x - q.x) < 0.35; if (q.glass) wound(w, head ? 'head' : (w.rnd() < 0.5 ? 'upArm' : 'foreArm') + (p.x < q.x ? 'R' : 'L'), 14, { cut: 1, why: 'falling glass' }); else wound(w, head ? 'head' : (w.rnd() < 0.6 ? 'upArm' : 'foreArm') + (p.x < q.x ? 'R' : 'L'), head ? 32 : 28, { cut: 1, broken: !head && w.rnd() < 0.5, why: 'a falling rock' }); }
        if (isSolid(w, q.x, q.y + 0.8) || q.y > Cave.H) { w.cave.rocks.splice(i, 1); noise(w, q.x, q.y, q.glass ? 5 : 10); emit(w, 'smash', { x: q.x, y: q.y + 0.8, glass: q.glass }); }
      }
    }
  }

  // Walks a ground creature toward x. It hops up steps and leaps gaps.
  function stride(w, c, tx, speed, dt) {
    const R = w.cave.rooms[c.room], dir = Math.sign(tx - c.x);
    const goal = Math.abs(tx - c.x) < 0.3 ? 0 : dir * speed;
    if (c.ground || Math.abs(c.vx) < Math.abs(goal)) c.vx += clamp(goal - c.vx, -30 * dt, 30 * dt);
    if (goal) c.face = dir;
    if ((c.x <= R.a + 0.6 && c.vx < 0) || (c.x >= R.b + 0.4 && c.vx > 0)) c.vx = 0;
    const ax = c.x + dir * 0.6, floor = k => isSolid(w, ax, c.y + k) || w.cave.planks.some(q => !q.gone && Math.abs(q.y - c.y) < 0.2 && ax >= q.x0 && ax <= q.x1);
    if (c.ground && goal && !floor(0.2) && !floor(1.2) && !floor(2.2)) { c.vy = -8.5; c.vx = dir * 5.4; }
    if (isWater(w, c.x, c.y - 0.3)) c.vy = -7;
    c.vy = Math.min(20, c.vy + GRAV * dt);
    const want = c.vx, r = move(w, c, 0.7, 1.1, dt);
    if (r.land) { c.ground = true; c.vy = 0; } else c.ground = false;
    if (r.wall && c.ground && want) c.vy = -11;
    if (!c.ground && r.wall) c.vx = r.wall * 1.5;
    c.room = storeyAt(c.y);
  }
  function release(w, c) { if (c.hold) { c.hold.x = c.x; c.hold.y = c.y; c.hold.wait = 0.4; w.cave.relics.push(c.hold); c.hold = null; emit(w, 'dropped', { x: c.x, y: c.y }); } }

  // ---- The giants ----
  // Nothing hurts them. Each knows the world by one sense, so each has one trick.
  // Small steps and small hops do not count as loud.
  const heard = w => (c, reach) => { let b = null; for (const n of w.noises) if (n.t === 0 && n.r > 4 && Math.abs(n.x - c.x) < Math.min(n.r, reach) && inRoom(w, c, n.y) && (!b || n.r > b.r)) b = n; return b && b.x; };
  const inRoom = (w, c, y) => { const b = w.cave.rooms[c.room].base; return y > b - 7 && y < b + 3.2; };
  const GIANTS = [
    // Mossback: asleep until something is loud.
    { speed: 2.7, wind: 1.4, cool: 6, hit: 12, sense: (w, c) => heard(w)(c, 9) },
    // Hall Keeper: blind, walks to noise.
    { speed: 4, wind: 0.8, cool: 2.5, hit: 15, sense: (w, c) => heard(w)(c, 12) },
    // Pale Stag: charges bright light.
    { speed: 6.6, wind: 1, cool: 4, hit: 17, sense: (w, c, d) => (lampLevel(w) === 'bright' && d < 10 && sees(w, c.x, c.y - 2, w.p.x, w.p.y - 0.8) ? w.p.x : null) },
    // The Watcher: sees only what moves, and only while its eye is open.
    { speed: 5.6, wind: 0.7, cool: 3.5, hit: 18, sense: (w, c, d) => (c.eye > 0.9 && d < 10 && (Math.abs(w.p.vx) > 0.6 || Math.abs(w.p.vy) > 1.2) ? w.p.x : null) },
    // Night Mother: comes for whoever stands in the dark.
    { speed: 5, wind: 1, cool: 5, hit: 20, sense: (w, c, d) => (lampLevel(w) !== 'bright' && d < 11 ? w.p.x : null) },
  ];
  function giant(w, c, dt, hurry) {
    const G = GIANTS[c.n], p = w.p, R = w.cave.rooms[c.room], here = inRoom(w, c, p.y), d = Math.abs(p.x - c.x);
    if (c.gait === undefined) Object.assign(c, { gait: 0, up: c.n ? 1 : 0, eye: 0, t: 2 });
    if (!c.met && here && d < 9) { c.met = true; c.cool = c.n === 1 ? 1.2 : 3.5; emit(w, 'meet', { n: c.n }); }
    // The eye: shut for 2.8 seconds, open for 2.2, with half a second of warning.
    const look = (w.t + c.id) % 5 > 2.8; c.eye = clamp(c.eye + (look ? dt * 2 : -dt * 5), 0, 1);
    const at = here && c.cool <= 0 && c.mode !== 'rest' ? G.sense(w, c, d) : null;
    if (at !== null && c.mode !== 'strike') c.tx = at;
    c.t -= dt; let go = 0;
    if (c.mode === 'wind') { if (c.t <= 0) { c.mode = 'charge'; c.t = 3.2; } }
    else if (c.mode === 'charge') { go = G.speed * hurry; if (Math.abs(c.tx - c.x) < 0.9 || c.t <= 0) { c.mode = 'strike'; c.t = 0.45; emit(w, 'loom', { x: c.x, y: c.y }); } }
    else if (c.mode === 'strike') {
      if (c.t <= 0) {
        c.mode = 'rest'; c.t = 2.4; c.cool = G.cool + 2.4; w.quake = Math.max(w.quake, 0.35); emit(w, 'slam', { x: c.x, y: c.y });
        if (here && d < 1.9 && p.y > R.base - 4.5 && !p.invuln) {
          p.invuln = 1; wound(w, w.rnd() < 0.15 ? 'chest' : pick(w, w.rnd() < 0.4 ? ARMS : LOWER), G.hit, { cut: c.n > 1 ? 1 : 0, broken: w.rnd() < 0.3, why: 'a giant' });
          p.vine = p.snare = null; p.off = 0.4; p.mantle = null; p.vx = (Math.sign(p.x - c.x) || 1) * 7; p.vy = -6; p.apex = p.y;
        }
      }
    } else if (c.mode === 'rest') { if (c.t <= 0) { c.mode = 'idle'; c.t = 2; c.tx = c.x; } }
    else if (at !== null) { c.mode = 'wind'; c.t = G.wind; emit(w, 'roar', { n: c.n, x: c.x, y: c.y }); }
    else if (c.n) { if (c.t <= 0) { c.t = 4 + w.rnd() * 4; c.tx = R.a + 3 + w.rnd() * Math.max(1, R.b - R.a - 6); } go = 0.8; }
    c.up = clamp(c.up + (c.n || c.mode !== 'idle' ? dt : -dt * 0.6), 0, 1);
    const dx = c.tx - c.x, want = go && Math.abs(dx) > 0.2 ? Math.sign(dx) * go : 0;
    c.vx += clamp(want - c.vx, -14 * dt, 14 * dt); if (Math.abs(dx) > 0.4 && c.mode !== 'rest') c.face = Math.sign(dx);
    c.x = clamp(c.x + c.vx * dt, R.a + 2, R.b - 1); c.gait += c.vx * dt * 1.7;
    let f = 0; for (let k = -2; k <= 2; k++) f += R.floor[clamp(Math.floor(c.x) + k, R.a, R.b)] / 5; c.y += (f - c.y) * Math.min(1, dt * 3);
  }

  const BRAIN = {
    giant,
    // Blind. Goes to the last thing it heard.
    listener(w, c, dt, hurry) {
      const p = w.p, dx = p.x - c.x, close = Math.abs(dx) < 1.15 && Math.abs(p.y - c.y) < 1.3;
      if (c.mode === 'bite') {
        c.vx *= 0.8; stride(w, c, c.x, 0, dt);
        if ((c.t -= dt) <= 0) {
          if (Math.abs(dx) < 1.45 && Math.abs(p.y - c.y) < 1.4) {
            const part = p.vine ? pick(w, ['foot', 'shin']) : w.rnd() < 0.12 ? 'belly' : pick(w, w.rnd() < 0.35 ? ARMS : LOWER);
            wound(w, part, 18, { cut: Cave.depthAt(c.y) === 2 ? 2 : 1, why: 'a Listener' });
            p.vine = p.snare = null; p.off = 0.4; p.mantle = null; p.vx = Math.sign(dx || 1) * 6; p.vy = -5; p.apex = p.y;
          }
          c.mode = 'back'; c.t = 2.8; emit(w, 'snapjaw', { x: c.x, y: c.y });
        }
        return;
      }
      let best = null;
      for (const n of w.noises) if (n.t === 0) { const d = Math.hypot(n.x - c.x, (n.y - c.y) * 1.5); if (d < n.r && (!best || n.r > best.r) && storeyAt(n.y) === c.room) best = n; }
      if (best && c.mode !== 'back') { if (c.mode !== 'hunt') emit(w, 'heard', { x: c.x, y: c.y }); c.mode = 'hunt'; c.t = 3.2; c.tx = best.x; }
      if (close && c.cool <= 0 && (c.mode === 'hunt' || Math.abs(dx) < 0.6)) { c.mode = 'bite'; c.t = 0.38; c.cool = 4; c.face = Math.sign(dx || 1); emit(w, 'rear', { x: c.x, y: c.y }); return; }
      c.t -= dt;
      if (c.mode === 'hunt') { stride(w, c, c.tx, 4.1 * hurry, dt); if (c.t <= 0) { c.mode = 'idle'; c.t = 1; } }
      else if (c.mode === 'back') { stride(w, c, c.x - Math.sign(dx || 1) * 2, 2, dt); if (c.t <= 0) { c.mode = 'idle'; c.t = 0.6; } }
      else {
        if (c.t <= 0) { const R = w.cave.rooms[c.room]; c.tx = R.a + 1 + w.rnd() * (R.b - R.a - 2); c.t = 3 + w.rnd() * 4; if (Math.abs(c.tx - c.x) > 9) c.tx = c.x + Math.sign(c.tx - c.x) * 9; emit(w, 'click', { x: c.x, y: c.y }); }
        stride(w, c, c.t > 2 ? c.tx : c.x, 1.3, dt);
      }
    },
    // Keeps out of lamplight. Its touch takes your warmth.
    gloom(w, c, dt, hurry) {
      const p = w.p, px = p.x, py = p.y - 0.7, dx = px - c.x, dy = py - c.y, d = Math.hypot(dx, dy) || 1;
      let flee = 0, fx = dx / d, fy = dy / d;
      const lit = LIGHT[lampLevel(w)] * 0.72;
      if (nookAt(w, px, p.y)) flee = 1;
      if (d < lit && lampLevel(w) !== 'off' && sees(w, px, py, c.x, c.y)) flee = 1;
      for (const f of w.cave.camps) if (f.lit > 0) { const q = Math.hypot(f.x - c.x, f.y - 0.5 - c.y); if (q < 4.5) { flee = 1; fx = (f.x - c.x) / q; fy = (f.y - c.y) / q; } }
      const range = Math.abs(p.y - c.y) < 8 && d < 13, edge = lampLevel(w) === 'bright' ? lit + 0.7 : 0;
      let sx = 0, sy = 0;
      if (flee) { sx = -fx * 3.4; sy = -fy * 3.4; c.mode = 'flee'; }
      else if (range && d > edge) { sx = dx / d * 2.1 * hurry; sy = dy / d * 2.1 * hurry; c.mode = 'near'; }
      else { sx = Math.sin(w.t * 0.5 + c.seed) * 0.6; sy = Math.cos(w.t * 0.7 + c.seed) * 0.4; c.mode = 'idle'; }
      c.vx += (sx - c.vx) * dt * 3; c.vy += (sy - c.vy) * dt * 3;
      c.x = clamp(c.x + c.vx * dt, 2, Cave.W - 2); c.y = clamp(c.y + c.vy * dt, Cave.TOP + 45, Cave.H - 3);
      if (dx) c.face = Math.sign(dx);
      if (d < 0.95 && !flee) { w.body.warmth = Math.max(0, w.body.warmth - 11 * dt); w.body.oil = Math.max(0, w.body.oil - 2 * dt); c.mode = 'touch'; if (c.cool <= 0) { c.cool = 1.2; emit(w, 'chill'); } }
    },
    // Sits still like a thorn bush. Startle it and it throws poisoned quills.
    quill(w, c, dt) {
      const p = w.p, dx = p.x - c.x, dy = p.y - 0.7 - (c.y - 0.6), d = Math.hypot(dx, dy) || 1;
      stride(w, c, c.x, 0, dt); c.t -= dt;
      if (c.mode === 'bristle') {
        if (c.t <= 0) { for (const a of [-0.16, 0, 0.16]) { const k = Math.atan2(dy, dx) + a; w.quills.push({ x: c.x + Math.cos(k) * 0.6, y: c.y - 0.6 + Math.sin(k) * 0.6, vx: Math.cos(k) * 11, vy: Math.sin(k) * 11, t: 1.2 }); } c.mode = 'idle'; c.cool = 4.5; emit(w, 'shoot', { x: c.x, y: c.y }); }
        return;
      }
      const loud = w.noises.some(n => n.t === 0 && Math.hypot(n.x - c.x, n.y - c.y) < Math.min(n.r, 6.5));
      if (c.cool <= 0 && d < 7 && (loud || d < 1.1) && sees(w, c.x, c.y - 0.6, p.x, p.y - 0.7)) { c.mode = 'bristle'; c.t = 0.75; c.face = Math.sign(dx) || 1; emit(w, 'bristle', { x: c.x, y: c.y }); }
    },
    // Wants your relics. Runs off to admire them.
    thief(w, c, dt, hurry) {
      const p = w.p, dx = p.x - c.x, d = Math.abs(dx), level = Math.abs(p.y - c.y) < 2.2, touch = d < 0.75 && Math.abs(p.y - c.y) < 1.2;
      const R = w.cave.rooms[c.room]; c.t -= dt;
      if (c.mode === 'stunned') { stride(w, c, c.x, 0, dt); if (c.t <= 0) { c.mode = 'idle'; c.cool = 9; } return; }
      if (c.hold) {
        if (touch && c.cool < 7.4) { release(w, c); c.mode = 'stunned'; c.t = 2.5; emit(w, 'caught'); return; }
        if (c.mode !== 'run' && level && d < 4 && c.t <= 0) { c.mode = 'run'; const away = dx > 0 ? R.a + 1.5 : R.b - 0.5; c.tx = Math.abs(away - c.x) < 2.5 ? (dx > 0 ? R.b - 0.5 : R.a + 1.5) : away; c.t = 1.4; }
        if (c.mode === 'run') { stride(w, c, c.tx, 5.8 * hurry, dt); if (c.t <= 0 || Math.abs(c.tx - c.x) < 0.5) { c.mode = 'gloat'; c.t = 1.1; } }
        else stride(w, c, c.x, 0, dt);
        return;
      }
      if (touch && c.cool <= 0 && carriedLoad(w)) {
        let i = -1; w.carried.forEach((q, k) => { if (!q.final && (i < 0 || q.value > w.carried[i].value)) i = k; });
        c.hold = w.carried.splice(i, 1)[0]; c.mode = 'run'; c.t = 2; c.cool = 8; c.tx = dx > 0 ? R.a + 1.5 : R.b - 0.5; emit(w, 'stolen'); return;
      }
      if (c.cool <= 0 && carriedLoad(w) && level && d < 6.5 && storeyAt(p.y) === c.room) { c.mode = 'sneak'; stride(w, c, p.x, 5.2 * hurry, dt); }
      else { if (c.t <= 0) { c.t = 1.5 + w.rnd() * 3; c.tx = clamp(c.x + (w.rnd() - 0.5) * 7, R.a + 1, R.b); } c.mode = 'idle'; stride(w, c, c.tx, 2, dt); }
    },
  };

  function step(w, inp, dt) {
    if (w.over) return;
    inp = inp || EMPTY;
    const p = w.p, b = w.body;
    w.t += dt; w.events.length = 0;
    for (let i = w.noises.length - 1; i >= 0; i--) if ((w.noises[i].t += dt) > 0.6) w.noises.splice(i, 1);
    weather(w, dt); for (const q of w.cave.weeds) q.shut = Math.max(0, q.shut - dt);
    player(w, inp, dt);
    if (inp.throw) throwPebble(w);
    pebbles(w, dt); quills(w, dt); rocks(w, dt);
    const hurry = w.carried.some(q => q.final) ? 1.18 : 1;
    w.near = false;
    for (const c of w.creatures) {
      if (c.mode !== 'idle' && c.mode !== 'stunned' && c.mode !== 'rest' && Math.hypot(c.x - p.x, c.y - p.y) < (c.kind === 'giant' ? 8 : 5)) w.near = true;
      c.cool = Math.max(0, c.cool - dt);
      if (Math.abs(c.y - p.y) < 16) BRAIN[c.kind](w, c, dt, hurry);
    }
    for (const q of w.cave.relics) if (q.wait > 0) q.wait -= dt;
    for (const f of w.cave.camps) f.lit = Math.max(0, f.lit - dt);
    gather(w, inp);

    // The Drag: rising quickly from the deep is bad for you.
    const depth = Cave.depthAt(p.y);
    if (p.y < p.refY) { b.strain += (p.refY - p.y) * DRAG[depth]; p.refY = p.y; } else p.refY = Math.min(p.y, p.refY + dt * 1.5);
    if (b.strain >= 100) {
      b.strain = 30; p.dizzy = 5; b.sting = Math.max(b.sting, 28);
      if (depth === 2) { wound(w, 'head', 9, { cut: 2, why: 'the Drag' }); b.faint = 1.2; } else b.food = Math.max(0, b.food - 12);
      emit(w, 'drag', { depth });
    }
    if (hurry > 1 && (w.quakeIn -= dt) <= 0) {
      w.quakeIn = 11 + w.rnd() * 7; w.quake = 1; emit(w, 'quake');
      for (let n = 0; n < 2; n++) {
        const x = Math.floor(p.x + (n ? p.vx * 0.8 : (w.rnd() - 0.5) * 8)); let y = Math.floor(p.y - 1);
        while (y > 1 && !Cave.solid(w.cave, x, y)) y--;
        if (p.y - y < 9 && !Cave.solid(w.cave, x, y + 1)) w.cave.rocks.push({ x: x + 0.5, y: y + 1, state: 1, t: 0.8, vy: 0 });
      }
    }
    w.quake = Math.max(0, w.quake - dt);
    w.deepest = Math.max(w.deepest, storeyAt(p.y));
    w.byFire = w.cave.camps.some(f => f.lit > 0 && Math.hypot(f.x - p.x, f.y - p.y) < 3.4) || !!nookAt(w, p.x, p.y);
    Body.tick(b, dt, { cold: COLD[depth] + (inZone(w, 2) && !sheltered(w) ? 3.6 * w.weather.k : 0), fire: w.byFire, light: lampLevel(w), water: p.water, under: p.water && isWater(w, p.x, p.y - 1.05), effort: p.vine ? Math.min(1, Math.abs(inp.my || 0)) : Math.min(1, Math.abs(p.vx) / 5) }, w.rnd);
    if (b.dead) { w.over = { home: false, why: b.dead }; emit(w, 'dead'); }
  }

  // Harder worlds pay more, easier ones less.
  const share = o => Math.max(0.5, Math.min(1.5, 1 + 0.25 * ((o.creatures || 0) + (o.dangers || 0) - (o.relics || 0))));
  const pay = w => Math.round(((w.over && w.over.home ? w.carried.reduce((n, q) => n + q.value, 0) : 0) + Math.floor(w.deepest / 5)) * share(w.cave.opt));
  const api = { share, nookAt, zoneAt, tide, sheltered, inZone, level, SKILL, PRICE, worth, sell, buy, create, step, sees, lampLevel, carriedLoad, storeyAt, pay, LIGHT, PW, PH };
  if (node) module.exports = api; else root.World = api;
})(this);
