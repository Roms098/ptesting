// Long Fallow: the rules. No drawing. All state is one plain object G, so it can be saved at any moment.
// The dice live in G.rng: the same game and the same choices always give the same future.
(function (root) {
  const D = typeof module !== 'undefined' ? require('./data.js') : root.Data;
  const { ITEMS, RECIPES, BUILDS, LOOT, PLACES, ROADS, GATES, FOES, GROUPS, ROADFOES, WEATHER, PERKS, MARKETS, SCENES, ENDINGS, EVENTS } = D;
  const VERSION = 1, STEP = .25, REFILL = 288, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const ok = more => ({ ok: true, ...more }), no = why => ({ ok: false, why });

  // ---- dice
  function rnd(G) { G.rng = (G.rng + 0x6D2B79F5) | 0; let t = Math.imul(G.rng ^ G.rng >>> 15, 1 | G.rng); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  const chance = (G, p) => rnd(G) < p, int = (G, a, b) => a + Math.floor(rnd(G) * (b - a + 1)), pick = (G, L) => L[Math.floor(rnd(G) * L.length)];
  const weigh = (G, L, w) => { let n = rnd(G) * L.reduce((s, x) => s + w(x), 0); for (const x of L) if ((n -= w(x)) < 0) return x; return L[L.length - 1]; };

  // ---- a new game
  function create(seed = 1, mode = 'traveller') {
    const G = { v: VERSION, rng: seed | 0, mode, t: 8, at: 'farm', food: 72, water: 66, rest: 90, warm: 62, hp: 100, rads: 0, wounds: {}, inv: {}, fresh: {}, wear: {}, stash: {}, boot: {}, builds: {}, places: {}, known: {}, gates: {}, flags: {}, perks: [], xp: 0, level: 1, picks: null, bike: 0, car: null, fire: null, snares: {}, filter: 0, weather: 'cloud', next: 'clear', turn: 15, trip: null, fight: null, meet: null, event: null, scene: 'start', seen: {}, happened: [], market: {}, log: [], dead: null, end: null, stats: { km: 0, rooms: 0, fights: 0, made: 0, nights: 0 }, warned: {} };
    for (const [i, n] of Object.entries({ beans: 1, crackers: 2, water: 2, matches: 3, bandage: 1, cloth: 1 })) give(G, i, n);
    see(G, 'farm'); return G;
  }
  const day = G => Math.floor(G.t / 24) + 1, hour = G => G.t % 24, night = G => hour(G) < 6 || hour(G) >= 20;
  const say = (G, text, tone = '') => { G.log.push({ t: G.t, text, tone }); if (G.log.length > 120) G.log.shift(); };
  const has = (G, i, n = 1) => (G.inv[i] || 0) >= n;
  const perk = (G, p) => G.perks.includes(p);

  // ---- things
  function give(G, i, n = 1, bag = G.inv) {
    if (!n) return; const f = ITEMS[i][4]?.fresh;
    if (f && bag === G.inv) G.fresh[i] = ((G.fresh[i] ?? f) * (bag[i] || 0) + f * n) / ((bag[i] || 0) + n);
    bag[i] = (bag[i] || 0) + n;
  }
  function take(G, i, n = 1, bag = G.inv) { if ((bag[i] || 0) < n) return false; bag[i] -= n; if (!bag[i]) { delete bag[i]; if (bag === G.inv) { delete G.fresh[i]; delete G.wear[i]; } } return true; }
  const weight = (bag) => Object.entries(bag).reduce((s, [i, n]) => s + ITEMS[i][2] * n, 0);
  const worn = i => ITEMS[i]?.[1] === 'wear' ? ITEMS[i][6] || {} : null;
  const gear = (G, k) => Object.keys(G.inv).reduce((s, i) => s + (worn(i)?.[k] || 0), 0);
  // of two coats only the warmer one counts
  const warmth = G => { const w = i => has(G, i) ? worn(i).warm : 0; return Math.max(w('coat'), w('furs')) + w('boots') + w('cape'); };
  const wornWeight = G => Object.keys(G.inv).reduce((s, i) => s + (worn(i) ? ITEMS[i][2] : 0), 0); // what is worn is not carried
  const load = G => weight(G.inv) - wornWeight(G), limit = G => 26 + gear(G, 'carry') + (perk(G, 'mule') ? 8 : 0) + (G.bike ? 12 : 0);
  function use(G, i) { const n = ITEMS[i][6]?.uses; if (!n) return; G.wear[i] = (G.wear[i] ?? n) - 1; if (G.wear[i] <= 0) { take(G, i); if (has(G, i)) G.wear[i] = n; say(G, `Your ${ITEMS[i][0].toLowerCase()} is worn out.`, 'bad'); } }
  const here = G => G.at && !G.trip ? PLACES[G.at] : null;
  const store = (G, which) => which === 'stash' ? (G.at === 'farm' && !G.trip ? G.stash : null) : which === 'boot' ? (G.car && G.car.at === G.at && !G.trip ? G.boot : null) : null;
  function move(G, i, n, which, out) { if (busy(G)) return no('Not now.'); const s = store(G, which); if (!s) return no('Too far away.'); const from = out ? s : G.inv, to = out ? G.inv : s; n = Math.min(n, from[i] || 0); if (!n) return no('Nothing to move.'); if (!out && which === 'boot' && weight(s) + ITEMS[i][2] * n > 90) return no('The boot is full.'); const f = G.fresh[i]; take(G, i, n, from); if (out) { const old = G.inv[i] || 0; give(G, i, n); if (old && ITEMS[i][4]?.fresh) G.fresh[i] = Math.min(G.fresh[i], f ?? 1e9); } else give(G, i, n, s); return ok(); }
  function drop(G, i, n = 1) { if (ITEMS[i][1] === 'story') return no('You will need this.'); return take(G, i, Math.min(n, G.inv[i] || 0)) ? ok() : no('You have none.'); }

  // ---- places
  function see(G, id) { // arriving: the place and its neighbours are on the map
    G.known[id] = 2; for (const [a, b] of ROADS) { const o = a === id ? b : b === id ? a : 0; if (o && !G.known[o]) G.known[o] = 1; }
    const p = place(G, id); if (!p.been) { p.been = 1; if (id !== 'farm') xp(G, 6); if (PLACES[id].car && !G.car) { G.car = { at: id, cond: 40, fuel: 0, parts: {}, runs: 0 }; } }
  }
  const place = (G, id) => G.places[id] ||= { rooms: {} };
  const roomOpen = (G, id, r) => { const t = place(G, id).rooms[r]; return t === undefined || G.t - t > REFILL; };
  const km = (a, b) => Math.round(Math.hypot(PLACES[a].x - PLACES[b].x, PLACES[a].y - PLACES[b].y) * D.KM);
  const road = (a, b) => ROADS.find(r => r[0] === a && r[1] === b || r[0] === b && r[1] === a);
  const shut = (G, r) => r && r[2] && !G.gates[r[2]] ? r[2] : null;
  function route(G, to) { // shortest way over open roads between places on the map
    const from = G.at, best = { [from]: 0 }, back = {}, todo = [from];
    while (todo.length) { todo.sort((a, b) => best[b] - best[a]); const a = todo.pop(); if (a === to) break; if (a !== from && G.known[a] !== 2) continue; for (const r of ROADS) { const b = r[0] === a ? r[1] : r[1] === a ? r[0] : 0; if (!b || !G.known[b] || shut(G, r)) continue; const d = best[a] + km(a, b); if (d < (best[b] ?? 1e9)) { best[b] = d; back[b] = a; todo.push(b); } } }
    if (best[to] === undefined || to === from) return null; const way = [to]; while (back[way[0]] !== from) way.unshift(back[way[0]]); return { way, km: best[to] };
  }
  const pace = (G, by) => { if (by === 'car') return 38; let v = 4.6 * (perk(G, 'stride') ? 1.15 : 1) * (1 + gear(G, 'pace')); if (by === 'bike') v *= 2.7; if (G.wounds.broken) v *= .5; const over = load(G) - limit(G); if (over > 0) v *= clamp(1 - over / 30, .25, .9); if (G.rest <= 0) v *= .7; return v; };
  const ways = G => ['foot', ...(G.bike ? ['bike'] : []), ...(G.car?.runs && G.car.at === G.at ? ['car'] : [])];
  function plan(G, to, by = 'foot') { const r = route(G, to); if (!r) return null; const h = r.km / pace(G, by), e = by === 'car' ? 1 : by === 'bike' ? 1.2 : 1.35; return { ...r, by, hours: h, food: h * 2.2 * e * (perk(G, 'thrift') ? .8 : 1), water: h * 3.3 * e, fuel: by === 'car' ? r.km / 10 : 0 }; }
  function travel(G, to, by = 'foot') {
    if (busy(G)) return no('Not now.'); if (!ways(G).includes(by)) return no('You do not have that here.'); const p = plan(G, to, by); if (!p) return no('No open road leads there.');
    if (by === 'car') { if (G.car.cond <= 0) return no('The car will not go. Repair it first.'); if (G.car.fuel < km(G.at, p.way[0]) / 10) return no('Not enough petrol in the tank.'); }
    if (by !== 'car' && load(G) > limit(G) * 1.6) return no('You cannot lift all this. Leave something behind.');
    G.trip = { from: G.at, way: p.way, by, leg: km(G.at, p.way[0]), done: 0, quiet: 0 }; G.fire = null; return ok();
  }
  // One piece of the road. The page calls this again and again until something happens or the trip is over.
  function step(G) {
    const T = G.trip; if (!T || G.fight || G.meet || G.event || G.scene || G.dead) return no('Not travelling.');
    const v = pace(G, T.by), h = Math.min(.5, (T.leg - T.done) / v), reg = Math.max(PLACES[T.from].reg, PLACES[T.way[0]].reg); T.done += v * h; G.stats.km += v * h; T.quiet += h;
    if (T.by === 'car') { G.car.fuel = Math.max(0, G.car.fuel - v * h / 10); G.car.cond = Math.max(0, G.car.cond - v * h * .22); }
    pass(G, h, { effort: T.by === 'car' ? 1 : T.by === 'bike' ? 1.2 : 1.35, out: T.by !== 'car', rad: reg === 3 ? (T.by === 'car' ? 1.5 : 4.2) : 0, car: T.by === 'car' }); if (G.dead) return ok();
    if (T.done >= T.leg - .01) return arrive(G);
    if (T.by === 'car') { if (chance(G, .03)) meet(G, reg); return ok(); }
    if (T.quiet > 1) { if (chance(G, (night(G) ? .13 : .06) * h * 2 * (T.by === 'bike' ? .7 : 1))) meet(G, reg); else if (chance(G, .11 * h * 2)) event(G, reg); }
    return ok();
  }
  function arrive(G) {
    const T = G.trip, to = T.way.shift(); G.at = to; if (T.by === 'car') G.car.at = to; see(G, to);
    const stop = T.by === 'car' && T.way.length && (G.car.cond <= 0 || G.car.fuel < km(to, T.way[0]) / 10); if (stop) say(G, G.car.cond <= 0 ? 'The car gives up as you roll in.' : 'The tank is nearly dry. You stop here.', 'bad');
    if (T.way.length && !stop) Object.assign(T, { from: to, leg: km(to, T.way[0]), done: 0 }); else { G.trip = null; say(G, `You reach ${PLACES[to].n}.`); }
    const s = SCENES[to]; if (s && !s.item && !G.seen[to] && (to !== 'relay' || has(G, 'codebook'))) G.scene = to; return ok({ arrived: to });
  }
  function closeScene(G) { const id = G.scene; if (!id) return no('Nothing to close.'); G.scene = null; G.seen[id] = 1; if (SCENES[id].xp) xp(G, SCENES[id].xp); if (SCENES[id].end) G.flags.choose = 1; return ok(); }
  function finish(G, how) { if (!G.flags.choose || G.end || !ENDINGS[how]) return no('Not yet.'); G.end = how; return ok(); }

  // after the ending the land is still there to live in
  function goOn(G) { if (!G.end) return no('Not yet.'); G.flags.ended = G.end; G.end = null; G.flags.choose = 0; return ok(); }

  // ---- time and the body
  const ambient = G => 4 + WEATHER[G.weather][1] + 5 * Math.sin((hour(G) - 9) / 24 * 2 * Math.PI) + Math.min(6, day(G) * .15) - (G.mode === 'winter' ? 3 : 0);
  function pass(G, hours, o = {}) { // o: effort, sleep, out (no roof), rad (dose an hour), car
    for (let left = hours; left > 1e-6 && !G.dead; left -= STEP) {
      const h = Math.min(STEP, left), P = here(G), hard = G.mode === 'winter' ? 1.2 : 1, e = (o.sleep ? .6 : o.effort || 1) * hard, before = day(G); G.t += h;
      G.food -= 2.2 * e * h * (perk(G, 'thrift') ? .8 : 1); G.water -= 3.3 * e * h; G.rest += (o.sleep ? (G.at === 'farm' && G.builds.bed ? 14 : 10.5) : -4 * (o.effort > 1.3 ? 1.1 : 1)) * h;
      if (G.wounds.sick) { G.food -= 1.4 * h; G.water -= 2.6 * h; G.wounds.sick -= h; if (G.wounds.sick <= 0) { delete G.wounds.sick; say(G, 'Your stomach has settled.', 'good'); } }
      // warmth creeps towards what the air, the clothes and the fire make of it
      const fire = lit(G) || o.car, wet = o.out && WEATHER[G.weather][3] && !gear(G, 'dry') ? 5 : 0, feel = ambient(G) + warmth(G) + (o.out ? 0 : 5) + (fire ? 14 : 0) + (o.out && o.effort > 1 ? 5 : 0) + (o.sleep && !fire ? -1 : 0) - wet, aim = clamp(46 + feel * 3.6, 0, 100); G.warm += (aim - G.warm) * .11 * h;
      // dose
      let r = (o.rad ?? (P?.rad || 0)) + (o.out || !P ? WEATHER[G.weather][4] : WEATHER[G.weather][4] * .2); if (r > .01) { if (r > .3 && has(G, 'mask') && (G.filter > 0 || take(G, 'filter') && (G.filter = 8))) { G.filter -= h; r *= .25; } r *= 1 - gear(G, 'lead'); G.rads += r * h; } G.rads = clamp(G.rads - .25 * h, 0, 100);
      // wounds
      if (G.wounds.bleed) { G.hp -= 2 * h; if (chance(G, .035 * h) && !G.wounds.infect) { G.wounds.infect = 1; say(G, 'The wound is hot and swollen. It is infected.', 'bad'); } } if (G.wounds.infect) G.hp -= .9 * h;
      if (G.wounds.broken && G.wounds.broken !== 1) { G.wounds.broken -= h; if (G.wounds.broken <= 1) { delete G.wounds.broken; say(G, 'The bone has knitted.', 'good'); } }
      G.food = clamp(G.food, 0, 100); G.water = clamp(G.water, 0, 100); G.rest = clamp(G.rest, 0, 100); G.warm = clamp(G.warm, 0, 100);
      if (!G.food) G.hp -= 1.1 * h; if (!G.water) G.hp -= 2.4 * h; if (G.warm < 8) G.hp -= 2.2 * h; if (!G.rest) G.hp -= .8 * h; if (G.rads > 75) G.hp -= 1.6 * h;
      if (G.food > 25 && G.water > 25 && G.warm > 20 && !G.wounds.bleed && !G.wounds.infect) G.hp += (o.sleep ? (G.at === 'farm' && G.builds.bed ? 3.4 : 2.4) : .7) * h;
      G.hp = Math.min(G.hp, maxHp(G));
      for (const i in G.fresh) if ((G.fresh[i] -= h * (ambient(G) < 2 ? .6 : 1)) <= 0) { const n = G.inv[i]; delete G.inv[i]; delete G.fresh[i]; say(G, `${n > 1 ? n + ' × ' : ''}${ITEMS[i][0]} spoiled.`, 'bad'); }
      for (const [k, w] of [['food', 'You are hungry.'], ['water', 'You are thirsty.'], ['rest', 'You can hardly keep your eyes open.'], ['warm', 'You are shaking with cold.']]) { const lvl = G[k] <= 0 ? 2 : G[k] < 30 ? 1 : 0; if (lvl > (G.warned[k] || 0)) say(G, lvl === 2 ? { food: 'Starving. You are losing health.', water: 'Parched. You are losing health fast.', rest: 'Worn out. You are losing health.', warm: 'Freezing. You are losing health.' }[k] : w, 'bad'); G.warned[k] = lvl; }
      const rl = G.rads > 75 ? 2 : G.rads > 40 ? 1 : 0; if (rl > (G.warned.rads || 0)) say(G, rl === 2 ? 'Your teeth taste of coins. The dose is killing you.' : 'Your skin prickles. You have taken a lot of radiation.', 'bad'); G.warned.rads = rl;
      if (G.t >= G.turn) { G.weather = G.next; G.turn = G.t + int(G, 5, 12); const reg = PLACES[G.at].reg; G.next = weigh(G, Object.keys(WEATHER), w => WEATHER[w][2][reg - 1]); if (G.weather === 'ash') say(G, 'Grey flakes begin to fall. They are not snow.', 'bad'); }
      if (day(G) !== before) newDay(G);
      if (G.hp <= 0) { G.hp = 0; G.dead = !G.water ? 'thirst' : !G.food ? 'hunger' : G.warm < 8 ? 'cold' : G.rads > 75 ? 'radiation' : G.wounds.bleed ? 'a wound that would not close' : G.wounds.infect ? 'an infection' : 'exhaustion'; }
    }
  }
  function newDay(G) { G.stats.nights++; if (G.builds.barrel) G.stash.water = Math.min(16, (G.stash.water || 0) + 4) || 0; if (G.builds.garden && day(G) % 2 === 0) G.stash.potato = (G.stash.potato || 0) + 4; }
  const maxHp = G => 100 - Math.max(0, G.rads - 30) * .7 - (G.mode === 'winter' ? 15 : 0) + 0;
  const lit = G => !G.trip && (G.at === 'farm' && G.builds.stove || G.fire?.at === G.at && G.fire.until > G.t);
  function wound(G, w) { if (w === 'sick') G.wounds.sick = 14; else if (!G.wounds[w]) G.wounds[w] = 1; say(G, { bleed: 'You are bleeding.', broken: 'Something in your leg goes with a click.', sick: 'Your stomach turns over. You are sick.', infect: 'The wound is infected.' }[w], 'bad'); }
  function xp(G, n) { G.xp += n; while (G.xp >= need(G)) { G.xp -= need(G); G.level++; G.owed = (G.owed || 0) + 1; } offer(G); }
  const need = G => 26 + G.level * 14;
  function offer(G) { if (G.picks || !G.owed) return; const L = Object.keys(PERKS).filter(p => !perk(G, p)); if (!L.length) { G.owed = 0; return; } G.picks = []; while (G.picks.length < 3 && L.length) G.picks.push(...L.splice(Math.floor(rnd(G) * L.length), 1)); }
  function choose(G, p) { if (!G.picks?.includes(p)) return no('Not on offer.'); G.perks.push(p); G.picks = null; G.owed--; offer(G); return ok(); }

  // ---- things to do
  const busy = G => !!(G.dead || G.end || G.trip || G.fight || G.meet || G.event || G.scene || G.flags.choose);
  const blocked = (G, id, r) => { const n = PLACES[id].rooms[r][3]?.need; return n && !place(G, id)['open' + r] && !has(G, n) ? n : null; };
  function search(G, r) {
    if (busy(G)) return no('Not now.'); const P = PLACES[G.at], R = P.rooms[r]; if (!R) return no('No such room.'); if (!roomOpen(G, G.at, r)) return no('Nothing left here.'); const m = R[3] || {}, S = place(G, G.at), b = blocked(G, G.at, r); if (b) return no(`You need: ${ITEMS[b][0]}.`);
    if (m.need && !S['open' + r]) { use(G, m.need); if (m.need !== 'torch') S['open' + r] = 1; } const first = S.rooms[r] === undefined;
    pass(G, R[2] * (m.need === 'crowbar' ? 1.1 : 1), { effort: 1.1 }); if (G.dead) return ok();
    if (m.foe && !S['clear' + r] && chance(G, first ? m.risk : m.risk * .5)) { S['clear' + r] = 1; G.room = { r, first }; fightWith(G, pick(G, m.foe), 'room'); return ok({ foe: 1 }); }
    return ok({ found: loot(G, r, first) });
  }
  function loot(G, r, first) {
    const R = PLACES[G.at].rooms[r], got = {}; for (let k = 0; k < (perk(G, 'scrounge') ? 2 : 1); k++) for (const [i, n, c] of LOOT[R[1]]) if (chance(G, k ? c * .35 : first ? c * (G.mode === 'winter' ? .75 : 1) : c * .45)) got[i] = (got[i] || 0) + int(G, 1, n);
    if (first) for (const [i, n] of Object.entries(R[3]?.sure || {})) got[i] = (got[i] || 0) + n;
    for (const [i, n] of Object.entries(got)) give(G, i, n); place(G, G.at).rooms[r] = G.t; G.stats.rooms++; xp(G, 3); G.found = got;
    say(G, `${R[0]}: ${Object.keys(got).length ? list(got) : 'nothing worth carrying'}.`); if (got.codebook && !G.seen.bunker) G.scene = 'bunker'; return got;
  }
  const list = o => Object.entries(o).filter(([, n]) => n).map(([i, n]) => `${ITEMS[i][0].toLowerCase()}${n > 1 ? ' × ' + n : ''}`).join(', ');
  const WORK = { wood: ['Gather wood', 1], forage: ['Forage', 1], water: ['Fill bottles', .2], fish: ['Fish', 2], hunt: ['Hunt', 2] };
  function work(G, w) {
    if (busy(G)) return no('Not now.'); if (!PLACES[G.at].out?.includes(w)) return no('Not here.'); const more = perk(G, 'forager') ? 1 : 0, got = {};
    if (w === 'water') { const n = Math.min(6, G.inv.bottle || 0); if (!n) return no('You have no empty bottles.'); pass(G, .2, { out: 1 }); if (G.dead) return ok(); take(G, 'bottle', n); got.dirty = n; }
    else if (w === 'wood') { pass(G, 1, { out: 1, effort: 1.3 }); if (has(G, 'hatchet')) { got.wood = int(G, 4, 6) + more; use(G, 'hatchet'); } else got.wood = int(G, 2, 3) + more; }
    else if (w === 'forage') { pass(G, 1, { out: 1 }); for (const [i, a, b, c] of [['berries', 1, 3, .7], ['mushroom', 1, 2, .55], ['herbs', 1, 2, .55]]) if (chance(G, c)) got[i] = int(G, a, b) + more; }
    else if (w === 'fish') { if (!has(G, 'rod')) return no('You need: Fishing rod.'); pass(G, 2, { out: 1 }); use(G, 'rod'); const n = int(G, 0, 2) + (chance(G, .6) ? 1 : 0) + more; if (n) got.fish = n; }
    else if (w === 'hunt') { const gun = has(G, 'bow') && has(G, 'arrow', 2), trap = has(G, 'snare'); if (!gun && !trap) return no('You need a bow and two arrows, or a snare.'); pass(G, 2, { out: 1 }); if (gun) { take(G, 'arrow', 1); if (chance(G, perk(G, 'aim') ? .85 : .72)) { got.meat = int(G, 2, 3) + more; if (chance(G, .5)) got.leather = 1; } } else { use(G, 'snare'); if (chance(G, .6)) got.meat = 1 + more; } }
    if (G.dead) return ok(); for (const [i, n] of Object.entries(got)) give(G, i, n); G.found = got; say(G, Object.keys(got).length ? `You bring back ${list(got)}.` : 'You come back with nothing.');
    if (w !== 'water' && !PLACES[G.at].safe && chance(G, night(G) ? .12 : .035)) meet(G, PLACES[G.at].reg); return ok({ found: got });
  }
  function fire(G) { if (busy(G)) return no('Not now.'); if (G.at === 'farm' && G.builds.stove) return no('The stove is lit already.'); if (!has(G, 'wood', 2)) return no('You need two firewood.'); if (!lit(G) && !take(G, 'matches')) { pass(G, 1, { effort: 1.3 }); if (G.dead) return ok(); say(G, 'No matches. You rub sticks for an hour and swear at them.'); } take(G, 'wood', 2); G.fire = { at: G.at, until: Math.max(G.t, lit(G) ? G.fire.until : 0) + 4 }; say(G, 'The fire takes.', 'good'); return ok(); }
  function sleep(G, hours = 8) {
    if (busy(G)) return no('Not now.'); if (G.rest > 85) return no('You are not tired.'); const P = PLACES[G.at], safe = P.safe || G.at === 'farm' && G.builds.fence || perk(G, 'light');
    if (!lit(G) && has(G, 'wood', 2) && has(G, 'matches')) fire(G); if (G.fire?.at === G.at) G.fire.until = Math.max(G.fire.until, G.t + Math.min(hours, 6));
    const risk = safe ? 0 : (G.at === 'farm' ? .05 : P.reg === 1 ? .1 : .17), wake = chance(G, risk) ? int(G, 2, 5) : 0; pass(G, wake || hours, { sleep: 1 }); if (G.dead) return ok();
    if (wake) { say(G, 'You wake. Something is in here with you.', 'bad'); fightWith(G, pick(G, ROADFOES[P.reg].night), 'sleep'); return ok({ woken: 1 }); }
    say(G, `You sleep ${Math.round(hours)} hours.`); if (G.at === 'farm' && G.builds.mast && !G.flags.mast) { G.flags.mast = 1; say(G, 'Through the mast her voice is almost in the room. "The wind goes round it," she says. "It is clean here."', 'story'); xp(G, 12); } return ok({ slept: 1 });
  }
  const wait = G => { if (busy(G)) return no('Not now.'); pass(G, 1, { effort: .8 }); return ok(); };

  // ---- eating, drinking, medicine
  function consume(G, i) {
    if (G.dead || G.end || G.fight) return no('Not now.'); const d = ITEMS[i][4]; if (!d) return no('You cannot use that.'); if (!has(G, i)) return no('You have none.');
    if (d.stops && !G.wounds[d.stops] && !(d.heals && G.wounds[d.heals]) && !(d.hp && G.hp < maxHp(G) - 1)) return no('You do not need that now.'); if (i === 'iodine' && G.rads < 1) return no('You do not need that now.');
    take(G, i); const m = perk(G, 'medic') ? 1.5 : 1; for (const k of ['food', 'water', 'rest', 'warm']) if (d[k]) G[k] = clamp(G[k] + d[k], 0, 100); if (d.hp) G.hp = Math.min(maxHp(G), G.hp + d.hp * m); if (d.rads) G.rads = Math.max(0, G.rads + d.rads * m);
    if (d.stops === 'broken' && G.wounds.broken) G.wounds.broken = 37; else if (d.stops) delete G.wounds[d.stops]; if (d.heals) delete G.wounds[d.heals]; if (d.back) give(G, d.back); if (d.sick && chance(G, d.sick * (perk(G, 'gut') ? .5 : 1)) && !G.wounds.sick) wound(G, 'sick');
    for (const k of ['food', 'water', 'rest', 'warm']) if (G[k] >= 30) G.warned[k] = 0; return ok();
  }

  // ---- making things
  const bench = G => { const P = here(G); return !!P && (P.bench || G.at === 'farm' && !!G.builds.bench || !!(G.car?.runs && G.car.at === G.at && G.flags.boxed)); };
  const station = (G, s) => s === 'hand' || s === 'fire' && lit(G) || s === 'bench' && bench(G);
  const count = (G, i) => (G.inv[i] || 0) + (store(G, 'stash')?.[i] || 0) + (store(G, 'boot')?.[i] || 0); // parts in reach
  function spend(G, i, n) { for (const b of [store(G, 'stash'), store(G, 'boot'), G.inv]) if (b && n) { const k = Math.min(n, b[i] || 0); if (k) take(G, i, k, b); n -= k; } }
  const shows = (G, id) => Object.keys(RECIPES[id][2]).some(i => G.met?.[i]) || !!G.made?.[id];
  function why(G, id) { const [out, , need, st, , tools] = RECIPES[id]; if (!station(G, st)) return st === 'fire' ? 'Needs a fire' : 'Needs a workbench'; for (const t of tools || []) if (!t.split('|').some(x => count(G, x))) return `Needs: ${t.split('|').map(x => ITEMS[x][0]).join(' or ')}`; if (Object.entries(need).some(([i, n]) => count(G, i) < n)) return 'Parts missing'; if (out === '@bike' && G.bike) return 'You have one'; if (id === 'recharge' && (G.wear.torch ?? 14) >= 14) return 'The torch is full'; return null; }
  function craft(G, id, times = 1) {
    if (busy(G)) return no('Not now.'); let done = 0; for (; done < times; done++) { const w = why(G, id); if (w) { if (!done) return no(w + '.'); break; } const [out, n, need, , h, , back] = RECIPES[id];
      for (const [i, k] of Object.entries(need)) spend(G, i, k); pass(G, h); if (out === '@bike') { G.bike = 1; say(G, 'It rattles, it squeaks, and it goes. You have a bicycle.', 'good'); xp(G, 15); } else give(G, out, n); if (id === 'recharge') G.wear.torch = 14; for (const [i, k] of Object.entries(back || {})) give(G, i, k);
      if (perk(G, 'tinker') && id !== 'recharge' && chance(G, .25)) give(G, pick(G, Object.keys(need))); (G.made ||= {})[id] = 1; G.stats.made++; xp(G, 1); if (G.dead) return ok(); }
    G.found = RECIPES[id][0][0] === '@' ? {} : { [RECIPES[id][0]]: RECIPES[id][1] * done }; return ok({ done });
  }
  function build(G, id) { if (busy(G)) return no('Not now.'); if (G.at !== 'farm') return no('Only at Dunmere Farm.'); if (G.builds[id]) return no('Built already.'); const [n, , cost, h] = BUILDS[id]; if (Object.entries(cost).some(([i, k]) => count(G, i) < k)) return no('Parts missing.'); for (const [i, k] of Object.entries(cost)) spend(G, i, k); pass(G, h, { effort: 1.2 }); G.builds[id] = 1; say(G, `${n}: done.`, 'good'); xp(G, 10); return ok(); }
  function gate(G, id) {
    if (busy(G)) return no('Not now.'); const g = GATES[id]; if (G.gates[id]) return no('It is open.'); if (G.at !== g.at) return no('Too far away.');
    if (g.cost) { if (Object.entries(g.cost).some(([i, n]) => count(G, i) < n)) return no('Parts missing.'); for (const [i, n] of Object.entries(g.cost)) spend(G, i, n); } else { const i = g.any.find(x => has(G, x)); if (!i) return no('You need: ' + g.any.map(x => ITEMS[x][0]).join(' or ') + '.'); use(G, i); }
    pass(G, g.hours, { effort: 1.2 }); G.gates[id] = 1; say(G, g.done, 'good'); xp(G, 20); return ok();
  }

  // ---- the car: battery, plugs and two tyres
  const CARPARTS = { accu: 1, plugs: 1, tyre: 2 };
  function carFix(G) { const C = G.car; if (busy(G) || !C || C.at !== G.at) return no('The car is not here.'); if (C.runs) { if (C.cond >= 100) return no('It is as good as it gets.'); if (!has(G, 'toolkit')) return no('You need: Tool roll.'); if (count(G, 'scrap') < 2) return no('You need two scrap metal.'); spend(G, 'scrap', 2); pass(G, 1, { effort: 1.1 }); C.cond = Math.min(100, C.cond + 25); return ok(); }
    if (!has(G, 'toolkit')) return no('You need: Tool roll.'); let put = 0; for (const [i, n] of Object.entries(CARPARTS)) while ((C.parts[i] || 0) < n && count(G, i)) { spend(G, i, 1); C.parts[i] = (C.parts[i] || 0) + 1; put++; } if (!put) return no('You have none of the missing parts.'); pass(G, put * .7, { effort: 1.1 });
    if (Object.entries(CARPARTS).every(([i, n]) => C.parts[i] >= n)) { C.runs = 1; C.cond = Math.max(C.cond, 60); G.flags.boxed = 1; say(G, 'It coughs, it thinks about it, and it starts. You have a car, and a bench in the back of it.', 'good'); xp(G, 30); } return ok(); }
  function refuel(G) { const C = G.car; if (busy(G) || !C || C.at !== G.at) return no('The car is not here.'); if (!count(G, 'fuel')) return no('You have no petrol.'); if (C.fuel > 9) return no('The tank is full.'); spend(G, 'fuel', 1); C.fuel += 1; return ok(); }

  // ---- trading: things for things
  function market(G) { const id = PLACES[G.at]?.trade; if (!id) return null; const m = G.market[id]; if (!m || G.t - m.t > 72) { const s = {}; for (const [i, n] of Object.entries(MARKETS[id].stock)) { const k = n <= 1 ? 1 : int(G, Math.ceil(n / 2), n); s[i] = k; } G.market[id] = { t: G.t, s }; } return G.market[id].s; }
  const price = (G, i, buy) => buy ? Math.ceil(ITEMS[i][3] * (G.flags.boy && G.at === 'town' ? 1.05 : 1.25)) : Math.floor(ITEMS[i][3] * .8 * 10) / 10;
  const worth = (G, L, buy) => Object.entries(L).reduce((s, [i, n]) => s + price(G, i, buy) * n, 0);
  function trade(G, mine, theirs) { if (busy(G)) return no('Not now.'); const s = market(G); if (!s) return no('Nobody trades here.'); if (Object.entries(mine).some(([i, n]) => !has(G, i, n) || ITEMS[i][1] === 'story' || n < 0) || Object.entries(theirs).some(([i, n]) => (s[i] || 0) < n || n < 0)) return no('That is not there.'); if (worth(G, mine) + 1e-6 < worth(G, theirs, 1)) return no('That is not enough.'); for (const [i, n] of Object.entries(mine)) if (n) { take(G, i, n); s[i] = (s[i] || 0) + n; } for (const [i, n] of Object.entries(theirs)) if (n) { s[i] -= n; if (!s[i]) delete s[i]; give(G, i, n); } return ok(); }

  // ---- things that happen on the road
  function event(G, reg) { const L = Object.keys(EVENTS).filter(e => !G.happened.includes(e) && (!EVENTS[e].reg || EVENTS[e].reg.includes(reg)) && (!EVENTS[e].night || night(G))); if (!L.length) { G.happened = G.happened.slice(-4); return; } G.event = pick(G, L); G.happened.push(G.event); G.trip.quiet = 0; }
  const canOpt = (G, o) => { const n = o[1]; return !n || (n.any ? n.any.some(i => has(G, i)) : n.tool ? has(G, n.tool) : Object.entries(n).every(([i, k]) => has(G, i, k))); };
  function answer(G, k) {
    const E = EVENTS[G.event], o = E?.opts[k]; if (!o) return no('Not now.'); if (!canOpt(G, o)) return no('You do not have that.'); const n = o[1]; if (n) { if (n.any) take(G, n.any.filter(i => has(G, i)).sort((a, b) => ITEMS[a][3] - ITEMS[b][3])[0]); else if (n.tool) use(G, n.tool); else for (const [i, q] of Object.entries(n)) take(G, i, q); }
    let r = o[2]; if (Array.isArray(r)) r = chance(G, r[0]) ? r[1] : r[2]; G.event = null; G.found = null; if (r.give) { const got = Object.fromEntries(Object.entries(r.give).filter(x => x[1])); for (const [i, q] of Object.entries(got)) give(G, i, q); G.found = got; } if (r.fill) { const q = Math.min(r.fill, G.inv.bottle || 0); take(G, 'bottle', q) && give(G, 'water', q); }
    for (const s of ['food', 'water', 'rest', 'warm', 'rads']) if (r[s]) G[s] = clamp(G[s] + r[s], 0, 100); if (r.hp) { G.hp = Math.max(1, Math.min(maxHp(G), G.hp + r.hp)); } if (r.wound) wound(G, r.wound); if (r.flag) G.flags[r.flag] = 1; if (r.say) say(G, r.say, 'story'); if (r.xp) xp(G, r.xp); if (r.hours) pass(G, r.hours, { out: 1 }); if (r.foe && !G.dead) fightWith(G, r.foe, 'road'); return ok({ say: r.say });
  }

  // ---- meeting somebody, and fighting
  function meet(G, reg) { const g = pick(G, ROADFOES[reg][night(G) ? 'night' : 'day']); if (G.trip) G.trip.quiet = 0; G.meet = { who: GROUPS[g] || [g], hid: 0 }; }
  const hideOdds = G => clamp(.5 + (night(G) ? .2 : 0) + (perk(G, 'quiet') ? .2 : 0) + (G.weather === 'fog' ? .15 : 0) - (G.trip?.by === 'bike' ? .1 : 0) - (G.trip?.by === 'car' ? .3 : 0), .1, .95);
  const runOdds = G => clamp((G.trip?.by === 'car' ? .95 : G.trip?.by === 'bike' ? .8 : .42) - (G.wounds.broken ? .3 : 0) - (load(G) > limit(G) ? .2 : 0), .05, .97);
  const fee = G => G.meet ? G.meet.who.reduce((s, k) => s + (FOES[k].pay || 0), 0) : 0;
  function face(G, how, pay) {
    const M = G.meet; if (!M) return no('Nobody is there.');
    if (how === 'fight') { startFight(G, M.who, 'road'); return ok(); }
    if (how === 'pay') { if (!fee(G)) return no('They cannot be paid.'); if (!pay || worthRaw(pay) < fee(G) || Object.entries(pay).some(([i, n]) => !has(G, i, n) || ITEMS[i][1] === 'story')) return no('That is not enough for them.'); for (const [i, n] of Object.entries(pay)) take(G, i, n); G.meet = null; say(G, 'They take it and step off the road.'); return ok({ away: 1 }); }
    if (chance(G, how === 'hide' ? hideOdds(G) : runOdds(G))) { G.meet = null; say(G, how === 'hide' ? 'You lie flat until the steps have gone.' : 'You run until your chest burns. Nobody follows.'); if (how === 'run') G.rest = Math.max(0, G.rest - 5); xp(G, 2); return ok({ away: 1 }); }
    say(G, how === 'hide' ? 'They see you.' : 'They are faster.', 'bad'); startFight(G, M.who, 'road', -1); return ok();
  }
  const worthRaw = L => Object.entries(L).reduce((s, [i, n]) => s + ITEMS[i][3] * n, 0);
  const fightWith = (G, g, from) => startFight(G, GROUPS[g] || [g], from);
  function startFight(G, who, from, less = 0) { G.meet = null; G.stats.fights++; G.fight = { from, foes: who.map((k, i) => ({ k, hp: FOES[k].hp * (G.mode === 'winter' ? 1.15 : 1), gap: Math.max(0, FOES[k].gap + less + (i ? 1 : 0)), act: 0, reel: 0 })), breath: 4, guard: 0, round: 1, lines: [], hits: [] }; for (const f of G.fight.foes) next(G, f); }
  const next = (G, f) => { const F = FOES[f.k]; f.act = F.acts.indexOf(weigh(G, F.acts, a => a[3])); };
  const melee = G => Object.keys(G.inv).filter(i => ITEMS[i][6]?.dmg).sort((a, b) => ITEMS[b][6].dmg[1] - ITEMS[a][6].dmg[1])[0] || null;
  const guns = G => ['bow', 'pistol', 'shotgun'].filter(i => has(G, i));
  const range = (G, a) => { const i = a === 'strike' || a === 'heavy' ? melee(G) : a, S = i && ITEMS[i][6]; return a === 'strike' || a === 'heavy' ? (S ? S.dmg : [4, 6]).map(n => Math.round(n * (a === 'heavy' ? 1.9 : 1))) : S.shot || S.burst; };
  function cannot(G, a, k) { const F = G.fight; if (!F) return 'No fight.'; const f = F.foes[k]; if (['strike', 'heavy', ...guns(G)].includes(a) && (!f || f.hp <= 0)) return 'Choose who.'; const need = { strike: 1, heavy: 2, bow: 1, pistol: 1, shotgun: 1, firebomb: 1 }[a] || 0; if (F.breath < need) return 'Out of breath'; if (a === 'strike' || a === 'heavy') { const r = ITEMS[melee(G)]?.[6].reach || 0; if (f.gap > r) return 'Too far'; } if (['bow', 'pistol', 'shotgun'].includes(a)) { const S = ITEMS[a][6]; if (!has(G, a)) return 'You have none'; if (!has(G, S.ammo)) return `No ${ITEMS[S.ammo][0].toLowerCase()}s`; if (S.near !== undefined && f.gap > S.near) return 'Too far'; } if (a === 'firebomb' && !has(G, 'firebomb')) return 'You have none'; if (a === 'bandage' && !has(G, 'bandage')) return 'You have none'; return null; }
  // One round: you act, then everyone still standing does what they showed. F.hits tells the page what to draw.
  function fight(G, a, k = 0) {
    const F = G.fight; if (!F || G.dead) return no('No fight.'); if (!F.foes[k] || F.foes[k].hp <= 0) k = F.foes.findIndex(f => f.hp > 0); const c = cannot(G, a, k); if (c) return no(c + '.'); const f = F.foes[k], hits = F.hits = []; F.guard = 0; F.lines = [];
    const hurt = (x, n) => { const E = FOES[x.k]; n = Math.max(1, Math.round(n * (1 - (E.armour || 0)) * (x.reel ? 1.5 : 1))); x.hp -= n; hits.push({ on: F.foes.indexOf(x), n, dead: x.hp <= 0 }); if (x.hp <= 0) F.lines.push(`${E.n} goes down.`); return n; };
    if (a === 'strike' || a === 'heavy') { F.breath -= a === 'heavy' ? 2 : 1; const w = melee(G), [lo, hi] = range(G, a); if (chance(G, a === 'heavy' ? .84 : .94)) { const n = hurt(f, int(G, lo, hi)); F.lines.push(`You hit for ${n}.`); if (a === 'heavy' && f.hp > 0 && chance(G, .4)) { f.reel = 1; F.lines.push(`${FOES[f.k].n} staggers.`); } } else { F.lines.push('You miss.'); hits.push({ on: k, miss: 1 }); } if (w) use(G, w); }
    else if (['bow', 'pistol', 'shotgun'].includes(a)) { const S = ITEMS[a][6]; F.breath--; take(G, S.ammo); hits.push({ shot: a }); if (chance(G, S.hit + (perk(G, 'aim') ? .12 : 0) - (a === 'bow' && f.gap === 0 ? .2 : 0))) { const n = hurt(f, int(G, ...S.shot)); F.lines.push(`You hit for ${n}.`); if (a === 'bow' && chance(G, .5)) give(G, 'arrow'); } else { F.lines.push('The shot goes wide.'); hits.push({ on: k, miss: 1 }); } }
    else if (a === 'firebomb') { take(G, 'firebomb'); F.breath--; hits.push({ shot: 'fire' }); for (const x of F.foes) if (x.hp > 0) hurt(x, int(G, ...ITEMS.firebomb[6].burst)); F.lines.push('Fire runs across the ground.'); }
    else if (a === 'guard') { F.guard = 1; F.breath = Math.min(5, F.breath + 2); F.lines.push('You set your feet.'); }
    else if (a === 'back') { F.breath = Math.min(5, F.breath + 1); for (const x of F.foes) if (x.hp > 0 && chance(G, .75)) x.gap = Math.min(3, x.gap + 1); F.lines.push('You give ground.'); }
    else if (a === 'bandage') { take(G, 'bandage'); delete G.wounds.bleed; G.hp = Math.min(maxHp(G), G.hp + 10 * (perk(G, 'medic') ? 1.5 : 1)); F.lines.push('You bind the cut with your teeth.'); }
    else if (a === 'run') { const far = Math.min(...F.foes.filter(x => x.hp > 0).map(x => x.gap)); if (chance(G, clamp(.3 + far * .2 - (G.wounds.broken ? .25 : 0) + (F.breath > 2 ? .1 : 0), .05, .9))) { say(G, 'You get away.'); return over(G, 'ran'); } F.lines.push('You turn to run. There is no room.'); }
    else return no('What?');
    if (F.foes.every(x => x.hp <= 0)) return over(G, 'won');
    for (const x of F.foes) { if (x.hp <= 0) continue; const E = FOES[x.k], A = E.acts[x.act], i = F.foes.indexOf(x);
      if (x.reel) { x.reel = 0; F.lines.push(`${E.n} finds its feet again.`.replace('its', E.kind === 'man' ? 'their' : 'its')); next(G, x); continue; }
      if (F.foes.length === 1 && E.brave && x.hp < E.hp * .3 && chance(G, E.brave)) { F.lines.push(`${E.n} turns and runs.`); x.hp = 0; x.fled = 1; hits.push({ on: i, fled: 1 }); continue; }
      if (x.gap > 0 && !E.far) { x.gap -= A[4] && x.gap > 1 ? 2 : 1; if (x.gap > 0 || !A[4]) { F.lines.push(`${E.n} comes closer.`); if (!A[4]) next(G, x); continue; } }
      if (!A[2]) { F.lines.push(`${E.n} ${A[0]}.`); next(G, x); continue; }
      if (F.guard && A[4]) { const n = blow(G, int(G, A[1], A[2]) * .25); hits.push({ me: n, by: i, block: 1 }); x.reel = 1; F.lines.push(`${E.n} ${A[0]}. You were ready: ${n}. Now they are open.`); next(G, x); if (G.dead) return ok(); continue; }
      if (chance(G, .1)) { F.lines.push(`${E.n} ${A[0]} and misses.`); hits.push({ me: 0, by: i }); next(G, x); continue; }
      const n = blow(G, int(G, A[1], A[2]) * (F.guard ? .4 : 1)); hits.push({ me: n, by: i, heavy: A[4] }); F.lines.push(`${E.n} ${A[0]}: ${n}.`); if (E.rad) G.rads = Math.min(100, G.rads + E.rad * .5); if (!F.guard) { if (n > 9 && chance(G, .3) && !G.wounds.bleed) wound(G, 'bleed'); if (n > 17 && chance(G, .14) && !G.wounds.broken) wound(G, 'broken'); if (E.sick && chance(G, E.sick) && !G.wounds.sick) wound(G, 'sick'); } next(G, x);
      if (G.dead) return ok({ hits });
    }
    F.round++; if (F.foes.every(x => x.hp <= 0)) return over(G, 'won'); return ok({ hits });
  }
  function blow(G, n) { n = Math.max(1, Math.round(n * (1 - gear(G, 'armour')) * (perk(G, 'thick') ? .85 : 1) * (G.mode === 'winter' ? 1.15 : 1))); G.hp -= n; if (G.hp <= 0) { G.hp = 0; G.dead = FOES[G.fight.foes.find(f => f.hp > 0).k].n; } return n; }
  function over(G, how) {
    const F = G.fight, got = {}; G.fight = null; G.after = { how, hits: F.hits, lines: F.lines, foes: F.foes.map(f => f.k) }; const room = G.room; G.room = null;
    if (how === 'won') { let n = 0; for (const f of F.foes) { if (!f.fled) for (const [i, k] of Object.entries(FOES[f.k].loot)) got[i] = (got[i] || 0) + k; n += FOES[f.k].xp * (f.fled ? .5 : 1); } for (const [i, k] of Object.entries(got)) give(G, i, k); G.found = got; say(G, `You are still standing.${Object.keys(got).length ? ' You take ' + list(got) + '.' : ''}`, 'good'); xp(G, Math.round(n)); if (F.from === 'room' && room) { const g = loot(G, room.r, room.first); G.found = { ...got }; for (const i in g) G.found[i] = (G.found[i] || 0) + g[i]; } }
    else { if (F.from === 'room' && room) place(G, G.at)['clear' + room.r] = 0; G.rest = Math.max(0, G.rest - 6); }
    return ok({ over: how, hits: F.hits });
  }

  // Going back after death: the last sleep, but never into a state that kills again at once.
  function revive(old) { const G = JSON.parse(JSON.stringify(old)); for (const k of ['food', 'water', 'warm']) G[k] = Math.max(G[k], 35); G.hp = Math.max(G.hp, 55); G.rads = Math.min(G.rads, 45); if (G.wounds.infect) delete G.wounds.infect; G.dead = null; G.stats.deaths = (G.stats.deaths || 0) + 1; G.rng = (G.rng + 977 * G.stats.deaths) | 0; return G; }

  // ---- what to do next, in one line
  function goal(G) {
    if (G.flags.ended) return ['The road is yours. Go where you like.', null];
    if (!has(G, 'crowbar') && !G.gates.bridge && !place(G, 'school').rooms[2]) return ['Find a crowbar. Harrow School had a workshop.', 'school'];
    if (!G.gates.bridge) return [G.known.bridge === 2 ? 'Mend the Long Bridge: 6 planks, 2 rope, 6 nails.' : 'Go north to the Long Bridge.', 'bridge'];
    if (!G.seen.town) return ['Cross the river to Market Vessel.', 'town'];
    if (!G.gates.wire) return has(G, 'pass') || has(G, 'cutters') ? ['Open the checkpoint in the north.', 'check'] : ['The checkpoint needs a pass. The soldiers at Crane Hill had them.', 'barracks'];
    if (!has(G, 'key14') && !G.seen.bunker) return ['Find the key to Bunker Fourteen in the command post at Crane Hill. Bring a torch.', 'barracks'];
    if (!has(G, 'codebook')) return ['Bunker Fourteen, west of Hollow Kirk. The ground is hot: bring a mask and filters, or drive.', 'bunker'];
    if (!G.gates.power) return ['Start the generator in Bunker Fourteen: 4 petrol, 2 wire, 2 battery cells.', 'bunker'];
    return ['Relay Nine, at the end of the road.', 'relay'];
  }
  // The place on the map to walk to now, if the goal itself is not on it yet: the known place with the least road left to it.
  function toward(G, to) { if (!to || to === G.at) return to; const far = { [to]: 0 }, todo = [to]; while (todo.length) { todo.sort((a, b) => far[b] - far[a]); const a = todo.pop(); for (const r of ROADS) { const b = r[0] === a ? r[1] : r[1] === a ? r[0] : 0; if (b && far[a] + km(a, b) < (far[b] ?? 1e9)) { far[b] = far[a] + km(a, b); todo.push(b); } } } return Object.keys(G.known).filter(p => p === G.at || route(G, p)).sort((a, b) => far[a] - far[b])[0]; }
  // whatever has been in the bag once is known to the recipe list
  function notice(G) { G.met ||= {}; for (const i in G.inv) G.met[i] = 1; for (const i in G.stash) G.met[i] = 1; }
  // Is this a game we can go on with? A damaged save must be caught here, not on the screen.
  function valid(G) { return !!G && G.v === VERSION && typeof G.t === 'number' && isFinite(G.t) && !!PLACES[G.at] && ['food', 'water', 'rest', 'warm', 'hp', 'rads'].every(k => typeof G[k] === 'number' && isFinite(G[k])) && !!G.inv && Object.entries(G.inv).every(([i, n]) => ITEMS[i] && n > 0) && Array.isArray(G.log) && Array.isArray(G.perks) && !!G.places && !!G.wounds; }

  const wrap = fn => (G, ...a) => { const r = fn(G, ...a); notice(G); return r; };
  const API = { VERSION, create: (s, m) => { const G = create(s, m); notice(G); return G; }, day, hour, night, has, perk, weight, load, limit, warmth, gear, ambient, maxHp, lit, here, store, place, roomOpen, blocked, km, route, road, shut, ways, plan, pace, busy, bench, station, count, shows, why, market, price, worth, worthRaw, canOpt, hideOdds, runOdds, fee, melee, guns, range, cannot, goal, toward, need, valid, revive, list, WORK, CARPARTS, clamp,
    travel: wrap(travel), step: wrap(step), closeScene: wrap(closeScene), finish: wrap(finish), goOn, search: wrap(search), work: wrap(work), fire: wrap(fire), sleep: wrap(sleep), wait: wrap(wait), consume: wrap(consume), craft: wrap(craft), build: wrap(build), gate: wrap(gate), carFix: wrap(carFix), refuel: wrap(refuel), trade: wrap(trade), answer: wrap(answer), face: wrap(face), fight: wrap(fight), choose: wrap(choose), move: wrap(move), drop: wrap(drop), pass, give, take, startFight };
  if (typeof module !== 'undefined') module.exports = API; else root.Sim = API;
})(this);
