const test = require('node:test'), assert = require('node:assert');
const C = require('./cave.js');

// Everywhere you can get to from the lift, and everywhere the lift can be got back to from.
function both(c, sx, sy) {
  const g = C.graph(c), from = new Set([sx + ',' + sy]), q = [[sx, sy]], back = new Map();
  while (q.length) { const [x, y] = q.pop(), me = x + ',' + y; for (const [a, b] of g.next(x, y)) { const k = a + ',' + b; if (!back.has(k)) back.set(k, []); back.get(k).push(me); if (!from.has(k)) { from.add(k); q.push([a, b]); } } }
  const home = new Set([sx + ',' + sy]), r = [...home]; while (r.length) for (const k of back.get(r.pop()) || []) if (!home.has(k)) { home.add(k); r.push(k); }
  return { from, home };
}

test('the world maker: a name always gives the same world, and every setting stays fair', () => {
  assert.deepEqual(C.build(C.seedOf('Old Hollow')), C.build(C.seedOf(' old hollow '))); assert.notEqual(C.seedOf('a'), C.seedOf('b'));
  const tally = {}; const sets = [{}]; for (const k of ['shape', 'relics', 'creatures', 'dangers']) for (const v of [-1, 1]) sets.push({ [k]: v });
  sets.push({ shape: -1, relics: 1, creatures: 1, dangers: 1 }, { shape: 1, relics: -1, creatures: -1, dangers: -1 }, { shape: 1, relics: 1, creatures: 1, dangers: 1 }, { shape: -1, relics: -1, creatures: -1, dangers: -1 });
  for (const o of sets) for (let s = 1; s <= 60; s++) {
    const c = C.build(s, o), at = JSON.stringify(o) + ' cave ' + s, home = [Math.floor(c.lift.x), c.lift.y - 1], { from, home: back } = both(c, ...home), t = tally[JSON.stringify(o)] = tally[JSON.stringify(o)] || { relics: 0, creatures: 0, dangers: 0, cells: 0 };
    for (const p of [...c.relics, ...c.pages, ...c.nooks]) { const x = Math.floor(p.x), y = p.y - 1; assert.ok(from.has(x + ',' + y), `${at}: cannot reach ${x},${y}`); assert.ok(back.has(x + ',' + y), `${at}: cannot return from ${x},${y}`); }
    for (const p of [...c.creatures.filter(q => q.kind !== 'giant'), ...c.items, ...c.weeds]) { const x = Math.floor(p.x); assert.ok(C.solid(c, x, p.y) && !C.solid(c, x, p.y - 1), `${at}: ${JSON.stringify(p)}`); }
    assert.equal(c.pages.length, 5, at); assert.equal(c.creatures.filter(q => q.kind === 'giant').length, 5);
    t.relics += c.relics.length; t.creatures += c.creatures.length; t.dangers += c.thorns.length + c.rocks.length + c.weeds.length; t.cells += c.cells.filter(v => v !== C.ROCK).length;
  }
  for (const k of ['relics', 'creatures', 'dangers']) assert.ok(tally[JSON.stringify({ [k]: -1 })][k] < tally['{}'][k] && tally['{}'][k] < tally[JSON.stringify({ [k]: 1 })][k], k + ' setting changes the world');
  assert.ok(tally['{"shape":-1}'].cells < tally['{}'].cells && tally['{}'].cells < tally['{"shape":1}'].cells);
});
