const test = require('node:test'), assert = require('node:assert');
const B = require('./body.js'), C = require('./cave.js'), W = require('./world.js');
const DT = 1 / 60;

function quiet(seed, gear) { const w = W.create(seed, gear); w.creatures = []; w.cave.rocks = []; w.cave.thorns = []; w.cave.planks.forEach(p => { p.weak = false; }); return w; }

function route(c, from, to) {
  const g = C.graph(c), key = (x, y) => x + ',' + y, back = new Map([[key(...from), null]]), q = [from];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    if (x === to[0] && y === to[1]) { const out = []; let k = key(x, y); while (k) { out.unshift(k.split(',').map(Number)); k = back.get(k); } return out; }
    for (const [a, b, how] of g.next(x, y)) if (!back.has(key(a, b))) { back.set(key(a, b), key(x, y)); q.push([a, b, how]); }
  }
  return null;
}
// A player who knows the way. Presses the same buttons a person would.
function walk(w, target, keep, limit) {
  let path = null, i = 0, since = 0, t = 0, jumpWait = 0;
  while (t < limit) {
    const p = w.p, cx = Math.floor(p.x), cy = Math.floor(p.y - 0.05);
    if (Math.abs(p.x - target[0] - 0.5) < 0.5 && cy === target[1] && !p.mantle) return t;
    if (!path || since > 2.5) {
      let s = [cx, cy]; const g = C.graph(w.cave);
      if (!g.node(...s)) s = [[cx, cy + 1], [cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx - 1, cy + 1], [cx + 1, cy + 1], [cx, cy + 2]].find(q => g.node(...q)) || s;
      path = route(w.cave, s, target); i = 0; since = 0;
      if (!path) { path = null; W.step(w, {}, DT); t += DT; since = 0; keep(w); continue; }
    }
    for (let k = Math.min(path.length - 1, i + 3); k >= i; k--) if (path[k][0] === cx && path[k][1] === cy && Math.abs(p.x - path[k][0] - 0.5) < 0.45) { if (k >= i) { i = Math.min(path.length - 1, k + 1); since = 0; } break; }
    const n = path[i], dx = n[0] + 0.5 - p.x, dy = n[1] - cy, inp = { mx: 0, my: 0 };
    jumpWait -= DT;
    if (Math.abs(dx) > 0.12) inp.mx = Math.sign(dx);
    if (p.vine) {
      let k = i; while (k < path.length - 1 && Math.abs(path[k][0] + 0.5 - p.vine.x) < 1) k++;
      const out = path[k], off = Math.abs(out[0] + 0.5 - p.vine.x) >= 1;
      if (off && out[1] === cy) { inp.mx = Math.sign(out[0] + 0.5 - p.x); inp.my = 0; } else { inp.mx = 0; inp.my = Math.sign(out[1] - cy) || 0; if (!inp.my) inp.my = Math.sign(out[1] + 0.9 - p.y); }
    } else {
      if (dy > 0 && Math.abs(dx) < 0.6) inp.my = 1;
      if (dy < 0 && Math.abs(dx) < 0.6) inp.my = -1;
      if ((dy < 0 || p.water) && p.ground && jumpWait <= 0) { inp.jump = true; jumpWait = 0.5; }
      if (p.water && dy <= 0) inp.my = -1;
      inp.jumpHeld = true;
    }
    W.step(w, inp, DT); t += DT; since += DT; keep(w);
    if (w.over) return null;
  }
  return null;
}
const well = w => { const b = w.body; b.blood = b.warmth = b.food = b.water = b.energy = b.mind = b.air = 100; b.strain = 0; b.faint = 0; b.parts.belly.muscle = b.parts.chest.muscle = 100; };
const home = w => [27, w.cave.lift.y - 1];
const final = w => { const p = w.cave.relics.find(q => q.final); return [Math.floor(p.x), p.y - 1]; };

test('a healthy explorer can reach the old lamp and ride home, in 25 caves', () => {
  const times = [];
  for (let s = 1; s <= 25; s++) {
    const w = quiet(s), goal = final(w), down = walk(w, goal, well, 400);
    assert.ok(down !== null, `cave ${s}: stuck going down at ${w.p.x.toFixed(1)},${w.p.y.toFixed(1)}`);
    assert.ok(w.carried.some(q => q.final), 'picked up the old lamp');
    const up = walk(w, home(w), well, 500);
    assert.ok(up !== null, `cave ${s}: stuck going up at ${w.p.x.toFixed(1)},${w.p.y.toFixed(1)}`);
    W.step(w, { action: true }, DT);
    assert.ok(w.over && w.over.home && w.over.final);
    assert.ok(W.pay(w) >= 10);
    times.push(down + up);
  }
  console.log('fastest there and back, seconds:', Math.round(Math.min(...times)), 'to', Math.round(Math.max(...times)));
});

test('every bone in both arms and legs broken still leaves a way home, in 12 caves', () => {
  for (let s = 1; s <= 12; s++) {
    const w = quiet(s), wreck = q => { well(q); for (const k of B.LIMBS) { q.body.parts[k].broken = true; q.body.parts[k].splinted = false; q.body.parts[k].muscle = 40; } };
    const g = final(w); w.p.x = g[0] + 0.5; w.p.y = w.p.refY = w.p.apex = g[1] + 1; wreck(w);
    assert.ok(walk(w, home(w), wreck, 3000) !== null, `cave ${s}: stuck at ${w.p.x.toFixed(1)},${w.p.y.toFixed(1)}`);
  }
});

test('falls: short is safe, long breaks a leg, very long kills', () => {
  const f = h => { const b = B.create(); B.fall(b, h, () => 0.1); return b; };
  assert.equal(B.pain(f(4)), 0);
  assert.equal(f(7).parts.shinL.broken, true);
  assert.equal(f(7).parts.shinR.broken, false);
  assert.ok(f(16).dead);
});

test('a bandage stops bleeding, and an untreated bad cut kills', () => {
  const b = B.create(); B.hurt(b, 'foreArmL', 20, { cut: 3 });
  const c = B.create(); B.hurt(c, 'foreArmL', 20, { cut: 3 }); assert.ok(B.treat(c, 'bandage', 'foreArmL'));
  B.hurt(b, 'shinL', 20, { cut: 3 });
  for (let i = 0; i < 60 * 200; i++) { const env = { cold: 0, light: 'bright' }; B.tick(b, DT, env, () => 0.5); B.tick(c, DT, env, () => 0.5); }
  assert.ok(b.dead); assert.ok(!c.dead && c.blood > 99);
  assert.equal(B.treat(c, 'splint', 'foreArmL'), false, 'nothing broken, nothing to splint');
});

test('injuries slow you down and splints help', () => {
  const b = B.create(), whole = B.legs(b); B.hurt(b, 'shinL', 30, { broken: true });
  const lame = B.legs(b); B.treat(b, 'splint', 'shinL');
  assert.ok(lame < B.legs(b) && B.legs(b) < whole);
});

function arena(kind, dx) {
  const w = quiet(5), R = w.cave.rooms[0];
  w.creatures = [{ id: 0, kind, x: w.p.x + dx, y: R.floor[27], room: 0, vx: 0, vy: 0, face: 1, ground: true, mode: 'idle', t: 99, cool: 0, tx: w.p.x + dx, hold: null, seed: 1 }];
  return w;
}
test('a Listener hears running but not standing still, and goes to a pebble', () => {
  const still = arena('listener', -5); for (let i = 0; i < 120; i++) W.step(still, {}, DT);
  assert.equal(still.creatures[0].mode, 'idle');
  const loud = arena('listener', -5); for (let i = 0; i < 60; i++) W.step(loud, { mx: -1 }, DT);
  assert.notEqual(loud.creatures[0].mode, 'idle');
  const peb = arena('listener', -3); peb.p.face = 1; W.step(peb, { throw: true }, DT);
  for (let i = 0; i < 90; i++) W.step(peb, {}, DT);
  assert.equal(peb.bag.pebble, 2);
});
test('a Gloom keeps away from a bright lamp and closes in on a dim one', () => {
  const near = lamp => { const w = quiet(5); w.p.lamp = lamp; w.p.y = w.p.apex = w.p.refY = w.cave.rooms[7].base; w.p.x = w.cave.rooms[7].up + 2.5; w.p.y = w.cave.rooms[7].floor[Math.floor(w.p.x)];
    w.creatures = [{ id: 0, kind: 'gloom', x: w.p.x + 3, y: w.p.y - 1, room: 7, vx: 0, vy: 0, face: 1, mode: 'idle', t: 0, cool: 0, seed: 1 }];
    for (let i = 0; i < 400; i++) W.step(w, {}, DT); return Math.hypot(w.creatures[0].x - w.p.x, w.creatures[0].y - w.p.y); };
  assert.ok(near('dim') < 3); assert.ok(near('bright') > 3.5);
});
test('a thief takes a relic and a caught thief drops it', () => {
  const w = arena('thief', -3); w.carried = [{ id: 1, value: 2, x: 0, y: 0 }];
  for (let i = 0; i < 240 && w.carried.length; i++) W.step(w, {}, DT);
  assert.equal(w.carried.length, 0); assert.ok(w.creatures[0].hold);
  const c = w.creatures[0]; c.cool = 1; w.p.x = c.x; w.p.y = c.y; W.step(w, {}, DT);
  assert.equal(c.hold, null); assert.equal(w.cave.relics.filter(q => q.id === 1 && q.value === 2).length >= 1, true);
});
test('the Drag: climbing fast in the deep makes you bleed, climbing in stages does not', () => {
  const climb = rest => { const w = quiet(3), v = w.cave.vines.filter(q => q.y0 > 115 && q.y1 - q.y0 > 9)[0]; w.p.y = v.y1; w.p.x = v.x; w.p.refY = w.p.apex = w.p.y; w.p.vine = v; w.body.strain = 55; let hit = false;
    for (let t = 0; t < 40; t += DT) { W.step(w, { my: rest && w.body.strain > 60 ? 0 : -1 }, DT); hit = hit || w.events.some(e => e.t === 'drag'); } return hit; };
  assert.equal(climb(false), true); assert.equal(climb(true), false);
});
test('vital signs follow the body', () => {
  const calm = B.vitals(B.create()), b = B.create(); assert.ok(calm.sys > 110 && calm.temp > 36.9 && calm.litres === 5);
  B.hurt(b, 'chest', 60); b.blood = 50; b.warmth = 30;
  for (let i = 0; i < 600; i++) B.tick(b, DT, { cold: 0, light: 'off' }, () => 0.5);
  const v = B.vitals(b); assert.ok(v.pulse > 90 && v.sys < 90 && v.temp < 33 && v.oxygen < 98, JSON.stringify(v));
  const ids = B.moods(b).map(m => m.id); for (const k of ['pale', 'cold']) assert.ok(ids.includes(k), k);
});
test('bare hands slow a cut, a needle closes it, a bandage on a deep cut still seeps', () => {
  const b = B.create(); B.hurt(b, 'thighL', 10, { cut: 3 }); const full = B.bleeding(b);
  B.treat(b, 'press', 'thighL'); assert.ok(B.bleeding(b) < full);
  B.hurt(b, 'thighL', 1, { cut: 1 }); B.treat(b, 'bandage', 'thighL'); assert.ok(B.bleeding(b) > 0 && B.bleeding(b) < full / 3);
  B.treat(b, 'needle', 'thighL'); assert.equal(B.bleeding(b), 0);
});
test('a Quillback ignores soft steps, but a run draws poison; an antidote clears it', () => {
  const soft = arena('quill', 4); for (let i = 0; i < 60; i++) W.step(soft, { mx: 0.3 }, DT);
  assert.equal(soft.creatures[0].mode, 'idle'); assert.equal(soft.quills.length, 0);
  const run = arena('quill', 4); for (let i = 0; i < 150; i++) W.step(run, { mx: i < 30 ? 1 : 0 }, DT);
  assert.ok(run.body.venom > 20); B.treat(run.body, 'antidote'); assert.equal(run.body.venom, 0);
  const b = B.create(); B.sting(b, 'shinL', 90); for (let i = 0; i < 60 * 120; i++) B.tick(b, DT, { cold: 0, light: 'off' }, () => 0.5);
  assert.equal(b.dead, 'Quillback poison');
});
// Walks across a giant's floor. how(w, c) gives the buttons.
function meet(n, how, seconds) {
  const w = quiet(5), i = n * 3 + 2, R = w.cave.rooms[i], real = Object.assign({ id: 0, vx: 0, vy: 0, face: 1, mode: 'idle', t: 0, cool: 0, tx: 0, hold: null, seed: 1 }, w.cave.creatures.find(c => c.kind === 'giant' && c.n === n));
  w.cave.weeds = []; w.creatures = [real]; let x = Math.floor(real.x) - 5; while (!C.solid(w.cave, x, R.floor[x])) x--; w.p.x = x + 0.5; w.p.y = w.p.apex = w.p.refY = R.floor[x] - 0.01; real.tx = real.x; let hit = 0, modes = new Set();
  for (let k = 0; k < seconds * 60; k++) { well(w); const inp = how(w, real, k); if (inp.mx === 1 || inp.mx === -1) inp.jump = k % 40 === 0 && Math.abs(w.p.vx) < 0.1; W.step(w, inp, DT); modes.add(real.mode); hit += w.events.filter(e => e.t === 'hurt').length; }
  return { hit, modes, w, c: real };
}
test('each giant can be passed with its trick, and is dangerous without it', () => {
  const to = (w, c) => Math.sign(c.x - w.p.x) || 1;
  assert.deepEqual([...meet(0, (w, c) => ({ mx: to(w, c) * 0.35 }), 20).modes], ['idle'], 'tiptoe past the Mossback');
  assert.ok(meet(0, (w, c) => ({ mx: to(w, c) }), 25).hit > 0, 'running wakes the Mossback');
  assert.ok(meet(1, (w, c) => ({ mx: to(w, c) }), 25).hit > 0, 'the Keeper finds a runner');
  const lure = meet(1, (w, c, k) => { if (k === 90) w.noises.push({ x: c.x + 4, y: c.y, r: 11, t: -DT }); return {}; }, 4); assert.ok(lure.modes.has('charge') && lure.c.x > lure.w.p.x + 5 && !lure.hit, 'the Keeper goes to the noise');
  assert.deepEqual([...meet(2, (w, c, k) => (w.p.lamp = 'dim', { mx: to(w, c) }), 15).modes], ['idle'], 'the Stag ignores a dim lamp');
  assert.ok(meet(2, (w, c) => ({ mx: to(w, c) }), 25).hit > 0, 'the Stag charges a bright lamp');
  assert.deepEqual([...meet(3, (w, c) => ({ mx: c.eye > 0 || (w.t + c.id) % 5 > 2.4 ? 0 : to(w, c) }), 25).modes], ['idle'], 'freeze for the Watcher');
  assert.ok(meet(3, (w, c) => ({ mx: to(w, c) }), 25).hit > 0, 'the Watcher sees a runner');
  assert.deepEqual([...meet(4, (w, c) => ({ mx: to(w, c) }), 15).modes], ['idle'], 'a bright lamp keeps the Night Mother off');
  assert.ok(meet(4, (w, c) => (w.p.lamp = 'dim', { mx: to(w, c) }), 25).hit > 0, 'the Night Mother hunts in the dark');
});
test('sleep restores you, and moving wakes you', () => {
  const w = quiet(5); w.body.energy = 30; W.step(w, { sleep: true }, DT); assert.ok(w.body.asleep);
  for (let i = 0; i < 600; i++) W.step(w, {}, DT); assert.ok(w.body.energy > 45);
  W.step(w, { mx: 1 }, DT); assert.equal(w.body.asleep, false);
});
test('dying earns nothing', () => {
  const w = quiet(5); w.carried = [{ value: 5 }]; w.body.blood = 0.001; w.body.parts.shinL.cut = 3; W.step(w, {}, DT);
  assert.ok(w.over && !w.over.home); assert.equal(W.pay(w), 0);
});

test('the health screen numbers follow the injuries', () => {
  const b = B.create(); assert.equal(B.whole(b), 100); assert.equal(B.ache(b, 'shinL'), 0); assert.equal(B.works(b, 'shinL'), 100);
  B.hurt(b, 'shinL', 20, { broken: true }); b.rush = 0;
  const ache = B.ache(b, 'shinL'), works = B.works(b, 'shinL'); assert.ok(ache > 40 && works < 40 && B.whole(b) < 100); assert.equal(B.ache(b, 'shinR'), 0);
  B.treat(b, 'splint', 'shinL'); assert.ok(B.ache(b, 'shinL') < ache && B.works(b, 'shinL') > works);
});

// Puts the explorer on floor i, on plain ground, with nothing else about.
function stand(seed, i) { const w = quiet(seed), R = w.cave.rooms[i]; let x = R.up + 3; while (!C.solid(w.cave, x, R.floor[x]) || C.solid(w.cave, x, R.floor[x] - 1)) x++; w.p.x = x + 0.5; w.p.y = w.p.apex = w.p.refY = R.floor[x]; w.p.ground = true; return w; }
const run = (w, secs, how) => { const seen = []; for (let k = 0; k < secs * 60; k++) { W.step(w, how ? how(w, k) : {}, DT); seen.push(...w.events.map(e => e.t)); } return seen; };
test('Gardens: grabweed holds you, pulling frees you, and a pebble shuts it', () => {
  const at = () => { const w = quiet(5); const q = w.cave.weeds[0]; w.cave.weeds = [q]; w.p.x = q.x; w.p.y = w.p.apex = w.p.refY = q.y; w.p.ground = true; return [w, q]; };
  const [a] = at(); run(a, 0.1); assert.ok(a.p.snare); const x = a.p.x; run(a, 0.5); assert.ok(Math.abs(a.p.x - x) < 0.05);
  const quick = run(a, 1, (w, k) => ({ jump: k % 6 === 0 })); assert.ok(quick.includes('free') && !a.p.snare);
  const [c] = at(); const slow = run(c, 5); assert.equal(slow.filter(t => t === 'hurt').length, 2, 'it bites twice and lets go');
  const [d, q] = at(); d.p.x += 9; d.pebbles.push({ x: q.x, y: q.y - 1, vx: 0, vy: 1, hops: 0 }); run(d, 0.6); assert.ok(q.shut > 0);
});
test('Halls: the tide warns, rises, can be swum, and drains', () => {
  const w = stand(5, 4), low = w.p.y, seen = run(w, 40, w => { well(w); return { my: w.p.water ? -1 : 0, jumpHeld: true }; });
  assert.ok(seen.indexOf('omen') >= 0 && seen.indexOf('omen') < seen.indexOf('weather'));
  const d = stand(5, 4); let deep = 0, up = 0; run(d, 24, w => { d.body.warmth = 100; deep = Math.max(deep, w.weather.k); up = Math.max(up, low - w.p.y); return { my: w.p.water ? -1 : 0, jumpHeld: true }; });
  assert.ok(deep === 1 && up > 0.5 && !d.over && d.body.air > 80, 'a swimmer keeps breathing');
  const s = stand(5, 4); run(s, 24); assert.ok(s.body.air < 60 || s.over, 'standing still under it does not');
  run(w, 20, w => { well(w); return {}; }); assert.equal(W.tide(w, 4), null);
});
test('Stair: the white wind freezes you in the open and not behind rock', () => {
  const blow = hide => { const w = stand(5, 7); w.weather = { n: 2, phase: 'on', t: 6, k: 0, dir: 1 }; if (hide) w.cave.cells[Math.floor(w.p.y - 1) * C.W + Math.floor(w.p.x) - 1] = C.ROCK; else for (let k = 1; k < 4; k++) assert.ok(!C.solid(w.cave, Math.floor(w.p.x) - k, Math.floor(w.p.y - 1))); run(w, 6); return w.body.warmth; };
  assert.ok(blow(false) < 88); assert.ok(blow(true) > 96);
});
test('Orchard: running brings the glass down, soft steps do not', () => {
  const under = mx => { const w = stand(5, 10); w.cave.thorns = []; w.cave.rocks = [{ x: w.p.x + 2, y: w.p.y - 4, state: 0, t: 0, vy: 0, glass: true }]; return run(w, 0.7, () => ({ mx })).includes('chime'); };
  assert.equal(under(1), true); assert.equal(under(0.35), false);
});
test('Quiet: the Hush puts out a bright lamp, spares a dimmed one, and the lamp can be relit', () => {
  const hush = lamp => { const w = stand(5, 13); w.p.lamp = lamp; w.weather = { n: 4, phase: 'on', t: 4.5, k: 0, dir: 1 }; run(w, 5); return w; };
  const w = hush('bright'); assert.equal(W.lampLevel(w), 'off'); W.step(w, { lamp: true }, DT); assert.equal(W.lampLevel(w), 'bright');
  assert.equal(W.lampLevel(hush('dim')), 'dim');
});
test('a safe room: warm, out of reach of the weather, and Pym trades fairly', () => {
  const w = quiet(5), n = w.cave.nooks[0]; w.p.x = n.x; w.p.y = w.p.apex = w.p.refY = n.y; w.p.ground = true; w.body.warmth = 50; run(w, 2);
  assert.ok(w.body.warmth > 60); assert.equal(w.action.kind, 'trade');
  const q = { id: 900, value: 3, kind: 9 }; w.carried = [q, { id: 901, final: true, value: 10, kind: 0 }];
  assert.equal(W.buy(w, n, 'bandage'), false, 'nothing for nothing'); assert.equal(W.sell(w, n, w.carried[1]), false, 'not the old lamp');
  assert.ok(W.sell(w, n, q)); assert.equal(n.credit, 4); assert.equal(W.sell(w, n, q), false);
  const had = w.bag.bandage; assert.ok(W.buy(w, n, 'bandage')); assert.equal(w.bag.bandage, had + 1); assert.equal(n.credit, 3);
  n.stock.bandage = 0; assert.equal(W.buy(w, n, 'bandage'), false, 'sold out');
});
test('plants become bandages, and moving stops the work', () => {
  const w = quiet(5); w.bag.fibre = 3; w.bag.bandage = 0; run(w, 0.2);
  run(w, 1, (w, k) => (k ? {} : { make: 'bandage' })); assert.ok(w.p.treat); run(w, 0.2, () => ({ mx: 1 })); assert.equal(w.bag.fibre, 3);
  run(w, 4, (w, k) => (k === 30 ? { make: 'bandage' } : {})); assert.equal(w.bag.bandage, 1); assert.equal(w.bag.fibre, 1);
  run(w, 4, (w, k) => (k ? {} : { make: 'bandage' })); assert.equal(w.bag.bandage, 1, 'not enough fibre');
});
test('skills grow by doing and make you better', () => {
  const b = B.create(); b.tough = 0.75; B.hurt(b, 'shinL', 40); assert.equal(b.parts.shinL.muscle, 70);
  const climb = xp => { const w = W.create(3, {}, { climb: xp }); w.creatures = []; const v = w.cave.vines[0]; w.p.vine = v; w.p.x = v.x; w.p.y = w.p.apex = w.p.refY = v.y1; const y = w.p.y; run(w, 1, () => ({ my: -1 })); assert.ok(w.skills.climb > xp); return y - w.p.y; };
  assert.ok(climb(200) > climb(0) * 1.2);
  const w = quiet(5, {}); w.skills.heal = 11; w.bag.fibre = 2; const seen = run(w, 4, (w, k) => (k === 10 ? { make: 'bandage' } : {})); assert.ok(seen.includes('skill')); assert.equal(W.level(w.skills.heal), 1);
});

test('worlds of every shape can be walked from top to bottom and back, and harder ones pay more', () => {
  for (const shape of [-1, 1]) for (let s = 1; s <= 4; s++) {
    const w = W.create(s, {}, {}, { shape, dangers: 1 }); w.creatures = []; w.cave.rocks = []; w.cave.thorns = []; w.cave.planks.forEach(p => { p.weak = false; });
    assert.ok(walk(w, final(w), well, 500) !== null, `shape ${shape} cave ${s} down`); assert.ok(walk(w, home(w), well, 600) !== null, `shape ${shape} cave ${s} up`);
  }
  assert.equal(W.share({}), 1); assert.ok(W.share({ creatures: 1 }) > 1 && W.share({ relics: 1 }) < 1);
});
