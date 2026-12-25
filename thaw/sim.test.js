/* node sim.test.js : checks the rules, then a bot plays whole games. `node sim.test.js 0` skips the bot, `1` or `2` play one half of its games. */
const T = require('./sim.js'), assert = require('assert'), DT = 1 / 20; let n = 0;
const test = (name, f) => { try { f(); } catch (e) { console.log('BAD ' + name); throw e; } n++; console.log('ok  ' + name); };
const run = (S, sec, stop) => { const ev = []; for (let t = 0; t < sec; t += DT) { ev.push(...T.step(S, DT)); if (stop && stop(S)) break; } return ev; };
const out = (place, who = 'ines', kit = {}) => { const S = T.create(7); S.place = place; S.people.find(p => p.id === who).role = 'out'; Object.assign(S.stock, kit); S.kit = Object.assign({}, kit); T.leave(S); return S; };
const doIt = (S, o, sec = 40) => { const no = T.act(S, o); assert.equal(no, ''); return run(S, sec, S => !S.trip || !S.trip.act); };

test('every box, hiding place and ladder in every building can be reached once doors are open', () => {
  for (const k in T.TOWN) { const S = T.create(1), pl = S.town[k]; pl.walls.forEach(w => { w.door = 'open'; }); for (const o of [...pl.boxes, ...pl.hides, ...pl.dead]) assert(T.route(pl, { f: pl.g, x: -5 }, o.f, o.x), k); }
  const S = T.create(1); S.home.walls.forEach(w => { if (w.door === 'rubble') w.door = 'open'; }); for (const o of S.home.boxes) assert(T.route(S.home, { f: 1, x: 5 }, o.f, o.x));
});
test('nothing in a building is placed on top of something else', () => { for (const k in T.TOWN) { const pl = T.create(1).town[k], all = [...pl.boxes, ...pl.hides, ...pl.ladders, ...pl.ladders.map(l => ({ f: l.f + 1, x: l.x })), ...pl.walls]; all.forEach((a, i) => all.slice(i + 1).forEach(b => assert(a.f !== b.f || Math.abs(a.x - b.x) > .75, k + ' ' + a.f + ':' + a.x + ' / ' + b.x))); } });
test('searching a box at home takes an hour and fills the shelves', () => { const S = T.create(1); assert.equal(T.order(S, S.people[0], { k: 'box', i: 0 }), ''); run(S, 20); assert(S.home.boxes[0].open && S.stock.cloth === 2); });
test('building costs parts once, and stopping gives them back', () => { const S = T.create(1); S.stock.scrap = 4; S.stock.wood = 1; const p = S.people[0]; T.order(S, p, { k: 'build', id: 'stove' }); run(S, 6); assert(!S.stock.scrap); T.halt(S, p); assert.equal(S.stock.scrap, 4); T.order(S, p, { k: 'build', id: 'stove' }); run(S, 30); assert(S.built.stove && !S.stock.scrap); });
test('cooking turns one can into two meals', () => { const S = T.create(1); S.built.stove = 1; T.order(S, S.people[0], { k: 'cook' }); run(S, 20); assert.equal(S.stock.meal, 2); assert.equal(S.stock.food, 2); });
test('two people never do the same job', () => { const S = T.create(1); T.order(S, S.people[0], { k: 'box', i: 0 }); assert.notEqual(T.order(S, S.people[1], { k: 'box', i: 0 }), ''); });
test('the cellar is blocked until the rubble is cleared', () => { const S = T.create(1); assert.notEqual(T.order(S, S.people[0], { k: 'box', i: 4 }), ''); T.order(S, S.people[0], { k: 'clear', i: 1 }); run(S, 60); assert.equal(T.order(S, S.people[0], { k: 'box', i: 4 }), ''); });
test('the day ends at eight in the evening', () => { const S = T.create(1); run(S, 130, S => S.phase !== 'day'); assert.equal(S.phase, 'dusk'); });
test('every choice at the door works, and costs only what you have', () => { for (const e of T.EVENTS) e.picks.forEach((c, i) => { const S = T.create(1); S.event = e.id; Object.assign(S.stock, { food: 9, wood: 9, scrap: 9, pills: 9, tea: 9, meal: 9 }); assert.equal(typeof T.answer(S, i), 'string'); assert.equal(S.event, null); if (c[2]) { const P = T.create(1); P.event = e.id; P.stock = {}; assert.equal(T.answer(P, i), null); } }); });
test('you can go out, search, take things and bring them home', () => { const S = out('cottage'); doIt(S, { k: 'box', i: 0 }); assert.equal(S.trip.searching, 0); while (T.take(S, 0, 'wood')); assert.equal(S.trip.bag.wood, 4); doIt(S, { k: 'exit' }); assert.equal(S.phase, 'day'); assert(S.stock.wood >= 5 && S.flags.stole); });
test('the backpack has a limit', () => { const S = out('row', 'ines'); S.town.row.boxes[0].loot = { pills: 30 }; let k = 0; while (T.take(S, 0, 'pills')) k++; assert.equal(k, 8); });
test('running wakes the dead, walking does not', () => { for (const r of [false, true]) { const S = out('row'), d = S.town.row.dead[0]; d.x = d.home = 6; d.dir = 1; d.t = -99; S.town.row.walls[0].door = 'open'; S.trip.x = .5; S.trip.run = r; T.act(S, { k: 'go', f: 1, x: 2.6 }); run(S, 1.2); assert.equal(d.mode !== 'idle', r); } });
test('from behind, a knife kills at once', () => { const S = out('row', 'ines', { knife: 1 }), d = S.town.row.dead[0]; d.x = d.home = 6; d.dir = 1; d.t = -99; S.town.row.walls[0].door = 'open'; S.trip.x = 3; doIt(S, { k: 'hit', i: 0 }); assert(d.hp <= 0); });
test('bare hands lose to three of them', () => { const S = out('shop', 'noor'); S.town.shop.dead.forEach((d, i) => { Object.assign(d, { f: 1, y: 1, x: 4 + i, mode: 'chase' }); }); S.trip.x = 3; run(S, 60, S => !S.trip); assert(S.people[2].gone); assert(S.town.shop.boxes.some(b => b.look === 'pack')); });
test('hiding out of sight shakes them off', () => { const S = out('row'), d = S.town.row.dead[0]; S.trip.x = 12.8; S.trip.hidden = true; Object.assign(d, { x: 9, mode: 'chase', lost: 1 }); run(S, 3); assert.notEqual(d.mode, 'chase'); });
test('a shut door holds, then breaks', () => { const S = out('row'), d = S.town.row.dead[0], w = S.town.row.walls[1]; S.trip.x = 4.6; Object.assign(d, { x: 8, mode: 'chase', lost: -20 }); run(S, 2.5); assert.equal(w.door, 'shut'); run(S, 8); assert.equal(w.door, 'open'); });
test('cold slows the dead', () => assert(T.pace(-15) < T.pace(-6) && T.pace(-6) < T.pace(1)));
test('an untreated bite ends in days, pills stop it', () => { for (const cure of [false, true]) { const S = T.create(3), p = S.people[0]; p.bite = 30; S.stock = { pills: 2 }; for (let i = 0; i < 4 && S.phase !== 'end'; i++) { S.people.forEach(q => { q.hunger = 0; q.hp = 100; q.sick = 0; }); if (cure) T.give(S, p, 'pills'); T.dusk(S); T.leave(S); } assert.equal(!!p.gone, !cure); } });
test('a saved game carries on exactly the same', () => { const a = T.create(9), b = JSON.parse(JSON.stringify(a)); for (const S of [a, b]) { T.order(S, S.people[0], { k: 'box', i: 1 }); run(S, 130); T.dusk(S); T.leave(S); } assert.deepEqual(a, b); });

// ---------- the bot ----------
function day(S) {
  const st = S.stock, care = () => T.home(S).sort((a, b) => b.hunger - a.hunger).forEach(p => { if (p.bite || p.sick > 45) T.give(S, p, 'pills'); if (p.hp < 65) T.give(S, p, 'bandage'); if (p.hunger > 50) T.give(S, p, 'meal') || (p.hunger > 62 && !S.built.stove || p.hunger > 78) && T.give(S, p, 'food'); if (p.mood < 35) T.give(S, p, 'tea'); });
  const plan = ['stove', 'heater', 'boards', 'bucket', 'bed', 'trap', 'boards', 'bed2', 'boards', 'chair', 'radio'];
  for (let g = 0; S.phase === 'day' && g < 9999; g++) {
    if (S.event) { const e = T.EVENTS.find(q => q.id === S.event); for (let i = 0; i < 4; i++) if (T.answer(S, i) !== null) break; }
    if (g % 10 === 0) { care();
      for (const p of T.home(S)) if (!p.task) {
        if (p.tired > 60 && S.hour < 18) { T.order(S, p, { k: 'sleep' }); continue; }
        const jobs = []; S.home.boxes.forEach((b, i) => { if (!b.open) jobs.push({ k: 'box', i }); }); jobs.push({ k: 'clear', i: 1 }); if ((st.meal || 0) < T.alive(S).length) jobs.unshift({ k: 'cook' }); if (!st.water) jobs.push({ k: 'melt' });
        const c = {}; plan.forEach(id => { c[id] = (c[id] || 0) + 1; }); const next = plan.find((id, i) => (S.built[id] || 0) < plan.slice(0, i + 1).filter(x => x === id).length); if (next) jobs.push({ k: 'build', id: next });
        if (!st.hatchet && S.built.stove) jobs.push({ k: 'craft', id: 'hatchet' }); if (!st.lockpick && (st.scrap || 0) > 6) jobs.push({ k: 'craft', id: 'lockpick' }); if (!st.bandage) jobs.push({ k: 'craft', id: 'bandage' });
        for (const j of jobs) if (T.order(S, p, j) === '') break;
      } }
    T.step(S, DT * 2);
  }
}
function night(S, m) {
  const crew = T.alive(S), fit = crew.slice().sort((a, b) => (b.hp - b.tired * .7 - b.sick) - (a.hp - a.tired * .7 - a.sick)); let g = 1;
  const left = k => S.town[k].boxes.reduce((s, b) => s + (b.theirs ? 0 : Object.values(b.loot).reduce((x, y) => x + y, 0)), 0) / (1 + T.TOWN[k].risk + (T.temp(S) > -4 ? 1 : 0)) - (m.fear[k] || 0);
  if (fit[0].hp > 50 && crew.length) { fit[0].role = 'out'; S.place = T.openPlaces(S).filter(k => k !== 'cottage').sort((a, b) => left(b) - left(a))[0]; } if (crew.length > 1 && S.day > 1) fit[g].role = 'guard'; T.TOOLS.forEach(k => { S.kit[k] = true; });
  if (!T.leave(S)) return; const pl = S.town[S.place], me = S.people.find(p => p.id === S.trip.who), hp0 = me.hp; let stuck = 0;
  for (let g = 0; S.phase === 'night' && g < 9000; g++) {
    const t = S.trip; if (!t.dead) {
      if (t.searching >= 0) { const b = pl.boxes[t.searching]; for (const k of ['pills', 'food', 'gun', 'hatchet', 'bandage', 'scrap', 'wood', 'water', 'shells', 'cloth', 'tea', 'lockpick', 'book']) while (T.take(S, t.searching, k)); b.skip = S.day; t.searching = -1; }
      const near = pl.dead.map((d, i) => [d, i]).filter(([d]) => d.hp > 0 && d.f === t.f && !T.blockAt(pl, t.f, t.x, d.x, 'dead')).sort((a, b) => Math.abs(a[0].x - t.x) - Math.abs(b[0].x - t.x))[0];
      if (near && (near[0].mode === 'chase' ? Math.abs(near[0].x - t.x) < 1.3 : Math.abs(near[0].x - t.x) < 3) && (!t.act || t.act.k !== 'hit')) T.act(S, { k: 'hit', i: near[1] });
      else if (near && near[0].mode === 'chase' && t.bag.shells && t.bag.gun && Math.abs(near[0].x - t.x) < 4) T.shoot(S);
      else if (!t.act) {
        const full = T.pockets(t.bag) >= T.CREW[t.who].pocket, hurt = me.hp < 45, late = t.t > 230; let go = null;
        if (!full && !hurt && !late) { go = pl.boxes.map((b, i) => [b, i]).filter(([b]) => b.skip !== S.day && (!b.open || Object.keys(b.loot).length) && T.route(pl, t, b.f, b.x)).sort((a, b) => (Math.abs(a[0].x - t.x) + Math.abs(a[0].f - t.f) * 5) - (Math.abs(b[0].x - t.x) + Math.abs(b[0].f - t.f) * 5))[0]; if (go) T.act(S, { k: 'box', i: go[1] }); else { const w = pl.walls.map((w, i) => [w, i]).find(([w]) => (w.door === 'locked' || w.door === 'rubble')); if (w && stuck < 6) { stuck++; if (!T.act(S, { k: 'door', i: w[1] })) go = w; } } }
        if (!go) { t.run = hurt; T.act(S, { k: 'exit' }); }
      } }
    T.step(S, DT);
  }
  if (hp0 - me.hp > 40) m.fear[S.place] = (m.fear[S.place] || 0) + 4;
}
const part = process.argv[2];
if (part !== '0') test('a sensible bot sometimes reaches the boat', () => {
  let won = 0, days = 0, left = 0; const why = {}, G = 40, from = part === '2' ? 101 : 1;
  for (let s = from; s < from + G; s++) { const S = T.create(s * 77), m = { fear: {} }; while (S.phase !== 'end') { day(S); if (S.phase === 'dusk') night(S, m); T.step(S, 0); } won += S.won ? 1 : 0; days += S.day; left += T.alive(S).length; S.people.forEach(p => { if (p.gone) { const k = p.gone.split(/,| at /)[0]; why[k] = (why[k] || 0) + 1; } }); }
  console.log(`    reached the boat ${won}/${G}, ${(left / G).toFixed(1)} alive, ended on day ${(days / G).toFixed(1)}`, why); assert(won > G * .35 && left / G < 3.6, 'balance');
});
console.log(n + ' checks passed');
