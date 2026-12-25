// Screens, buttons and the clock. The rules are in body.js, cave.js and world.js.
(function () {
  'use strict';
  const { Body, Cave, World, Draw, Sound, Lore } = window;
  const $ = id => document.getElementById(id), STEP = 1 / 60;

  const GEAR = [
    ['bandage', 'Spare bandages', 4, 'Start with 2 more bandages'],
    ['splint', 'Spare splint', 5, 'Start with 1 more splint'],
    ['helmet', 'Tin helmet', 8, 'Halves harm to your head'],
    ['map', 'Relic compass', 8, 'Points to the nearest relic'],
    ['flask', 'Big lamp', 10, 'Holds 40% more oil'],
    ['gloves', 'Grip gloves', 12, 'Climb a quarter faster'],
    ['coat', 'Thick coat', 14, 'Cold bites much less'],
    ['satchel', 'Huge satchel', 18, 'Carry 6 relics, not 4'],
  ];
  const fresh = () => ({ coins: 0, book: [], pages: [], giants: [], home: 0, gear: {}, best: 0, trips: 0, won: false, seen: {}, muted: false, skills: { climb: 0, tough: 0, heal: 0 } });
  let save = fresh();
  try { save = Object.assign(fresh(), JSON.parse(localStorage.getItem('lampfall') || '{}')); if (save.stamps !== undefined) { save.coins += save.stamps; delete save.stamps; if (save.won) save.home = Cave.STOREYS; } } catch (e) { /* starts new */ }
  const store = () => { try { localStorage.setItem('lampfall', JSON.stringify(save)); } catch (e) { /* storage blocked: this visit only */ } };

  let jolt = 0, w, mode = 'title', time = 0, acc = 0, last = 0, part = 'legL', treating = false, tab = 'heal', worldName = '', worldOpt = {}, table = null, sure = null, endWait = 0, lookT = 0, wasOil = 100;
  const keys = {}, tap = {}, stick = { id: null, x: 0, y: 0, mx: 0, my: 0 };
  let jumpHeld = false, touch = matchMedia('(pointer: coarse)').matches;

  // ---- Body map ----
  // Drawn facing you, so the left arm is on the right of the picture.
  // Arms out, like a chart on a wall. Only the right half is written down; the left is its mirror.
  const HALF = { upArm: '78,66 78,80 70,81 56,79 52,74 54,68 66,64', foreArm: '50,68 52,74 50,80 38,81 28,79 27,69 38,67', hand: '25,66 25,80 18,84 9,83 3,78 4,73 1,69 5,66 10,68 12,61 17,62 20,66', thigh: '82,115 90,121 99,122 99,132 93,143 78,143 73,134 75,122', shin: '76,146 92,146 92,156 89,163 78,163 74,154', foot: '79,166 89,166 90,173 88,179 72,180 71,175 76,171' };
  const SHAPES = { head: '80,22 83,9 91,2 100,0 109,2 117,9 120,22 122,27 120,34 118,36 115,48 107,56 93,56 85,48 82,36 80,34 78,27', chest: '88,60 112,60 120,68 121,80 114,92 86,92 79,80 80,68', belly: '87,94 113,94 118,101 118,112 112,119 88,119 82,112 82,101' };
  const AT = { head: [100, 30], chest: [100, 76], belly: [100, 107] };
  for (const k in HALF) {
    const pts = HALF[k].split(' ').map(q => q.split(',').map(Number)), mid = i => pts.reduce((a, q) => a + q[i], 0) / pts.length;
    SHAPES[k + 'R'] = HALF[k]; AT[k + 'R'] = [mid(0), mid(1)];
    SHAPES[k + 'L'] = pts.map(q => (200 - q[0]) + ',' + q[1]).join(' '); AT[k + 'L'] = [200 - mid(0), mid(1)];
  }
  const colour = (b, k) => { const s = Body.severity(b, k); return s < 0.03 ? '#3a070b' : s < 0.12 ? '#5f0b11' : s < 0.28 ? '#8c111b' : s < 0.5 ? '#ba1621' : '#ee2433'; };
  function figure(b) {
    let s = '<svg viewBox="-1 -3 202 206" shape-rendering="crispEdges">';
    for (const k of Body.PARTS) {
      const p = b.parts[k], [x, y] = AT[k].map(Math.round), on = k === part;
      s += `<g data-part="${k}" role="button" tabindex="0" aria-label="${Body.NAMES[k]}: ${Body.describe(b, k).join(', ')}"><polygon points="${SHAPES[k]}" fill="${colour(b, k)}" stroke="${on ? '#ffe27a' : Body.severity(b, k) > 0.12 ? '#ffb4b4' : '#fff'}" stroke-width="${on ? 3 : 1.7}" stroke-linejoin="round"/>`;
      if (b.stung === k && b.venom > 0) s += `<path d="M${x - 4} ${y - 6}h3v3h-3zM${x + 2} ${y - 2}h3v3h-3zM${x - 3} ${y + 3}h3v3h-3z" fill="#e67bff"/>`;
      if (p.infection > 12) for (const [a, c, r] of [[-5, -3, 3], [-1, -6, 3.4], [4, -4, 3], [6, 1, 2.6], [2, 5, 3]].slice(0, p.infection > 50 ? 5 : 3)) s += `<circle cx="${x + a}" cy="${y + c}" r="${r}" fill="${p.infection > 50 ? '#c9c04a' : '#f2646a'}" stroke="#2a0508" stroke-width="1"/>`;
      if (p.broken) s += `<path d="M${x - 6} ${y - 1}l4-4 3 6 5-5" fill="none" stroke="#fff" stroke-width="2.2"/>`;
      if (p.splinted) s += `<path d="M${x - 6} ${y - 9}v18M${x + 6} ${y - 9}v18" stroke="#e0ad68" stroke-width="2.6"/>`;
      if (p.bandaged) s += `<path d="M${x - 7} ${y + 4}h14" stroke="#fff" stroke-width="4"/>`; else if (p.cut) s += `<path transform="translate(${x} ${y}) scale(${0.75 + p.cut * 0.25})" d="M0-8Q1-4 3.6 0A4.3 4.3 0 1 1-3.6 0Q-1-4 0-8z" fill="#12030a" stroke="${['', '#fff', '#f0d24a', '#e08a2a'][p.cut]}" stroke-width="1.3"/>`;
      s += '</g>';
    }
    // What is on your back, along the bottom
    const n = w.room, x0 = 100 - n * 9.5; for (let i = 0; i < n; i++) { const q = w.carried.filter(r => !r.final)[i]; s += `<rect x="${x0 + i * 19 + 1}" y="185" width="17" height="17" fill="rgba(0,0,0,.5)" stroke="${q ? '#ffc36a' : '#5b6072'}"/>` + (q ? `<image href="${relicPic(q.kind)}" x="${x0 + i * 19 + 2}" y="186" width="15" height="15"/>` : ''); }
    return s + '</svg>';
  }
  const worst = b => Body.PARTS.reduce((a, k) => (Body.severity(b, k) > Body.severity(b, a) ? k : a), 'chest');

  // ---- Monitor ----
  const pics = {}; let kitKey = '', vitT = 0;
  // Little signs, one character a pixel.
  const SIGN = Object.fromEntries(Object.entries({
    brain: '..#####..../.#######.#./#########../###.##.###./.####.####./..######.#./......###..', plus: '..##../..##../######/######/..##../..##..', spark: '#..#..#/.#.#.#./......./##...##/......./.#.#.#./#..#..#',
    drop: '...#.../..###../..###../.#####./#######/#######/#######/.#####./..###..', leak: '...#.../..#.#../..#.#../.#...#./#.....#/#.....#/#.....#/.#...#./..###..', shield: '#######/#######/#######/#######/#######/.#####./.#####./..###../...#...',
    cup: '#######/#.....#/#######/.#####./.#####./.#####./..###..', food: '..#..##./..#.####/..######/.######./#######./#####.../.##.....', sleep: '#####..../...#...../..#...../.#...###./#####..#./......#../.....###.', skull: '..#####../.#######./.#..#..#./.#..#..#./.###.###./..#####../..#.#.#..',
    heart: '.##...##./#..#.#..#/#...#...#/#.......#/.#.....#./..#...#../...#.#.../....#....', germ: '..#.#.../#..#..#./.#####../###.###./.#####../#..#..#./..#.#...', arm: '..##....../.####...../.##.#...../.##....##./.##..#####/.#########/..########/...######.',
  }).map(([k, v]) => { const r = v.split('/'); let d = ''; r.forEach((l, y) => [...l].forEach((c, x) => { if (c === '#') d += `M${x} ${y}h1v1h-1z`; })); return [k, `<svg class="sign" viewBox="0 0 ${r[0].length} ${r.length}" style="width:${r[0].length * 2}px;height:${r.length * 2}px" shape-rendering="crispEdges"><path d="${d}"/></svg>`]; }));
  const LUNG = 'M9 2h2v7h2V5h2V3h3v2h1v3h1v8h-1v2h-5v-1h-1v-6h-4v6H8v1H3v-2H2V8h1V5h1V3h3v2h2z';
  const pct = v => Math.max(0, Math.min(100, Math.round(v)));
  const cell = (tip, bad, html, cls) => `<div class="cell ${cls || ''} ${bad ? 'bad' : ''}" data-tip="${tip}">${html}</div>`, tube = v => `<b class="tube"><u style="width:${pct(v)}%"></u></b>`;
  function openTreat(on) {
    if (mode !== 'play') on = false;
    treating = on; $('treat').hidden = !on; document.body.classList.toggle('treating', on); kitKey = ''; vitT = 0;
    if (on) { part = worst(w.body); once('treat', 'Time does not stop while you look. Stand still to treat yourself.'); drawTreat(); }
  }
  function drawVitals() {
    const b = w.body, v = Body.vitals(b), p = b.parts[part], fit = Body.whole(b), lk = Body.leak(p) * 0.6, ache = Body.ache(b, part), S = SIGN;
    $('who').innerHTML = `<h3>Delver</h3>trip ${save.trips + 1} | floor ${World.storeyAt(w.p.y) + 1} | ${Math.floor(w.t / 60)}:${String(Math.floor(w.t % 60)).padStart(2, '0')}`;
    $('vitals').innerHTML =
      `<div class="line">${cell(`Mind ${v.mind}%. A knock to the head lowers it. Too low and you faint.`, v.mind < 60, S.brain + tube(v.mind) + `<em>${v.mind}</em>`, 'wide')}</div>` +
      `<div class="line">${cell(`Whole body: ${fit}% healthy.`, fit < 60, S.plus + `<em>${fit}%</em>`)}${cell(`Pain ${v.pain}%. Over 76 you may faint. Painkillers help.`, v.pain > 45, S.spark + `<em>${v.pain}%</em>`)}${cell(`Energy ${pct(b.energy)}%. Sleep brings it back.`, b.energy < 15, S.sleep + `<em>${pct(b.energy)}%</em>`)}</div>` +
      `<div class="line box">${cell(`Blood: ${v.litres.toFixed(2)} litres of 5. At zero you die.`, b.blood < 60, `<b class="tank"><u style="height:${pct(b.blood)}%"></u></b><span>${S.drop}<em>${v.litres.toFixed(2)}L</em></span><span class="${v.loss > 0.004 ? 'bad' : ''}">${S.leak}<em>${v.loss.toFixed(2)}L/m</em></span>`, 'blood2')}${cell(`Body heat ${v.temp.toFixed(1)} C. Below 34 you are in trouble. Find a fire.`, v.temp < 34, `<em>${v.temp.toFixed(1)}'C</em><b class="therm"><u style="height:${pct(b.warmth)}%"></u></b>`, 'heat')}</div>` +
      `<div class="line">${cell(`Water ${pct(b.water)}%. Drink bottles. Pools are risky.`, b.water < 25, S.cup + tube(b.water) + `<em>${pct(b.water)}</em>`, 'wide')}</div><div class="line">${cell(`Food ${pct(b.food)}%. Eat tinned food.`, b.food < 25, S.food + tube(b.food) + `<em>${pct(b.food)}</em>`, 'wide')}</div>` +
      `<div class="line dots">${cell(`Lungs: ${pct(b.air)}% air, ${v.breath} breaths a minute.`, b.air < 60, `<svg class="lungs" viewBox="0 0 22 20" shape-rendering="crispEdges"><defs><clipPath id="lc"><rect x="0" y="${20 - pct(b.air) * 0.18}" width="22" height="20"/></clipPath></defs><path d="${LUNG}" fill="none" stroke="currentColor"/><path d="${LUNG}" clip-path="url(#lc)" fill="currentColor" opacity=".8"/></svg><em>${v.breath}/m</em>`)}${cell(b.venom > 0 ? `Poison ${pct(b.venom)}%. An antidote clears it.` : 'No poison in your blood.', b.venom > 0, S.skull + `<em>${pct(b.venom)}%</em>`)}${cell(`Oxygen ${v.oxygen}%.`, v.oxygen < 93, `<em>${v.oxygen}%</em><i>O2</i>`)}</div>` +
      `<div class="line dots">${cell(`Pulse ${v.pulse}. Blood pressure ${v.sys}/${v.dia}. Losing blood makes the heart race.`, v.sys < 90 || v.pulse > 125, S.heart + `<em>${v.pulse} | ${v.sys}/${v.dia}</em>`, 'wide')}</div>`;
    $('partBox').innerHTML = `<h3>${Body.NAMES[part]}</h3>` +
      `<div class="line">${cell(`Muscle and bone: ${pct(p.muscle)}%.`, p.muscle < 60, tube(p.muscle) + `<em>${pct(p.muscle)}</em>` + S.plus, 'wide')}</div><div class="line">${cell(`Skin: ${pct(p.skin)}%.`, p.skin < 60, tube(p.skin) + `<em>${pct(p.skin)}</em>` + S.shield, 'wide')}</div>` +
      `<div class="line dots">${cell(`How well it works: ${Body.works(b, part)}%.`, Body.works(b, part) < 60, S.arm + `<em>${Body.works(b, part)}</em>`)}${cell(`How much it hurts: ${ache}%.`, ache > 40, S.spark + `<em>${ache}</em>`)}${cell(`Infection ${pct(p.infection)}%. Over 50 it is in your blood. Use cleaner.`, p.infection > 25, S.germ + `<em>${pct(p.infection)}</em>`)}${cell(lk > 0.004 ? `Bleeding ${lk.toFixed(2)} litres a minute.` : 'Not bleeding.', lk > 0.004, `<em>${lk.toFixed(2)}</em>` + (lk > 0.004 ? S.drop : S.leak))}</div>` +
      `<p class="${Body.severity(b, part) > 0.2 ? 'bad' : ''}">${Body.describe(b, part).join(', ') + (b.stung === part && b.venom > 0 ? ', poisoned' : '')}</p>`;
  }
  $('monitor').addEventListener('click', e => { const c = e.target.closest('[data-tip]'); if (c) { Sound.tap(); $('kitNote').textContent = c.dataset.tip; } });
  // The heartbeat line. It really follows the pulse.
  const ecg = $('ecg').getContext('2d'), trace = new Float32Array(105); let head = 0, beatT = 0;
  function heart(dt) {
    beatT += dt * w.body.pulse / 60;
    const n = Math.max(1, Math.round(dt * 48)); for (let i = 0; i < n; i++) { const t = beatT % 1, a = w.over && !w.over.home ? 0 : w.body.blood < 35 ? 0.6 : 1; head = (head + 1) % 105; trace[head] = a * (t < 0.06 ? -3 : t < 0.12 ? 15 : t < 0.18 ? -9 : t > 0.34 && t < 0.5 ? 4 : t > 0.86 ? 2 : 0) + (w.body.strain > 60 ? Math.random() * 3 : 0); }
    if (!treating) return;
    ecg.clearRect(0, 0, 210, 40); ecg.fillStyle = 'rgba(95,240,165,.1)'; for (let x = 0; x < 210; x += 14) ecg.fillRect(x, 0, 1, 40); for (let y = 6; y < 40; y += 12) ecg.fillRect(0, y, 210, 1);
    const bad = w.body.pulse > 125 || w.body.pulse < 48;
    for (let i = 1; i < 105; i++) { const age = (head - i + 105) % 105; if (age > 97) continue; ecg.globalAlpha = 1 - age / 115; ecg.fillStyle = bad ? '#ff6a5a' : '#5ff0a5'; const y0 = 24 - trace[i - 1], y1 = 24 - trace[i]; ecg.fillRect(i * 2, Math.min(y0, y1), 2, Math.abs(y1 - y0) + 2); }
    ecg.globalAlpha = 1;
  }
  function drawTreat() {
    const b = w.body, key = JSON.stringify([tab, part, w.bag, w.carried.length, Body.PARTS.map(k => [Body.describe(b, k), colour(b, k), b.parts[k].broken]), b.stung, b.venom > 0, !!w.p.treat, b.asleep, Object.keys(Body.ITEMS).map(k => Body.refuse(b, k, part))]);
    if (key === kitKey) return; kitKey = key;
    $('bigFigure').innerHTML = figure(b);
    for (const q of $('tabs').children) { q.classList.toggle('on', q.dataset.tab === tab); q.setAttribute('aria-pressed', q.dataset.tab === tab); }
    $('kit').classList.toggle('make', tab === 'make');
    if (tab === 'make') {
      $('kit').innerHTML = Object.entries(Body.MAKE).map(([k, n]) => { const ok = Body.canMake(w.bag, k); return `<button data-make="${k}" class="${ok ? 'good' : 'no'}" ${ok && !w.p.treat ? '' : 'aria-disabled="true"'}><img src="${pics[k]}" alt=""><em>${w.bag[k]}</em>${Body.ITEMS[k].name}</button>`; }).join('') + Object.entries(Body.MATS).map(([k, n]) => `<button data-mat="${k}"><img src="${pics[k]}" alt=""><em>${w.bag[k]}</em>${n}</button>`).join('');
      $('kitNote').textContent = w.p.treat ? `Making: ${Body.ITEMS[w.p.treat.item].name.toLowerCase()}. Stand still.` : 'Tap one to see what it needs.'; return;
    }
    $('kit').innerHTML = Object.entries(Body.ITEMS).map(([k, it]) => { const n = it.free ? 1 : w.bag[k], no = n < 1 ? 'You have none' : Body.refuse(b, k, part); return `<button data-item="${k}" class="${no ? 'no' : 'good'}" ${no || w.p.treat ? 'aria-disabled="true"' : ''}><img src="${pics[k]}" alt=""><em>${it.free ? '' : n}</em>${it.name}</button>`; }).join('') + `<button data-item="sleep" class="${b.asleep ? 'good' : ''}"><i>Zz</i>${b.asleep ? 'Wake up' : 'Sleep'}</button>`;
    $('kitNote').textContent = b.asleep ? 'Sleeping. Time runs faster. Moving wakes you.' : w.p.treat ? `${Body.ITEMS[w.p.treat.item].name}: stand still.` : 'Bright ones will help this part or you.';
  }
  $('bigFigure').addEventListener('click', e => { const g = e.target.closest('[data-part]'); if (g) { part = g.dataset.part; Sound.tap(); drawTreat(); } });
  $('bigFigure').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const g = e.target.closest('[data-part]'); if (g) { part = g.dataset.part; drawTreat(); e.preventDefault(); e.stopPropagation(); } } });
  $('kit').addEventListener('click', e => {
    const mk = e.target.closest('[data-make]'), mt = e.target.closest('[data-mat]');
    if (mt) { const uses = Object.keys(Body.MAKE).filter(k => Body.MAKE[k][mt.dataset.mat]).map(k => Body.ITEMS[k].name.toLowerCase()); $('kitNote').textContent = `${Body.MATS[mt.dataset.mat]}: for ${uses.join(' and ')}${mt.dataset.mat === 'wood' ? ', or 2 to light a campfire' : ''}.`; return; }
    if (mk && !w.p.treat) {
      const k = mk.dataset.make, need = Object.entries(Body.MAKE[k]).map(([m, n]) => `${n} ${Body.MATS[m].toLowerCase()}`).join(' and ');
      if (!Body.canMake(w.bag, k)) $('kitNote').textContent = `${Body.ITEMS[k].name} needs ${need}.`; else if (!w.p.ground) $('kitNote').textContent = 'You need to be standing on solid ground.'; else if (w.bag[k] > 8) $('kitNote').textContent = 'You cannot carry more of those.'; else tap.make = k;
      return;
    }
    const btn = e.target.closest('[data-item]'); if (!btn || w.p.treat) return;
    const k = btn.dataset.item;
    if (k === 'sleep') { if (w.p.ground) tap.sleep = true; else $('kitNote').textContent = 'Not while you are hanging here.'; return; }
    const no = !Body.ITEMS[k].free && w.bag[k] < 1 ? 'You have none' : Body.refuse(w.body, k, part);
    if (no) { $('kitNote').textContent = `${Body.ITEMS[k].name}: ${no}. ${Body.ITEMS[k].does}.`; return; }
    if (!w.p.ground) { $('kitNote').textContent = 'You need to be standing on solid ground.'; return; }
    tap.treat = { item: k, part: Body.ITEMS[k].part ? part : null };
  });
  $('tabs').addEventListener('click', e => { const q = e.target.closest('[data-tab]'); if (q) { tab = q.dataset.tab; drawTreat(); } });
  $('treat').querySelector('.close').onclick = () => openTreat(false);

  // ---- Pym ----
  function openTrade(nook) { table = nook; sure = null; $('trade').hidden = !nook; if (nook) { openTreat(false); $('pymSays').textContent = `"${Lore.PYM[Math.min(2, w.cave.nooks.filter(q => q.met).length - 1)] || Lore.PYM[0]}"`; drawTrade(); $('trade').scrollTop = 0; } }
  function drawTrade() {
    const mine = w.carried.filter(q => !q.final); $('credit').textContent = `(you have ${table.credit} to spend)`;
    $('mine').innerHTML = mine.length ? mine.map((q, i) => `<button data-sell="${i}" class="${sure === q ? 'sure' : ''}"><img src="${relicPic(q.kind)}" alt="">${sure === q ? 'Sure? Tap again' : Lore.of(q)[0]}<b>worth ${World.worth(q)}</b></button>`).join('') : '<p>Nothing to trade yet. Bring a relic.</p>';
    $('goods').innerHTML = Object.entries(table.stock).map(([k, n]) => `<button data-buy="${k}" aria-disabled="${n < 1 || table.credit < World.PRICE[k]}"><img src="${pics[k]}" alt="">${Body.ITEMS[k].name}<b>${n < 1 ? 'sold out' : `costs ${World.PRICE[k]}, ${n} left`}</b></button>`).join('');
  }
  $('trade').addEventListener('click', e => {
    if (e.target.closest('.close')) { openTrade(null); return; } if (!table) return;
    const a = e.target.closest('[data-sell]'), b = e.target.closest('[data-buy]');
    if (a) { const q = w.carried.filter(o => !o.final)[+a.dataset.sell]; if (sure !== q) { sure = q; $('pymSays').textContent = `"${Lore.of(q)[0]}? I would give ${World.worth(q)} for that."`; } else { World.sell(w, table, q); sure = null; Sound.play({ t: 'sold' }); $('pymSays').textContent = '"Lovely. Strange. Lovely."'; } }
    if (b) { const k = b.dataset.buy; if (World.buy(w, table, k)) { Sound.play({ t: 'item' }); $('pymSays').textContent = `"${Body.ITEMS[k].does}. Mind how you go."`; } else $('pymSays').textContent = table.stock[k] < 1 ? '"All gone, that one."' : w.bag[k] >= 9 ? '"Your pack is full of those."' : `"That costs ${World.PRICE[k]}. Got a relic to swap?"`; }
    drawTrade();
  });
  function skills() { const x = mode === 'pause' ? w.skills : save.skills; for (const el of document.querySelectorAll('.skills')) el.innerHTML = Object.entries(Lore.SKILLS).map(([k, [n, d]]) => { const L = World.level(x[k]), from = L ? World.SKILL[L - 1] : 0, part = L < 5 ? (x[k] - from) / (World.SKILL[L] - from) : 0; return `<div title="${d}"><span>${n} ${L}</span><i role="img" aria-label="level ${L} of 5">${[0, 1, 2, 3, 4].map(i => `<u><s style="transform:scaleX(${i < L ? 1 : i === L ? part.toFixed(2) : 0})"></s></u>`).join('')}</i></div>`; }).join(''); }

  // ---- Messages ----
  let toastT = 0; const queue = [];
  function say(text, secs) { if (queue.length < 2 && !(queue[0] && queue[0][0] === text) && $('toast').textContent !== text) queue.push([text, secs || 3.2]); }
  function once(key, text, secs) { if (save.seen[key]) return; save.seen[key] = 1; store(); say(text, secs || 5.5); }
  // The explorer talks, right above their own head.
  let voiceT = 0, voiceWait = 0; const felt = {};
  function speak(k, must) { if (!must && voiceWait > 0) return; const t = Lore.say(k); if (!t) return; $('voice').textContent = t; $('voice').hidden = false; voiceT = 2.8; voiceWait = 6; }
  function voice(dt) {
    voiceWait -= dt; if ((voiceT -= dt) <= 0) { $('voice').hidden = true; return; }
    const [x, y] = Draw.toScreen(w.p.x, w.p.y - 2.1); $('voice').style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`; $('voice').style.opacity = Math.min(1, voiceT * 2);
  }
  function toasts(dt) {
    toastT -= dt; if (toastT > 0) return;
    const n = queue.shift(); $('toast').hidden = !n; if (!n) { $('toast').textContent = ''; toastT = 0; return; }
    $('toast').textContent = n[0]; toastT = n[1];
  }
  const key = (k, t) => (touch ? t : k);

  function handle(e) {
    Sound.play(e);
    const p = w.p;
    switch (e.t) {
      case 'hurt': {
        Draw.shake(e.broken ? 0.35 : 0.18); jolt = Math.max(jolt, Math.min(1, e.amount / 26 + (e.broken ? 0.4 : 0))); speak(e.broken ? 'bone' : e.cut ? 'cut' : 'thud', true); Draw.burst(p.x, p.y - 0.7, e.cut ? 10 : 5, e.cut ? '#c4342e' : '#e8dcc0');
        const n = Body.NAMES[e.part], broke = Body.LIMBS.find(k => w.body.parts[k].broken && !w.body.parts[k].splinted);
        if (e.broken && broke) say(`${Body.NAMES[broke]} is broken. Use a splint.`); else if (e.cut) say(`${n} is bleeding. ${key('Press R', 'Tap Heal')} to stop it.`);
        break; }
      case 'relic': if (!e.relic.final) { const q = Lore.of(e.relic), fresh = !save.book.includes(e.relic.kind); speak('relic'); say(`${fresh ? 'New ' + Lore.grade(e.relic.kind).toLowerCase() : Lore.grade(e.relic.kind)}: ${q[0]}. ${q[1]}`, 3.6); once('carry', 'Relics only count once you ride the lift home.'); } Draw.burst(p.x, p.y - 0.6, 10, '#ffd86b'); break;
      case 'page': { const q = Lore.PAGES[e.n]; if (!save.pages.includes(e.n)) { save.pages.push(e.n); store(); } speak('page', true); say(`Journal, ${q[0].toLowerCase()}. ${q[1]}`, 9); Draw.burst(p.x, p.y - 0.6, 12, '#fff3c8'); break; }
      case 'meet': { const q = Lore.GIANTS[e.n]; if (!save.giants.includes(e.n)) { save.giants.push(e.n); store(); } arrive(`Giant of ${Cave.LAYERS[e.n].replace('The', 'the')}`, q[0], true); speak('giant', true); queue.length = 0; toastT = 0; say(q[1], 7); break; }
      case 'roar': Draw.shake(0.22); break;
      case 'slam': Draw.shake(0.45); Draw.burst(e.x, e.y, 22, '#b9a996', 6); if (Math.abs(e.x - p.x) < 4) speak('slam'); break;
      case 'final': speak('final', true); say("Odd Marrow's lamp! The Fall has noticed. Get home!", 5); break;
      case 'full': once('full', `You can only carry ${w.room} relics. Ride home, or swap for better ones.`); break;
      case 'item': if (Body.MATS[e.kind]) { say(`${Body.MATS[e.kind]}: ${w.bag[e.kind]}`, 1.6); once('mats', `You can make things from this. ${key('Press R', 'Tap Heal')}, then Make.`, 4); break; } say(e.kind === 'pebble' ? 'Pebble' : `Found: ${Body.ITEMS[e.kind].name.toLowerCase()}. ${Body.ITEMS[e.kind].does}.`, 2.2); break;
      case 'treated': say(`${Body.ITEMS[e.item].name} used.`, 1.6); break;
      case 'made': say(`Made: ${Body.ITEMS[e.item].name.toLowerCase()}.`, 1.8); break;
      case 'skill': { const q = Lore.SKILLS[e.k]; say(`${q[0]} is now level ${e.level}. ${q[1]}.`, 3.5); Draw.burst(p.x, p.y - 0.8, 16, '#5ff0a5', 4); keepSkills(); break; }
      case 'omen': if (Lore.OMEN[e.n]) { queue.length = 0; toastT = 0; say(Lore.OMEN[e.n], 3); if (e.n === 1) Draw.shake(0.15); } break;
      case 'snuff': speak('snuff', true); say(`The Hush put out your lamp. ${key('Press Q', 'Tap Lamp')} to light it again.`, 3.5); break;
      case 'snare': speak('snare', true); once('snare', key('Grabweed has your foot! Tap Space to pull free.', 'Grabweed has your foot! Tap Jump again and again to pull free.'), 3.5); break;
      case 'snapweed': once('snapweed', 'It snapped shut on the pebble. It is harmless for a while. Cut it for plant fibre.', 4); break;
      case 'chime': once('chime', 'The glass heard you! Walk softly under it.', 4); break;
      case 'pym': speak('trade', true); once('pym', `A safe room. Rest here as long as you like. ${key('Press F', 'Tap Trade')} to swap relics for medicine.`, 6); break;
      case 'trade': openTrade(e.nook); break;
      case 'stopped': say('You moved, so you had to stop.', 2); break;
      case 'heard': speak('heard'); once('listener', `A Listener! It is blind but hears you run. ${key('Hold Shift', 'Tilt the stick a little')} to walk softly, or throw a pebble.`, 7); break;
      case 'chill': once('gloom', 'A Gloom is stealing your warmth. Keep the lamp bright.', 5); break;
      case 'stolen': say('A Pocketer took your best relic! Catch it, or hit it with a pebble.', 4); break;
      case 'caught': say('Got it back!', 2); break;
      case 'crack': once('rock', 'Loose rock! It falls when you run underneath. Walk softly.'); break;
      case 'slip': once('slip', 'Hurt arms lose their grip. Splints help.'); break;
      case 'drag': say(e.depth === 2 ? 'The Drag! You rose too fast and your nose is bleeding.' : 'The Drag! You rose too fast and feel sick.', 4); Draw.shake(0.2); break;
      case 'land': Draw.burst(p.x, p.y, Math.min(12, 2 + e.h * 2), '#b9a996', 2); if (e.h > 4.6) Draw.shake(0.3); break;
      case 'smash': Draw.burst(e.x, e.y, 14, e.glass ? '#ffd0f4' : '#8f9aa5', 5); Draw.shake(0.15); break;
      case 'snap': once('snap', 'Cracked planks do not hold for long.'); break;
      case 'fire': say('Fire lit. Stay close to warm up and heal.', 3); break;
      case 'treating': if (e.item === 'needle') speak('calm', true); break;
      case 'venom': say(`Poison in your ${Body.NAMES[e.part].toLowerCase()}. An antidote clears it, or rest and hope.`, 4); speak('venom', true); jolt = 1; break;
      case 'bristle': once('quill', 'A Quillback! It shoots when startled. Get behind rock, and walk softly near them.', 6); break;
      case 'sleep': say('Sleeping. Move to wake up.', 2.5); break;
      case 'wake': speak(e.alarm ? 'alarm' : 'wake', true); break;
      case 'drink': speak('drink', true); break;
      case 'home': case 'dead': endWait = e.t === 'home' ? 0.5 : 2.2; openTreat(false); openTrade(null); break;
    }
  }
  // A big name on screen: a new layer, or a giant.
  function arrive(small, big, low) { const q = $('arrive'); q.className = low ? 'low' : ''; q.innerHTML = `<small>${small}</small>${big}`; q.hidden = false; q.style.animation = 'none'; void q.offsetWidth; q.style.animation = ''; clearTimeout(arrive.t); arrive.t = setTimeout(() => { q.hidden = true; }, 4000); }
  function hints() {
    const p = w.p, c = w.cave;
    if (w.t > 0.6) once('move', key('Arrow keys or A and D to walk. Space to jump.', 'Drag on the left side to walk. Jump is on the right.'), 6);
    if (w.t > 9 && w.creatures.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 7.5 && q.kind !== 'giant')) once('wick', 'Wick turned red. Something is close.', 4);
    if (w.t > 5 && !p.vine && c.vines.some(v => Math.abs(v.x - p.x) < 2.4 && p.y > v.y0 && p.y < v.y1)) once('vine', key('Hold down at a hanging root to climb down through the planks. Up climbs.', 'Pull the stick down at a hanging root to climb down through the planks. Up climbs.'), 6);
    if (w.body.strain > 40) once('dragwarn', 'Feel that? It is the Drag. Rest here before you climb higher.', 6);
    if (w.body.warmth < 45) once('cold', 'You are getting cold. Look for an old campfire to light.');
    if (w.body.water < 45) once('thirst', 'You are getting thirsty. Drink clean water, or risk a pool.');
    if (w.body.energy < 35) once('tired', key('You are tired. Press R and choose Sleep somewhere quiet.', 'You are tired. Tap Heal and choose Sleep somewhere quiet.'));
    if (w.body.oil < 30) once('oil', key('Lamp oil is low. Q dims the lamp to save it.', 'Lamp oil is low. Tap Lamp to dim it and save oil.'));
    if (w.body.oil <= 0 && wasOil > 0) { say('The lamp is out!', 3); speak('dark', true); } wasOil = w.body.oil;
    if (p.water) once('water', key('Hold up to swim. Being wet makes you colder.', 'Push the stick up to swim. Being wet makes you colder.'));
    for (const q of c.thorns) if (Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 1) once('thorn', 'Glass thorns. Walk softly through them, or jump over.');
    if (Body.pain(w.body) > 76) once('faint', 'This much pain will make you faint. Use a painkiller or splint.');
  }

  // ---- On-screen readouts ----
  const INKS = { r: '#ff4b55', w: '#f2f4ff', y: '#ffcf4a', b: '#63c7ff', p: '#ff93b4', g: '#a4e35a', o: '#ff9a4a', k: '#767b8c', n: '#c98f55', v: '#d77bff' };
  const ART = {
    bleed: '....r....|....r....|...rrr...|...rrr...|..rrrrr..|..rwrrr..|..rwrrr..|...rrr...|.........', pale: '....w....|....w....|...w.w...|..w...w..|..w...w..|..wrrrw..|..wrrrw..|...www...|.........', bone: '.ww...ww.|.www.www.|..www.k..|...w.w...|....k....|...w.w...|..k.www..|.www.www.|.ww...ww.',
    pain: '....y....|.y..y..y.|..y...y..|....r....|yy.rrr.yy|....r....|..y...y..|.y..y..y.|....y....', mind: '..pppp...|.pppkppp.|.ppkpppp.|pppkkppp.|pppppkpp.|.pppkpp..|..ppppp..|....pp...|.........', germ: '..g...g..|...ggg...|g.gkggg.g|.ggggkg..|.gkgggg..|g.gggkg.g|...ggg...|..g...g..|.........',
    cold: '....b....|.b..b..b.|..b.b.b..|...bbb...|bbbbwbbbb|...bbb...|..b.b.b..|.b..b..b.|....b....', wet: '..b......|..b...b..|.bbb..b..|.bbb.bbb.|.bbb.bbb.|..b..bbb.|......b..|bb.bb.bb.|..b..b..b', food: '.w.w.w...|.w.w.w.w.|.w.w.w.w.|.wwwww.w.|...w...w.|...w...w.|...w...w.|...w...w.|.........', thirst: '.b.....b.|.b.....b.|.b..y..b.|.b.....b.|.b..y..b.|.bbbbbbb.|.bbbbbbb.|..bbbbb..|.........',
    sleep: 'wwwww....|...w.....|..w......|.w...www.|wwwww..w.|......w..|.....www.|.........|.........', air: '....w....|....w....|.pp.w.pp.|ppp.w.ppp|pppw.wppp|ppp...ppp|ppp...ppp|pp.....pp|.........', drag: '....v....|...vvv...|..v.v.v..|.v..v..v.|....v....|.v..v..v.|..v.v.v..|...vvv...|....v....', sick: '..ggggg..|.g.....g.|g.k...k.g|g.......g|g..ggg..g|g.g...g.g|.g..g..g.|..ggggg..|....g....',
    rush: '.........|...r.....|...r.....|..rr..r..|rrr.r.rrr|....rr...|....r....|....r....|.........', numb: '......oo.|.....oooo|....ooooo|...wwooo.|..wwwwo..|.wwwww...|wwwww....|.www.....|..w......', venom: '...vvv...|..vvvvv..|.vwvvvwv.|.vvvvvvv.|..vv.vv..|...vvv...|...v.v...|.v.....v.|.........',
  };
  const moodPic = {}; for (const k in ART) { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 13; ART[k].split('|').forEach((r, y) => [...r].forEach((q, x) => { if (INKS[q]) { g.fillStyle = INKS[q]; g.fillRect(x + 2, y + 2, 1, 1); } })); moodPic[k] = c.toDataURL(); }
  let moodKey = '', moodList = [];
  $('moods').addEventListener('click', e => { const q = e.target.closest('[data-mood]'), m = q && moodList.find(a => a.id === q.dataset.mood); if (m) { queue.length = 0; toastT = 0; say(`${m.name}. ${m.text}`, 3); } });
  let hudT = 0, layer = 0;
  function hud(dt) {
    if ((hudT -= dt) > 0) return; hudT = 0.1;
    const b = w.body, p = w.p;
    const oil = b.oil / b.oilMax, set = (k, v) => { const el = document.querySelector('.bar.' + k); el.querySelector('u').style.width = v * 100 + '%'; el.classList.toggle('low', v < 0.25); }; set('blood', b.blood / 100); set('oil', oil);
    moodList = Body.moods(b); const mk = moodList.map(m => m.id + m.level).join();
    if (mk !== moodKey) {
      moodKey = mk; $('moods').innerHTML = moodList.map(m => `<button data-mood="${m.id}" class="l${m.level}" title="${m.name}. ${m.text}" aria-label="${m.name}"><img src="${moodPic[m.id]}" alt=""></button>`).join('');
      for (const m of moodList) { if (m.level > (felt[m.id] ?? -1) && m.level > 0) speak(m.id === 'pale' ? 'bleed' : m.id); felt[m.id] = m.level; }
      for (const k in felt) if (!moodList.some(m => m.id === k)) delete felt[k];
    }
    const bad = moodList.some(m => ['bleed', 'bone', 'germ', 'venom'].includes(m.id) && m.level > 0);
    $('bodyBtn').classList.toggle('alarm', bad); $('treatPad').classList.toggle('alarm', bad);
    $('load').textContent = `Relics ${World.carriedLoad(w)}/${w.room}${w.carried.some(q => q.final) ? ' + old lamp' : ''}`;
    $('place').textContent = `${Cave.LAYERS[Cave.layerAt(p.y)]}, floor ${World.storeyAt(p.y) + 1}`;
    const a = w.action; $('actBtn').hidden = !a || treating || !!table; if (a) $('actBtn').textContent = (touch ? '' : 'F: ') + a.label;
    $('throwPad').querySelector('span').textContent = w.bag.pebble; $('lampPad').classList.toggle('dim', p.lamp !== 'bright'); $('lampPad').classList.toggle('alarm', w.snuffed);
    if (treating) { drawTreat(); drawVitals(); }
    const L = Cave.layerAt(p.y); if (L !== layer) { layer = L; if (w.t > 1) arrive(`Layer ${L + 1}`, Cave.LAYERS[L]); }
    const Z = World.zoneAt(p.y); if (Z >= 0 && (Z > 0 || World.storeyAt(p.y) > 0)) once('zone' + Z, Lore.DANGERS[Z], 6);
  }

  // ---- Controls ----
  const PADS = { jumpPad: () => { tap.jump = true; jumpHeld = true; }, throwPad: () => { tap.throw = true; }, lampPad: () => { tap.lamp = true; } };
  for (const id in PADS) { $(id).addEventListener('pointerdown', e => { e.preventDefault(); Sound.start(); PADS[id](); }); $(id).tabIndex = -1; }
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) $('jumpPad').addEventListener(t, () => { jumpHeld = false; });
  $('bodyBtn').onclick = $('treatPad').onclick = () => openTreat(!treating); $('treatPad').tabIndex = -1; $('actBtn').onclick = () => { tap.action = true; }; $('pauseBtn').onclick = () => pause();
  const view = $('view');
  view.addEventListener('pointerdown', e => {
    Sound.start(); if (e.pointerType === 'touch') setTouch(true); if (mode !== 'play') return;
    if (e.pointerType === 'mouse' || stick.id !== null || e.clientX > innerWidth * 0.55) return;
    stick.id = e.pointerId; stick.x = e.clientX; stick.y = e.clientY; stick.mx = stick.my = 0;
    const s = $('stick'); s.hidden = false; s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.firstChild.style.transform = '';
    try { view.setPointerCapture(e.pointerId); } catch (x) { /* fine without */ }
  });
  view.addEventListener('pointermove', e => {
    if (e.pointerId !== stick.id) return;
    let dx = e.clientX - stick.x, dy = e.clientY - stick.y; const d = Math.hypot(dx, dy), R = 50; if (d > R) { dx *= R / d; dy *= R / d; }
    $('stick').firstChild.style.transform = `translate(${dx}px,${dy}px)`;
    const f = v => (Math.abs(v) < 0.16 ? 0 : Math.abs(v) > 0.6 ? Math.sign(v) : v * 0.75); stick.mx = f(dx / R); stick.my = Math.abs(dy / R) < 0.42 ? 0 : dy / R;
  });
  const lift = e => { if (e.pointerId === stick.id) { stick.id = null; stick.mx = stick.my = 0; $('stick').hidden = true; } };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(t, lift);
  function setTouch(v) { touch = v; document.body.classList.toggle('touch', v); }
  setTouch(touch);
  addEventListener('contextmenu', e => e.preventDefault());

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; Sound.start();
    const c = e.code; if (mode === 'play' && !table && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(c)) e.preventDefault();
    if (e.repeat) return;
    if (c === 'Escape') { if (table) openTrade(null); else if (treating) openTreat(false); else if (mode === 'play') pause(); else if (mode === 'pause') resume(); else if (!$('how').hidden || !$('gear').hidden || !$('make').hidden) show('title'); return; }
    if (mode !== 'play' || (table && (c === 'Enter' || c === 'Space' || c === 'Tab'))) return;
    if (touch) setTouch(false); keys[c] = true;
    if (c === 'Space') { tap.jump = true; if (document.activeElement) document.activeElement.blur(); }
    if (c === 'KeyE') tap.throw = true; if (c === 'KeyQ') tap.lamp = true; if (c === 'KeyF' || (c === 'Enter' && !treating)) tap.action = true; if (c === 'KeyR' || c === 'Tab') openTreat(!treating);
    if (treating && /^Digit[1-9]$/.test(c)) $('kit').children[+c[5] - 1].click();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  const clear = () => { for (const k in keys) keys[k] = false; for (const k in tap) delete tap[k]; stick.id = null; stick.mx = stick.my = 0; $('stick').hidden = true; jumpHeld = false; };
  addEventListener('blur', () => { clear(); if (mode === 'play') pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause(); });
  addEventListener('resize', () => Draw.resize());

  function input() {
    const l = keys.ArrowLeft || keys.KeyA, r = keys.ArrowRight || keys.KeyD, u = keys.ArrowUp || keys.KeyW, d = keys.ArrowDown || keys.KeyS;
    return { mx: (r ? 1 : 0) - (l ? 1 : 0) || stick.mx, my: (d ? 1 : 0) - (u ? 1 : 0) || stick.my, sneak: keys.ShiftLeft || keys.ShiftRight, jumpHeld: jumpHeld || keys.Space };
  }

  // ---- Screens ----
  const SCREENS = ['title', 'how', 'make', 'gear', 'book', 'pause', 'end'];
  function show(id) { for (const s of SCREENS) $(s).hidden = s !== id; $('hud').hidden = mode !== 'play'; if (id === 'title') titleText(); const b = id && $(id).querySelector('.main'); if (b && !touch) b.focus({ preventScroll: true }); }
  function titleText() {
    $('purse').textContent = save.coins ? `(${save.coins} coins)` : '';
    const r = Lore.RANKS[Lore.rank(save.home)];
    $('bookCount').textContent = save.book.length ? `(${save.book.length}/${Lore.RELICS.length})` : '';
    $('best').textContent = save.trips ? `Rank: ${r[1]}. Deepest floor: ${save.best} of ${Cave.STOREYS}. ${save.won ? 'The old lamp is home.' : 'Something still burns on the last one.'}` : '';
  }
  const keepSkills = () => { Object.assign(save.skills, w.skills); store(); };
  function newWorld(seed, opt) { w = World.create(seed, save.gear, save.skills, opt); table = null; $('trade').hidden = true; const r = Lore.rank(save.home); ['bandage', 'antidote', 'needle', 'pills'].forEach((k, i) => { if (r > i) w.bag[k]++; }); w.cave.pages = w.cave.pages.filter(q => !save.pages.includes(q.n)); Draw.setCave(w.cave); moodKey = ''; for (const k in felt) delete felt[k]; voiceT = 0; jolt = 0; wasOil = 100; }
  function title() { mode = 'title'; openTreat(false); newWorld(11); show('title'); }
  // ---- World maker ----
  const DIALS = [['shape', 'Caves', ['Tight', 'Normal', 'Open']], ['relics', 'Relics', ['Few', 'Normal', 'Many']], ['creatures', 'Creatures', ['Few', 'Normal', 'Many']], ['dangers', 'Dangers', ['Gentle', 'Normal', 'Wild']]];
  const describe = () => worldName + DIALS.map(([k, , o]) => (worldOpt[k] ? `, ${o[worldOpt[k] + 1].toLowerCase()} ${k === 'shape' ? 'caves' : k}` : '')).join('');
  let mapT = 0, made = false; // made: this world came from the maker, so going again keeps it
  function maker(quick) {
    $('dials').innerHTML = DIALS.map(([k, n, o]) => `<div class="dial" role="group" aria-label="${n}"><span>${n}</span>${o.map((t, i) => `<button data-dial="${k}" data-v="${i - 1}" class="${(worldOpt[k] || 0) === i - 1 ? 'on' : ''}" aria-pressed="${(worldOpt[k] || 0) === i - 1}">${t}</button>`).join('')}</div>`).join('');
    const s = World.share(worldOpt); $('worldPay').textContent = s === 1 ? 'Pays the usual coins.' : `Pays ${Math.round(s * 100)}% of the usual coins, because it is ${s > 1 ? 'harder' : 'easier'}.`;
    $('mapKey').innerHTML = [['lift', 'Lift'], ['nook', 'Pym'], ['fire', 'Campfire']].map(([k, n]) => `<span><i style="background:${Draw.MARK[k]}"></i>${n}</span>`).join('') + '<span>Relics are not shown.</span>';
    clearTimeout(mapT); mapT = setTimeout(() => Draw.map($('map'), Cave.build(Cave.seedOf(worldName), worldOpt)), quick ? 0 : 150);
  }
  $('dials').addEventListener('click', e => { const b = e.target.closest('[data-dial]'); if (b) { worldOpt[b.dataset.dial] = +b.dataset.v; maker(1); $('dials').querySelector(`[data-dial="${b.dataset.dial}"].on`).focus({ preventScroll: true }); } });
  $('worldName').addEventListener('input', e => { worldName = e.target.value.trim() || 'Nameless'; maker(); });
  $('worldName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); made = true; go(); } });
  $('diceBtn').onclick = () => { $('worldName').value = worldName = Lore.name(); maker(1); };
  $('makeBtn').onclick = () => { if (!worldName) worldName = Lore.name(); $('worldName').value = worldName; maker(1); show('make'); $('make').scrollTop = 0; };
  $('worldGo').onclick = () => { made = true; go(); };
  function goRandom() { made = false; worldName = Lore.name(); worldOpt = {}; go(); }

  function go() { layer = 0; Sound.start(); mode = 'play'; $('arrive').hidden = true; clear(); queue.length = 0; toastT = 0; newWorld(Cave.seedOf(worldName), worldOpt); show(null); speak('start', true); }
  function pause() { if (mode !== 'play' || w.over) return; mode = 'pause'; clear(); openTrade(null); $('pauseWorld').textContent = `World: ${describe()}`; skills(); show('pause'); }
  function resume() { mode = 'play'; acc = 0; show(null); }
  function end() {
    mode = 'end'; const o = w.over, pay = World.pay(w), floor = w.deepest + 1;
    const before = Lore.rank(save.home), fresh = [];
    save.coins += pay; save.trips++; save.best = Math.max(save.best, floor); if (o.final) save.won = true;
    if (o.home) { save.home = Math.max(save.home, floor); for (const q of w.carried) if (q.kind && !save.book.includes(q.kind)) { save.book.push(q.kind); fresh.push(q.kind); } }
    keepSkills(); $('endWorld').textContent = `World: ${describe()}`; $('toast').hidden = $('arrive').hidden = true; queue.length = 0;
    $('endHead').textContent = o.final ? "Odd Marrow's lamp is home" : o.home ? (w.carried.length ? 'Back in the daylight' : 'Home, with empty hands') : 'Lost to the Fall';
    const mins = Math.max(1, Math.round(w.t / 60)), lost = World.carriedLoad(w), now = Lore.rank(save.home), R = Lore.RANKS[now];
    $('endText').textContent = (o.home ? `You reached floor ${floor} and came back after ${mins} ${mins === 1 ? 'minute' : 'minutes'}.` : `It was ${o.why}, on floor ${World.storeyAt(w.p.y) + 1}. ${lost ? `${lost === 1 ? 'One relic' : lost + ' relics'} went down with you.` : 'You had no relics on you.'}`) + (now > before ? ` You are now a ${R[1]}: every trip starts with ${R[2]}.` : '');
    $('found').innerHTML = o.home ? w.carried.slice().sort((a, b) => b.value - a.value).map(q => card(q.kind, fresh.includes(q.kind) && fresh.splice(fresh.indexOf(q.kind), 1) ? 'New ' + Lore.grade(q.kind).toLowerCase() : q.final ? 'The last floor' : Lore.grade(q.kind))).join('') : '';
    $('endPay').textContent = pay ? `${o.home ? 'Coins earned' : 'Danger pay for going deep'}: ${pay}. You have ${save.coins}.` : `Coins: ${save.coins}.`;
    show('end'); $('end').scrollTop = 0;
  }
  const relicPics = {}, relicPic = n => relicPics[n] || (relicPics[n] = Draw.relicImage(n)), card = (n, tag) => { const q = n ? Lore.RELICS[n - 1] : Lore.LAST; return `<div class="${n ? '' : 'last'}"><img src="${relicPic(n)}" alt=""><i>${tag}</i><b>${q[0]}</b>${q[1]}</div>`; };
  function book() {
    const r = Lore.rank(save.home), next = Lore.RANKS[r + 1];
    $('rank').textContent = `Rank: ${Lore.RANKS[r][1]}.` + (next ? ` Come home from floor ${next[0]} to become a ${next[1]} and start each trip with ${next[2]}.` : ' There is nobody above you. Only below.');
    $('bookList').innerHTML = (save.won ? card(0, 'The last floor') : '') + Lore.RELICS.map((q, i) => (save.book.includes(i + 1) ? card(i + 1, Lore.grade(i + 1)) : `<div class="un"><img src="${relicPics[i + 1] || (relicPics[i + 1] = Draw.relicImage(i + 1))}" alt=""><i>${Lore.grade(i + 1)}</i><b>Not found yet</b></div>`)).join('');
    const pic = n => relicPics['g' + n] || (relicPics['g' + n] = Draw.giantImage(n));
    $('giantList').innerHTML = Lore.GIANTS.map((q, i) => (save.giants.includes(i) ? `<div><img src="${pic(i)}" alt=""><i>${Cave.LAYERS[i]}</i><b>${q[0]}</b>${q[2]} ${q[1]}</div>` : `<div class="un"><img src="${pic(i)}" alt=""><i>${Cave.LAYERS[i]}</i><b>Not met yet</b></div>`)).join('');
    $('pageList').innerHTML = Lore.PAGES.map((q, i) => (save.pages.includes(i) ? `<div><b>${q[0]}, ${Cave.LAYERS[i]}</b>${q[1]}</div>` : `<div class="un"><b>A missing page</b>Somewhere in ${Cave.LAYERS[i]}.</div>`)).join('');
  }
  function shelf() {
    $('purse2').textContent = `(${save.coins} coins)`;
    $('shelf').innerHTML = GEAR.map(([k, n, c, d]) => { const own = save.gear[k]; return `<button data-gear="${k}" class="${own ? 'own' : ''}" ${own || save.coins < c ? 'disabled' : ''}>${n}<small>${d}</small><b>${own ? 'Yours' : c + ' coins'}</b></button>`; }).join('');
  }
  $('shelf').addEventListener('click', e => { const b = e.target.closest('[data-gear]'); if (!b || b.disabled) return; const g = GEAR.find(q => q[0] === b.dataset.gear); save.coins -= g[2]; save.gear[g[0]] = 1; store(); Sound.play({ t: 'relic' }); shelf(); newWorld(11); });
  $('goBtn').onclick = goRandom; $('againBtn').onclick = () => (made ? go() : goRandom()); $('homeBtn').onclick = title; $('resumeBtn').onclick = resume;
  $('quitBtn').onclick = () => { w.over = { home: false, why: 'time to give up' }; end(); };
  $('bookBtn').onclick = () => { book(); skills(); show('book'); $('book').scrollTop = 0; };
  $('gearBtn').onclick = () => { shelf(); show('gear'); }; $('howBtn').onclick = () => { $('keys').innerHTML = touch ? 'Drag on the left side to move: a small tilt walks softly. Buttons are on the right.' : '<kbd>A</kbd> <kbd>D</kbd> walk, <kbd>W</kbd> <kbd>S</kbd> climb, <kbd>Space</kbd> jump, <kbd>Shift</kbd> walk softly, <kbd>R</kbd> treat, <kbd>Q</kbd> lamp, <kbd>E</kbd> throw, <kbd>F</kbd> use'; show('how'); };
  for (const b of document.querySelectorAll('.back')) b.onclick = () => show('title');
  const sounds = () => { for (const b of document.querySelectorAll('.soundBtn')) b.textContent = Sound.muted ? 'Sound off' : 'Sound on'; };
  for (const b of document.querySelectorAll('.soundBtn')) b.onclick = () => { Sound.start(); Sound.muted = !Sound.muted; save.muted = Sound.muted; store(); sounds(); };
  document.addEventListener('click', e => { if (e.target.closest('button')) { Sound.start(); Sound.tap(); } });

  // ---- Clock ----
  function compass() { if (!save.gear.map || mode !== 'play' || w.over) return null; let best = null, d = 1e9; for (const q of w.cave.relics) { const k = Math.abs(q.x - w.p.x) + Math.abs(q.y - w.p.y) * 1.5; if (k < d && k > 2) { d = k; best = q; } } return best; }
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (mode !== 'pause') time += dt;
    let inp = null;
    if (mode === 'play') {
      acc += dt * (w.body.asleep ? 5 : 1); inp = input(); if (table && (inp.mx || inp.my || !World.nookAt(w, w.p.x, w.p.y))) openTrade(null);
      while (acc >= STEP) { acc -= STEP; Object.assign(inp, tap); for (const k in tap) delete tap[k]; World.step(w, inp, STEP); for (const e of w.events.slice()) handle(e); w.events.length = 0; inp.jump = inp.throw = inp.lamp = inp.action = inp.sleep = false; inp.treat = inp.make = null; if (w.over) break; }
      if (w.over) { if ((endWait -= dt) <= 0) end(); } else hints();
      if (mode === 'play') { hud(dt); heart(dt); }
      Sound.ambient(dt, w.body.blood, Cave.layerAt(w.p.y));
    }
    jolt = Math.max(0, jolt - dt * 0.9); toasts(dt); if (mode !== 'pause') Draw.particles(dt);
    lookT = inp && inp.my > 0.5 && w.p.ground && !inp.mx ? lookT + dt : 0;
    const wide = Draw.isWide();
    Draw.frame(w, time, mode === 'pause' ? 0 : dt, { title: mode === 'title', shift: mode === 'title' && wide ? -0.2 : 0, jolt, look: lookT > 0.35 ? 1 : 0, compass: compass() });
    if (mode === 'play' && !treating) voice(dt); else $('voice').hidden = true;
    const b = w.body, v = $('veil'), out = mode === 'play' && (b.faint > 0 || (w.over && !w.over.home));
    v.style.opacity = out ? 0.86 : mode === 'play' && b.asleep ? 0.45 : 0;
  }
  Draw.init(view); for (const k of [...Object.keys(Body.ITEMS), ...Object.keys(Body.MATS), 'pebble']) pics[k] = Draw.itemImage(k);
  $('throwPad').querySelector('img').src = pics.pebble;
  Sound.muted = save.muted; sounds(); title(); requestAnimationFrame(loop);
  window.Lampfall = { get w() { return w; }, set w(v) { w = v; Draw.setCave(v.cave); }, get mode() { return mode; }, openTreat };
})();
