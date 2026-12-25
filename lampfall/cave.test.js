const test = require('node:test'), assert = require('node:assert');
const C = require('./cave.js');

function reach(c, sx, sy) {
  const g = C.graph(c), seen = new Set([sx + ',' + sy]), q = [[sx, sy]];
  while (q.length) { const [x, y] = q.pop(); for (const [a, b] of g.next(x, y)) { const k = a + ',' + b; if (!seen.has(k)) { seen.add(k); q.push([a, b]); } } }
  return seen;
}
test('same number, same cave', () => assert.deepEqual(C.build(7), C.build(7)));

test('in 300 caves every relic can be fetched and carried home', () => {
  let count = 0;
  for (let s = 1; s <= 300; s++) {
    const c = C.build(s), home = [Math.floor(c.lift.x), c.lift.y - 1], from = reach(c, ...home);
    assert.equal(c.relics.filter(p => p.final).length, 1, 'cave ' + s);
    for (const p of c.relics) {
      const x = Math.floor(p.x), y = p.y - 1;
      assert.ok(from.has(x + ',' + y), `cave ${s}: cannot reach relic ${x},${y} final=${p.final}`);
      assert.ok(reach(c, x, y).has(home + ''), `cave ${s}: cannot return from ${x},${y}`);
    }
    assert.deepEqual(c.pages.map(q => C.layerAt(q.y - 1)), [0, 1, 2, 3, 4], 'one page in each layer, cave ' + s);
    for (const q of c.pages) assert.ok(from.has(Math.floor(q.x) + ',' + (q.y - 1)), `cave ${s}: cannot reach page ${q.n}`);
    assert.deepEqual(c.creatures.filter(q => q.kind === 'giant').map(q => [q.n, q.room]), [[0, 2], [1, 5], [2, 8], [3, 11], [4, 14]]);
    count += c.relics.length;
  }
  assert.ok(count / 300 > 14 && count / 300 < 40, 'relics per cave ' + count / 300);
});

test('things stand on solid ground, not inside it', () => {
  for (let s = 1; s <= 100; s++) {
    const c = C.build(s);
    for (const o of [...c.relics, ...c.items, ...c.camps, ...c.creatures.filter(q => q.kind !== 'giant'), c.lift, ...c.thorns]) {
      const x = Math.floor(o.x);
      assert.ok(C.solid(c, x, o.y), `cave ${s}: nothing under ${JSON.stringify(o)}`);
      assert.ok(!C.solid(c, x, o.y - 1), `cave ${s}: buried ${JSON.stringify(o)}`);
    }
  }
});
