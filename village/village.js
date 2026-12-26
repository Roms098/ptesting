// The village in real time: people walk to their work, carry things home, build, eat at the fire and sleep. No drawing here. Seasons, hunger and healing are in town.js.
(function (root) {
  const M = typeof module !== 'undefined' ? { ...require('./land.js'), ...require('./town.js'), ...require('./folk.js'), ...require('./county.js'), ...require('./battle.js'), ...require('./rooms.js'), ...require('./realm.js'), ...require('./raid.js') } : root, { Rooms: R, Realm, Raid, personOf, SIZE, UX, UY, Land, FLAT, Town: T, FOLK, County, Battle } = M, { SPOT, CAMP, LAIR } = County;
  const DAY = 84, DUSK = 14, SLEEP = 22, SEASON = DAY + DUSK + SLEEP, WALK = 2.2, CROP = [19, 13, 7.5], CUT = 14, FORGE = 52, SEE = 9, SEEN = 46, MEET = 21, SCENT = 32, NEAR = 13, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), num = Number.isFinite;
  const MEND = 40, BEDS = { hall: 4, house1: 2, house2: 2, house: 2, longhouse: 4 }, STORE = { barn: 1, store: 1, granary: 1 }, MANY = { house: 1, store: 1, field: 1 }, FIX = 4;
  // What people say when nothing presses. Each has their own.
  const TALK = { wystan: ['I was dead for an hour. It was quiet.', 'The page says we need more wood.'], garrick: ['Iron does not lie.', 'Hold it lower, boy.'], hild: ['Deer at the stream this morning.', 'Twenty-one arrows. Yesterday it was twenty-two.'], tam: ['I am not afraid. I said so.', 'Father hits harder than he talks.'], marta: ['He would have liked this evening.', 'I sharpen it every night.'], oswin: ['My knees say rain.', 'In the army we had worse soup.'], bram: ['Good straight ash, that one.', 'I sing so I do not think.'], joss: ['I hit a pear at forty steps!', 'Is there more bread?'], edda: ['I dug a well once. I dug other things too.', 'Do not ask.'], corin: ['I left too early once.', 'This place can hold.'], sib: ['Smile. It annoys the Empire.', 'What a year. Ha!'], dunstan: ['Smell that soil.', 'Beans next to the wheat. Trust me.'], rafe: ['I was with the raiders one week. One!', 'Their soup was worse.'], nell: ['The lord never counted his deer.', 'I sleep better here.'] };
  const LEVY = ['Two meals a day. Better than home.', 'Where do they want us to stand?', 'My brother went to Stoneford. He did not come back.', 'Good boots. I will not ask whose.'], YOUNG = ['I was born behind that wall.', 'Mother says I hold it wrong.', 'I will see the sea one day.', 'Father cried at the harvest. I saw it.'], HEIR = ['They still call me the child.', 'I know every name on those stones.'], MORE = ['The road was long. This is better.', 'I can stay, then?', 'Good people here.'];
  const FOUND = { cart: s => { s.wood += 6; return 'A cart without a driver. We take 6 wood.'; }, sacks: s => { s.food += 8; return 'Someone hid 8 sacks of food here.'; }, hive: s => { s.heart = cl(s.heart + 8, 0, 100); return 'Honey for everyone. Hearts rise.'; }, chest: s => { s.work += 4; return 'A soldier\'s chest: 4 iron.'; }, stone: s => { s.points += 4; return 'An old name on a stone. The Ledger knows it: 4 points.'; }, spring: s => { for (const p of T.living(s)) { p.hp = cl(p.hp + .3); if (p.hp > .7) p.leg = p.arm = 1; } return 'Clean water out of the rock. The hurt feel better.'; } };

  // What there is to do first. Each pays once.
  const TASKS = [
    { id: 'walk', name: 'Stretch your legs', say: 'Drag on the left side to walk.', done: v => (v.s.walked || 0) > 6, gives: { food: 1 } },
    { id: 'work', name: 'Give someone work', say: 'Tap a person, then a tree or a field.', done: v => (v.s.tips || 0) > 0, gives: { wood: 2 } },
    { id: 'roof', name: 'Mend the broken house', say: 'It stands in the west. Go to it and press Build. It takes 4 wood.', done: v => !v.land.builds.some(b => b.broken), gives: { food: 3 } },
    { id: 'find', name: 'Look into the dark', say: 'Old things lie where nobody has been. Walk out and find one.', done: v => v.land.finds.some(f => f.open), gives: { points: 1 } },
    { id: 'night', name: 'See the morning', say: 'Everyone eats and sleeps. Each morning a new season starts.', done: v => v.s.turn > 0, gives: { food: 2 } },
    { id: 'store', name: 'Build a storehouse', say: 'Put it close to the trees. Then nobody carries wood far.', done: v => v.land.builds.some(b => b.k === 'store' && b.done >= 1), gives: { wood: 4 } },
    { id: 'nine', name: 'Nine at the fire', say: 'A free bed, food for all and good hearts bring someone new at dawn.', done: v => T.living(v.s).filter(p => !Realm.isLevy(p.id)).length > 8, gives: { heart: 5 } },
    { id: 'mill', name: 'Take Low Mill', say: 'Give people the work March. Open the map, choose the mill and press March.', done: v => v.s.held.length > 1, gives: { points: 3 } },
    { id: 'hollow', name: 'Clear Goblin Hollow', say: 'Goblins sit in the wood north-east of the bridge. Take three or four people. They never give up.', done: v => v.s.nests.hollow.back > 0, gives: { iron: 3 } },
    { id: 'all', name: 'Know the whole valley', say: 'Seven things lie hidden between Ashwick and the wood\'s edge.', done: v => v.land.finds.slice(0, 7).every(f => f.open), gives: { iron: 5 } },
  ];

  class Village {
    constructor(s) {
      this.s = s; const o = s.valley && typeof s.valley === 'object' ? s.valley : null; this.land = new Land(o || {}); this.land.wall = s.rank || 0; this.events = []; this.lead = null; this.field = null; this.old = []; this.goal = null; this.breath = 1; this.t = 0; this.seed = s.seed * 7919 + s.turn * 131 + 1; this.clock = 0; const back = o && num(o.clock) && o.turn === s.turn; if (back) this.clock = cl(o.clock, 0, SEASON - .1);
      // buildings the old game knew only by name
      for (const k of s.built) if (T.BUILD[k] && !MANY[k] && !this.land.builds.some(b => b.k === k)) this.put(k); if (s.site) { if (!this.land.builds.some(b => b.k === s.site)) this.put(s.site, .01); s.site = null; }
      if (o && num(o.turn) && o.turn !== s.turn) { for (const b of this.land.builds) if (b.done < 1 || b.fix) this.finish(b, 1); if (Math.floor(o.turn / 4) !== Math.floor(s.turn / 4)) this.grow(); }
      this.people = []; this.muster(o && back && o.people && typeof o.people === 'object' ? o.people : {}); this.land.block();
    }
    rnd() { this.seed = this.seed + 0x6D2B79F5 | 0; let t = Math.imul(this.seed ^ this.seed >>> 15, 1 | this.seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
    put(k, done = 1) { const at = this.room(k); if (at) this.land.builds.push({ k, x: at[0], y: at[1], done }); this.land.block(); }
    // Everybody who lives here has a body here; the dead and the taken have none.
    muster(at = {}) { const L = T.living(this.s); this.people = this.people.filter(p => L.some(q => q.id === p.id)); L.forEach((q, i) => { if (this.people.some(p => p.id === q.id)) return; const a = at[q.id], fresh = !(Array.isArray(a) && num(a[0]) && num(a[1])), an = i * 2.4, [x, y] = this.land.free(...(fresh ? this.from || [this.land.fire.x + Math.cos(an) * (2 + i * .25), this.land.fire.y + 1 + Math.sin(an) * (1.6 + i * .2)] : a)) || [0, 6]; this.people.push({ id: q.id, x, y, face: this.rnd() * 6.28, step: this.rnd(), v: 0, way: [], task: null, act: null, carry: null, wait: this.rnd() * 2 }); if (!fresh && a[2] === 1) this.people.at(-1).task = { k: 'follow' }; }); }
    body(id) { return this.people.find(p => p.id === id); }
    say(k, o = {}) { this.events.push({ k, ...o }); if (this.events.length > 400) this.events.splice(0, 200); }
    get part() { return this.clock < DAY ? 'day' : this.clock < DAY + DUSK ? 'dusk' : 'night'; }
    fields() { return this.land.builds.filter(b => b.k === 'field'); } stands(b) { return b.done >= 1 && !b.broken; } opens(b) { return b.done >= 1; } beds() { return this.land.builds.reduce((n, b) => n + (this.stands(b) ? BEDS[b.k] || 0 : 0), 0); }

    // ---- building ----
    fits(k, x, y) {
      const L = this.land, b = { k, x, y }, B = T.BUILD[k]; if (!B) return 'Nobody knows how to build that.'; if (!MANY[k] && L.builds.some(q => q.k === k)) return 'We have one.'; if (this.s.wood < B.wood) return `It needs ${B.wood} wood. We have ${this.s.wood}.`;
      const C = L.corners(b, .5); if (!C.every(c => L.known(...c))) return 'Nobody has been there yet.'; const xs = C.map(c => c[0]), ys = C.map(c => c[1]);
      for (let Y = Math.min(...ys); Y <= Math.max(...ys); Y += .4) for (let X = Math.min(...xs); X <= Math.max(...xs); X += .4) if (L.inside(b, X, Y, .45)) { if (L.shut(X, Y)) return 'Something is in the way.'; if (L.builds.some(q => L.inside(q, X, Y, .3))) return 'Something is in the way.'; if (Math.hypot(X - L.fire.x, Y - L.fire.y) < 3.2) return 'Not on top of the fire.'; if (Math.abs(X) < 2.4 && Math.abs(Y + 28) < 6) return 'The bridge must stay free.'; }
      return L.shut(...L.door(b)) ? 'The door must stay free.' : null;
    }
    // a good free spot near a point
    room(k, x = 0, y = 5) { const w = this.s.wood; this.s.wood = 999; try { for (let r = 0; r < 34; r += .8) for (let i = 0, n = Math.max(1, Math.round(r * 5)); i < n; i++) { const a = i / n * 6.2832 + r, p = [x + Math.cos(a) * r, y + Math.sin(a) * r].map(v => Math.round(v * 4) / 4); if (this.land.known(...p) && M.VALLEY.road(...this.land.middle({ k, x: p[0], y: p[1] })) > (k === 'field' ? 3.4 : 1.8) && Math.hypot(p[0] - this.land.fire.x, p[1] - this.land.fire.y) > 6 && !this.land.builds.some(b => this.land.corners({ k, x: p[0], y: p[1] }, 1.2).some(c => this.land.inside(b, ...c, .8))) && !this.fits(k, ...p)) return p; } return null; } finally { this.s.wood = w; } }
    place(k, x, y, ids) { if (this.fits(k, x, y)) return false; this.s.wood -= T.BUILD[k].wood; this.land.builds.push({ k, x, y, done: 0 }); this.land.block(); this.shove(); this.send(this.land.builds.length - 1, ids); return true; }
    send(i, ids) { const b = this.land.builds[i], [x, y] = this.land.middle(b); if (!ids || !ids.length) ids = this.people.filter(p => { const q = T.get(this.s, p.id); return !q.lost && !p.task && q.hp > .45 && !(p.id === 'wystan' && this.lead); }).sort((a, c) => (T.get(this.s, c.id).job === 'rest') - (T.get(this.s, a.id).job === 'rest') || Math.hypot(a.x - x, a.y - y) - Math.hypot(c.x - x, c.y - y)).slice(0, 2).map(p => p.id); this.order(ids, { k: 'b', i }); }
    finish(b, quiet) { if (b.broken) { delete b.broken; delete b.fix; b.done = 1; } else b.done = 1; if (T.BUILD[b.k]) { const q = T.raise(this.s, b.k); if (q) { this.from = [2, 30]; if (this.people) this.muster(); this.from = null; if (!quiet) this.say('comes', { id: q }); } } if (!quiet) this.say('built', { b: b.k, x: b.x, y: b.y }); this.land.block(); this.shove(); }
    // Who works on a building now, and how many seconds it still takes them.
    builders(b) { const i = this.land.builds.indexOf(b); return this.people.filter(p => p.task && p.task.k === 'b' && p.task.i === i && p.act && p.act.on); }
    left(b) { const W = this.builders(b); return Math.ceil((b.broken ? MEND * (1 - (b.fix || 0)) : T.BUILD[b.k].work * (1 - b.done)) / (W.reduce((n, p) => n + this.pace(T.get(this.s, p.id)), 0) || 1)); }
    // The town has grown: its wall goes up.
    wall() { this.land.wall = this.s.rank || 0; this.land.block(); this.shove(); }
    shove() { for (const p of this.people || []) if (p.inside === undefined && this.land.shut(p.x, p.y)) { const f = this.land.free(p.x, p.y); if (f) [p.x, p.y] = f; p.way = []; p.act = null; } }
    grow() { for (const t of this.land.trees) if (t.wood < t.full && !this.land.builds.some(b => this.land.inside(b, t.x, t.y, 1))) t.wood = Math.min(t.full, t.wood + 1); }

    // ---- orders ----
    // What a tap at this point means.
    hit(x, y) {
      const L = this.land; let best = null, d = .75; for (const p of this.people) if (p.inside === undefined) { const q = Math.hypot(p.x - x, y > p.y ? (y - p.y) * 1.4 : Math.max(0, p.y - 2.7 - y)); if (q < d) { d = q; best = p; } } if (best) return { k: 'who', id: best.id }; if (!L.known(x, y)) return { k: 'go', x, y };
      const fi = L.finds.findIndex(f => !f.open && Math.hypot(f.x - x, (f.y - .6 - y) * .7) < 1.1); if (fi >= 0) return { k: 'find', i: fi };
      const in3 = b => [0, .8, 1.6, 2.4].some(h => L.inside(b, x, y + h, .1)); let bi = -1; L.builds.forEach((b, i) => { if (!FLAT[b.k] && in3(b) && (bi < 0 || b.y > L.builds[bi].y)) bi = i; }); if (bi >= 0) return { k: 'b', i: bi };
      const ti = L.near(L.trees, x, y, t => t.wood > 0 && Math.abs(t.x - x) < (y < t.y - 2.5 ? 1.3 : .7) && y < t.y + .5 && y > t.y - 6.5); if (ti >= 0) return { k: 'tree', i: ti };
      const an = L.props.find(p => p.k === 'anvil'); if (Math.hypot(an.x - x, an.y - .5 - y) < 1.4) return { k: 'forge' }; if (L.props.some(p => p.k === 'dummy' && Math.abs(p.x - x) < .9 && y < p.y + .7 && y > p.y - 2.8)) return { k: 'train' }; if (Math.hypot(L.fire.x - x, L.fire.y - y) < 1.1) return { k: 'fire' };
      const F = this.fields().findIndex(b => L.inside(b, x, y)); if (F >= 0) { const b = this.fields()[F]; return b.done >= 1 ? { k: 'field', i: F } : { k: 'b', i: L.builds.indexOf(b) }; } const Y = L.builds.findIndex(b => b.k === 'yard' && L.inside(b, x, y)); if (Y >= 0) return { k: 'b', i: Y }; return { k: 'go', x, y };
    }
    // Sends people to do something. Says how many can.
    order(ids, o) {
      const L = this.land; let n = 0; if (o.k === 'b') { const b = L.builds[o.i]; if (!b) return 0; if (b.broken && !b.fix) { if (this.s.wood < FIX) { this.say('no', { x: b.x, y: b.y, text: `It needs ${FIX} wood` }); return 0; } } else if (this.stands(b)) o = b.k === 'yard' ? { k: 'train' } : b.k === 'workshop' ? { k: 'forge' } : b.k === 'healer' || BEDS[b.k] ? { k: 'rest', b: o.i } : { k: 'go', x: L.door(b)[0], y: L.door(b)[1] }; }
      const spots = o.k === 'go' ? this.spots(o.x, o.y, ids.length) : null, JOB = { tree: 'wood', field: 'field', forge: 'forge', train: 'train', rest: 'rest', fire: 'rest' }[o.k];
      const to = o.k === 'go' ? o : o.k === 'tree' ? L.trees[o.i] : o.k === 'b' ? L.builds[o.i] : o.k === 'find' ? L.finds[o.i] : null; if (to && this.foe(to.x, to.y, 12)) { this.say('no', { x: to.x, y: to.y, text: `Not without ${personOf('wystan').name}` }); return 0; }
      ids.forEach((id, i) => { const q = T.get(this.s, id), p = this.body(id); if (!q || !p || p.f) return; if (JOB) { if (!T.setJob(this.s, id, JOB)) return; this.drop(p); q.at = o.k === 'tree' ? [L.trees[o.i].x, L.trees[o.i].y] : o.k === 'field' ? [this.fields()[o.i].x, this.fields()[o.i].y] : null; p.task = null; if (o.k === 'tree') p.want = o.i; } else { if (o.k === 'b' && q.lost) return; this.drop(p); p.task = o.k === 'go' ? { k: 'go', x: spots[i][0], y: spots[i][1] } : { ...o }; } p.act = null; p.way = []; p.wait = 0; n++; });
      if (n && o.k === 'b') { const b = L.builds[o.i]; if (b.broken && !b.fix) { this.s.wood -= FIX; b.fix = .001; } } return n;
    }
    setJob(ids, job) { let n = 0; for (const id of ids) { const p = this.body(id), q = T.get(this.s, id); if (p && T.setJob(this.s, id, job)) { this.drop(p); q.at = null; p.task = null; p.act = null; p.way = []; p.wait = 0; n++; } } return n; }
    spots(x, y, n) { const out = [], L = this.land; for (let r = 0; out.length < n && r < 9; r += .9) for (let i = 0, m = r ? Math.round(r * 6.2) : 1; i < m && out.length < n; i++) { const a = i / m * 6.2832, p = [x + Math.cos(a) * r, y + Math.sin(a) * r]; if (!L.shut(...p)) out.push(p); } while (out.length < n) out.push(L.free(x, y) || [0, 6]); return out; }
    // Whatever is in someone's hands goes to the store, so nothing is lost.
    drop(p) { if (p.carry === 'food') this.s.food++; else if (p.carry) this.s.wood++; if (p.act && p.act.k === 'forge') this.s.wood++; p.carry = null; }

    // ---- one step ----
    step(dt) {
      this.t += dt; const L0 = this.lead, moves = L0 && Math.hypot(L0.x, L0.y) > .15; if (!(moves && L0.run && !this.blown)) this.breath = Math.min(1, this.breath + dt * .1); if (this.breath > .35) this.blown = 0; const was = this.part, s = this.s; this.clock = this.busy ? Math.min(this.clock + dt, (this.clock < DAY ? DAY : this.clock < DAY + DUSK ? DAY + DUSK : SEASON) - .01) : this.clock + dt; const now = this.part; if (was !== now) this.turn(now); if (this.clock >= SEASON) this.dawn();
      this.raids(); this.front(dt); this.blaze(dt); this.small(dt); this.stable(dt); if (this.indoors) this.roam(dt); for (const p of this.people) { if (p.inside !== undefined) continue; if (!p.f) { const q = T.get(s, p.id); if (p.id === 'wystan' && this.lead) this.led(p, q, dt); else this.live(p, q, dt); } if ((p.n = (p.n || 0) + 1) % 10 === 0) this.land.look(p.x, p.y, p.id === 'wystan' ? 12.5 : SEE); }
      const L = this.people; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (a.inside !== undefined || b.inside !== undefined || a.f || b.f) continue; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || .01, m = .56 - d; if (m > 0) { const k = m * Math.min(1, dt * 7) / 2, ux = d > .02 ? dx / d : 1, uy = d > .02 ? dy / d : 0; this.nudge(a, -ux * k, -uy * k); this.nudge(b, ux * k, uy * k); } }
    }
    nudge(p, x, y) { if (!this.land.shut(p.x + x, p.y)) p.x += x; if (!this.land.shut(p.x, p.y + y)) p.y += y; }
    turn(part) {
      if (part === 'dusk') { this.say('dusk'); this.people.forEach((p, i) => { if (p.id === 'wystan' && this.lead || p.f || p.task && p.task.k === 'follow') return; this.drop(p); p.act = null; p.back = p.task && p.task.k === 'b' ? p.task : null; const a = i / this.people.length * 6.2832 + .4, r = 1.7 + (i % 2) * .8, f = this.land.fire, at = this.land.free(f.x + Math.cos(a) * r * 1.2, f.y + Math.sin(a) * r) || [f.x, f.y + 2]; p.task = { k: 'sit', x: at[0], y: at[1] }; p.way = []; p.wait = 0; }); }
      else if (part === 'night') { this.say('night'); const H = this.land.builds.map((b, i) => [b, i]).filter(([b]) => this.stands(b) && BEDS[b.k]).flatMap(([b, i]) => Array(BEDS[b.k]).fill(i)); this.people.forEach((p, i) => { if (p.id === 'wystan' && this.lead || p.f || p.task && p.task.k === 'follow') return; const h = H[i]; p.act = null; p.way = []; p.wait = this.rnd() * 3; p.task = h === undefined ? { k: 'sleep' } : { k: 'bed', i: h }; }); }
    }
    dawn() {
      this.clock = 0; const s = this.s, out = this.away(), R = T.dawn(s, out), free = this.beds() - T.living(s).filter(p => !Realm.isLevy(p.id)).length; for (const p of this.people) { if (p.inside !== undefined && !(this.indoors && p.id === 'wystan')) { [p.x, p.y] = this.land.free(...this.land.door(this.land.house(p.inside))); delete p.inside; } p.task = p.task && p.task.k === 'follow' ? p.task : p.back || null; p.back = null; p.act = null; p.way = []; p.wait = this.rnd() * 1.6; this.drop(p); }
      if (free > 0 && s.heart >= 50 && s.food >= T.living(s).length && (T.living(s).length < 26)) { this.from = [this.rnd() * 2 - 1, 34]; const id = T.join(s); if (id) { this.muster(); this.say('comes', { id }); R.lines.push(`${T.def(id).name} saw our smoke and asks for the free bed.`); } this.from = null; }
      this.old = []; if (this.field && !this.field.on) this.field = null; if (T.at(s) === 0) this.grow(); this.muster(); this.land.block(); this.shove(); this.say('dawn', { R });
    }
    // one step along the way; true when there
    go(p, q, x, y, dt, near = .3, run = 1) {
      if (Math.hypot(p.x - x, p.y - y) <= near) { p.v = 0; p.way = []; return true; } if (!p.way.length || p.to?.[0] !== x || p.to?.[1] !== y) { p.way = this.land.way(p.x, p.y, x, y) || []; p.to = [x, y]; if (!p.way.length) return true; }
      const [X, Y] = p.way[0], dx = X - p.x, dy = Y - p.y, d = Math.hypot(dx, dy) || .001, v = WALK * run * (q.leg < 1 ? .6 : 1) * (q.lost === 'foot' ? .5 : 1) * (q.hp < .45 ? .75 : 1) * (p.carry ? .85 : 1), m = Math.min(d, v * dt), ox = p.x, oy = p.y; this.nudge(p, dx / d * m, dy / d * m); p.face = Math.atan2(dx, dy); p.v = v; p.step += m / 1.45;
      if (Math.hypot(p.x - ox, p.y - oy) < m * .3) { if ((p.stuck = (p.stuck || 0) + dt) > .6) { p.stuck = 0; p.way = []; } } else p.stuck = 0; if (d < .12) { p.way.shift(); if (!p.way.length) { p.v = 0; return true; } } return false;
    }
    face(p, x, y) { p.face = Math.atan2(x - p.x, y - p.y); }
    store(p) { const b = this.land.builds[this.land.near(this.land.builds.map(b => { const [x, y] = this.land.door(b); return { x, y, b }; }), p.x, p.y, o => STORE[o.b.k] && this.stands(o.b))]; return b || this.land.builds[0]; }
    pace(q) { return T.pace(q) * T.will(this.s); }
    gain(p, what, n, x = p.x, y = p.y) { if (what === 'iron') this.s.work += n; else this.s[what] += n; this.say('gain', { what, n, x, y }); }
    chat(p, line) { this.say('say', { id: p.id, text: line || (L => L[Math.floor(this.rnd() * L.length)])(personOf(p.id).talk || (p.id === 'wystan' && this.s.gen ? HEIR : TALK[p.id]) || (Realm.isLevy(p.id) ? LEVY : this.s.kin?.[p.id]?.mum ? YOUNG : MORE)) }); }

    live(p, q, dt) {
      const L = this.land, o = p.task; p.v = 0; if (p.wait > 0) { p.wait -= dt; return; }
      if (!o || o.k === 'sit' || o.k === 'sleep') { const i = this.burning(); if (i >= 0 && q.hp > .4 && p.id !== 'wystan' && this.land.fire && dist(p, L.fire) < 60) { p.task = { k: 'douse', i }; p.act = null; p.way = []; return; } }
      if (o) {
        if (o.k === 'douse') return this.douse(p, q, o, dt); if (o.k === 'go') { if (this.go(p, q, o.x, o.y, dt)) p.wait = .5; return; }
        if (o.k === 'sit') { if (this.go(p, q, o.x, o.y, dt, .3, 1.25)) { this.face(p, L.fire.x, L.fire.y); p.act = { k: 'sit' }; if (this.rnd() < dt * .05) this.chat(p); } return; }
        if (o.k === 'sleep') { p.act = { k: 'sleep' }; return; }
        if (o.k === 'bed') { const [x, y] = L.door(L.builds[o.i]); if (this.go(p, q, x, y, dt, .6, 1.3)) p.inside = o.i; return; }
        if (o.k === 'follow') return this.lead ? this.follow(p, q, o, dt) : (p.task = null); if (o.k === 'find') return this.open(p, q, o, dt); if (o.k === 'b') return this.raise(p, q, o, dt); p.task = null; return;
      }
      const job = q.job; if (p.carry && job !== 'forge') return this.carryHome(p, q, dt); if (job === 'field' && T.at(this.s) !== 3) return this.farm(p, q, dt); if (job === 'wood' || job === 'field' && !q.lost) return this.cut(p, q, dt); if (job === 'forge') return this.smith(p, q, dt); if (job === 'train' || job === 'march') return this.drill(p, q, dt); return this.idle(p, q, dt);
    }
    carryHome(p, q, dt) { const b = this.store(p), [x, y] = L2(this.land.door(b), p.id); if (!this.go(p, q, x, y, dt, .7)) return; const w = p.carry; p.carry = null; this.gain(p, w, 1); }
    farm(p, q, dt) {
      const F = this.fields().filter(b => b.done >= 1); if (!F.length) return this.idle(p, q, dt); if (!p.act || p.act.k !== 'field') { const mine = f => this.people.filter(o => o !== p && o.act && o.act.k === 'field' && o.act.f === f).length, at = q.at || [p.x, p.y], f = F.slice().sort((a, b) => Math.hypot(a.x - at[0], a.y - at[1]) + mine(a) * 5 - Math.hypot(b.x - at[0], b.y - at[1]) - mine(b) * 5)[0]; p.act = { k: 'field', f, t: 0, x: f.x + (this.rnd() - .5) * 4.6, y: f.y + (this.rnd() - .5) * 2.6 }; }
      const a = p.act; if (!this.go(p, q, a.x, a.y, dt)) return; p.face = a.side ||= this.rnd() < .5 ? 1.57 : -1.57; a.on = 1; a.t += dt * this.pace(q); if (a.t >= CROP[T.at(this.s)]) { p.act = null; p.carry = 'food'; }
    }
    cut(p, q, dt) {
      const L = this.land; if (!p.act || p.act.k !== 'tree') { const at = q.at || (() => { const b = this.store(p); return [b.x, b.y]; })(); let i = p.want ?? -1; delete p.want; if (!L.trees[i]?.wood) i = L.near(L.trees, at[0], at[1], t => t.wood > 0 && L.known(t.x, t.y) && this.people.filter(o => o !== p && o.act && o.act.k === 'tree' && L.trees[o.act.i] === t).length < Math.min(2, t.wood)); if (i < 0) return this.idle(p, q, dt); const t = L.trees[i], s = p.x < t.x ? -1 : 1, spot = L.free(t.x + s * .85, t.y + .1) || [t.x, t.y + 1]; p.act = { k: 'tree', i, t: 0, x: spot[0], y: spot[1] }; }
      const a = p.act, t = L.trees[a.i]; if (!t.wood) { p.act = null; return; } if (!this.go(p, q, a.x, a.y, dt, .35)) return; this.face(p, t.x, t.y); a.on = 1; const beat = Math.floor(a.t); a.t += dt * this.pace(q); if (Math.floor(a.t) !== beat) { t.hit = this.t; this.say('chop', { x: t.x, y: t.y }); } if (a.t >= CUT) { t.wood--; p.act = null; p.carry = 'wood'; if (!t.wood) { t.fell = this.t; this.say('fell', { x: t.x, y: t.y }); L.block(); } }
    }
    smith(p, q, dt) {
      const L = this.land, W = L.builds.find(b => b.k === 'workshop' && this.stands(b)), an = W ? { x: L.door(W)[0] - .3, y: L.door(W)[1] + .9 } : L.props.find(o => o.k === 'anvil'), a = p.act; if (p.carry === 'food') return this.carryHome(p, q, dt);
      // Something was asked for: its wood and iron are paid already, so straight to the anvil.
      if (a && a.make && !this.s.anvil.length) p.act = null; if (this.s.anvil.length && !(a && a.k === 'forge' && !a.make)) { if (!a || !a.make) { this.drop(p); const i = this.people.filter(o => o !== p && o.act && o.act.k === 'forge').length, s = L.free(an.x + (i % 2 ? .95 : -.95), an.y + .15 + (i >> 1) * .7) || [p.x, p.y]; p.act = { k: 'forge', t: 0, x: s[0], y: s[1], make: 1 }; return; } if (!this.go(p, q, a.x, a.y, dt, .5)) return; this.face(p, an.x, an.y); a.on = 1; const beat = Math.floor(a.t / 1.3); a.t += dt; if (Math.floor(a.t / 1.3) !== beat) this.say('hammer', { x: an.x, y: an.y }); const k = T.hammer(this.s, dt * this.pace(q)); if (k) this.say('made', { item: k, id: p.id, x: an.x, y: an.y }); return; }
      if (a && a.k === 'forge') { if (!this.go(p, q, a.x, a.y, dt, .35)) return; this.face(p, an.x, an.y); a.on = 1; const beat = Math.floor(a.t / 1.3); a.t += dt * this.pace(q); if (Math.floor(a.t / 1.3) !== beat) this.say('hammer', { x: an.x, y: an.y }); if (a.t >= FORGE) { p.act = null; this.gain(p, 'iron', (this.s.held.includes('pit') ? 2 : 1) * (this.s.built.includes('workshop') ? 1.5 : 1)); } return; }
      if (!p.carry) { const [x, y] = L2(L.door(this.store(p)), p.id); if (!this.go(p, q, x, y, dt, .7)) return; if (this.s.wood < 1) { if (!p.told) { p.told = 1; this.chat(p, 'No wood for the forge.'); } p.wait = 3; return; } p.told = 0; this.s.wood--; p.carry = 'wood'; return; }
      const i = this.people.filter(o => o !== p && o.act && o.act.k === 'forge').length, spot = L.free(an.x + (i % 2 ? .95 : -.95), an.y + .15 + (i >> 1) * .7); if (this.go(p, q, spot[0], spot[1], dt, .5)) { p.carry = null; p.act = { k: 'forge', t: 0, x: p.x, y: p.y }; }
    }
    drill(p, q, dt) {
      const L = this.land, yard = L.builds.find(b => b.k === 'yard' && this.stands(b)), D = q.job === 'train' ? [...L.props.filter(o => o.k === 'dummy'), ...(yard ? [{ x: yard.x - 1.4, y: yard.y }, { x: yard.x + 1.4, y: yard.y }] : [])] : null, L1 = this.people.filter(o => T.get(this.s, o.id).job === q.job && !o.task), i = L1.indexOf(p);
      if (!p.act || p.act.k !== 'drill') { const c = D ? D[i % D.length] : { x: 2.4, y: -13 }, want = D ? [c.x + (i % 2 ? .95 : -.95), c.y + .1 + Math.floor(i / D.length / 2) * .8] : [c.x - 2.4 + (i % 5) * 1.1, c.y + 1 + Math.floor(i / 5) * 1.1], s = L.free(...want) || [p.x, p.y]; p.act = { k: 'drill', x: s[0], y: s[1], c: D ? c : null }; }
      const a = p.act; if (!this.go(p, q, a.x, a.y, dt)) return; a.on = 1; if (a.c) this.face(p, a.c.x, a.c.y); else p.face = Math.PI; T.train(this.s, q, dt / DAY);
    }
    // Free time: a hurt person sits down, others help on a building site, go to the well, or stop and talk.
    idle(p, q, dt) {
      const L = this.land; if (q.hp > .6 && !q.lost && p.id !== 'wystan') { const i = L.near(L.builds, p.x, p.y, b => (b.done < 1 || b.fix) && this.people.filter(o => o.task && o.task.k === 'b' && L.builds[o.task.i] === b).length < 3); if (i >= 0) { p.task = { k: 'b', i }; p.act = null; return; } }
      if (!p.act || p.act.k !== 'idle') { const hurt = q.hp < .85, h = L.builds.find(b => b.k === 'healer' && this.stands(b)), S = hurt ? [h ? L.door(h) : [3.6, 4.6]] : [[-3.4, 2.6], [3.2, 4.4], [5.6, 4.4], [-1.4, 4.6], [6, 1], [-6.6, 2.2], [10.4, 7], [1.2, 9]], c = S[Math.floor(this.rnd() * S.length)], s = L.free(c[0] + this.rnd() * 1.6 - .8, c[1] + this.rnd() * 1.2 - .4) || c; p.act = { k: 'idle', x: s[0], y: s[1], t: hurt ? 20 : 5 + this.rnd() * 9, hurt }; }
      const a = p.act; if (!this.go(p, q, a.x, a.y, dt, .3, .7)) return; if (!a.on) { a.on = 1; const o = this.people.find(o => o !== p && o.inside === undefined && dist(o, p) < 2.4 && o.v === 0); if (o) { this.face(p, o.x, o.y); if (this.rnd() < .5) this.chat(p); } } if ((a.t -= dt) < 0) p.act = null;
    }
    // On a building site: more hands, faster.
    raise(p, q, o, dt) {
      const L = this.land, b = L.builds[o.i]; if (!b || this.stands(b)) { p.task = null; p.act = null; return; } if (!p.act || p.act.k !== 'b') { const C = L.corners(b, .5), e = Math.floor(this.rnd() * 2) ? [C[3], C[0]] : [C[0], C[1]], u = .15 + this.rnd() * .7, s = L.free(e[0][0] + (e[1][0] - e[0][0]) * u, e[0][1] + (e[1][1] - e[0][1]) * u + .3); p.act = { k: 'b', x: s[0], y: s[1], t: 0 }; }
      const a = p.act; if (!this.go(p, q, a.x, a.y, dt, .5)) return; const [mx, my] = L.middle(b); this.face(p, mx, my); a.on = 1; if (a.t > 12) { p.act = null; return; } const beat = Math.floor(a.t / .9); a.t += dt; if (Math.floor(a.t / .9) !== beat) this.say('hammer', { x: p.x, y: p.y, soft: 1 }); const k = dt * this.pace(q); if (b.broken) { if ((b.fix = (b.fix || 0) + k / MEND) >= 1) this.finish(b); } else if ((b.done += k / T.BUILD[b.k].work) >= 1) this.finish(b);
    }
    open(p, q, o, dt) {
      const f = this.land.finds[o.i]; if (!f || f.open) { p.task = null; return; } const s = this.land.free(f.x, f.y + 1); if (!this.go(p, q, s[0], s[1], dt, .9)) return; this.face(p, f.x, f.y); f.open = true; p.task = { k: 'go', x: p.x, y: p.y }; let text; if (f.k === 'camper') { this.from = [f.x + 1, f.y]; const id = T.join(this.s); this.muster(); this.from = null; text = id ? `${T.def(id).name} sleeps rough here, and comes with us.` : 'A cold fire. Whoever slept here is gone.'; } else text = FOUND[f.k](this.s); this.say('found', { f: f.k, x: f.x, y: f.y, text });
    }

    // ---- led by the hand ----
    // Everyone near comes along; a second call sends them back to work.
    call() { const F = this.people.filter(p => p.task && p.task.k === 'follow'); if (F.length) { for (const p of F) { p.task = null; p.act = null; p.way = []; } return 0; } const w = this.body('wystan'); return this.order(this.people.filter(p => p !== w && p.inside === undefined && dist(p, w) < 16 && !T.get(this.s, p.id).lost && !(p.task && p.task.k === 'b')).map(p => p.id), { k: 'follow' }); }
    // Hired horsemen lead their horses in the village and ride outside it.
    mounted(p) { return T.def(p.id).levy === 'horse' && !!p.task && p.task.k === 'follow' && !p.f && dist(p, this.land.fire) > 24 && !T.get(this.s, p.id).lost; }
    follow(p, q, o, dt) { const w = this.out(this.body('wystan')), i = this.people.indexOf(p), a = i * 2.4, x = w.x + Math.cos(a) * 1.5, y = w.y + Math.sin(a) * 1.3, far = Math.hypot(p.x - x, p.y - y); if (o.x === undefined || Math.hypot(o.x - x, o.y - y) > Math.max(1.1, far * .3)) { const f = this.land.free(x, y); if (f) [o.x, o.y] = f; } if (this.go(p, q, o.x, o.y, dt, .5, this.mounted(p) ? far > 6 ? 2.7 : 1.9 : far > 6 ? w.ride ? 2.7 : 1.95 : w.ride ? 1.9 : 1.4)) this.face(p, w.x, w.y); }
    unstick() { const p = this.body('wystan'); [p.x, p.y] = this.land.free(this.land.fire.x + 2.4, this.land.fire.y + 1.6); delete p.inside; this.indoors = null; p.task = null; p.act = null; p.way = []; }

    // ---- the enemy in the land ----
    // the nearest enemy place within r metres of a point
    foe(x, y, r) { let m = null; for (const id in CAMP) { const d = County.dist(id, x, y); if (d < r && T.who(this.s, id) !== 'ours') { m = id; r = d; } } return m; }
    // the lair of something wild within r metres
    lair(x, y, r) { let m = null; for (const id in LAIR) { const d = Math.hypot(LAIR[id].at[0] - x, LAIR[id].at[1] - y); if (d < r && this.s.nests[id].men.length) { m = id; r = d; } } return m; }
    far(id, p) { return LAIR[id] ? Math.hypot(LAIR[id].at[0] - p.x, LAIR[id].at[1] - p.y) : County.dist(id, p.x, p.y); }
    // a camp or a lair, whichever is nearer
    ahead(p) { const a = this.foe(p.x, p.y, SEEN), b = this.lair(p.x, p.y, SCENT); return a && b ? this.far(a, p) < this.far(b, p) ? a : b : a || b; }
    // someone is awake to fight: the sun waits
    get busy() { const B = this.field; return !!(B && B.on && B.f.some(f => f.side && f.state === 'fight' && (f.awake || f.busy))); }
    // on the road: following, and neither at home nor in a place we hold
    away() { const w = this.body('wystan'), home = p => dist(p, this.land.fire) < 40 || this.s.held.some(id => id !== 'ashwick' && County.dist(id, p.x, p.y) < 18); return this.people.filter(p => (p === w ? this.lead : p.task && p.task.k === 'follow') && !home(p)).map(p => T.get(this.s, p.id)); }
    // Everyone with the work March comes along, and Wystan takes the road by himself.
    march(id) {
      const w = this.body('wystan'), M0 = T.marchers(this.s).map(p => p.id).filter(i => i !== 'wystan'); if (!this.lead || !SPOT[id]) return 0; for (const p of this.people) if (p.task && p.task.k === 'follow' && !M0.includes(p.id)) p.task = null;
      if (T.who(this.s, id) !== 'ours' && CAMP[id]) this.order(M0, { k: 'follow' }); const [x, y] = SPOT[id], to = this.land.free(x, y + (CAMP[id] ? T.who(this.s, id) === 'ours' ? -3 : 9 : 3)); w.act = null; this.lead.path = to; this.goal = id; return M0.length + 1;
    }
    // Puts the garrison in place when Wystan comes near, starts the fight, runs it, ends it.
    front(dt) {
      const w = this.body('wystan'), s = this.s; this.due = (this.due || 0) + dt; let go = 0; while (this.due > 1 / 60 - 1e-6) { this.due -= 1 / 60; go++; } for (const B of this.old) if (B.f.some(f => f.state !== 'dead' && f.state !== 'gone') || B.t < B.till) for (let i = 0; i < go; i++) B.step(); if (!w) return;
      if (this.field && !this.field.on) { const id = this.ahead(w); if (id && id !== this.field.id && !this.field.home) this.field = null; } if (!this.field) { const id = this.ahead(w); if (!id) return; const p = T.place(id), den = !!LAIR[id], [X, Y] = den ? LAIR[id].at : SPOT[id]; this.field = new Battle({ seed: s.seed * 977 + s.turn * 13 + 5 + (this.tries = (this.tries || 0) + 1) * 101, level: T.levelAt(s, id), fort: p.fort, siege: Realm.perk(s, 'siege'), ram: p.fort === 2 && s.ram, men: den ? s.nests[id].men : s.men[id], ki: s.ki, mercy: s.mercy, folk: [], open: CAMP[id], shut: (x, y) => this.land.shut(X + x, Y + y), raid: den ? { from: { x: 0, y: .6 }, targets: [], wild: 1, way: (a, b, c, e) => (this.land.way(X + a, Y + b, X + c, Y + e) || []).map(q => [q[0] - X, q[1] - Y]) } : undefined }); Object.assign(this.field, { id, at: [X, Y] }); if (this.field.gate && s.broke && s.broke.id === id && s.broke.turn === s.turn) this.field.gate.hp = 0; }
      const B = this.field, [X, Y] = B.at, d = this.far(B.id, w); if (!B.on && d > (LAIR[B.id] ? SCENT : SEEN) + 10) { this.field = null; return; }
      if (!B.on && this.lead && w.inside === undefined && d < (LAIR[B.id] ? NEAR : MEET)) { B.on = 1; this.lead.path = null; this.say('front', { id: B.id }); this.enter(w); }
      if (B.home && B.on && !w.f && w.inside === undefined && this.lead && B.f.some(f => f.side && f.state === 'fight' && Math.hypot(X + f.x - w.x, Y + f.y - w.y) < 15)) { this.lead.path = null; this.enter(w); }
      if (B.on && (w.f || !B.home)) for (const p of this.people) if (!p.f && p.task && p.task.k === 'follow' && p.inside === undefined && dist(p, w) < 18) { if (T.canFight(T.get(s, p.id))) this.enter(p); else { p.task = null; p.way = []; } }
      if (B.on && w.f) { B.input.x = this.lead ? this.lead.x : 0; B.input.y = this.lead ? this.lead.y : 0; } for (let i = 0; i < go; i++) B.step(); if (!B.on) return;
      for (const p of this.people) if (p.f) { p.x = X + p.f.x; p.y = Y + p.f.y; p.face = p.f.face; p.v = p.f.moved || 0; } const r = B.result(); if (r) this.end(B, r);
    }
    enter(p) { const B = this.field, q = T.get(this.s, p.id); this.drop(p); p.act = null; p.way = []; if (p.id !== 'wystan') p.task = { k: 'follow' }; else p.task = null; p.f = B.enlist(T.fighter(this.s, q, p.x - B.at[0], p.y - B.at[1])); p.f.face = p.face; if (p.ride) p.f.mount = 1; else if (p.f.horse) p.f.mount = B.home ? 0 : 1; if (B.home) p.task = null; if (p === w0(this)) B.command(B.home ? 'push' : B.order); }
    end(B, r) {
      const dead = !!B.me && B.me.state === 'dead', quiet = !B.home && !r.won && !dead && !r.killed && !r.fled && !r.folk.some(q => q.hurt || q.fate !== 'stood'); if (dead) { if (!B.told) { B.told = 1; this.say('slain', { id: B.id }); } return; }
      const [X, Y] = B.at; for (const p of this.people) if (p.f) { if (p.f.state !== 'fight' || B.home) p.task = null; if (p.ride && !p.f.mount) this.alight(p); delete p.f; } for (const f of B.f) if (!f.side && f.state !== 'dead') { f.state = 'gone'; f.a = null; } B.on = 0; if (quiet) { this.field = null; return; }
      r.wild = LAIR[B.id] || B.who === 'wild' ? 1 : 0; const R = T.settle(this.s, B.id, r); this.field = null; B.till = B.t + 3; this.old.push(B); this.old = this.old.slice(-4); if (B.gate && !B.barred) { if (B.ram && B.ram.on) this.s.ram = 0; this.s.broke = { id: B.id, turn: this.s.turn }; } if (B.home && this.part !== 'day') this.turn(this.part); this.from = [X + 1, Y - 5]; this.muster(); this.from = null; if (this.goal === B.id && r.won) this.goal = null; this.say('battle', { id: B.id, r, R, x: X, y: Y });
    }
    feed(id) { const R = T.feed(this.s, id, 1); if (!R) return null; const [X, Y] = SPOT[id]; this.from = [X + 1, Y + 1.5]; this.muster(); this.from = null; if (this.goal === id) this.goal = null; return R; }
    // ---- tasks ----
    ready(i) { return !(this.s.paid || []).includes(TASKS[i].id) && TASKS[i].done(this); }
    claim(i) { if (!TASKS[i] || !this.ready(i)) return null; const s = this.s, g = TASKS[i].gives; (s.paid ||= []).push(TASKS[i].id); for (const [k, n] of Object.entries(g)) { if (k === 'iron') s.work += n; else s[k] += n; } s.heart = cl(s.heart, 0, 100); return g; }

    led(p, q, dt) {
      const { x, y } = this.lead, m = Math.hypot(x, y); if (m <= .15 && this.lead.path) { p.task = p.act = null; if (this.go(p, q, ...this.lead.path, dt, this.lead.visit ? .5 : 1, p.ride ? 2.6 : 1.4)) { const V = this.lead.visit, at = V && V.path === this.lead.path && Math.hypot(V.path[0] - p.x, V.path[1] - p.y) < 2.5; this.lead.path = this.lead.visit = null; if (at) this.enterHouse(V.i); } return; } if (m > .15) { this.lead.path = this.lead.visit = null; if (p.act || p.task) { p.act = null; p.task = null; } const hurry = this.lead.run && !this.blown && q.lost !== 'foot'; if (hurry && (this.breath = Math.max(0, this.breath - dt * (p.ride ? .07 : .15) / T.mod(this.s, q).lungs)) <= 0) this.blown = 1; const v = (p.ride ? hurry ? 8.2 : 4.8 : hurry ? 4.7 : 2.9) * (p.ride ? 1 : T.mod(this.s, q).swift) * Math.min(1, m) * (q.leg < 1 && !p.ride ? .6 : 1) * (q.lost === 'foot' ? .6 : 1) * dt; this.s.walked = Math.min(99, (this.s.walked || 0) + v); const ox = p.x, oy = p.y; this.nudge(p, x / m * v, y / m * v); if (!p.ride) this.knock(p, x / m, y / m, dt, Math.hypot(p.x - ox, p.y - oy) < v * .5); p.v = v / dt; p.step += v / 1.6; p.face = Math.atan2(x, y); p.way = []; return; }
      p.v = 0; if (p.carry) { const b = this.store(p), [X, Y] = this.land.door(b); if (Math.hypot(X - p.x, Y - p.y) < 1.8) { const w = p.carry; p.carry = null; this.gain(p, w, 1); } } if (p.task || p.act) { if (p.act && p.act.k === 'tree') this.cut(p, q, dt); else if (p.act && p.act.k === 'field') this.farm(p, q, dt); else if (p.task) this.live(p, q, dt); if (p.carry) p.act = null; }
    }
    // What the one button would do here.
    nearest(p) { if (this.indoors) return this.at(); const L = this.land, c = [], hot = L.builds.findIndex(b => b.fire && L.inside(b, p.x, p.y, 2.2)); if (hot >= 0) return { k: 'douse', i: hot }; for (const [i, d] of this.doors(p)) if (L.house(i).broken) continue; else if (d < 1.5) c.push([d - .35, { k: 'door', i }]); else if (d < 9 && L.inside(L.house(i), p.x, p.y, 1)) c.push([1, { k: 'door', i }]); for (const id in County.TOWN) if (T.who(this.s, id) === 'free' && County.dist(id, p.x, p.y) < 5.5) return { k: 'feed', id }; L.finds.forEach((f, i) => { if (!f.open) c.push([dist(f, p) - .5, { k: 'find', i }]); }); if (!p.carry) { const t = L.near(L.trees, p.x, p.y, t => t.wood > 0); if (t >= 0) c.push([dist(L.trees[t], p), { k: 'tree', i: t }]); if (T.at(this.s) !== 3) this.fields().forEach((b, i) => { if (b.done >= 1 && L.inside(b, p.x, p.y, .4)) c.push([.6, { k: 'field', i }]); }); } L.builds.forEach((b, i) => { if ((b.done < 1 || b.broken) && L.inside(b, p.x, p.y, 1.5)) c.push([.3, { k: 'b', i }]); }); for (const o of this.people) if (o !== p && o.inside === undefined) c.push([dist(o, p) + .2, { k: 'who', id: o.id }]); c.sort((a, b) => a[0] - b[0]); return c[0] && c[0][0] < 1.7 ? c[0][1] : null; }
    use() { const p = this.body('wystan'), o = p && this.nearest(p); if (!o || !this.lead) return null; if (o.k === 'feed') return o; if (p.ride && o.k !== 'who') this.alight(p); if (o.k === 'douse') { p.act = null; p.task = { k: 'douse', i: o.i }; p.way = []; return o; } if (o.k === 'door') return this.visit(o.i) ? o : null; if (this.indoors) return this.touch(o); if (o.k === 'who') { const w = this.body(o.id); this.face(p, w.x, w.y); if (!w.act || !w.act.on || w.act.k === 'idle') this.face(w, p.x, p.y); this.chat(w); return o; } if (o.k === 'tree') { const t = this.land.trees[o.i], s = this.land.free(t.x + (p.x < t.x ? -.85 : .85), t.y + .1); p.act = { k: 'tree', i: o.i, t: CUT * .5, x: s[0], y: s[1] }; } else if (o.k === 'field') p.act = { k: 'field', f: this.fields()[o.i], t: CROP[T.at(this.s)] * .4, x: p.x, y: p.y }; else return this.order(['wystan'], o) ? o : null; return o; }

    // ---- inside a house ----
    // The room lies over its house, from the same near corner. Wystan stands at (u, v) of it; his place in metres follows from that. Everybody else goes on living outside.
    get homely() { return this.land.house(this.indoors.i); }
    doors(p) { const L = this.land, D = []; L.builds.forEach((b, i) => { if (!FLAT[b.k] && this.opens(b)) D.push([i, b]); }); L.homes.forEach((b, i) => { if (Math.abs(b.x - p.x) < 5 && Math.abs(b.y - p.y) < 5) D.push([1000 + i, b]); }); return D.map(([i, b]) => { const [x, y] = L.door(b); return [i, Math.hypot(x - p.x, y - p.y)]; }).sort((a, b) => a[1] - b[1]); }
    // Off to a house, round to its door and in. Close to the door: in at once.
    visit(i) { const p = this.body('wystan'), b = this.land.house(i); if (!p || !b || !this.lead) return false; const [x, y] = this.land.door(b); if (Math.hypot(x - p.x, y - p.y) < 1.5 || i < 1000 && !this.opens(b)) return this.enterHouse(i); if (this.field && this.field.on) return false; const path = this.land.free(x, y); if (!path) return false; p.act = p.task = null; p.way = []; this.lead.path = path; this.lead.visit = { i, path }; return true; }
    // The house drawn at a point of the land, roof and all; -1 if none. The one in front counts.
    homeAt(x, y) { let n = -1, low = -1e9; const see = (b, i) => { if (!FLAT[b.k] && Math.abs(b.x - x) < 8 && Math.abs(b.y - y) < 12 && b.y > low && [0, .8, 1.6, 2.4].some(h => this.land.inside(b, x, y + h, .1))) { n = i; low = b.y; } }; this.land.builds.forEach(see); this.land.homes.forEach((b, i) => see(b, 1000 + i)); return n; }
    // Walking against a door for a moment opens it: held back by the house near it, or right at it. (x, y): the way he walks.
    knock(p, x, y, dt, held) {
      const D = x - y > .5 && this.doors(p)[0], b = D && this.land.house(D[0]), a = b && SIZE[b.k][0] / 2, d = b ? Math.hypot(b.x - UX * a - p.x, b.y - UY * a - p.y) : 9; if (!(d < (held ? 1.4 : .5))) { this.push = Math.min(0, (this.push || 0) + dt); return; }
      if ((this.push = (this.push || 0) + dt) > .15) { this.push = -1; this.enterHouse(D[0]); }
    }
    // Where somebody is for those outside: at the door, when in a house.
    out(p) { if (p.inside === undefined) return p; const [x, y] = this.land.free(...this.land.door(this.land.house(p.inside))); return { x, y }; }
    where(u, v) { const b = this.homely, [x, y] = R.metres(u, v); return [b.x + x, b.y + y]; }
    seat() { const p = this.body('wystan'); [p.x, p.y] = this.where(this.indoors.u, this.indoors.v); }
    enterHouse(i) {
      const p = this.body('wystan'), b = this.land.house(i), no = text => { const [x, y] = this.land.door(b); this.say('no', { x, y, text }); return false; }; if (!p || !b || FLAT[b.k] || p.f || this.indoors || this.field && this.field.on) return false;
      if (i < 1000 && !this.opens(b)) return no('It is not built yet.'); if (i >= 1000 && !['ours', 'free'].includes(T.who(this.s, b.id))) return no('Barred. The enemy holds this house.');
      if (p.carry && STORE[b.k] && i < 1000) this.drop(p); if (p.ride) this.alight(p); this.indoors = { i, k: b.k, u: R.of(b.k).door, v: 14, t: 0, way: null }; p.inside = i; p.task = p.act = null; p.way = []; p.v = 0; p.face = Math.PI * .8; if (this.lead) this.lead.path = null; this.seat(); this.say('door', { x: p.x, y: p.y }); return true;
    }
    leave() { if (!this.indoors) return; const p = this.body('wystan'), b = this.homely; this.indoors = null; this.push = -1.5; if (!p) return; this.drop(p); [p.x, p.y] = this.land.free(...this.land.door(b)); delete p.inside; p.act = null; p.way = []; p.v = 0; p.face = -.6; this.say('door', { x: p.x, y: p.y, out: 1 }); }
    asleep() { const free = R.beds(this.indoors.k).map((_, n) => n).filter(n => n !== this.indoors.abed); return this.people.filter(p => p.id !== 'wystan' && p.inside === this.indoors.i).slice(0, free.length).map((p, j) => ({ id: p.id, n: free[j] })); }
    stroll(x, y) { const r = this.indoors, b = this.homely; if (r.abed !== undefined) return false; r.way = R.way(r.k, r.u, r.v, ...R.units(x - b.x, y - b.y)); return !!r.way; }
    // The bed he stands at. He lies there until rise(), and time goes on.
    lie() { const o = this.at(); if (!o || o.k !== 'bed') return false; const p = this.body('wystan'); this.indoors.abed = o.n; this.indoors.way = null; p.act = null; p.v = 0; return true; }
    rise() { const r = this.indoors; if (!r || r.abed === undefined) return; const o = R.spots(r.k).find(o => o.k === 'bed' && o.n === r.abed); delete r.abed; [r.u, r.v] = o.at; this.body('wystan').face = -.6; this.seat(); }
    at() { const r = this.indoors; if (r.abed !== undefined) return null; let best = null, d = 11; const L = this.asleep(), ruin = this.homely.broken; for (const o of R.spots(r.k)) { if (!o.at || ruin && (o.k === 'bed' || o.k === 'warm')) continue; const q = Math.hypot(o.at[0] - r.u, o.at[1] - r.v); if (q < d) { d = q; best = o; } } if (!best) return ruin ? { k: 'mend' } : null; if (best.k === 'bed') { const o = L.find(o => o.n === best.n); if (o) return { k: 'abed', id: o.id }; } return best.n === undefined ? { k: best.k } : { k: 'bed', n: best.n }; }
    touch(o) {
      const r = this.indoors, p = this.body('wystan'), s = this.s, b = this.homely, say = (text, k = 'hush') => this.say(k, { x: p.x, y: p.y, text }); r.way = null; if (o.k === 'out') this.leave(); else if (o.k === 'mend') { const i = r.i; this.leave(); return this.order(['wystan'], { k: 'b', i }) ? o : null; } else if (o.k === 'warm') { this.breath = 1; this.blown = 0; say('Warm again.'); } else if (o.k === 'abed') say(`${T.def(o.id).name} sleeps.`); else if (o.k === 'count') say(`${s.food} food, ${s.wood} wood, ${s.work} iron.`);
      else if (o.k === 'search') { const key = `${b.k}@${Math.round(b.x)},${Math.round(b.y)}`; s.looked ||= []; if (s.looked.includes(key)) say('Nothing more here.'); else { s.looked.push(key); const [what, n, text] = [['food', 2, 'Dried pears, wrapped in linen.'], ['work', 1, 'An old plough iron under the cloth.'], ['wood', 2, 'Good ash wood, cut and dry.'], ['food', 3, 'A cheese that someone hid well.']][Math.abs(Math.round(b.x * 3 + b.y * 5)) % 4]; this.gain(p, what === 'work' ? 'iron' : what, n); say(text, 'found'); } }
      else if (o.k === 'forge') { if (s.wood < 1) { say('No wood for the forge.'); return o; } s.wood--; p.act = { k: 'forge', t: 0, on: 1 }; p.face = Math.PI * .75; } return o;
    }
    roam(dt) {
      const r = this.indoors, p = this.body('wystan'); if (!p) { this.indoors = null; return; } r.t += dt; if (this.field && this.field.on) return this.leave(); if (r.abed !== undefined) return; if (!this.lead || this.lead.path) return this.leave(); const q = T.get(this.s, 'wystan'); let { x, y } = this.lead, m = Math.hypot(x, y); p.v = 0;
      if (m > .15) { r.way = null; this.drop(p); p.act = null; } else if (r.way && r.way.length) { const [X, Y] = this.where(...r.way[0]); x = X - p.x; y = Y - p.y; m = Math.hypot(x, y); if (m < .09) { r.way.shift(); return; } x /= m; y /= m; m = 1; }
      else { if (p.act && p.act.k === 'forge') { const n = Math.floor(p.act.t / 1.3); p.act.t += dt; if (Math.floor(p.act.t / 1.3) !== n) this.say('hammer', { x: p.x, y: p.y }); if (p.act.t > FORGE / 4) { p.act = null; this.gain(p, 'iron', 1); } } return; }
      r.push = r.v < 10 && Math.abs(r.u - R.of(r.k).door) < 16 && y - x > .5 * m ? (r.push || 0) + dt : 0; if (r.push > .1) return this.leave(); // out through the door, also a little beside it
      const v = 2.3 * Math.min(1, m) * (q.leg < 1 || q.lost === 'foot' ? .6 : 1) * dt, X = x / m * v, Y = y / m * v, [du, dv] = R.units(X, Y), go = (a, b) => { if (R.shut(r.k, r.u + a, r.v + b)) return false; r.u += a; r.v += b; return true; }; if (!go(du, dv) && !(Math.abs(du) > Math.abs(dv) ? go(du, 0) || go(0, dv) : go(0, dv) || go(du, 0))) { r.way = null; }
      this.s.walked = Math.min(99, (this.s.walked || 0) + v); p.v = v / dt; p.step += v / 1.6; p.face = Math.atan2(X, Y); this.seat(); if (r.v < 2) this.leave();
    }

    keep() { this.s.valley = { ...this.land.pack(), turn: this.s.turn, clock: +this.clock.toFixed(2), horse: [+this.horse.x.toFixed(1), +this.horse.y.toFixed(1)], people: Object.fromEntries(this.people.map(p => [this.out(p), p]).map(([o, p]) => [p.id, [+o.x.toFixed(2), +o.y.toFixed(2), ...(p.task && p.task.k === 'follow' ? [1] : [])]])) }; }
  }
  Raid.into(Village); const w0 = v => v.body('wystan');
  const L2 = ([x, y], id) => [x + (id.length % 3 - 1) * .35, y + (id.charCodeAt(0) % 3 - 1) * .2]; // not all on one stone
  const out = { Village, TASKS, DAY, DUSK, SLEEP, SEASON, BEDS, FIX }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
