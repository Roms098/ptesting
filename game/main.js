// Screens, saving, and the flow of a match.
{
  'use strict';
  // Chrome before 84 ignores `gap` in rows: measure it, and let style.css use margins there.
  { const t = document.createElement('div'); t.style.cssText = 'position:absolute;display:flex;flex-direction:column;row-gap:1px'; t.append(document.createElement('i'), document.createElement('i')); document.body.append(t); document.documentElement.classList.toggle('nogap', !t.scrollHeight); t.remove(); }
  const E = Engine, R = Rules, C = E.CREATURES, $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)];
  const TINT = Object.fromEntries([...E.CARDS, 'nod', 'egg', 'whelp'].map(k => [k, Ink.tint(k)]));
  // slip: how often the rival errs. What a win pays is in rules.js.
  const FOES = [
    { name: 'Nibs', face: 'sock', map: 'pillow', slip: 0.95, lv: 1, team: ['ticktock', 'dust', 'sock', 'rat', 'crumb', 'brolly', 'peeper', 'molar'], line: 'Chews ankles. Not very bright.' },
    { name: 'Gran Gristle', face: 'prickle', map: 'quilt', slip: 0.75, lv: 1, team: ['prickle', 'sprout', 'crumb', 'fish', 'waxy', 'kettle', 'molar', 'ticktock'], line: 'Wants a hug.' },
    { name: 'Boris Bulb', face: 'peeper', map: 'rug', slip: 0.6, lv: 1, team: ['peeper', 'ringer', 'jack', 'pins', 'waxy', 'molar', 'tv', 'web'], line: 'Never blinks. Keep out of his line of sight.' },
    { name: 'Mrs. Suds', face: 'tub', map: 'picnic', slip: 0.5, lv: 2, team: ['tub', 'brolly', 'crumb', 'knit', 'washer', 'fish', 'bin', 'rat'], line: 'You missed a spot.' },
    { name: 'The Pop Twins', face: 'jack', map: 'edge', slip: 0.4, lv: 2, team: ['jack', 'dust', 'ticktock', 'toast', 'sock', 'plug', 'hoover', 'crumb'], line: 'Everything they own explodes.' },
    { name: 'Count Drizzle', face: 'brolly', map: 'bog', slip: 0.3, lv: 3, team: ['brolly', 'moth', 'kite', 'sheet', 'fang', 'hat', 'manor', 'dust'], line: 'Comes in over the water.' },
    { name: 'Sister Sting', face: 'needle', map: 'rug', slip: 0.2, lv: 4, team: ['needle', 'knit', 'pins', 'doll', 'cuckoo', 'snip', 'coat', 'jack'], line: 'This will only hurt a lot.' },
    { name: 'Old Frosty', face: 'chill', map: 'hearth', slip: 0.1, lv: 5, team: ['chill', 'snow', 'toast', 'sock', 'nell', 'jack', 'plug', 'sheet'], line: 'Has been humming in the kitchen for years.' },
    { name: 'The Bedtime King', face: 'ted', map: 'quilt', slip: 0, lv: 6, team: ['bed', 'piano', 'ted', 'needle', 'rattle', 'washer', 'tub', 'coat'], line: 'He was yours once.' }
  ];
  FOES.forEach((f, i) => (f.gift = R.GIFTS[i]));
  const MAXLV = R.NUM.maxLv, price = R.price;

  // ---------- saving ----------
  // me: the save as the bank last reported it. Only the bank changes it. The match on the board stays on this device.
  let me = R.fresh(), match = null, ready = false, working = false;
  const KEY = 'dreadlings', store = Bank.put, blank = { mute: false, taught: false, timer: true }, prefs = { ...blank, ...(Bank.get(KEY + '-prefs') || (({ mute, taught }) => ({ mute, taught }))(Bank.get(KEY) || {})) };
  // Name, language, sound and tips. The server keeps them too: every new version of the game starts with empty storage on the phone.
  // `unsent` marks changes the server has not seen; until then this device is right, afterwards the server is.
  const savePrefs = () => { prefs.unsent = Date.now(); store(KEY + '-prefs', prefs); sendPrefs(); };
  async function sendPrefs() {
    if (!ready || Bank.where() !== 'server' || !prefs.unsent) return; const at = prefs.unsent, { unsent, ...rest } = prefs;
    try { await Bank.call('setPrefs', JSON.stringify(rest)); if (prefs.unsent === at) { delete prefs.unsent; store(KEY + '-prefs', prefs); } } catch (e) { console.warn('prefs', e.code, e.authorCode || ''); }
  }
  function takePrefs(text) {
    let kept = null; try { kept = JSON.parse(text); } catch { /* none yet */ }
    if (kept && typeof kept === 'object') { // what was changed here before the save arrived wins over it, one setting at a time
      const mine = prefs.unsent ? Object.fromEntries(Object.entries(prefs).filter(([k, v]) => blank[k] !== v)) : {};
      Object.assign(prefs, kept, mine); prefs.name = clean(prefs.name); store(KEY + '-prefs', prefs); speak(); Sfx.set(!prefs.mute, !prefs.quiet);
    } else if (prefs.named || prefs.lang || prefs.taught) prefs.unsent = prefs.unsent || Date.now();
    sendPrefs();
  }
  const clean = v => String(v || '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  // The phone's own language until the player picks one.
  const speak = () => { Lang.use(prefs.lang || Lang.guess()); }; speak();
  const reheard = () => { if (!prefs.lang && Lang.guess() !== Lang.now()) speak(); }; // the player changed it in the Builda app
  // A finished ladder match is kept until its reward has been paid.
  { const m = Bank.get(KEY + '-match'); if (m && m.s && m.s.v === 1 && ![...m.s.units.map(u => u.k), ...m.s.P.flatMap(p => [...p.hand, ...p.deck])].some(k => k && k !== 'nod' && !E.CARDS.includes(k)) && (!m.s.over || m.mode !== 'duel')) { if (E.MAPS[m.s.map]) match = m; else if (m.s.over) { m.s.map = 'quilt'; m.s.units = []; match = m; } } } // boards from before the redesign are gone
  // Every call can safely be repeated, so "Try again" sends the same one. Answers null if the player puts it off.
  async function bank(name, ...a) {
    if (working) return null; working = true; $('#busy').textContent = name === 'load' ? 'Loading your save' : 'Saving'; document.body.classList.add('working');
    try {
      for (;;) try { const r = await Bank.call(name, ...a); if (r.me) me = r.me; labels(); return r; } catch (e) {
        console.warn('bank', name, e.code, e.authorCode || '');
        if (e.code === 'rejected') { try { me = (await Bank.call('load')).me; labels(); } catch { ready = false; } return { refused: e.authorCode }; }
        Bank.drop(); const moved = e.code === 'session_replaced' || e.code === 'closed'; document.body.classList.remove('working');
        if (!await new Promise(ok => ask(`<h2>${moved ? 'Open somewhere else' : 'Can\u2019t reach your save'}</h2><p>${moved ? 'Dreadlings is running on another screen with your account.' : 'Check your connection, then try again.'}</p><div class="row"><button class="sign hot" data-a="yes"><b>${moved ? 'Play here' : 'Try again'}</b></button><button class="sign" data-a="no"><b>Later</b></button></div>`, { yes: () => ok(true), no: () => ok(false) }, 'end'))) { ready = false; labels(); return null; }
        document.body.classList.add('working');
      }
    } finally { working = false; document.body.classList.remove('working'); }
  }
  async function open() {
    const r = await bank('load'); if (!r || r.refused) return false; ready = true; setTimeout(checkIn); if (Bank.where() === 'server') takePrefs(r.prefs);
    // The server knows the latest match. An older one, or another account's, can't be finished any more.
    if (Bank.where() === 'server') Bank.call('mails').then(count).catch(e => console.warn('mails', e.code));
    if (match && match.mode !== 'duel' && !guest() && r.run !== undefined && r.run !== match.id) { match = null; store(KEY + '-match', null); }
    if (!$('#home').hidden) { home(); present(); } return true;
  }
  const need = f => async () => { if (ready || await open()) f(); };
  Bank.onReset = () => Bank.call('load').then(r => { me = r.me; labels(); if (!$('#album').hidden) album(); if (!$('#packs').hidden) packs(); }).catch(() => {});
  Sfx.set(!prefs.mute, !prefs.quiet);

  // ---------- pieces ----------
  // Tiers, from the rarity tables in rules.js. The name and one to four little ghosts on every card.
  const RARE = R.RARE, TIERS = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', 'ultra rare': 'Legendary', event: 'Event' };
  const rarity = k => Object.keys(RARE).find(r => RARE[r].includes(k)), pips = r => !r ? '' : `<span class="tier" data-r="${r}" title="${TIERS[r]}">${r === 'event' ? '' : ic('crew').repeat(Object.keys(TIERS).indexOf(r) + 1)}<b>${TIERS[r]}</b></span>`;
  const ic = n => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`, lvOf = k => me.lv[k] || 1;
  // next: [copies held, copies needed, coins] for the next level.
  const card = (k, { lv, next, cls = '', attr = '', cost = 1 } = {}) => `<button class="card ${cls}${next ? ' grows' : ''}" data-r="${rarity(k)}" style="--t:${TINT[k]}" ${attr}><img src="${Art.creature(k)}" alt="">${cost ? `<span class="cost">${C[k].cost}</span>` : ''}${lv ? `<span class="lv">Lv ${lv}</span>` : ''}<span class="nm">${C[k].name}</span>${pips(rarity(k))}${next ? `<span class="nx">${next[1] ? `<span class="${next[0] < next[1] ? '' : 'can'}">${ic('cards')}${next[0]}/${next[1]}</span>` : ''}<span class="${me.candy < next[2] ? '' : 'can'}">${ic('candy')}${next[2]}</span></span>` : ''}</button>`;
  const stats = (k, hp, atk, cost) => `<div class="stats">${cost ? `<span class="k" title="Puzzle pieces to summon">${ic('key')}${C[k].cost}</span>` : ''}<span class="h" title="Health">${ic('hp')}${hp}</span><span class="a" title="Attack">${ic('atk')}${atk}</span><span class="m" title="Move">${ic('mv')}${C[k].mv}</span>${C[k].rng ? `<span class="r" title="Range">${ic('rng')}${C[k].rng > 1 ? `Range ${C[k].rng}` : 'Melee'}</span>` : ''}</div>`;
  // The player's avatar: any creature they own. It is their portrait and is sealed inside their shard. Kept on this device.
  const avatar = () => me.own.includes(prefs.face) ? prefs.face : me.team[0];
  const face = k => `<div class="face" style="--t:${TINT[k]}"><img src="${Art.creature(k)}" alt=""></div>`;
  const dlg = $('#dlg');
  function ask(html, on = {}, cls = '') { dlg.className = cls; dlg.innerHTML = html; dlg.classList.toggle('pic', !!dlg.querySelector(':scope > img')); dlg.classList.toggle('won', !!dlg.querySelector('.loot .card')); dlg.oncancel = e => { if (cls === 'end') e.preventDefault(); }; dlg.onclick = e => { const b = e.target.closest('[data-a]'); if (b) { Sfx.play('tap'); dlg.close(); (on[b.dataset.a] || (() => {}))(); } }; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
  function show(id) { if (id !== 'album') forming = null; $$('.screen').forEach(s => (s.hidden = s.id !== id)); Sfx.song(id === 'match' ? 'fight' : 'room'); if (id !== 'match') Scene.stop(); if (id === 'home') setTimeout(present); ({ home, album, packs, ladder, missions, event, ranks, mail }[id] || (() => {}))(); }
  // One button, three steps: everything, effects only, silence.
  const heard = () => prefs.mute ? 'Sound off' : prefs.quiet ? 'Music off' : 'Sound on';
  const mute = () => { if (prefs.mute) prefs.mute = prefs.quiet = false; else if (prefs.quiet) prefs.mute = true; else prefs.quiet = true; Sfx.set(!prefs.mute, !prefs.quiet); savePrefs(); labels(); Sfx.play('tap'); };
  const WAVES = { 'Sound on': 'M15 7c4 1 4 9 0 10v-3c1-1 1-3 0-4V7Zm0-4c9 1 9 17 0 18v-2.500c6-1 6-12 0-13V3Z', 'Music off': 'M15 7c4 1 4 9 0 10v-3c1-1 1-3 0-4V7Z', 'Sound off': 'M15 9.500l1.700-1.700 2.300 2.300 2.300-2.300L23 9.500 20.700 12l2.300 2.500-1.700 1.700-2.300-2.300-2.300 2.300-1.700-1.700 2.300-2.500Z' };
  const labels = () => { $('.sign.mute').innerHTML = `<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><path d="M2 8h5l6-5v18l-6-5H2V8Z${WAVES[heard()]}"/></svg>`; $('.sign.mute').setAttribute('aria-label', heard()); $$('[data-candy]').forEach(b => (b.textContent = ready ? me.candy : '\u2026'));  };

  // ---------- home: a bedroom, with something under the bed ----------
  const SPOTS = { play: [800, 622], album: [258, 584], ladder: [1322, 612], duel: [1300, 712], help: [196, 712], resume: [800, 740], packs: [1070, 738], missions: [446, 738], post: [800, 436], ranks: [258, 480] };
  // A Santa hat, `w` wide, its rim centred on (x, y). Pass a negative `w` for a creature that looks left.
  const HAT = [['M330 440L316 330L300 262L268 262L232 316L186 300L204 226L262 152L350 104L440 104L508 150L560 236L588 330L600 408L470 372Z', '#d8323a', 'M330 440L316 330L300 262L268 262L232 316L186 300L196 262L250 224L300 206L340 240L356 320L372 420Z', '#8f1a2c'],
    ['M300 470L286 430L306 396L340 392L364 362L404 366L436 338L474 352L516 340L548 366L590 366L614 398L640 414L642 454L618 478L584 470L552 448L512 452L478 448L440 458L406 446L382 466L352 468L332 490Z', '#fbf6ea', 'M300 470L332 490L352 468L382 466L406 446L440 458L478 448L512 452L552 448L584 470L618 478L642 454L640 436L606 450L560 424L516 428L476 406L436 418L398 412L370 440L336 444Z', '#c9bfae'],
    ['M148 300L150 262L182 244L214 236L246 256L262 288L254 324L260 350L226 370L194 372L166 358L142 340Z', '#fbf6ea', 'M142 340L166 358L194 372L226 370L260 350L256 336L222 346L186 340L158 316Z', '#c9bfae']];
  const santa = (x, y, w, turn = 0) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${w / 500} ${Math.abs(w) / 500}) translate(-465 -420)" stroke-linejoin="round">${HAT.map(([d, c, s, k]) => `<path d="${d}" fill="${c}"/><path d="${s}" fill="${k}"/><path d="${d}" fill="none" stroke="#15100f" stroke-width="30"/>`).join('')}</g>`;
  // Lights on a wire that sags between the points given.
  const lights = pts => { let wire = '', bulbs = '', n = 0; for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = pts[i], [c, d] = pts[i + 1], q = [(a + c) / 2, Math.max(b, d) + 46]; wire += `M${a} ${b}Q${q[0]} ${q[1]} ${c} ${d}`; for (const t of [0.12, 0.37, 0.63, 0.88]) { const u = 1 - t, x = u * u * a + 2 * u * t * q[0] + t * t * c, y = u * u * b + 2 * u * t * q[1] + t * t * d, k = ['#ff5a4a', '#ffd23f', '#58d86a', '#4aa8ff'][n % 4]; bulbs += `<g class="bulb b${n++ % 2}"><circle cx="${x}" cy="${y + 13}" r="24" fill="${k}" opacity=".25"/><path d="M${x - 8} ${y + 5}h16q5 14-8 24q-13-10-8-24Z" fill="${k}" stroke="#15100f" stroke-width="5"/><path d="M${x - 6} ${y - 2}h12v8h-12Z" fill="#2c5a3a"/></g>`; } } return `<path d="${wire}" fill="none" stroke="#1c3a28" stroke-width="6"/>${bulbs}`; };
  const xmas = Sfx.festive(); document.documentElement.classList.toggle('xmas', xmas);
  function room() {
    const { p, f, l, o, b, dot } = Art, im = (k, x, y, w, extra = '') => `<image href="${Art.creature(k)}" x="${x}" y="${y}" width="${w}" height="${w}" ${extra}/>`;
    const eyes = (x, y, r, c) => `<g class="eyes">${dot(x, y, r, c)}${dot(x + r * 2.7, y - r * 0.3, r, c)}${dot(x + r * 0.3, y, r * 0.4)}${dot(x + r * 3, y - r * 0.3, r * 0.4)}</g>`;
    const blocks = [[1210, 470, 96, '#b8322e', 'D'], [1308, 474, 92, '#2f7f8c', 'R'], [1402, 468, 98, '#c8861f', 'E'], [1256, 376, 94, '#5f9a34', 'A'], [1352, 380, 90, '#7a48c0', 'D'], [1304, 288, 90, '#c85a2a', '!']];
    $('#room').innerHTML = `<defs>
      <radialGradient id="g1" cx=".5" cy=".82" r=".62"><stop offset="0" stop-color="#6a2436"/><stop offset=".45" stop-color="#33203f"/><stop offset="1" stop-color="#120d22"/></radialGradient>
      <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd257"/><stop offset=".45" stop-color="#ff7a1c"/><stop offset="1" stop-color="#8f1f1c"/></linearGradient>
      <radialGradient id="g3"><stop offset="0" stop-color="#ff9a2e" stop-opacity=".75"/><stop offset="1" stop-color="#ff7a1c" stop-opacity="0"/></radialGradient>
      <linearGradient id="g4" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a1030"/><stop offset="1" stop-color="#0c0410"/></linearGradient>
      <linearGradient id="g5" x1=".8" y1="0" x2=".2" y2="1"><stop offset="0" stop-color="#8fb0ff" stop-opacity=".42"/><stop offset="1" stop-color="#6f8fff" stop-opacity="0"/></linearGradient>
<linearGradient id="n-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b4a78"/><stop offset=".25" stop-color="#6b3f3a"/><stop offset="1" stop-color="#8a4a2a"/></linearGradient><linearGradient id="n-quilt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f1838"/><stop offset=".55" stop-color="#9c2433"/><stop offset="1" stop-color="#f0602c"/></linearGradient><linearGradient id="n-pil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfd6f2"/><stop offset="1" stop-color="#8f86a8"/></linearGradient><linearGradient id="n-leg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a2a2a"/><stop offset="1" stop-color="#b85a2a"/></linearGradient><linearGradient id="n-clo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a35d8"/><stop offset=".6" stop-color="#3a1470"/><stop offset="1" stop-color="#1a0834"/></linearGradient><linearGradient id="n-doorL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2c2140"/><stop offset="1" stop-color="#6a4488"/></linearGradient><linearGradient id="n-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c1620"/><stop offset=".5" stop-color="#150a12"/></linearGradient><linearGradient id="n-spill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffc04a" stop-opacity=".95"/><stop offset="1" stop-color="#ff6a1c" stop-opacity="0"/></linearGradient>
<radialGradient id="n-cold"><stop offset="0" stop-color="#6f8fff" stop-opacity=".5"/><stop offset="1" stop-color="#6f8fff" stop-opacity="0"/></radialGradient><radialGradient id="n-red"><stop offset="0" stop-color="#ff4a2c" stop-opacity=".8"/><stop offset="1" stop-color="#ff4a2c" stop-opacity="0"/></radialGradient><radialGradient id="n-vio"><stop offset="0" stop-color="#9a48ff" stop-opacity=".6"/><stop offset="1" stop-color="#9a48ff" stop-opacity="0"/></radialGradient><radialGradient id="n-warm"><stop offset="0" stop-color="#ffe07a" stop-opacity=".9"/><stop offset="1" stop-color="#ff9a2e" stop-opacity="0"/></radialGradient>
<radialGradient id="n-vig" cx=".5" cy=".6" r=".72"><stop offset=".55" stop-color="#04020a" stop-opacity="0"/><stop offset="1" stop-color="#04020a" stop-opacity=".82"/></radialGradient><filter id="n-b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="12"/></filter><filter id="n-s" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter></defs>
      <g stroke-linejoin="round" stroke-linecap="round"><rect x="-600" y="-500" width="2800" height="1900" fill="url(#g1)"/>
      ${[...Array(24)].map((_, i) => f(`M${-440 + i * 108} -500l54 0l-6 1090l-42 0Z`, i % 2 ? '#ffffff08' : '#00000018')).join('')}
      ${f('M-600 588L2200 588V1500H-600Z', 'url(#n-floor)')}${[...Array(17)].map((_, i) => l(`M${800 + (i - 8) * 110} 588L${800 + (i - 8) * 330} 1100`, '#0a0509', 5)).join('')}${l('M-600 588H2200', '#150b20', 9)}
<ellipse cx="960" cy="180" rx="420" ry="330" fill="url(#n-cold)"/><g transform="translate(-52 0)">      ${p('M930 60L1120 40L1132 262L936 270Z', '#1c2a58', 12)}<ellipse cx="1046" cy="128" rx="110" ry="104" fill="url(#n-red)"/>${dot(1046, 128, 46, '#ff5a34')}${dot(1032, 116, 9, '#d8361c')}${dot(1062, 140, 12, '#d8361c')}${l('M1130 236Q1086 214 1062 166M1092 208L1052 214M1078 190L1090 142M1062 166L1030 150M1062 166L1070 128', '#0a0508', 7)}${dot(970, 108, 3, '#fff')}${dot(992, 190, 4, '#fff')}${dot(1096, 214, 3, '#fff')}${l('M1028 50L1034 266M932 166L1128 152', '#4a2c22', 11)}${l('M930 60L1120 40L1132 262L936 270Z', '#4a2c22', 9)}
</g>${f('M884 270L1080 262L760 800L200 800Z', 'url(#g5)')}<ellipse cx="250" cy="380" rx="300" ry="330" fill="url(#n-vio)"/>      ${b('M90 128L400 104L408 610L84 622Z', 'url(#n-doorL)', '#1c1230', 9, -14, -10)}${p('M122 162L370 142L376 588L116 596Z', 'url(#n-clo)', 8)}
      ${b('M120 160L204 118L210 650L112 598Z', 'url(#n-doorL)', '#24163a', 8, -10, -8)}${o(190, 392, 9, '#ffc83a')}${b('M372 140L456 108L462 636L378 590Z', 'url(#n-doorL)', '#24163a', 8, -10, -8)}
      <g fill="#05030699">${f('M700 238C690 120 640 60 604 -60C652 -10 676 30 700 74C690 -20 672 -90 676 -190C706 -100 726 -40 740 62C752 -30 764 -110 800 -196C798 -90 790 -20 784 74C814 10 840 -34 892 -84C862 0 830 80 822 150C850 124 880 108 926 104C880 140 846 190 830 240Z', '#050306b0')}</g>
      ${f('M452 300Q452 220 520 226L1070 220Q1146 216 1146 300L1150 520L448 520Z', '#04020a').replace('<path', '<path filter="url(#n-b)" opacity=".6"')}${b('M470 300Q470 236 520 242L1070 236Q1126 232 1126 300L1130 470L468 470Z', 'url(#n-wood)', '#2c1828', 10, -10, -10)}${l('M560 262V440M680 258V440M800 256V440M920 256V440M1040 256V440', '#2c1814', 7)}
      ${l('M850 262L826 318M880 258L852 326M910 256L884 320M938 258L916 308', '#1a0c0a', 7)}
      ${b('M560 372Q556 326 616 332L760 330Q806 328 802 380Q800 424 756 420L604 422Q562 424 560 372Z', 'url(#n-pil)', '#6a6488', 8)}${b('M830 374Q826 328 882 332L1010 330Q1060 330 1054 378Q1052 422 1010 420L872 420Q832 424 830 374Z', 'url(#n-pil)', '#6a6488', 8)}
      <ellipse cx="800" cy="690" rx="760" ry="230" fill="url(#g3)"/><path d="M462 700L1136 700L1420 900H180Z" fill="url(#n-spill)" filter="url(#n-b)"/>${p('M478 520L1122 520L1136 700L462 700Z', 'url(#g2)', 0)}<ellipse cx="800" cy="680" rx="330" ry="130" fill="url(#n-warm)"/>
      <g fill="#1c0a14">${f('M520 700Q512 600 566 596Q620 600 612 700ZM548 604l-14-34 28 22ZM590 602l18-30-34 20Z', '#1c0a14')}${f('M990 700Q980 566 1046 562Q1110 570 1100 700ZM1010 588q-30-30-12-44q24 6 26 32ZM1080 584q34-22 22-42q-26 2-32 30Z', '#1c0a14')}${f('M880 700q-8-60 30-62q40 2 34 62Z', '#1c0a14')}</g>
      
      ${b('M436 430Q800 384 1164 430L1178 560Q1150 520 1122 556Q1090 516 1052 560Q1010 520 972 560Q930 522 890 562Q850 522 808 560Q766 520 722 562Q684 520 640 560Q604 520 562 560Q520 518 486 560Q452 528 424 562Z', 'url(#n-quilt)', '#4a0f22', 10, -10, -12)}${[540, 620, 700, 900, 980, 1060].map(x => l(`M${x} ${436 - (400 - Math.abs(x - 800)) / 14}Q${x + (x - 800) * .04} 480 ${x + (x - 800) * .06} 520`, '#2a0818', 16)).join('').replace(/<path/g, '<path filter="url(#n-s)" opacity=".5"')}${l('M440 434Q800 390 1160 434', '#c8b0ff', 5).replace('<path', '<path opacity=".55"')}
      ${[[520, 470], [650, 448], [790, 440], [930, 448], [1070, 468]].map(([x, y]) => f(`M${x} ${y}l9 18 20 3-15 14 4 20-18-10-18 10 4-20-15-14 20-3Z`, '#ffc45a').replace('<path', '<path opacity=".55"')).join('')}
      ${b('M452 440L484 436L488 716L450 716ZM1116 436L1148 440L1152 716L1112 716Z', 'url(#n-leg)', '#2c1828', 9)}
      ${blocks.map(([x, y, s, c, t]) => `<g>${b(`M${x} ${y}h${s}v${s}h${-s}Z`, c, '#2a1430', 8, -10, -10)}<text x="${x + s / 2}" y="${y + s * 0.74}" font-family="Londrina Solid, Arial Black" font-weight="900" font-size="66" text-anchor="middle" fill="#f6ecd0" stroke="#15100f" stroke-width="7" paint-order="stroke">${t}</text></g>`).join('')}
      <g opacity=".55">${l('M400 -260L560 -120M400 -260L470 -60M400 -260L620 -210M452 -110Q462 -160 510 -164Q520 -210 556 -224M428 -178Q438 -206 462 -206Q466 -230 486 -240M1200 -260L1060 -130M1200 -260L1130 -80M1200 -260L1000 -220M1148 -126Q1136 -170 1096 -164Q1090 -206 1054 -232', '#b9b0b8', 3)}</g>
      ${im('ticktock', 1288, 172, 126)}${f('M1380 742h230v20h-230Z', '#04020a').replace('<path', '<path filter="url(#n-s)" opacity=".7"')}${im('ted', 1428, 500, 240, 'transform="translate(3096 0) scale(-1 1)"')}
      ${!xmas ? '' : f('M922 268q18-20 40-12q20-22 48-8q26-18 50-2q30-18 52 2q24-8 30 14l-4 12L926 284Z', '#f4f8ff') + l('M922 268q18-20 40-12q20-22 48-8q26-18 50-2q30-18 52 2q24-8 30 14', '#15100f', 5) + santa(1352, 204, 76, 4) + santa(1520, 568, -98, 8)}</g><rect x="-600" y="-500" width="2800" height="1900" fill="url(#n-vig)"/>`;
    $('#live').innerHTML = `${eyes(272, 396, 11, '#fff')}${eyes(552, 634, 9, '#ffe45c')}${eyes(1026, 606, 12, '#fff')}${eyes(898, 664, 6, '#ff5a3a')}${xmas ? lights([[474, 262], [690, 238], [910, 234], [1122, 262]]) : ''}`; // apart from the room, so that a blink never redraws it
    lay();
  }
  function lay() {
    const w = innerWidth, h = innerHeight, tall = w < h, r = $('#room'), vb = tall ? [400, -260, 800, 1500] : [0, 0, 1600, 800];
    for (const e of [r, $('#live')]) { e.setAttribute('viewBox', vb.join(' ')); e.setAttribute('preserveAspectRatio', 'xMidYMid slice'); }
    const s = Math.max(w / vb[2], h / vb[3]);
    for (const k in SPOTS) { const b = $('.sign.' + k), x = w / 2 + (SPOTS[k][0] - vb[0] - vb[2] / 2) * s, y = h / 2 + (SPOTS[k][1] - vb[1] - vb[3] / 2) * s, m = b.offsetWidth / 2 + 12; b.style.left = Math.max(m, Math.min(w - m, x)) + 'px'; b.style.top = Math.max(40, Math.min(h - 34, y)) + 'px'; }
    // Landscape: the bottom row must not touch. Long words first get smaller, then lose their picture. An unfinished match makes Play give way.
    const nav = $('#home nav'), W = b => b.offsetWidth, two = !$('.sign.resume').hidden, play = $('.sign.play'); nav.className = two ? 'two' : ''; if (tall) return;
    if (two) play.style.top = h / 2 + (578 - vb[3] / 2) * s + 'px';
    const post = $('.sign.post'), lean = W(post) * 0.03 + 4; post.style.top = Math.min(parseFloat(post.style.top), parseFloat(play.style.top) - (play.offsetHeight + post.offsetHeight) / 2 - lean) + 'px'; // the letter leans, and never lies on Play
    const mid = Math.max(W(play), two ? W($('.sign.resume')) : 0), cx = w / 2, sides = [[$('.sign.help'), $('.sign.missions')], [$('.sign.packs'), $('.sign.duel')]], room = (w - mid) / 2 - 24;
    for (const k of ['', 'snug', 'snug bare', 'snug bare tiny']) { nav.className = (two ? 'two ' : '') + k; if (sides.every(([a, b]) => W(a) + W(b) + 6 <= room)) break; }
    sides.forEach(([a, b], i) => { const x0 = i ? cx + mid / 2 + 14 : 10, gap = room - W(a) - W(b), want = parseFloat(a.style.left), l = Math.max(x0 + W(a) / 2, Math.min(x0 + W(a) / 2 + gap - 6, want)); a.style.left = l + 'px'; b.style.left = Math.max(l + W(a) / 2 + 6 + W(b) / 2, Math.min(x0 + room - W(b) / 2, parseFloat(b.style.left))) + 'px'; });
  }
  const ICON = { ranks: '<path d="M7 3h10v3h4c0 5-2 7-5 7-1 2-2 2-3 3v3h4v3H7v-3h4v-3c-1-1-2-1-3-3-3 0-5-2-5-7h4V3Zm-2 5c0 2 1 3 2 3V8H5Zm14 0h-2v3c1 0 2-1 2-3Z"/>', packs: '<path d="M4 4l2-2 2 2 2-2 2 2 2-2 2 2 2-2 2 2v18H4V4Zm4 7a2.200 2.200 0 1 0 .1 0Zm7 0a2.200 2.200 0 1 0 .1 0ZM8 17h8v2H8v-2Z" fill-rule="evenodd"/>', missions: '<path d="M5 2h14v20H5V2Zm2 6 2 3 4-5-1.500-1L9 8 8 6.500 7 8Zm7 0v2h3V8h-3Zm-7 7 2 3 4-5-1.500-1L9 15l-1-1.500L7 15Zm7 0v2h3v-2h-3Z" fill-rule="evenodd"/>', ladder: '<path d="M5 1h3v4h8V1h3v22h-3v-4H8v4H5V1Zm3 7v3h8V8H8Zm0 6v3h8v-3H8Z" fill-rule="evenodd"/>', duel: '<path d="M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm10 0a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM1 21c0-6 2-9 6-9 2 0 4 1 5 3 1-2 3-3 5-3 4 0 6 3 6 9H1Z"/>', help: '<path d="M7 8c0-4 2-6 5.500-6S18 4 18 7.500c0 4-4 4-4 7.500h-4c0-5 4-5 4-7.500C14 6 11 5.500 11 8H7Zm3 9h4v4h-4v-4Z"/>', album: '<use href="#i-crew"/>' };
  for (const k in ICON) $('.sign.' + k).insertAdjacentHTML('afterbegin', `<svg class="ic" viewBox="0 0 24 24" fill="currentColor">${ICON[k]}</svg>`);
  $('.sign.tongue').innerHTML = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200"><path d="M12 2a10 10 0 1 0 .1 0ZM2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20M4 7h16M4 17h16"/></svg>';
  const nextFoe = () => Math.min(me.won, FOES.length - 1);
  $('#soon img').src = Art.creature('gift'); $('#soon').onclick = () => { Sfx.play('tap'); need(() => show('event'))(); };
  function home() { reheard(); labels(); $('#go-name b').textContent = prefs.name || 'Your name'; $('#next-foe').textContent = ready ? 'vs ' + FOES[nextFoe()].name : ''; const n = ready ? R.MISSIONS.filter((m, i) => m.stat !== 'gifts' && ripe(i)).length : 0, g = ready ? GIFTS.filter(ripe).length : 0; $('#gifts').hidden = !g; $('#gifts').textContent = g; $('#soon').hidden = !R.event() && !(ready && GIFTS.some(due)); $('#todo').hidden = !n; $('#todo').textContent = n; $('#go-resume').hidden = !match; $('#soon').className = match ? 'tight' : ''; $('#go-resume b').textContent = match && match.s.over ? 'Collect your reward' : 'Continue match'; lay(); }

  // ---------- album ----------
  const ABIL = { scorch: 'Dragon fire', lay: 'Bone call', boom: 'Last alarm', poison: 'Mouldy bite', fly: 'Wings', thorns: 'Thorns', heal: 'Warm glow', lob: 'Bomb toss', shove: 'Shove', drain: 'Blood draw', freeze: 'Deep freeze', sweep: 'Tentacle sweep', tough: 'Padding', snare: 'Sticky web', pull: 'Long cord', chain: 'Short circuit', finish: 'Last cut', reflect: 'Seven years\u2019 bad luck', hatch: 'Something in the coats', gobble: 'Midnight feast', grow: 'Fast roots', dodge: 'Nobody under there', rage: 'Losing patience', twice: 'Two o\u2019clock', burn: 'Dark setting', guard: 'Lid up', quake: 'Final chord', sneak: 'Out of reach', undead: 'Not quite gone', pierce: 'Full steam', ambush: 'By the door', weaken: 'Bad reception', swap: 'Switcheroo', storm: 'Whiteout', fling: 'Spin cycle', curse: 'Curse of the last sheet', turn: 'Join the sleepwalk', charge: 'Full tilt', pair: 'Mount up', vamp: 'Counts you', raise: 'Returned item', rewind: 'Rewind', grave: 'More bones' }; Scene.names = ABIL;
  const grows = k => me.own.includes(k) && lvOf(k) < MAXLV && me.candy >= price(lvOf(k)) && (me.copies[k] || 0) >= R.need(lvOf(k), k);
  let sel = 'sock', swapping = false, tab = 'mine', flipped = false;
  let forming = null; // the team tutorial, while it runs
  function album() {
    labels(); const all = E.CARDS.slice().sort((a, b) => C[a].cost - C[b].cost), mine = tab === 'mine', list = mine ? all.filter(k => me.own.includes(k)) : all;
    const pic = k => { const own = me.own.includes(k); return card(k, { lv: mine ? lvOf(k) : 0, next: mine && lvOf(k) < MAXLV ? [me.copies[k] || 0, R.need(lvOf(k), k), price(lvOf(k))] : 0, attr: `data-k="${k}" aria-pressed="${k === sel}"`, cls: (own ? '' : 'locked ') + (mine && me.team.includes(k) ? 'mate ' : '') + (mine && grows(k) ? 'up' : '') }); };
    const costs = [...new Set(list.map(k => C[k].cost))], y = $('#shelf').scrollTop, note = $('#album-note');
    note.className = swapping ? 'warn' : ''; note.textContent = swapping ? `Tap the teammate ${C[sel].name} should replace.` : mine ? 'Eight creatures make a team.' : 'Dark cards are ones you have not found yet.';
    $('#rail').innerHTML = costs.map(c => `<button data-cost="${c}" aria-label="Creatures that cost ${c}">${c}</button>`).join('');
    $('#shelf').className = swapping ? 'swap' : ''; $('#shelf').innerHTML = (mine ? `<h3 class="mine"><span>Your team</span><button class="sign" id="auto"><b>Auto team</b></button></h3><div class="grid team">${me.team.map(pic).join('')}</div>` : '') + costs.map(c => `<h3 class="rule" id="cost-${c}"><span>${ic('key')}${c}</span></h3><div class="grid">${list.filter(k => C[k].cost === c).map(pic).join('')}</div>`).join(''); $('#shelf').scrollTop = y;
    $('#tab-mine').setAttribute('aria-pressed', mine); $('#tab-all').setAttribute('aria-pressed', !mine); $('#tab-mine small').textContent = me.own.length; $('#tab-all small').textContent = all.length;
    const own = me.own.includes(sel), lv = mine && own ? lvOf(sel) : 1, st = E.stat(sel, lv), from = FOES.find(f => f.gift === sel), up = E.stat(sel, lv + 1), c = C[sel];
    const front = `<h3>${c.name}</h3><img src="${Art.creature(sel)}" alt="">${stats(sel, st.hp, st.atk, 1)}<p>${c.text}</p><footer><span>${pips(rarity(sel))}</span><span>Lv ${lv}</span></footer>`;
    const back = `<h3>${c.trick || ABIL[c.ab] || 'No ability'}</h3><p>${c.ab ? c.text : 'Relies on teeth.'}</p><h4>${{ undead: 'Undead', ghost: 'Ghost', machine: 'Machine' }[c.fam] || 'Creature'}</h4><p>${c.fam === 'ghost' ? 'Its curse deals 60 to whoever smashes it. Poison hurts it 1.75 times as much.' : c.fam ? 'Can\u2019t be poisoned.' : 'No special rules.'}${E.powered(sel) ? ' Can be electrified.' : ''}</p><p class="lore">${Lore[sel]}</p>`;
    // Not met yet: a shadow, with nothing to read but the name, the cost and how rare it is.
    const q = (n, i) => `<span class="${n}">${ic(i)}?</span>`, shade = `<div class="flip shade" data-r="${rarity(sel)}" style="--t:#6a6470"><span class="big"><h3>${c.name}</h3><img src="${Art.creature(sel)}" alt=""><div class="stats"><span class="k" title="Puzzle pieces to summon">${ic('key')}${c.cost}</span>${q('h', 'hp')}${q('a', 'atk')}${q('m', 'mv')}${q('r', 'rng')}</div><p>Get this card to see what it does.</p><footer><span>${pips(rarity(sel))}</span></footer></span></div>`;
    $('#detail').innerHTML = (own ? `<button class="flip ${flipped ? 'over' : ''}" id="flip" aria-label="Turn the card over" data-r="${rarity(sel)}" style="--t:${TINT[sel]}"><span class="big">${front}</span><span class="big back">${back}</span></button><small class="tip">Tap the card to turn it over</small>` : shade) + (!own ? `<p>${from ? `Beat ${from.name} on the ladder to win this one, or find it in a pack.` : R.RARE.event.includes(sel) ? 'The last reward of the Christmas event.' : 'Find this one in a pack.'}</p>` : !mine ? '' :
      (lv < MAXLV ? `<button class="sign green" id="lvup" ${grows(sel) ? '' : 'disabled'}><b>Level ${lv + 1} for ${ic('candy')}${price(lv)}</b></button><small class="tip">${R.need(lv, sel) ? `Copies: ${me.copies[sel] || 0} of ${R.need(lv)}. Doubles from packs add ${R.NUM.copies[ODDS.indexOf(rarity(sel))]}. Every level needs more copies and coins.` : 'This card needs only coins to level up.'}</small><small class="tip">Health ${st.hp} to ${up.hp}, attack ${st.atk} to ${up.atk}</small>` : '<p>Fully grown.</p>') + (me.team.includes(sel) ? '' : `<button class="sign" id="swap"><b>${swapping ? 'Cancel swap' : 'Put in team'}</b></button>`) + (avatar() === sel ? '<small class="tip">This is your avatar</small>' : '<button class="sign" id="me"><b>Use as avatar</b></button>'));
    guide();
  }
  $('#album').addEventListener('click', async e => {
    const c = e.target.closest('[data-k]'), r = e.target.closest('[data-cost]'), t = e.target.closest('[data-tab]');
    if (c) { Sfx.play('card'); const k = c.dataset.k; if (swapping && me.team.includes(k)) { if (!await bank('setTeam', me.team.map(t => t === k ? sel : t))) return; swapping = false; } else { sel = k; swapping = flipped = false; } album(); }
    else if (r) { Sfx.play('tap'); $('#shelf').scrollTo({ top: $('#cost-' + r.dataset.cost).offsetTop - 8, behavior: 'smooth' }); }
    else if (t) { Sfx.play('tap'); tab = t.dataset.tab; swapping = false; if (tab === 'mine' && !me.own.includes(sel)) sel = me.team[0]; $('#shelf').scrollTop = 0; album(); }
    else if (e.target.closest('#flip')) { Sfx.play('card'); flipped = !flipped; $('#flip').classList.toggle('over', flipped); }
    else if (e.target.closest('#lvup') && grows(sel)) { const r = await bank('levelUp', sel, lvOf(sel) + 1); if (!r) return; Sfx.play(r.refused ? 'no' : 'win'); album(); }
    else if (e.target.closest('#auto')) { Sfx.play('tap'); autoTeam(); }
    else if (e.target.closest('#me')) { prefs.face = sel; savePrefs(); Sfx.play('win'); album(); }
    else if (e.target.closest('#swap')) { swapping = !swapping; Sfx.play('tap'); album(); if (swapping) $('#shelf').scrollTop = 0; }
  });

  // ---------- packs: bought with coins won in matches, never money ----------
  const ODDS = R.ODDS;
  const PACKS = [
    { name: 'Crumpled pack', face: 'crumb', t: '#c9403a', note: 'One card, a bit squashed.' },
    { name: 'Sticky pack', face: 'jack', t: '#2f7fd6', note: 'Do not ask what the stain is.' },
    { name: 'Cursed pack', face: 'ted', t: '#8a3fc4', note: 'The first one always holds a Legendary.' },
    { name: 'Burning pack', face: 'kite', t: '#1f8f6a', note: 'The last card is always Rare or better.' }
  ].map((p, i) => ({ ...p, ...R.PACKS[i] })), SHELF = [0, 1, 3, 2]; // the shop, from Common up to Cursed
  let turned = -1;
  // Test coins: only in a Builda draft or on a plain test page. Never in the published game, even if it had to save on the phone.
  const testing = () => Bank.where() === 'device' && (!window.Builda || ['draft', 'local_mock'].includes(Builda.runtime.environment()));
  function packs() {
    labels(); $('#gift').hidden = !testing(); $('#stall').innerHTML = SHELF.map(i => [PACKS[i], i]).map(([p, i]) => `<div class="pack" style="--t:${p.t}">${me.firsts.includes(i) ? '' : !p.first ? `<i class="sure">${TIERS.common}</i>` : `<i class="sure">First one: ${Object.values(TIERS)[p.first]}${p.first < 3 ? ' or better' : ''}</i>`}<button class="wrap ${turned === i ? 'over' : ''}" data-turn="${i}" aria-label="${p.name}: see the odds"><span class="fr"><img src="${Art.creature(p.face)}" alt=""><b>${p.name}</b></span><span class="bk"><strong>${p.n === 1 ? '1 card' : p.n + ' cards'}</strong>${ODDS.map((r, j) => `<em><span>${pips(r)}</span><span>${p.odds[j]}%</span></em>`).join('')}<small>${p.note}</small></span></button><button class="sign ${me.candy < p.price ? '' : 'green'}" data-buy="${i}" ${me.candy < p.price ? 'disabled' : ''}>${ic('candy')}<b>${p.price}</b></button></div>`).join('');
  }
  $('#gift').onclick = async () => { if (!working && testing() && await bank('gift')) { Sfx.play('card'); packs(); } };
  async function buy(i) {
    const p = PACKS[i]; if (me.candy < p.price || working) return;
    const r = await bank('buyPack', i, packId()); if (!r) return; packs(); if (r.refused) return Sfx.play('no'); reveal(p, r.got, () => buy(i));
  }
  const packId = () => 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  // `still` shows the same cards again without turning them over, after one of them joined the team.
  function reveal(p, cards, again, still) {
    if (!still) Sfx.play('summon'); const got = cards.map(({ k, from, n }) => !from ? [k, 'New!', 'new'] : [k, n ? `+${n} copies` : `Fully grown: ${R.NUM.full} coins`, '']);
    const join = (k, c) => c ? me.team.includes(k) ? '<small class="in">In your team</small>' : `<button class="sign put" data-a="put-${k}"><b>Put in team</b></button>` : '', on = { more: again };
    for (const [k, , c] of got) if (c) on['put-' + k] = () => replace(k, () => reveal(p, cards, again, true));
    ask(`<h2>${p.name}</h2><div id="cards" class="${still ? 'still' : ''}">${got.map(([k, t, c], j) => `<div class="got" style="--i:${j}"><div class="turn">${card(k, { attr: `tabindex="-1"` })}<span class="down">${ic('key')}</span></div><p class="${c}">${t}</p>${join(k, c)}</div>`).join('')}</div><div class="row">${again && me.candy >= p.price ? `<button class="sign green" data-a="more"><b>Another for ${p.price}</b></button>` : ''}<button class="sign hot" data-a="ok"><b>Keep them</b></button></div>`, on, 'haul');
    if (!still) got.forEach(([, , c], j) => setTimeout(() => dlg.open && Sfx.play(c ? 'win' : 'card'), j * 450 + 500));
  }
  const eight = (team, tap) => `<div class="grid eight">${team.map(k => card(k, { lv: lvOf(k), attr: tap ? `data-a="out-${k}"` : 'tabindex="-1"' })).join('')}</div>`;
  function replace(k, then) {
    ask(`<h2>Put in team</h2><p>Tap the teammate ${C[k].name} should replace.</p>${eight(me.team, 1)}<div class="row"><button class="sign" data-a="no"><b>Back</b></button></div>`, { no: then, ...Object.fromEntries(me.team.map(o => ['out-' + o, async () => { const r = await bank('setTeam', me.team.map(t => t === o ? k : t)); if (r) Sfx.play(r.refused ? 'no' : 'win'); then(); }])) }, 'haul');
  }
  function autoTeam() {
    const team = R.bestTeam(me, k => C[k].cost), same = team.every(k => me.team.includes(k));
    if (same) return ask('<h2>Auto team</h2><p>You already have this team. Get new cards or level some up, then try again.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>');
    ask(`<h2>Auto team</h2><p>A mix of cheap and strong cards, highest levels first.</p>${eight(team)}<div class="row"><button class="sign hot" data-a="use"><b>Use this team</b></button><button class="sign" data-a="no"><b>Keep mine</b></button></div>`, { use: async () => { const r = await bank('setTeam', team); if (r) Sfx.play(r.refused ? 'no' : 'win'); swapping = false; album(); } }, 'haul');
  }
  $('#stall').onclick = e => { const t = e.target.closest('[data-turn]'), b = e.target.closest('[data-buy]'); if (b) buy(+b.dataset.buy); else if (t) { Sfx.play('card'); turned = turned === +t.dataset.turn ? -1 : +t.dataset.turn; $$('.wrap').forEach(w => w.classList.toggle('over', +w.dataset.turn === turned)); } };

  // ---------- missions: each pays a pack ----------
  // The name over the player's own side. It stays on this device: online, the other player sees the Builda account name.
  const myName = () => prefs.name || 'You';
  function rename(then) {
    const save = () => { prefs.name = clean($('#myname').value); prefs.named = true; savePrefs(); home(); if (then) then(); };
    ask(`<h2>What is your name?</h2><label class="code">Shown over your side in battles <input id="myname" autocomplete="off" spellcheck="false" maxlength="14" placeholder="You" value="${prefs.name || ''}"></label><div class="row"><button class="sign hot" data-a="ok"><b>${then ? 'Start' : 'Save'}</b></button></div>`, { ok: save });
  }
  $('#go-lang').onclick = () => ask(`<h2>Language</h2><div class="row">${Lang.TONGUES.map(([c, n]) => `<button class="sign ${c === Lang.now() ? 'hot' : ''}" data-a="${c}"><b data-raw lang="${c}">${n}</b></button>`).join('')}</div>`, Object.fromEntries(Lang.TONGUES.map(([c]) => [c, () => { prefs.lang = c; savePrefs(); speak(); home(); }])));
  // The present for opening the game each day, offered in the bedroom.
  function present() {
    const q = me.q; if (!ready || q.login_day === q.day || dlg.open || $('#home').hidden || match && match.s.over) return;
    const now = q.logins % (R.NUM.daily.length + 1), p = PACKS[R.NUM.dailyPack], days = [...R.NUM.daily, 0], hi = !prefs.welcomed; prefs.welcomed = true; savePrefs();
    ask(`<h2>Daily present</h2>${hi ? `<p>Welcome! ${R.NUM.welcome} coins are already yours. Spend them on packs.</p>` : ''}<ol class="days">${days.map((c, i) => `<li class="${i < now ? 'got' : i === now ? 'now' : ''}"><small>Day ${i + 1}</small>${c ? `${ic('candy')}<b>${c}</b>` : `<img src="${Art.creature(p.face)}" alt=""><b>Pack</b>`}</li>`).join('')}</ol><div class="row"><button class="sign hot" data-a="take"><b>Collect</b></button></div>`, { take: async () => { const r = await bank('daily', packId()); if (!r || r.refused) return; labels(); if (r.got.length) reveal(p, r.got); else Sfx.play('win'); } }, 'end');
  }
  const GIFTS = R.MISSIONS.map((m, i) => (m.stat === 'gifts' ? i : -1)).filter(i => i >= 0).sort((a, b) => R.MISSIONS[a].need - R.MISSIONS[b].need);
  const due = i => R.MISSIONS[i].stat !== 'lesson' && R.MISSIONS[i].stat !== 'join' && !me.q.got.includes(i) && R.progress(me, i) >= R.MISSIONS[i].need, ripe = i => due(i) && (R.MISSIONS[i].stat !== 'gifts' || R.joined(me)); // due: earned. ripe: can be opened now
  function missions() {
    if (R.today && Math.floor(Date.now() / 864e5) !== me.q.day && !working) { bank('load').then(r => r && !$('#missions').hidden && missions()); return; } // a new day began
    const row = (m, i) => { const p = PACKS[m.pack], n = R.progress(me, i), got = me.q.got.includes(i); return `<li class="${got ? 'got' : ''}">${m.coins ? `<span class="prize coin">${ic('candy')}</span>` : `<span class="prize" style="--t:${p.t}"><img src="${Art.creature(p.face)}" alt=""></span>`}<div><strong>${m.text}</strong><small>${m.coins ? `${m.coins} coins` : `${p.name}, ${p.n === 1 ? '1 card' : p.n + ' cards'}`}</small><span class="bar2"><i style="width:${100 * n / m.need}%"></i></span></div>${got ? '<b>Done</b>' : ripe(i) ? `<button class="sign green" data-claim="${i}"><b>${m.coins ? 'Collect' : 'Open'}</b></button>` : `<b>${n}/${m.need}</b>`}</li>`; };
    const part = daily => R.MISSIONS.map((m, i) => (m.stat !== 'lesson' && m.stat !== 'gifts' && m.stat !== 'join' && m.daily === daily ? row(m, i) : '')).join(''), next = LESSON.find(i => !me.q.got.includes(i));
    const school = LESSON.map((i, n) => { const m = R.MISSIONS[i], p = PACKS[m.pack], got = me.q.got.includes(i); return `<li class="${got ? 'learnt' : ''}">${m.coins ? `<span class="prize coin">${ic('candy')}</span>` : `<span class="prize" style="--t:${p.t}"><img src="${Art.creature(p.face)}" alt=""></span>`}<div><strong>${m.text}</strong><small>${got ? 'Reward collected' : m.coins ? `${m.coins} coins` : `${p.name}, ${p.n === 1 ? '1 card' : p.n + ' cards'}`}</small></div><button class="sign ${i === next ? 'hot' : ''}" data-lesson="${n}"><b>${got ? 'Play again' : 'Start'}</b></button></li>`; }).join('');
    const left = Math.ceil((864e5 - Date.now() % 864e5) / 36e5);
    $('#tasks').innerHTML = (next === undefined ? '' : `<h3>Tutorials</h3>${school}`) + `<h3>Today<small>New ones in ${left} hour${left === 1 ? '' : 's'}</small></h3>${part(true)}<h3>Once only</h3>${part(false)}` + (next === undefined ? `<h3>Tutorials</h3>${school}` : '');
  }
  // The Christmas event: battles give points and every light on the string is a present.
  const BULB = ['#ff5a4a', '#ffd23f', '#58d86a', '#4aa8ff'];
  function event(stay) {
    const n = me.q.gifts || 0, step = 124, end = new Date(new Date(R.NUM.eventTo).getFullYear(), 0, 8), days = Math.max(0, Math.ceil((end - Date.now()) / 864e5)), at = i => 70 + i * step; let wire = 'M-30 18';
    $('#event-left').textContent = R.event() ? `${days} day${days === 1 ? '' : 's'} left` : 'The event is over. Open your last presents.';
    const list = GIFTS.map((i, j) => {
      const m = R.MISSIONS[i], p = PACKS[m.pack], got = me.q.got.includes(i), can = ripe(i), on = n >= m.need; wire += `Q${at(j) - step / 2} 62 ${at(j)} 18`;
      const what = m.coins ? `${ic('candy')}<b>${m.coins}</b>` : m.card ? `<img src="${Art.creature(m.card)}" alt=""><b>${C[m.card].name}</b>` : `<span class="prize" style="--t:${p.t}"><img src="${Art.creature(p.face)}" alt=""></span><b>${p.name}</b>`;
      return `<li class="${got ? 'got' : can ? 'can' : ''}" style="left:${at(j) - 56}px"><svg viewBox="0 0 112 74" width="112" height="74" aria-hidden="true">${on ? `<circle cx="56" cy="40" r="32" fill="${BULB[j % 4]}" opacity=".3"/>` : ''}<path d="M45 22h22q9 22-11 38q-20-16-11-38Z" fill="${on ? BULB[j % 4] : '#3a3148'}" stroke="#15100f" stroke-width="4"/><path d="M47 10h18v13h-18Z" fill="#2c5a3a" stroke="#15100f" stroke-width="3"/></svg><div class="box ${m.coins ? '' : 'small'}">${what}</div>${got ? '<em>Done</em>' : can ? `<button class="sign green" data-claim="${i}"><b>Open</b></button>` : `<i>${m.need}</i>`}</li>`;
    }).join(''), wide = at(GIFTS.length - 1) + 70, line = $('#lights'), x = line.scrollLeft;
    line.innerHTML = `<ul style="width:${wide}px"><svg class="wire" width="${wide}" height="70" aria-hidden="true"><path d="${wire}Q${wide - 20} 50 ${wide + 30} 40" fill="none" stroke="#2f6a44" stroke-width="6"/></svg>${list}</ul>`;
    // Open on the first present that can be opened, else on the next one to earn.
    const next = GIFTS.findIndex(ripe), k = next >= 0 ? next : GIFTS.findIndex(i => R.MISSIONS[i].need > n); line.scrollLeft = stay === true ? x : Math.max(0, at(k < 0 ? GIFTS.length - 1 : k) - line.clientWidth * 0.4);
    const last = R.MISSIONS[GIFTS[GIFTS.length - 1]], cost = -R.MISSIONS[R.JOIN].coins;
    $('#event-foot').innerHTML = `<section class="pts"><div><b>${n}</b><span>${n === 1 ? 'point' : 'points'}</span></div><ul><li><b>+${R.NUM.evWin}</b><span>Win a battle</span></li><li><b>+${R.NUM.evDuel}</b><span>Beat a real player</span></li><li><b>+${R.NUM.evLose}</b><span>Lose a battle</span></li></ul></section><section class="last ${R.joined(me) ? '' : 'pay'}"><img src="${Art.creature(last.card)}" alt=""><div><small>Last present, ${last.need} points</small><strong>${C[last.card].name}</strong>${R.joined(me) ? `<p>${C[last.card].text} Only in this event.</p>` : `<p>${me.candy < cost ? `You need ${cost} coins to join.` : 'Pay once to open every present. Your points already count.'}</p><button class="sign ${me.candy < cost ? '' : 'green'}" data-claim="${R.JOIN}" ${me.candy < cost ? 'disabled' : ''}><b>Join</b>${ic('candy')}<b>${cost}</b></button>`}</div></section>`;
  }
  $('#event').onclick = async e => {
    const b = e.target.closest('[data-claim]'); if (!b || working) return; const i = +b.dataset.claim, m = R.MISSIONS[i];
    const r = await bank('claim', i, packId()); if (!r) return; event(true); if (r.refused) return Sfx.play('no'); if (!r.got.length) return Sfx.play('win'); if (m.card) sel = m.card; reveal(m.card ? { name: 'Christmas event' } : PACKS[m.pack], r.got);
  };
  $('#tasks').onclick = async e => {
    const t = e.target.closest('[data-lesson]'); if (t) { Sfx.play('tap'); return startLesson(+t.dataset.lesson); }
    const b = e.target.closest('[data-claim]'); if (!b || working) return; const i = +b.dataset.claim;
    const r = await bank('claim', i, packId()); if (!r) return; missions(); if (r.refused) return Sfx.play('no'); if (R.MISSIONS[i].coins) return Sfx.play('win'); reveal(PACKS[R.MISSIONS[i].pack], r.got);
  };

  // ---------- who is online ----------
  // While the game is open and in view it checks in with the server, which counts everyone seen lately. Drafts have no server: no number.
  let crowd = 0, met = false;
  const crowdText = () => `${crowd} player${crowd === 1 ? '' : 's'} online`;
  async function checkIn() {
    if (document.hidden || !ready || Bank.where() !== 'server') return;
    try { crowd = Math.max(1, await Bank.call('here', !met)); met = true; } catch (e) { console.warn('here', e.code); crowd = 0; }
    $('#online').hidden = !crowd; $('#online').textContent = crowd ? crowdText() : '';
  }
  setInterval(checkIn, 45000); document.addEventListener('visibilitychange', checkIn);

  // Players looking for an online opponent right now, this one left out. The server tells every open game when that changes,
  // and again every 20 seconds while someone looks; silence for longer means that nobody does.
  let waiting = 0, seeking = false, stale = 0, hush = 0, away = 0;
  const waitText = () => `${waiting} player${waiting === 1 ? '' : 's'} looking for a battle`;
  function looking(on) { if (seeking === on) return; seeking = on; if (on) unping(); else hush = Math.max(hush, Date.now() + 3000); /* a late word about this very search is not news */ if (Bank.where() === 'server') Bank.call('seek', on).catch(e => console.warn('seek', e.code)); }
  setInterval(() => { if (seeking) { seeking = false; looking(true); } }, 20000);
  function unping() { clearTimeout(away); $('#ping').hidden = true; }
  Bank.onSeek = n => {
    const was = waiting; waiting = Math.max(0, n - (seeking ? 1 : 0)); clearTimeout(stale); if (waiting) stale = setTimeout(() => Bank.onSeek(0), 50000);
    $('#waiting').hidden = !waiting; $('#waiting').textContent = waiting; $('#go-duel').setAttribute('aria-label', waiting ? `Multiplayer. ${waitText()}` : 'Multiplayer');
    const w = $('#dlg .waiting'); if (w) { w.hidden = !waiting; w.textContent = waitText(); }
    if (!waiting) return unping(); $('#ping p').textContent = waitText();
    // Only news is worth interrupting for, never in a battle between two people over the first tips or an open window, and not again for a while after a "not now".
    if (was || seeking || document.hidden || dlg.open || Date.now() < hush || !$('#match').hidden && match && (net() || lesson() || match.mode === 'duel' || !$('#coach').hidden)) return;
    $('#ping').hidden = false; Sfx.play('card'); clearTimeout(away); away = setTimeout(unping, 10000);
  };
  $('#ping .no').onclick = () => { hush = Date.now() + 300000; Sfx.play('tap'); unping(); };
  $('#ping .sign').onclick = () => { Sfx.play('tap'); unping(); net1({ kind: 'find' }, !$('#match').hidden && !!S && !S.over); };

  // ---------- ranking ----------
  const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // Past battles, newest first. Kept on this device; the last 30.
  let page = 'rank'; const LOG = KEY + '-log', logged = () => { const l = Bank.get(LOG); return Array.isArray(l) ? l : []; };
  function note(s, m, me0, gain = 0, pts = 0) {
    const f = s.P[1 - me0], w = s.over.win; store(LOG, [{ t: Date.now(), m, foe: f.name, face: f.face, r: w < 0 ? 0 : w === me0 ? 1 : -1, why: s.over.why, n: s.turn, h: [s.P[me0].heart, f.heart].map(x => Math.max(0, Math.round(x))), gain, pts }, ...logged()].slice(0, 30));
  }
  const ago = t => { const m = Math.max(0, Math.floor((Date.now() - t) / 60000)), d = Math.floor(m / 1440), n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'} ago`; return m < 1 ? 'just now' : m < 60 ? n(m, 'minute') : m < 1440 ? n(Math.floor(m / 60), 'hour') : d < 7 ? n(d, 'day') : new Date(t).toLocaleDateString(); };
  const ENDED = { heart: 'Shard shattered', out: 'Out of creatures', lights: 'Lights out', gone: 'Left the battle', away: 'Ran out of time', late: 'No answer for 2 days' }, WHERE = { ladder: 'Ladder', online: 'Online', duel: 'Same device', mail: 'Pillow Post' };
  function battles() {
    const l = logged().filter(b => b && b.foe && Array.isArray(b.h)), mine = l.filter(b => b.m !== 'duel'), won = mine.filter(b => b.r > 0).length, lost = mine.filter(b => b.r < 0).length;
    $('#rank-note').textContent = mine.length ? `Last ${l.length === 1 ? 'battle' : l.length + ' battles'}: ${won} won, ${lost} lost.` : 'Your last 30 battles, on this device.';
    $('#board').innerHTML = l.map(b => { const duel = b.m === 'duel', word = duel ? (b.r ? (b.r > 0 ? 'Blue' : 'Red') + ' won' : 'Draw') : b.r > 0 ? 'Won' : b.r < 0 ? 'Lost' : 'Draw'; return `<li class="fought ${b.r > 0 ? 'win' : b.r < 0 ? 'loss' : ''}">${face(E.CREATURES[b.face] ? b.face : 'sock')}<div><strong>${duel ? 'Blue against Red' : esc(String(b.foe))}</strong><small>${WHERE[b.m] || ''}, ${b.n} ${b.n === 1 ? 'turn' : 'turns'}, ${ago(b.t)}</small><small>${ENDED[b.why] || ''}. Shards: <i class="b">${b.h[0]}</i> to <i class="r">${b.h[1]}</i></small></div><div class="res"><b>${word}</b>${b.gain ? `<span>${ic('candy')}+${b.gain}</span>` : ''}${b.pts > 0 ? `<small>+${b.pts} points</small>` : ''}</div></li>`; }).join('') || '<p>No battles yet. Finish one and it shows up here.</p>';
    $('#board').scrollTop = 0;
  }
  async function ranks() {
    $$('#ranks [data-page]').forEach(b => b.setAttribute('aria-pressed', b.dataset.page === page)); if (page === 'log') return battles(); $('#rank-note').textContent = 'Every battle earns points, up to 20 battles a day.';
    const box = $('#board'), here = () => !$('#ranks').hidden && page === 'rank', line = (n, name, pts, you) => `<li class="${you ? 'you' : ''}"><span class="num">${n}</span><strong>${name}</strong><b>${pts}</b></li>`;
    box.innerHTML = '<p>Counting points\u2026</p>'; let b; try { b = await Bank.call('board'); } catch (e) { console.warn('board', e.code); if (here()) box.innerHTML = '<p>Can\u2019t reach the ranking. Close this and try again.</p>'; return; }
    if (!here()) return; if (!b) { box.innerHTML = line('\u2013', 'You', me.points, 1) + '<p>In the published game on Builda, everyone who fights a battle shows up here. Beat Nibs for your first 10 points.</p>'; return; }
    const names = Object.assign({}, ...await Promise.all([0, 32].map(async i => { const ids = b.list.slice(i, i + 32).map(x => x.id); if (!ids.length) return {}; try { const r = await Builda.getRoleInfo(ids, { timeoutMs: 5000 }); return r.ok ? r.data : {}; } catch { return {}; } }))); if (!here()) return;
    const place = b.rank, rows = b.list.map((x, i) => line(i + 1, i + 1 === place ? 'You' : esc((names[x.id] || {}).userName || 'Someone in the dark'), x.points, i + 1 === place)).join('');
    box.innerHTML = (place && place <= b.list.length ? '' : line(place || '\u2013', 'You', me.points, 1)) + rows + (place ? '' : '<p>Fight any battle to join the ranking. Beating Nibs gives 10 points, an online win 30.</p>');
  }

  // ---------- ladder ----------
  function ladder() {
    $('#rungs').innerHTML = FOES.map((f, i) => ({ f, i })).reverse().map(({ f, i }) => { const shut = i > me.won, beat = i < me.won; return `<li class="${shut ? 'shut' : ''}" style="width:min(100%, ${880 - i * 34}px)"><span class="num">${i + 1}</span>${face(f.face)}<div><h3>${f.name}</h3><small>${shut ? 'Beat ' + FOES[i - 1].name + ' first' : `${f.line} <span>${E.MAPS[f.map].name}, ${E.MAPS[f.map].cap} creatures each.</span>`}</small></div>${shut ? '' : `<button class="sign ${beat ? '' : 'hot'}" data-foe="${i}"><b>${beat ? 'Rematch' : 'Fight'}</b></button>`}</li>`; }).join('');
    const h = $('#rungs .hot'); if (h) h.scrollIntoView({ block: 'center' });
  }

  // ---------- match ----------
  let S = null, busy = false, pickU = 0, pickC = -1, peek = 0, run = 0;
  const net = () => match && match.mode === 'online', letter = () => !!match && match.mode === 'mail', lesson = () => !!match && match.mode === 'lesson', guest = () => net() || letter() || lesson(), mine = () => (net() || letter() ? match.me : 0), human = () => match.mode === 'duel' || S.cur === mine();
  function begin(n, size) {
    if (n === 'duel' && !size && !Online.asked) return versusWho();
    Online.asked = false; if (n === 'duel' && !size) return ask('<h2>Pick a board</h2><div class="row"><button class="sign hot" data-a="small"><b>Small</b><br>5 creatures each</button><button class="sign hot" data-a="large"><b>Large</b><br>8 creatures each</button></div>', { small: () => begin(n, 5), large: () => begin(n, 8) });
    const go = async () => {
      const seat = f => ({ name: f.name, face: f.face, team: f.team, lv: Object.fromEntries(f.team.map(k => [k, f.lv])) });
      const you = { name: myName(), face: avatar(), team: me.team, lv: me.lv };
      if (n === 'duel') { const maps = Object.keys(E.MAPS).filter(k => E.MAPS[k].cap === size); match = { mode: 'duel', s: E.create({ map: maps[(Math.random() * maps.length) | 0], players: [{ name: 'Blue', face: 'sock', team: E.CARDS.slice().sort(() => Math.random() - 0.5).slice(0, 8) }, { name: 'Red', face: 'jack', team: E.CARDS.slice().sort(() => Math.random() - 0.5).slice(0, 8) }] }) }; }
      else { const id = await bank('startMatch', n); if (typeof id !== 'string') { if (id) show('ladder'); else if (!$('#match').hidden) leave(); return; } match = { mode: n, id, s: E.create({ map: FOES[n].map, players: [you, seat(FOES[n])] }) }; }
      enter(true);
    };
    if (match && match.s.over) return enter(false); // its reward comes first
    if (match) ask(`<h2>Drop your match?</h2><p>You have a match in progress against ${match.s.P[1].name}. Starting a new one ends it.</p><div class="row"><button class="sign hot" data-a="new"><b>Start new match</b></button><button class="sign" data-a="old"><b>Continue match</b></button></div>`, { new: go, old: () => enter(false) }); else go();
  }
  // The turn being played is written down as it happens, from the board it began on. When it ends it can be watched again,
  // and in a battle by letter it is what the rival gets to see.
  const spool = () => { match.reel = { p: S.cur, from: JSON.stringify(S), evs: [] }; };
  function record(evs) {
    if (!match.reel) spool(); const reel = match.reel; reel.evs.push(...JSON.parse(JSON.stringify(evs))); if (!S.over && !evs.some(e => e.t === 'turn')) return;
    if (letter()) match.done = { n: match.n, from: match.n ? '' : Mail.pack(JSON.parse(reel.from)), evs: JSON.stringify(reel.evs), now: Mail.pack(S), over: !!S.over, win: S.over ? S.over.win : -1 };
    if (match.mode === 'duel' || letter() || reel.p !== mine()) match.film = reel; spool();
  }
  let skip = null;
  // Shows the last turn again, then puts the board back as it is now. first: the player has not seen it yet.
  async function roll(first) {
    const f = match && match.film, r = run; if (!f || skip) return; let off = false; const stop = new Promise(ok => (skip = () => { off = true; ok(); }));
    busy = true; pickU = peek = 0; pickC = -1; draw(); Scene.load(JSON.parse(f.from)); $('#match').classList.add('rerun'); $('#hint').textContent = `${S.P[f.p].name}\u2019s last turn`;
    await Promise.race([stop, (async () => { await sign(first ? 'While you were away' : 'Last turn', f.p); if (off || r !== run) return; await Scene.play(f.evs, cue(() => r === run && !off)); })().catch(x => { if (x) console.error(x); })]);
    skip = null; $('#match').classList.remove('rerun'); if (r !== run) return; if (!first || off) Scene.load(S); if (off && first && !S.over) await sign(); if (r === run && !first) { busy = false; draw(); }
  }
  async function enter(fresh, away) {
    S = match.s; run++; busy = true; past = []; plain = 0; pickU = 0; pickC = -1; peek = 0; const r = run; if (!net() && !match.reel) spool(); keep(); Scene.seat(mine()); document.body.classList.toggle('seat1', mine() === 1); show('match'); inset(); Scene.load(away ? JSON.parse(match.film.from) : S); $('#hand').classList.add('away'); draw(); if (over() && !away) return finish();
    if (r !== run) return; if (fresh) await versus(); if (r !== run) return; if (away) { await roll(true); if (r === run && over()) return finish(); } else await sign(); if (r !== run) return; busy = false; turn();
  }
  // Opening: both sides slam in, lightning splits the screen, the halves pull apart.
  async function versus() {
    const el = $('#vs'), side = i => `<div class="half h${i}"><div class="who2">${face(S.P[i].face)}<strong>${S.P[i].name}</strong><span class="keys">${ic('key')}${S.P[i].reserve + S.P[i].keys}</span></div></div>`;
    el.innerHTML = side(0) + side(1) + '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M57 -4L46 22L55 26L41 52L53 55L40 82L48 84L42 104L58 78L50 75L64 46L53 42L67 17L58 14L66 -4Z"/></svg>'; el.hidden = false;
    const t = [setTimeout(() => Sfx.play('slam'), 250), setTimeout(() => Sfx.play('crack'), 620)]; await new Promise(ok => { el.onclick = ok; t.push(setTimeout(ok, 1900)); }); t.forEach(clearTimeout); el.hidden = true; el.innerHTML = '';
  }
  const keep = () => net() || lesson() || (letter() ? letters(l => { const { n, s, reel, film, done } = match; l[match.id] = { n, s, reel, film, done }; }) : store(KEY + '-match', match)), over = () => S.over || match.ended;
  const safe = () => { try { return Builda.runtime.safeInsets().safeArea; } catch { return { top: 0, right: 0, bottom: 0, left: 0 }; } };
  function inset() { const h = $('#hand').offsetHeight || 110, tall = innerWidth < innerHeight, short = innerHeight < 520, a = safe(); Scene.inset(tall ? { top: 168 + a.top, bottom: h + 150 + a.bottom, side: 6 } : { top: (short ? (window.Builda ? 66 : 44) : 84) + a.top, bottom: h * (short ? 0.52 : 1) + 14 + a.bottom, side: 14 + Math.max(a.left, a.right) }); }
  async function sign(text, p = S.cur) { const s = $('#sign'); s.style.setProperty('--p', p === mine() ? '#2563b8' : '#b3261c'); s.firstElementChild.textContent = text || (match.mode !== 'duel' && p === mine() ? 'Your turn' : S.P[p].name + '\u2019s turn'); s.classList.remove('show'); void s.offsetWidth; s.classList.add('show'); Sfx.play('turn'); await new Promise(r => setTimeout(r, 1050)); }
  function hud() {
    S.P.forEach((p, i) => { const w = $('.w' + i); w.classList.toggle('on', S.cur === i); w.innerHTML = `${face(p.face)}<div><strong>${p.name}</strong><span class="keys">${ic('key')}${p.keys - (busy ? owed[i] : 0)}<small>${p.reserve} left</small></span><span class="crew ${E.full(S, i) ? 'full' : ''}" title="Creatures out">${ic('crew')}${E.crew(S, i)}/${E.MAPS[S.map].cap}</span></div>`; });
    const c = $('#clock'); c.className = S.left !== null ? 'late' : ''; c.innerHTML = `${S.left !== null ? `Lights out in ${Math.ceil(S.left / 2)}` : `Turn ${S.turn}`}<span id="time"></span>`; showTime();
  }
  // The first battle teaches: one tip at a time, each gone for good once the player has done it. No timer meanwhile.
  const teaching = () => !!S && !prefs.taught && !!match && typeof match.mode === 'number', learned = () => prefs.learned || {};
  const doneTips = () => { prefs.taught = true; savePrefs(); };
  function learn(evs) {
    if (!teaching() || S.cur !== 0 && !evs.some(e => e.t === 'turn')) return; const l = prefs.learned = { ...learned() };
    if (evs.some(e => e.t === 'turn' && e.p === 1)) { l.end = 1; if (l.summon && l.move && l.hit) prefs.taught = true; }
    else for (const e of evs) { if (e.t === 'summon') l.summon = 1; if (e.t === 'move') l.move = 1; if (e.t === 'attack') l.hit = 1; if (e.t === 'lock' && e.p === 0) l.gap = 1; }
    savePrefs();
  }
  function tip() {
    const l = learned(), able = S.units.filter(canAct), walk = able.filter(u => E.stops(E.reach(S, u)).length > 1), near = able.some(u => Object.values(plan(u).o).some(v => v === 'hit' || v === 'far'));
    if (pickC >= 0) return ['Now tap a glowing blue mouse hole. Your creature climbs out of it.', ''];
    if (!l.summon && canBuy()) return ['Tap a card to summon a creature. The number on it is its price in puzzle pieces.', 'card'];
    if (!l.hit && near) return [pickU ? 'Tap the red enemy to attack. If you see Attack and Skill buttons, Skill is stronger but needs rest.' : 'An enemy is in reach! Tap your creature first.', ''];
    if (!l.move && walk.length) return [pickU ? 'Tap a blue hex to walk there. Each creature has 2 actions a turn.' : 'Tap your creature to see where it can go.', ''];
    if (!l.gap && walk.length) return ['Stop on a puzzle gap to claim it. While you hold more gaps, the enemy shard is hurt every turn.', ''];
    if (able.length || canBuy()) return ['Use the actions you have left, then tap End turn. Break the red shard to win!', 'end'];
    return ['Nothing left to do. Tap End turn.', 'end'];
  }
  // Turn timer. It only runs while the player can act: not during animations, menus or with the page in the background.
  const TURN = 60; let clock = TURN;
  const showTime = () => { const t = $('#time'), on = (prefs.timer && !teaching() && !letter() && !lesson() || net()) && human() && !S.over, n = Math.max(0, Math.ceil(clock)); if (!t) return; t.hidden = !on; t.className = n <= 10 ? 'low' : ''; const v = `${(n / 60) | 0}:${String(n % 60).padStart(2, '0')}`; if (t.textContent !== v) { t.textContent = v; if (on && !busy && n <= 10 && n) Sfx.play('tick'); } };
  setInterval(async () => {
    if (!S || !match || S.over || busy || $('#match').hidden || !human() || !net() && (!prefs.timer || letter() || lesson() || teaching() || dlg.open || document.hidden)) return;
    clock -= 0.25; showTime(); if (clock > 0) return;
    const r = run; busy = true; draw(); await sign('Time\u2019s up'); if (r !== run) return; busy = false; endTurn();
  }, 250);
  const canAct = u => u.p === S.cur && !u.frozen && (E.targets(S, u).length > 0 || E.stops(E.reach(S, u)).length > 1);
  const canBuy = () => E.openHoles(S).length > 0 && !E.full(S) && S.P[S.cur].hand.some(k => C[k].cost <= S.P[S.cur].keys);

  // What tapping each hex would do for the selected creature.
  function plan(u) {
    const o = {}, from = {}; if (!u || u.p !== S.cur) return { o, from };
    const now = E.targets(S, u), r = E.reach(S, u), st = E.stops(r); for (const i of st) if (i !== u.at) o[i] = 'go';
    if (E.mayAttack(u) && E.left(u) > 1) for (const i of st) if (i !== u.at) for (const t of E.targets(S, u, i)) if (!now.includes(t)) { o[t] = 'far'; const n = E.pathTo(r, i).length - E.dist(i, t) * 0.1 + (E.burning(S, i) || /lava|poison/.test(E.ground(S, i, u)) ? 20 : 0); if (!from[t] || n < from[t].n) from[t] = { i, n }; }
    for (const t of now) o[t] = 'hit'; o[u.at] = 'sel'; return { o, from };
  }
  function draw() {
    if (!S) return; hud(); const mine = human() && !busy, P = S.P[S.cur], u = S.units.find(x => x.id === pickU), pl = plan(mine ? u : null);
    if (mine && pickC >= 0) { pl.o = {}; if (!E.full(S)) for (const i of E.openHoles(S)) pl.o[i] = 'spawn'; }
    if (lesson() && mine) pl.o = aim(pl.o);
    // 'far' targets are lit like 'hit' for tapping, only dimmer.
    // While events play, the board is still showing the past, so leave it alone.
    Scene.light(pl.o); if (busy) Scene.rest(); else Scene.sync(S, x => mine && canAct(x));
    const h = $('#hand'); h.classList.toggle('away', !mine);
    if (human()) h.innerHTML = P.hand.map((k, i) => card(k, { attr: `data-h="${i}" aria-pressed="${i === pickC}"`, cls: C[k].cost > P.keys ? 'dear' : '' })).join('') + (P.deck.length ? `<button class="more" data-more>${P.deck.length} more</button>` : '');
    const idle = mine && !S.units.some(canAct) && !canBuy(); $('#end').disabled = !mine; $('#end').classList.toggle('hot', idle); $('#film').hidden = busy || net() || lesson() || !match.film || teaching(); $('#undo').hidden = !mine || lesson() || !past.length; $('#match').classList.toggle('undoable', !$('#undo').hidden);
    const show = pickC >= 0 ? { k: P.hand[pickC] } : S.units.find(x => x.id === (pickU || peek)), box = $('#info'); box.hidden = !show;
    // The box sits on the side of the screen the player is not looking at.
    box.classList.toggle('right', !!show && (innerWidth > innerHeight ? (show.hp ? Scene.where(show.at)[0] < innerWidth / 2 : S.cur === 0) : !!show.hp && Scene.where(show.at)[0] < innerWidth / 2 && Scene.where(show.at)[1] < innerHeight * 0.5));
    const pick2 = mine && show && show.id === pickU && show.p === S.cur && E.aims(show) && !show.cool && E.mayAttack(show);
    if (show) { const st = show.hp ? show : { ...E.stat(show.k, P.lv[show.k] || 1) }; box.style.setProperty('--p', Scene.TEAM[show.hp ? show.p : S.cur]); box.innerHTML = `<h3>${C[show.k].name}</h3>${pips(rarity(show.k))}${stats(show.k, st.hp, st.atk)}${C[show.k].ab ? `<strong>${C[show.k].trick || ABIL[C[show.k].ab]}</strong> ` : ''}${C[show.k].text}${C[show.k].fam === 'ghost' ? ' <strong>Ghost</strong> Leaves a 60 curse. Weak to poison.' : ''}${E.powered(show.k) ? ' Can be electrified.' : ''}${pick2 ? `<div class="pick"><button data-m="0" aria-pressed="${plain === show.id}">Attack</button><button data-m="1" aria-pressed="${plain !== show.id}">Skill</button></div>` : ''}${show.id && show.k !== 'egg' && show.p === S.cur && mine ? `<em class="acts">Actions left: ${E.left(show)} of 2</em>` : ''}${show.k === 'egg' && show.cool ? `<em>Hatches in ${show.cool} ${show.cool > 1 ? 'turns' : 'turn'}</em>` : show.cool && show.k === 'gift' ? `<em>Next puzzle piece in ${show.cool} ${show.cool > 1 ? 'turns' : 'turn'}</em>` : show.cool ? `<em>${C[show.k].trick || ABIL[C[show.k].ab]} is resting: ready in ${show.cool} ${show.cool > 1 ? 'turns' : 'turn'}</em>` : ''}${show.frozen ? '<em>Frozen this turn</em>' : ''}${show.snared ? '<em>Snared: can\u2019t move, can attack</em>' : ''}${show.poison ? `<em>${show.burn ? 'On fire' : 'Poisoned'}, ${show.poison} more turns</em>` : ''}${show.fresh ? '<em>Just woke up: can move, attacks next turn</em>' : ''}`;
      // A long card on a small phone gets smaller print rather than running under End turn or off the screen.
      box.classList.remove('tight', 'tiny'); const e = $('#end').getBoundingClientRect(), over = () => { const r = box.getBoundingClientRect(); return r.bottom > (r.right > e.left && r.left < e.right ? e.top - 4 : innerHeight - 4); }; for (const n of ['tight', 'tiny']) if (over()) box.classList.add(n); }
    const has = v => Object.values(pl.o).includes(v);
    const out = human() && !P.hand.length;
    $('#hint').textContent = !mine ? (human() ? '' : letter() ? `Waiting for ${P.name} to answer` : `${P.name} is plotting`) : pickC >= 0 ? (C[P.hand[pickC]].cost > P.keys ? `Needs ${C[P.hand[pickC]].cost} puzzle pieces. You have ${P.keys}.` : E.full(S) ? `You have ${E.crew(S, S.cur)} creatures out, the most this board allows` : E.openHoles(S).length ? 'Tap a glowing mouse hole to summon' : 'Both mouse holes are blocked. Move someone off first.') : u && u.p === S.cur ? (has('hit') || has('far') ? (pick2 && plain !== u.id ? `Tap a red enemy to use ${C[u.k].trick || ABIL[C[u.k].ab]}` : 'Tap a red enemy to attack, or a blue hex to move') : has('go') ? 'Tap a blue hex to move' : u.frozen ? 'Frozen solid until next turn' : u.snared ? 'Snared. It can move again next turn' : 'Done for this turn') : idle ? (out ? 'Every card is used. End your turn.' : 'Nothing left to do. End your turn.') : canBuy() ? 'Pick a card to summon, or tap a creature to move' : 'Tap a creature with a pulsing ring';
    const st = mine && step(), [say, at] = st ? [st.say, 'card' in st || 'hole' in st ? 'lesson' : 'end' in st ? 'end' : 'lesson'] : mine && teaching() ? tip() : ['', '']; $('#coach').hidden = !say; $('#coach').classList.toggle('school', !!st); $('#coach-next').hidden = !st || !('next' in st); $('#coach-skip').textContent = lesson() ? 'Leave' : 'Skip tips'; $('#coach p').textContent = say; $('#match').dataset.tip = at; if (say) $('#hint').textContent = '';
  }
  // A scare pays off: a ribbon of light runs from the loser to the winner's portrait, which jumps.
  function ribbon(from, p) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const f = $(`.w${p} .face`), a = f.getBoundingClientRect(), o = $('#over').getBoundingClientRect(), x = a.left - o.left + a.width / 2, y = a.top - o.top + a.height / 2, NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'svg');
    const d = `M${from[0]} ${from[1]}Q${from[0]} ${Math.min(y, from[1]) - 6} ${x} ${y}`; g.setAttribute('class', 'ribbon'); g.innerHTML = `<path d="${d}" pathLength="100"/><path d="${d}" pathLength="100"/>`; $('#over').append(g);
    const ms = 900 / Scene.speed; [...g.children].forEach(e => e.animate([{ strokeDashoffset: 34, opacity: 1 }, { strokeDashoffset: -66, opacity: 1, offset: 0.75 }, { strokeDashoffset: -100, opacity: 0 }], { duration: ms, easing: 'ease-in-out', fill: 'both' }));
    setTimeout(() => { f.classList.add('fed'); setTimeout(() => f.classList.remove('fed'), 450); }, ms * 0.6); setTimeout(() => g.remove(), ms);
  }
  // Puzzle pieces travel: from the counter into the mouse hole, and from each gap you hold back to the counter.
  const keySpot = p => { const r = $(`.w${p} .keys`).getBoundingClientRect(), o = $('#over').getBoundingClientRect(); return [r.left - o.left + 14, r.top - o.top + 14]; };
  function flyKey([x0, y0], [x1, y1]) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const d = document.createElement('div'); d.className = 'fly'; d.innerHTML = ic('key'); $('#over').append(d); const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - 50;
    const at = (x, y, s, r) => ({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s}) rotate(${r}deg)` }), a = d.animate([at(x0, y0, 0.8, 0), at(mx, my, 1.7, 200), at(x1, y1, 1, 450)], { duration: 380 / Scene.speed, easing: 'ease-in-out', fill: 'both' });
    return new Promise(ok => (a.onfinish = a.oncancel = ok)).then(() => d.remove()); // `finished` is missing in Chrome 83
  }
  // Presents still on their way: the counter shows the piece only once it has landed.
  let owed = [0, 0];
  Scene.onPresent = async (at, size, p) => {
    const a = Scene.where(at, size * 0.7), b = keySpot(p); await popKey(a, b); if (owed[p]) owed[p]--; draw(); const w = $('.w' + p); w.classList.add('gain'); setTimeout(() => w.classList.remove('gain'), 500); Sfx.play('card');
  };
  // Up out of the box, a moment in the air, then home with a tail of smaller ones.
  async function popKey([x0, y0], [x1, y1]) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const up = y0 - 74, at = (x, y, s, r, o) => ({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s}) rotate(${r}deg)`, opacity: o });
    await Promise.all([0, 1, 2, 3, 4].map(i => { const d = document.createElement('div'), s = i ? 0.75 - i * 0.12 : 1; d.className = 'fly'; d.innerHTML = ic('key'); $('#over').append(d);
      const a = d.animate([{ ...at(x0, y0, 0.2, -120, i ? 0 : 1), easing: 'ease-out' }, { ...at(x0, up, 2.9 * s, 8, i ? 0 : 1), offset: 0.3 }, { ...at(x0, up - 5, 2.5 * s, -8, i ? 0 : 1), offset: 0.55, easing: 'ease-in' }, { ...at((x0 + x1) / 2, Math.min(up, (up + y1) / 2 - 24), 2 * s, 170, i ? 0.7 : 1), offset: 0.78 }, at(x1, y1, s, 352, i ? 0 : 1)], { duration: 1050 / Scene.speed, delay: i * 38 / Scene.speed, fill: 'both' });
      return new Promise(ok => (a.onfinish = a.oncancel = ok)).then(() => d.remove()); }));
  }
  async function perform(evs) {
    if (!evs) { Sfx.play('no'); return; } owed = [0, 1].map(p => evs.filter(e => e.t === 'present' && e.p === p).length); learn(evs); const r = run; if (!net()) record(evs); busy = true; draw(); keep(); const sent = letter() && match.done ? post() : null;
    await Scene.play(evs, cue(() => r === run)).catch(x => { if (x) console.error(x); }); // a failed animation must not freeze the match; draw() re-syncs
    if (r === run) owed = [0, 0];
    if (r !== run) return; if (sent) return sealed(sent); busy = false; if (S.over) return finish(); draw();
  }
  // What the page does around each step of the board's animation. It stops the animation once `on` says no.
  const cue = on => async e => {
      if (e.t === 'summon' && !e.hatch) { const a = keySpot(e.u.p), b = Scene.where(e.u.at, 0.2), n = Math.min(4, C[e.u.k].cost); for (let i = 1; i < n; i++) { flyKey(a, b); await Scene.wait(75); } await flyKey(a, b); }
      if (e.t === 'turn') { draw(); const w = $('.w' + e.p); for (const i in S.locks) if (S.locks[i] === e.p) flyKey(Scene.where(+i, 0.3), keySpot(e.p)); w.classList.add('gain'); setTimeout(() => w.classList.remove('gain'), 500); await sign(); }
      if (e.t === 'die') { ribbon(Scene.where(e.at, 1), 1 - e.p); Scene.gloat(1 - e.p); setTimeout(() => Sfx.play('riff'), 380 / Scene.speed); } if (e.t === 'heart') setTimeout(() => ribbon(Scene.where(Scene.base(e.p), 1.5), 1 - e.p), 350 / Scene.speed);
      if (e.t === 'lights') await sign(`Lights out in ${e.left} turns`);
      if (!on()) throw 0; // left the match, or skipped
  };
  async function turn() {
    draw(); const r = run;
    while (r === run && !S.over && !human() && !net() && !letter()) { if (lesson()) { await Scene.wait(400); if (r !== run) return; await perform(Lesson.reply(match.i, S)); continue; } const f = FOES[match.mode], a = E.think(S, f.slip); if (a && 'to' in a) Scene.look(a.to); await Scene.wait(a ? 240 : 380); if (r !== run) return; await perform(E.act(S, a)); }
    if (r === run && !S.over) { clock = TURN; showTime(); }
  }
  // Steps taken this turn can be taken back until something is summoned or attacked. Online, the server has already played them.
  let past = [];
  let plain = 0; // id of the creature told to attack without its skill
  function undo() {
    if (busy || !past.length || !S || S.over || !human() || net()) return; const { s, id, n } = past.pop(); if (match.reel) match.reel.evs.length = n; S = match.s = JSON.parse(s); pickU = id; pickC = -1; peek = 0; keep(); Scene.load(S); Sfx.play('tap'); draw();
  }
  // Ending early is easy to do by mistake, so it asks first when there is still something to do.
  function askEnd() {
    if (busy || !human() || S.over || dlg.open) return; if (lesson()) return follow('end', 1) && endTurn(); const n = S.units.filter(canAct).length, buy = canBuy(); if (!n && !buy) return endTurn(); const r = run;
    ask(`<h2>End your turn?</h2><p>${n ? `${n} of your creatures can still move or attack. ` : ''}${buy ? `You can still summon with ${S.P[S.cur].keys} ${S.P[S.cur].keys === 1 ? 'puzzle piece' : 'puzzle pieces'}.` : ''}</p><p>${S.P[1 - S.cur].name} plays next.</p><div class="row"><button class="sign hot" data-a="end"><b>End turn</b></button><button class="sign" data-a="stay"><b>Keep playing</b></button></div>`, { end: () => { if (r === run) endTurn(); }, stay: () => {} });
  }
  async function endTurn() { if (busy || !human() || S.over) return; const r = run; past = []; plain = pickU = peek = 0; pickC = -1; if (net()) return order([{ t: 'end' }]); await perform(E.endTurn(S)); if (r === run && !S.over) turn(); }
  const GROUND = { fire: 'On fire: 100 damage to anyone who stops or starts a turn here', lava: 'Lava: 100 damage to walkers who stop or start a turn here', swamp: 'Swamp: costs walkers two steps', poison: 'Poison ground: stop here and take 70 damage a turn for 3 turns', abyss: 'Abyss: a creature thrown in is gone for good. Flyers cross it.' };
  async function tap(i) {
    if (busy || !S || S.over || !human() || lesson() && !follow('hex', i)) return; const on = E.unitAt(S, i), u = S.units.find(x => x.id === pickU);
    if (pickC >= 0) { const c = pickC, ok = E.openHoles(S).includes(i); pickC = -1; if (ok) return net() ? order([{ t: 'summon', h: c, to: i }]) : (past = [], perform(E.summon(S, c, i))); }
    else if (u && u.p === S.cur) {
      const { o, from } = plan(u);
      if (net() && o[i] && o[i] !== 'sel') { return order(o[i] === 'go' ? [{ t: 'move', id: u.id, to: i }] : [...(o[i] === 'far' ? [{ t: 'move', id: u.id, to: from[i].i }] : []), { t: 'hit', id: u.id, to: i, plain: plain === u.id }]); }
      if (o[i] === 'go') { past.push({ s: JSON.stringify(S), id: u.id, n: match.reel ? match.reel.evs.length : 0 }); await perform(E.move(S, u.id, i)); if (S && !S.over && (!S.units.includes(u) || !canAct(u))) { pickU = 0; draw(); } return; }
      if (o[i] === 'hit' || o[i] === 'far') { const evs = o[i] === 'far' ? E.move(S, u.id, from[i].i) : []; past = []; await perform(evs.concat(E.attack(S, u.id, i, plain === u.id) || [])); if (S && !S.over && (!S.units.includes(u) || !canAct(u))) { pickU = 0; draw(); } return; }
    }
    pickU = peek = 0; if (on) { if (on.p === S.cur && on.id !== (u && u.id)) pickU = on.id; else if (on.p !== S.cur) peek = on.id; Sfx.play('tap'); } draw();
    const g = !on && (E.burning(S, i) ? 'fire' : E.ground(S, i)); if (g) $('#hint').textContent = GROUND[g];
  }
  // One piece of advice after a loss, read off the final board: the clearest mistake first.
  function advice(s, p) {
    const P = s.P[p], O = s.P[1 - p], held = q => Object.values(s.locks).filter(o => o === q).length, a = held(p), b = held(1 - p);
    if (s.over.why === 'out') return 'You had no creatures left to defend. Pull hurt ones back, and mix cheap cards with strong ones.';
    if (O.heart > 0 && O.heart <= 300) return `So close! Their shard had only ${Math.ceil(O.heart)} left.`;
    if (P.keys >= 4 && !E.full(s, p) && P.hand.some(k => C[k].cost <= P.keys)) return `You had ${P.keys} puzzle pieces left. Summon more creatures early.`;
    if (b > a) return `They held more puzzle gaps: ${b} to ${a}. That hurts your shard every turn, so claim gaps early.`;
    return '';
  }
  async function finish() {
    if (net()) return finishNet(); if (letter()) return finishLetter(); if (lesson()) return finishLesson();
    const S0 = S, w = S0.over.win, n = match.mode, duel = n === 'duel', won = w === 0; let loot = '';
    const why = S0.over.why === 'heart' ? '' : S0.over.why === 'out' ? `<p>${w < 0 ? 'Nobody has a creature left, and both shards are just as bright.' : `${S0.P[1 - w].name} ran out of creatures to defend the shard.`}</p>` : w < 0 ? '<p>Lights out, and both shards are glowing just as bright.</p>' : '<p>Lights out. The brighter shard wins.</p>';
    busy = true; $('#hand').classList.add('away'); $('#hint').textContent = ''; $('#end').disabled = true; Sfx.song(''); Sfx.play(duel || won ? 'win' : 'lose');
    if (duel) { note(S0, 'duel', 0); match = null; store(KEY + '-match', null); return ask(`<img src="${Art.creature(w < 0 ? 'waxy' : S0.P[w].face)}" alt=""><h2>${w < 0 ? 'A draw' : S0.P[w].name + ' wins'}</h2>${why}<div class="row"><button class="sign hot" data-a="again"><b>Play again</b></button><button class="sign" data-a="home"><b>Back to the bedroom</b></button></div>`, { again: () => begin('duel'), home: () => show('home') }, 'end'); }
    const pts = me.points, paid = await bank('finishMatch', match.id || 'device', n, won); if (!paid) return leave(); // kept: the bedroom offers to collect it
    match = null; store(KEY + '-match', null);
    if (paid.refused) return ask('<h2>This match no longer counts</h2><p>A newer one was started, maybe on another device.</p><div class="row"><button class="sign hot" data-a="home"><b>Back to the bedroom</b></button></div>', { home: leave }, 'end');
    note(S0, 'ladder', 0, paid.gain, me.points - pts); const { gain, first, gift } = paid; if (gift) { sel = gift; loot = card(gift, { lv: 1 }); }
    const champ = first && n === FOES.length - 1, more = won && !champ && me.won > n;
    ask(`<img src="${Art.creature(won ? avatar() : FOES[n].face)}" alt=""><h2>${w < 0 ? 'A draw' : won ? (champ ? 'You rule the dark' : FOES[n].name + ' is beaten') : FOES[n].name + ' wins'}</h2>${why}${loot ? `<p>${C[gift].name} joins your dreadlings.</p>` : won || w < 0 ? '' : `<p class="tip">${advice(S0, 0) || 'Level up your team in Dreadlings, or try a different eight.'}</p>`}<div class="loot">${loot}<span class="purse">${ic('candy')}<b>+${gain}</b></span></div>${me.points > pts ? `<p>+${me.points - pts} ranking points</p>` : ''}<div class="row"><button class="sign hot" data-a="go"><b>${more ? 'Next rival' : won ? 'Rematch' : 'Try again'}</b></button><button class="sign" data-a="album"><b>Dreadlings</b></button><button class="sign" data-a="home"><b>Bedroom</b></button></div>`, { go: () => begin(more ? n + 1 : n), album: () => { tab = 'mine'; show('album'); }, home: () => show('home') }, 'end');
  }
  // ---------- online: the battle server holds the real match, this only shows it ----------
  let held = null, line = Promise.resolve(), pay = null, lag = 0, rival = '';
  function versusWho() {
    ask(`<h2>Battle a player</h2>${crowd ? `<p class="online">${crowdText()}</p>` : ''}<p class="online waiting" ${waiting ? '' : 'hidden'}>${waitText()}</p><div class="row"><button class="sign hot" data-a="find"><b>Find an opponent</b><br>Online, one on one</button><button class="sign" data-a="friend"><b>Play a friend</b><br>Online, with a code</button><button class="sign" data-a="here"><b>Same device</b><br>Take turns</button></div><p>Online you bring your own eight, and every card counts as level 1.</p>`, { find: () => net1({ kind: 'find' }), friend, here: () => { Online.asked = true; begin('duel'); } });
  }
  const noNet = () => ask('<h2>Online needs Builda</h2><p>Open Dreadlings in the Builda app to battle other players. Two players on one device works everywhere.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>');
  function friend() {
    if (!Online.can()) return noNet();
    ask('<h2>Play a friend</h2><label class="code">Got a code? <input id="code" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="200" placeholder="Paste it here"></label><div class="row"><button class="sign hot" data-a="join"><b>Join</b></button><button class="sign" data-a="host"><b>Make a code</b></button><button class="sign" data-a="no"><b>Back</b></button></div>', { join: () => { const code = $('#code').value.trim(); if (code) net1({ kind: 'join', code }); else friend(); }, host: () => net1({ kind: 'host' }), no: versusWho });
  }
  const WRONG = { ROOM_FULL: 'That room is already full.', ROOM_NOT_FOUND: 'No room has that code. It may have closed.', ROOM_CLOSED: 'That room has closed.', MATCH_ROLE_BUSY: 'Your last battle is still closing. Wait half a minute, then try again.', MATCH_TICKET_TERMINAL: 'Nobody turned up this time. Try again, or play a friend.', RELEASE_ONLY: 'Online battles work once the game is published.', CLIENT_SERVER_VERSION_UNSUPPORTED: 'Update the game to battle online.' };
  const net1 = (how, behind) => (Online.can() ? need(() => search(how, behind))() : noNet());
  // Nobody there after 40 seconds: play the computer, and the search goes on behind that match.
  // hunt numbers the searches, so an old one can tell that it was given up. aside: searching behind a match.
  const PATIENCE = 40000; let hunt = 0, aside = false;
  const seek = (text, off) => { const b = $('#seek'); b.hidden = !text; b.disabled = !!off; b.firstElementChild.textContent = text; };
  function quit() { hunt++; looking(false); aside = false; seek(''); line = Promise.resolve(); Online.leave(); }
  function patience(h) {
    if (h !== hunt || net()) return;
    ask(`<h2>Nobody is here yet</h2><p>Play the computer while you wait. We keep looking, and your match is saved if a player turns up.</p><div class="row"><button class="sign hot" data-a="bot"><b>${match ? 'Continue my match' : 'Play the computer'}</b><br>while you wait</button><button class="sign" data-a="no"><b>Cancel</b></button></div>`, { bot: () => { if (h !== hunt || net()) return; aside = true; seek('Looking for an opponent'); match ? enter(false) : begin(nextFoe()); }, no: quit }, 'end');
  }
  // behind: a match against the computer is on, so the search goes on behind it from the start.
  async function search(how, behind) {
    const h = ++hunt, find = how.kind === 'find'; aside = !!behind; seek(behind ? 'Looking for an opponent' : ''); looking(find); if (find && !behind) setTimeout(patience, PATIENCE, h);
    const wait = html => ask(`<h2>${how.kind === 'find' ? 'Looking for an opponent' : how.kind === 'host' ? 'Waiting for your friend' : 'Joining'}</h2>${html}<div class="row"><button class="sign" data-a="no"><b>Cancel</b></button></div>`, { no: quit }, 'end');
    if (!behind) wait('<p class="dots">Under the bed\u2026</p>'); line = Promise.resolve(); let r = 0;
    const next = f => (line = line.then(f).catch(e => console.error(e))), clean = async m => { const foe = 1 - m.me; if (!m.name) m.name = rival || 'Rival'; m.s.P[foe].name = m.name; m.s.P[m.me].name = myName(); return m.s; };
    const got = (m, f) => next(async () => { if (!net() || run !== r) return; clearTimeout(lag); const s = await clean(m); match.s = S = s; match.n = m.n; await f(m); });
    const again = () => setTimeout(() => { if (h === hunt && !net()) go(); }, 1000);
    const go = async () => { const t0 = Date.now(); try {
      await Online.open(how, { team: me.team, face: avatar() }, {
        code: c => { wait(`<p>Send this code to your friend. They tap Multiplayer, then Play a friend, and paste it there.</p><output class="code">${c.replace(/[^\w:.-]/g, '')}</output><button class="sign hot" id="copy"><b>Copy code</b></button>`); $('#copy').onclick = async () => { try { await navigator.clipboard.writeText(c); } catch { const g = getSelection(); g.selectAllChildren($('output.code')); document.execCommand('copy'); } $('#copy b').textContent = 'Copied'; }; },
        start: m => next(async () => { rival = (await Online.nameOf(m.ids[1 - m.me])).replace(/[<>&"']/g, '').trim().slice(0, 14); if (h !== hunt) return; looking(false);
          if (aside) { seek('Opponent found!', true); Sfx.play('slam'); await new Promise(ok => setTimeout(ok, 900)); }
          while (working) await new Promise(ok => setTimeout(ok, 100)); // a reward or a new match is being saved: let it finish
          aside = false; seek(''); dlg.close(); held = guest() ? held : match; pay = null; match = { mode: 'online', me: m.me, n: m.n, s: await clean(m) }; const go = enter(true); r = run; await go; }),
        play: m => got(m, async () => { if (m.evs.some(e => e.t === 'turn')) clock = TURN; await perform(m.evs); if (S && u0() && !canAct(u0())) { pickU = 0; draw(); } }),
        full: m => got(m, async () => { busy = false; Scene.load(S); if (S.over) return finish(); draw(); }),
        peer: m => { if (net() && !S.over) $('#hint').textContent = m.on ? 'Your rival is back' : 'Your rival lost connection. Waiting up to 30 seconds'; },
        paid: m => { pay = m.gain; }, link: ok => { if (net()) $('#hint').textContent = ok ? '' : 'Reconnecting\u2026'; },
        closed: () => next(() => { if (net() && !S.over) lost('The connection was lost for too long, so the battle ended.'); else if (!net() && h === hunt) { if (find) Online.leave().then(again); else lost('The room closed.'); } })
      });
    } catch (e) {
      console.warn('online', e.code || e); if (h !== hunt) return;
      if (find && e.code === 'MATCH_TICKET_TERMINAL' && Date.now() - t0 > 3000) return again(); // the queue gave up, the player has not
      hunt++; looking(false); if (aside) { aside = false; seek('Search stopped', true); return setTimeout(() => { if (!aside) seek(''); }, 3000); }
      lost(WRONG[e.code] || 'Couldn\u2019t reach the battle server. Check your connection and try again.'); } };
    go();
  }
  // ---------- tutorials: a set board, one thing to do at a time, and an arrow on it ----------
  const LESSON = R.MISSIONS.map((m, i) => (m.stat === 'lesson' ? i : -1)).filter(i => i >= 0);
  function startLesson(i, first) {
    if (i >= Lesson.LESSONS.length) { tab = 'mine'; swapping = flipped = false; sel = me.team[0]; $('#shelf').scrollTop = 0; show('album'); forming = { i, n: 0, team: me.team.join() }; guide(); return arrow(); }
    if (first) { prefs.tutored = true; savePrefs(); } held = guest() ? held : match; const s = Lesson.board(i); s.P[0].name = myName(); s.P[0].face = avatar(); s.P[1].name = FOES[0].name; s.P[1].face = FOES[0].face;
    match = { mode: 'lesson', i, step: 0, first, s }; enter(false); point();
  }
  // The step the player is at. A creature that is picked already need not be tapped again.
  function step() {
    if (!lesson()) return null; const l = Lesson.LESSONS[match.i].steps; let st = l[match.step]; const u = S.units.find(x => x.id === pickU); if (st && 'unit' in st && u && u.at === Lesson.spot(S, st.unit)) st = l[++match.step]; return st || null;
  }
  const target = st => ['next', 'hole', 'unit', 'go', 'hit'].filter(k => k in st).map(k => Lesson.spot(S, st[k]))[0];
  const aim = o => { const st = step(), t = st ? target(st) : undefined, out = {}; for (const i in o) if (+i === t || o[i] === 'sel') out[i] = o[i]; return out; };
  // Only the thing asked for works. Anything else makes the arrow jump.
  function follow(kind, v) {
    const st = step(); if (st && (kind === 'hex' ? !('next' in st) && target(st) === v : st[kind] === v)) { match.step++; return true; }
    return nudge();
  }
  const nudge = () => { Sfx.play('no'); const p = $('#point'); p.classList.remove('hey'); void p.offsetWidth; p.classList.add('hey'); return false; };
  function point() {
    const p = $('#point'), on = lesson() && !$('#match').hidden; if (!on) { p.hidden = true; return; } requestAnimationFrame(point);
    const st = busy || S.over || !human() || dlg.open ? null : Lesson.LESSONS[match.i].steps[match.step]; let at = null;
    if (st) { const o = $('#match').getBoundingClientRect(), el = 'card' in st ? $(`#hand [data-h="${st.card}"]`) : 'end' in st ? $('#end') : 'skill' in st ? $('#info [data-m="1"]') : null; if (el) { const r = el.getBoundingClientRect(); at = [r.left - o.left + r.width / 2, r.top - o.top]; } else if (target(st) >= 0) at = Scene.where(target(st), 'unit' in st || 'hit' in st || 'next' in st && E.heartAt(S, target(st)) >= 0 ? 1.7 : 0.3); }
    const t = st ? target(st) : undefined; if (st) $('#match').classList.toggle('up', t >= 0 && innerHeight > innerWidth && Scene.where(t, 0)[1] > innerHeight * 0.54); // upright, the words move away from a hex near the bottom
    p.hidden = !at; if (at) p.style.transform = `translate(${at[0]}px, ${Math.max(46, at[1])}px)`;
  }
  // The team tutorial runs on the real team screen, with the player's own cards. What to do next follows from what is picked.
  const FORM = [['These eight creatures are your team. Only they come to your hand in a battle.', '#shelf .team'], ['Mix cheap and strong cards. Cheap ones come out early, strong ones win later.', '#shelf .team'],
    ['Tap a creature that is not in your team yet.', '#shelf .grid:not(.team) [data-k]:not(.mate)'], ['Tap Put in team.', '#swap'], ['Now tap the teammate it should replace.', '#shelf .team [data-k]'], ['Your team is ready! Swap creatures any time, or tap Auto team for a good mix.', '#auto']];
  const formed = () => forming.n < 2 ? forming.n : me.team.join() !== forming.team ? 5 : swapping ? 4 : me.team.includes(sel) ? 2 : 3;
  function guide() {
    $('#guide').hidden = !forming; $('#album').classList.toggle('roomy', !!forming && formed() !== 3); if (!forming) return; const f = formed(), el = $(FORM[f][1]); $('#guide p').textContent = FORM[f][0]; $('#guide-next').hidden = f > 1 && f < 5;
    if (f !== forming.at) { forming.at = f; if (el) el.scrollIntoView({ block: 'nearest' }); }
  }
  function arrow() {
    const p = $('#point'); if (!forming) { p.hidden = true; $('#match').appendChild(p); return; } requestAnimationFrame(arrow); const box = $('#album'), f = formed(), el = dlg.open || f < 2 || f === 5 ? null : $(FORM[f][1]); if (p.parentNode !== box) box.appendChild(p);
    p.hidden = !el; if (el) { const r = el.getBoundingClientRect(), o = box.getBoundingClientRect(); p.style.transform = `translate(${r.left - o.left + r.width / 2}px, ${Math.max(46, r.top - o.top + (f === 3 ? 8 : 46))}px)`; }
  }
  $('#album').addEventListener('click', e => {
    if (!forming || e.target.closest('[data-home], #guide')) return; const f = formed(); if (f > 1 && f < 5 && e.target.closest(FORM[f][1])) return;
    e.stopPropagation(); e.preventDefault(); nudge();
  }, true);
  $('#guide-next').onclick = () => { if (!forming) return; Sfx.play('tap'); if (formed() === 5) return finishLesson(); forming.n++; guide(); };
  const outLesson = to => { $('#match').classList.remove('up'); run++; S = null; busy = false; match = held; held = null; $('#point').hidden = true; show(to); };
  const leaveLesson = () => { const first = lesson() && match.first; outLesson(first ? 'home' : 'missions'); if (first) begin(nextFoe()); };
  function finishLesson() {
    const team = forming, { i } = team || match, nr = LESSON[i], m = R.MISSIONS[nr], p = PACKS[m.pack], got = me.q.got.includes(nr), more = i + 1 < LESSON.length, r = run, away = () => team ? show('missions') : outLesson('missions'); if (!team) { busy = true; $('#hand').classList.add('away'); $('#hint').textContent = ''; $('#end').disabled = true; Sfx.song(''); } Sfx.play('win'); if (!i && !prefs.taught) doneTips();
    const next = () => { away(); startLesson(i + 1); };
    ask(`<img src="${Art.creature(got || m.coins ? avatar() : p.face)}" alt=""><h2>Tutorial ${i + 1} done!</h2>${got ? '' : `<p>Your reward: ${m.coins ? `${m.coins} coins` : p.name}</p>`}<div class="row">${got ? (more ? '<button class="sign hot" data-a="next"><b>Next tutorial</b></button>' : '') : `<button class="sign green" data-a="open"><b>${m.coins ? 'Collect' : 'Open pack'}</b></button>`}<button class="sign" data-a="out"><b>${got ? 'Missions' : 'Later'}</b></button></div>`, { next, out: away,
      open: async () => { const x = await bank('claim', nr, packId()); if (r !== run || team && !forming) return; if (!x) return finishLesson(); away(); if (x.refused) return Sfx.play('no'); if (m.coins) return Sfx.play('win'); reveal(p, x.got); } }, 'end');
  }
  // ---------- Pillow Post: battles by letter, a turn now and the answer whenever the rival is back ----------
  // The server keeps the board after every turn. A turn that is not finished yet stays on this device, so closing the game takes nothing back.
  let turns = 0; const DESK = 5, letters = f => { const l = Bank.get(KEY + '-mail') || {}; f(l); store(KEY + '-mail', l); };
  Bank.onMail = n => { turns = n; $$('.dot.letters').forEach(d => { d.hidden = !n; d.textContent = n; }); if (!$('#mail').hidden) mail(); };
  const count = l => { turns = l ? l.filter(m => m.st > 0).length : 0; $$('.dot.letters').forEach(d => { d.hidden = !turns; d.textContent = turns; }); return l; };
  const asleep = ms => { const m = Math.ceil(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `Closes in ${d} d ${h % 24} h` : h ? `Closes in ${h} h` : `Closes in ${m} min`; };
  let mails = 0, places = DESK, sentOne = false; // free places on the desk, and whether a letter already waits for a rival
  async function mail() {
    const box = $('#letters'), me0 = ++mails, here = () => me0 === mails && !$('#mail').hidden, say = t => (box.innerHTML = `<p>${t}</p>`), add = $('#new-letter'); if (!box.children.length) say('Looking in the post box\u2026');
    let l; try { l = count(await Bank.call('mails')); } catch (e) { console.warn('mails', e.code); if (here()) { say('Can\u2019t reach the post box. Close this and try again.'); add.hidden = true; } return; }
    if (!here()) return; add.hidden = !l; if (!l) return say('Pillow Post opens in the published game on Builda. It sends your turns to other players there.');
    letters(o => { for (const id in o) if (!l.some(m => m.id === id && m.st < 2)) delete o[id]; });
    const ids = [...new Set(l.map(m => m.foe).filter(Boolean))]; let who = {}; if (ids.length) try { const r = await Builda.getRoleInfo(ids, { timeoutMs: 5000 }); who = r.ok ? r.data : {}; } catch { /* the letters open without names */ }
    if (!here()) return; const name = m => { const n = esc(clean((who[m.foe] || {}).userName)); return n ? `<span data-raw>${n}</span>` : 'Rival'; }, rank = m => (m.st === 1 ? 0 : m.st === 2 ? 1 : 2); free = Math.max(0, DESK - l.filter(m => m.st < 2).length); places = free; sentOne = l.some(m => !m.foe); add.hidden = free < 2; add.firstChild.textContent = `Start ${free} battles`;
    box.innerHTML = (l.length ? '' : '<p>No battles yet. Start one: you play a turn, close the game, and come back when your rival has answered. Each player has 2 days for a turn.</p>') + l.sort((a, b) => rank(a) - rank(b) || a.left - b.left).map(m => m.foe
      ? `<li class="s${m.st}"><span class="stamp">${face(E.CREATURES[m.face] ? m.face : 'sock')}</span><div><strong>${name(m)}</strong><small>${E.MAPS[Mail.map(m.id)].name}, turn ${m.turn}</small><small class="now">${m.st === 2 ? 'The battle is over' : m.st ? 'Your turn' : 'Waiting for their answer'}</small>${m.st === 2 ? '' : `<small>${asleep(m.left)}</small>`}</div><button class="sign ${m.st === 1 ? 'hot' : m.st ? 'green' : ''}" data-open="${m.id}"><b>${m.st === 1 ? 'Play' : m.st ? 'Result' : 'Look'}</b></button></li>`
      : `<li class="s0"><span class="stamp empty"></span><div><strong>Looking for a rival</strong><small>You can close the game.</small></div><button class="sign" data-stop="${m.id}"><b>Cancel</b></button></li>`).join('')
      + '<li class="free"><button data-new><span class="stamp empty"></span><b>New battle</b></button></li>'.repeat(free);
  }
  const shut = () => { const l = letter(); run++; S = null; busy = false; skip = null; $('#match').classList.remove('rerun'); if (l) { match = held; held = null; } show('mail'); };
  async function newLetter(n = 1) {
    let r, sent = 0; const had = sentOne, team = { face: avatar(), team: me.team };
    for (let i = 0; i < n; i++) { r = await bank('mailJoin', team); if (!r || r.refused) break; if (!r.paired) sent++; }
    if (r && r.refused && r.refused !== 'desk_full' && !sent) return ask('<h2>Update the game</h2><p>Pillow Post needs the newest version of Dreadlings.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>');
    if (n === 1 && r && r.paired) return openLetter(r.id, 6); mail(); if (!sent || had) return;
    ask(`<h2>${sent > 1 ? 'Your letters are in the post box' : 'Your letter is in the post box'}</h2><p>${sent > 1 ? 'The next players who open Pillow Post get them and play first.' : 'The next player who opens Pillow Post gets it and plays first.'} A red number on Pillow Post tells you when it is your turn.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>`);
  }
  // After a turn: straight on to the next battle that waits for you, if there is one.
  const onward = async id => { try { return count(await Bank.call('mails')).filter(m => m.st === 1 && m.id !== id).sort((a, b) => a.left - b.left)[0]; } catch { return null; } };
  async function openLetter(id, tries = 0) {
    let o = await bank('mailRead', id); if (!o) return;
    if (o.refused === 'not_ready' && tries) { await new Promise(ok => setTimeout(ok, 700)); return openLetter(id, tries - 1); }
    if (o.refused) { await bank('mailDrop', id); return mail(); }
    let kept = (Bank.get(KEY + '-mail') || {})[id]; if (kept && kept.n !== o.n) kept = null;
    if (kept && kept.done && !o.over) { const r = await bank('mailTurn', id, kept.done); if (!r) return; letters(l => delete l[id]); return r.refused ? mail() : openLetter(id); } // it was finished, but never arrived
    const foe = 1 - o.me, name = clean(await Online.nameOf(o.roles[foe])) || 'Rival', team = i => o.teams[i].split(','), from = Mail.board(o.from), now = Mail.board(o.now), evs = Mail.moves(o.evs);
    if (o.n ? !from || !now || !evs : ![0, 1].every(i => team(i).every(k => E.CARDS.includes(k)))) return ask('<h2>This letter can\u2019t be read</h2><p>It was written with another version of the game. Update Dreadlings and open it again.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>');
    const dress = s => { s.P[o.me].name = myName(); s.P[foe].name = name; return s; }, film = o.n ? { p: (o.n - 1) % 2, from: JSON.stringify(dress(from)), evs } : null;
    if (!o.n && o.me && !o.over) { mail(); return ask(`<h2>${name} plays first</h2><p>You get your turn as soon as they send theirs.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>`); }
    const mid = kept && !o.over, seat = i => ({ name: '', face: o.faces[i], team: team(i), lv: {} }), s = dress(mid ? kept.s : now || E.create({ map: Mail.map(id), players: [seat(0), seat(1)] }));
    held = guest() ? held : match; match = { mode: 'mail', id, me: o.me, n: o.n, s, film, reel: mid ? kept.reel : null, ended: o.over ? { win: o.win, why: o.why } : null }; if (!match.reel) { S = s; spool(); }
    enter(!o.n && !mid && !o.over, !!film && !mid && film.p !== o.me);
  }
  // Hands the finished turn in while its animation still plays.
  async function post() {
    const { id, done } = match;
    try { await Bank.call('mailTurn', id, done); letters(l => delete l[id]); return 'sent'; } catch (e) { console.warn('mailTurn', e.code, e.authorCode || ''); if (e.code === 'rejected') { letters(l => delete l[id]); return 'late'; } Bank.drop(); return 'lost'; }
  }
  async function sealed(sent) {
    const r = run, how = await sent; if (r !== run) return; const foe = S.P[1 - match.me].name;
    if (how === 'lost') return ask('<h2>Your turn was not sent</h2><p>It is kept on this device. Check your connection and try again.</p><div class="row"><button class="sign hot" data-a="again"><b>Try again</b></button><button class="sign" data-a="later"><b>Later</b></button></div>', { again: () => sealed(post()), later: shut }, 'end');
    if (how === 'late') return ask('<h2>Too late</h2><p>This battle was already closed.</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>', { ok: shut }, 'end');
    if (S.over) return finish(); Sfx.play('card'); const next = await onward(match.id); if (r !== run) return;
    ask(`<h2>Your turn is sent</h2><p>${foe} has 2 days to answer. You can close the game now.</p><div class="row">${next ? '<button class="sign hot" data-a="next"><b>Next battle</b></button>' : ''}<button class="sign ${next ? '' : 'hot'}" data-a="mail"><b>Pillow Post</b></button><button class="sign" data-a="home"><b>Back to the bedroom</b></button></div>`, { next: () => { shut(); openLetter(next.id); }, mail: shut, home: () => { shut(); show('home'); } }, 'end');
  }
  async function finishLetter() {
    const s = S, { id, me: seat } = match, r = run, { win: w, why } = over(), won = w === seat, foe = s.P[1 - seat], pts = me.points; busy = true; $('#hand').classList.add('away'); $('#hint').textContent = ''; $('#end').disabled = true; Sfx.song(''); Sfx.play(won ? 'win' : 'lose');
    // The reward arrives by itself, a moment after the last turn.
    let gain = 0; try { for (let i = 0; i < 12; i++) { const m = (await Bank.call('mails')).find(x => x.id === id); if (!m || m.st === 2) { gain = m ? m.gain : 0; break; } await new Promise(ok => setTimeout(ok, 400)); } me = (await Bank.call('load')).me; labels(); note({ ...s, over: { win: w, why } }, 'mail', seat, gain, me.points - pts); await Bank.call('mailDrop', id); count(await Bank.call('mails')); letters(l => delete l[id]); } catch (e) { console.warn('letter', e.code); }
    if (r !== run) return; const up = me.points - pts, told = { late: won ? 'They did not answer for 2 days.' : 'You did not answer for 2 days.', gone: won ? 'They left the battle.' : 'You left the battle.', out: w < 0 ? 'Nobody has a creature left, and both shards are just as bright.' : won ? 'They ran out of creatures to defend their shard.' : 'You ran out of creatures to defend your shard.', lights: w < 0 ? 'Lights out, and both shards are glowing just as bright.' : 'Lights out. The brighter shard wins.' }[why] || '';
    ask(`<img src="${Art.creature(won ? avatar() : foe.face)}" alt=""><h2>${w < 0 ? 'A draw' : won ? 'You beat ' + foe.name : foe.name + ' wins'}</h2>${told ? `<p>${told}</p>` : ''}${gain ? `<div class="loot"><span class="purse">${ic('candy')}<b>+${gain}</b></span></div>` : ''}${up > 0 ? `<p>+${up} ranking points</p>` : ''}<div class="row"><button class="sign hot" data-a="mail"><b>Pillow Post</b></button><button class="sign" data-a="home"><b>Back to the bedroom</b></button></div>`, { mail: shut, home: () => { shut(); show('home'); } }, 'end');
  }
  const mailMenu = () => ask(`<h2>Pillow Post</h2><p>Your moves are kept. You can leave now and finish your turn later.</p><div class="row"><button class="sign hot" data-a="back"><b>Back to match</b></button><button class="sign" data-a="help"><b>How to play</b></button><button class="sign" data-a="mute"><b>${prefs.mute ? 'Turn sound on' : prefs.quiet ? 'Turn sound off' : 'Turn music off'}</b></button><button class="sign" data-a="fast"><b>${Scene.speed > 1 ? 'Normal speed' : 'Faster fights'}</b></button><button class="sign" data-a="leave"><b>Leave match</b></button><button class="sign" data-a="end"><b>Give up</b></button></div>`, { help: () => help(), mute, fast: () => (Scene.speed = Scene.speed > 1 ? 1 : 1.9), leave: () => { if (letter()) shut(); },
    end: () => ask('<h2>Give up this battle?</h2><p>Your rival wins it.</p><div class="row"><button class="sign" data-a="yes"><b>Give up</b></button><button class="sign hot" data-a="no"><b>Keep playing</b></button></div>', { yes: async () => { if (!letter()) return; const { id } = match; shut(); if (await bank('mailGiveUp', id)) { letters(l => delete l[id]); mail(); } } }) });
  const u0 = () => S.units.find(x => x.id === pickU);
  // Ask the server, then wait for its answer. If none comes, ask what the board looks like now.
  function order(steps) { busy = true; draw(); Online.act(steps); clearTimeout(lag); lag = setTimeout(() => net() && !S.over && Online.sync(), 5000); }
  function hang() { clearTimeout(lag); Online.leave(); match = held; held = null; leave(); }
  function lost(why) { if (net()) hang(); else Online.leave(); ask(`<h2>No battle</h2><p>${why}</p><div class="row"><button class="sign hot" data-a="ok"><b>OK</b></button></div>`); }
  async function finishNet() {
    const s = S, match0 = match.me, w = s.over.win, won = w === match.me, foe = s.P[1 - match.me]; busy = true; $('#hand').classList.add('away'); $('#hint').textContent = ''; $('#end').disabled = true; Sfx.song(''); Sfx.play(won ? 'win' : 'lose');
    for (let i = 0; i < 24 && pay === null; i++) await new Promise(ok => setTimeout(ok, 250)); const gain = pay || 0;
    const pts = me.points; hang(); await bank('load'); const up = me.points - pts; note(s, 'online', 1 - s.P.indexOf(foe), gain, up);
    const why = { gone: won ? 'They left the battle.' : 'You left the battle.', away: won ? 'They ran out of time twice.' : 'You ran out of time twice.', out: w < 0 ? 'Nobody has a creature left, and both shards are just as bright.' : won ? 'They ran out of creatures to defend their shard.' : 'You ran out of creatures to defend your shard.', lights: w < 0 ? 'Lights out, and both shards are glowing just as bright.' : 'Lights out. The brighter shard wins.' }[s.over.why] || '';
    ask(`<img src="${Art.creature(won ? avatar() : foe.face)}" alt=""><h2>${w < 0 ? 'A draw' : won ? 'You beat ' + foe.name : foe.name + ' wins'}</h2>${why ? `<p>${why}</p>` : ''}${w >= 0 && !won && !['gone', 'away'].includes(s.over.why) && advice(s, match0) ? `<p class="tip">${advice(s, match0)}</p>` : ''}${gain ? `<div class="loot"><span class="purse">${ic('candy')}<b>+${gain}</b></span></div>` : ''}${up > 0 ? `<p>+${up} ranking points</p>` : ''}<div class="row"><button class="sign hot" data-a="again"><b>Find another</b></button>${match ? '<button class="sign" data-a="old"><b>Continue my match</b></button>' : ''}<button class="sign" data-a="home"><b>Back to the bedroom</b></button></div>`, { again: () => net1({ kind: 'find' }), old: () => { if (match) enter(false); }, home: () => show('home') }, 'end');
  }
  function help() {
    ask(`<h2>How to play</h2><dl><dt>Win</dt><dd>Shatter the other player\u2019s dream shard before they shatter yours. It cracks as you damage it. You also win if the other player has no creature on the board and none left to summon.</dd><dt>Undo</dt><dd>Moved to the wrong hex? Tap Undo to take the step back. It works until you attack, summon or end your turn, but not in online battles.</dd><dt>Summon</dt><dd>Spend puzzle pieces on a card, then tap one of your glowing mouse holes. Every card works once a battle. A small board holds 5 creatures a side, a large one 8.</dd><dt>Fight</dt><dd>Each creature has two actions a turn: move twice, attack twice, or one of each, in any order. New creatures can act right away. Tap your creature, then the red enemy you want to hit. Melee hits the hex next to it; Range 3 reaches three hexes. If the enemy is too far, your creature walks closer first. You have 60 seconds a turn; the pause menu can switch the timer off.</dd><dt>Skills</dt><dd>Most skills work by themselves. Strong ones rest 1 or 2 turns after use, so you choose: tap Skill or Attack in the creature\u2019s box, then the enemy. The number over a creature counts down its rest.</dd><dt>Puzzle gaps</dt><dd>End a move on a puzzle gap to claim it. Taking the lead in gaps hits the other player\u2019s shard for ${E.ZAP}. Then, at the start of each of your turns, it loses ${E.ZAP} for every gap you hold more than they do, up to ${E.ZAP * E.DRAIN}, until they take gaps back. If you hold the same number, or fewer, it does no damage. Each gap you hold also gives an extra puzzle piece every turn.</dd><dt>Ground</dt><dd>Swamp takes two steps to enter. Lava burns for 100 when a creature stops on it or starts a turn there. Poison ground poisons. An abyss swallows anyone shoved into it, whatever their health. Flyers ignore all four. Tap a hex to read it.</dd><dt>Lights out</dt><dd>When both players run out of puzzle pieces, three turns remain. Then the brighter shard wins.</dd><dt>Tiers</dt><dd>The ghosts on a card show how rare it is: ${Object.keys(TIERS).map(k => `${pips(k)}`).join(' ')}. Dreadlings lists the exact chance of each card.</dd><dt>Look around</dt><dd>Drag to pan, pinch or scroll to zoom, tap any creature to read it.</dd></dl><div class="row"><button class="sign hot" data-a="ok"><b>Got it</b></button><button class="sign" data-a="teach"><b>Tutorials</b></button></div>`.replace($('#match').hidden ? '' : /<button class="sign" data-a="teach">.*?<\/button>/, ''), { teach: need(() => show('missions')) });
  }
  const leave = () => { run++; S = null; busy = false; show('home'); };

  // ---------- wiring ----------
  $('#go-play').onclick = need(() => { Sfx.play('tap'); const go = () => (!prefs.tutored && !prefs.taught && !me.won && !match ? startLesson(0, true) : begin(nextFoe())); prefs.named ? go() : rename(go); }); $('#go-name').onclick = () => { Sfx.play('tap'); rename(); }; $('#go-resume').onclick = () => (match.mode === 'duel' ? enter(false) : need(() => match ? enter(false) : home())()); $('#go-duel').onclick = () => { Sfx.play('tap'); begin('duel'); }; $('#go-mail').onclick = need(() => { Sfx.play('tap'); show('mail'); }); $('#go-help').onclick = () => help();
  $('#go-album').onclick = need(() => { Sfx.play('tap'); show('album'); }); $('#go-packs').onclick = need(() => { Sfx.play('tap'); show('packs'); }); $('#go-ladder').onclick = need(() => { Sfx.play('tap'); show('ladder'); });
  $('#go-missions').onclick = need(() => { Sfx.play('tap'); show('missions'); }); $('#go-ranks').onclick = need(() => { Sfx.play('tap'); show('ranks'); });
  $('#ranks .tabs').onclick = e => { const b = e.target.closest('[data-page]'); if (b) { Sfx.play('tap'); page = b.dataset.page; ranks(); } };
  $('#rungs').onclick = e => { const b = e.target.closest('[data-foe]'); if (b) { Sfx.play('tap'); begin(+b.dataset.foe); } };
  $$('[data-home]').forEach(b => (b.onclick = () => { swapping = false; Sfx.play('tap'); show('home'); })); $$('[data-mute]').forEach(b => (b.onclick = mute));
  // The cards still to come: tap "3 more" or swipe across the hand. Their order stays a surprise.
  function coming() {
    if (busy || !human() || !S || S.over || lesson() || dlg.open) return; const l = S.P[S.cur].deck, seen = l.filter(k => C[k]).sort((a, b) => C[a].cost - C[b].cost || (a < b ? -1 : 1)); if (!l.length) return; Sfx.play('card');
    ask(`<h2>Your next cards</h2><p>When you summon a creature, one of these takes its place.</p>${seen.length ? `<div class="rest">${seen.map(k => card(k, { attr: 'disabled' })).join('')}</div>` : ''}<div class="row"><button class="sign hot" data-a="ok"><b>Back to match</b></button></div>`, {}, 'coming');
  }
  let drag = null, swiped = false;
  $('#hand').onpointerdown = e => { drag = [e.clientX, e.clientY]; swiped = false; };
  addEventListener('pointerup', e => { if (!drag) return; const x = Math.abs(e.clientX - drag[0]), y = Math.abs(e.clientY - drag[1]); drag = null; if (x > 36 && x > y * 1.5) { swiped = true; setTimeout(() => { swiped = false; coming(); }, 0); } });
  addEventListener('pointercancel', () => { drag = null; });
  $('#hand').onclick = e => { if (swiped) return; if (e.target.closest('[data-more]')) return coming(); const b = e.target.closest('[data-h]'); if (!b || busy) return; const i = +b.dataset.h; if (lesson() && !follow('card', i)) return; Sfx.play('card'); pickU = peek = 0; pickC = pickC === i ? -1 : i; draw(); };
  $('#new-letter').onclick = need(() => { Sfx.play('tap'); newLetter(places); }); $('#letters').onclick = async e => { const b = e.target.closest('button'); if (!b) return; Sfx.play('tap'); if (b.dataset.open) return openLetter(b.dataset.open); if ('new' in b.dataset) return need(() => newLetter())(); const r = await bank('mailCancel', b.dataset.stop); if (r) setTimeout(mail, r.gone ? 400 : 0); };
  $('#film').onclick = () => { if (!busy) { Sfx.play('tap'); roll(); } }; $('#skip').onclick = () => { if (skip) { Sfx.play('tap'); skip(); } };
  $('#seek').onclick = () => { Sfx.play('tap'); quit(); }; $('#end').onclick = askEnd; $('#undo').onclick = undo; $('#coach-skip').onclick = () => { if (lesson()) return leaveLesson(); doneTips(); draw(); }; $('#coach-next').onclick = () => { if (busy || !lesson()) return; match.step++; Sfx.play('tap'); draw(); };
  $('#info').onclick = e => { const b = e.target.closest('[data-m]'); if (b && !busy && (!lesson() || follow('skill', +b.dataset.m))) { plain = +b.dataset.m ? 0 : pickU; Sfx.play('tap'); draw(); } };
  $('#menu').onclick = () => lesson() ? ask('<h2>Tutorial</h2><p>You can play it again any time from Missions.</p><div class="row"><button class="sign hot" data-a="back"><b>Keep playing</b></button><button class="sign" data-a="leave"><b>Leave</b></button></div>', { leave: leaveLesson }) : letter() ? mailMenu() : net() ? ask(`<h2>Online battle</h2><p>The clock keeps running. Leaving now counts as a loss.</p><div class="row"><button class="sign hot" data-a="back"><b>Back to match</b></button><button class="sign" data-a="mute"><b>${prefs.mute ? 'Turn sound on' : prefs.quiet ? 'Turn sound off' : 'Turn music off'}</b></button><button class="sign" data-a="leave"><b>Give up</b></button></div>`, { mute, leave: () => { if (!net() || S.over) return; note({ ...S, over: { win: 1 - match.me, why: 'gone' } }, 'online', match.me); Online.giveUp(); hang(); } }) : ask(`<h2>Paused</h2><p>Your match is saved. You can leave and continue it later.</p><div class="row"><button class="sign hot" data-a="back"><b>Back to match</b></button><button class="sign" data-a="help"><b>How to play</b></button><button class="sign" data-a="mute"><b>${prefs.mute ? 'Turn sound on' : prefs.quiet ? 'Turn sound off' : 'Turn music off'}</b></button><button class="sign" data-a="timer"><b>${prefs.timer ? 'Turn timer off' : 'Turn timer on'}</b></button><button class="sign" data-a="fast"><b>${Scene.speed > 1 ? 'Normal speed' : 'Faster fights'}</b></button><button class="sign" data-a="leave"><b>Leave match</b></button></div>`, { help: () => help(), mute, timer: () => { prefs.timer = !prefs.timer; clock = TURN; savePrefs(); showTime(); }, fast: () => (Scene.speed = Scene.speed > 1 ? 1 : 1.9), leave });
  addEventListener('keydown', e => { if ($('#match').hidden || dlg.open || e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return; if (e.key === 'e' || e.key === 'Enter') askEnd(); else if (e.key === 'z') undo(); else if (/^[1-4]$/.test(e.key)) { const b = $(`#hand [data-h="${e.key - 1}"]`); if (b) b.click(); } else if (e.key === 'Escape') { pickU = peek = 0; pickC = -1; if (S) draw(); } });
  addEventListener('resize', () => { if (!$('#home').hidden) lay(); if (!$('#match').hidden) inset(); });
  if (window.Builda) Builda.events.on('safeArea', () => { lay(); if (!$('#match').hidden) inset(); });
  Scene.onTap = tap;
  const title = document.fonts ? Promise.race([document.fonts.load('900 38px "Londrina Solid"'), new Promise(r => setTimeout(r, 1500))]).catch(() => {}) : 0;
  room(); show('home'); open();
  (async () => { try { await title; lay(); await Scene.init($('#stage'), $('#over')); if (S) { Scene.load(S); draw(); } else if (me) Scene.warm(me.team); Ink.bake(); } catch (e) { console.error(e); $('#fail').hidden = false; } })();
}
