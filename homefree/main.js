/* Home Free: input, screens, saving. */
(() => {
'use strict';
const $ = q => document.querySelector(q), show = (e, on) => { e.hidden = !on; };
const store = { get() { try { return JSON.parse(localStorage.getItem('homefree') || '{}'); } catch (e) { return {}; } }, set(v) { try { localStorage.setItem('homefree', JSON.stringify(v)); } catch (e) { /* private window: play on without saving */ } } };
const save = Object.assign({ night: 1, best: {}, vol: .8, look: 1, bright: 1.15, gentle: false, seen: false }, store.get());
const NIGHTS = 5;
let s = Sim.create({ seed: 3 }), mode = 'title', look = { yaw: Math.PI / 2, pitch: 0 }, press = {}, keys = {}, sayT = 0, last = 0, slow = 0, tips = {}, back = 'title', acc = 0;
const stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 }, drag = { id: null, x: 0, y: 0 }, btn = { run: false, hold: false };
let isTouch = matchMedia('(pointer: coarse)').matches;
const setTouch = t => { isTouch = t; document.body.classList.toggle('is-touch', t); }; setTouch(isTouch);

try { View.init($('#c')); } catch (e) { $('#title .lead').textContent = 'This game needs 3D graphics (WebGL), and this browser has them turned off.'; $('#title .go').hidden = true; return; }

// ---------- screens ----------
const pages = ['title', 'help', 'settings', 'paused', 'end'];
function go(m) { mode = m; pages.forEach(p => show($('#' + p), p === m)); show($('#hud'), m === 'play'); if (m !== 'play') { letGo(); if (document.pointerLockElement) document.exitPointerLock(); $('#cover').className = ''; } }
function letGo() { stick.id = drag.id = null; stick.dx = stick.dy = 0; btn.run = btn.hold = false; keys = {}; press = {}; $('#b-run').classList.remove('on'); $('#b-hold').classList.remove('on'); moveNub(); }
const lock = () => { if (!isTouch && mode === 'play' && !document.pointerLockElement) { const r = $('#c').requestPointerLock(); if (r && r.catch) r.catch(() => {}); } };
function begin() {
  Sound.start(); Sound.setVolume(save.vol); Sound.setGentle(save.gentle);
  if (!save.seen) { save.seen = true; store.set(save); back = 'begin'; return go('help'); }
  s = Sim.create({ seed: (Math.random() * 1e9) | 0, night: save.night }); View.reset(); look = { yaw: Math.PI / 2, pitch: 0 }; tips = {}; sayT = 0; $('#say').classList.remove('on'); $('#flash').style.opacity = 0;
  go('play'); lock(); tip('start', '', 'It is counting. Go. Your flame turns blue near a lost child.', 5);
}
const title = () => { s = Sim.create({ seed: 3 }); View.reset(); $('#flash').style.opacity = 0; $('#play').textContent = 'Start night ' + save.night; go('title'); };
const pause = () => { if (mode === 'play') { go('paused'); Sound.quiet(true); } };
const resume = () => { Sound.quiet(false); go('play'); lock(); };
const click = (q, f) => $(q).addEventListener('click', () => { Sound.event({ t: 'click' }, s, 0); f(); });
click('#play', begin); click('#how', () => { back = 'title'; go('help'); }); click('#opts', () => { back = 'title'; openSettings(); });
click('#p-how', () => { back = 'paused'; go('help'); }); click('#p-opts', () => { back = 'paused'; openSettings(); }); click('#resume', resume); click('#quit', () => { Sound.quiet(false); title(); });
click('#again', begin); click('#home', title); click('#pause', pause);
document.querySelectorAll('.back').forEach(b => b.addEventListener('click', () => { if (back === 'begin') begin(); else go(back); }));
function openSettings() { $('#s-vol').value = save.vol; $('#s-look').value = save.look; $('#s-bright').value = save.bright; $('#s-gentle').checked = save.gentle; go('settings'); }
const bright = () => { $('#c').style.filter = save.bright === 1 ? '' : `brightness(${save.bright})`; }; bright();
$('#settings').addEventListener('input', () => { save.vol = +$('#s-vol').value; save.look = +$('#s-look').value; save.bright = +$('#s-bright').value; save.gentle = $('#s-gentle').checked; Sound.setVolume(save.vol); Sound.setGentle(save.gentle); bright(); store.set(save); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }); addEventListener('blur', () => { if (mode === 'play') letGo(); });

// ---------- keys and mouse ----------
addEventListener('keydown', e => {
  if (e.code === 'Escape') { if (mode === 'play') pause(); else if (mode === 'paused') resume(); else if (mode === 'help' || mode === 'settings') { if (back === 'begin') begin(); else go(back); } return; }
  if (mode !== 'play') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (isTouch) setTouch(false);
  if (e.repeat) return; keys[e.code] = true;
  if (e.code === 'KeyE' || e.code === 'Enter') press.act = true; if (e.code === 'KeyF') press.candle = true;
});
addEventListener('keyup', e => { keys[e.code] = false; });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mode === 'play' && !isTouch && document.hasFocus()) pause(); });
document.addEventListener('mousemove', e => { if (document.pointerLockElement) turn(e.movementX * .0023, e.movementY * .0023); });
function turn(dx, dy) { if (s.phase !== 'play') return; look.yaw -= dx * save.look; look.pitch = Math.max(-1.25, Math.min(1.25, look.pitch - dy * save.look)); clampHidden(); }
function clampHidden() { if (s.p.hidden < 0) return; const q = Sim.SPOTS[s.p.hidden], y0 = Math.atan2(-q.fx, -q.fz), d = Math.atan2(Math.sin(look.yaw - y0), Math.cos(look.yaw - y0)); look.yaw = y0 + Math.max(-.7, Math.min(.7, d)); look.pitch = Math.max(-.5, Math.min(1, look.pitch)); }

// ---------- touch: left half walks, right half looks ----------
const c = $('#c'), nub = $('#stick i'), ring = $('#stick');
function moveNub() { nub.style.transform = `translate(${stick.dx * 44}px,${stick.dy * 44}px)`; if (stick.id === null) { ring.style.left = ring.style.top = ring.style.bottom = ''; ring.style.margin = '0 0 0 -62px'; } }
c.addEventListener('pointerdown', e => {
  if (mode !== 'play') return; if (e.pointerType === 'mouse') { lock(); if (!document.pointerLockElement) { drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY; } return; }
  if (!isTouch) setTouch(true); e.preventDefault();
  if (e.clientX < innerWidth * .45 && stick.id === null) { stick.id = e.pointerId; stick.x = e.clientX; stick.y = e.clientY; ring.style.margin = ''; ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px'; ring.style.bottom = 'auto'; }
  else if (drag.id === null) { drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY; }
});
addEventListener('pointermove', e => {
  if (e.pointerId === stick.id) { let dx = (e.clientX - stick.x) / 52, dy = (e.clientY - stick.y) / 52; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } stick.dx = dx; stick.dy = dy; moveNub(); }
  else if (e.pointerId === drag.id && !document.pointerLockElement) { turn((e.clientX - drag.x) * .0058, (e.clientY - drag.y) * .0048); drag.x = e.clientX; drag.y = e.clientY; }
});
const lift = e => { if (e.pointerId === stick.id) { stick.id = null; stick.dx = stick.dy = 0; moveNub(); } if (e.pointerId === drag.id) drag.id = null; };
addEventListener('pointerup', lift); addEventListener('pointercancel', lift);
const holdBtn = (q, k) => { const b = $(q), off = () => { btn[k] = false; b.classList.remove('on'); }; b.addEventListener('pointerdown', e => { e.preventDefault(); btn[k] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ } }); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); };
holdBtn('#b-run', 'run'); holdBtn('#b-hold', 'hold');
$('#b-candle').addEventListener('pointerdown', e => { e.preventDefault(); press.candle = true; });
$('#act').addEventListener('pointerdown', e => { e.preventDefault(); press.act = true; });
document.addEventListener('contextmenu', e => e.preventDefault());
moveNub();

// ---------- words ----------
function say(head, text, sec) { $('#say b').textContent = head; $('#say span').textContent = text; $('#say').classList.add('on'); sayT = sec || 3; }
function tip(k, head, text, sec) { if (tips[k]) return; tips[k] = 1; say(head, text, sec); }
const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const clockTime = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
function onEvent(e) {
  Sound.event(e, s, look.yaw);
  switch (e.t) {
    case 'seek': if (!s.final) say('Ready or not, here I come', s.round === 1 ? 'Hide. Get close to a hiding place, look inside, then climb in.' : '', 3.5); break;
    case 'kid': View.kidFound(e.spot, s.found - 1); say(e.kid.name, '“' + e.kid.line + '”', 4); break;
    case 'final': setTimeout(() => { if (mode === 'play') say('That is all five', 'It has stopped counting. Get back to the clock in the front hall.', 6); }, 3200); break;
    case 'empty': tip('empty', '', 'Empty. You could hide here.', 2.5); break;
    case 'hide': { const q = Sim.SPOTS[e.spot]; look.yaw = Math.atan2(-q.fx, -q.fz); look.pitch = q.eye < .5 ? .12 : 0; $('#cover').className = 'on ' + q.cover; tip('hide', '', 'When it leans in to listen, hold your breath.', 4); if (s.used[e.spot]) say('', 'It knows this one.', 3); break; }
    case 'out': $('#cover').className = ''; break;
    case 'check': if (s.p.hidden === e.spot && !e.certain) tip('listen' + s.round, '', isTouch ? 'It is listening. Hold your breath.' : 'It is listening. Hold Space.', 2); break;
    case 'gasp': say('', 'You gasped.', 2); break;
    case 'known': say('', 'You have been here too long. It knows.', 3); break;
    case 'heard': tip('heard', '', 'It heard something.', 2); break;
    case 'spotted': say('', 'It sees you. Run, and get out of its sight.', 2.5); break;
    case 'lost': say('', 'It has lost you. For now.', 2.5); break;
    case 'giveup': tip('back' + s.round, '', 'It is going back to count.', 3); break;
    case 'candle': if (!e.on) View.snuff(); break;
    case 'caught': $('#cover').className = ''; $('#say').classList.remove('on'); if (navigator.vibrate && !save.gentle) { try { navigator.vibrate([60, 30, 200]); } catch (x) { /* not allowed */ } } break;
    case 'again': look = s.final ? { yaw: Math.PI, pitch: 0 } : { yaw: Math.PI / 2, pitch: 0 }; say(s.matches === 1 ? 'Your last match' : 'Two matches left', s.final ? 'You are in the big bedroom. The clock is north-east.' : 'It is counting again.', 4); break;
    case 'won': case 'over': finish(e.t === 'won'); break;
  }
}
function finish(won) {
  const n = s.night; let more = '';
  if (won) { const b = save.best[n]; if (!b || s.time < b) { save.best[n] = Math.round(s.time); if (b) more = ' Your fastest yet.'; } if (n < NIGHTS) save.night = n + 1; store.set(save); }
  $('#end h2').textContent = won ? 'Home free' : 'You are still hiding';
  $('#end .lead').textContent = won ? (n < NIGHTS ? 'You touched the clock, and it had to let you go. Tomorrow night it will count faster.' : 'All five nights. The house is empty now, and nobody is counting.') : s.found ? 'Your matches are gone. The ones you found got home.' : 'Your matches are gone. Somebody will come looking, one day.';
  const ul = $('#names'); ul.textContent = ''; s.kids.filter(k => k.found).forEach(k => { const li = document.createElement('li'), b = document.createElement('b'); b.textContent = k.name; li.append(b, 'was ' + Sim.SPOTS[k.spot].name); ul.append(li); });
  $('#end .stats').textContent = `Night ${n}. ${s.found} of 5 found in ${clockTime(s.time)}, over ${s.round} ${s.round === 1 ? 'count' : 'counts'}.${more}`;
  $('#again').textContent = won && n < NIGHTS ? 'Start night ' + (n + 1) : 'Play again'; go('end');
}

// ---------- every frame ----------
function input() {
  let f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0), r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  if (f && r) { f *= .707; r *= .707; }
  if (stick.id !== null) { f = -stick.dy; r = stick.dx; if (Math.hypot(f, r) > .92) { const l = Math.hypot(f, r); f /= l; r /= l; } }
  const sn = Math.sin(look.yaw), cs = Math.cos(look.yaw);
  const i = { mx: -sn * f + cs * r, mz: -cs * f - sn * r, run: btn.run || keys.ShiftLeft || keys.ShiftRight, sneak: keys.KeyC || keys.ControlLeft, hold: btn.hold || keys.Space, act: press.act, candle: press.candle };
  press = {}; return i;
}
let stateText = '', actText = '';
function hud() {
  const I = s.it, p = s.p; let b, t = '', cls = 'small';
  if (I.mode === 'count') { b = WORDS[I.n] || 'Hush'; t = 'Counting to ' + I.to; cls = ''; }
  else if (I.mode === 'chase') { b = 'It sees you'; cls = 'small bad'; } else if (I.mode === 'return') b = 'It is going back'; else if (I.mode === 'look') b = 'It heard you'; else b = s.final ? 'Get to the clock' : 'It is looking';
  if (I.mode !== 'count') t = Sim.ROOMS[Sim.roomAt(p.x, p.z)] || '';
  if (b + t + cls !== stateText) { stateText = b + t + cls; $('#state b').textContent = b; $('#state span').textContent = t; $('#state').className = cls; }
  document.querySelectorAll('#tally path').forEach((e, i) => e.setAttribute('class', i < s.found ? 'on' : ''));
  const m = $('#matches'); if (m.dataset.n !== '' + s.matches) { m.dataset.n = s.matches; m.innerHTML = [0, 1, 2].map(i => `<i class="${i < s.matches ? '' : 'out'}"></i>`).join(''); }
  $('#wind').className = (p.wind < Sim.RULE.runFor - .05 && p.hidden < 0 ? 'on' : '') + (p.tired ? ' tired' : ''); $('#wind i').style.width = p.wind / Sim.RULE.runFor * 100 + '%';
  show($('#breath'), p.hidden >= 0); $('#breath i').style.width = p.breath / Sim.RULE.breath * 100 + '%';
  show($('#b-hold'), p.hidden >= 0); show($('#b-run'), p.hidden < 0); show($('#b-candle'), p.hidden < 0); $('#b-candle').textContent = p.candle ? 'Snuff' : 'Light';
  const q = s.near; let a = '';
  if (s.phase === 'play') { if (p.hidden >= 0) a = 'Climb out'; else if (q) { const known = s.used[q.id]; a = (s.looked[q.id] ? 'Hide ' : 'Look ') + q.name + (known ? ' (it knows)' : ''); } }
  const kind = a + (isTouch ? 1 : 0); if (kind !== actText) { actText = kind; const e = $('#act'); show(e, !!a); e.textContent = ''; if (!isTouch) { const k = document.createElement('kbd'); k.textContent = 'E'; e.append(k); } e.append(a); e.className = q && s.used[q.id] ? 'known' : ''; }
}
function frame(t) {
  requestAnimationFrame(frame);
  const real = (t - last) / 1000 || 0; last = t; const dt = Math.min(.1, real);
  if (mode === 'play') {
    acc += dt; const i = input();
    while (acc > 0 && mode === 'play') { const h = Math.min(acc, 1 / 30); acc -= h; for (const e of Sim.step(s, i, h)) onEvent(e); i.act = i.candle = false; }
    acc = 0;
    if (sayT > 0 && (sayT -= dt) <= 0) $('#say').classList.remove('on');
    if (mode === 'play') { const c = s.phase === 'caught' ? s.caughtFor : 0; $('#flash').style.opacity = c > 1.7 ? 1 : save.gentle && c ? Math.min(1, c * 1.2) : Math.max(0, +$('#flash').style.opacity - (c ? 1 : dt * 1.5)); hud(); }
    // drop the finer drawing on phones that cannot keep up
    if (real < .5) slow = Math.max(0, slow + (real > .03 ? real : -real * .7)); if (slow > 3 && View.quality) { View.setQuality(View.quality - 1); slow = 0; }
  }
  const menu = mode === 'title' || ((mode === 'help' || mode === 'settings') && back !== 'paused');
  if (mode !== 'paused' && !(back === 'paused' && mode !== 'play' && !menu)) View.draw(s, look, dt, menu);
  Sound.frame(s, look.yaw, dt, mode === 'play' && s.phase === 'play');
}
addEventListener('resize', View.resize);
title(); requestAnimationFrame(frame);
window.HomeFree = { get s() { return s; }, get look() { return look; }, set look(v) { look = v; }, get mode() { return mode; }, get calls() { return View.calls; } };
})();
