// Draws every person once, in every pose of a fight, from eight sides, and packs them. ?who=raider&part=0&of=4
// The poses come from the study itself (poseOf), so the game moves as the study did.
{
const LOOK = id => {
  const own = (seed, o, x) => ({ ...someone(seed, o).look, gown: 0, coif: undefined, cap: undefined, hood: undefined, torn: .4, ...x });
  return { wystan: () => CAST.hero.look, garrick: () => CAST.smith.look, hild: () => own(311, { woman: true, age: 26 }, { tunic: [92, 112, 76], hood: [96, 112, 84], long: 1, hair: [150, 96, 52], apron: undefined, hose: [84, 76, 70], tall: 1 }),
    tam: () => own(322, { woman: false, age: 19 }, { tunic: [170, 134, 70], hair: [46, 36, 32], beard: undefined, big: .97, wraps: [128, 116, 96] }), marta: () => own(333, { woman: true, age: 31 }, { tunic: [134, 62, 58], hair: [66, 40, 32], long: 1, apron: undefined, hem: .24, hose: [80, 70, 66], tall: 1, coat: [186, 172, 144], body: 'quilt', big: .97 }),
    oswin: () => ({ ...CAST.shield.look, tunic: [110, 104, 98], coat: [132, 142, 156], hair: [176, 172, 164], beard: [186, 180, 170, 1], mark: undefined }), bram: () => own(355, { woman: false, age: 35 }, { tunic: [74, 104, 104], hair: [140, 78, 40], beard: [150, 82, 42, 1.4], big: 1.05, wide: 1.1, fat: 1.08, coif: [186, 176, 150] }),
    joss: () => own(366, { woman: false, age: 18 }, { tunic: [126, 134, 86], hair: [178, 140, 88], beard: undefined, big: .95, cap: [128, 62, 46], wraps: [120, 108, 90] }), edda: () => own(377, { woman: true, age: 40 }, { tunic: [98, 92, 122], hood: [170, 156, 130], apron: undefined, hem: .24, tall: 1, hose: [78, 70, 66], big: 1.0 }),
    corin: () => ({ ...CAST.pike.look, tunic: [86, 104, 142], hair: [58, 42, 34], beard: undefined }), sib: () => own(399, { woman: true, age: 23 }, { tunic: [178, 118, 74], hair: [196, 150, 84], long: 1, apron: undefined, tall: 1, hose: [92, 82, 74], big: .95 }),
    dunstan: () => own(410, { woman: false, age: 47 }, { tunic: [122, 100, 72], bald: 1, hair: [92, 78, 66], beard: [104, 88, 74, 1.8], fat: 1.16, big: 1, wraps: [104, 94, 80] }), rafe: () => ({ ...CAST.raider.look, wrap: undefined, hood: undefined, coif: [170, 158, 134], hair: [52, 40, 34], beard: [56, 42, 34], torn: .5, tunic: [120, 92, 70] }),
    nell: () => own(432, { woman: true, age: 36 }, { tunic: [78, 84, 74], hood: [68, 74, 66], hair: [58, 44, 38], apron: undefined, tall: 1, hose: [70, 64, 60], cloak: [74, 70, 60], big: .98 }),
    raider: () => ({ ...CAST.raider.look, tunic: [120, 88, 66], hood: [96, 66, 54] }), spearman: () => ({ ...CAST.raider.look, tunic: [104, 98, 84], hood: undefined, kettle: [116, 116, 122], hair: [50, 40, 36], body: 'quilt', wrap: [176, 164, 142] }), doorman: () => ({ ...CAST.doorman.look, tunic: [112, 92, 74] }), bowman: () => ({ ...CAST.torcher.look, tunic: [112, 84, 92], hood: [84, 62, 74] }), reaver: () => ({ ...CAST.reaver.look, cloak: undefined, coat: [92, 78, 70], beard: [70, 50, 40, 1], big: 1.08 }), captain: () => ({ ...CAST.reaver.look, coat: [128, 32, 32], cloak: [150, 38, 34], big: 1.16 }),
    footman: () => ({ ...CAST.shield.look, tunic: [96, 90, 84], coat: [176, 128, 52], hair: [70, 54, 42], beard: undefined, coif: undefined, mailcoif: 1, kettle: [128, 130, 138], mark: undefined, hose: [70, 62, 60] }),
    archer: () => ({ ...CAST.pike.look, tunic: [168, 122, 54], body: 'quilt', hair: [96, 70, 46], beard: undefined, kettle: [118, 120, 128], hose: [72, 64, 62], purse: [80, 58, 42] }),
    knight: () => ({ ...CAST.reaver.look, tunic: [84, 80, 84], coat: [186, 134, 50], cloak: undefined, beard: undefined, helm: [150, 152, 160], big: 1.06, wide: 1.08, fat: 1.06 }),
    marshal: () => ({ ...CAST.reaver.look, tunic: [70, 66, 72], coat: [38, 34, 40], cloak: [190, 138, 48], beard: [168, 162, 156, 1.2], hair: [160, 154, 150], helm: [172, 174, 182], big: 1.15 }) }[id]();
};
const KIT = id => { const p = FOLK.find(q => q.id === id) || RAIDERS[id]; return { held: p.held, shield: p.shield || null, col: { reaver: [96, 84, 76], captain: [128, 40, 36], footman: [170, 124, 52], knight: [44, 40, 46], marshal: [186, 136, 50], doorman: [140, 108, 78], marta: [150, 116, 82], oswin: [104, 116, 136], bram: [92, 116, 108], rafe: [128, 98, 72] }[id] }; };
// name of the frame -> a fighter in that moment, or a day pose
function moments(id) {
  const k = KIT(id), W = ARMS[k.held], out = [], town = FOLK.some(p => p.id === id), add = (n, f, clockAt = 0) => out.push([n, () => { clock = clockAt; const [p, g] = poseOf({ id: 0, kind: undefined, who: 1, held: k.held, shield: k.shield, stam: 1, leg: 1, arm: 1, vx: 0, vy: 0, moved: 0, step: 0, face: 0, chase: 0, state: 'fight', a: null, ...f }); g.shieldCol = k.col; return [p, g]; }]);
  add('g0', {}); add('g1', { moved: 1.2, vy: 1.2, step: 0 }); add('g2', { moved: 1.2, vy: 1.2, step: .25 }); add('g3', { moved: 1.2, vy: 1.2, step: .5 }); add('g4', { moved: 1.2, vy: 1.2, step: .75 });
  for (let i = 0; i < 6; i++) add('r' + i, { chase: 1, moved: 3.5, vy: 3.5, step: i / 6 }); for (let i = 0; i < 6; i++) add('f' + i, { state: 'flee', ran: 1, moved: 3.5, vy: 3.5, step: i / 6 });
  const hit = (n, ph, t, w = W, x = {}) => add(n, { a: { w, phase: ph, t: t * (w[ph] || w.wind), wind: w.wind, hit: w.hit, back: w.back, n: w.move, ...x } });
  hit('w0', 'wind', .35); hit('w1', 'wind', .7); hit('w2', 'wind', 1); hit('h0', 'hit', .3); hit('h1', 'hit', .65); hit('h2', 'hit', 1); hit('b0', 'back', .35); hit('b1', 'back', .75);
  hit('p0', 'wind', 1, PUSH); hit('p1', 'hit', 1, PUSH);
  for (const n of ['hurt', 'back', 'side', k.shield ? 'block' : 'parry']) add(n, { a: { n, t: .15, T: .4, q: 1 } }); add('tired', { rest: 1, stam: .2 }); add('y0', { state: 'yield', kneel: .5 }); add('y1', { state: 'yield', kneel: 1 });
  [.18, .4, .62, 1].forEach((u, i) => { add('d' + i, { state: 'dead', a: { back: 0, t: u * 1.05 } }); add('t' + i, { state: 'dead', a: { back: 1, t: u * 1.05 } }); });
  add('c0', { done: 2 }, 0); add('c1', { done: 2 }, .35);
  if (id === 'wystan' || id === 'captain' || id === 'marshal') { hit('l0', 'wind', 1, LEAP, { w: LEAP }); hit('l1', 'hit', .4, LEAP); hit('l2', 'hit', .85, LEAP); add('k0', { a: { n: 'awaken', t: .6 } }); add('k1', { a: { n: 'awaken', t: 1.2 } }); add('k2', { a: { n: 'charge', t: .4 } }); add('dash', { a: { n: 'dash', t: .1, T: .2 } }); }
  if (town) { const day = (n, p, g = {}, dirs) => out.push([n, () => [full(p), g], dirs]); day('i', DO.idle(0)); for (let i = 0; i < 8; i++) day('m' + i, DO.walk(i / 8)); const some = [1, 6]; [0, .34, .5, .8].forEach((t, i) => { day('s' + i, DO.hoe(t), { held: 'hoe', two: 1 }, some); day('x' + i, DO.chop(t), { held: 'axe' }, some); day('n' + i, DO.hammer(t), { held: 'hammer' }, some); }); day('z', DO.sit(0), {}, some); }
  return out;
}
const Q1 = new URLSearchParams(location.search), who = Q1.get('who'), part = +Q1.get('part') || 0, of = +Q1.get('of') || 1, L = LOOK(who), list = [];
for (const [n, f, dirs] of moments(who)) for (const d of dirs || [0, 1, 2, 3, 4, 5, 6, 7]) list.push([n, f, d]);
const res = [], hold = document.createElement('canvas'), W0 = 2048; let x = 0, y = 0, rowH = 0; hold.width = W0; hold.height = 2600; const hx = hold.getContext('2d');
list.forEach(([n, f, d], i) => { if (i % of !== part) return; const [p, g] = f(), b = person(L, p, d * 45, { ...g, marks: 1 }); let x0 = 999, y0 = 999, x1 = -1, y1 = -1; for (let j = 0; j < b.h; j++) for (let k = 0; k < b.w; k++) if (b.px[j * b.w + k] >>> 24) { x0 = Math.min(x0, k); x1 = Math.max(x1, k); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, c = document.createElement('canvas'); c.width = b.w; c.height = b.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(b.px.buffer.slice(0)), b.w, b.h), 0, 0); if (x + w > W0) { x = 0; y += rowH + 1; rowH = 0; } hx.drawImage(c, x0, y0, w, h, x, y, w, h); const r = v => Math.round(v);
  res.push([n + '_' + d, x, y, w, h, b.ax - x0, b.ay - y0, b.blade ? [...b.blade[0], ...b.blade[1]].map(r) : 0, b.marks.map(m => [r(m[0]), r(m[1]), m[2]])]); x += w + 1; rowH = Math.max(rowH, h); });
const cut = document.createElement('canvas'); cut.width = W0; cut.height = y + rowH + 1; cut.getContext('2d').drawImage(hold, 0, 0); window.meta = res; window.out = { [who + '.' + part]: cut.toDataURL() };
}
