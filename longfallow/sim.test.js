const test = require('node:test'), A = require('node:assert'), S = require('./sim.js'), D = require('./data.js');
const start = (seed = 5, mode) => { const G = S.create(seed, mode); S.closeScene(G); return G; }, copy = G => JSON.parse(JSON.stringify(G));
const put = (G, L) => { for (const [i, n] of Object.entries(L)) S.give(G, i, n); return G; };

test('every name in the lists exists', () => {
  const item = i => A.ok(D.ITEMS[i], 'no item ' + i);
  for (const [out, , need, , , tools, back] of Object.values(D.RECIPES)) { if (out[0] !== '@') item(out); Object.keys(need).forEach(item); (tools || []).forEach(t => t.split('|').forEach(item)); Object.keys(back || {}).forEach(item); }
  for (const b of Object.values(D.BUILDS)) Object.keys(b[2]).forEach(item); for (const L of Object.values(D.LOOT)) L.forEach(x => item(x[0]));
  for (const P of Object.values(D.PLACES)) for (const [, table, , m = {}] of P.rooms) { A.ok(D.LOOT[table], table); Object.keys(m.sure || {}).forEach(item); m.need && item(m.need); (m.foe || []).forEach(f => A.ok(D.FOES[f] || D.GROUPS[f], f)); A.ok(!m.foe || m.risk > 0); }
  for (const r of Object.values(D.ROADFOES)) [...r.day, ...r.night].forEach(f => A.ok(D.FOES[f] || D.GROUPS[f], f)); for (const F of Object.values(D.FOES)) Object.keys(F.loot).forEach(item); for (const m of Object.values(D.MARKETS)) Object.keys(m.stock).forEach(item);
  for (const E of Object.values(D.EVENTS)) for (const [, n, r] of E.opts) { if (n) (n.any || (n.tool ? [n.tool] : Object.keys(n))).forEach(item); for (const x of Array.isArray(r) ? r.slice(1) : [r]) Object.keys(x.give || {}).forEach(item); }
  for (const [a, b, g] of D.ROADS) { A.ok(D.PLACES[a] && D.PLACES[b]); if (g) A.ok(D.GATES[g]); }
  A.ok(Object.keys(D.ITEMS).length >= 60); A.ok(Object.keys(D.RECIPES).length >= 40); A.ok(Object.keys(D.PLACES).length >= 25);
});

test('the whole way north can be done with certain finds and what the land always gives, no luck and no trader', () => {
  const got = new Set(['beans', 'crackers', 'water', 'matches', 'bandage', 'cloth', 'bottle']), open = new Set(), at = new Set(['farm']), done = new Set(); let more = true, bench = false; const add = i => { if (!got.has(i)) { got.add(i); more = true; } };
  while (more) { more = false;
    for (const [a, b, g] of D.ROADS) if (!g || open.has(g)) for (const [x, y] of [[a, b], [b, a]]) if (at.has(x) && !at.has(y)) { at.add(y); more = true; }
    for (const p of at) { const P = D.PLACES[p]; if (P.bench) bench = true; for (const [n, t, , m = {}] of P.rooms) if (!done.has(p + n) && (!m.need || got.has(m.need))) { done.add(p + n); Object.keys(m.sure || {}).forEach(add); } for (const w of P.out || []) ({ wood: ['wood'], water: ['dirty'], forage: ['berries', 'mushroom', 'herbs'], fish: got.has('rod') ? ['fish'] : [], hunt: got.has('snare') || got.has('bow') ? ['meat', 'leather'] : [] })[w].forEach(add); }
    if (['plank', 'nails', 'scrap'].every(i => got.has(i)) && !bench) { bench = true; more = true; }
    for (const [out, , need, st, , tools] of Object.values(D.RECIPES)) if ((st !== 'bench' || bench) && Object.keys(need).every(i => got.has(i)) && (tools || []).every(t => t.split('|').some(x => got.has(x)))) add(out);
    for (const [id, g] of Object.entries(D.GATES)) if (!open.has(id) && at.has(g.at) && (g.cost ? Object.keys(g.cost).every(i => got.has(i)) : g.any.some(i => got.has(i)))) { open.add(id); more = true; } }
  A.deepEqual(Object.keys(D.PLACES).filter(p => !at.has(p)), []); A.ok(got.has('codebook') && got.has('@bike') && got.has('mask') && got.has('tyre') && got.has('accu') && got.has('plugs'));
  const rooms = Object.entries(D.PLACES).flatMap(([p, P]) => P.rooms.map(r => p + r[0])); A.deepEqual(rooms.filter(r => !done.has(r)), []);
  const never = Object.keys(D.RECIPES).filter(r => !Object.keys(D.RECIPES[r][2]).every(i => got.has(i) || Object.values(D.LOOT).flat().some(x => x[0] === i))); A.deepEqual(never, []);
});

test('needs run dry at the planned hours, thirst before hunger, and none kills at once', () => {
  const run = effort => { const G = start(3); G.food = G.water = 100; const at = {}; for (let h = 0; h < 80; h++) { G.warm = 60; G.rest = 80; G.hp = 100; G.wounds = {}; S.pass(G, 1, { effort }); for (const k of ['food', 'water']) if (G[k] < 30) at[k + 30] ||= h; else if (!G[k]) at[k] ||= h; for (const k of ['food', 'water']) if (G[k] <= 0) at[k + 0] ||= h; } return at; };
  const idle = run(1), walk = run(1.35); A.ok(idle.water30 >= 18 && idle.water30 <= 26, JSON.stringify(idle)); A.ok(idle.food0 > idle.water0 * 1.3); A.ok(walk.water0 < idle.water0);
  const G = start(3); G.water = 0; S.pass(G, 12); A.ok(!G.dead && G.hp < 90); S.pass(G, 60); A.equal(G.dead, 'thirst');
});

test('making is all or nothing, and uses the store at home', () => {
  const G = start(); const before = copy(G); let r = S.craft(G, 'spear'); A.equal(r.ok, false); A.deepEqual(G.inv, before.inv);
  put(G, { wood: 1, scrap: 1, rope: 1 }); G.stash.wood = 1; r = S.craft(G, 'spear'); A.ok(r.ok, r.why); A.equal(G.inv.spear, 1); A.ok(!G.stash.wood && !G.inv.wood && !G.inv.rope);
  A.equal(S.craft(G, 'nails').ok, false); put(G, { plank: 4, nails: 4, scrap: 3 }); A.ok(S.build(G, 'bench').ok); A.ok(S.craft(G, 'nails').ok); A.equal(S.build(G, 'bench').ok, false);
  put(G, { cloth: 6 }); G.inv.cloth = 5; A.equal(S.craft(G, 'bandage', 10).done, 2); A.equal(G.inv.cloth, 1);
});

test('a used torch can be filled again and does not turn into two', () => { const G = put(start(), { torch: 1, cell: 1 }); G.wear.torch = 2; A.ok(S.craft(G, 'recharge').ok); A.equal(G.inv.torch, 1); A.equal(G.wear.torch, 14); });

test('a trip saved half way goes on exactly the same', () => {
  const G = start(11); S.travel(G, 'village'); S.step(G); const H = copy(G); const run = X => { for (let i = 0; i < 40 && X.trip; i++) { if (X.event) S.answer(X, X.event && D.EVENTS[X.event].opts.length - 1); else if (X.meet) S.face(X, 'run'); else if (X.fight) S.fight(X, 'guard'); else S.step(X); } return X; }; A.deepEqual(copy(run(G)), copy(run(H))); A.equal(G.at, 'village');
});

test('a fight saved half way goes on exactly the same, and always ends', () => {
  for (let s = 1; s < 60; s++) { const G = put(start(s), { spear: 1 }); S.startFight(G, [Object.keys(D.FOES)[s % 12]], 'road'); S.fight(G, 'guard'); const H = copy(G); let n = 0; for (const X of [G, H]) { n = 0; while (X.fight && !X.dead && n++ < 300) if (!S.fight(X, 'strike').ok) S.fight(X, 'guard'); } A.ok(n < 300); A.deepEqual(copy(G), copy(H)); }
});

test('guarding a heavy blow costs little and leaves them open', () => {
  let open = 0; for (let s = 1; s < 80; s++) { const G = start(s); S.startFight(G, ['raider'], 'road'); const f = G.fight.foes[0]; f.gap = 0; f.act = 1; const hp = G.hp; S.fight(G, 'guard'); A.ok(hp - G.hp <= 6); if (G.fight.foes[0].reel) open++; } A.equal(open, 79);
});

test('rooms are searched once, locked ones need the tool, and they fill again after twelve days', () => {
  const G = start(2); A.ok(S.search(G, 0).ok); A.ok(G.inv.pot); A.equal(S.search(G, 0).ok, false); G.t += 289; A.ok(S.search(G, 0).ok); A.equal(G.inv.pot, 1 + (G.found.pot || 0));
  G.at = 'village'; A.match(S.search(G, 3).why, /Crowbar/); put(G, { crowbar: 1 }); A.ok(S.search(G, 3).ok);
});

test('no way over the river before the bridge is mended', () => {
  const G = start(2); for (const p in D.PLACES) G.known[p] = 2; A.equal(S.travel(G, 'town').ok, false); G.at = 'bridge'; A.equal(S.gate(G, 'bridge').ok, false); put(G, { plank: 6, rope: 2, nails: 6 }); A.ok(S.gate(G, 'bridge').ok); A.ok(S.route(G, 'town')); A.equal(S.route(G, 'kirk'), null); A.ok(!G.inv.plank);
});

test('too much to carry slows you down, and far too much stops you with a reason', () => { const G = start(2), v = S.pace(G, 'foot'); put(G, { wood: 40 }); A.ok(S.pace(G, 'foot') < v); put(G, { wood: 40 }); A.match(S.travel(G, 'village').why, /Leave something/); S.drop(G, 'wood', 80); A.ok(S.travel(G, 'village').ok); });

test('nothing can be done twice at once', () => { const G = start(2); A.ok(S.travel(G, 'village').ok); A.equal(S.travel(G, 'wood').ok, false); A.equal(S.sleep(G).ok, false); A.equal(S.search(G, 0).ok, false); });

test('food spoils, tins do not, and storing fresh food in between does not make it new', () => {
  const G = put(start(2), { meat: 2 }); G.fresh.meat = 1; A.ok(S.move(G, 'meat', 1, 'stash').ok); A.ok(S.move(G, 'meat', 1, 'stash', true).ok); A.ok(G.fresh.meat <= 1); S.pass(G, 3); A.ok(!G.inv.meat); A.ok(G.inv.beans);
});

test('trading is fair: no swap below the price, nothing from nowhere', () => {
  const G = put(start(2), { spam: 5 }); G.at = 'town'; G.known.town = 2; const s = S.market(G); s.beans = 3; A.equal(S.trade(G, { spam: 1 }, { beans: 3 }).ok, false); A.equal(S.trade(G, { spam: 9 }, { beans: 1 }).ok, false); A.equal(S.trade(G, { spam: 2, beans: -5 }, { beans: 1 }).ok, false); const n = G.inv.beans; A.ok(S.trade(G, { spam: 2 }, { beans: 1 }).ok); A.equal(G.inv.beans, n + 1); A.equal(G.inv.spam, 3);
  for (const i in D.ITEMS) A.ok(S.price(G, i, 0) <= S.price(G, i, 1), i);
});

test('the car runs only with all its parts, uses petrol, and carries its boot along', () => {
  const G = put(start(2), { toolkit: 1, accu: 1, plugs: 1, tyre: 1, fuel: 5 }); for (const p in D.PLACES) G.known[p] = 2; G.at = 'garage'; G.car = { at: 'garage', cond: 40, fuel: 0, parts: {}, runs: 0 }; A.ok(S.carFix(G).ok); A.ok(!G.car.runs); put(G, { tyre: 1 }); S.carFix(G); A.ok(G.car.runs); A.match(S.travel(G, 'farm', 'car').why, /petrol/); for (let i = 0; i < 5; i++) S.refuel(G); S.move(G, 'cloth', 1, 'boot'); A.ok(S.travel(G, 'farm', 'car').ok); for (let i = 0; i < 60 && G.trip; i++) { if (G.meet) S.face(G, 'run'); else if (G.fight) S.fight(G, 'run'); else S.step(G); if (G.dead) return; } A.equal(G.car.at, G.at); A.ok(G.car.fuel < 5); A.equal(S.store(G, 'boot').cloth, 1);
});

test('every road event can be left without owning anything', () => { for (const [e, E] of Object.entries(D.EVENTS)) { const G = start(4); G.inv = {}; G.trip = { from: 'farm', way: ['village'], by: 'foot', leg: 9, done: 1, quiet: 0 }; G.event = e; const k = E.opts.findIndex(o => S.canOpt(G, o)); A.ok(k >= 0, e); A.ok(S.answer(G, k).ok); A.equal(G.event, null); } });

test('the ending comes after the notebook, with three choices', () => { const G = start(4); for (const p in D.PLACES) G.known[p] = 2; G.gates = { bridge: 1, wire: 1, power: 1 }; const go = () => { G.at = 'orchard'; G.trip = { from: 'orchard', way: ['relay'], by: 'foot', leg: 1, done: .9, quiet: 0 }; S.step(G); }; go(); A.equal(G.scene, null); put(G, { codebook: 1 }); go(); A.equal(G.scene, 'relay'); S.closeScene(G); A.equal(S.finish(G, 'nonsense').ok, false); A.ok(S.finish(G, 'home').ok); A.equal(Object.keys(D.ENDINGS).length, 3); });

test('damaged saves are recognised', () => { const G = start(1); A.ok(S.valid(copy(G))); for (const bad of [null, {}, { ...G, v: 99 }, { ...G, at: 'moon' }, { ...G, hp: null }, { ...G, inv: { nothing: 1 } }]) A.equal(S.valid(bad), false); });

test('medicine is not wasted, and a splinted bone heals', () => { const G = put(start(1), { splint: 1 }); G.hp = 100; A.equal(S.consume(G, 'bandage').ok, false); A.equal(S.consume(G, 'splint').ok, false); G.wounds.broken = 1; A.ok(S.consume(G, 'splint').ok); for (let i = 0; i < 40; i++) { G.water = G.food = 80; S.pass(G, 1); } A.ok(!G.wounds.broken); });

test('a fire can always be made, even without matches', () => { const G = put(start(1), { wood: 2 }); delete G.inv.matches; const t = G.t; A.ok(S.fire(G).ok); A.ok(S.lit(G)); A.equal(G.t, t + 1); });
test('going back after death never drops you into the same death', () => { const G = start(1); G.food = 0; G.water = 0; G.hp = 3; G.warm = 0; const H = S.revive(G); S.pass(H, 6); A.ok(!H.dead); A.equal(H.stats.deaths, 1); });
test('after the ending the game goes on', () => { const G = start(1); G.flags.choose = 1; S.finish(G, 'stay'); A.equal(S.wait(G).ok, false); S.goOn(G); A.ok(S.wait(G).ok); });

test('the goal always points to a place that can be walked to', () => { const G = start(1); for (const p of ['farm', 'halt', 'bridge', 'town', 'check']) { G.at = p; G.known[p] = 2; if (p === 'town') G.gates.bridge = 1; if (p === 'check') G.gates.wire = 1; const to = S.toward(G, 'relay'); A.ok(to === p || S.route(G, to), p + ' ' + to); } });
