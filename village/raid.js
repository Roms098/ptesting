// What comes to the village: raiders at any hour, fire in the roofs. And who lives there besides the grown: children, and Wystan's horse. Added to Village in village.js.
(function (root) {
  const M = typeof module !== 'undefined' ? { ...require('./land.js'), ...require('./town.js'), ...require('./realm.js'), ...require('./county.js'), ...require('./battle.js'), ...require('./folk.js') } : root, { PLACES, NESTS, FLAT, VALLEY, Town: T, Realm, County, Battle } = M;
  const FIRST = 2, PAUSE = 2, CHANCE = .42, FAR = 42, HOME = 50, BURN = 34, REIN = 2.3, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), num = Number.isFinite;
  // Who comes, and how many. A walled town sees fewer of them.
  function band(s, r = Math.random) {
    const camps = Object.keys(s.men).filter(id => !s.held.includes(id)), wild = camps.some(id => T.place(id).who === 'bandit'), empire = !wild || s.turn > 5 && r() < .3, rank = Realm.rank(s), ours = T.living(s).filter(p => T.canFight(p)).length, n = Math.round(cl(3 + s.turn / 3 + 2 * (s.gen || 0) - (rank > 1) - (rank > 2), 3, Math.max(3, Math.min(9, ours + 1))));
    // From the second year on it may be the wild instead: goblins, then orcs, and while the chief lives, the chief, who sends them from every side at once.
    const has = id => !!(s.nests && s.nests[id] && s.nests[id].men.length); if (s.turn > 3 && Object.keys(NESTS).some(has) && r() < .36) {
      const lord = s.turn > 9 && has('den') && r() < .55, orcs = s.turn > 6 && (has('warren') || has('barrow') || has('den')), troll = s.turn > 15 && !lord && has('fell') && r() < .4, men = lord ? ['orclord'] : troll ? ['troll'] : []; let left = (Math.max(n, ours * .85) + 1) * (lord ? 1.9 : s.turn > 6 ? 1.35 : 1.1) - (lord ? 3 : troll ? 3.6 : 0); for (let i = 0; left > .4 && men.length < 18; i++) { const k = orcs && i % 3 === 0 && left > 1.2 ? 'orc' : i % 4 === 2 ? 'gobbow' : 'goblin'; men.push(k); left -= k === 'orc' ? 1.7 : .8; }
      return { who: 'wild', men, sides: lord ? Math.max(2, Math.min(4, Math.ceil(men.length / 2))) : men.length > 6 ? 2 : 1 };
    }
    return { who: empire ? 'empire' : 'bandit', men: Array.from({ length: n }, (_, i) => empire ? i === 5 ? 'knight' : i % 4 === 3 ? 'archer' : 'footman' : i === 5 ? 'reaver' : i % 4 === 3 ? 'bowman' : i % 3 === 2 ? 'spearman' : 'raider') };
  }
  // One throw of the dice for each season, kept in the save, so that loading does not change it.
  function plan(s, r, season) { const d = s.ride && typeof s.ride === 'object' ? s.ride : null; if (d && d.turn === s.turn) return d; const last = d && num(d.last) ? d.last : -9, come = s.phase === 'map' && s.turn >= FIRST && s.turn - last > PAUSE - 1 && Object.keys(s.men).some(id => !s.held.includes(id)) && r() < CHANCE; return s.ride = { turn: s.turn, last: come ? s.turn : last, at: come ? +(8 + r() * (season - 20)).toFixed(1) : null }; }

  const mix = {
    // ---- the raid ----
    raids() { const s = this.s, d = plan(s, () => this.rnd(), 120); if (d.at === null || d.done || this.clock < d.at || this.field && this.field.on || !T.living(s).length) return; d.done = 1; this.raid(band(s, () => this.rnd())); },
    // where a road leads in, some way out
    edge(n = 1) { const f = this.land.fire, L = []; for (let i = 0; i < 24; i++) { const a = i / 24 * 6.2832, x = f.x + Math.cos(a) * FAR, y = f.y + Math.sin(a) * FAR * .8; if (!this.land.shut(x, y) && this.land.way(x, y, f.x, f.y + 2)?.length) L.push([VALLEY.road(x, y), x, y]); } L.sort((a, b) => a[0] - b[0]); const e = L[Math.floor(this.rnd() * Math.min(4, L.length))]; if (!e) return n > 1 ? [[f.x, f.y + 30]] : [f.x, f.y + 30]; if (n < 2) return [e[1], e[2]]; const S = [e]; while (S.length < n && S.length < L.length) { const far = q => Math.min(...S.map(o => Math.hypot(o[1] - q[1], o[2] - q[2]))); S.push(L.reduce((a, b) => far(b) > far(a) ? b : a)); } return S.map(q => [q[1], q[2]]); },
    raid(o) {
      const s = this.s, w = this.body('wystan'), fire = this.land.fire, W = w && this.out(w); if (!W || dist(W, fire) > HOME) return this.unseen(o); const E = this.edge(Math.max(2, o.sides || 1)).slice(0, o.sides || 1), [x, y] = E[0], X = fire.x, Y = fire.y;
      const roofs = this.land.builds.map((b, i) => ({ b, i })).filter(({ b }) => this.stands(b) && !FLAT[b.k] && !b.fire).map(({ b, i }) => { const [a, c] = this.land.door(b); return { i, x: a - X, y: c - Y }; }).sort((a, b) => Math.hypot(a.x + X - x, a.y + Y - y) - Math.hypot(b.x + X - x, b.y + Y - y)).slice(0, Math.min(3, Math.ceil(o.men.length / 2.5)));
      const B = this.field = new Battle({ seed: s.seed * 977 + s.turn * 31 + 9, level: Math.max(1, Math.min(6, 1 + s.turn / 3 | 0)) + 2 * (s.gen || 0), men: o.men, ki: s.ki, mercy: s.mercy, folk: [], shut: (a, b) => this.land.shut(X + a, Y + b), raid: { from: { x: x - X, y: y - Y }, froms: E.map(q => ({ x: q[0] - X, y: q[1] - Y })), who: o.who, targets: roofs, riders: s.turn > 3 || o.who === 'empire', way: (a, b, c, d) => (this.land.way(X + a, Y + b, X + c, Y + d) || []).map(q => [q[0] - X, q[1] - Y]) } });
      Object.assign(B, { id: 'ashwick', at: [X, Y], on: 1, who: o.who, home: 1 }); this.rouse(); const side = Math.abs(x - X) > Math.abs(y - Y) ? x > X ? 'east' : 'west' : y > Y ? 'south' : 'north'; this.say('raid', { x, y, who: o.who, n: o.men.length, side, sides: E.length, chief: o.men.includes('orclord') }); return B;
    },
    // The bell. Whoever can hold a weapon comes; the others go behind the hall's door.
    rouse() {
      const L = this.land, hall = L.builds.findIndex(b => b.k === 'hall' && this.stands(b)); for (const p of this.people) { if (p.id === 'wystan' || p.f) continue; if (p.inside !== undefined) { [p.x, p.y] = L.free(...L.door(L.house(p.inside))); delete p.inside; } this.drop(p); p.act = null; p.way = []; p.wait = 0; p.task = null; if (dist(p, L.fire) > HOME) continue;
        if (T.canFight(T.get(this.s, p.id))) this.enter(p); else p.task = hall < 0 ? { k: 'go', x: L.fire.x, y: L.fire.y + 2 } : { k: 'bed', i: hall }; }
    },
    // What happens at home while he is far away: a few dice, and a runner with the news.
    unseen(o) {
      const s = this.s, near = this.people.filter(p => dist(this.out(p), this.land.fire) < HOME && T.canFight(T.get(s, p.id))).map(p => T.get(s, p.id)), ours = near.reduce((n, p) => n + .6 + p.skill, 0) * (1 + Realm.rank(s) * .15), roofs = this.land.builds.filter(b => this.stands(b) && !FLAT[b.k] && b.k !== 'hall'), won = ours * (.75 + this.rnd() * .5) > o.men.length, hurt = near.length ? near[Math.floor(this.rnd() * near.length)] : null, out = { who: o.who, won, n: o.men.length };
      if (hurt && this.rnd() < .7) { hurt.hp = Math.max(.25, hurt.hp - .35); out.hurt = hurt.id; } if (won) { s.points += 3; s.work += 1; s.heart = cl(s.heart + 3, 0, 100); } else { const b = roofs[Math.floor(this.rnd() * roofs.length)]; if (b && Realm.rank(s) < 3) { this.fall(b); out.burnt = b.k; } out.food = Math.min(s.food, 2 + Math.floor(this.rnd() * 4)); s.food -= out.food; s.heart = cl(s.heart - 6, 0, 100); } this.say('news', out); return null;
    },
    // ---- fire ----
    kindle(i) { const b = this.land.builds[i]; if (!b || b.fire || !this.stands(b)) return; b.fire = .06; for (const p of this.people) if (p.inside === i && p.id !== 'wystan') { [p.x, p.y] = this.land.free(...this.land.door(b)); delete p.inside; p.task = null; p.way = []; } this.say('fire', { b: b.k, x: b.x, y: b.y }); },
    fall(b) { delete b.fire; delete b.fix; b.broken = 1; b.char = 1; this.land.block(); this.shove(); this.say('ash', { b: b.k, x: b.x, y: b.y }); },
    blaze(dt) { if (this.field && this.field.raid) for (const q of this.field.raid.targets) if (q.lit && !q.seen) { q.seen = 1; this.kindle(q.i); } for (const b of this.land.builds) if (b.fire) { b.fire += dt / BURN * (Realm.rank(this.s) > 2 ? .45 : 1); if (b.fire >= 1) this.fall(b); } },
    burning() { return this.land.builds.findIndex(b => b.fire); },
    // Water from the well, sand, wet cloth. Two people put a young fire out, four an old one.
    douse(p, q, o, dt) { const L = this.land, b = L.builds[o.i]; if (!b || !b.fire) { p.task = null; p.act = null; return; } if (!p.act || p.act.k !== 'douse') { const C = L.corners(b, .7), k = this.people.indexOf(p) % 2, e = k ? [C[0], C[1]] : [C[3], C[0]], u = .1 + this.rnd() * .8, s = L.free(e[0][0] + (e[1][0] - e[0][0]) * u, e[0][1] + (e[1][1] - e[0][1]) * u + .3); p.act = { k: 'douse', x: s[0], y: s[1], t: 0 }; } const a = p.act; if (!this.go(p, q, a.x, a.y, dt, .6, 1.9)) return; const [mx, my] = L.middle(b); this.face(p, mx, my); a.on = 1; const n = Math.floor(a.t / 1.6); a.t += dt; if (Math.floor(a.t / 1.6) !== n) this.say('splash', { x: b.x, y: b.y }); b.fire -= dt * (p.id === 'wystan' ? .085 : .045); if (b.fire <= 0) { delete b.fire; p.task = p.act = null; this.say('out', { b: b.k, x: b.x, y: b.y }); } },
    // ---- children ----
    // They stay near the fire by day, follow someone they like, and are indoors at night.
    small(dt) {
      const K = this.kids ||= [], ids = this.s.kids || []; if (K.length !== ids.length || K.some(k => !ids.includes(k.id))) { this.kids = ids.map(id => K.find(k => k.id === id) || { id, kid: 1, x: this.land.fire.x + 1.5, y: this.land.fire.y + 2, face: 0, step: 0, v: 0, way: [], wait: 1 }); } const hide = this.part === 'night' || this.field && this.field.home && this.field.on; for (const k of this.kids) { k.v = 0; if (hide) { k.hid = 1; continue; } k.hid = 0; if ((k.wait -= dt) > 0) continue; if (!k.at) { const pal = this.people[Math.floor(this.rnd() * this.people.length)], near = pal && pal.inside === undefined && dist(pal, this.land.fire) < 18 && this.rnd() < .5, c = near ? pal : this.land.fire, s = this.land.free(c.x + this.rnd() * 5 - 2.5, c.y + this.rnd() * 4 - 1); if (!s) continue; k.at = s; k.run = this.rnd() < .4 ? 1.7 : .9; } if (this.go(k, { hp: 1, leg: 1 }, ...k.at, dt, .4, k.run)) { k.at = null; k.wait = 1 + this.rnd() * 5; } }
    },
    // ---- the horse ----
    // It waits by the fire. On it he is three times as fast, and it comes when he whistles.
    get horse() { return this.steed ||= (() => { const a = this.s.valley && this.s.valley.horse, [x, y] = this.land.free(...(Array.isArray(a) && num(a[0]) && num(a[1]) ? a : [this.land.fire.x - 4.4, this.land.fire.y + 4.6])) || [0, 6]; return { x, y, face: 1.2, step: 0, v: 0, way: [], come: 0 }; })(); },
    get riding() { const p = this.body('wystan'); return !!(p && p.ride); },
    ride() {
      const p = this.body('wystan'), h = this.horse; if (!p || !this.lead || this.indoors) return null; if (p.f) { if (!p.f.mount) return null; p.f.mount = 0; this.alight(p); return 'off'; } if (p.ride) { this.alight(p); return 'off'; } if (T.get(this.s, 'wystan').lost === 'foot') { this.say('no', { x: p.x, y: p.y, text: 'Not with one foot' }); return null; }
      if (dist(p, h) < REIN) { this.drop(p); p.act = p.task = null; p.way = []; p.x = h.x; p.y = h.y; p.face = h.face; p.ride = 1; h.come = 0; h.way = []; if (this.lead) this.lead.path = null; this.say('mount', { x: p.x, y: p.y }); return 'on'; } h.come = 1; h.way = []; this.say('whistle', { x: p.x, y: p.y }); return 'come';
    },
    alight(p) { if (!p.ride) return; const h = this.horse; p.ride = 0; Object.assign(h, { x: p.x, y: p.y, face: p.face, v: 0, way: [], come: 0 }); const s = this.land.free(p.x + .9, p.y + .3) || [p.x, p.y]; if (!p.f && Math.hypot(s[0] - p.x, s[1] - p.y) < 2.2) [p.x, p.y] = s; this.say('alight', { x: p.x, y: p.y }); },
    stable(dt) {
      const h = this.horse, p = this.body('wystan'); if (!p) return; if (p.f && p.ride && !p.f.mount) this.alight(p); if (p.ride) { h.x = p.x; h.y = p.y; h.face = p.face; h.v = p.v; h.step += p.v * dt / (p.v > 5.5 ? 3.4 : p.v > 2.6 ? 2.5 : 1.7); return; } h.v = 0; if (!h.come) return; const g = this.out(p); if (dist(h, g) < 1.7) { h.come = 0; h.way = []; return; }
      if (!h.way.length || Math.hypot(h.gx - g.x, h.gy - g.y) > 3) { const w = this.land.way(h.x, h.y, g.x, g.y) || []; h.way = w; h.gx = g.x; h.gy = g.y; if (!w.length) { h.come = 0; return; } } const [X, Y] = h.way[0], dx = X - h.x, dy = Y - h.y, d = Math.hypot(dx, dy) || .001, far = dist(h, g), v = far > 9 ? 7.2 : far > 4 ? 4 : 1.7, m = Math.min(d, v * dt); h.x += dx / d * m; h.y += dy / d * m; h.face = Math.atan2(dx, dy); h.v = v; h.step += m / (v > 5.5 ? 3.4 : v > 2.6 ? 2.5 : 1.7); if (d < .2) h.way.shift();
    },
  };
  const out = { Raid: { band, plan, mix, FAR, HOME, BURN, REIN, into: V => Object.defineProperties(V.prototype, Object.getOwnPropertyDescriptors(mix)) } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
