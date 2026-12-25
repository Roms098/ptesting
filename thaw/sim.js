/* Until the Thaw: the house, the town, the people and the dead. No drawing and no sound, so node can test it.
   The whole game is one plain object, S, that can be saved as JSON. */
(function (root) {
'use strict';
const LAST = 15, HOUR = 9; // days until the boat; seconds per hour at home

const ITEMS = { // name, how many fit in one pocket of the backpack
  food: ['Canned food', 2], meal: ['Hot meal', 2], water: ['Water', 3], wood: ['Firewood', 3], scrap: ['Parts', 4], cloth: ['Cloth', 4], pills: ['Pills', 1], bandage: ['Bandage', 1],
  tea: ['Tea', 2], book: ['Book', 1], shells: ['Shells', 6], lockpick: ['Lockpick', 2], knife: ['Knife', 1], hatchet: ['Hatchet', 1], crowbar: ['Crowbar', 1], gun: ['Shotgun', 1] };
const WEAPON = { hatchet: 48, crowbar: 36, knife: 30 };
const CREW = {
  ines: { name: 'Ines', was: 'Tram driver', gift: 'Runs faster than the others', pocket: 8, run: 1.2 },
  oskar: { name: 'Oskar', was: 'Dock worker', gift: 'Carries more and hits harder', pocket: 11, hit: 1.35 },
  noor: { name: 'Noor', was: 'Nurse', gift: 'Medicine works better in Noor’s hands', pocket: 8, heal: 1.5 },
  teo: { name: 'Teo', was: 'Schoolboy', gift: 'Steps so lightly the dead rarely hear', pocket: 6, hush: .5 } };

// ---------- places ----------
/* floors are 3 m apart, counted from the bottom; g is the one at street level.
   walls: [floor, x, kind] kind = open, shut, locked, rubble, solid. ladders: [lower floor, x]. boxes: [floor, x, look, what is inside, true if it is somebody's] */
const TOWN = {
  row: { name: 'Row house', from: 1, risk: 1, about: 'Two streets away. The family left in a hurry. Firewood, parts, a little food.', w: 14, n: 3, g: 1, roof: 'gable',
    walls: [[1, 0, 'shut'], [1, 7, 'shut'], [0, 6, 'rubble'], [2, 8, 'locked']], ladders: [[0, 10.2], [1, 4]], hides: [[1, 13.1], [2, 1.2]],
    boxes: [[1, 2, 'coat', { cloth: 2, lockpick: 1 }], [1, 8.6, 'cupboard', { food: 2, water: 1 }], [1, 11.6, 'pile', { wood: 4 }], [0, 12, 'crate', { wood: 3, scrap: 3 }], [0, 2.5, 'crate', { scrap: 4, food: 1 }], [2, 6, 'drawers', { cloth: 2, book: 2 }], [2, 11.5, 'drawers', { pills: 1, tea: 2, bandage: 1 }]],
    dead: [[1, 10.5], [2, 10]] },
  shop: { name: 'Corner shop', from: 1, risk: 2, about: 'Mostly emptied, but nobody has dared the storeroom.', w: 18, n: 2, g: 1, roof: 'flat',
    walls: [[1, 0, 'shut'], [1, 11, 'shut'], [0, 9, 'locked']], ladders: [[0, 14.5]], hides: [[1, 9.8], [0, 16.8]],
    boxes: [[1, 3, 'shelf', { food: 2 }], [1, 5.6, 'shelf', { water: 2, tea: 1 }], [1, 8, 'till', { shells: 2, lockpick: 1 }], [1, 12.8, 'fridge', { food: 2 }], [1, 16.8, 'crate', { wood: 3, cloth: 1 }], [0, 12, 'crate', { food: 2, water: 2 }], [0, 6.5, 'shelf', { food: 4 }], [0, 3, 'locker', { pills: 1, tea: 2, knife: 1 }]],
    dead: [[1, 7], [0, 11], [0, 5]] },
  cottage: { name: 'The Lindholms', from: 2, risk: 0, about: 'An old couple, still living there. They cannot stop you. No dead inside.', w: 13, n: 2, g: 0, roof: 'gable', folk: [[1, 9.6], [1, 11]],
    walls: [[0, 0, 'shut'], [0, 6.5, 'open'], [1, 6, 'open']], ladders: [[0, 4.6]], hides: [],
    boxes: [[0, 2, 'pile', { wood: 4 }, true], [0, 8.4, 'fridge', { food: 4 }, true], [0, 11, 'cupboard', { water: 3, tea: 2 }, true], [1, 2.6, 'drawers', { cloth: 3, book: 2 }, true], [1, 7.6, 'cabinet', { pills: 2, bandage: 1 }, true]], dead: [] },
  tools: { name: 'Hardware store', from: 3, risk: 2, about: 'Parts, timber and tools. The shutters are down and something moves behind them.', w: 20, n: 2, g: 0, roof: 'flat',
    walls: [[0, 0, 'locked'], [0, 12, 'shut'], [1, 8, 'shut'], [1, 15, 'locked']], ladders: [[0, 10.4], [0, 18.6]], hides: [[0, 6.8], [1, 9.3]],
    boxes: [[0, 2.5, 'shelf', { scrap: 4 }], [0, 5, 'shelf', { scrap: 3, lockpick: 2 }], [0, 8.6, 'till', { shells: 2 }], [0, 14, 'pile', { wood: 5 }], [0, 16.4, 'crate', { wood: 4, cloth: 2 }], [1, 3, 'locker', { hatchet: 1, scrap: 3 }], [1, 11.5, 'crate', { scrap: 4, wood: 2 }], [1, 17, 'locker', { gun: 1, shells: 4 }]],
    dead: [[0, 7], [0, 15], [1, 5], [1, 13]] },
  clinic: { name: 'St Anne’s clinic', from: 4, risk: 3, about: 'All the medicine left in town. Also where everyone who was bitten went.', w: 24, n: 3, g: 0, roof: 'flat',
    walls: [[0, 0, 'shut'], [0, 8, 'shut'], [0, 17, 'shut'], [1, 7, 'shut'], [1, 15, 'locked'], [2, 10.6, 'rubble']], ladders: [[0, 5.5], [0, 21.5], [1, 12]], hides: [[0, 6.8], [0, 15.8], [1, 9], [2, 14.5]],
    boxes: [[0, 2.8, 'drawers', { cloth: 3 }], [0, 11, 'cabinet', { bandage: 2 }], [0, 13.6, 'locker', { food: 1, book: 1 }], [0, 19, 'cabinet', { pills: 1, water: 2 }], [1, 3, 'bed', { cloth: 3 }], [1, 10.4, 'cabinet', { pills: 1, bandage: 1 }], [1, 18, 'cabinet', { pills: 3 }], [1, 22.8, 'fridge', { food: 2, water: 2 }], [2, 16, 'locker', { tea: 2, food: 2 }], [2, 4, 'cabinet', { pills: 3, bandage: 2 }]],
    dead: [[0, 4.5], [0, 12.5], [0, 20], [1, 5], [1, 19.5], [2, 8]] },
  school: { name: 'The school', from: 6, risk: 3, about: 'A shelter, until the second week. The kitchens were full when the doors were chained.', w: 28, n: 3, g: 1, roof: 'flat',
    walls: [[1, 0, 'locked'], [1, 9, 'shut'], [1, 19, 'shut'], [0, 10, 'shut'], [0, 20, 'locked'], [2, 8, 'shut'], [2, 18, 'rubble']], ladders: [[0, 14], [1, 6], [1, 24]], hides: [[1, 7.6], [1, 17.6], [0, 12], [2, 9.4], [2, 26.5]],
    boxes: [[1, 3, 'locker', { cloth: 2, tea: 1 }], [1, 11.5, 'drawers', { book: 3 }], [1, 15.4, 'drawers', { wood: 4 }], [1, 21.5, 'locker', { bandage: 1, water: 2 }], [1, 26.4, 'pile', { wood: 5 }], [0, 17, 'crate', { food: 3 }], [0, 24, 'fridge', { food: 5, water: 3 }], [0, 5, 'crate', { scrap: 5 }], [0, 2, 'locker', { shells: 4, crowbar: 1 }], [2, 3, 'drawers', { book: 2, tea: 2 }], [2, 12.5, 'cabinet', { pills: 2 }], [2, 22, 'crate', { food: 3, shells: 2 }]],
    dead: [[1, 5], [1, 13], [1, 23], [0, 8], [0, 18], [0, 22.5], [2, 14], [2, 5.5]] } };
const HOUSE = { name: 'Home', w: 20, n: 4, g: 1, roof: 'gable', walls: [[1, 0, 'solid'], [0, 8.5, 'rubble'], [1, 8, 'open'], [2, 9, 'open'], [3, 11.5, 'open']], ladders: [[0, 12.3], [1, 17.6], [2, 7.4]], hides: [], dead: [],
  boxes: [[1, 2, 'coat', { cloth: 2, tea: 1 }], [1, 15.6, 'pile', { wood: 3, scrap: 2 }], [0, 15.5, 'crate', { scrap: 4, wood: 2 }], [0, 18.2, 'shelf', { food: 2, water: 1 }], [0, 3, 'crate', { wood: 4, scrap: 3, food: 1 }], [2, 18.8, 'drawers', { cloth: 3, book: 1 }], [3, 5.5, 'crate', { wood: 2, scrap: 2, book: 1 }], [3, 16, 'locker', { knife: 1, pills: 1 }]] };
const RANGE = (pl, f) => f === pl.g && pl !== null && pl.street ? [-7, pl.w] : [0, pl.w];
function makePlace(src, street) {
  return { w: src.w, n: src.n, g: src.g, roof: src.roof, street: !!street,
    walls: src.walls.map(([f, x, door]) => ({ f, x, door, hp: 5 })), ladders: src.ladders.map(([f, x]) => ({ f, x })), hides: src.hides.map(([f, x]) => ({ f, x })),
    boxes: src.boxes.map(([f, x, look, loot, theirs]) => ({ f, x, look, loot: Object.assign({}, loot), theirs: !!theirs, open: false })),
    dead: src.dead.map(([f, x], i) => ({ f, x, y: f, dir: i % 2 ? 1 : -1, hp: 80, mode: 'idle', t: i * 1.3, notice: 0, stag: 0, home: x, walk: 0 })), folk: (src.folk || []).map(([f, x]) => ({ f, x })), seen: {} };
}

// ---------- what can be made ----------
const BUILD = { // cost, hours, floor, x, name, what it does
  stove: [{ scrap: 4, wood: 1 }, 2, 1, 4.6, 'Stove', 'One can and some water become two hot meals. Also melts snow.'],
  heater: [{ scrap: 5 }, 2, 2, 11.6, 'Heater', 'Burns firewood or books at night, two when it is bitter, and keeps sickness away.'],
  bed: [{ wood: 4, cloth: 2 }, 2, 2, 2.4, 'Bed', 'Whoever sleeps in it wakes properly rested.'],
  bed2: [{ wood: 4, cloth: 2 }, 2, 2, 6, 'Second bed', 'A second person sleeps well.'],
  bucket: [{ scrap: 2, cloth: 1 }, 1.5, 3, 13.8, 'Snow trough', 'Two water every morning.'],
  trap: [{ scrap: 3, wood: 1 }, 1.5, 0, 6.6, 'Rat trap', 'Catches food about every other night.'],
  boards: [{ wood: 4, scrap: 1 }, 2, 1, .9, 'Barricade', 'Keeps the dead out. Can be made stronger twice.'],
  chair: [{ wood: 3, cloth: 2 }, 1.5, 1, 13.6, 'Armchair', 'Somewhere to sit and feel human. Lifts the mood.'],
  radio: [{ scrap: 6 }, 2, 2, 14.4, 'Radio', 'Tomorrow’s weather, and a voice in the evening.'] };
const CRAFT = {
  bandage: [{ cloth: 2 }, 1, 1, 'Closes wounds.'], lockpick: [{ scrap: 2 }, 1, 2, 'Opens a locked door without a sound.'], knife: [{ scrap: 3 }, 1, 1, 'Kills quietly from behind.'],
  hatchet: [{ scrap: 6, wood: 2 }, 2, 1, 'The best thing to have in your hands.'], crowbar: [{ scrap: 5 }, 1.5, 1, 'Forces doors fast, but loudly. Never wears out.'], shells: [{ scrap: 3 }, 1, 2, 'For a shotgun, if you have one.'] };
const BENCH = { f: 1, x: 10.2 };

// ---------- small helpers ----------
const rnd = S => { S.seed = (S.seed + 0x6D2B79F5) >>> 0; let t = S.seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const has = (st, cost) => Object.keys(cost).every(k => (st[k] || 0) >= cost[k]);
const add = (st, what, sign = 1) => { for (const k in what) { st[k] = (st[k] || 0) + sign * what[k]; if (st[k] <= 0) delete st[k]; } };
const alive = S => S.people.filter(p => !p.gone);
const home = S => alive(S).filter(p => p.away !== S.day);
const cheer = (S, n) => alive(S).forEach(p => { p.mood = clamp(p.mood + n); });
const say = (S, text) => S.ev.push({ t: 'say', text });
const list = what => Object.keys(what).map(k => what[k] + ' ' + (what[k] === 1 && k === 'shells' ? 'shell' : ITEMS[k][0].toLowerCase())).join(', ');
const temp = S => S.temps[S.day - 1];
const pace = t => t <= -11 ? .95 : t <= -4 ? 1.35 : 2.05; // how fast the dead come after you
const weather = t => t <= -11 ? 'Bitter cold. The dead can barely walk.' : t <= -4 ? 'Freezing. The dead are slow.' : 'Mild. The dead are quick tonight.';

function person(id) { const c = CREW[id]; return { id, name: c.name, f: 1, x: 5 + Object.keys(CREW).indexOf(id) * 2.4, y: 1, dir: 1, walk: 0, path: [], task: null, hunger: 25, tired: 15, sick: 0, hp: 100, mood: 65, bite: 0, role: 'sleep', gone: '' }; }
function create(seed) {
  const S = { v: 1, seed: seed >>> 0, day: 1, hour: 8, phase: 'day', ev: [], people: ['ines', 'oskar', 'noor'].map(person), stock: { food: 3, water: 3, wood: 2, scrap: 2, bandage: 1 }, built: {}, home: makePlace(HOUSE), town: {}, noise: 0, flags: {}, event: null, report: [], trip: null, place: 'row', kit: {}, diary: [], temps: [] };
  let t = -5; for (let d = 0; d <= LAST; d++) { t = d === 0 ? -6 : clamp(-7 + (t + 7) * .45 + (rnd(S) - .5) * 17 + (d > 11 ? 3 : 0), -17, 3); S.temps.push(Math.round(t)); }
  for (const k in TOWN) S.town[k] = makePlace(TOWN[k], true);
  S.report = ['The bridges are gone and the river is frozen too thin to cross. When the ice breaks, a boat will come for whoever is left.', 'Search the house first. Then build a stove.'];
  return S;
}

// ---------- walking ----------
const stops = (w, who) => w.door === 'solid' || w.door === 'locked' || w.door === 'rubble' || (who === 'dead' && w.door === 'shut');
const blockAt = (pl, f, a, b, who) => { let hit = null, bd = 1e9; for (const w of pl.walls) if (w.f === f && stops(w, who) && (w.x - a) * (w.x - b) < 0 && Math.abs(w.x - a) < bd) { bd = Math.abs(w.x - a); hit = w; } return hit; };
function route(pl, a, f, x, who) {
  const nodes = [{ f: a.f, x: a.x }, { f, x }]; pl.ladders.forEach(l => { nodes.push({ f: l.f, x: l.x, up: 1 }, { f: l.f + 1, x: l.x, up: 0 }); });
  const cost = nodes.map(() => 1e9), prev = [], done = []; cost[0] = 0;
  for (;;) {
    let i = -1; nodes.forEach((n, k) => { if (!done[k] && cost[k] < 1e8 && (i < 0 || cost[k] < cost[i])) i = k; });
    if (i < 0) return null; if (i === 1) break; done[i] = 1;
    nodes.forEach((n, k) => { let c = 1e9; if (n.f === nodes[i].f && !blockAt(pl, n.f, nodes[i].x, n.x, who)) c = Math.abs(n.x - nodes[i].x); if (i > 1 && k === (i % 2 ? i - 1 : i + 1)) c = 4; if (cost[i] + c < cost[k]) { cost[k] = cost[i] + c; prev[k] = i; } });
  }
  const path = []; for (let i = 1; i; i = prev[i]) path.unshift({ f: nodes[i].f, x: nodes[i].x }); return path;
}
function advance(pl, a, dt, speed, opens) { // true when there
  const p = a.path && a.path[0]; if (!p) return true;
  if (Math.abs(a.y - p.f) > .001) { // on a ladder
    a.climb = true; a.x = p.x; const d = p.f - a.y, m = Math.min(Math.abs(d), dt * speed * .3); a.y += Math.sign(d) * m; a.walk += m * 3; a.f = Math.round(a.y); if (Math.abs(a.y - p.f) < .001) { a.y = a.f = p.f; a.climb = false; }
    return false;
  }
  const d = p.x - a.x; if (Math.abs(d) < .02) { a.path.shift(); return !a.path.length; }
  const m = Math.min(Math.abs(d), dt * speed), nx = a.x + Math.sign(d) * m; a.dir = Math.sign(d);
  if (opens) for (const w of pl.walls) if (w.f === a.f && w.door === 'shut' && (w.x - a.x) * (w.x - nx) <= 0 && w.x !== a.x) { w.door = 'open'; opens(w); }
  a.x = nx; a.walk += m; return false;
}

// ---------- the day ----------
/* jobs: box i, build id, craft id, cook, melt, sleep, read, sit, tend id (who), eat, coldeat, pills, bandage, tea */
function jobInfo(S, p, job) { // [floor, x, hours, why not]
  const st = S.stock, b = S.built, fuel = st.wood || st.book;
  switch (job.k) {
    case 'box': { const o = S.home.boxes[job.i]; return [o.f, o.x, 1, o.open && 'Already searched']; }
    case 'clear': { const w = S.home.walls[job.i]; return [w.f, w.x + (p.f === w.f && p.x < w.x ? -.7 : .7), 2.5, w.door !== 'rubble' && 'Already clear']; }
    case 'build': { const [cost, h, f, x] = BUILD[job.id]; return [f, x, h, (job.id === 'boards' ? (b.boards || 0) >= 3 : b[job.id]) ? 'Done' : !has(st, cost) && 'Not enough']; }
    case 'craft': return [BENCH.f, BENCH.x, CRAFT[job.id][1], !has(st, CRAFT[job.id][0]) && 'Not enough'];
    case 'cook': return [1, 4.6, 1, !b.stove ? 'No stove' : !st.food ? 'No food' : !st.water ? 'No water' : !fuel && 'No firewood'];
    case 'melt': return [1, 4.6, 1, !b.stove ? 'No stove' : !fuel && 'No firewood'];
    case 'sleep': { const beds = [b.bed && 2.4, b.bed2 && 6].filter(x => x && !S.people.some(q => q !== p && !q.gone && q.task && q.task.job.k === 'sleep' && Math.abs(q.task.x - x) < .1)); return [2, beds[0] || 12.9, 99, false]; }
    case 'sit': return [1, 13.6, 2, !b.chair && 'No armchair'];
    case 'read': return [1, b.chair ? 13.6 : 11.4, 2, !st.book && 'No book'];
    case 'radio': return [2, 14.4, 1, !b.radio ? 'No radio' : S.flags.heard === S.day && 'Already heard today'];
  }
  return [1, 1, 1, 'Unknown'];
}
const PAY = { build: j => BUILD[j.id][0], craft: j => CRAFT[j.id][0] };
function burn(S) { const k = S.stock.wood ? 'wood' : 'book'; add(S.stock, { [k]: 1 }, -1); }
function order(S, p, job) { // send somebody to do something; returns why not, or ''
  if (p.gone || p.away === S.day) return 'Not here';
  if (p.mood <= 5 && job.k !== 'sleep' && job.k !== 'sit') return p.name + ' just stares at the wall';
  const [f, x, need, no] = jobInfo(S, p, job); if (no) return no;
  if (job.i !== undefined && S.people.some(q => q !== p && !q.gone && q.task && q.task.job.k === job.k && q.task.job.i === job.i)) return 'Somebody is on it';
  if (job.k === 'build' && S.people.some(q => q !== p && !q.gone && q.task && q.task.job.k === 'build' && q.task.job.id === job.id)) return 'Somebody is on it';
  const path = route(S.home, p, f, x); if (!path) return 'The way is blocked by rubble';
  halt(S, p); p.path = path; p.task = { job, f, x, need, t: 0, on: false }; return '';
}
function goTo(S, p, f, x) { const path = route(S.home, p, f, clamp(x, .7, S.home.w - .7)); if (path) { halt(S, p); p.path = path; } return !!path; }
function halt(S, p) { if (p.task && p.task.paid) add(S.stock, p.task.paid); p.task = null; if (p.y === p.f) p.path = []; else p.path = [{ f: p.f, x: p.x }]; }
function finish(S, p, job) {
  const st = S.stock, n = p.name;
  switch (job.k) {
    case 'box': { const o = S.home.boxes[job.i]; o.open = true; add(st, o.loot); say(S, n + ' found ' + list(o.loot)); break; }
    case 'clear': S.home.walls[job.i].door = 'open'; S.noise += 1; say(S, 'The way through the cellar is clear'); break;
    case 'build': S.built[job.id] = (S.built[job.id] || 0) + 1; S.noise += 1; say(S, BUILD[job.id][4] + ' finished'); cheer(S, 3); break;
    case 'craft': add(st, { [job.id]: CRAFT[job.id][2] }); say(S, n + ' made ' + ITEMS[job.id][0].toLowerCase()); break;
    case 'cook': if (has(st, { food: 1, water: 1 }) && (st.wood || st.book)) { burn(S); add(st, { food: 1, water: 1 }, -1); add(st, { meal: 2 }); say(S, 'Two hot meals ready'); } break;
    case 'melt': if (st.wood || st.book) { burn(S); add(st, { water: 3 }); say(S, 'Three water'); } break;
    case 'sit': p.mood = clamp(p.mood + 7); break;
    case 'read': if (st.book) { p.mood = clamp(p.mood + 12); say(S, n + ' read a while'); } break;
    case 'radio': S.flags.heard = S.day; cheer(S, 4); say(S, 'Tomorrow: ' + S.temps[S.day] + '°. ' + weather(S.temps[S.day])); break;
  }
  S.ev.push({ t: 'done', k: job.k });
}
function give(S, p, k) { // eat, drink tea, take pills, be bandaged: at once
  const st = S.stock, nurse = home(S).some(q => q.id === 'noor') ? CREW.noor.heal : 1; if (!st[k] || p.gone || p.away === S.day) return false;
  if (k === 'meal') { if (p.hunger < 15) return false; p.hunger = clamp(p.hunger - 45); p.mood = clamp(p.mood + 2); }
  else if (k === 'food') { if (p.hunger < 15) return false; p.hunger = clamp(p.hunger - 28); }
  else if (k === 'tea') { p.mood = clamp(p.mood + 14); p.sick = clamp(p.sick - 4); }
  else if (k === 'pills') { if (!p.sick && !p.bite) return false; p.sick = clamp(p.sick - 40 * nurse); if (p.bite) { p.bite = clamp(p.bite - 40 * nurse); if (!p.bite) say(S, p.name + '’s bite is healing clean'); } }
  else if (k === 'bandage') { if (p.hp >= 100) return false; p.hp = clamp(p.hp + 30 * nurse); }
  else return false;
  add(st, { [k]: 1 }, -1); S.ev.push({ t: 'give', k }); return true;
}
function stepDay(S, dt) {
  if (S.event) return; // somebody is at the door
  S.hour += dt / HOUR; const h = dt / HOUR;
  for (const p of home(S)) {
    const asleep = p.task && p.task.on && p.task.job.k === 'sleep';
    p.hunger = clamp(p.hunger + h * 1.5); p.tired = clamp(p.tired + (asleep ? -(p.task.x < 7 ? 10 : 7) : 2.4) * h);
    const there = advance(S.home, p, dt, p.tired > 85 || p.hp < 35 ? 1.4 : 2.6);
    const t = p.task; if (!t || !there) continue;
    if (!t.on) { const c = PAY[t.job.k] && PAY[t.job.k](t.job); if (c) { if (!has(S.stock, c)) { p.task = null; say(S, 'Not enough parts left'); continue; } add(S.stock, c, -1); t.paid = c; } t.on = true; }
    t.t += h * (p.tired > 85 || p.sick > 60 ? .6 : 1);
    if (t.t >= t.need) { p.task = null; finish(S, p, t.job); } else if (asleep && p.tired <= 0) p.task = null;
  }
  if (!S.flags['asked' + S.day] && S.hour > 10.5) { S.flags['asked' + S.day] = 1; const e = EVENTS.find(q => !S.flags['ev_' + q.id] && S.day >= q.day && (!q.when || q.when(S))); if (e) { S.flags['ev_' + e.id] = 1; S.event = e.id; S.ev.push({ t: 'knock' }); } }
  if (S.hour >= 20) dusk(S);
}

// ---------- at the door ----------
const spend = c => S => has(S.stock, c);
const EVENTS = [
  { id: 'mother', day: 2, title: 'A knock', text: 'A woman from the next street, two children behind her coat. “They haven’t eaten since Sunday. Anything at all.”', picks: [
    ['Give them 2 cans', S => { add(S.stock, { food: 2 }, -1); S.flags.fed = S.day; cheer(S, 10); return 'She cannot speak. The smallest one waves at you all the way down the road.'; }, spend({ food: 2 })],
    ['Keep the door shut', S => { cheer(S, -8); return 'You listen to them walk away. Nobody says much for the rest of the day.'; }]] },
  { id: 'sled', day: 3, title: 'The man with the sledge', text: 'He pulls it from house to house with a pistol in his belt. “I only want fair trades. Fast ones.”', picks: [
    ['3 firewood for 2 cans', S => { add(S.stock, { wood: 3 }, -1); add(S.stock, { food: 2 }); return 'He is gone before you have carried it in.'; }, spend({ wood: 3 })],
    ['4 parts for pills', S => { add(S.stock, { scrap: 4 }, -1); add(S.stock, { pills: 1 }); return 'The box is dented, but the seal is whole.'; }, spend({ scrap: 4 })],
    ['Not today', () => 'He shrugs and leans into the rope.']] },
  { id: 'teo', day: 5, title: 'A boy on the step', text: 'Sixteen, maybe. No gloves. “I’m Teo. I can get in and out of anywhere and they never hear me. I just need somewhere to sleep.”', picks: [
    ['Let Teo in', S => { const p = person('teo'); p.hunger = 60; p.tired = 60; p.x = 1.5; S.people.push(p); cheer(S, 6); return 'Teo sleeps for eleven hours, still in his boots. One more mouth. Two more hands.'; }],
    ['We can’t feed another', S => { cheer(S, -12); return 'He nods as if he expected it. His footprints are gone by noon.'; }]] },
  { id: 'courier', day: 6, title: 'The courier', text: 'A soldier with a satchel and a sleeve soaked through. A bite. “The boat is real. Day fifteen, when the ice goes. I just need something for the fever.”', picks: [
    ['Give pills', S => { add(S.stock, { pills: 1 }, -1); add(S.stock, { gun: 1, shells: 4 }); cheer(S, 8); return '“Then you’ll need this more than I will.” The courier leaves you a shotgun and walks on toward the harbour.'; }, spend({ pills: 1 })],
    ['Let the courier rest here', S => { S.flags.restless = S.day; cheer(S, 3); add(S.stock, { shells: 2 }); return 'By evening the chair is empty and the front door is open. Something will have heard it.'; }],
    ['Send the courier on', S => { cheer(S, -6); return 'You hope the part about the boat was true.'; }]] },
  { id: 'thanks', day: 7, when: S => S.flags.fed, title: 'Someone left this', text: 'A basket on the step: firewood tied with ribbon, tea, and a drawing of your house with smoke coming out of the chimney.', picks: [
    ['Bring it in', S => { add(S.stock, { wood: 5, tea: 2 }); cheer(S, 12); return 'The drawing goes up on the wall.'; }]] },
  { id: 'lindholm', day: 5, when: S => S.flags.stole, title: 'The house on the hill', text: 'No smoke from the Lindholms’ chimney this morning. None yesterday either. The door is standing open.', picks: [
    ['Say nothing', S => { cheer(S, -16); return 'Everybody knows what is in your pantry, and where it came from.'; }]] },
  { id: 'alarm', day: 8, title: 'A car alarm', text: 'It has been screaming at the end of the street for an hour. They are coming out of every doorway toward it, right past your windows.', picks: [
    ['Go out and stop it', S => { const p = home(S).sort((a, b) => b.hp - a.hp)[0]; p.hp = clamp(p.hp - 18, 5); p.tired = clamp(p.tired + 20); S.flags.quiet = S.day; cheer(S, 4); return p.name + ' gets it done, and comes back with a torn coat and shaking hands. The street empties.'; }],
    ['Sit still and wait', S => { S.flags.restless = S.day; return 'The battery dies at dusk. They do not all leave.'; }]] },
  { id: 'sled2', day: 9, title: 'The sledge again', text: 'He is thinner. The pistol is gone. “Better prices today. I’d like to be home before dark.”', picks: [
    ['2 tea for 3 cans', S => { add(S.stock, { tea: 2 }, -1); add(S.stock, { food: 3 }); return 'He holds the tea to his face and breathes in.'; }, spend({ tea: 2 })],
    ['3 firewood for pills', S => { add(S.stock, { wood: 3 }, -1); add(S.stock, { pills: 1 }); return '“Keep it dry,” he says.'; }, spend({ wood: 3 })],
    ['Give him a hot meal', S => { add(S.stock, { meal: 1 }, -1); add(S.stock, { scrap: 4, cloth: 2 }); cheer(S, 8); return 'He eats standing up, then leaves half his load in your hall.'; }, spend({ meal: 1 })],
    ['Not today', () => 'You do not see him again.']] },
  { id: 'choir', day: 11, title: 'Singing', text: 'From the church, faint, in the middle of the day. People. They will need boards for the windows before tonight.', picks: [
    ['Send 4 firewood', S => { add(S.stock, { wood: 4 }, -1); S.flags.choir = 1; cheer(S, 14); return 'That night they sing again, louder.'; }, spend({ wood: 4 })],
    ['Just listen', S => { cheer(S, 4); return 'You leave the window open longer than you should.'; }]] },
  { id: 'ice', day: 13, title: 'The river', text: 'A sound like a door slamming, far away. Then another. The ice is starting to go.', picks: [
    ['Start packing', S => { cheer(S, 12); return 'Two more nights.'; }]] }];
function answer(S, i) { const e = EVENTS.find(q => q.id === S.event), c = e.picks[i]; if (c[2] && !c[2](S)) return null; const text = c[1](S); S.event = null; S.diary.push([S.day, text]); return text; }

// ---------- the night ----------
function dusk(S) { for (const p of S.people) { halt(S, p); p.path = []; p.y = p.f; } S.hour = 20; S.phase = 'dusk'; alive(S).forEach(p => { if (p.role === 'out') p.role = 'sleep'; }); S.ev.push({ t: 'dusk' }); }
const openPlaces = S => Object.keys(TOWN).filter(k => TOWN[k].from <= S.day);
const TOOLS = ['hatchet', 'crowbar', 'knife', 'gun', 'shells', 'lockpick', 'bandage'];
function leave(S) { // everybody to their places; returns true if someone is out in the town
  const out = alive(S).find(p => p.role === 'out'); if (!out) { dawn(S); return false; }
  const bag = {}; for (const k of TOOLS) if (S.kit[k] && S.stock[k]) { const n = k === 'shells' ? Math.min(6, S.stock[k]) : k === 'lockpick' ? Math.min(2, S.stock[k]) : 1; bag[k] = n; add(S.stock, { [k]: n }, -1); }
  const pl = S.town[S.place]; for (const d of pl.dead) Object.assign(d, { mode: 'idle', notice: 0, x: d.hp > 0 ? d.home : d.x, y: d.f, path: [] });
  S.trip = { who: out.id, bag, t: 0, limit: 300, x: -5, y: pl.g, f: pl.g, dir: 1, walk: 0, path: [], run: false, act: null, hidden: false, cool: 0, swing: 0, hurt: 0, stride: 0, searching: -1, took: 0 };
  S.phase = 'night'; look(S); return true;
}
const pockets = bag => Object.keys(bag).reduce((n, k) => n + Math.ceil(bag[k] / ITEMS[k][1]), 0);
const room = (pl, f, x) => { let n = 0; for (const w of pl.walls) if (w.f === f && w.x < x) n++; return f + ':' + n; };
const bounds = (pl, f, x) => { let [a, b] = RANGE(pl, f); for (const w of pl.walls) if (w.f === f) { if (w.x < x) a = Math.max(a, w.x); else b = Math.min(b, w.x); } return [a, b]; };
function inSight(pl, f, x) { // rooms you can see from here: this one, and through open doors
  const out = {}; out[room(pl, f, x)] = 1;
  for (const s of [-1, 1]) for (let q = x; ;) { const w = pl.walls.filter(o => o.f === f && (o.x - q) * s > 0).sort((a, b) => (a.x - b.x) * s)[0]; if (!w || w.door !== 'open') break; q = w.x + s * .01; out[room(pl, f, q)] = 1; }
  return out;
}
function look(S) { const t = S.trip, pl = S.town[S.place], v = inSight(pl, t.f, t.x); if (t.y === t.f) for (const k in v) pl.seen[k] = 1; t.view = v; }
function noise(S, r, f, x) { // how far a sound carries; floors and shut doors soften it
  const pl = S.town[S.place]; S.ev.push({ t: 'noise', r, f, x });
  for (const d of pl.dead) { if (d.hp <= 0 || d.mode === 'chase') continue; const far = Math.hypot(d.x - x, (d.f - f) * 3.6) + (d.f === f && blockAt(pl, f, d.x, x, 'dead') ? 2 : 0); if (far < r) { d.mode = 'seek'; d.path = route(pl, d, f, x, 'dead') || (d.f === f ? [{ f, x }] : []); d.t = 0; S.ev.push({ t: 'groan', f: d.f, x: d.x }); } }
}
/* orders while out: go f x, box i, door i, hide i, hit i, exit */
function act(S, o) {
  const t = S.trip, pl = S.town[S.place]; if (!t || t.dead) return ''; t.searching = -1; let f, x;
  if (o.k === 'go') { f = o.f; const [a, b] = RANGE(pl, f); x = clamp(o.x, a + .5, b - .4); }
  if (o.k === 'box') ({ f, x } = pl.boxes[o.i]);
  if (o.k === 'hide') ({ f, x } = pl.hides[o.i]);
  if (o.k === 'door') { const w = pl.walls[o.i]; f = w.f; const s = t.f === f ? Math.sign(t.x - w.x) || -1 : -1; x = w.x + s * .65; if (!route(pl, t, f, x)) x = w.x - s * .65; }
  if (o.k === 'exit') { f = pl.g; x = -5.6; }
  if (o.k === 'hit') { const d = pl.dead[o.i]; f = d.f; x = d.x - Math.sign(d.x - t.x) * .8; }
  t.hidden = false; const path = route(pl, t, f, x); if (!path) { t.act = null; return 'Blocked. Open or clear the way first.'; }
  t.path = path; t.act = Object.assign({ t: 0 }, o); return '';
}
const best = bag => Object.keys(WEAPON).filter(k => bag[k]).sort((a, b) => WEAPON[b] - WEAPON[a])[0];
function strike(S, d) {
  const t = S.trip, w = best(t.bag), c = CREW[t.who], sly = d.mode === 'idle' && d.notice < .6 && w; if (t.cool > 0) return; t.cool = w === 'knife' ? .6 : .8; t.swing = .3; t.dir = Math.sign(d.x - t.x) || t.dir;
  d.hp -= sly ? 200 : (w ? WEAPON[w] : 15) * (c.hit || 1); d.stag = .28; d.dir = -t.dir; if (d.mode !== 'chase') d.mode = 'chase'; noise(S, sly ? 1.5 : 4.5, t.f, t.x);
  S.ev.push({ t: 'hit', sly: !!sly }); if (d.hp <= 0) { d.fell = 0; S.ev.push({ t: 'fall' }); }
}
function shoot(S) {
  const t = S.trip, pl = S.town[S.place]; if (!t.bag.gun || !t.bag.shells || t.cool > 0 || t.hidden) return false; add(t.bag, { shells: 1 }, -1); t.cool = 1.1; t.swing = .3; t.path = []; t.act = null;
  const near = pl.dead.filter(d => d.hp > 0 && d.f === t.f && Math.abs(d.x - t.x) < 8 && !blockAt(pl, t.f, t.x, d.x, 'dead')).sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x))[0];
  if (near) { t.dir = Math.sign(near.x - t.x) || 1; near.hp -= Math.abs(near.x - t.x) < 5 ? 120 : 60; near.stag = .8; if (near.hp <= 0) near.fell = 0; }
  S.ev.push({ t: 'shot' }); noise(S, 26, t.f, t.x); return true;
}
function take(S, i, k) { // one item from a searched box into the bag
  const t = S.trip, b = S.town[S.place].boxes[i]; if (!b.loot[k]) return false; const bag = Object.assign({}, t.bag); add(bag, { [k]: 1 });
  if (pockets(bag) > CREW[t.who].pocket) return false; t.bag = bag; add(b.loot, { [k]: 1 }, -1); if (b.theirs) { S.flags.stole = 1; t.stole = (t.stole || 0) + 1; } S.ev.push({ t: 'take' }); return true;
}
function putBack(S, k, i) { const t = S.trip, b = S.town[S.place].boxes[i]; if (!t.bag[k]) return; add(t.bag, { [k]: 1 }, -1); add(b.loot, { [k]: 1 }); }

function stepNight(S, dt) {
  const t = S.trip, pl = S.town[S.place], me = S.people.find(p => p.id === t.who), c = CREW[t.who], hush = c.hush || 1;
  t.t += dt; t.cool -= dt; t.swing -= dt; t.hurt -= dt;
  if (t.dead) { t.dead += dt; if (t.dead > 3) { fellOutside(S, me); } return; }
  if (t.t > t.limit) { say(S, 'Dawn. ' + me.name + ' has to run for it.'); me.hp = clamp(me.hp - 15, 5); return back(S); }
  // walking
  const running = t.run && me.tired < 95, v = (running ? 3.1 * (c.run || 1) : 1.6) * (me.hp < 35 ? .75 : 1), wasX = t.walk;
  if (t.act && t.act.k === 'hit') { const d = pl.dead[t.act.i]; if (d.hp <= 0) { t.act = null; t.path = []; } else if (d.f === t.f && t.y === t.f && Math.abs(d.x - t.x) < 1.05) { t.path = []; strike(S, d); t.act = null; } else if (d.f === t.f && t.y === t.f) t.path = [{ f: d.f, x: d.x - Math.sign(d.x - t.x) * .8 }]; }
  const there = advance(pl, t, dt, v, w => { S.ev.push({ t: 'door' }); noise(S, running ? 6 : 2 * hush, w.f, w.x); });
  t.stride += t.walk - wasX; if (t.stride > (running ? 1.2 : .8)) { t.stride = 0; S.ev.push({ t: 'step', run: running }); if (running) { me.tired = clamp(me.tired + .25); noise(S, 7.5 * hush, t.f, t.x); } }
  if (there && t.act) {
    const a = t.act; a.t += dt;
    if (a.k === 'go') t.act = null;
    else if (a.k === 'exit') return back(S);
    else if (a.k === 'hide') { t.hidden = true; t.act = null; t.path = []; }
    else if (a.k === 'box') { const b = pl.boxes[a.i]; if (!b.open && a.t < 2.2) { if (!a.n) { a.n = 1; S.ev.push({ t: 'rummage' }); noise(S, 2.6 * hush, t.f, t.x); } } else { b.open = true; t.searching = a.i; t.act = null; S.ev.push({ t: 'open', i: a.i }); } }
    else if (a.k === 'door') {
      const w = pl.walls[a.i]; if (Math.abs(w.x - t.x) > .1) t.dir = Math.sign(w.x - t.x);
      if (w.door === 'open' || w.door === 'shut') { w.door = w.door === 'open' ? 'shut' : 'open'; w.hp = 5; t.act = null; S.ev.push({ t: 'door' }); noise(S, 1.8 * hush, w.f, w.x); }
      else {
        const how = w.door === 'rubble' ? 'dig' : t.bag.lockpick ? 'pick' : t.bag.crowbar ? 'pry' : 'kick', need = { dig: 7, pick: 2.5, pry: 2.2, kick: 5 }[how]; a.need = need; a.how = how;
        if ((a.n || 0) < Math.floor(a.t / (how === 'pick' ? 1 : .95)) + 1) { a.n = (a.n || 0) + 1; S.ev.push({ t: how }); noise(S, { dig: 3.5, pick: 1, pry: 7, kick: 9.5 }[how], w.f, w.x); }
        if (a.t >= need) { if (how === 'pick') add(t.bag, { lockpick: 1 }, -1); w.door = 'open'; t.act = null; S.ev.push({ t: 'door' }); }
      }
    }
  }
  // the dead
  const fast = pace(temp(S));
  for (const d of pl.dead) {
    if (d.hp <= 0) { d.fell = (d.fell || 0) + dt; continue; }
    d.t += dt; d.stag -= dt; if (d.stag > 0) continue; // struck: it reels, but keeps hold of what it was doing
    const dx = t.x - d.x, far = Math.abs(dx), same = d.f === t.f && d.y === d.f && t.y === t.f, clear = same && !blockAt(pl, d.f, d.x, t.x, 'dead');
    const sees = clear && !t.hidden && far < 6.5 && (far < 1 || Math.sign(dx) === d.dir || d.mode === 'chase');
    if (sees) d.notice += dt * (running ? 3 : there ? .8 : 1.3) * hush * (1.35 - far / 6.5) * (far < 2 ? 2 : 1); else d.notice = Math.max(0, d.notice - dt * .4);
    if (sees && d.notice >= 1 && d.mode !== 'chase') { d.mode = 'chase'; S.ev.push({ t: 'seen', f: d.f, x: d.x }); }
    if (d.mode === 'chase') {
      if (t.hidden && !d.saw) { d.mode = 'seek'; d.path = []; d.t = 0; d.notice = 0; continue; }
      if (clear && !t.hidden) d.lost = 0; else d.lost = (d.lost || 0) + dt; d.saw = t.hidden && d.lost < .25;
      if (d.lost > 6) { d.mode = 'seek'; d.path = []; d.t = 0; d.notice = 0; continue; }
      if (same && far < .85 && clear) { d.dir = Math.sign(dx) || d.dir; d.reach = (d.reach || 0) + dt; if (d.reach > .5) { d.reach = -.55; bite(S, me); if (t.dead) return; } continue; } d.reach = Math.min(d.reach || 0, .2);
      d.think = (d.think || 0) - dt; if (d.think <= 0) { d.think = .4; d.path = route(pl, d, t.f, t.x, 'dead') || (d.f === t.f ? [{ f: t.f, x: t.x }] : d.path); }
      walkDead(S, pl, d, dt, fast);
    } else if (d.mode === 'seek') { if (!d.path || !d.path.length || walkDead(S, pl, d, dt, fast * .7)) { if (d.t > 5) { d.mode = 'idle'; d.home = d.f === d.y ? d.x : d.home; d.t = 0; } else if (Math.floor(d.t) % 2 && !d.turned) { d.dir *= -1; d.turned = 1; } if (Math.floor(d.t) % 2 === 0) d.turned = 0; } }
    else if (d.t > 3.5) { // drifting about
      if (!d.path || !d.path.length) { const [a, b] = bounds(pl, d.f, d.x); d.path = [{ f: d.f, x: clamp(d.home + (rnd(S) - .5) * 6, Math.max(.6, a + .6), b - .6) }]; }
      if (advance(pl, d, dt, .4)) d.t = -rnd(S) * 3;
    }
  }
  if (pl.dead.some(d => d.hp > 0 && d.mode === 'chase')) t.alarm = 1; else t.alarm = Math.max(0, (t.alarm || 0) - dt);
  look(S);
}
function walkDead(S, pl, d, dt, v) { // a shut door holds them, for a while
  const p = d.path && d.path[0]; if (p && d.y === d.f && p.f === d.f) { const w = blockAt(pl, d.f, d.x, p.x, 'dead'); if (w && Math.abs(w.x - d.x) < .7) { d.dir = Math.sign(w.x - d.x); if (w.door !== 'shut') { d.path = []; return true; } w.hp -= dt; d.bang = (d.bang || 0) - dt; if (d.bang <= 0) { d.bang = .9; S.ev.push({ t: 'bang', f: d.f, x: d.x }); } if (w.hp <= 0) { w.door = 'open'; S.ev.push({ t: 'crash' }); } return false; } }
  return advance(pl, d, dt, v);
}
function bite(S, me) {
  const t = S.trip; me.hp -= 12 + rnd(S) * 8; t.hurt = .5; t.hidden = false; if (t.act && t.act.k !== 'hit') t.act = null; t.searching = -1; S.ev.push({ t: 'hurt' });
  if (rnd(S) < .22 && !me.bite) { me.bite = 30; say(S, me.name + ' has been bitten'); }
  if (me.hp <= 0) { t.dead = .01; me.hp = 0; S.ev.push({ t: 'died' }); }
}
function fellOutside(S, me) { const t = S.trip, pl = S.town[S.place]; me.gone = 'was lost at ' + (TOWN[S.place].name) + ', night ' + S.day; pl.boxes.push({ f: t.f, x: clamp(t.x, .8, pl.w - .8), look: 'pack', loot: t.bag, theirs: false, open: false }); S.trip = null; alive(S).forEach(p => { p.mood = clamp(p.mood - 28); }); dawn(S, [me.name + ' did not come home.']); }
function back(S) {
  const t = S.trip, me = S.people.find(p => p.id === t.who), lines = [Object.keys(t.bag).length ? me.name + ' came back with ' + list(t.bag) + '.' : me.name + ' came back with nothing.']; add(S.stock, t.bag);
  if (t.stole) { cheer(S, -Math.min(20, 6 + t.stole)); me.mood = clamp(me.mood - 8); lines.push('Nobody asks where it came from. Everybody knows.'); }
  me.tired = clamp(me.tired + 30); me.out = S.day; S.trip = null; dawn(S, lines);
}

// ---------- morning ----------
function dawn(S, lines = []) {
  const out = lines.slice(), b = S.built, t = temp(S), crew = alive(S); let beds = (b.bed ? 1 : 0) + (b.bed2 ? 1 : 0);
  // the dead at the door
  const guards = crew.filter(p => p.role === 'guard'), press = S.day * 2.1 + S.noise * 1.5 + (t > -4 ? 6 : t <= -11 ? -5 : 0) + (S.flags.restless === S.day ? 8 : 0) - (S.flags.quiet === S.day ? 8 : 0);
  if (S.day > 1 && rnd(S) < .3 + press / 60) {
    const armed = ['gun', 'hatchet', 'crowbar', 'knife'].filter(k => S.stock[k]).length, hold = (b.boards || 0) * 6 + guards.reduce((n, p, i) => n + 6 + (i < armed ? 4 : 0), 0), gap = press + rnd(S) * 8 - hold;
    if (gap <= 0) { out.push(guards.length ? guards.map(p => p.name).join(' and ') + ' kept the dead outside.' : 'They clawed at the boards until morning. The boards held.'); }
    else {
      const who = guards[0] || crew[Math.floor(rnd(S) * crew.length)]; if (who) { who.hp = clamp(who.hp - 10 - gap * 1.6, 3); out.push('The dead got in. ' + who.name + ' was hurt driving them out.'); if (rnd(S) < .1 + gap / 70 && !who.bite) { who.bite = 30; out.push(who.name + ' has been bitten. Without pills, it will not stop.'); } }
      if (b.boards && gap > 5) { b.boards--; out.push('Part of the barricade is broken.'); } cheer(S, -8);
    }
    S.ev.push({ t: 'raid' });
  }
  // cold
  let warm = t + 9 + (b.boards || 0); if (b.heater) { if (S.stock.wood || S.stock.book) { burn(S); warm += 9; if (t <= -9 && (S.stock.wood || S.stock.book)) { burn(S); warm += 7; } } else out.push('Nothing left to burn. The heater went out.'); }
  for (const p of crew) {
    const bed = p.role === 'sleep' && p.out !== S.day && beds > 0; if (bed) beds--;
    if (p.role === 'sleep' && p.out !== S.day) p.tired = clamp(p.tired - (bed ? 70 : 45)); else if (p.role === 'guard') p.tired = clamp(p.tired + 18);
    p.hunger = clamp(p.hunger + 21); if (warm < 3) p.sick = clamp(p.sick + (3 - warm) * 1.5 + 3); else p.sick = clamp(p.sick - 5);
    if (p.hunger >= 90) { p.hp = clamp(p.hp - 22); p.mood = clamp(p.mood - 10); } else if (p.hunger > 60) p.mood = clamp(p.mood - 5); else p.hp = clamp(p.hp + 2);
    if (p.sick > 70) { p.hp = clamp(p.hp - 20); p.mood = clamp(p.mood - 6); } if (p.tired > 85) p.mood = clamp(p.mood - 5);
    p.mood = clamp(p.mood - 5 + (b.chair ? 1.5 : 0) + (warm > 6 ? 1.5 : 0)); if (p.bite) p.bite = clamp(p.bite + 24); if (p.mood <= 5) p.low = (p.low || 0) + 1; else p.low = 0;
    const end = p.bite >= 100 ? 'walked out into the snow before the fever finished, day ' + (S.day + 1) : p.hp <= 0 ? (p.sick > 70 ? 'died of the cold sickness' : p.hunger >= 90 ? 'starved' : 'died of wounds') + ', day ' + (S.day + 1) : p.low >= 3 ? 'left one night without a word, day ' + (S.day + 1) : '';
    if (end) { p.gone = end; out.push(p.name + ' ' + end.split(', day')[0] + '.'); alive(S).forEach(q => { q.mood = clamp(q.mood - 24); }); } else if (p.bite) out.push(p.name + '’s bite is spreading. ' + p.name + ' needs pills.');
  }
  if (b.bucket) { add(S.stock, { water: 2 }); } if (b.trap && rnd(S) < .55) { add(S.stock, { food: 1 }); out.push('Something in the trap. It counts as food.'); }
  S.noise = 0; S.day++; S.hour = 8; S.phase = 'day'; for (const p of alive(S)) { p.role = 'sleep'; p.task = null; p.path = []; p.y = p.f; }
  if (!alive(S).length) { S.phase = 'end'; S.won = false; } else if (S.day > LAST) { S.phase = 'end'; S.won = true; S.day = LAST; }
  if (!out.length) out.push('A quiet night.'); S.report = out; out.forEach(l => S.diary.push([S.day, l])); S.ev.push({ t: 'dawn' });
}
function step(S, dt) { if (S.phase === 'day') stepDay(S, dt); else if (S.phase === 'night') stepNight(S, dt); const e = S.ev; S.ev = []; return e; }

root.Thaw = { LAST, HOUR, ITEMS, WEAPON, CREW, TOWN, BUILD, CRAFT, BENCH, EVENTS, TOOLS, create, step, order, goTo, halt, give, jobInfo, answer, dusk, leave, act, shoot, take, putBack, openPlaces, pockets, room, bounds, inSight, route, alive, home, temp, weather, pace, has, best, list, blockAt, RANGE };
if (typeof module !== 'undefined') module.exports = root.Thaw;
})(typeof window !== 'undefined' ? window : globalThis);
