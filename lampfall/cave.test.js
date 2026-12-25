const test = require('node:test'), assert = require('node:assert');
const C = require('./cave.js');

// Everywhere you can get to from the lift, and everywhere the lift can be got back to from.
function both(c, sx, sy) {
  const g = C.graph(c), from = new Set([sx + ',' + sy]), q = [[sx, sy]], back = new Map();
  while (q.length) { const [x, y] = q.pop(), me = x + ',' + y; for (const [a, b] of g.next(x, y)) { const k = a + ',' + b; if (!back.has(k)) back.set(k, []); back.get(k).push(me); if (!from.has(k)) { from.add(k); q.push([a, b]); } } }
  const home = new Set([sx + ',' + sy]), r = [...home]; while (r.length) for (const k of back.get(r.pop()) || []) if (!home.has(k)) { home.add(k); r.push(k); }
  return { from, home };
}
test('same number, same cave', () => assert.deepEqual(C.build(7), C.build(7)));

test('in 300 caves every relic can be fetched and carried home', () => {
  let count = 0, traders = 0;
  for (let s = 1; s <= 300; s++) {
    const c = C.build(s), home = [Math.floor(c.lift.x), c.lift.y - 1], { from, home: back } = both(c, ...home);
    assert.equal(c.relics.filter(p => p.final).length, 1, 'cave ' + s);
    for (const p of c.relics) {
      const x = Math.floor(p.x), y = p.y - 1;
      assert.ok(from.has(x + ',' + y), `cave ${s}: cannot reach relic ${x},${y} final=${p.final}`);
      assert.ok(back.has(x + ',' + y), `cave ${s}: cannot return from ${x},${y}`);
    }
    assert.deepEqual(c.pages.map(q => C.layerAt(q.y - 1)), [0, 1, 2, 3, 4], 'one page in each layer, cave ' + s);
    for (const q of c.pages) assert.ok(from.has(Math.floor(q.x) + ',' + (q.y - 1)), `cave ${s}: cannot reach page ${q.n}`);
    assert.deepEqual(c.creatures.filter(q => q.kind === 'giant').map(q => [q.n, q.room]), [[0, 2], [1, 5], [2, 8], [3, 11], [4, 14]]);
    traders += c.nooks.length;
    for (const q of c.nooks) { const x = Math.floor(q.x); assert.ok(from.has(x + ',' + (q.y - 1)), `cave ${s}: cannot reach the safe room on floor ${q.room}`); assert.ok(back.has(x + ',' + (q.y - 1)), `cave ${s}: cannot leave the safe room`); }
    count += c.relics.length;
  }
  assert.ok(count / 300 > 14 && count / 300 < 40, 'relics per cave ' + count / 300);
  assert.ok(traders / 300 > 2, 'safe rooms per cave ' + traders / 300);
});

test('things stand on solid ground, not inside it', () => {
  for (let s = 1; s <= 100; s++) {
    const c = C.build(s);
    for (const o of [...c.relics, ...c.items, ...c.camps, ...c.creatures.filter(q => q.kind !== 'giant'), c.lift, ...c.thorns, ...c.weeds, ...c.nooks]) {
      const x = Math.floor(o.x);
      assert.ok(C.solid(c, x, o.y), `cave ${s}: nothing under ${JSON.stringify(o)}`);
      assert.ok(!C.solid(c, x, o.y - 1), `cave ${s}: buried ${JSON.stringify(o)}`);
    }
  }
});
