/* node sim.test.js : checks the house and the rules, then lets a bot play whole games. */
const Sim = require('./sim.js'), assert = require('assert');
const DT = 1 / 30, idle = {};
let n = 0; const test = (name, f) => { f(); n++; console.log('ok  ' + name); };
const run = (s, inp, sec, stop) => { const all = []; for (let t = 0; t < sec; t += DT) { const e = Sim.step(s, typeof inp === 'function' ? inp(s) : inp, DT); all.push(...e); if (stop && stop(s, e)) break; } return all; };
const has = (ev, t) => ev.some(e => e.t === t);
const hideIn = (s, id) => { const q = Sim.SPOTS[id]; s.looked[id] = 1; s.p.x = q.sx; s.p.z = q.sz; s.kids.forEach(k => { if (k.spot === id) k.spot = (id + 1) % Sim.SPOTS.length; }); Sim.step(s, { act: true }, DT); assert.equal(s.p.hidden, id, 'could not hide ' + q.name); };
const sendTo = (s, id) => { s.it.mode = 'seek'; s.it.spot = -1; s.it.queue = [id]; s.it.roundT = 0; const q = Sim.SPOTS[id]; s.it.x = q.sx; s.it.z = q.sz; };

test('the plan is a full rectangle', () => { assert.equal(Sim.PLAN.length, Sim.D); Sim.PLAN.forEach(r => assert.equal(r.length, Sim.W)); });
test('no furniture overlaps a wall, a doorway or other furniture', () => {
  const P = Sim.PIECES;
  P.forEach((a, i) => {
    for (const w of Sim.WALLS) assert(!(a.x < w[2] - .01 && a.x + a.w > w[0] + .01 && a.z < w[3] - .01 && a.z + a.d > w[1] + .01), a.kind + ' at ' + a.x + ',' + a.z + ' is in a wall');
    for (const b of P.slice(i + 1)) assert(!(a.x < b.x + b.w - .01 && a.x + a.w > b.x + .01 && a.z < b.z + b.d - .01 && a.z + a.d > b.z + .01), a.kind + ' and ' + b.kind + ' overlap at ' + a.x + ',' + a.z);
  });
  for (const [k, x, z, l] of Sim.DOORS) for (let i = 0; i < l; i++) { const cx = k === 'h' ? x + i + .5 : x, cz = k === 'h' ? z : z + i + .5; assert(Sim.isFree(cx, cz, .28), 'blocked doorway ' + [k, x, z]); }
});
test('every hiding place can be reached from the clock and stood in front of', () => {
  assert(Sim.isFree(Sim.START.x, Sim.START.z, .28) && Sim.isFree(Sim.COUNT_AT.x, Sim.COUNT_AT.z, .28));
  for (const q of Sim.SPOTS) { assert(Sim.isFree(q.sx, q.sz, .28), 'no room in front: ' + q.name + ' ' + q.room); const p = Sim.findPath(Sim.COUNT_AT.x, Sim.COUNT_AT.z, q.sx, q.sz); assert(p && p.length, 'no way to ' + q.name); }
});
test('five children, five different rooms, never the same twice for a new seed', () => {
  const s = Sim.create({ seed: 4 }), r = new Set(s.kids.map(k => Sim.SPOTS[k.spot].room));
  assert.equal(r.size, 5); assert.notDeepEqual(s.kids.map(k => k.spot), Sim.create({ seed: 5 }).kids.map(k => k.spot));
});
test('it counts to 20 and then comes looking', () => { const s = Sim.create({ seed: 1 }), e = run(s, idle, 22, (s, e) => has(e, 'seek')); assert.equal(e.filter(x => x.t === 'number').length, 20); assert.equal(s.it.mode, 'seek'); });
test('standing in the open by the clock gets you caught', () => { const s = Sim.create({ seed: 1 }), e = run(s, idle, 40, (s, e) => has(e, 'caught')); assert(has(e, 'spotted') && has(e, 'caught')); assert.equal(s.matches, 2); });
test('a fresh hiding place is safe if you hold your breath', () => { for (const q of Sim.SPOTS) { const s = Sim.create({ seed: 2 }); hideIn(s, q.id); sendTo(s, q.id); const e = run(s, s => ({ hold: s.it.mode === 'check' }), 4.5); assert(has(e, 'check') && !has(e, 'caught'), q.name); } });
test('breathing while it listens gives you away', () => { const s = Sim.create({ seed: 2 }); hideIn(s, 3); sendTo(s, 3); assert(has(run(s, idle, 4), 'caught')); });
test('holding your breath too long makes you gasp', () => { const s = Sim.create({ seed: 2 }); hideIn(s, 3); s.it.x = 23; s.it.z = 19; assert(has(run(s, { hold: true }, 7), 'gasp')); });
test('it opens a place you used in an earlier round, breath or no breath', () => { const s = Sim.create({ seed: 2 }); hideIn(s, 3); s.used[3] = 1; sendTo(s, 3); assert(has(run(s, s => ({ hold: s.it.mode === 'check' }), 4), 'caught')); });
test('a place becomes known when the round ends', () => { const s = Sim.create({ seed: 2 }); hideIn(s, 6); s.it.mode = 'return'; s.it.path = []; run(s, idle, .2); assert(s.used[6]); });
test('sneaking is silent, running is not', () => {
  for (const [inp, heard] of [[{ mx: 1, mz: 0, sneak: true }, false], [{ mx: 1, mz: 0, run: true }, true]]) { const s = Sim.create({ seed: 3 }); s.p.x = 2; s.p.z = 7; s.it.x = 8.5; s.it.z = 9; Object.assign(s.it, { mode: 'check', spot: 0, certain: false, t: -9 }); assert.equal(has(run(s, inp, 1.5), 'heard'), heard); }
});
test('one press gets you out, and out only', () => { const s = Sim.create({ seed: 2 }); hideIn(s, 3); Sim.step(s, { act: true }, DT); assert.equal(s.p.hidden, -1); });
test('it cannot see through walls', () => assert(!Sim.canSee({ x: 5, z: 3 }, { x: 8.5, z: 5 })));
test('touching the clock only counts when all five are found', () => {
  const s = Sim.create({ seed: 3 }); s.p.x = 11.05; s.p.z = 11; run(s, idle, .2); assert.equal(s.phase, 'play');
  s.final = true; run(s, idle, .1); assert.equal(s.phase, 'won');
});
test('three catches end the game', () => { const s = Sim.create({ seed: 1 }); run(s, idle, 200, s => s.phase === 'over'); assert.equal(s.phase, 'over'); });

// ---------- a bot that plays fairly well: searches while it counts, hides when it seeks ----------
function bot(s, m) {
  const p = s.p, it = s.it, inp = { mx: 0, mz: 0 };
  const d = Math.hypot(p.x - it.x, p.z - it.z);
  const go = (x, z, fast) => {
    if (!m.path || m.tx !== x || m.tz !== z || (m.age += DT) > 1) { m.path = Sim.findPath(p.x, p.z, x, z); m.tx = x; m.tz = z; m.age = 0; }
    const probe = { x: p.x, z: p.z }, end = Sim.follow(probe, m.path, .05);
    if (!end) { const l = Math.hypot(probe.x - p.x, probe.z - p.z) || 1; inp.mx = (probe.x - p.x) / l; inp.mz = (probe.z - p.z) / l; }
    inp.run = fast; inp.sneak = !fast && it.mode !== 'count' && d < 6; return end;
  };
  inp.candle = p.candle !== (it.mode === 'count');
  if (p.hidden >= 0) {
    inp.hold = it.mode === 'check' && it.spot === p.hidden;
    if ((it.mode === 'count' && it.t < 3) || (s.final && it.mode !== 'chase' && (d > 6 || p.still > 25))) inp.act = !(m.k = !m.k);
    return inp;
  }
  const danger = it.mode === 'chase' || (it.mode !== 'count' && d < 12) || (it.mode === 'count' && it.t > it.to - 5);
  const unseen = it.mode !== 'chase' || it.lost > 1;
  if (s.final) {
    const mine = Math.hypot(p.x - 10.6, p.z - 10.5), its = Math.hypot(it.x - 10.6, it.z - 10.5);
    if (mine < its - 1.5 || (it.mode === 'chase' && mine < 5)) { go(11.05, 10.5, mine < 7 || it.mode === 'chase'); return inp; }
  }
  if (danger) {
    const best = Sim.SPOTS.filter(q => !s.used[q.id]).map(q => [Math.hypot(q.sx - p.x, q.sz - p.z) - .6 * Math.min(8, Math.hypot(q.sx - it.x, q.sz - it.z)), q]).sort((a, b) => a[0] - b[0])[0];
    if (best) { const q = best[1]; if (go(q.sx, q.sz, it.mode === 'chase' || it.mode === 'count') && unseen) inp.act = !(m.k = !m.k); return inp; }
  }
  const kid = s.kids.filter(k => !k.found).map(k => Sim.SPOTS[k.spot]).sort((a, b) => Math.hypot(a.sx - p.x, a.sz - p.z) - Math.hypot(b.sx - p.x, b.sz - p.z))[0];
  if (kid && go(kid.sx, kid.sz, it.mode === 'count')) inp.act = !(m.k = !m.k);
  return inp;
}
const playNight = night => {
  let won = 0, time = 0, caught = 0, found = 0; const N = 30;
  for (let seed = 1; seed <= N; seed++) {
    const s = Sim.create({ seed, night }), m = {};
    for (let t = 0; t < 480 && (s.phase === 'play' || s.phase === 'caught'); t += DT) { Sim.step(s, bot(s, m), DT); assert(isFinite(s.p.x) && isFinite(s.it.x)); }
    found += s.found; won += s.phase === 'won'; caught += 3 - s.matches; time += s.time;
  }
  console.log(`    night ${night}: won ${won}/${N}, caught ${(caught / N).toFixed(1)} times, ${(found / N).toFixed(1)} found, ${(time / N / 60).toFixed(1)} min`);
  return won / N;
};
test('sitting still on the last run gives you away', () => { const s = Sim.create({ seed: 2 }); hideIn(s, 3); s.final = true; s.it.mode = 'seek'; s.it.x = 23; s.it.z = 19; assert(has(run(s, s => ({ hold: s.it.mode === 'check' }), 60, (s, e) => has(e, 'caught')), 'caught')); });
// `node sim.test.js 1` or `node sim.test.js 5` plays just that night, so they can run side by side
const nights = process.argv[2] ? [+process.argv[2]] : [1, 5];
test('a careful bot can win', () => { for (const n of nights) { const w = playNight(n); if (n === 1) assert(w > .4, 'too hard: ' + w); } });
console.log(n + ' checks passed');
