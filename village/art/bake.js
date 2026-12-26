// Draws every person once, in every pose of a fight, from eight sides, and packs them. ?who=raider&part=0&of=4
// The poses come from the study itself (poseOf), so the game moves as the study did.
{
// 'wystan-sword': the same person with another weapon; only the fight, the days come from the first set.
const KIT = id => { const [who, arm] = id.split('-'), p = FOLK.find(q => q.id === who) || BODIES[who] || RAIDERS[who]; return { held: arm || p.held, shield: arm && arm !== 'sword' ? null : p.shield || null, col: { heir_m1: [70, 92, 132], heir_w2: [122, 56, 60], levy_spear: [74, 96, 134], reaver: [96, 84, 76], captain: [128, 40, 36], footman: [170, 124, 52], knight: [44, 40, 46], marshal: [186, 136, 50], doorman: [140, 108, 78], marta: [150, 116, 82], oswin: [104, 116, 136], bram: [92, 116, 108], rafe: [128, 98, 72] }[who] }; };
// name of the frame -> a fighter in that moment, or a day pose
const RIDERS = ['wystan', 'wystan-sword', 'wystan-axe', 'wystan-spear', 'wystan-bow', ...['heir_m1', 'heir_m2', 'heir_w1', 'heir_w2'].flatMap(k => [k, k + '-sword']), 'raider', 'reaver', 'spearman', 'bowman', 'doorman', 'captain', 'footman', 'archer', 'knight', 'marshal', 'levy_spear'];
function moments(id) {
  if (id === 'ride') { const L = [['horse.i', d => horsePic('stand', 0, d)], ['horse.e', d => horsePic('eat', 0, d)]]; for (const g of ['walk', 'trot', 'gallop']) for (let i = 0; i < 8; i++) L.push([`horse.${g[0]}${i}`, d => horsePic(g, i / 8, d)]); for (const w of RIDERS) for (const n of [0, 1, 2]) L.push([`${w}.j${n}`, d => riderPic(LOOK(w.split('-')[0]), KIT(w), n, d)]); return L.map(([n, f]) => [n, () => f]); }
  const k = KIT(id), W = ARMS[k.held], out = [], arm = id.includes('-'), child = !!BODIES[id]?.child, town = !arm && (FOLK.some(p => p.id === id) || !!BODIES[id]), add = (n, f, clockAt = 0) => out.push([n, () => { clock = clockAt; const [p, g] = poseOf({ id: 0, kind: undefined, who: 1, held: k.held, shield: k.shield, stam: 1, leg: 1, arm: 1, vx: 0, vy: 0, moved: 0, step: 0, face: 0, chase: 0, state: 'fight', a: null, ...f }); g.shieldCol = k.col; return [p, g]; }]);
  if (!child) {
  add('g0', {}); for (let i = 0; i < Moves.WALK; i++) add('g' + (i + 1), { moved: 1.2, vy: 1.2, step: (i + .5) / Moves.WALK }); [1, -1].forEach((k, i) => add('e' + i, { stam: .05 }, k * Math.PI / 2 / (2.2 + .95 * 4)));
  for (let i = 0; i < Moves.RUN; i++) { const o = { moved: 3.5, vy: 3.5, step: (i + .5) / Moves.RUN }; add('r' + i, { chase: 1, ...o }); add('f' + i, { state: 'flee', ran: 1, ...o }); }
  const hit = (n, ph, t, w = W, x = {}) => add(n, { a: { w, phase: ph, t: t * (w[ph] || w.wind), wind: w.wind, hit: w.hit, back: w.back, n: w.move, ...x } });
  for (const [L, ph, x] of [[Moves.WIND, 'wind'], [Moves.HIT, 'hit'], [Moves.BACK, 'back'], [W.move === 'shoot' ? [] : Moves.STOP, 'back', { stop: 1 }]]) for (const [n, u] of L) hit(n, ph, u, W, x);
  hit('p0', 'wind', 1, PUSH); hit('p1', 'hit', 1, PUSH); hit('p2', 'back', .5, PUSH);
  for (const n of ['hurt', 'back', 'side', k.shield ? 'block' : 'parry']) { add(n, { a: { n, t: .15, T: .4, q: 1 } }); add(n + 'h', { a: { n, t: .15, T: .4, q: 1, e: Moves.HALF } }); } add('tired', { rest: 1, stam: .2 }); add('yh', { state: 'yield', kneel: .3 }); add('y0', { state: 'yield', kneel: .55 }); add('y1', { state: 'yield', kneel: 1 });
  Moves.FALL.forEach((u, i) => { add('d' + i, { state: 'dead', a: { back: 0, t: u * 1.05 } }); add('t' + i, { state: 'dead', a: { back: 1, t: u * 1.05 } }); });
  add('c0', { done: 2 }, 0); add('c1', { done: 2 }, .35);
  if (id.startsWith('wystan') || id.startsWith('heir') || id === 'captain' || id === 'marshal' || id === 'orclord') { hit('lh', 'wind', .3, LEAP); hit('l0', 'wind', 1, LEAP); hit('l1', 'hit', .4, LEAP); hit('l2', 'hit', .76, LEAP); hit('l3', 'hit', 1, LEAP); add('k0', { a: { n: 'awaken', t: .6 } }); add('k1', { a: { n: 'awaken', t: 1.2 } }); add('k2', { a: { n: 'charge', t: .4 } }); add('dash', { a: { n: 'dash', t: .1, T: .2 } }); }
  }
  if (child) { const day = (n, p, dirs) => out.push([n, () => [full(p), {}], dirs]); day('i', DO.idle(0)); for (let i = 0; i < 8; i++) day('m' + i, DO.walk(i / 8, { stride: 1.2, arms: 1.35 })); day('z', DO.sit(0), [1, 6]); }
  else if (town) { const day = (n, p, g = {}, dirs) => out.push([n, () => [full(p), g], dirs]); day('i', DO.idle(0)); for (let i = 0; i < 8; i++) day('m' + i, DO.walk(i / 8)); const some = [1, 6]; [0, .34, .5, .8].forEach((t, i) => { day('s' + i, DO.hoe(t), { held: 'hoe', two: 1 }, some); day('x' + i, DO.chop(t), { held: 'axe' }, some); day('n' + i, DO.hammer(t), { held: 'hammer' }, some); }); day('z', DO.sit(0), {}, some); }
  return out;
}
const Q1 = new URLSearchParams(location.search), who = Q1.get('who'), part = +Q1.get('part') || 0, of = +Q1.get('of') || 1, L = who !== 'ride' && LOOK(who.split('-')[0]), list = []; if (who === 'troll') roomy();
for (const [n, f, dirs] of moments(who)) for (const d of dirs || [0, 1, 2, 3, 4, 5, 6, 7]) list.push([n, f, d]);
const res = [], hold = document.createElement('canvas'), W0 = 2048; let x = 0, y = 0, rowH = 0; hold.width = W0; hold.height = who === 'troll' ? 7000 : 2600; const hx = hold.getContext('2d');
list.forEach(([n, f, d], i) => { if (i % of !== part) return; const q = f(), b = typeof q === 'function' ? q(d * 45) : person(L, q[0], d * 45, { ...q[1], marks: 1 }); let x0 = 999, y0 = 999, x1 = -1, y1 = -1; for (let j = 0; j < b.h; j++) for (let k = 0; k < b.w; k++) if (b.px[j * b.w + k] >>> 24) { x0 = Math.min(x0, k); x1 = Math.max(x1, k); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, c = document.createElement('canvas'); c.width = b.w; c.height = b.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(b.px.buffer.slice(0)), b.w, b.h), 0, 0); if (x + w > W0) { x = 0; y += rowH + 1; rowH = 0; } hx.drawImage(c, x0, y0, w, h, x, y, w, h); const r = v => Math.round(v);
  res.push([n + '_' + d, x, y, w, h, b.ax - x0, b.ay - y0, b.blade ? [...b.blade[0], ...b.blade[1]].map(r) : 0, b.marks.map(m => [r(m[0]), r(m[1]), m[2]])]); x += w + 1; rowH = Math.max(rowH, h); });
const cut = document.createElement('canvas'); cut.width = W0; cut.height = y + rowH + 1; cut.getContext('2d').drawImage(hold, 0, 0); window.meta = res; window.out = { [who + '.' + part]: cut.toDataURL() };
}
