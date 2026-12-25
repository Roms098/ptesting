// Builds a cave from a number. The same number always gives the same cave. No graphics in here.
(function (root) {
  'use strict';
  const W = 56, STOREYS = 15, GAP = 10, TOP = 9, H = TOP + STOREYS * GAP + 3;
  const AIR = 0, ROCK = 1, WATER = 2;
  const LAYERS = ['The Root Gardens', 'The Drowned Halls', 'The Cold Stair', 'The Glass Orchard', 'The Quiet'];

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const depthOf = storey => Math.min(2, Math.floor(storey / 5));
  // Floors dip one tile below their base line, so a storey ends a little lower than that.
  // Danger comes in three steps. The scenery comes in five layers, three floors each.
  const layerAt = y => Math.min(4, Math.floor(Math.max(0, Math.floor((y - TOP + GAP - 2.5) / GAP)) / 3));
  const depthAt = y => depthOf(Math.max(0, Math.floor((y - TOP + GAP - 2.5) / GAP)));

  function build(seed) {
    const r = rng(seed), int = (a, b) => a + Math.floor(r() * (b - a + 1)), pick = a => a[Math.floor(r() * a.length)];
    const cells = new Uint8Array(W * H).fill(ROCK);
    const set = (x, y, v) => { if (x > 0 && x < W - 1 && y > 0 && y < H - 1) cells[y * W + x] = v; };
    const cave = { seed, W, H, cells, rooms: [], vines: [], planks: [], rocks: [], thorns: [], camps: [], relics: [], pages: [], items: [], creatures: [], glows: [], lift: null };

    // Where each shaft goes down: far from the last one, so every storey has to be crossed.
    const shafts = [];
    let last = int(24, 30);
    for (let i = 0; i < STOREYS - 1; i++) {
      let x, tries = 0;
      do x = int(8, W - 11); while (Math.abs(x - last) < (tries++ < 40 ? 11 : 7));
      shafts.push(x); last = x;
    }

    for (let i = 0; i < STOREYS; i++) {
      const up = i ? shafts[i - 1] : null, down = i < STOREYS - 1 ? shafts[i] : null;
      const xs = [up, down].filter(v => v !== null);
      if (i === 0) xs.push(26);
      if (i === STOREYS - 1) xs.push(up > W / 2 ? 14 : W - 15);
      const a = Math.max(3, Math.min(...xs) - int(4, 9)), b = Math.min(W - 4, Math.max(...xs) + 1 + int(4, 9));
      const base = TOP + i * GAP, d = depthOf(i), floor = [], roof = [];
      // Columns near a shaft stay level, so landings and jumps are fair.
      const level = x => xs.some(s => x >= s - 3 && x <= s + 4);
      let f = base, hold = 3, c = 5;
      for (let x = a; x <= b; x++) {
        if (level(x)) f += Math.sign(base - f);
        else if (--hold <= 0) {
          f = Math.max(base - 2, Math.min(base + 1, f + pick([-1, -1, 0, 1, 1])));
          hold = int(2, 5 - d);
        }
        if (r() < 0.4) c = Math.max(4, Math.min(6, c + pick([-1, 1])));
        const edge = Math.min(x - a, b - x);
        floor[x] = f; roof[x] = Math.max(base - 6, f - (edge < 1 ? 3 : edge < 2 ? 4 : c));
      }
      // Headroom over every step, so nobody gets stuck under a low ceiling.
      for (let x = a; x <= b; x++) {
        roof[x] = Math.max(base - 6, Math.min(roof[x], Math.min(floor[x], floor[x - 1] ?? 999, floor[x + 1] ?? 999) - 3));
        for (let y = roof[x]; y < floor[x]; y++) set(x, y, AIR);
      }
      const used = new Set();
      const block = (x0, x1) => { for (let x = x0; x <= x1; x++) used.add(x); };
      for (const s of xs) block(s - 2, s + 3);
      block(a, a); block(b, b);
      cave.rooms.push({ i, a, b, base, floor, roof, used, up, down, d });
    }

    // Shafts, each with a root hanging from the ceiling to the next floor.
    for (let i = 0; i < STOREYS - 1; i++) {
      const s = shafts[i], A = cave.rooms[i], B = cave.rooms[i + 1];
      for (const x of [s, s + 1]) for (let y = A.floor[x]; y < B.floor[x]; y++) set(x, y, AIR);
      const top = Math.max(A.roof[s], A.roof[s + 1]);
      cave.vines.push({ x: s + 1, y0: top, y1: Math.min(B.floor[s], B.floor[s + 1]) - 0.2 });
      const roll = r();
      if (i === 0 || roll < 0.45) cave.planks.push({ x0: s, x1: s + 2, y: A.floor[s], weak: false });
      else if (roll < 0.7) cave.planks.push({ x0: s, x1: s + 2, y: A.floor[s], weak: true });
    }

    // A run of free columns in a room, or null.
    function spot(R, w, flat) {
      const ok = [];
      for (let x = R.a + 1; x + w - 1 < R.b; x++) {
        let good = true;
        for (let k = x; k < x + w && good; k++) good = !R.used.has(k) && (flat !== true || R.floor[k] === R.floor[x]) && (flat !== 'near' || Math.abs(R.floor[k] - Math.max(R.floor[x], R.floor[x + w - 1])) <= (k === x || k === x + w - 1 ? 1 : 9));
        if (good) ok.push(x);
      }
      if (!ok.length) return null;
      const x = pick(ok);
      for (let k = x; k < x + w; k++) R.used.add(k);
      return x;
    }

    const start = cave.rooms[0];
    cave.lift = { x: 27, y: start.floor[26] };
    start.used.delete(31);
    let uid = 0;
    // Kinds 1 to 16, four for each value.
    const relic = (x, y, value, final) => cave.relics.push({ id: uid++, x, y, value, final: !!final, kind: final ? 0 : (value - 1) * 4 + int(1, 4) });
    const item = (x, y, kind) => cave.items.push({ id: uid++, x, y, kind });
    const LOOT = [
      ['bandage', 'bandage', 'tin', 'water', 'oil', 'pebble', 'splint', 'needle'],
      ['bandage', 'bandage', 'needle', 'splint', 'cleaner', 'oil', 'oil', 'tin', 'water', 'pebble', 'pills', 'antidote'],
      ['bandage', 'bandage', 'needle', 'splint', 'cleaner', 'pills', 'oil', 'oil', 'tin', 'water', 'pebble', 'antidote'],
    ];

    for (const R of cave.rooms) {
      const { i, d } = R, first = i === 0, end = i === STOREYS - 1;

      if (end) {
        const x = R.up > W / 2 ? 14 : W - 15;
        relic(x + 1.5, R.floor[x + 1], 10, true);
      }
      if (i % 4 === 2 || end) { const x = spot(R, 3, true) ?? spot(R, 2, true); if (x !== null) cave.camps.push({ x: x + 1.5, y: R.floor[x], lit: 0 }); }

      // Dead-end pit with a root down it: a relic for anyone who bothers.
      if (!first && !end && r() < 0.4) {
        const x = spot(R, 6, false);
        if (x !== null) {
          const f = R.floor[x + 2], g = R.floor[x + 3], bot = R.base + 3, lo = Math.max(f, g);
          for (const k of [x + 2, x + 3]) for (let y = R.floor[k]; y < bot; y++) set(k, y, AIR);
          if (bot - lo >= 2) {
            cave.vines.push({ x: x + 3, y0: Math.max(R.roof[x + 2], R.roof[x + 3]), y1: bot - 0.2 });
            relic(x + 2.5, bot, d + 2);
          }
        }
      }
      if (!first && r() < 0.5) {
        const w = int(4, 6), x = spot(R, w + 2, 'near');
        if (x !== null) {
          const lvl = Math.max(R.floor[x], R.floor[x + w + 1]);
          for (let k = x + 1; k <= x + w; k++) {
            for (let y = Math.min(R.floor[k], lvl - 2); y < lvl; y++) set(k, y, AIR);
            set(k, lvl, WATER); set(k, lvl + 1, WATER);
          }
          if (r() < 0.45) item(x + 1 + w / 2, lvl + 2, 'oil');
        }
      }
      // A raised shelf, always reachable from the floor beside it.
      if (r() < 0.55) {
        const w = 3, x = spot(R, w + 2, true);
        if (x !== null && R.floor[x] - R.roof[x + 2] >= 4) {
          for (let k = x; k <= x + w + 1; k++) {
            for (let y = R.floor[x] - 5; y < R.floor[x] - 2; y++) if (y > R.base - 7) set(k, y, AIR);
            if (k > x && k <= x + w) { set(k, R.floor[x] - 1, ROCK); set(k, R.floor[x] - 2, ROCK); }
          }
          if (!first) relic(x + 2.5, R.floor[x] - 2, d + 1); else item(x + 2.5, R.floor[x] - 2, 'bandage');
        }
      }
      if (!first) for (let n = int(0, 1 + d); n > 0; n--) {
        const w = int(1, 2), x = spot(R, w, true);
        if (x !== null) for (let k = x; k < x + w; k++) cave.thorns.push({ x: k + 0.5, y: R.floor[k] });
      }
      if (!first) for (let n = int(0, 1 + d); n > 0; n--) {
        const x = spot(R, 1, false);
        if (x !== null) cave.rocks.push({ x: x + 0.5, y: R.roof[x], state: 0, t: 0, vy: 0 });
      }
      for (let n = first ? 0 : 1 + (r() < 0.35 ? 1 : 0); n > 0; n--) { const x = spot(R, 1, false); if (x !== null) relic(x + 0.5, R.floor[x], d + 1); }
      for (let n = first ? 1 : int(1, 2); n > 0; n--) { const x = spot(R, 1, false); if (x !== null) item(x + 0.5, R.floor[x], first ? 'pebble' : pick(LOOT[d])); }

      // Who lives here.
      const mid = Math.round((R.a + R.b) / 2), far = R.up === null ? mid : R.up < mid ? R.b - 3 : R.a + 3;
      let fx = far, dir = far > mid ? -1 : 1;
      while (at(cave, fx, R.floor[fx]) !== ROCK || at(cave, fx, R.floor[fx] - 1) !== AIR) fx += dir;
      const put = kind => cave.creatures.push({ kind, x: fx + 0.5, y: R.floor[fx], room: i });
      if (i % 3 === 2) {
        // The last floor of a layer belongs to its giant, and the giant keeps something good.
        const n = (i - 2) / 3; cave.creatures.push({ kind: 'giant', n, x: Math.max(R.a + 3, Math.min(R.b - 2, mid)), y: R.floor[mid], room: i });
        cave.relics.push({ id: uid++, x: fx + 0.5, y: R.floor[fx], value: 5, final: false, kind: 17 + n });
      } else if (i >= 2 && i % 5 !== 0) {
        const n = r();
        if (d === 0) { if (i === 3 || n < 0.35) put('listener'); else if (n < 0.75) put('thief'); }
        else if (d === 1) { if (n < 0.3) put('listener'); else if (n < 0.5) put('gloom'); else if (n < 0.75) put('quill'); else if (n < 0.92) put('thief'); }
        else { if (n < 0.35) put('listener'); else if (n < 0.68) put('gloom'); else put('quill'); if (r() < 0.25) put('thief'); }
      }
      for (let n = int(1, 3); n > 0; n--) { const x = int(R.a + 1, R.b - 1); if (cells[R.floor[x] * W + x] === ROCK && cells[(R.floor[x] - 1) * W + x] === AIR) cave.glows.push({ x: x + 0.5, y: R.floor[x], s: 0.6 + r() * 0.7 }); }
    }
    // One page of the teacher's journal somewhere in each layer.
    for (let n = 0; n < 5; n++) {
      const rooms = cave.rooms.slice(n * 3 + (n ? 0 : 1), n * 3 + 3), k = int(0, rooms.length - 1);
      let done = false;
      for (let j = 0; j < rooms.length && !done; j++) { const R = rooms[(k + j) % rooms.length], x = spot(R, 1, false); if (x !== null) { cave.pages.push({ n, x: x + 0.5, y: R.floor[x] }); done = true; } }
      // No room left: tuck it beside a relic, which is always somewhere you can reach.
      if (!done) { const q = cave.relics.find(o => layerAt(o.y - 1) === n); cave.pages.push({ n, x: q.x, y: q.y }); }
    }
    for (const R of cave.rooms) R.used = null;
    return cave;
  }

  const at = (c, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? ROCK : c.cells[y * W + x]);
  const solid = (c, x, y) => at(c, x, y) === ROCK;

  // Which places a body can walk, climb, swim or drop to. Used by the tests to prove every relic can be fetched.
  function graph(c) {
    const free = (x, y) => !solid(c, x, y) && !solid(c, x, y - 1);
    const vine = (x, y) => c.vines.some(v => (x === v.x || x === v.x - 1) && y >= v.y0 && y <= v.y1 + 0.5);
    const plank = (x, y) => c.planks.some(p => !p.weak && p.y === y + 1 && x >= p.x0 && x < p.x1);
    const wet = (x, y) => at(c, x, y) === WATER;
    const node = (x, y) => free(x, y) && (solid(c, x, y + 1) || vine(x, y) || plank(x, y) || wet(x, y));
    function next(x, y) {
      const out = [], add = (a, b, how) => { if (node(a, b)) out.push([a, b, how]); };
      if (vine(x, y)) { if (vine(x, y - 1)) add(x, y - 1, 'climb'); if (vine(x, y + 1)) add(x, y + 1, 'climb'); }
      if (wet(x, y)) add(x, y - 1, 'swim');
      if (wet(x, y + 1)) add(x, y + 1, 'drop');
      if (plank(x, y) && vine(x, y + 1)) add(x, y + 1, 'climb');
      for (const s of [-1, 1]) {
        add(x + s, y, 'walk');
        for (const u of [1, 2]) if (!solid(c, x, y - 1 - u) && (u < 2 || !solid(c, x, y - 2))) add(x + s, y - u, 'up');
        if (free(x + s, y)) for (let k = 1; k <= 4; k++) { if (solid(c, x + s, y + k)) break; if (node(x + s, y + k)) { add(x + s, y + k, 'drop'); break; } }
      }
      return out;
    }
    return { node, next };
  }

  const api = { W, H, STOREYS, GAP, TOP, AIR, ROCK, WATER, LAYERS, layerAt, rng, build, at, solid, depthAt, graph };
  if (typeof module !== 'undefined') module.exports = api; else root.Cave = api;
})(this);
