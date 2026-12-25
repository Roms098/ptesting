// Run: node --test game/engine.test.js
const test = require('node:test'), assert = require('node:assert');
const E = require('./engine.js');
// Rules are tested on a board of their own, so the game's maps can change freely.
E.MAPS.bench = { name: 'Test bench', cap: 8, rows: ['a..#.x.#..b', '..........', '.#..#.#..#.', 'A.x.##.x.B', '.#..#.#..#.', '..........', 'a..#.x.#..b'] };
const all = E.CARDS, C = E.CREATURES;
const seed = n => () => ((n = (n * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const game = (map = 'bench', rnd = seed(1), a = all.slice(0, 8), b = a) => E.create({ map, rnd, players: [{ name: 'A', team: a }, { name: 'B', team: b }] });
const put = (s, k, p, at, x = {}) => { const st = E.stat(k, 1), u = { id: s.nid++, k, p, at, hp: st.hp, max: st.hp, atk: st.atk, lv: 1, moved: false, acted: false, fresh: false, frozen: 0, poison: 0, ...x }; s.units.push(u); return u; };
const T = (c, r) => r * E.W + c;

test('every map is a mirror and both hearts can be walked to', () => {
  for (const m in E.MAPS) {
    E.MAPS[m].rows.forEach((row, r) => {
      assert.equal(row.length, r & 1 ? 10 : 11);
      const flip = [...row].reverse().map(c => ({ a: 'b', b: 'a', A: 'B', B: 'A' }[c] || c)).join('');
      assert.equal(flip, row, m + ' row ' + r);
    });
    const s = game(m), d = E.steps(s, E.heartTile(s, 1), false);
    for (const h of E.holes(m, 0)) assert.ok(d[h] < 20, m);
    for (const l in s.locks) assert.ok(d[l] < 20, m + ' lock ' + l);
  }
});
test('summoning costs keys, needs a free keyhole, and the newcomer can act at once', () => {
  const s = game(); s.P[0].hand[0] = 'sock'; s.P[0].keys = 3;
  assert.ok(E.summon(s, 0, T(0, 0)));
  assert.equal(s.P[0].keys, 1);
  s.P[0].hand[1] = 'ticktock';
  assert.equal(E.summon(s, 1, T(0, 0)), null);
  put(s, 'sock', 1, T(1, 0));
  assert.deepEqual(E.targets(s, s.units[0]), [T(1, 0)]);
  assert.ok(E.stops(E.reach(s, s.units[0])).length > 1);
});
test('walkers go round furniture, flyers go over it but never land on it', () => {
  const s = game(), w = put(s, 'sock', 0, T(3, 1)), f = put(s, 'brolly', 0, T(4, 1));
  assert.ok(!E.reach(s, w).has(T(4, 2)));
  const r = E.reach(s, f);
  assert.ok(r.has(T(4, 2)) && !E.stops(r).includes(T(4, 2)));
  for (const i of E.stops(r)) assert.equal(E.pathTo(r, i)[0], f.at);
});
test('a small board holds five creatures a side, a large one eight', () => {
  for (const [m, n] of [['pillow', 5], ['quilt', 8], ['rug', 8], ['picnic', 8]]) {
    const s = game(m), h = E.holes(m, 0), free = [...Array(E.W * E.H).keys()].filter(i => E.at(m, i) === '.');
    for (let k = 0; k < n; k++) { assert.ok(!E.full(s), m); put(s, 'sock', 0, free[k]); }
    s.P[0].hand[0] = 'sock'; s.P[0].keys = 9; assert.ok(E.full(s), m); assert.equal(E.summon(s, 0, h[0]), null);
    s.units.pop(); assert.ok(E.summon(s, 0, h[0]), m);
  }
});
test('nobody stops on a friend, not even next to the corner', () => {
  const s = game(), u = put(s, 'sock', 0, 0); put(s, 'sock', 0, T(1, 0)); put(s, 'sock', 0, T(0, 1));
  assert.deepEqual(E.stops(E.reach(s, u)).filter(i => i === T(1, 0) || i === T(0, 1)), []);
});
test('furniture blocks shots but not lobs', () => {
  const s = game(), p = put(s, 'peeper', 0, T(3, 2)), j = put(s, 'jack', 0, T(3, 2)), o = put(s, 'sock', 1, T(5, 2));
  assert.equal(E.canHit(s, p, p.at, o.at), false);
  assert.equal(E.canHit(s, j, j.at, o.at), true);
});
test('locks change hands and pay a key each turn', () => {
  const s = game(), u = put(s, 'sock', 0, T(4, 0));
  E.move(s, u.id, T(5, 0)); assert.equal(s.locks[T(5, 0)], 0);
  E.endTurn(s); const k = s.P[0].keys; E.endTurn(s);
  assert.equal(s.P[0].keys, k + 4);
});
test('abilities: freeze, poison, thorns, shove, sweep, boom', () => {
  let s = game(), a = put(s, 'chill', 0, T(3, 1)), b = put(s, 'molar', 1, T(4, 1));
  E.attack(s, a.id, b.at); E.endTurn(s);
  assert.equal(E.move(s, b.id, T(5, 1)), null); E.endTurn(s); E.endTurn(s);
  assert.ok(E.move(s, b.id, T(5, 1)), 'thaws after one turn');

  s = game(); a = put(s, 'crumb', 0, T(3, 1)); b = put(s, 'prickle', 1, T(4, 1));
  E.attack(s, a.id, b.at); assert.equal(a.hp, a.max - 90);
  const hp = b.hp; E.endTurn(s); assert.equal(b.hp, hp - 70);

  s = game(); a = put(s, 'hoover', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1));
  E.attack(s, a.id, b.at); assert.equal(b.at, T(5, 1));

  s = game(); a = put(s, 'tub', 0, T(4, 1)); b = put(s, 'molar', 1, T(5, 1)); const c = put(s, 'ticktock', 1, T(3, 1), { hp: 900, max: 900 }), d = put(s, 'sock', 1, T(2, 1));
  E.attack(s, a.id, b.at);
  assert.equal(b.hp, b.max - a.atk); assert.equal(c.hp, 900 - a.atk);
  assert.equal(d.hp, d.max, 'not next to the tub');
  c.hp = 1; a.acted = false; E.attack(s, a.id, c.at);
  assert.equal(d.hp, d.max - 160); assert.equal(a.hp, a.max - 220); // the blast, and the ghost's 60
});
test('machines cannot be poisoned', () => {
  const s = game(), a = put(s, 'crumb', 0, T(3, 1)), b = put(s, 'tin', 1, T(4, 1));
  E.attack(s, a.id, b.at); assert.equal(b.poison, 0);
});
test('smashing the heart wins', () => {
  const s = game(), u = put(s, 'ted', 0, T(8, 3)); s.P[1].heart = 100;
  const ev = E.attack(s, u.id, E.heartTile(s, 1));
  assert.equal(s.over.win, 0); assert.equal(ev.at(-1).t, 'over');
});
test('AI matches always finish, stay legal, and favour neither side much', () => {
  let n = 0, first = 0;
  for (const m in E.MAPS) for (let g = 0; g < 40; g++) {
    const rnd = seed(g * 7 + 3), pick = () => all.slice().sort(() => rnd() - 0.5).slice(0, 8), s = game(m, rnd, pick(), pick());
    for (let i = 0; !s.over; i++) {
      assert.ok(i < 1500, 'match never ended');
      assert.ok(E.act(s, E.think(s, 0.1, rnd)), 'AI made an illegal move');
      const seats = s.units.map(u => u.at); assert.equal(new Set(seats).size, seats.length);
      JSON.stringify(s);
    }
    n++; first += s.over.win === 0;
  }
  assert.ok(first / n > 0.35 && first / n < 0.65, 'first player wins ' + first / n);
});
test('new abilities: padding, snare, pull, chain, finish, reflect, hatch, gobble', () => {
  let s = game(), a = put(s, 'sock', 0, T(3, 1)), b = put(s, 'knit', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(b.hp, b.max - (a.atk - 40));
  s = game(); a = put(s, 'web', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1)); E.attack(s, a.id, b.at); E.endTurn(s);
  assert.equal(E.move(s, b.id, T(5, 1)), null); assert.ok(E.targets(s, b).includes(a.at), 'snared creatures can still attack'); E.endTurn(s); E.endTurn(s); assert.ok(E.move(s, b.id, T(5, 1)));
  s = game(); a = put(s, 'ringer', 0, T(2, 1)); b = put(s, 'molar', 1, T(5, 1)); E.attack(s, a.id, b.at); assert.equal(E.dist(a.at, b.at), 2);
  s = game(); a = put(s, 'plug', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1)); const c = put(s, 'sock', 1, T(5, 1)); E.attack(s, a.id, b.at); assert.equal(c.hp, c.max - Math.round(a.atk / 2));
  s = game(); a = put(s, 'snip', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1), { hp: 500 }); E.attack(s, a.id, b.at); assert.equal(b.hp, 500 - a.atk - 150);
  s = game(); a = put(s, 'peeper', 0, T(2, 1)); b = put(s, 'nell', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(a.hp, a.max - Math.round(a.atk / 3));
  s = game(); a = put(s, 'bed', 0, T(3, 1), { hp: 900 }); b = put(s, 'manor', 1, T(4, 1), { hp: 100 }); const at = b.at; E.attack(s, a.id, at);
  assert.equal(a.hp, 1300); assert.deepEqual([E.unitAt(s, at).k, E.unitAt(s, at).p, E.unitAt(s, at).fresh], ['moth', 1, true]);
});
test('grow, dodge, rage, twice, burn, guard, quake', () => {
  let s = game(), a = put(s, 'sprout', 0, T(3, 1)), b; for (let k = 0; k < 14; k++) E.endTurn(s); assert.equal(a.atk, C.sprout.atk + 100);
  s = game(); a = put(s, 'crumb', 0, T(3, 1)); b = put(s, 'sheet', 1, T(4, 1)); let ev = E.attack(s, a.id, b.at); assert.equal(b.hp, b.max); assert.ok(!b.poison && ev.some(e => e.t === 'miss')); a.acted = false; E.attack(s, a.id, b.at); assert.equal(b.hp, b.max - a.atk);
  s = game(); a = put(s, 'doll', 0, T(3, 1), { hp: C.doll.hp / 2 }); b = put(s, 'molar', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(b.hp, b.max - C.doll.atk - 70);
  s = game(); a = put(s, 'cuckoo', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(b.hp, b.max - Math.round(a.atk * 1.5));
  s = game(); a = put(s, 'cuckoo', 0, T(3, 1)); b = put(s, 'sheet', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(b.hp, b.max - Math.round(a.atk / 2));
  s = game(); a = put(s, 'toast', 0, T(3, 1)); b = put(s, 'plug', 1, T(4, 1)); E.attack(s, a.id, b.at); E.endTurn(s); assert.equal(b.hp, b.max - a.atk - 70);
  s = game(); a = put(s, 'piano', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1)); const c = put(s, 'bin', 1, T(5, 1)); E.attack(s, a.id, b.at); assert.equal(b.hp, b.max - (a.atk - 60)); assert.equal(c.hp, c.max - Math.round(a.atk / 2));
});
test('sneak, undead, pierce, ambush, weaken, swap, storm, fling', () => {
  let s = game(), a = put(s, 'peeper', 0, T(2, 1)), b = put(s, 'dust', 1, T(4, 1)), c; assert.ok(!E.targets(s, a).includes(b.at)); a.at = T(3, 1); assert.ok(E.targets(s, a).includes(b.at));
  s = game(); a = put(s, 'ted', 0, T(3, 1)); b = put(s, 'fish', 1, T(4, 1), { hp: 300 }); let ev = E.attack(s, a.id, b.at); assert.ok(ev.some(e => e.t === 'rise') && s.units.includes(b)); assert.equal(b.hp, Math.round(b.max * 0.08) * 5); a.acted = false; E.attack(s, a.id, b.at); assert.ok(!s.units.includes(b));
  s = game(); a = put(s, 'kettle', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1)); c = put(s, 'bin', 1, T(5, 1)); E.attack(s, a.id, b.at); assert.equal(b.max - b.hp, a.atk - 60); assert.equal(c.max - c.hp, a.atk);
  s = game(); a = put(s, 'coat', 0, T(3, 1)); b = put(s, 'ted', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(b.max - b.hp, a.atk + 200); a.acted = false; E.attack(s, a.id, b.at); assert.equal(b.max - b.hp, 2 * a.atk + 200);
  s = game(); a = put(s, 'tv', 0, T(3, 1)); b = put(s, 'dust', 1, T(4, 1), { hp: 900, max: 900 }); E.attack(s, a.id, b.at); assert.equal(b.atk, C.dust.atk - 60); a.acted = false; a.cool = 0; E.attack(s, a.id, b.at); assert.equal(b.atk, 40);
  s = game(); a = put(s, 'hat', 0, T(3, 1)); b = put(s, 'ted', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.deepEqual([a.at, b.at], [T(4, 1), T(3, 1)]);
  s = game(); a = put(s, 'snow', 1, T(3, 1)); b = put(s, 'ted', 0, T(5, 1)); c = put(s, 'ted', 0, T(6, 1)); E.endTurn(s); assert.deepEqual([b.max - b.hp, c.max - c.hp], [60, 0]);
  s = game(); a = put(s, 'washer', 0, T(3, 1)); b = put(s, 'ted', 1, T(4, 1)); ev = E.attack(s, a.id, b.at); assert.equal(b.max - b.hp, a.atk); assert.ok(ev.some(e => e.t === 'shove')); assert.equal(b.at, T(5, 1));
});

test('every card works once a battle', () => {
  const s = game(), all = [...s.P[0].hand, ...s.P[0].deck], used = [];
  for (let n = 8; n > 0; n--) {
    s.P[0].keys = 9; s.units = []; const k = s.P[0].hand[0], left = s.P[0].hand.length + s.P[0].deck.length; assert.equal(left, n);
    assert.ok(E.summon(s, 0, E.openHoles(s)[0])); used.push(k); assert.ok(![...s.P[0].hand, ...s.P[0].deck].includes(k));
  }
  assert.deepEqual(used.sort(), all.sort()); assert.equal(E.summon(s, 0, E.openHoles(s)[0]), null); assert.equal(E.think(s)?.summon, undefined);
});

test('the undead: curse, turn, charge, vamp, raise, grave', () => {
  let s = game(), a = put(s, 'ted', 0, T(3, 1)), b = put(s, 'tut', 1, T(4, 1), { hp: 50 }); E.attack(s, a.id, b.at); assert.equal(a.max - a.hp, 220); assert.ok(!s.units.includes(b));
  s = game(); a = put(s, 'grub', 0, T(3, 1)); b = put(s, 'molar', 1, T(4, 1), { hp: 50 }); E.attack(s, a.id, b.at); const c = E.unitAt(s, T(4, 1)); assert.deepEqual([c.k, c.p, c.hp, c.fresh], ['molar', 0, Math.round(C.molar.hp * 0.07) * 5, true]);
  s = game(); a = put(s, 'nod', 0, T(3, 1)); b = put(s, 'molar', 1, T(6, 1)); const to = E.stops(E.reach(s, a)).find(i => E.dist(i, b.at) === 1), ran = E.move(s, a.id, to)[0].path.length - 1; E.attack(s, a.id, b.at); assert.equal(b.max - b.hp, C.nod.atk + 40 * ran);
  s = game(); a = put(s, 'sheep', 0, T(3, 1), { hp: 100 }); b = put(s, 'ted', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(a.hp, 100 + a.atk);
  s = game(); a = put(s, 'tome', 1, T(4, 1)); for (let n = 0; n < 6; n++) E.endTurn(s); assert.equal(s.units.filter(u => u.k === 'fetch' && u.p === 1).length, 2);
  s = game(); a = put(s, 'closet', 0, T(3, 1)); b = put(s, 'dust', 1, T(4, 1)); E.attack(s, a.id, b.at); assert.equal(a.atk, C.closet.atk + 40);
});

test('horse and rider side by side become The Dullahan', () => {
  let s = game(), a = put(s, 'rider', 0, T(2, 1), { hp: 300 }), b = put(s, 'nag', 0, T(6, 1)), foe = put(s, 'ted', 1, T(4, 2));
  const to = E.stops(E.reach(s, b)).find(i => E.dist(i, a.at) === 1), ev = E.move(s, b.id, to), n = E.unitAt(s, to);
  assert.ok(ev.some(e => e.t === 'join' && e.id2 === a.id)); assert.ok(!s.units.includes(a)); assert.equal(E.crew(s, 0), 1);
  assert.deepEqual([n.k, n.hp, n.max, n.atk], ['nod', 300 + C.nag.hp + 200, C.rider.hp + C.nag.hp + 200, C.rider.atk + C.nag.atk + 60]);
  foe.at = E.NB[to].find(i => i >= 0 && !E.unitAt(s, i)); foe.hp = foe.max = 3000; const ran = n.ran; E.attack(s, n.id, foe.at); assert.equal(3000 - foe.hp, n.atk + 40 * ran);
  // An enemy's horse is no good to him.
  s = game(); a = put(s, 'rider', 0, T(2, 1)); put(s, 'nag', 1, T(5, 1)); E.move(s, a.id, T(3, 1)); assert.equal(a.k, 'rider');
});

test('an ability rests for its turns, the plain attack does not', () => {
  const s = game(), a = put(s, 'chill', 0, T(3, 1)), b = put(s, 'ted', 1, T(4, 1), { hp: 5000, max: 5000 }), froze = () => { b.frozen = 0; a.acted = false; const ev = E.attack(s, a.id, b.at); assert.equal(ev.filter(e => e.t === 'hurt').length, 1); return b.frozen === 1; }, round = () => { E.endTurn(s); E.endTurn(s); };
  assert.ok(froze()); round(); assert.equal(a.cool, 2); assert.ok(!froze()); round(); assert.ok(!froze()); round(); assert.equal(a.cool, 0); assert.ok(froze());
});

E.MAPS.ground = { name: 'Grounds', cap: 8, rows: ['a.........b', '..~~..~~..', '..^.@.@.^..', 'A...xx...B', '..%.....%..', '..........', 'a.........b'] };
test('swamp takes two steps, and flyers ignore it', () => {
  const s = game('ground'), u = put(s, 'crumb', 0, T(1, 1)), r = E.reach(s, u); // two steps a turn
  assert.ok(r.has(T(2, 1)) && !r.has(T(3, 1)));
  const f = put(s, 'brolly', 0, T(1, 5)); f.at = T(1, 1); u.at = T(0, 5); assert.ok(E.reach(s, f).has(T(4, 1)));
});
test('lava burns whoever stops there and again at the start of their turn, and can kill', () => {
  const s = game('ground'), u = put(s, 'sock', 0, T(1, 2)), full = u.hp; E.move(s, u.id, T(2, 2)); assert.equal(full - u.hp, 100);
  E.endTurn(s); E.endTurn(s); assert.equal(full - u.hp, 200);
  u.hp = 90; const n = s.units.length, w = put(s, 'crumb', 0, T(1, 2), { hp: 50 }); u.at = T(5, 6); const ev = E.move(s, w.id, T(2, 2));
  assert.ok(ev.some(e => e.t === 'die')); assert.equal(s.units.length, n);
});
test('possessed appliances are ghosts, robots are machines, and only ghosts of the two can be poisoned', () => {
  const G = ['ticktock', 'hoover', 'chill', 'ringer', 'plug', 'cuckoo', 'toast', 'tv', 'washer', 'jack', 'kettle', 'piano', 'sheet'], M = ['tin', 'scrap', 'rat', 'rex', 'bolt'];
  assert.deepEqual(Object.keys(E.CREATURES).filter(k => E.CREATURES[k].fam === 'ghost').sort(), G.sort()); assert.deepEqual(Object.keys(E.CREATURES).filter(k => E.CREATURES[k].fam === 'machine').sort(), M.sort());
  const hit = k => { const s = game(), a = put(s, 'crumb', 0, T(3, 1)), b = put(s, k, 1, T(4, 1)); E.attack(s, a.id, b.at); const n = b.poison; b.at = T(8, 5); return n; };
  for (const k of M) assert.equal(hit(k), 0, k); for (const k of G) if (k !== 'sheet') assert.equal(hit(k), 3, k); // the first hit goes through a sheet
  assert.equal(hit('peeper'), 3);
});
test('poison ground poisons, but not machines', () => {
  const s = game('ground'), u = put(s, 'sock', 0, T(1, 4)); E.move(s, u.id, T(2, 4)); assert.equal(u.poison, 3);
  const m = put(s, 'tin', 0, T(7, 4)); E.move(s, m.id, T(8, 4)); assert.equal(m.poison, 0);
});
test('poison takes 123 a turn from a ghost and 70 from the rest; fire takes 70 from both', () => {
  for (const [k, burn, n] of [['tv', false, 123], ['molar', false, 70], ['tv', true, 70]]) { const s = game(), u = put(s, k, 1, T(5, 1), { poison: 3, burn }); put(s, 'bed', 0, T(2, 1)); E.endTurn(s); assert.equal(u.max - u.hp, n, k); }
});
test('whoever smashes a ghost takes 60, from any distance; poison and shoves off the board bring no revenge', () => {
  const s = game(), a = put(s, 'peeper', 0, T(3, 1)), g = put(s, 'tv', 1, T(5, 1), { hp: 10 }); put(s, 'bed', 1, T(8, 5));
  const ev = E.attack(s, a.id, g.at); assert.ok(ev.some(e => e.t === 'hurt' && e.id === a.id && e.why === 'haunt' && e.n === 60)); assert.equal(a.hp, a.max - 60);
  const z = game(), b = put(z, 'peeper', 0, T(3, 1)), h = put(z, 'tv', 1, T(5, 1)); E.attack(z, b.id, h.at); assert.equal(b.hp, b.max); // it lived
  const y = game(), c = put(y, 'peeper', 0, T(3, 1)), p = put(y, 'tv', 1, T(5, 1), { hp: 10, poison: 2 }); put(y, 'bed', 1, T(8, 5)); E.endTurn(y); assert.ok(!y.units.includes(p)); assert.equal(c.hp, c.max);
  const x = game(), d = put(x, 'peeper', 0, T(3, 1), { hp: 50 }), q = put(x, 'tv', 1, T(5, 1), { hp: 10 }); put(x, 'bed', 1, T(8, 5)); put(x, 'bed', 0, T(1, 5)); E.attack(x, d.id, q.at); assert.ok(!x.units.includes(d) && !x.units.includes(q) && !x.over);
});
test('a shove into the abyss kills at once and for good; walkers can\u2019t step in, and it never shoves a flyer in', () => {
  const s = game('ground'), u = put(s, 'hoover', 0, T(2, 2)), v = put(s, 'ted', 1, T(3, 2));
  assert.ok(!E.reach(s, u).has(T(4, 2)));
  const ev = E.attack(s, u.id, v.at); assert.ok(ev.some(e => e.t === 'die' && e.fell)); assert.ok(!s.units.includes(v));
  const f = put(s, 'needle', 1, T(3, 2)), hp = f.hp; u.acted = false; E.attack(s, u.id, f.at); assert.ok(s.units.includes(f)); assert.equal(hp - f.hp, u.atk + 100);
});
test('claiming a socket zaps the rival shard once, and can win the match', () => {
  const s = game(), u = put(s, 'sock', 0, T(4, 0)), h = s.P[1].heart, ev = E.move(s, u.id, T(5, 0));
  assert.equal(s.P[1].heart, h - E.ZAP); assert.equal(ev.find(e => e.t === 'heart').from, T(5, 0));
  const w = game(), v = put(w, 'sock', 0, T(4, 0)); w.P[1].heart = 30; E.move(w, v.id, T(5, 0));
  assert.equal(w.P[1].heart, 0); assert.equal(w.over.win, 0);
  const k = game(), x = put(k, 'sock', 0, T(4, 0)); k.locks[T(5, 0)] = 0; E.move(k, x.id, T(5, 0)); assert.equal(k.P[1].heart, h);
});
test('a socket only hurts the shard when it puts the player ahead', () => {
  const claim = own => { const s = game('quilt'), l = Object.keys(s.locks).map(Number), i = l.find(j => E.NB[j].some(n => n >= 0 && !(n in s.locks) && E.at(s.map, n) === '.')), from = E.NB[i].find(n => n >= 0 && !(n in s.locks) && E.at(s.map, n) === '.'); let q = 0; for (const j of l) if (j !== i && q < own.length) s.locks[j] = own[q++]; const u = put(s, 'sock', 0, from), h = s.P[1].heart, ev = E.move(s, u.id, i); return [h - s.P[1].heart, ev.find(e => e.t === 'lock').d]; };
  assert.deepEqual(claim([]), [100, 1]); assert.deepEqual(claim([1]), [0, 0]); assert.deepEqual(claim([1, 1]), [0, -1]); assert.deepEqual(claim([0, 1]), [100, 1]);
  const s = game(), u = put(s, 'sock', 0, T(4, 0)); s.locks[T(5, 0)] = 1; const h = s.P[1].heart; E.move(s, u.id, T(5, 0)); assert.equal(h - s.P[1].heart, 100, 'taking the rival\u2019s only one swings the lead');
});
test('sockets held keep hurting the rival shard every round until the rival takes them back', () => {
  const round = (own, turns = 1) => { const s = game('quilt'), l = Object.keys(s.locks); own.forEach((p, i) => (s.locks[l[i]] = p)); put(s, 'sock', 0, T(1, 1)); put(s, 'sock', 1, T(9, 5)); const h = s.P.map(p => p.heart); let ev; for (let i = 0; i < turns * 2; i++) ev = E.endTurn(s); return [h[0] - s.P[0].heart, h[1] - s.P[1].heart, ev, l, s]; };
  assert.deepEqual(round([0, 0]).slice(0, 2), [0, 200]); assert.deepEqual(round([0]).slice(0, 2), [0, 100]); assert.deepEqual(round([0, 0], 3).slice(0, 2), [0, 600]);
  assert.deepEqual(round([0, 1]).slice(0, 2), [0, 0], 'level'); assert.deepEqual(round([1, 1, 0]).slice(0, 2), [100, 0]); assert.deepEqual(round([0, 0, 0, 0, 0]).slice(0, 2), [0, 200], 'never more than 200');
  const [, , ev, l] = round([0, 0]), e = ev.find(e => e.t === 'heart'); assert.equal(e.from, +l[0]); assert.equal(e.n, 200);
  const s = game('quilt'), k = Object.keys(s.locks); s.locks[k[0]] = s.locks[k[1]] = 0; s.P[1].heart = 150; E.endTurn(s); E.endTurn(s); assert.deepEqual([s.P[1].heart, s.over.win, s.over.why], [0, 0, 'heart']);
});
test('a skill that rests can be saved with a plain attack', () => {
  const s = game(), u = put(s, 'chill', 0, T(4, 3)), v = put(s, 'ted', 1, T(5, 3)); u.fresh = v.fresh = false;
  E.attack(s, u.id, v.at, true); assert.equal(v.frozen || 0, 0); assert.equal(u.cool || 0, 0); assert.ok(v.hp < v.max);
  u.acted = false; E.attack(s, u.id, v.at); assert.equal(v.frozen, 1); assert.ok(u.cool > 0);
  const p = game(), a = put(p, 'crumb', 0, T(4, 3)), b = put(p, 'ted', 1, T(5, 3)); a.fresh = false; E.attack(p, a.id, b.at, true); assert.equal(b.poison, 3);
});
test('two actions a turn: any mix of moves and attacks, then no more until next turn', () => {
  let s = game(), a = put(s, 'sock', 0, T(3, 3)), b = put(s, 'ted', 1, T(4, 3), { hp: 5000, max: 5000 });
  assert.ok(E.attack(s, a.id, b.at)); assert.equal(E.left(a), 1); assert.ok(E.attack(s, a.id, b.at)); assert.equal(E.left(a), 0);
  assert.equal(E.attack(s, a.id, b.at), null); assert.equal(E.stops(E.reach(s, a)).length, 1);
  E.endTurn(s); E.endTurn(s); assert.equal(E.left(a), 2);
  const step = () => E.move(s, a.id, E.stops(E.reach(s, a)).find(i => i !== a.at)); assert.ok(step()); assert.ok(step()); assert.equal(E.left(a), 0); assert.equal(E.mayAttack(a), false);
});
test('the first hand always holds a card the player can afford', () => {
  for (let i = 0; i < 200; i++) { const t = ['molar', 'jack', 'prickle', 'waxy', 'brolly', 'ted', 'bed', 'sock'], s = E.create({ map: 'pillow', players: [{ name: 'a', team: t }, { name: 'b', team: t }] }); assert.ok(s.P[0].hand.some(k => E.CREATURES[k].cost <= s.P[0].keys)); }
});
test('a player with no creature on the board and none left to summon loses', () => {
  const duel = o => { const s = game(), a = put(s, 'ted', 0, T(3, 1)), b = put(s, 'dust', 1, T(4, 1), { hp: 10 }); Object.assign(s.P[1], o); const ev = E.attack(s, a.id, b.at); return [s.over, ev.at(-1).t]; };
  assert.deepEqual(duel({ hand: [], deck: [] }), [{ win: 0, why: 'out' }, 'over']);
  assert.equal(duel({})[0], null, 'cards in hand: play on');
  assert.deepEqual(duel({ hand: ['ted'], deck: [], keys: 1, reserve: 0 })[0], { win: 0, why: 'out' }, 'a card nobody can ever pay for does not count');
  assert.equal(duel({ hand: ['ted'], deck: [], keys: 0, reserve: 9 })[0], null, 'more puzzle pieces are coming');
  const s = game(), a = put(s, 'crumb', 0, T(3, 1)); put(s, 'sock', 1, T(6, 1)); a.hp = 50; a.poison = 1; s.P[0].hand = []; s.P[0].deck = []; E.endTurn(s); E.endTurn(s); assert.deepEqual(s.over, { win: 1, why: 'out' }, 'poison can finish it');
});
test('Night Mare hits harder the farther she gallops', () => {
  const s = game(), a = put(s, 'nag', 0, T(3, 1)), b = put(s, 'molar', 1, T(6, 1)), to = E.stops(E.reach(s, a)).find(i => E.dist(i, b.at) === 1), ran = E.move(s, a.id, to)[0].path.length - 1; E.attack(s, a.id, b.at); assert.ok(ran > 0); assert.equal(b.max - b.hp, C.nag.atk + 30 * ran);
  a.acted = false; const hp = b.hp; E.attack(s, a.id, b.at); assert.equal(hp - b.hp, C.nag.atk, 'standing still: the plain bite');
});
test('Kite Wyrm sets the hex on fire from two away: 100 to whoever starts a turn or stops there, until the rival\u2019s next turn ends', () => {
  const s = game(), k = put(s, 'kite', 0, T(3, 1)), o = put(s, 'bed', 1, T(5, 1)); assert.equal(E.dist(k.at, o.at), 2);
  assert.ok(E.attack(s, k.id, o.at).some(e => e.t === 'fire' && e.at === o.at)); assert.ok(E.burning(s, o.at) && !o.poison); const hp = o.hp, i = o.at; assert.equal(k.cool, 3); // rests two turns
  E.endTurn(s); assert.equal(o.hp, hp - 100);
  o.at = T(8, 5); const fly = put(s, 'moth', 1, T(6, 1)); E.move(s, fly.id, i); assert.equal(fly.max - fly.hp, 100);
  assert.ok(E.endTurn(s).some(e => e.t === 'fire' && e.at === i && !e.n)); assert.ok(!E.burning(s, i)); const was = fly.hp; E.endTurn(s); assert.equal(fly.hp, was);
  const z = game(), k2 = put(z, 'kite', 0, T(3, 1)), o2 = put(z, 'bed', 1, T(5, 1)); E.attack(z, k2.id, o2.at, true); assert.ok(!E.burning(z, o2.at)); // a plain attack lights nothing
  const old = game(); delete old.fires; E.endTurn(old); // matches saved before there was fire
});
test('an enemy Rattlewing smashes becomes an egg, which hatches two turns later unless it is smashed', () => {
  const kill = () => { const s = game(), a = put(s, 'rattle', 0, T(3, 1)), b = put(s, 'molar', 1, T(4, 1), { hp: 50 }); E.attack(s, a.id, b.at); return [s, E.unitAt(s, T(4, 1))]; };
  const [s, egg] = kill(); assert.deepEqual([egg.k, egg.p, egg.cool, egg.hp], ['egg', 0, 2, 150]);
  E.endTurn(s); E.endTurn(s); assert.deepEqual([egg.k, egg.cool], ['egg', 1]); assert.equal(E.targets(s, egg).length, 0); assert.equal(E.stops(E.reach(s, egg)).filter(i => i !== egg.at).length, 0);
  E.endTurn(s); assert.ok(E.endTurn(s).some(e => e.t === 'hatch' && e.id === egg.id)); assert.deepEqual([egg.k, egg.hp, egg.max, egg.atk], ['whelp', 160, 160, 90]); assert.ok(E.stops(E.reach(s, egg)).length > 1);
  const [z, e2] = kill(), foe = put(z, 'ted', 1, T(5, 1)); E.endTurn(z); E.attack(z, foe.id, e2.at); for (let n = 0; n < 4; n++) E.endTurn(z); assert.ok(!z.units.some(u => u.k === 'egg' || u.k === 'whelp'));
  assert.ok(!E.CARDS.includes('egg') && !E.CARDS.includes('whelp'));
});
test('Jackpop lobs three hexes, not four', () => { assert.equal(E.CREATURES.jack.rng, 3); });

test('Peekabox brings one puzzle piece every second turn, on top of the usual ones', () => {
  const s = E.create({ players: [{ name: 'a', team: ['gift', ...all.filter(k => k !== 'gift').slice(0, 7)] }, { name: 'b', team: all.slice(8, 16) }] }), P = s.P[0], h = P.hand.indexOf('gift');
  if (h < 0) P.hand[0] = 'gift'; P.keys = 9; E.summon(s, P.hand.indexOf('gift'), E.openHoles(s)[0]); const u = s.units[0], extra = [];
  for (let i = 0; i < 5; i++) { E.endTurn(s); const k = P.keys, r = P.reserve; E.endTurn(s); extra.push(P.keys - k - (r - P.reserve)); if (i === 2) u.frozen = 1; }
  assert.deepEqual(extra, [0, 1, 0, 0, 1]); // frozen on the fourth turn: the piece comes a turn later
});

test('Future Tense wins back half of what he lost since his last turn', () => {
  const s = E.create({ players: [0, 1].map(() => ({ name: 'a', team: all.slice(0, 8) })) }), u = { id: 901, k: 'tense', p: 0, at: 40, hp: 520, max: 520, atk: 180, lv: 1, frozen: 0, poison: 0 }; s.units.push(u);
  const round = lost => { E.endTurn(s); u.hp -= lost; return E.endTurn(s).filter(e => e.t === 'heal'); };
  assert.deepEqual(round(200), [{ t: 'heal', id: 901, n: 100, hp: 420 }]); assert.deepEqual(round(0), [], 'old wounds stay'); assert.equal(round(100)[0].hp, 370);
  u.frozen = 1; assert.deepEqual(round(100), [], 'not while frozen'); assert.equal(u.hp, 270);
});

test('Rusty v2 electrifies what runs on power, and only then rests', () => {
  for (const [k, on] of [['tin', true], ['hoover', true], ['molar', false], ['plug', false]]) {
    const s = E.create({ players: [0, 1].map(() => ({ name: 'a', team: all.slice(0, 8) })) }), a = E.NB[40].find(j => j >= 0), mk = (id, k, p, at) => { const st = E.stat(k, 1); s.units.push({ id, k, p, at, hp: 5000, max: 5000, atk: st.atk, lv: 1, frozen: 0, poison: 0 }); return s.units[s.units.length - 1]; };
    const u = mk(901, 'bolt', 0, 40), o = mk(902, k, 1, a), ev = E.attack(s, 901, a);
    assert.equal(5000 - o.hp, C.bolt.atk + (on ? 100 : 0) - (k === 'tin' ? 40 : 0), k); assert.equal(!!o.frozen, on); assert.equal(!!u.cool, on); assert.equal(ev.some(e => e.s === 'shocked'), on);
    if (on) { E.endTurn(s); assert.equal(o.frozen, 2); assert.ok(!E.mayAttack(o)); E.endTurn(s); assert.ok(!o.frozen && !o.zap); }
  }
});

test('Big Ted rushes in a straight line, once, and rests', () => {
  const s = game(), free = d => { for (let i = 0; i < E.W * E.H; i++) { const l = [i]; for (let n = 0; n < 4; n++) l.push(E.NB[l[n]] ? E.NB[l[n]][d] : -1); if (l.slice(0, 4).every(j => j >= 0 && '.'.includes(E.at(s.map, j)))) return l; } };
  const l = free(0), u = put(s, 'ted', 0, l[0]), v = put(s, 'bed', 1, l[3]); assert.ok(E.targets(s, u).includes(v.at));
  const ev = E.attack(s, u.id, v.at); assert.equal(ev[0].t, 'dash'); assert.deepEqual(ev[0].path, l.slice(0, 3)); assert.equal(u.at, l[2]); assert.equal(v.max - v.hp, u.atk); assert.equal(E.left(u), 0); assert.equal(u.cool, 3);
  u.acted = u.moved = false; u.used = 0; u.at = l[0]; assert.ok(!E.targets(s, u).includes(v.at), 'resting');
  u.cool = 0; const w = put(s, 'sock', 0, l[1]); assert.ok(!E.targets(s, u).includes(v.at), 'someone stands in the way'); s.units.splice(s.units.indexOf(w), 1);
  u.snared = 1; assert.ok(!E.targets(s, u).includes(v.at), 'snared'); u.snared = 0;
  v.at = l[1]; E.attack(s, u.id, v.at); assert.equal(u.cool, 0, 'a hit next to him saves the rush'); assert.equal(u.at, l[0]);
});
