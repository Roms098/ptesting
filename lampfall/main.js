// Screens, buttons and the clock. The rules are in body.js, cave.js and world.js.
(function () {
  'use strict';
  const { Body, Cave, World, Draw, Sound, Letters } = window;
  const $ = id => document.getElementById(id), STEP = 1 / 60;

  const GEAR = [
    ['bandage', 'Spare bandages', 4, 'Start with 2 more bandages'],
    ['splint', 'Spare splint', 5, 'Start with 1 more splint'],
    ['helmet', 'Tin helmet', 8, 'Halves harm to your head'],
    ['map', 'Parcel compass', 8, 'Points to the nearest parcel'],
    ['flask', 'Big lamp', 10, 'Holds 40% more oil'],
    ['gloves', 'Grip gloves', 12, 'Climb a quarter faster'],
    ['coat', 'Thick coat', 14, 'Cold bites much less'],
    ['satchel', 'Huge satchel', 18, 'Carry 6 parcels, not 4'],
  ];
  const fresh = () => ({ stamps: 0, gear: {}, best: 0, trips: 0, won: false, seen: {}, muted: false });
  let save = fresh();
  try { save = Object.assign(fresh(), JSON.parse(localStorage.getItem('lampfall') || '{}')); } catch (e) { /* starts new */ }
  const store = () => { try { localStorage.setItem('lampfall', JSON.stringify(save)); } catch (e) { /* storage blocked: this visit only */ } };

  let w, mode = 'title', time = 0, acc = 0, last = 0, part = 'legL', treating = false, endWait = 0, lookT = 0, wasOil = 100;
  const keys = {}, tap = {}, stick = { id: null, x: 0, y: 0, mx: 0, my: 0 };
  let jumpHeld = false, touch = matchMedia('(pointer: coarse)').matches;

  // ---- Body picture, small and large ----
  const SHAPES = {
    head: '<circle cx="50" cy="24" r="19"/>', chest: '<path d="M33 47h34l5 48H28z"/>',
    armR: '<path d="M31 48 L16 92" class="l"/>', armL: '<path d="M69 48 L84 92" class="l"/>',
    legR: '<path d="M39 98 L35 148" class="l"/>', legL: '<path d="M61 98 L65 148" class="l"/>',
  };
  const colour = (b, k) => { const s = Body.severity(b, k); return s < 0.04 ? '#a9d67e' : s < 0.25 ? '#ffd86b' : s < 0.55 ? '#ff9d42' : '#e2452f'; };
  function figure(b, big) {
    let s = '<svg viewBox="0 0 100 160">';
    for (const k of Body.PARTS) {
      const p = b.parts[k], c = colour(b, k), at = { head: [50, 24], chest: [50, 70], armR: [23, 72], armL: [77, 72], legR: [37, 124], legL: [63, 124] }[k];
      const on = big && k === part;
      s += `<g data-part="${k}" ${big ? `role="button" tabindex="0" aria-label="${Body.NAMES[k]}: ${Body.describe(b, k).join(', ')}"` : ''}>` +
        SHAPES[k].replace('/>', ` stroke="${on ? '#1b62c9' : '#0f1119'}" stroke-width="${SHAPES[k].includes('class="l"') ? (on ? 25 : 21) : on ? 8 : 5}" fill="${c}" stroke-linecap="round"/>`) +
        (SHAPES[k].includes('class="l"') ? SHAPES[k].replace('/>', ` stroke="${c}" stroke-width="13" stroke-linecap="round" fill="none"/>`) : '');
      if (p.broken) s += `<path d="M${at[0] - 9} ${at[1] - 4}l6 7 5-9 7 8" fill="none" stroke="#0f1119" stroke-width="3.5"/>`;
      if (p.splinted) s += `<path d="M${at[0] - 9} ${at[1] - 15}v30M${at[0] + 9} ${at[1] - 15}v30" stroke="#8a5a34" stroke-width="4"/>`;
      if (p.cut) s += p.bandaged ? `<path d="M${at[0] - 9} ${at[1] + 9}h18" stroke="#fff" stroke-width="7"/>` : `<path d="M${at[0]} ${at[1] + 4}q8 11 0 14q-8-3 0-14" fill="#a3140c" stroke="#fff" stroke-width="1.5"/>`;
      s += '</g>';
    }
    return s + '</svg>';
  }
  const worst = b => Body.PARTS.reduce((a, k) => (Body.severity(b, k) > Body.severity(b, a) ? k : a), 'head');

  // ---- Treating ----
  const pics = {}; let kitKey = '';
  function openTreat(on) {
    if (mode !== 'play') on = false;
    treating = on; $('treat').hidden = !on; document.body.classList.toggle('treating', on); kitKey = '';
    if (on) { part = worst(w.body); once('treat', 'Time does not stop. Stand still while you work.'); drawTreat(); }
  }
  function drawTreat() {
    const b = w.body, key = JSON.stringify([part, w.bag, Body.PARTS.map(k => [Body.describe(b, k), colour(b, k), b.parts[k].broken, b.parts[k].splinted]), !!w.p.treat, Object.keys(Body.ITEMS).map(k => Body.refuse(b, k, part))]);
    if (key === kitKey) return; kitKey = key;
    $('bigFigure').innerHTML = figure(b, true);
    const d = Body.describe(b, part); $('partName').textContent = Body.NAMES[part]; $('partState').textContent = d.join('. '); $('partState').className = Body.severity(b, part) > 0.2 ? 'bad' : '';
    $('kit').innerHTML = Object.entries(Body.ITEMS).map(([k, it]) => { const n = w.bag[k], no = n < 1 ? 'You have none' : Body.refuse(b, k, part); return `<button data-item="${k}" class="${no ? '' : 'good'}" ${no || w.p.treat ? 'aria-disabled="true"' : ''} style="${no ? 'opacity:.55' : ''}"><img src="${pics[k]}" alt=""><em>${n}</em>${it.name}</button>`; }).join('');
    $('kitNote').textContent = w.p.treat ? `Using ${Body.ITEMS[w.p.treat.item].name.toLowerCase()}. Stand still.` : 'Green ones will help right now.';
  }
  $('bigFigure').addEventListener('click', e => { const g = e.target.closest('[data-part]'); if (g) { part = g.dataset.part; Sound.tap(); drawTreat(); } });
  $('bigFigure').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { const g = e.target.closest('[data-part]'); if (g) { part = g.dataset.part; drawTreat(); e.preventDefault(); e.stopPropagation(); } } });
  $('kit').addEventListener('click', e => {
    const btn = e.target.closest('[data-item]'); if (!btn || w.p.treat) return;
    const k = btn.dataset.item, no = w.bag[k] < 1 ? 'You have none' : Body.refuse(w.body, k, part);
    if (no) { $('kitNote').textContent = `${Body.ITEMS[k].name}: ${no}. ${Body.ITEMS[k].does}.`; return; }
    if (!w.p.ground) { $('kitNote').textContent = 'You need to be standing on solid ground.'; return; }
    tap.treat = { item: k, part: Body.ITEMS[k].part ? part : null };
  });
  $('treat').querySelector('.close').onclick = () => openTreat(false);

  // ---- Messages ----
  let toastT = 0; const queue = [];
  function say(text, secs) { if (queue.length < 2 && !(queue[0] && queue[0][0] === text) && $('toast').textContent !== text) queue.push([text, secs || 3.2]); }
  function once(key, text, secs) { if (save.seen[key]) return; save.seen[key] = 1; store(); say(text, secs || 5.5); }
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
        Draw.shake(e.broken ? 0.35 : 0.18); Draw.burst(p.x, p.y - 0.7, e.cut ? 10 : 5, e.cut ? '#c4342e' : '#e8dcc0');
        const n = Body.NAMES[e.part] || 'leg', broke = Body.LIMBS.find(k => w.body.parts[k].broken && !w.body.parts[k].splinted);
        if (e.broken && broke) say(`${Body.NAMES[broke]} is broken. Use a splint.`); else if (e.cut) say(`${n} is bleeding. ${key('Press R', 'Tap Treat')} and bandage it.`);
        break; }
      case 'parcel': say(w.carried.length === 1 ? 'Got a parcel. It only counts once you ride home.' : `Parcel. You have ${World.carriedLoad(w)} of ${w.room}.`, 2.4); Draw.burst(p.x, p.y - 0.6, 8, '#ffd86b'); break;
      case 'final': say('The Last Letter. The cave has noticed. Get home!', 5); break;
      case 'full': once('full', `You can only carry ${w.room} parcels. Ride home, or swap for better ones.`); break;
      case 'item': say(e.kind === 'pebble' ? 'Pebble' : `Found: ${Body.ITEMS[e.kind].name.toLowerCase()}. ${Body.ITEMS[e.kind].does}.`, 2.2); break;
      case 'treated': say(`${Body.ITEMS[e.item].name} used.`, 1.6); break;
      case 'stopped': say('You moved, so you had to stop.', 2); break;
      case 'heard': once('listener', `A Listener! It is blind but hears you run. ${key('Hold Shift', 'Tilt the stick a little')} to walk softly, or throw a pebble.`, 7); break;
      case 'chill': once('gloom', 'A Gloom is stealing your warmth. Keep the lamp bright.', 5); break;
      case 'stolen': say('A Pocketer took your best parcel! Catch it, or hit it with a pebble.', 4); break;
      case 'caught': say('Got it back!', 2); break;
      case 'crack': once('rock', 'Loose rock! It falls when you run underneath. Walk softly.'); break;
      case 'slip': once('slip', 'Hurt arms lose their grip. Splints help.'); break;
      case 'drag': say(e.depth === 2 ? 'The Drag! You rose too fast and your nose is bleeding.' : 'The Drag! You rose too fast and feel sick.', 4); Draw.shake(0.2); break;
      case 'land': Draw.burst(p.x, p.y, Math.min(12, 2 + e.h * 2), '#b9a996', 2); if (e.h > 4.6) Draw.shake(0.3); break;
      case 'smash': Draw.burst(e.x, e.y, 14, '#8f9aa5', 5); Draw.shake(0.15); break;
      case 'snap': once('snap', 'Cracked planks do not hold for long.'); break;
      case 'fire': say('Fire lit. Stay close to warm up and heal.', 3); break;
      case 'treating': break;
      case 'home': case 'dead': endWait = e.t === 'home' ? 0.5 : 2.2; openTreat(false); break;
    }
  }
  function hints() {
    const p = w.p, c = w.cave;
    if (w.t > 0.6) once('move', key('Arrow keys or A and D to walk. Space to jump.', 'Drag on the left side to walk. Jump is on the right.'), 6);
    if (w.t > 5 && !p.vine && c.vines.some(v => Math.abs(v.x - p.x) < 2.4 && p.y > v.y0 && p.y < v.y1)) once('vine', key('Hold down at a hanging root to climb down through the planks. Up climbs.', 'Pull the stick down at a hanging root to climb down through the planks. Up climbs.'), 6);
    if (w.body.strain > 40) once('dragwarn', 'Feel that? It is the Drag. Rest here before you climb higher.', 6);
    if (w.body.warmth < 45) once('cold', 'You are getting cold. Look for an old campfire to light.');
    if (w.body.oil < 30) once('oil', key('Lamp oil is low. Q dims the lamp to save it.', 'Lamp oil is low. Tap Lamp to dim it and save oil.'));
    if (w.body.oil <= 0 && wasOil > 0) say('The lamp is out!', 3); wasOil = w.body.oil;
    if (p.water) once('water', key('Hold up to swim. Being wet makes you colder.', 'Push the stick up to swim. Being wet makes you colder.'));
    for (const q of c.thorns) if (Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 1) once('thorn', 'Glass thorns. Walk softly through them, or jump over.');
    if (Body.pain(w.body) > 76) once('faint', 'This much pain will make you faint. Use a painkiller or splint.');
  }

  // ---- On-screen readouts ----
  const bars = ['blood', 'warmth', 'food', 'oil'].map(k => [k, document.querySelector('.meter.' + k)]);
  const ICON = { blood: '<path d="M12 2c5 7 7 10 7 13a7 7 0 0 1-14 0c0-3 2-6 7-13z" fill="#e25546"/>', warmth: '<path d="M12 1c1 6 7 8 7 14a7 7 0 0 1-14 0c0-3 2-4 3-7 2 2 4-1 4-7z" fill="#ff9d42"/>', food: '<path d="M4 7h16v13H4z" fill="#9ccc66"/><path d="M3 4h18v4H3z" fill="#d6e8bd"/>', oil: '<path d="M7 9h10v11H7z" fill="#ffd86b"/><path d="M5 9l7-6 7 6zM6 20h12v3H6z" fill="#cbb98f"/>' };
  for (const [k, el] of bars) el.querySelector('i').style.backgroundImage = `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="#0f1119" stroke-width="2" paint-order="stroke">${ICON[k]}</svg>`)}')`;
  let hudT = 0, figKey = '';
  function hud(dt) {
    if ((hudT -= dt) > 0) return; hudT = 0.1;
    const b = w.body, p = w.p;
    for (const [k, el] of bars) { const v = k === 'oil' ? b.oil / b.oilMax : b[k] / 100; el.querySelector('u').style.transform = `scaleX(${v})`; el.classList.toggle('low', v < 0.25); }
    const fk = Body.PARTS.map(k => colour(b, k) + b.parts[k].broken + b.parts[k].splinted + b.parts[k].cut + b.parts[k].bandaged).join(); if (fk !== figKey) { figKey = fk; $('bodyBtn').innerHTML = figure(b, false); }
    const bad = Body.PARTS.some(k => (b.parts[k].cut && !b.parts[k].bandaged) || (b.parts[k].broken && !b.parts[k].splinted) || b.parts[k].infection > 50);
    $('bodyBtn').classList.toggle('alarm', bad); $('treatPad').classList.toggle('alarm', bad);
    $('load').textContent = `Parcels ${World.carriedLoad(w)}/${w.room}${w.carried.some(q => q.final) ? ' + Last Letter' : ''}`;
    $('place').textContent = `${Cave.DEPTHS[Cave.depthAt(p.y)]}, floor ${World.storeyAt(p.y) + 1}`;
    $('drag').hidden = b.strain < 22; if (b.strain >= 22) { $('drag').querySelector('u').style.transform = `scaleX(${Math.min(1, b.strain / 100)})`; $('drag').querySelector('em').textContent = b.strain > 60 ? 'Stop and rest!' : ''; $('drag').classList.toggle('high', b.strain > 60); }
    const a = w.action; $('actBtn').hidden = !a || treating; if (a) $('actBtn').textContent = (touch ? '' : 'F: ') + a.label;
    $('throwPad').querySelector('span').textContent = w.bag.pebble; $('lampPad').classList.toggle('dim', p.lamp !== 'bright');
    if (treating) drawTreat();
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
    const c = e.code; if (mode === 'play' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(c)) e.preventDefault();
    if (e.repeat) return;
    if (c === 'Escape') { if (treating) openTreat(false); else if (mode === 'play') pause(); else if (mode === 'pause') resume(); else if (!$('how').hidden || !$('gear').hidden) show('title'); return; }
    if (mode !== 'play') return;
    if (touch) setTouch(false); keys[c] = true;
    if (c === 'Space') { tap.jump = true; if (document.activeElement) document.activeElement.blur(); }
    if (c === 'KeyE') tap.throw = true; if (c === 'KeyQ') tap.lamp = true; if (c === 'KeyF' || (c === 'Enter' && !treating)) tap.action = true; if (c === 'KeyR' || c === 'Tab') openTreat(!treating);
    if (treating && /^Digit[1-6]$/.test(c)) $('kit').children[+c[5] - 1].click();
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
  const SCREENS = ['title', 'how', 'gear', 'pause', 'end'];
  function show(id) { for (const s of SCREENS) $(s).hidden = s !== id; $('hud').hidden = mode !== 'play'; if (id === 'title') titleText(); const b = id && $(id).querySelector('.main'); if (b && !touch) b.focus({ preventScroll: true }); }
  function titleText() {
    $('purse').textContent = save.stamps ? `(${save.stamps} stamps)` : '';
    $('best').textContent = save.won ? `The Last Letter is home. Trips: ${save.trips}.` : save.best ? `Deepest so far: floor ${save.best} of ${Cave.STOREYS}. Something waits on the last one.` : '';
  }
  function newWorld(seed) { w = World.create(seed, save.gear); Draw.setCave(w.cave); figKey = ''; wasOil = 100; }
  function title() { mode = 'title'; openTreat(false); newWorld(11); show('title'); }
  function go() { Sound.start(); mode = 'play'; clear(); queue.length = 0; toastT = 0; newWorld((Math.random() * 1e9) | 0); show(null); }
  function pause() { if (mode !== 'play' || w.over) return; mode = 'pause'; clear(); show('pause'); }
  function resume() { mode = 'play'; acc = 0; show(null); }
  function end() {
    mode = 'end'; const o = w.over, pay = World.stamps(w), floor = w.deepest + 1;
    save.stamps += pay; save.trips++; save.best = Math.max(save.best, floor); if (o.final) save.won = true; store();
    $('toast').hidden = true; queue.length = 0;
    $('endHead').textContent = o.final ? 'The Last Letter is home' : o.home ? (w.carried.length ? 'Special delivery' : 'Home, with empty hands') : 'Lost in the post';
    const mins = Math.max(1, Math.round(w.t / 60)), lost = World.carriedLoad(w);
    $('endText').textContent = o.home ? `You reached floor ${floor} and came back after ${mins} ${mins === 1 ? 'minute' : 'minutes'}.` : `It was ${o.why}, on floor ${World.storeyAt(w.p.y) + 1}. ${lost ? `${lost === 1 ? 'One parcel' : lost + ' parcels'} went down with you.` : 'You had no parcels on you.'}`;
    $('mail').innerHTML = o.home ? w.carried.slice().sort((a, b) => (b.final ? 1 : 0) - (a.final ? 1 : 0)).map(q => { const [to, text] = Letters.of(q); return `<div class="${q.final ? 'last' : ''}"><b>To: ${to}</b>${text}</div>`; }).join('') : '';
    $('endPay').textContent = pay ? `${o.home ? 'Stamps earned' : 'Danger pay for going deep'}: ${pay}. You have ${save.stamps}.` : `Stamps: ${save.stamps}.`;
    show('end'); $('end').scrollTop = 0;
  }
  function shelf() {
    $('purse2').textContent = `(${save.stamps} stamps)`;
    $('shelf').innerHTML = GEAR.map(([k, n, c, d]) => { const own = save.gear[k]; return `<button data-gear="${k}" class="${own ? 'own' : ''}" ${own || save.stamps < c ? 'disabled' : ''}>${n}<small>${d}</small><b>${own ? 'Yours' : c + ' stamps'}</b></button>`; }).join('');
  }
  $('shelf').addEventListener('click', e => { const b = e.target.closest('[data-gear]'); if (!b || b.disabled) return; const g = GEAR.find(q => q[0] === b.dataset.gear); save.stamps -= g[2]; save.gear[g[0]] = 1; store(); Sound.play({ t: 'parcel' }); shelf(); newWorld(11); });
  $('goBtn').onclick = go; $('againBtn').onclick = go; $('homeBtn').onclick = title; $('resumeBtn').onclick = resume;
  $('quitBtn').onclick = () => { w.over = { home: false, why: 'time to give up' }; end(); };
  $('gearBtn').onclick = () => { shelf(); show('gear'); }; $('howBtn').onclick = () => { $('keys').innerHTML = touch ? 'Drag on the left side to move: a small tilt walks softly. Buttons are on the right.' : '<kbd>A</kbd> <kbd>D</kbd> walk, <kbd>W</kbd> <kbd>S</kbd> climb, <kbd>Space</kbd> jump, <kbd>Shift</kbd> walk softly, <kbd>R</kbd> treat, <kbd>Q</kbd> lamp, <kbd>E</kbd> throw, <kbd>F</kbd> use'; show('how'); };
  for (const b of document.querySelectorAll('.back')) b.onclick = () => show('title');
  const sounds = () => { for (const b of document.querySelectorAll('.soundBtn')) b.textContent = Sound.muted ? 'Sound off' : 'Sound on'; };
  for (const b of document.querySelectorAll('.soundBtn')) b.onclick = () => { Sound.start(); Sound.muted = !Sound.muted; save.muted = Sound.muted; store(); sounds(); };
  document.addEventListener('click', e => { if (e.target.closest('button')) { Sound.start(); Sound.tap(); } });

  // ---- Clock ----
  function compass() { if (!save.gear.map || mode !== 'play' || w.over) return null; let best = null, d = 1e9; for (const q of w.cave.parcels) { const k = Math.abs(q.x - w.p.x) + Math.abs(q.y - w.p.y) * 1.5; if (k < d && k > 2) { d = k; best = q; } } return best; }
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (mode !== 'pause') time += dt;
    let inp = null;
    if (mode === 'play') {
      acc += dt; inp = input();
      while (acc >= STEP) { acc -= STEP; Object.assign(inp, tap); for (const k in tap) delete tap[k]; World.step(w, inp, STEP); for (const e of w.events.slice()) handle(e); w.events.length = 0; inp.jump = inp.throw = inp.lamp = inp.action = false; inp.treat = null; if (w.over) break; }
      if (w.over) { if ((endWait -= dt) <= 0) end(); } else hints();
      if (mode === 'play') hud(dt);
      Sound.ambient(dt, w.body.blood, Cave.depthAt(w.p.y));
    }
    toasts(dt); if (mode !== 'pause') Draw.particles(dt);
    lookT = inp && inp.my > 0.5 && w.p.ground && !inp.mx ? lookT + dt : 0;
    const wide = Draw.isWide();
    Draw.frame(w, time, mode === 'pause' ? 0 : dt, { title: mode === 'title', shift: mode === 'title' && wide ? -0.2 : treating && wide ? 0.22 : 0, look: lookT > 0.35 ? 1 : 0, compass: compass() });
    const b = w.body, pain = Body.pain(b), v = $('veil'), faint = mode === 'play' && (b.faint > 0 || (w.over && !w.over.home));
    v.className = faint ? 'dark' : ''; v.style.opacity = mode !== 'play' ? 0 : faint ? 0.82 : Math.max(0, Math.min(0.85, Math.max((45 - b.blood) / 55, (pain - 45) / 90))) * (0.85 + Math.sin(time * 5) * 0.15);
  }
  Draw.init(view); for (const k of [...Object.keys(Body.ITEMS), 'pebble']) pics[k] = Draw.itemImage(k);
  $('throwPad').querySelector('img').src = pics.pebble;
  Sound.muted = save.muted; sounds(); title(); requestAnimationFrame(loop);
  window.Lampfall = { get w() { return w; }, set w(v) { w = v; Draw.setCave(v.cave); }, get mode() { return mode; }, openTreat };
})();
