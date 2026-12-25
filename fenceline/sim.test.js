const test = require('node:test'), assert = require('node:assert/strict'), S = require('./sim.js'), M = require('./map.js');
const run = (s, secs, input, each) => { for (let t = 0; t < secs; t += 0.05) { s.events.length = 0; S.step(s, input || {}, 0.05); if (each) each(s); } return s; };
const fresh = seed => { const s = S.create(seed || 5); s.foes = []; return s; };
const gates = S.WALLS.map((w, i) => w.gate ? i : -1).filter(i => i >= 0);
const shutAll = s => { for (const g of gates) s.open[g] = false; return s; };
const put = (s, x, z, kind) => { const f = S.spawn(s, kind || 'walker', 0); Object.assign(f, { x, z, alert: 99, hunt: true, pace: 1 }); return f; };

test('everything that can be searched or used is reachable on foot', () => {
  const s = fresh(), f = S.field(s), reach = (x, z) => { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const c = S.idx(x + a, z + b); if (c >= 0 && f[c] < 1 << 28 && S.free(x + a, z + b)) return [x + a, z + b]; } };
  for (const p of M.props.filter(p => p.loot || p.use)) {
    let ok = false; for (let a = 0; a < 6.28 && !ok; a += 0.1) for (let r = 0.5; r < 8 && !ok; r += 0.3) { s.p.x = p.x + Math.sin(a) * r; s.p.z = p.z + Math.cos(a) * r; if (!S.free(s.p.x, s.p.z) || f[S.idx(s.p.x, s.p.z)] >= 1 << 28) continue; const o = S.option(s); ok = !!o && (p.loot ? o.id === p.id : o.kind === p.use || (p.use === 'rain' && o.kind === 'rain')); }
    assert.ok(ok, p.type + ' at ' + p.x + ',' + p.z);
  }
  for (const [x, z] of M.DROPS) assert.ok(reach(x, z), 'drop ' + x + ',' + z);
});
test('a closed fence keeps them out until they break it', () => {
  const s = shutAll(fresh()); s.p.x = 0; s.p.z = 0; put(s, -25, 0); let broke = 0, inside = false;
  run(s, 90, {}, () => { broke += s.events.filter(e => e.type === 'break').length; if (!broke && s.foes.some(f => M.inBase(f.x, f.z, -0.6))) inside = true; });
  assert.equal(inside, false); assert.equal(broke, 1); assert.ok(s.p.hp < 100);
});
test('they use an open gate instead of breaking the fence', () => {
  const s = fresh(); s.p.x = 5; s.p.z = -10; put(s, 5, -32); let thud = 0; run(s, 25, {}, () => { thud += s.events.filter(e => e.type === 'thud' || e.type === 'break').length; });
  assert.equal(thud, 0); assert.ok(s.p.hp < 100);
});
test('shooting kills, uses rounds, makes noise; reloading refills', () => {
  const s = fresh(); const f = put(s, 1.5, 5); f.alert = 0; f.hunt = false; f.wait = 99; run(s, 1.5, { fire: true }); assert.equal(s.kills, 1); assert.ok(s.mags.rifle < 30);
  const left = s.mags.rifle, bag = s.bag.ammo; S.reload(s); run(s, 2.2); assert.equal(s.mags.rifle, 30); assert.equal(s.bag.ammo, bag - (30 - left));
});
test('shove pushes back and stuns', () => { const s = fresh(), f = put(s, s.p.x + 0.9, s.p.z); S.shove(s); assert.ok(Math.hypot(f.x - s.p.x, f.z - s.p.z) > 1.8); assert.ok(f.stun > 0.5); });
test('sneaking past works where running does not', () => {
  const go = input => { const s = fresh(3); s.p.x = 24; s.p.z = 0; const f = put(s, 28.5, 8); Object.assign(f, { alert: 0, hunt: false, wait: 99, dir: 0 }); let seen = false; run(s, 3.5, Object.assign({ mx: 0, mz: 1 }, input), () => { seen = seen || f.alert > 0; }); return seen; };
  assert.equal(go({ sneak: true }), false); assert.equal(go({ run: true }), true);
});
test('searching gives loot once, then again after some days', () => {
  const s = fresh(), shed = M.props.find(p => p.type === 'shed'), d = S.doorOf(shed); s.p.x = d.x; s.p.z = d.z; const before = s.bag.plank; assert.equal(S.act(s), 'search'); run(s, 1.5); assert.ok(s.bag.plank >= before + 3);
  assert.notEqual((S.option(s) || {}).id, shed.id); s.day += 4; assert.equal(S.option(s).id, shed.id);
});
test('planks repair the fence, and never on top of someone', () => {
  const s = shutAll(fresh()), n = S.WALLS.findIndex(w => w.axis === 'z' && w.x > 0 && w.z === 2), w = S.WALLS[n]; s.walls[n] = 0; s.p.x = w.x; s.p.z = w.z; const planks = s.bag.plank; S.act(s); assert.equal(s.walls[n], 0); assert.equal(s.bag.plank, planks);
  s.p.x = w.x - 1; S.act(s); assert.equal(s.walls[n], 50); assert.equal(s.bag.plank, planks - 1);
});
test('the tower is safe until it falls', () => {
  const s = fresh(); s.p.x = 7.6; s.p.z = -15.6; assert.equal(S.act(s), 'up'); s.tower = 60; put(s, 6, -10); put(s, 6, -9, 'brute'); let safe = true; run(s, 40, {}, () => { if (s.p.up && s.p.hp < 99) safe = false; }); assert.ok(safe); assert.equal(s.p.up, false); assert.ok(s.p.hp < 100);
});
test('night brings a group that grows, and dawn ends it', () => {
  const s = fresh(); s.hour = 19.9; let most = 0; run(s, 100, {}, () => { s.p.hp = 100; most = Math.max(most, s.foes.filter(f => f.hunt).length); }); assert.ok(most >= S.hordeSize(1) - 1); assert.ok(S.hordeSize(9) > S.hordeSize(2)); run(s, 160, {}, () => { s.p.hp = 100; }); assert.ok(!s.over); assert.ok(!s.foes.some(f => f.hunt)); assert.equal(s.day, 2);
});
test('sleeping restores and an attack wakes you', () => {
  const s = shutAll(fresh()); s.p.x = -2.4; s.p.z = 12.4; s.p.sleep = 20; assert.equal(S.act(s), 'bed'); run(s, 60); assert.ok(s.p.sleep > 45 && s.sleeping); put(s, 5, 24); run(s, 12); assert.equal(s.sleeping, false);
});
test('without food and water you die', () => { const s = fresh(); s.foes = []; s.p.food = s.p.water = 1; let why = ''; run(s, 300, {}, () => { s.foes = []; for (const e of s.events) if (e.type === 'dead') why = e.why; }); assert.ok(s.over); assert.match(why, /thirst/); });
test('a save carries on exactly, and a broken one is refused', () => {
  const a = S.create(9); run(a, 40, { mx: 1, mz: 0.2 }); const b = S.load(S.save(a)); a.fieldT = b.fieldT = 0; a.search = b.search = null; run(a, 20, { fire: true }); run(b, 20, { fire: true }); assert.equal(S.save(a), S.save(b));
  for (const bad of ['', 'x', '{}', 'null', '{"v":1}', S.save(a).replace(/"x":-?[\d.]+/, '"x":null'), S.save(a).replace('"rifle"', '"spoon"')]) assert.equal(S.load(bad), null, bad.slice(0, 20));
});
test('ten days of random play never breaks a number or leaves the map', () => {
  for (const seed of [1, 2, 3]) { let s = S.create(seed); const r = M.rng(seed); let input = {};
    for (let i = 0; i < 6000 * 10; i++) { if (i % 20 === 0) { input = { mx: r() * 2 - 1, mz: r() * 2 - 1, run: r() < 0.3, sneak: r() < 0.2, fire: r() < 0.3 }; const k = r(); if (k < 0.3) S.act(s); else if (k < 0.4) S.shove(s); else if (k < 0.5) S.reload(s); else if (k < 0.55) S.cycle(s); S.use(s, ['food', 'water', 'medkit'][Math.floor(r() * 3)]); }
      s.p.hp = 100; s.events.length = 0; S.step(s, input, 0.1); if (i % 500 === 0) { assert.ok(!s.over); for (const o of [s.p, ...s.foes]) assert.ok(Math.abs(o.x) <= 60 && Math.abs(o.z) <= 60 && Number.isFinite(o.hp) && Number.isFinite(o.dir)); for (const k in s.bag) assert.ok(s.bag[k] >= 0 && Number.isInteger(s.bag[k]), k); assert.ok(s.foes.length < 100); } }
    assert.ok(s.day >= 10); }
});
