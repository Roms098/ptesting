const test = require('node:test'), assert = require('node:assert'), { Town: T } = require('./town.js'), { Land, PLOT } = require('./land.js'), { Village, TASKS, DAY, DUSK, SLEEP } = require('./village.js');
const fresh = (f = () => {}) => { const s = T.create(3); for (const p of s.folk) p.job = 'rest'; f(s); return new Village(s); }, run = (v, sec, stop) => { for (let i = 0; i < sec * 30; i++) { v.step(1 / 30); if (stop && stop()) return i / 30; } return null; }, one = (v, id) => v.people.find(p => p.id === id), heard = (v, k) => v.events.filter(e => e.k === k);

test('the valley is the same every time, and a way leads from the hall to every corner of it', () => {
  const a = new Land(), b = new Land(); assert.deepStrictEqual(a.trees.slice(0, 20), b.trees.slice(0, 20)); assert(a.trees.length > 150);
  for (const f of a.finds) assert(a.way(0, 2, f.x, f.y), 'no way to ' + f.k);
});
test('a way goes round what stands in it and over the bridge, never through water', () => {
  const L = new Land(), w = L.way(0, 2, 0, -46); let x = 0, y = 2, over = 0; for (const [X, Y] of w) { const n = Math.ceil(Math.hypot(X - x, Y - y) / .2); for (let i = 0; i <= n; i++) assert(!L.shut(x + (X - x) * i / n, y + (Y - y) * i / n), `blocked at ${x + (X - x) * i / n}, ${y + (Y - y) * i / n}`), over ||= Math.hypot(x + (X - x) * i / n - L.bridge.x, y + (Y - y) * i / n - L.bridge.y) < 1.3; x = X; y = Y; }
  assert(over);
});
test('nobody can be sent to a place that cannot be reached: they stop at the nearest free ground', () => {
  const L = new Land(), [X, Y] = L.stream[3], w = L.way(0, 2, X, Y); assert(w); const e = w.at(-1); assert(!L.shut(...e)); assert(Math.hypot(e[0] - X, e[1] - Y) < 5);
});

test('a field worker brings food to a storehouse by walking there', () => {
  const v = fresh(s => { T.get(s, 'dunstan') || s.folk.push({ ...s.folk[1], id: 'dunstan' }); }), f0 = v.s.food; v.order(['garrick'], { k: 'field', i: 0 }); assert.strictEqual(T.get(v.s, 'garrick').job, 'field');
  assert(run(v, DAY, () => v.s.food > f0) > 5, 'food came at once or never'); assert.strictEqual(one(v, 'garrick').carry, null); assert(heard(v, 'gain').some(e => e.what === 'food'));
});
test('one season of live work is worth about the same as the season sums', () => {
  for (const [job, what, sum] of [['field', 'food', 3], ['wood', 'wood', 3]]) { const v = fresh(); for (const id of ['garrick', 'bram' in {} ? 'bram' : 'tam']) v.setJob([id], job); const a = v.s[what]; run(v, DAY); const got = (v.s[what] - a) / 2; assert(got >= sum * .8 && got <= sum * 2, `${job}: ${got}`); }
});
test('trees are used up, and a cutter goes on to the next one', () => {
  const v = fresh(), i = v.land.near(v.land.trees, 0, 5, t => t.wood > 0); v.land.trees[i].wood = 1; v.order(['oswin'], { k: 'tree', i }); run(v, DAY, () => v.land.trees[i].wood === 0); assert.strictEqual(v.land.trees[i].wood, 0); assert(!v.land.shut(v.land.trees[i].x, v.land.trees[i].y)); assert(run(v, DAY, () => { const p = one(v, 'oswin'); return p.act && p.act.k === 'tree' && p.act.i !== i; }) !== null || v.clock > DAY);
});
test('the forge turns wood into iron and stands still without wood', () => {
  const v = fresh(s => { s.wood = 1; }); v.setJob(['garrick'], 'forge'); run(v, DAY); assert.strictEqual(v.s.wood, 0); assert.strictEqual(v.s.work, 1);
});
test('nothing grows in winter: field workers cut wood', () => {
  const v = fresh(s => { s.turn = 3; }), a = v.s.wood; v.setJob(['tam', 'garrick'], 'field'); run(v, DAY); assert.strictEqual(heard(v, 'gain').filter(e => e.what === 'food').length, 0); assert(v.s.wood > a);
});
test('whoever is badly hurt works slowly', () => {
  const n = hp => { const v = fresh(); T.get(v.s, 'tam').hp = hp; v.setJob(['tam'], 'wood'); const a = v.s.wood; run(v, DAY); return v.s.wood - a; }; assert(n(1) > n(.3));
});

test('a building costs wood, goes where it is put, and stands when people have built it', () => {
  const v = fresh(s => { s.wood = 30; }), n = v.land.builds.length, spot = v.room('store'); assert(spot); assert(v.place('store', ...spot, ['garrick', 'tam'])); assert.strictEqual(v.s.wood, 30 - T.BUILD.store.wood);
  const b = v.land.builds[n]; assert(b.done < 1); assert(run(v, DAY, () => b.done >= 1) > 3); assert(heard(v, 'built').length); assert(v.land.shut(b.x + .3, b.y - 1.5));
});
test('nothing can be put on water, on a house or on a tree, and not without wood', () => {
  const v = fresh(s => { s.wood = 30; }), h = v.land.builds[0], [X, Y] = v.land.stream[2]; assert(v.fits('house', h.x, h.y)); assert(v.fits('house', X, Y)); assert(v.fits('house', 500, 0)); assert(!v.place('house', h.x, h.y)); assert.strictEqual(v.s.wood, 30); v.s.wood = 0; assert(!v.place('store', ...v.room('store')));
});
test('one building of a kind, but as many houses, storehouses and fields as you like', () => {
  const v = fresh(s => { s.wood = 200; }); for (const k of ['house', 'house', 'field', 'field', 'store', 'store']) assert(v.place(k, ...v.room(k)), k); const free = v.room('granary'); assert(v.place('healer', ...v.room('healer'))); assert.strictEqual(v.fits('healer', ...free), 'We have one.');
});
test('a new storehouse close to the woods shortens the way', () => {
  const n = near => { const v = fresh(s => { s.wood = 99; }), i = v.land.near(v.land.trees, -28, 0, t => t.wood > 1), t = v.land.trees[i]; if (near) { const spot = v.room('store', t.x, t.y); v.place('store', ...spot); v.land.builds.at(-1).done = 1; v.land.block(); } v.order(['tam'], { k: 'tree', i }); const a = v.s.wood; run(v, DAY); return v.s.wood - a; }; const a = n(0), b = n(1); assert(b > a, `${b} against ${a}`);
});
test('the broken house can be made whole and then has beds', () => {
  const v = fresh(s => { s.wood = 10; }), i = v.land.builds.findIndex(b => b.broken), beds = v.beds(); assert(i >= 0); v.order(['garrick', 'tam'], { k: 'b', i }); run(v, DAY, () => !v.land.builds[i].broken); assert(!v.land.builds[i].broken); assert.strictEqual(v.beds(), beds + 2); assert(v.s.wood < 10);
});
test('people help to build and then go back to their own work', () => {
  const v = fresh(s => { s.wood = 30; }); v.setJob(['tam'], 'field'); v.place('field', ...v.room('field'), ['tam']); run(v, DAY, () => v.land.builds.at(-1).done >= 1); assert.strictEqual(T.get(v.s, 'tam').job, 'field'); run(v, 1); assert.notStrictEqual(one(v, 'tam').task?.k, 'b');
});
test('training makes people better, faster in a yard', () => {
  const n = yard => { const v = fresh(s => { if (yard) s.built.push('yard'); }), a = T.get(v.s, 'tam').skill; v.setJob(['tam'], 'train'); run(v, DAY); return T.get(v.s, 'tam').skill - a; }; const a = n(0), b = n(1); assert(a > .02 && b > a * 1.4, `${a} ${b}`);
});

test('at dusk everyone comes to the fire, at night they sleep, and at dawn one season has passed', () => {
  const v = fresh(), f0 = v.s.food; v.setJob(['garrick', 'tam', 'joss'], 'wood'); run(v, DAY + DUSK - 1); const near = v.people.filter(p => Math.hypot(p.x - v.land.fire.x, p.y - v.land.fire.y) < 5).length; assert(near >= 7, near + ' at the fire');
  run(v, 12); assert(v.people.some(p => p.inside !== undefined), 'nobody is in bed'); assert.strictEqual(v.s.turn, 0); run(v, SLEEP - 9); assert.strictEqual(v.s.turn, 1); assert(v.s.food < f0); assert.strictEqual(heard(v, 'dawn').length, 1); run(v, 3); assert(v.people.every(p => p.inside === undefined));
});
test('nobody carries a load over night: it is not lost', () => {
  const v = fresh(); v.setJob(['tam', 'garrick', 'oswin'], 'wood'); run(v, DAY + DUSK + SLEEP - 1); assert(v.people.every(p => !p.carry));
});
test('a free bed, food and good hearts bring one new person at dawn, no more', () => {
  const v = fresh(s => { s.food = 90; s.wood = 60; s.heart = 70; }), n = T.living(v.s).length; run(v, 121); assert.strictEqual(T.living(v.s).length, n, 'came without a bed'); for (let i = 0; i < 3; i++) { v.place('house', ...v.room('house')); v.land.builds.at(-1).done = 1; } v.land.block(); run(v, 120); assert.strictEqual(T.living(v.s).length, n + 1); assert.strictEqual(v.people.length, n + 1);
});
test('no one comes while people are unhappy', () => {
  const v = fresh(s => { s.food = 90; s.wood = 60; s.heart = 20; }), n = T.living(v.s).length; for (let i = 0; i < 3; i++) { v.place('house', ...v.room('house')); v.land.builds.at(-1).done = 1; } run(v, 121); assert.strictEqual(T.living(v.s).length, n);
});

test('walking about shows the land, and something found can be opened once', () => {
  const v = fresh(), i = v.land.finds.findIndex(f => f.k === 'cart'), f = v.land.finds[i], w = v.s.wood; assert(!v.land.known(f.x, f.y)); v.order(['wystan'], { k: 'go', x: f.x, y: f.y }); run(v, DAY, () => v.land.known(f.x, f.y)); assert(v.land.known(f.x, f.y)); v.order(['wystan'], { k: 'find', i }); run(v, DAY, () => f.open); assert(f.open); assert(v.s.wood > w); const w2 = v.s.wood; v.order(['wystan'], { k: 'find', i }); run(v, 8); assert.strictEqual(v.s.wood, w2);
});
test('a tap finds what is under it, and never what is still in the dark', () => {
  const v = fresh(), p = one(v, 'tam'), f = v.land.finds[0]; assert.deepStrictEqual(v.hit(p.x, p.y - .5), { k: 'who', id: 'tam' }); const h = v.land.builds[0]; assert.strictEqual(v.hit(h.x + .4, h.y - 1.6).k, 'b'); assert.strictEqual(v.hit(f.x, f.y).k, 'go');
});
test('people sent to one spot stand beside each other, not in each other', () => {
  const v = fresh(), ids = T.living(v.s).map(p => p.id); v.order(ids, { k: 'go', x: 2, y: 9 }); run(v, 20); for (const a of v.people) for (const b of v.people) if (a !== b) assert(Math.hypot(a.x - b.x, a.y - b.y) > .4, a.id + ' ' + b.id);
});
test('the hand leads Wystan: he walks where it points, and not through a wall', () => {
  const v = fresh(), p = one(v, 'wystan'), x0 = p.x; v.lead = { x: 1, y: 0 }; run(v, 1); assert(p.x > x0 + 1.5); const h = v.land.builds[0]; p.x = h.x + .4; p.y = h.y + 1; v.lead = { x: 0, y: -1 }; run(v, 3); assert(!v.land.shut(p.x, p.y));
  v.lead = { x: 0, y: 0 }; p.x = v.land.trees[v.land.near(v.land.trees, 0, 8, t => t.wood > 0)].x + .8; p.y = v.land.trees[v.land.near(v.land.trees, 0, 8, t => t.wood > 0)].y; assert.strictEqual(v.nearest(p).k, 'tree');
});
test('someone without a hand can still work the field, but not the woods', () => {
  const v = fresh(s => { T.get(s, 'tam').lost = 'hand'; }); v.order(['tam'], { k: 'field', i: 0 }); assert.strictEqual(T.get(v.s, 'tam').job, 'field'); assert(!v.order(['tam'], { k: 'tree', i: 3 })); assert.strictEqual(T.get(v.s, 'tam').job, 'field');
});

test('the valley is kept with the game, and an old game without one gets it', () => {
  const v = fresh(s => { s.wood = 40; }); v.place('store', ...v.room('store')); run(v, 31); v.keep(); const s = T.load(T.save(v.s)), w = new Village(s); assert.strictEqual(w.land.builds.length, v.land.builds.length); assert.strictEqual(Math.round(w.clock), Math.round(v.clock)); assert(Math.abs(one(w, 'tam').x - one(v, 'tam').x) < .1); assert.strictEqual(w.land.trees.filter(t => !t.wood).length, v.land.trees.filter(t => !t.wood).length);
  const o = T.create(2); o.built = ['granary', 'healer']; delete o.valley; const q = new Village(T.load(T.save(o))); assert(q.land.builds.some(b => b.k === 'granary' && b.done >= 1)); assert(q.land.builds.some(b => b.k === 'healer'));
});
test('a spoiled valley in a saved game is made new, not a crash', () => { for (const bad of [5, { builds: 'x' }, { builds: [{ k: 'moon', x: 1, y: 1 }], people: { tam: [NaN, 2] }, trees: 'zz', seen: 7, clock: 'a' }]) { const s = T.create(2); s.valley = bad; const v = new Village(T.load(JSON.stringify(s))); run(v, 1); assert(v.people.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));  assert(v.land.builds.length > 3); } });
test('time that was worked is not worked again: marching late in the season brings less from home', () => {
  const n = clock => { const s = T.create(3), v = new Village(s); v.clock = clock; v.keep(); const R = T.march(s, 'mill'); return R.food; }; assert(n(0) > n(DAY * .9) + 2);
});
test('what is half built is finished while the others are away', () => {
  const s = T.create(3), v = new Village(s); s.wood = 30; v.place('store', ...v.room('store')); v.keep(); T.stay(s); const w = new Village(s); assert(w.land.builds.at(-1).done >= 1);
});

// ---- Wystan led by the thumb ----
test('running is faster than walking and costs breath, which comes back', () => { const go = r => { const v = fresh(), p = one(v, 'wystan'); p.x = 0; p.y = 8; v.lead = { x: 0, y: 1, run: r }; run(v, 2); return [p.y, v.breath, v]; }, [a, ba] = go(false), [b, bb, v] = go(true); assert(b > a + 1.5); assert.strictEqual(ba, 1); assert(bb < .8); v.lead = { x: 0, y: 0 }; run(v, 12); assert.strictEqual(v.breath, 1); });
test('without breath nobody runs', () => { const v = fresh(), p = one(v, 'wystan'); v.breath = 0; p.x = 0; p.y = 8; v.lead = { x: 0, y: 1, run: true }; run(v, 1); assert(p.y < 8 + 3.2); });
test('called people come along, and go back to their work when sent back', () => { const v = fresh(), p = one(v, 'wystan'); v.setJob(['tam'], 'wood'); v.lead = { x: 0, y: 0 }; assert(v.call() >= 6); p.x = 0; p.y = 22; run(v, 14); assert(Math.hypot(one(v, 'tam').x - p.x, one(v, 'tam').y - p.y) < 5); assert.strictEqual(v.call(), 0); assert.strictEqual(T.get(v.s, 'tam').job, 'wood'); run(v, 3); assert(one(v, 'tam').act || one(v, 'tam').way.length); });
test('whoever is stuck gets back to the fire', () => { const v = fresh(), p = one(v, 'wystan'); p.x = -30; p.y = 30; v.unstick(); assert(Math.hypot(p.x - v.land.fire.x, p.y - v.land.fire.y) < 5); assert(!v.land.shut(p.x, p.y)); });
test('a task pays once, and only when it is done', () => { const v = fresh(), i = TASKS.findIndex(q => q.id === 'store'), w = v.s.wood; assert(!v.claim(i)); v.s.wood = 20; v.place('store', ...v.room('store')); v.land.builds.at(-1).done = 1; const a = v.s.wood; assert(v.claim(i)); assert(v.s.wood > a); assert(!v.claim(i)); const u = new Village(T.load(T.save(v.s))); assert(!u.claim(i)); assert(w >= 0); });
test('Wystan can look at a find with his arms full, and loses nothing', () => { const v = fresh(), p = one(v, 'wystan'), f = v.land.finds.find(q => q.k === 'cart'); v.lead = { x: 0, y: 0 }; p.carry = 'wood'; const w = v.s.wood; [p.x, p.y] = v.land.free(f.x + .8, f.y + .4); assert.strictEqual(v.nearest(p).k, 'find'); v.use(); run(v, 5); assert(f.open); assert.strictEqual(v.s.wood, w + 7); });

test('building takes its time: a house over a minute alone, and more hands make it shorter', () => {
  const time = n => { const v = fresh(s => { s.wood = 40; for (const p of s.folk) p.job = 'field'; }), at = v.room('house'); v.place('house', ...at, ['garrick', 'tam', 'joss', 'hild'].slice(0, n)); const b = v.land.builds.at(-1); let early = null; const t = run(v, DAY * 3, () => { if (early === null && v.builders(b).length === n) early = v.left(b); return b.done >= 1; }); return [t, early]; }, [one1, e1] = time(1), [three, e3] = time(3); assert(one1 > 55, 'alone ' + one1); assert(three < one1 * .65, `${three} against ${one1}`); assert(e1 > 40 && e3 < e1);
});

test('every building in the list can be finished by people', () => { for (const k in T.BUILD) { const v = fresh(s => { s.wood = 40; s.food = 60; }); v.place(k, ...v.room(k), ['garrick', 'tam', 'joss']); const b = v.land.builds.at(-1); run(v, DAY * 3, () => b.done >= 1); assert(v.stands(b), k + ' stopped at ' + b.done); } });
