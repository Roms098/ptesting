// The seasons: work, food, the map of the county, the Ledger's points, wounds healing, graves, saving. Plain data in, plain data out. No drawing, no clock.
(function (root) {
  const M = typeof module !== 'undefined' ? require('./folk.js') : root, { FOLK, START, PLACES } = M, V = 2, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), num = Number.isFinite;
  const JOBS = { field: 'Field', wood: 'Wood', forge: 'Forge', train: 'Train', rest: 'Rest', march: 'March' }, SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'], CROP = [3, 4, 6, 0], TAX = 4, BOSS = { captain: 1, marshal: 1 };
  const LIFE = { eat: { half: [.5, -12], full: [1, 0], feast: [2, 12] }, tax: { none: [0, 6], fair: [1, 0], hard: [1.5, -8] } }; // [how much, hearts]
  // wood: what it costs. work: seconds for one pair of hands. many: as many as you like.
  const BUILD = {
    house: { name: 'House', wood: 8, work: 45, many: 1, say: 'Two beds. A free bed, food and good hearts bring someone new at dawn.' }, store: { name: 'Storehouse', wood: 6, work: 26, many: 1, say: 'People carry food and wood to the nearest one. Put it close to the work.' }, field: { name: 'Field', wood: 2, work: 20, many: 1, say: 'Room for more people to grow food.' },
    granary: { name: 'Granary', wood: 10, work: 40, say: 'Locked and dry. Nobody steals from it.' }, yard: { name: 'Training yard', wood: 12, work: 48, say: 'People who train learn twice as fast.' }, healer: { name: 'Healer\'s house', wood: 12, work: 48, say: 'Everyone at home heals faster, whatever their work.' },
    workshop: { name: 'Workshop', wood: 14, work: 56, say: 'The forge makes half as much iron again.' }, longhouse: { name: 'Longhouse', wood: 18, work: 72, say: 'Room for one more person, who comes at once. Everyone is glad of it.' },
  }, GEAR = { blade: { name: 'Blade', iron: 2, say: 'cuts deeper' }, helm: { name: 'Helmet', iron: 1, say: 'keeps the head on' }, mail: { name: 'Mail', iron: 3, say: 'softens every blow' } };
  const def = id => FOLK.find(p => p.id === id), person = (id, job = 'rest') => ({ id, hp: 1, leg: 1, arm: 1, skill: def(id).skill, nerve: 0, job, state: 'well' }), at = s => s.turn % 4, year = s => 1 + Math.floor(s.turn / 4), place = id => PLACES[id];

  function create(seed = 1) { const j = ['march', 'march', 'march', 'field', 'march', 'field', 'wood', 'field']; return { v: V, seed, turn: 0, phase: 'map', goal: null, food: 18, wood: 6, work: 0, points: 0, ki: 0, mercy: 0, heart: 60, life: { eat: 'full', tax: 'fair' }, built: [], looked: [], site: null, held: ['ashwick'], men: Object.fromEntries(Object.entries(PLACES).filter(([, p]) => p.men).map(([id, p]) => [id, [...p.men]])), folk: FOLK.slice(0, START).map((p, i) => person(p.id, j[i])), graves: [], spots: {}, home: null }; }
  const living = s => s.folk.filter(p => p.state === 'well'), get = (s, id) => s.folk.find(p => p.id === id);
  const canFight = p => p.state === 'well' && !p.lost && p.hp > .22, marchers = s => living(s).filter(p => p.id === 'wystan' || (p.job === 'march' && canFight(p)));
  // Wystan always leads. Someone without a hand or foot can work the field at half pace, teach, or rest.
  const jobsFor = p => p.lost ? ['field', 'train', 'rest'] : Object.keys(JOBS).filter(k => k !== 'march' || p.hp > .22), pace = p => (p.lost ? .5 : 1) * (p.hp < .45 ? .5 : 1) * (p.hungry ? .75 : 1);
  function setJob(s, id, job) { const p = get(s, id); if (!p || p.state !== 'well' || s.phase !== 'map' || !jobsFor(p).includes(job)) return false; p.job = job; return true; }

  // ---- the map ----
  const beside = (s, id) => place(id).near.some(n => s.held.includes(n)), who = (s, id) => s.held.includes(id) ? 'ours' : place(id).who;
  const targets = s => Object.keys(PLACES).filter(id => s.men[id] && !s.held.includes(id) && beside(s, id)), price = (s, id) => Math.max(Math.ceil(place(id).price / 2), place(id).price - Math.floor(s.mercy / 2));
  const next = s => FOLK.find(q => !get(s, q.id));
  function join(s) { const p = next(s); if (!p) return null; s.folk.push(person(p.id)); return p.id; }
  function take(s, id) { s.held.push(id); const L = []; for (let i = 0; i < (place(id).join || 0); i++) { const p = join(s); if (p) L.push(p); } return L; }
  function feed(s, id, there) { if (s.phase !== 'map' || !place(id) || who(s, id) !== 'free' || !there && !beside(s, id) || s.food < price(s, id)) return null; s.food -= price(s, id); return { joined: take(s, id) }; }

  // ---- how we live, what we build, what we carry ----
  const cheer = (s, n) => { s.heart = Math.round(cl(s.heart + n, 0, 100)); }, will = s => s.heart < 25 ? .7 : s.heart < 45 ? .85 : s.heart >= 85 ? 1.15 : 1, has = (s, b) => s.built.includes(b);
  function setLife(s, k, v) { if (s.phase !== 'map' || !LIFE[k] || !Object.hasOwn(LIFE[k], v)) return false; s.life[k] = v; return true; }
  function build(s, id) { if (s.phase !== 'map' || s.site || !Object.hasOwn(BUILD, id) || BUILD[id].many || has(s, id) || s.wood < BUILD[id].wood) return false; s.wood -= BUILD[id].wood; s.site = id; return true; }
  // It stands: what changes now. Gives back who moves in, if someone does.
  function raise(s, id) { if (!BUILD[id].many && !has(s, id)) s.built.push(id); if (id !== 'longhouse') return null; cheer(s, 10); return join(s); }
  // gives a thing to a person, or takes it back
  function arm(s, id, k) { const p = get(s, id); if (!p || p.state !== 'well' || s.phase !== 'map' || !Object.hasOwn(GEAR, k)) return false; p.gear ||= []; const i = p.gear.indexOf(k); if (i >= 0) { p.gear.splice(i, 1); s.work += GEAR[k].iron; return true; } if (s.work < GEAR[k].iron || (p.lost && !p.gear)) return false; p.gear.push(k); s.work -= GEAR[k].iron; return true; }
  function armAll(s) { let n = 0; for (const k of ['blade', 'helm', 'mail']) for (const p of marchers(s)) if (!p.gear?.includes(k) && s.work >= GEAR[k].iron && arm(s, p.id, k)) n++; return n; }

  // One season of work at home. away: the people on the march.
  // live: the village has worked in real time (village.js), so only eating, healing and hearts are left. Otherwise what is left of the season counts.
  const learn = (s, p, k) => { const teacher = living(s).some(q => q.lost && q.job === 'train'); p.skill = cl(p.skill + (teacher ? .07 : .05) * (has(s, 'yard') ? 2 : 1) * k * (1.2 - p.skill), 0, .92); p.nerve = Math.min(.15, p.nerve + .05 * k); }, train = (s, p, share) => { if (!p.lost) learn(s, p, share * (p.job === 'march' ? .5 : 1)); };
  const rest = s => { const v = s.valley; return v && v.turn === s.turn && num(v.clock) ? cl(1 - v.clock / 84) : 1; };
  function work(s, away, live) {
    const R = { food: 0, wood: 0, work: 0, trained: 0, ate: 0, burnt: 0, stolen: 0, tax: 0, hungry: [], lines: [] }, L = living(s), out = p => away.includes(p), forge = (s.held.includes('pit') ? 2 : 1) * (has(s, 'workshop') ? 1.5 : 1), w = will(s), [eat, eh] = LIFE.eat[s.life.eat], [tax, th] = LIFE.tax[s.life.tax]; const part = live ? 0 : rest(s); let mood = eh + (s.held.length > 1 ? th : 0);
    for (const p of L) if (!out(p)) { if (p.job === 'field') R.food += CROP[at(s)] * pace(p) * w; else if (p.job === 'wood') R.wood += 3 * pace(p) * w; }
    R.food *= part; R.wood *= part; for (const id of s.held) { R.food += (place(id).gives.food || 0) * tax; R.wood += (place(id).gives.wood || 0) * tax; }
    R.food = Math.round(R.food); R.wood = Math.round(R.wood); s.food += R.food; s.wood += R.wood;
    for (const p of L) {
      if (out(p)) continue; const drill = p.job === 'march';
      if (live) { /* done in real time */ } else if (p.job === 'forge') { if (s.wood >= 1) { s.wood--; R.work += (pace(p) >= 1 ? 1 : .5) * forge; } else R.idle = 1; }
      if (!live && ((p.job === 'train' && !p.lost) || drill)) { learn(s, p, (drill ? .5 : 1) * part); R.trained++; }
      p.hp = cl(p.hp + (p.job === 'rest' ? .5 : .2) + (has(s, 'healer') ? .25 : 0)); if (p.job === 'rest') { if (p.nerve < 0) p.nerve = Math.min(0, p.nerve + .1); if (p.hp > .7) p.leg = p.arm = 1; } else if (p.hp > .9) p.leg = p.arm = 1;
    }
    s.work += R.work; if (R.idle) R.lines.push('Not enough wood for the forge.');
    if (at(s) === 3) { const need = Math.ceil(L.length / 2); R.burnt = Math.min(need, s.wood); s.wood -= R.burnt; if (R.burnt < need) { for (const p of L) p.hp = Math.max(.2, p.hp - .25); R.lines.push('Not enough wood for the fires. Everyone is cold and weak.'); mood -= 10; } }
    // the hurt eat first; whoever marches eats double
    let owed = 0; for (const p of [...L].sort((a, b) => a.hp - b.hp)) { owed += (out(p) ? 2 : 1) * eat; const n = Math.floor(owed); owed -= n; p.hungry = s.food < n; const e = Math.min(n, s.food); s.food -= e; R.ate += e; if (p.hungry) { p.hp = Math.max(.2, p.hp - .15); R.hungry.push(p.id); } }
    if (R.hungry.length) R.lines.push((R.hungry.length === 1 ? def(R.hungry[0]).name + ' goes' : R.hungry.length + ' people go') + ' hungry. They grow weak and fight badly.');
    mood -= R.hungry.length * 3; if (!mood) mood = Math.sign(60 - s.heart) * 2 * (Math.abs(60 - s.heart) > 1 ? 1 : 0); const h0 = s.heart; cheer(s, mood); R.heart = s.heart - h0; // nothing pulls either way: back towards the middle
    if (s.heart < 25 && h0 >= 25) R.lines.push('People stop talking when you come in. They work slowly and will not fight hard.');
    if (s.site) { R.built = s.site; s.site = null; R.lines.push(`The ${BUILD[R.built].name.toLowerCase()} stands.`); const q = raise(s, R.built); if (q) R.lines.push(`${def(q).name} moves in.`); }
    return R;
  }
  // What the others do while a season passes.
  function tick(s, R) {
    if (s.phase === 'won') return; const thieves = targets(s).filter(id => place(id).who === 'bandit');
    R.stolen = has(s, 'granary') ? 0 : Math.min(s.food, thieves.length); s.food -= R.stolen; if (R.stolen) R.lines.push(`Bandits from ${thieves.map(id => place(id).name).join(' and ')} stole ${R.stolen} food in the night.`);
    R.rent = s.held.length - 1; s.points += R.rent; R.tax = 0; if (at(s) === 2 && !s.held.includes('ford')) { R.tax = Math.min(s.food, TAX); s.food -= R.tax; R.lines.push(`The Empire's riders came for the tax: ${R.tax} food. They will come every autumn while they hold the bridge at Stoneford.`); }
    s.turn++; const spring = at(s) === 0, full = id => place(id).men.length + Math.min(3, year(s) - 1);
    for (const id in s.men) if (!s.held.includes(id)) { const m = s.men[id], plain = place(id).who === 'empire' ? 'footman' : 'raider'; if (m.length < full(id)) { const lost = place(id).men.slice(); for (const k of m) { const i = lost.indexOf(k); if (i >= 0) lost.splice(i, 1); } const boss = lost.findIndex(k => BOSS[k]); m.push(boss >= 0 ? lost[boss] : lost[0] || plain); } }
    if (spring && year(s) <= 4) R.lines.push('Spring. New men have come to every camp that is not ours.');
  }
  function stay(s) { if (s.phase !== 'map') return null; const R = work(s, []); tick(s, R); return R; }
  const dawn = (s, away = []) => { const R = work(s, away, 1); tick(s, R); return R; };
  function march(s, id) { if (s.phase !== 'map' || !targets(s).includes(id)) return null; const R = work(s, marchers(s)); s.goal = id; s.phase = 'camp'; s.spots = {}; s.home = { food: R.food, wood: R.wood, work: R.work, lines: R.lines }; return R; }

  // ---- the Ledger ----
  const WARES = {
    ki: { name: s => ['Aura', 'Longer aura', 'Deep aura'][s.ki] || 'Aura', say: s => s.ki === 0 ? 'It is still asleep.' : s.ki === 1 ? 'Your blade holds it for 15 seconds, not 10. You can leap at a man.' : s.ki === 2 ? 'Your blade holds it for 21 seconds.' : 'There is nothing above this.', cost: s => [0, 14, 28][s.ki], can: s => s.ki > 0 && s.ki < 3, do: s => { s.ki++; } },
    linen: { name: () => 'Clean linen', say: () => 'Everyone hurt heals a good part, now.', cost: () => 5, can: s => living(s).some(p => p.hp < .95), do: s => { for (const p of living(s)) { p.hp = cl(p.hp + .35); if (p.hp > .7) p.leg = p.arm = 1; } } },
    guest: { name: s => { const p = next(s); return p ? p.name + ' joins us' : 'No one on the road'; }, say: s => { const p = next(s); return p ? p.says : 'Everyone who would come has come.'; }, cost: () => 10, can: s => !!next(s), do: s => { join(s); } },
    back: { name: s => s.graves.length ? def(s.graves.at(-1).id).name + ' gets up again' : 'One hour back', say: s => s.graves.length ? 'As you did. The grave will be empty in the morning.' : 'No one lies in the ground. Keep it so.', cost: () => 35, can: s => s.graves.length > 0, do: s => { const p = get(s, s.graves.pop().id); Object.assign(p, { state: 'well', hp: .5, leg: 1, arm: 1, job: 'rest', nerve: 0 }); delete p.lost; } },
    grain: { name: () => 'Grain', say: () => 'Eight sacks stand by the barn in the morning. Nobody asks.', cost: () => 6, can: () => true, do: s => { s.food += 8; } },
  };
  function buy(s, k) { const w = WARES[k]; if (!w || !w.can(s) || s.points < w.cost(s)) return false; s.points -= w.cost(s); w.do(s); return true; }

  // ---- before and after a battle ----
  const chosen = s => ['tam', 'marta', 'hild'][Math.floor(s.seed * 7.31) % 3]; // aura is rare: besides Wystan, one person in each game has it, and nobody knows who
  function muster(s) { const F = marchers(s), p = place(s.goal); return { seed: s.seed * 977 + s.turn * 13 + 5, level: p.level, fort: p.fort, men: s.men[s.goal], ki: s.ki, mercy: s.mercy, folk: F.map((q, i) => { const [x, y] = s.spots[q.id] || ready(s, 'line', i); return fighter(s, q, x, y); }) }; }
  const fighter = (s, q, x, y) => ({ id: q.id, x, y, hp: q.hp, leg: q.leg, arm: q.arm, skill: q.skill, nerve: q.nerve + (s.heart - 60) / 400, gear: q.gear || [], hungry: q.hungry, woke: q.woke, chosen: q.id === chosen(s) });
  // Ready places south of the camp: a line, wings to go round them, or a wedge with Wystan at the point.
  function ready(s, how, i) {
    const F = marchers(s), p = F[i], bow = def(p.id).held === 'bow', K = F.filter(q => (def(q.id).held === 'bow') === bow && q.id !== 'wystan'), k = K.indexOf(p), n = K.length, c = n > 1 ? k / (n - 1) * 2 - 1 : n ? .3 : 0;
    if (p.id === 'wystan') return [0, how === 'wedge' ? 8.2 : 9.9]; if (bow) return [c * 1.9, 11.9];
    const w = Math.min(3.6, n * .5); return how === 'wedge' ? [c * w * .85, 8.8 + Math.abs(c) * 1.8] : how === 'wings' ? [Math.sign(c || 1) * (1.7 + Math.abs(c) * 2.1), 8.4 + (k % 2) * .6 + (1 - Math.abs(c)) * .8] : [c * w, 8.7 + (k % 2) * .3];
  }
  function after(s, r) { if (s.phase !== 'camp') return null; const R = settle(s, s.goal, r); s.goal = null; s.home = null; tick(s, R); return R; }
  // What a fight changes: wounds, graves, prisoners, points, the place itself. The season goes on.
  function settle(s, id, r) {
    const R = { place: id, fell: [], cut: [], woke: [], ran: [], taken: [], freed: [], joined: [], hurt: [], points: [], lines: [], home: s.home }, add = (n, t) => { if (n) { s.points += n; R.points.push([n, t]); } };
    for (const q of r.folk) {
      const p = get(s, q.id); if (!p) continue; if (q.fate === 'fell') { p.state = 'dead'; s.graves.push({ id: p.id, at: id }); if (r.won) for (const k of p.gear || []) s.work += GEAR[k].iron; p.gear = []; R.fell.push(p.id); continue; }
      p.hp = Math.max(.12, q.hp); p.leg = q.leg; p.arm = q.arm; p.skill = cl(p.skill + .03, 0, .92); if (q.lost) { p.lost = q.lost; p.leg = p.arm = 1; p.job = 'rest'; R.cut.push([p.id, q.lost]); } if (q.woke && !p.woke) { p.woke = true; R.woke.push(p.id); }
      p.nerve = cl(p.nerve + (q.fate === 'ran' ? -.08 : q.fate === 'stood' ? .04 : -.05), -.25, .15); if (q.fate === 'ran') R.ran.push(p.id); else if (q.fate === 'knelt' && !r.won) { p.state = 'taken'; p.at = id; R.taken.push(p.id); continue; } if (q.hurt && !q.lost) R.hurt.push(p.id);
    }
    if (r.woke && !s.ki) { s.ki = 1; R.lines.push('Something woke in you. The Ledger calls it aura.'); }
    for (const p of living(s)) if (R.fell.length) p.nerve = Math.max(-.25, p.nerve - .03 * R.fell.length);
    s.mercy += r.spared; cheer(s, (r.won ? 8 : -3) - 4 * R.fell.length); if (r.won) add(r.folk.length - R.fell.length - R.taken.length, 'lives brought home'); add(r.killed + r.fled, 'enemies killed or driven off'); add(r.spared * 2, 'men spared');
    if (r.won) { R.took = id; R.spoils = Math.max(1, Math.round((r.killed + r.spared) / 2)); s.work += R.spoils; for (const p of s.folk) if (p.state === 'taken' && p.at === id) { p.state = 'well'; delete p.at; p.hp = Math.max(p.hp, .4); p.job = 'rest'; R.freed.push(p.id); } R.joined = take(s, id); add(8 + place(id).level, place(id).name + ' taken'); s.men[id] = []; } else s.men[id] = r.men.slice();
    s.phase = id === 'varn' && r.won ? 'won' : 'map'; return R;
  }

  const save = s => JSON.stringify(s), known = M.RAIDERS;
  function load(text) { try { const s = JSON.parse(text); if (!s || s.v !== V || !['map', 'camp', 'won'].includes(s.phase) || ['turn', 'food', 'wood', 'work', 'points', 'ki', 'mercy', 'seed'].some(k => !num(s[k])) || !Array.isArray(s.folk) || !Array.isArray(s.graves) || !Array.isArray(s.held) || !s.held.includes('ashwick') || !s.held.every(id => PLACES[id]) || !s.men || !Object.entries(PLACES).every(([id, p]) => !p.men || (Array.isArray(s.men[id]) && s.men[id].every(k => known[k]))) || !s.folk.every(p => p && def(p.id) && num(p.hp) && num(p.skill)) || !get(s, 'wystan') || (s.phase === 'camp' && !(s.men[s.goal] || []).length)) return null; if (s.phase === 'camp' && s.valley) { s.phase = 'map'; s.goal = s.home = null; } s.spots ||= {}; s.looked = Array.isArray(s.looked) ? s.looked.filter(k => typeof k === 'string').slice(0, 300) : []; s.heart = num(s.heart) ? s.heart : 60; s.life = { eat: LIFE.eat[s.life?.eat] ? s.life.eat : 'full', tax: LIFE.tax[s.life?.tax] ? s.life.tax : 'fair' }; s.built = Array.isArray(s.built) ? s.built.filter(b => BUILD[b]) : []; s.site = BUILD[s.site] ? s.site : null; if (s.phase === 'camp') s.home ||= { food: 0, wood: 0, work: 0, lines: [] }; return s; } catch { return null; } }
  const out = { Town: { create, living, get, def, place, at, year, LIFE, BUILD, GEAR, setLife, build, raise, dawn, train, pace, will, arm, armAll, canFight, marchers, jobsFor, setJob, targets, beside, who, price, feed, join, next, stay, march, WARES, buy, muster, fighter, ready, after, settle, save, load, JOBS, SEASONS, CROP } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
