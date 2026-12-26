// The days: jobs, food, the Ledger's points, wounds healing, graves, saving. Plain data in, plain data out. No drawing, no clock.
(function (root) {
  const M = typeof module !== 'undefined' ? require('./folk.js') : root, { FOLK, START, NIGHTS } = M, V = 1, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const JOBS = { field: 'Field', wood: 'Wood', wall: 'Wall', train: 'Train', rest: 'Rest' }, WALLS = [0, 5, 13], WALL_NAMES = ['Broken fence', 'Palisade', 'Strong wall and tower'];
  const TASKS = { food: ['Bring in 9 food today', 4], wood: ['Cut 6 wood today', 4], train: ['Train 3 people today', 4], whole: ['Nobody falls tonight', 6], barn: ['No food is stolen tonight', 4], spare: ['Spare 2 men tonight', 5] }, ORDER = ['food', 'whole', 'wood', 'spare', 'train', 'barn', 'whole', 'food', 'spare', 'whole'];
  const def = id => FOLK.find(p => p.id === id), person = id => ({ id, hp: 1, leg: 1, arm: 1, skill: def(id).skill, nerve: 0, job: 'rest', state: 'well' });

  function create(seed = 1) { const s = { v: V, seed, day: 1, phase: 'day', food: 16, wood: 4, work: 0, points: 0, ki: 0, iron: 0, coats: 0, mercy: 0, stolen: 0, folk: FOLK.slice(0, START).map(p => person(p.id)), graves: [], task: 'food', done: {}, spots: {} }; const j = ['train', 'wall', 'field', 'field', 'field', 'train', 'wood', 'field']; s.folk.forEach((p, i) => { p.job = j[i]; }); return s; }
  const living = s => s.folk.filter(p => p.state !== 'dead'), get = (s, id) => s.folk.find(p => p.id === id), wall = s => WALLS.filter(n => s.work >= n).length - 1;
  const canFight = p => p.state !== 'dead' && !p.lost && p.hp > .22, fighters = s => living(s).filter(canFight);
  // Someone without a hand or foot can work the field at half pace, teach, or rest.
  const jobsFor = p => p.lost ? ['field', 'train', 'rest'] : Object.keys(JOBS), pace = p => (p.lost ? .5 : 1) * (p.hp < .45 ? .5 : 1) * (p.hungry ? .75 : 1);
  function setJob(s, id, job) { const p = get(s, id); if (!p || p.state === 'dead' || s.phase !== 'day' || !jobsFor(p).includes(job)) return false; p.job = job; return true; }

  // The whole day at once. The report says what each did, so the screen can show it.
  function workDay(s) {
    if (s.phase !== 'day') return null; const R = { food: 0, wood: 0, work: 0, trained: 0, lines: [], ate: 0, hungry: [] }, L = living(s), teacher = L.some(p => p.lost && p.job === 'train'), w0 = wall(s);
    for (const p of L) if (p.job === 'field') R.food += 3 * pace(p); else if (p.job === 'wood') R.wood += 3 * pace(p);
    R.food = Math.round(R.food); R.wood = Math.round(R.wood); s.food += R.food; s.wood += R.wood;
    for (const p of L) {
      if (p.job === 'wall') { if (s.wood >= 1) { s.wood--; R.work += pace(p) >= 1 ? 1 : .5; } else R.idle = (R.idle || 0) + 1; }
      if (p.job === 'train' && !p.lost) { p.skill = cl(p.skill + (teacher ? .065 : .045) * (1.2 - p.skill), 0, .92); p.nerve = Math.min(.15, p.nerve + .05); R.trained++; }
      p.hp = cl(p.hp + (p.job === 'rest' ? .4 : .14)); if (p.job === 'rest') { p.nerve = Math.min(0, p.nerve + .1) || p.nerve; if (p.hp > .7) p.leg = p.arm = 1; } else if (p.hp > .9) p.leg = p.arm = 1;
    }
    s.work += R.work; if (wall(s) > w0) R.lines.push(WALL_NAMES[wall(s)] + ' is standing. The gateway is narrower now.'); if (R.idle) R.lines.push('Not enough wood for the wall.');
    // supper: the hurt eat first
    for (const p of [...L].sort((a, b) => a.hp - b.hp)) { p.hungry = false; if (s.food > 0) { s.food--; R.ate++; } else { p.hungry = true; p.hp = Math.max(.2, p.hp - .1); R.hungry.push(p.id); } }
    if (R.hungry.length) R.lines.push((R.hungry.length === 1 ? def(R.hungry[0]).name + ' goes' : R.hungry.length + ' people go') + ' to bed hungry. They will fight badly.');
    if (s.task === 'food' && R.food >= 9 || s.task === 'wood' && R.wood >= 6 || s.task === 'train' && R.trained >= 3) pay(s, R);
    s.phase = 'dusk'; return R;
  }
  function pay(s, R) { s.points += TASKS[s.task][1]; R.task = TASKS[s.task]; R.lines.push('Ledger: ' + TASKS[s.task][0].toLowerCase() + '. Done. ' + TASKS[s.task][1] + ' points.'); s.task = null; }

  const next = s => FOLK.find((p, i) => i >= START && !get(s, p.id));
  const WARES = {
    ki: { name: s => ['Aura', 'Longer aura', 'Deep aura'][s.ki] || 'Aura', say: s => s.ki === 0 ? 'It is still asleep.' : s.ki === 1 ? 'Your blade holds it for 15 seconds, not 10. You can leap at a man.' : s.ki === 2 ? 'Your blade holds it for 21 seconds.' : 'There is nothing above this.', cost: s => [0, 12, 24][s.ki], can: s => s.ki > 0 && s.ki < 3, do: s => { s.ki++; } },
    iron: { name: () => 'Better iron', say: () => 'Every blow of ours bites deeper.', cost: s => [8, 14, 20][s.iron], can: s => s.iron < 3, do: s => { s.iron++; } },
    coats: { name: () => 'Padded coats', say: () => 'Every wound of ours is smaller.', cost: s => [8, 16][s.coats], can: s => s.coats < 2, do: s => { s.coats++; } },
    linen: { name: () => 'Clean linen', say: () => 'Everyone hurt heals a good part, now.', cost: () => 4, can: s => living(s).some(p => p.hp < .95), do: s => { for (const p of living(s)) { p.hp = cl(p.hp + .35); if (p.hp > .7) p.leg = p.arm = 1; } } },
    guest: { name: s => { const p = next(s); return p ? p.name + ' joins us' : 'No one on the road'; }, say: s => { const p = next(s); return p ? p.says : 'Everyone who would come has come.'; }, cost: () => 6, can: s => !!next(s), do: s => { s.folk.push(person(next(s).id)); } },
  };
  function buy(s, k) { const w = WARES[k]; if (!w || !w.can(s) || s.points < w.cost(s)) return false; s.points -= w.cost(s); w.do(s); return true; }

  // Everything the night needs. spots: {id: [x, y]} as placed by the player.
  const chosen = s => ['tam', 'marta', 'hild'][Math.floor(s.seed * 7.31) % 3]; // aura is rare: besides Wystan, one person in each village has it, and nobody knows who
  function dusk(s) { const F = fighters(s), n = F.length, spots = Object.fromEntries(F.map((p, i) => [p.id, s.spots[p.id] || ready(s, 'line', i)])); return { seed: s.seed * 977 + s.day * 13, night: s.day, wall: wall(s), ki: s.ki, iron: s.iron, coats: s.coats, mercy: s.mercy, food: s.food, folk: F.map(p => ({ id: p.id, x: spots[p.id][0], y: spots[p.id][1], hp: p.hp, leg: p.leg, arm: p.arm, skill: p.skill, nerve: p.nerve, hungry: p.hungry, woke: p.woke, chosen: p.id === chosen(s) })) }; }
  // Ready places: a line before the gateway, wings on both sides, or a ring behind it.
  function ready(s, how, i) {
    const F = fighters(s), p = F[i], bow = def(p.id).held === 'bow', me = p.id === 'wystan', K = F.filter(q => (def(q.id).held === 'bow') === bow && q.id !== 'wystan'), k = K.indexOf(p), n = K.length, c = n > 1 ? k / (n - 1) * 2 - 1 : 0;
    if (me) return how === 'ring' ? [0, 3.6] : [0, how === 'wings' ? -.6 : .9]; if (bow) return how === 'ring' ? [c * 2.4, 5.4] : [c * 1.6, 2.4];
    const w = Math.min(3.4, n * .45); return how === 'ring' ? [Math.sin(c * 1.25) * 2.5, .9 + Math.cos(c * 1.25) * 1.5] : how === 'wings' ? [c * 3.5, -2.4 + (1 - Math.abs(c)) * 1.6] : [c * w, -1.3 + (k % 2) * .25];
  }

  function dawn(s, r) {
    const R = { night: s.day, fell: [], cut: [], woke: [], ran: [], points: [], lines: [], hurt: [] }; if (!r.won) return null;
    const add = (n, t) => { if (n) { s.points += n; R.points.push([n, t]); } };
    for (const q of r.folk) { const p = get(s, q.id); if (!p) continue; if (q.fate === 'fell') { p.state = 'dead'; s.graves.push({ id: p.id, night: s.day }); R.fell.push(p.id); continue; } p.hp = Math.max(.12, q.hp); p.leg = q.leg; p.arm = q.arm; p.skill = cl(p.skill + .025, 0, .92); if (q.lost) { p.lost = q.lost; p.leg = p.arm = 1; p.job = 'rest'; R.cut.push([p.id, q.lost]); } if (q.woke && !p.woke) { p.woke = true; R.woke.push(p.id); } p.nerve = cl(p.nerve + (q.fate === 'ran' ? -.08 : q.fate === 'stood' ? .04 : -.05), -.25, .15); if (q.fate === 'ran') R.ran.push(p.id); if (q.hurt && !q.lost) R.hurt.push(p.id); }
    if (r.woke && !s.ki) { s.ki = 1; R.lines.push('Something woke in you last night. The Ledger calls it aura.'); }
    s.food = Math.max(0, s.food - r.looted); s.stolen += r.looted; s.mercy += r.spared; if (r.looted) R.lines.push(r.looted + ' food carried off.'); for (const p of living(s)) if (R.fell.length) p.nerve = Math.max(-.25, p.nerve - .03 * R.fell.length);
    add(living(s).length, 'lives kept'); add(r.killed + r.fled, 'raiders killed or driven off'); add(r.spared * 2, 'men spared');
    if (s.task === 'whole' && !R.fell.length || s.task === 'barn' && !r.looted || s.task === 'spare' && r.spared >= 2) pay(s, R);
    s.last = { killed: r.killed, spared: r.spared, fled: r.fled }; if (s.day >= NIGHTS.length) { s.phase = 'won'; return R; } s.day++; s.phase = 'day'; s.task = ORDER[s.day - 1]; return R;
  }

  const save = s => JSON.stringify(s);
  function load(text) { try { const s = JSON.parse(text); if (!s || s.v !== V || !['day', 'dusk', 'won'].includes(s.phase) || !(s.day >= 1 && s.day <= NIGHTS.length) || !Array.isArray(s.folk) || !Array.isArray(s.graves) || !s.folk.every(p => p && def(p.id) && Number.isFinite(p.hp) && Number.isFinite(p.skill)) || !get(s, 'wystan') || ['food', 'wood', 'work', 'points', 'ki', 'iron', 'coats'].some(k => !Number.isFinite(s[k]))) return null; s.spots ||= {}; return s; } catch { return null; } }
  const out = { Town: { create, living, get, def, wall, canFight, fighters, jobsFor, setJob, workDay, WARES, buy, dusk, ready, dawn, save, load, JOBS, WALLS, WALL_NAMES, TASKS } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
