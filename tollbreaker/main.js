// Input, the fixed 60 Hz loop and the on-screen text.
(() => {
  const $ = id => document.getElementById(id), touch = matchMedia('(pointer: coarse)').matches;
  let s = Toll.create(), playing = false, last = 0, acc = 0, toastT = 0; const done = new Set();
  document.body.classList.toggle('touch', touch);
  const KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'jump', KeyJ: 'light', KeyK: 'heavy', KeyL: 'blast', ShiftLeft: 'dash', ShiftRight: 'dash', KeyU: 'dash', KeyI: 'brace', KeyO: 'voice' };
  const MOVES = [
    ['flurry', 'Flurry', 'Hold J', 'Hold Punch'], ['smash', 'Smash', 'K, with up or down to aim', 'Smash, with up or down to aim'],
    ['vanish', 'Vanish', 'Smash, then Shift while the bell is flying', 'Smash, then Dash while the bell is flying'],
    ['fly', 'Fly', 'Space, then Space again in the air', 'Jump, then Jump again in the air'], ['bolt', 'Sound bolt', 'Tap L', 'Tap Blast'],
    ['beam', 'Foundry Roar', 'Hold L, then let go', 'Hold Blast, then let go'], ['brace', 'Gather Resonance', 'Hold I', 'Hold Gather'], ['voice', 'Second Voice', 'O when the meter is full', 'Voice when the meter is full'],
  ];
  const keys = new Map(), pads = new Map(), stick = {};
  const input = () => { const o = Object.assign({}, stick); for (const v of keys.values()) o[v] = true; for (const v of pads.values()) o[v] = true; return o; };
  const release = () => { keys.clear(); pads.clear(); for (const k in stick) delete stick[k]; document.querySelectorAll('.down').forEach(e => e.classList.remove('down')); };

  addEventListener('keydown', e => {
    if (e.code === 'Escape' && !e.repeat) return pause(playing);
    if (!playing || !KEY[e.code] || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); keys.set(e.code, KEY[e.code]);
  });
  addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(true); });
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

  const list = () => { $('moves').innerHTML = MOVES.map(m => `<li class="${done.has(m[0]) ? 'done' : ''}"><b>${m[1]}</b><span>${m[touch ? 3 : 2]}</span></li>`).join(''); const n = MOVES.find(m => !done.has(m[0])); $('tip').innerHTML = n ? `<b>${n[1]}</b> ${n[touch ? 3 : 2]}` : '<b>All eight moves done</b> Now try them on the beat'; };
  function pause(p) { playing = !p; release(); document.body.classList.toggle('playing', playing); if (playing) { Sound.start(); $('play').blur(); $('play').textContent = 'Keep fighting'; last = 0; acc = 0; } else $('play').focus(); }
  $('play').onclick = () => pause(false); $('menu').onclick = () => pause(true);
  $('spar').onclick = e => { s.spar = !s.spar; s.d.wait = 60; s.p.hp = 600; e.currentTarget.setAttribute('aria-pressed', s.spar); document.body.classList.toggle('spar', s.spar); e.currentTarget.blur(); };
  $('mute').onclick = e => { e.currentTarget.setAttribute('aria-pressed', Sound.toggle()); e.currentTarget.blur(); };
  const toast = t => { $('toast').textContent = t; $('toast').classList.add('show'); toastT = 80; };

  let shown = 0;
  function hud() {
    const p = s.p, d = s.d;
    $('dhp').style.width = d.hp / 6 + '%'; $('php').style.width = p.hp / 6 + '%';
    $('res').style.width = (p.voice ? p.voice / Toll.VOICE * 100 : p.res) + '%';
    const mode = p.voice ? 'voice' : p.mute ? 'mute' : p.res >= 100 ? 'full' : ''; if (document.body.dataset.mode !== mode) { document.body.dataset.mode = mode; $('rlabel').textContent = { voice: 'Second Voice', mute: 'Voice spent, no blasts', full: 'Resonance full' }[mode] || 'Resonance'; }
    $('beat').style.transform = `scale(${1 + 0.55 * (1 - Toll.offBeat(s.tick) / 15)})`;
    if (s.combo > 1) { $('combo').classList.add('show'); if (s.combo !== shown) { $('hits').textContent = s.combo; $('dmg').textContent = s.comboD + ' damage'; } } else $('combo').classList.remove('show'); shown = s.combo;
    if (toastT && --toastT === 0) $('toast').classList.remove('show');
  }
  function tick(inp) {
    Toll.step(s, inp); Sound.play(s); View.tick(s); hud();
    for (const e of s.events) {
      if (e.e === 'did' && !done.has(e.m)) { done.add(e.m); list(); toast(MOVES.find(m => m[0] === e.m)[1]); }
      if (e.e === 'down') toast('Knocked down. Try bracing'); if (e.e === 'break') toast('Bell shattered');
    }
  }
  function loop(t) {
    requestAnimationFrame(loop); if (!last) last = t; acc += Math.min(100, t - last); last = t;
    if (playing) while (acc >= 1000 / 60) { tick(input()); acc -= 1000 / 60; } else acc = 0;
    View.draw(s);
  }
  list(); for (let i = 0; i < 80; i++) View.tick(s);
  window.sample = { get s() { return s; }, tick, draw: () => View.draw(s), stop: () => { playing = false; } }; // for screenshots and tests
  requestAnimationFrame(loop);
})();
