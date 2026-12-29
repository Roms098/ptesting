// Input, the fixed 60 Hz loop, the three-fight tournament and the on-screen text.
(() => {
  const $ = id => document.getElementById(id), touch = matchMedia('(pointer: coarse)').matches, body = document.body;
  let s = Toll.create(), playing = false, last = 0, acc = 0, toastT = 0, rung = 0, best = 0; const done = new Set();
  try { best = Math.min(3, +localStorage.getItem('tollbreaker.best') || 0); } catch (e) {}
  body.classList.toggle('touch', touch);
  const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'jump', KeyJ: 'light', KeyK: 'heavy', KeyL: 'blast', ShiftLeft: 'dash', ShiftRight: 'dash', KeyU: 'dash', KeyI: 'brace', KeyO: 'voice' };
  const LADDER = [
    { who: 'bell', name: 'Practice bell', line: 'Cast to be hit. Tired of it.', tip: 'It winds up slowly. Step back, then answer with a flurry.' },
    { who: 'sabine', name: 'Sabine Quill', line: 'Keep up with me. Nobody at court ever could.', tip: 'Her needles bounce. She braces a lot, and a Smash breaks through.' },
    { who: 'oriel', name: 'Cantor Oriel', line: 'I cracked the First Bell. I will crack you as well.', tip: 'The mask changes at half health. Save your Voice for then.' },
  ];
  const MOVES = [
    ['flurry', 'Flurry', 'Hold J', 'Hold Punch'], ['smash', 'Smash', 'K, with up or down to aim', 'Smash, with up or down to aim'],
    ['vanish', 'Vanish', 'Smash, then Shift while they are flying', 'Smash, then Dash while they are flying'],
    ['fly', 'Fly', 'Space, then Space again in the air', 'Jump, then Jump again in the air'], ['bolt', 'Sound bolt', 'Tap L', 'Tap Blast'],
    ['beam', 'Foundry Roar', 'Hold L, then let go', 'Hold Blast, then let go'], ['brace', 'Gather and block', 'Hold I', 'Hold Gather'], ['voice', 'Second Voice', 'O when the meter is full', 'Voice when the meter is full'],
    ['bronze', 'Bronze Voice', 'Fill the meter again, then O', 'Fill the meter again, then Voice'], ['toll', 'Last Toll', 'O in Bronze Voice', 'Voice in Bronze Voice'],
  ];
  const keys = new Map(), pads = new Map(), stick = {};
  const input = () => { const o = Object.assign({}, stick); for (const v of keys.values()) o[v] = true; for (const v of pads.values()) o[v] = true; return o; };
  const release = () => { keys.clear(); pads.clear(); for (const k in stick) delete stick[k]; document.querySelectorAll('.down').forEach(e => e.classList.remove('down')); };

  addEventListener('keydown', e => {
    if (e.code === 'Escape' && !e.repeat) { if (playing) menu('pause'); else if (body.dataset.menu === 'pause') go(); return; }
    if (!playing || !KEY[e.code] || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); keys.set(e.code, KEY[e.code]);
  });
  addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) menu('pause'); });
  addEventListener('contextmenu', e => e.preventDefault());

  for (const b of document.querySelectorAll('[data-k]')) {
    b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) {} pads.set(e.pointerId, b.dataset.k); b.classList.add('down'); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, e => { pads.delete(e.pointerId); b.classList.remove('down'); });
  }
  const st = $('stick'), nub = $('nub'); let sid = null;
  const steer = e => { const r = st.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } nub.style.transform = `translate(${x * R * 0.55}px,${y * R * 0.55}px)`; stick.left = x < -0.3; stick.right = x > 0.3; stick.up = y < -0.45; stick.down = y > 0.45; };
  st.addEventListener('pointerdown', e => { e.preventDefault(); sid = e.pointerId; try { st.setPointerCapture(sid); } catch (x) {} steer(e); });
  st.addEventListener('pointermove', e => { if (e.pointerId === sid) steer(e); });
  for (const n of ['pointerup', 'pointercancel']) st.addEventListener(n, e => { if (e.pointerId !== sid) return; sid = null; nub.style.transform = ''; for (const k in stick) delete stick[k]; });

  function list() {
    $('moves').innerHTML = MOVES.map(m => `<li class="${done.has(m[0]) ? 'done' : ''}"><b>${m[1]}</b><span>${m[touch ? 3 : 2]}</span></li>`).join('');
    const n = MOVES.find(m => !done.has(m[0])); $('tip').innerHTML = n ? `<b>${n[1]}</b> ${n[touch ? 3 : 2]}` : '<b>Every move done</b> You are ready for the Long Toll';
  }
  const act = { fight: () => load(rung), train: () => load(-1), resume: () => go(), again: () => load(rung), home: () => { rung = Math.min(best, 2); menu('title'); }, next: () => { rung++; menu('vs'); }, enter: () => { rung = best > 2 ? 0 : best; menu('vs'); } };
  // Each screen: heading, line under it, buttons as [label, action], and whether the move list shows.
  function menu(kind) {
    playing = false; release(); body.classList.remove('playing'); body.dataset.menu = kind; if (kind === 'vs') { s = Toll.create({ rival: LADDER[rung].who }); View.reset(); for (let i = 0; i < 40; i++) View.tick(s); }
    const r = LADDER[rung], n = `Fight ${rung + 1} of 3`;
    const S = {
      title: ['Tollbreaker', best > 2 ? 'Champion of the Long Toll. Fight it again?' : 'Three fights. One cracked bell. Bring it down.', [['Enter the Long Toll', 'enter'], ['Practise', 'train']], 1],
      vs: [r.name, `“${r.line}”`, [['Fight', 'fight'], ['Practise first', 'train']], 0, `${n}. ${r.tip}`],
      pause: ['Paused', s.R ? n : 'Practice', [['Keep fighting', 'resume'], ['Leave', 'home']], 1],
      won: [`${r.name} falls`, 'The Long Toll goes on.', [['Next fight', 'next'], ['Leave', 'home']], 0, 'Your place is saved.'],
      lost: [`${r.name} wins`, 'The bell is still cracked. Get up.', [['Try again', 'again'], ['Leave', 'home']], 0, r.tip],
      champion: ['Bell-breaker', 'Oriel’s mask lies in two. The First Bell is yours to recast.', [['Back to the start', 'home']], 0, 'You won the Long Toll.'],
    }[kind];
    $('head').textContent = S[0]; $('sub').textContent = S[1]; $('note').textContent = S[4] || ''; $('acts').innerHTML = S[2].map(b => `<button data-a="${b[1]}">${b[0]}</button>`).join('');
    $('moves').hidden = !S[3]; $('keys').hidden = !S[3]; $('start').scrollTop = 0; $('acts').firstChild.focus({ preventScroll: true });
  }
  $('acts').onclick = e => { const a = e.target.dataset.a; if (a) { Sound.start(); act[a](); } };
  function go() { playing = true; body.classList.add('playing'); body.dataset.menu = ''; Sound.start(); if (document.activeElement) document.activeElement.blur(); last = 0; acc = 0; }
  function load(n) {
    s = Toll.create(n < 0 ? {} : { rival: LADDER[n].who }); body.classList.toggle('match', n >= 0); body.classList.remove('spar'); $('spar').setAttribute('aria-pressed', false);
    $('foe').textContent = n < 0 ? 'Practice bell' : LADDER[n].name; View.reset(); if (n >= 0) say('Round 1', 80); go();
  }
  $('menu').onclick = () => menu('pause');
  $('spar').onclick = e => { s.spar = !s.spar; s.d.wait = 60; s.p.hp = s.p.max; e.currentTarget.setAttribute('aria-pressed', s.spar); body.classList.toggle('spar', s.spar); e.currentTarget.blur(); };
  $('mute').onclick = e => { e.currentTarget.setAttribute('aria-pressed', Sound.toggle()); e.currentTarget.blur(); };
  const say = (t, n = 80) => { $('toast').textContent = t; $('toast').classList.add('show'); toastT = n; };

  let shown = 0;
  function hud() {
    const p = s.p, d = s.d;
    $('dhp').style.width = d.hp / d.max * 100 + '%'; $('php').style.width = p.hp / p.max * 100 + '%'; $('res').style.width = (p.stage === 2 ? 100 : p.res) + '%'; $('left').style.width = p.voice / Toll.VOICE * 100 + '%';
    const mode = p.stage === 2 ? 'bronze' : p.mute ? 'mute' : p.res >= 100 ? 'full' : p.stage ? 'voice' : '';
    if (body.dataset.mode !== mode) { body.dataset.mode = mode; $('rlabel').textContent = { voice: 'Second Voice. Fill it again', bronze: 'Bronze Voice. Last Toll ready', mute: 'Voice spent, no blasts', full: 'Resonance full' }[mode] || 'Resonance'; $('vbtn').textContent = p.stage === 2 ? 'Toll' : 'Voice'; }
    $('beat').style.setProperty('--b', 1 + 0.3 * (1 - Toll.offBeat(s.tick) / 15));
    if (s.R) { const t = Math.ceil(s.time / 60); if ($('clock').textContent !== '' + t) $('clock').textContent = t; $('pw').textContent = '●'.repeat(s.wins[0]) + '○'.repeat(Math.max(0, 2 - s.wins[0])); $('dw').textContent = '●'.repeat(s.wins[1]) + '○'.repeat(Math.max(0, 2 - s.wins[1])); }
    if (s.combo > 1) { $('combo').classList.add('show'); if (s.combo !== shown) { $('hits').textContent = s.combo; $('dmg').textContent = s.comboD + ' damage'; } } else $('combo').classList.remove('show'); shown = s.combo;
    if (toastT && --toastT === 0) $('toast').classList.remove('show');
  }
  function tick(inp) {
    Toll.step(s, inp); Sound.play(s); View.tick(s); hud();
    for (const e of s.events) {
      if (e.e === 'did') { if (!done.has(e.m)) { done.add(e.m); list(); if (!s.R) say(MOVES.find(m => m[0] === e.m)[1]); } if (e.m === 'toll') say('Last Toll'); }
      if (e.e === 'burst') say(e.stage === 2 ? 'Bronze Voice' : 'Second Voice');
      if (e.e === 'down') say('Knocked down. Try gathering to block'); if (e.e === 'break') say('Bell shattered');
      if (e.e === 'round') say('Round ' + e.n, 80); if (e.e === 'fight') say('Fight', 40);
      if (e.e === 'rage') say('Oriel sheds the hymn'); if (e.e === 'ko') say(s.time <= 0 ? 'Time' : e.won ? 'Knockout' : 'Down', 110);
      if (e.e === 'done') { if (e.won) { best = Math.max(best, rung + 1); try { localStorage.setItem('tollbreaker.best', best); } catch (x) {} menu(rung === 2 ? 'champion' : 'won'); } else menu('lost'); return; }
    }
  }
  function loop(t) {
    requestAnimationFrame(loop); if (!last) last = t; acc += Math.min(100, t - last); last = t;
    if (playing) while (playing && acc >= 1000 / 60) { tick(input()); acc -= 1000 / 60; } else acc = 0;
    View.draw(s);
  }
  list(); rung = Math.min(best, 2); menu('title'); for (let i = 0; i < 80; i++) View.tick(s);
  window.sample = { get s() { return s; }, load, tick, draw: () => View.draw(s), stop: () => { playing = false; } }; // for screenshots and tests
  requestAnimationFrame(loop);
})();
