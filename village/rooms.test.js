const test = require('node:test'), assert = require('node:assert'), { Rooms: R } = require('./rooms.js'), { Town: T } = require('./town.js'), { SIZE } = require('./land.js'), { Village, DAY, DUSK, SLEEP, BEDS } = require('./village.js');
const fresh = (f = () => {}) => { const s = T.create(3); for (const p of s.folk) p.job = 'rest'; f(s); const v = new Village(s); v.lead = { x: 0, y: 0, run: false }; return v; }, run = (v, sec, stop) => { for (let i = 0; i < sec * 30; i++) { v.step(1 / 30); if (stop && stop()) return true; } return false; }, me = v => v.body('wystan'), at = (v, k) => v.land.builds.findIndex(b => b.k === k), heard = (v, k) => v.events.filter(e => e.k === k);
const stand = (v, i) => { [me(v).x, me(v).y] = v.land.door(v.land.house(i)); };
const near = (v, k) => { const r = v.indoors, o = R.spots(r.k).find(o => o.k === k); assert(o, 'no ' + k); [r.u, r.v] = o.at; v.seat(); return o; };

test('every kind of house has a room, and one can walk from its door to everything in it', () => {
  for (const k in SIZE) { const r = R.of(k); assert(r, k); const from = [r.door, 10]; assert(!R.shut(k, ...from), k + ': the door is blocked'); const S = R.spots(k); assert(S.length > 1, k + ' is empty'); for (const o of S) { assert(!R.shut(k, ...o.at), `${k}: ${o.k} cannot be stood at`); assert(R.way(k, ...from, ...o.at), `${k}: no way to ${o.k}`); } }
});
test('a house has as many beds inside as the village counts for it', () => { for (const k in BEDS) assert(R.beds(k).length >= BEDS[k], k); });
test('walls and furniture are solid', () => { for (const k in SIZE) { const r = R.of(k); for (const [u, v] of [[-2, 30], [r.a + 1, 30], [30, r.b + 1], [r.door + 14, -1]]) assert(R.shut(k, u, v), `${k} ${u} ${v}`); for (const [u, v, a, b] of R.boxes(k)) assert(R.shut(k, u + a / 2, v + b / 2)); } });

test('at a door the one button says Enter, and Wystan goes in and comes out at the same door', () => {
  const v = fresh(), i = at(v, 'house1'); stand(v, i); assert.deepStrictEqual(v.nearest(me(v)), { k: 'door', i }); v.use(); assert.strictEqual(me(v).inside, i); assert.strictEqual(v.indoors.k, 'house1'); assert(heard(v, 'door').length);
  assert.strictEqual(v.nearest(me(v)).k, 'out'); v.use(); assert.strictEqual(me(v).inside, undefined); assert.strictEqual(v.indoors, null); const [x, y] = v.land.door(v.land.builds[i]); assert(Math.hypot(me(v).x - x, me(v).y - y) < 1.5); assert(!v.land.shut(me(v).x, me(v).y));
});
test('walking against a door opens it, and walking out through it leaves', () => {
  const v = fresh(), i = at(v, 'house1'); stand(v, i); v.lead.x = .5; v.lead.y = -.8; assert(run(v, 3, () => v.indoors), 'the door did not open'); v.lead.x = -.6; v.lead.y = .7; assert(run(v, 4, () => !v.indoors), 'he did not get out'); run(v, 1); assert(!v.indoors, 'went in again at once');
});
test('sent to a house from anywhere, he walks to its door and goes in', () => {
  for (const k of ['hall', 'house1', 'barn']) for (const [dx, dy] of [[0, 9], [-6, -3], [7, 1], [1, -8]]) { const v = fresh(), i = at(v, k), [x, y] = v.land.middle(v.land.builds[i]); [me(v).x, me(v).y] = v.land.free(x + dx, y + dy); assert(v.visit(i)); assert(run(v, 20, () => v.indoors), `${k} from ${dx}, ${dy}: ${me(v).x}, ${me(v).y}`); assert.strictEqual(v.indoors.i, i); }
});
test('the stick breaks off the walk to a house', () => { const v = fresh(), i = at(v, 'hall'); v.visit(i); run(v, .3); v.lead.x = 1; run(v, .3); v.lead.x = 0; run(v, 8); assert(!v.indoors); });
test('beside any wall of a house the button says Enter, and pressing it brings him in', () => {
  const v = fresh(); v.people = [me(v)]; for (const k of ['hall', 'house1', 'barn']) { const i = at(v, k), b = v.land.builds[i], [mx, my] = v.land.middle(b); for (let a = 0; a < 6.28; a += .5) { let r = 0; while (v.land.inside(b, mx + Math.cos(a) * r, my + Math.sin(a) * r, .5)) r += .1; const x = mx + Math.cos(a) * r, y = my + Math.sin(a) * r; if (v.land.shut(x, y)) continue; [me(v).x, me(v).y] = [x, y]; assert.deepStrictEqual(v.nearest(me(v)), { k: 'door', i }, `${k} ${a}`); assert(v.use()); assert(run(v, 20, () => v.indoors), `${k} ${a} did not get in`); v.leave(); } }
});
test('a tap on a house of the county finds it', () => { const v = fresh(), n = v.land.homes.findIndex(h => h.id === 'fenwick'), [x, y] = v.land.middle(v.land.homes[n]); assert.strictEqual(v.homeAt(x, y - .5), 1000 + n); assert.strictEqual(v.homeAt(0, 6), -1); });
test('pushing straight down at the door is enough to get out', () => { const v = fresh(); for (const k of ['hall', 'house1', 'barn']) for (const du of [-6, 0, 6]) { v.enterHouse(at(v, k)); v.indoors.u += du; v.lead.y = 1; assert(run(v, 2, () => !v.indoors), k + du); v.lead.y = 0; } });
test('inside he walks about and never through walls or furniture', () => {
  const v = fresh(); for (const k of ['hall', 'house1', 'barn']) { v.enterHouse(at(v, k)); for (let n = 0; n < 40; n++) { const a = n * 2.4; v.lead.x = Math.cos(a); v.lead.y = Math.sin(a); if (v.lead.y > .3) v.lead.y = .3; for (let i = 0; i < 20; i++) { v.step(1 / 30); if (!v.indoors) { v.enterHouse(at(v, k)); continue; } assert(!R.shut(k, v.indoors.u, v.indoors.v)); } } v.lead.x = v.lead.y = 0; v.leave(); }
});
test('a tap inside sends him round the furniture', () => { const v = fresh(); v.enterHouse(at(v, 'hall')); const o = R.spots('hall').find(o => o.k === 'warm'), [x, y] = v.where(...o.at); v.stroll(x, y); run(v, 12, () => Math.hypot(v.indoors.u - o.at[0], v.indoors.v - o.at[1]) < 6); assert(Math.hypot(v.indoors.u - o.at[0], v.indoors.v - o.at[1]) < 6); });
test('a house without a roof can be entered and mended; one half built or held by the enemy stays shut', () => {
  const v = fresh(), i = at(v, 'house2'); assert(v.land.builds[i].broken); assert(v.enterHouse(i)); assert.strictEqual(v.asleep().length, 0); for (const o of R.spots('house2')) { if (!o.at) continue; [v.indoors.u, v.indoors.v] = o.at; const q = v.at(); assert(!q || !['bed', 'warm'].includes(q.k), 'no bed or fire under an open roof'); } v.s.wood = 9; v.indoors.u = 45; v.indoors.v = 40; if (v.at()?.k === 'mend') { v.use(); assert(!v.indoors); assert.strictEqual(me(v).task.k, 'b'); } else assert.fail('no way to mend it from inside: ' + JSON.stringify(v.at())); v.land.builds[i].done = .5; v.land.builds[i].broken = 0; v.leave(); v.events = []; assert.strictEqual(v.enterHouse(i), false); assert(heard(v, 'no').length);
  const homes = v.land.homes, foe = homes.findIndex(h => (v.s.men[h.id] || []).length), free = homes.findIndex(h => h.id === 'fenwick'); assert(foe >= 0 && free >= 0); assert.strictEqual(v.enterHouse(1000 + foe), false); assert.strictEqual(v.enterHouse(1000 + free), true); assert.strictEqual(v.land.house(me(v).inside).id, 'fenwick'); v.leave(); assert(!v.land.shut(me(v).x, me(v).y));
});
test('a chest is searched once and gives something once, also after loading', () => {
  const v = fresh(); v.enterHouse(at(v, 'house1')); near(v, 'search'); const n = () => v.s.food + v.s.wood + v.s.work, a = n(); v.use(); assert(n() > a); const b = n(); v.use(); assert.strictEqual(n(), b); const s = T.load(T.save(v.s)); assert.deepStrictEqual(s.looked, v.s.looked);
  const w = new Village(s); w.lead = { x: 0, y: 0 }; w.enterHouse(at(w, 'house1')); near(w, 'search'); w.use(); assert.strictEqual(s.food + s.wood + s.work, b);
});
test('he sleeps in a bed until morning and wakes in the same room', () => {
  const v = fresh(); v.enterHouse(at(v, 'hall')); near(v, 'bed'); assert.strictEqual(v.use().k, 'bed'); assert(v.lie()); v.lead = null; run(v, DAY + DUSK + SLEEP + 1, () => heard(v, 'dawn').length); assert(heard(v, 'dawn').length); assert(v.indoors, 'woke outside'); assert.strictEqual(me(v).inside, at(v, 'hall')); v.lead = { x: 0, y: 0 }; v.rise(); assert.strictEqual(v.indoors.abed, undefined); assert(!R.shut('hall', v.indoors.u, v.indoors.v));
});
test('at night the others lie in the beds, each in one of their own', () => { const v = fresh(); run(v, DAY + DUSK + 12); v.enterHouse(at(v, 'hall')); const L = v.asleep(); assert(L.length >= 1); assert.strictEqual(new Set(L.map(q => q.n)).size, L.length); });
test('orders bring him out, and a save made inside begins at the door', () => {
  const v = fresh(), i = at(v, 'hall'); v.enterHouse(i); v.keep(); const [x, y] = v.s.valley.people.wystan; assert(!v.land.shut(x, y)); v.lead = null; v.step(1 / 30); assert(!v.indoors); assert.strictEqual(me(v).inside, undefined);
});
test('at the anvil wood turns into iron', () => { const v = fresh(s => { s.wood = 2; }); v.land.builds.push({ k: 'workshop', x: -4, y: 20, done: 1 }); v.enterHouse(v.land.builds.length - 1); near(v, 'forge'); v.use(); assert.strictEqual(v.s.wood, 1); run(v, 30, () => v.s.work > 0); assert(v.s.work > 0); });
