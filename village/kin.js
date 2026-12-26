// Families: inborn talents, weddings, children, heirs, and who leads when the leader is dead. Plain data in, plain data out.
(function (root) {
  const { FOLK, BODIES, BORN, personOf } = typeof module !== 'undefined' ? require('./folk.js') : root, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), num = Number.isFinite;
  const GROWN = 6, FEAST = 6, GLAD = 50, AGE = 18; // seasons until a child is grown; food for a wedding; hearts for it; years when they are grown
  // What one is born with. Nobody can learn these.
  const GIFTS = {
    strong: { name: 'Strong arm', say: 'Every blow lands harder.' }, quick: { name: 'Quick feet', say: 'Walks, runs and dodges faster.' }, hardy: { name: 'Thick hide', say: 'Wounds go less deep.' }, calm: { name: 'Calm blood', say: 'Does not lose heart.' },
    keen: { name: 'Keen eye', say: 'Learns half as fast again.' }, green: { name: 'Green hand', say: 'Brings in half as much food again.' }, smith: { name: 'Forge blood', say: 'Makes half as much iron again.' }, aura: { name: 'Old blood', say: 'Can carry an aura. One in a hundred can.' },
  }, PLAIN = Object.keys(GIFTS).filter(k => k !== 'aura');
  const BOYS = ['Alden', 'Edric', 'Wat', 'Perrin', 'Osric', 'Colm', 'Emric', 'Hugo', 'Leof', 'Anselm'], GIRLS = ['Elsa', 'Maud', 'Wren', 'Ada', 'Rohese', 'Linnet', 'Isolde', 'Beth', 'Tilda', 'Avice'];
  const get = (s, id) => s.folk.find(p => p.id === id), well = (s, id) => get(s, id)?.state === 'well', def = personOf, giftsOf = id => { const d = def(id); return d ? d.gifts || (d.gift ? [d.gift] : []) : []; }, gifted = (id, g) => giftsOf(id).includes(g);
  const dice = (s, salt) => { let q = (s.seed * 48271 + s.turn * 7919 + salt * 104729 + (s.births || 0) * 15485863) % 2147483647 || 1; const f = () => { q = q * 16807 % 2147483647; return q / 2147483647; }; f(); f(); return f; }, pick = (L, r) => L[Math.floor(r() * L.length) % L.length];

  // Everybody of this game who is not in the list of folk.js can now be asked for by id.
  function meet(s) { for (const k in BORN) delete BORN[k]; s.kin ||= {}; s.pairs ||= []; s.kids ||= []; for (const id in s.kin) BORN[id] = { ...s.kin[id], id }; return s; }
  const add = (s, id, d) => { (s.kin ||= {})[id] = d; BORN[id] = { ...d, id }; return id; };
  const ageOf = (s, id) => { const d = def(id); return d.born !== undefined ? Math.floor(cl((s.turn - d.born) / GROWN) * AGE + Math.max(0, s.turn - d.born - GROWN) / 4) : d.age + Math.floor(s.turn / 4) + (d.fixed ? 0 : 18 * (s.gen || 0)); };

  // ---- pairs ----
  const mate = (s, id) => { const p = (s.pairs || []).find(q => q.includes(id) && q.every(x => well(s, x))); return p ? p.find(x => x !== id) : null; };
  const kinfolk = (s, a, b) => { const up = id => { const d = def(id) || {}; return [d.mum, d.dad].filter(Boolean); }, A = up(a), B = up(b); return A.includes(b) || B.includes(a) || A.some(x => B.includes(x)) || (a === 'tam' && b === 'garrick') || (b === 'tam' && a === 'garrick'); };
  const free = (s, id) => well(s, id) && !def(id).levy && ageOf(s, id) >= 18 && !mate(s, id), suits = (s, a, b) => a !== b && !!def(a).woman !== !!def(b).woman && free(s, a) && free(s, b) && !kinfolk(s, a, b);
  const matches = s => s.folk.filter(p => suits(s, 'wystan', p.id)).map(p => p.id);
  const whyNot = s => mate(s, 'wystan') ? 'wed' : s.heart < GLAD ? 'hearts' : s.food < FEAST ? 'food' : null;
  function wed(s, id) { if (whyNot(s) || !matches(s).includes(id)) return false; s.food -= FEAST; s.heart = cl(s.heart + 6, 0, 100); s.pairs.push(['wystan', id]); return true; }

  // ---- children ----
  // Most take after a parent. Some are born with something nobody in the house has. The old blood is rare, even in its own line.
  function inherit(mum, dad, r) {
    const A = giftsOf(mum), B = giftsOf(dad), old = A.includes('aura') || B.includes('aura'), a = A.filter(g => g !== 'aura'), b = B.filter(g => g !== 'aura'), G = [], one = L => { const g = L.length ? pick(L, r) : pick(PLAIN, r); if (!G.includes(g)) G.push(g); }, k = r();
    if (k < .35) one(a.length ? a : b); else if (k < .7) one(b.length ? b : a); else if (k < .8) { one(a); one(b); } else { const other = PLAIN.filter(g => !a.includes(g) && !b.includes(g)); G.push(pick(other, r)); }
    if (r() < (old ? .28 : .04)) G.push('aura'); return G;
  }
  function birth(s, mum, dad) {
    const r = dice(s, 11), woman = r() < .5 ? 1 : 0, used = Object.values(s.kin).map(d => d.name), names = (woman ? GIRLS : BOYS).filter(n => !used.includes(n)), M = get(s, mum), D = get(s, dad), a = def(mum), b = def(dad), mix = k => +cl((a[k] + b[k]) / 2 + (r() - .5) * .2 + .03, .3, .95).toFixed(2); s.births = (s.births || 0) + 1; const id = 'k' + s.births, look = (woman ? 'heir_w' : 'heir_m') + (r() < .5 ? 1 : 2);
    add(s, id, { name: names.length ? pick(names, r) : (woman ? 'Young ' : 'Little ') + pick(woman ? GIRLS : BOYS, r), born: s.turn, mum, dad, look, held: BODIES[look].held, shield: BODIES[look].shield, ...(woman ? { woman } : {}), gifts: inherit(mum, dad, r), skill: +cl(.24 + .3 * Math.max(M.skill, D.skill), .24, .6).toFixed(2), bold: mix('bold'), fit: mix('fit'), says: `${a.name}'s and ${b.name}'s child.` });
    s.kids.push(id); return id;
  }
  const grownUp = (s, id) => s.turn - def(id).born >= GROWN;
  // What a night brings. born and grown: the ids. beds: how many are free (none asked for: enough).
  function night(s) {
    const R = { born: [], grown: [], wed: [] }; meet(s);
    for (const id of [...s.kids]) if (grownUp(s, id)) { s.kids.splice(s.kids.indexOf(id), 1); const d = def(id); s.folk.push({ id, hp: 1, leg: 1, arm: 1, skill: d.skill, nerve: 0, job: 'rest', state: 'well' }); R.grown.push(id); }
    const r = dice(s, 3);
    for (const [a, b] of s.pairs) { if (!well(s, a) || !well(s, b)) continue; const mum = def(a).woman ? a : b, dad = mum === a ? b : a, own = Object.values(s.kin).filter(d => d.mum === mum && d.dad === dad), last = Math.max(-9, ...own.map(d => d.born)), hero = a === 'wystan' || b === 'wystan'; if (own.length < (hero ? 4 : 2) && s.kids.length < 6 && s.food >= 6 && s.heart >= GLAD - 5 && s.turn - last >= 2 && r() < (hero ? .75 : .3)) R.born.push(birth(s, mum, dad)); }
    if (s.heart >= 60 && r() < .22) { const F = s.folk.filter(p => p.id !== 'wystan' && free(s, p.id)).map(p => p.id), W = F.filter(id => def(id).woman), mum = W.length ? pick(W, r) : null, M = mum ? F.filter(id => suits(s, mum, id)) : []; if (M.length) { const p = [pick(M, r), mum]; s.pairs.push(p); R.wed.push(p); } }
    return R;
  }
  // The hero's own line, eldest first. Only the grown can lead.
  const children = (s, id = 'wystan') => Object.keys(s.kin || {}).filter(k => { const d = s.kin[k]; return (d.mum === id || d.dad === id) && (s.kids.includes(k) || well(s, k)); }).sort((a, b) => s.kin[a].born - s.kin[b].born), heirs = s => children(s).filter(id => well(s, id) && !get(s, id).lost && get(s, id).hp > .12);

  // ---- who leads ----
  // The heir takes the hero's place ('wystan' is the name of that place in the whole game); the one before lies in the ground under a new id.
  function lead(s, id, at) {
    const p = get(s, id), was = get(s, 'wystan'); if (!p || !was || id === 'wystan' || !heirs(s).includes(id)) return null; const n = 'old' + (Object.keys(s.kin).filter(k => k.startsWith('old')).length + 1), h = def('wystan'), d = def(id), swap = x => x === 'wystan' ? n : x === id ? 'wystan' : x, kin = {};
    const { id: _, ...old } = h, { id: __, ...young } = d; for (const k in s.kin) if (k !== id && k !== 'wystan') kin[k] = s.kin[k]; kin[n] = { ...old, look: h.look || 'wystan', age: ageOf(s, 'wystan'), fixed: 1 }; delete kin[n].born; kin.wystan = { ...young };
    for (const k in kin) { kin[k] = { ...kin[k] }; for (const q of ['mum', 'dad']) if (kin[k][q]) kin[k][q] = swap(kin[k][q]); } s.kin = kin; s.pairs = s.pairs.map(q => q.map(swap));
    s.folk = s.folk.filter(q => q !== p); Object.assign(was, { hp: Math.max(p.hp, .7), leg: 1, arm: 1, skill: p.skill, nerve: Math.max(0, p.nerve), job: 'march', state: 'well', gear: [...new Set([...(p.gear || []), ...(was.gear || [])])] }); delete was.lost; delete was.woke; delete was.hungry;
    s.folk.push({ id: n, hp: 0, leg: 1, arm: 1, skill: 0, nerve: 0, job: 'rest', state: 'dead' }); s.graves.push({ id: n, at: at || 'ashwick' }); s.ki = young.gifts?.includes('aura') && p.woke ? 1 : 0; s.heart = cl(s.heart - 6, 0, 100);
    if (s.hero) { const L = s.hero.perks || []; s.hero = { xp: Math.floor(s.hero.xp / 2), perks: L.slice(0, Math.ceil(L.length / 2)) }; } meet(s); return n;
  }

  // Only what the game itself could have written is let in again.
  function tidy(s) {
    const text = v => typeof v === 'string' && v.length < 90, out = {}; for (const [id, d] of Object.entries(s.kin && typeof s.kin === 'object' ? s.kin : {})) {
      if (!/^(k|l|w|old)\d{1,4}$|^wystan$/.test(id) || !d || !text(d.name) || !(BODIES[d.look] || FOLK.some(p => p.id === d.look))) continue; const base = BODIES[d.look] || FOLK.find(p => p.id === d.look), gifts = (Array.isArray(d.gifts) ? d.gifts : d.gift ? [d.gift] : []).filter(g => Object.hasOwn(GIFTS, g));
      out[id] = { name: d.name, look: d.look, held: base.held, shield: base.shield, gifts, skill: cl(num(d.skill) ? d.skill : .3), bold: cl(num(d.bold) ? d.bold : .5), fit: cl(num(d.fit) ? d.fit : .6), says: text(d.says) ? d.says : '', ...(base.woman ? { woman: 1 } : {}), ...(num(d.born) ? { born: d.born } : { age: num(d.age) ? d.age : 30 }), ...(d.fixed ? { fixed: 1 } : {}), ...(text(d.mum) ? { mum: d.mum } : {}), ...(text(d.dad) ? { dad: d.dad } : {}), ...(['fork', 'spear', 'bow'].includes(d.levy) ? { levy: d.levy } : {}), ...(d.spark ? { spark: cl(num(d.spark) ? d.spark : 5, 3, 12) } : {}) };
    }
    s.kin = out; meet(s); s.kids = (Array.isArray(s.kids) ? s.kids : []).filter(id => out[id] && num(out[id].born)); s.pairs = (Array.isArray(s.pairs) ? s.pairs : []).filter(p => Array.isArray(p) && p.length === 2 && p.every(id => typeof id === 'string' && def(id))); s.births = num(s.births) ? s.births : s.kids.length; return s;
  }
  const out = { Kin: { GIFTS, GROWN, FEAST, GLAD, meet, add, ageOf, giftsOf, gifted, mate, matches, whyNot, wed, inherit, birth, night, grownUp, children, heirs, lead, tidy, dice, pick, BOYS, GIRLS } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
