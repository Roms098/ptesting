// All sounds and music are made on the spot with Web Audio; there are no audio files.
(function () {
  'use strict';
  let ctx, out, wet, tune, shh, live = false; const api = { on: true, music: true }, rnd = (a, b) => a + Math.random() * (b - a);
  // Everything runs through one limiter, so ten sounds at once get dense, not harsh. `wet` is a small dark room.
  function build(c) {
    ctx = c; const lim = ctx.createDynamicsCompressor(), room = ctx.createConvolver(), n = ctx.sampleRate * 0.9 | 0, b = ctx.createBuffer(2, n, ctx.sampleRate), far = ctx.createGain();
    lim.threshold.value = -14; lim.knee.value = 10; lim.ratio.value = 8; lim.attack.value = 0.002; lim.release.value = 0.16; out = ctx.createGain(); out.gain.value = 0.9; out.connect(lim).connect(ctx.destination);
    for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); let y = 0; for (let i = 0; i < n; i++) { y += ((Math.random() * 2 - 1) - y) * 0.35; d[i] = y * (1 - i / n) ** 3; } }
    room.buffer = b; far.gain.value = 0.5; wet = ctx.createGain(); wet.connect(room).connect(far).connect(out); tune = ctx.createGain(); tune.gain.value = 0.3; tune.connect(out);
    shh = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = shh.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const boot = () => { if (!ctx) build(new (window.AudioContext || window.webkitAudioContext)()); if (ctx.state !== 'running' && !document.hidden) ctx.resume(); };
  const env = (t, dur, vol, att, to, echo) => { const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(to || out); if (echo) { const e = ctx.createGain(); e.gain.value = echo; g.connect(e).connect(wet); } return g; };
  // A note that slides from f0 to f1.
  function tone(f0, f1, dur, type = 'sine', vol = 0.5, at = 0, { echo = 0.25, att = 0.004, to } = {}) { const o = ctx.createOscillator(), t = ctx.currentTime + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); o.connect(env(t, dur, vol, att, to, echo)); o.start(t); o.stop(t + dur + 0.02); }
  // Filtered hiss, the filter sliding from f0 to f1: cloth, dust, air, impact.
  function noise(dur, f0, f1, vol = 0.5, at = 0, { type = 'lowpass', q = 0.8, echo = 0.2, att = 0.002, to } = {}) { const s = ctx.createBufferSource(), k = ctx.createBiquadFilter(), t = ctx.currentTime + at; s.buffer = shh; s.loop = true; k.type = type; k.Q.value = q; k.frequency.value = f0; k.frequency.setValueAtTime(f0, t); k.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); s.connect(k).connect(env(t, dur, vol, att, to, echo)); s.start(t, rnd(0, 0.9)); s.stop(t + dur + 0.02); }
  // A small metal or glass bell: the partials of a struck bar.
  const bell = (f, dur, vol, at = 0, o = {}) => { tone(f, f, dur, 'sine', vol, at, { echo: 0.6, ...o }); tone(f * 2.76, f * 2.76, dur * 0.4, 'sine', vol * 0.35, at, { echo: 0.4, ...o }); if (f < 3600) tone(f * 5.4, f * 5.4, dur * 0.15, 'sine', vol * 0.16, at, { echo: 0, ...o }); };
  const thud = (f, dur, vol, at = 0) => { tone(f, f * 0.3, dur, 'sine', vol, at, { echo: 0.1 }); noise(0.05, 2400, 500, vol * 0.6, at); };
  const FX = {
    tap: () => { thud(rnd(300, 340), 0.07, 0.4); tone(660, 520, 0.05, 'triangle', 0.14); },
    card: () => { noise(0.13, 900, 4200, 0.32, 0, { type: 'bandpass', q: 1.4 }); tone(rnd(340, 380), 520, 0.09, 'triangle', 0.16, 0.05); },
    step: () => { thud(rnd(110, 150), 0.09, 0.5); noise(0.07, 700, 260, 0.3); },
    throw: () => noise(0.26, 500, rnd(2600, 3400), 0.7, 0, { type: 'bandpass', q: 2.2, att: 0.09 }),
    charge: () => { tone(80, 520, 0.4, 'sawtooth', 0.09, 0, { att: 0.25 }); tone(82, 530, 0.4, 'sawtooth', 0.09, 0, { att: 0.25 }); noise(0.42, 300, 5000, 0.28, 0, { type: 'bandpass', q: 3, att: 0.3 }); },
    slam: () => { thud(rnd(135, 155), 0.34, 1); noise(0.3, 1800, 90, 0.9); noise(0.35, 500, 200, 0.3, 0.07, { echo: 0.6 }); },
    hit: () => { const k = rnd(0.88, 1.14); noise(0.1, 5200 * k, 500, 0.95); thud(210 * k, 0.17, 0.75); tone(340 * k, 90, 0.09, 'square', 0.14); },
    zap: () => { for (let i = 0; i < 5; i++) tone(rnd(900, 2600), rnd(180, 500), 0.07, 'sawtooth', 0.13, i * 0.035); noise(0.24, 6000, 1500, 0.35, 0, { type: 'highpass' }); tone(120, 60, 0.22, 'square', 0.12); },
    boom: () => { thud(120, 0.65, 1.1); noise(0.7, 3400, 70, 1.1, 0, { echo: 0.7 }); for (let i = 0; i < 5; i++) noise(0.06, 2600, 700, 0.2, 0.22 + i * rnd(0.05, 0.09)); },
    crack: () => { for (const [t, v] of [[0, 1], [0.05, 0.6], [0.13, 0.7], [0.2, 0.4]]) noise(0.05, 7000, 1800, v, t, { type: 'highpass', echo: 0.5 }); thud(85, 0.7, 0.9, 0.04); noise(0.8, 700, 60, 0.7, 0.05, { echo: 0.6 }); },
    glass: () => { noise(0.12, 8000, 3000, 0.6, 0, { type: 'highpass', echo: 0.5 }); for (let i = 0; i < 9; i++) bell(rnd(1500, 4200), rnd(0.2, 0.5), 0.09, i * 0.028 + rnd(0, 0.03)); thud(90, 0.35, 0.8); },
    die: () => { noise(0.4, 2200, 150, 0.55, 0.05, { echo: 0.6 }); tone(420, 60, 0.5, 'triangle', 0.3, 0, { echo: 0.7 }); tone(430, 64, 0.5, 'sine', 0.2, 0.05, { echo: 0.7 }); bell(262, 0.7, 0.12, 0.35); },
    summon: () => { noise(0.45, 200, 3600, 0.5, 0, { type: 'bandpass', q: 1.8, att: 0.3, echo: 0.6 }); tone(98, 392, 0.42, 'triangle', 0.24, 0, { att: 0.2, echo: 0.5 }); [587, 698, 880].forEach((f, i) => bell(f, 0.5, 0.14, 0.32 + i * 0.05)); },
    heal: () => [523, 659, 784, 1047].forEach((f, i) => bell(f, 0.5, 0.15, i * 0.07)),
    poison: () => { for (let i = 0; i < 5; i++) { const f = rnd(160, 380); tone(f, f * 2.1, 0.09, 'sine', 0.3, i * 0.075 + rnd(0, 0.03), { echo: 0.4 }); } noise(0.4, 900, 300, 0.2); },
    freeze: () => { noise(0.35, 9000, 4000, 0.22, 0, { type: 'highpass', att: 0.05, echo: 0.6 }); [1568, 1976, 2489, 3136].forEach((f, i) => bell(f, 0.45, 0.09, i * 0.045)); },
    lock: () => { thud(260, 0.09, 0.7); noise(0.04, 5000, 2000, 0.4, 0.07); [523, 784].forEach((f, i) => bell(f, 0.5, 0.2, 0.09 + i * 0.08)); },
    turn: () => { bell(196, 1, 0.34); bell(294, 1.1, 0.26, 0.13); thud(98, 0.4, 0.5); },
    riff: () => [784, 988, 1319, 1568].forEach((f, i) => bell(f, 0.4, 0.13, i * 0.06)),
    tick: () => { noise(0.02, 5200, 3000, 0.35, 0, { type: 'bandpass', q: 3 }); tone(1250, 1150, 0.03, 'triangle', 0.14); },
    win: () => { [392, 494, 587, 784, 988].forEach((f, i) => { bell(f, 0.8, 0.22, i * 0.11); tone(f / 2, f / 2, 0.3, 'triangle', 0.2, i * 0.11); }); [784, 988, 1175].forEach(f => bell(f, 1.3, 0.15, 0.6)); thud(98, 0.5, 0.6, 0.6); },
    lose: () => { [392, 370, 330, 247].forEach((f, i) => tone(f, f * 0.96, 0.55, 'triangle', 0.26, i * 0.22, { echo: 0.6 })); bell(123, 1.6, 0.3, 0.88); },
    no: () => { tone(170, 130, 0.09, 'square', 0.12); tone(150, 105, 0.13, 'square', 0.12, 0.1); }
  };
  // A creature's own voice: a buzz through two mouth shapes. The name picks the mouth, the price the size.
  function voice(k, cost, mood) {
    let h = 7; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const size = 430 / (1 + cost * 0.42) * (0.85 + (h % 7) * 0.05) * rnd(0.96, 1.04), up = { hi: [0.85, 1.35], ow: [1.5, 0.95], bye: [1.35, 0.4] }[mood], n = mood === 'hi' ? 1 + (h >> 4) % 3 : 1, dur = { hi: 0.32 / n + 0.05, ow: 0.15, bye: 0.55 }[mood];
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + i * dur * 1.05, o = ctx.createOscillator(), w = ctx.createOscillator(), wg = ctx.createGain(), g = env(t, dur, 0.9, 0.025, 0, 0.35), f = size * (1 + i * 0.16);
      o.type = h & 1 ? 'sawtooth' : 'square'; o.frequency.setValueAtTime(f * up[0], t); o.frequency.exponentialRampToValueAtTime(f * up[1], t + dur); w.frequency.value = 16 + h % 17; wg.gain.value = f * 0.07; w.connect(wg).connect(o.frequency);
      for (const [a, b] of [[320 + h % 260, 620 + (h >> 3) % 380], [1000 + (h >> 5) % 600, 1500 + (h >> 7) % 900]]) { const m = ctx.createBiquadFilter(); m.type = 'bandpass'; m.Q.value = 5; m.frequency.setValueAtTime(mood === 'hi' ? a : b, t); m.frequency.linearRampToValueAtTime(mood === 'hi' ? b : a, t + dur); o.connect(m).connect(g); }
      for (const x of [o, w]) { x.start(t); x.stop(t + dur + 0.02); }
    }
  }

  // ---------- music ----------
  // Loops of sixteen bars, written for this game. Notes are semitones over A3; a dot is a rest, one character group per step.
  const hz = n => 220 * 2 ** (n / 12), row = s => s.trim().split(/\s+/).map(x => x === '.' ? null : +x);
  const SONGS = {
    // The bedroom: a music box in three, a little out of tune, over a slow low hum.
    room: { step: 0.29, bar: 6, roots: [0, 0, -4, -4, 5, 5, -5, -5, 0, 0, -4, 3, 5, -5, 0, 0], minor: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1],
      lead: row('12 . 15 . 19 . 17 . 15 . . . 20 . 19 . 15 . 12 . . . . . 17 . 20 . 24 . 22 . 20 . . . 19 . 23 . 26 . 23 . . . . . 24 . 22 . 19 . 15 . . . 19 . 20 . 19 . 15 . 12 . 15 . 19 . 17 . 15 . 14 . 11 . 14 . 12 . . . . . . . . . . . . .') },
    // The battle: tiptoeing bass, a clock for a drum, and the same family of tune in fours.
    fight: { step: 0.142, bar: 16, roots: [0, 0, -4, -5, 0, 0, 3, -5, 5, 5, 0, 0, -4, -4, -5, -5], minor: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0],
      bass: [0, , , 0, , , 7, , 0, , , 12, , , 7, ,], lead: row('. . 12 . 15 . 12 . 19 . . 18 19 . . . . . 12 . 15 . 19 . 22 . . 19 15 . . . . . 20 . 19 . 15 . 12 . . 15 20 . . . 19 . . 17 14 . 11 . . . . . . . . .') },
    // The same two places at Christmas: brighter keys and sleigh bells. Own tunes too, no carol is quoted.
    roomX: { xmas: true, step: 0.27, bar: 6, roots: [0, 0, -3, -3, 5, 5, -5, -5, 0, 0, -3, 4, 5, -5, 0, 0], minor: [0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0],
      lead: row('19 . 24 . 28 . 26 . 24 . 19 . 21 . 24 . 28 . 26 . 24 . . . 29 . 28 . 26 . 24 . 20 . 17 . 19 . 23 . 26 . 23 . . . . . 19 . 24 . 28 . 31 . 28 . 24 . 28 . 26 . 24 . 23 . 19 . 16 . 17 . 21 . 24 . 26 . 23 . 19 . 24 . . . 28 . 24 . . . . .') },
    fightX: { xmas: true, step: 0.134, bar: 16, roots: [3, 0, -4, -2, 3, 0, 5, -2, 0, -5, 0, -4, 5, -2, 3, -2], minor: [0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0],
      bass: [0, , , , 7, , , , 0, , , , 7, , 12, ,], // the tune is written in eighths, two steps each
      lead: row('15 19 22 . 27 . 22 . 24 . 22 19 17 . 19 . 20 . 24 . 27 . 24 . 22 . 20 17 14 . . . 15 19 22 . 27 . 22 . 24 . 27 . 31 . 27 . 29 . 27 24 20 . 24 . 26 . 22 . 26 . . . 24 . 24 27 24 . 19 . 23 . 23 26 23 . 19 . 24 27 31 . 27 . 24 . 20 . 24 . 27 . . . 29 . 27 . 24 . 20 . 26 . 24 . 22 . 17 . 19 . 22 . 27 . 22 . 26 . 24 26 . . . .').flatMap(n => [n, null]) }
  };
  // Christmas runs from 1 December to 7 January by the player's own calendar.
  const festive = (d = new Date()) => d.getMonth() === 11 || d.getMonth() === 0 && d.getDate() < 8;
  const sleigh = (v, at) => { noise(0.09, 7600, 6400, v * 0.8, at, { type: 'bandpass', q: 1.6, att: 0.014, to: tune, echo: 0.25 }); for (const f of [4300, 5450, 6700]) tone(f, f, 0.07, 'sine', v * 0.16, at, { to: tune, echo: 0.3, att: 0.01 }); };
  let song = '', step = 0, due = 0, timer = 0;
  function play(name, i, at) {
    const s = SONGS[name], bar = (i / s.bar | 0) % 16, b = i % s.bar, r = s.roots[bar], third = s.minor[bar] ? 3 : 4, round = (i / s.bar / 16 | 0) % 2, box = (n, v, d = 1.1) => bell(hz(n) * 1.002, d, v, at, { to: tune, echo: 0.3 });
    if (s.bar === 6) {
      if (s.xmas && b % 2 === 0) sleigh(b ? 0.06 : 0.11, at);
      if (!b) tone(hz(r - 24), hz(r - 24), 1.7, 'triangle', 0.3, at, { to: tune, att: 0.25, echo: 0.2 }); if (b === 2 || b === 4) for (const n of [third, 7]) box(r + n, 0.07, 0.6);
      const n = s.lead[i % s.lead.length]; if (n != null) box(n, 0.2);
    } else {
      const n = s.bass[b], l = s.lead[i % s.lead.length]; if (n != null) { tone(hz(r + n - 24), hz(r + n - 24), 0.2, 'triangle', 0.55, at, { to: tune, echo: 0.05 }); tone(hz(r + n - 12), hz(r + n - 12), 0.09, 'square', 0.05, at, { to: tune, echo: 0 }); }
      if (s.xmas && b % 2 === 0) sleigh(b % 4 ? 0.07 : 0.15, at);
      if (!s.xmas && b % 4 === 0) noise(0.025, b % 8 ? 2600 : 3900, 2000, 0.3, at, { type: 'bandpass', q: 4, to: tune }); if (b === 0 || b === 10) tone(105, 42, 0.16, 'sine', 0.6, at, { to: tune, echo: 0 }); if (b === 4 || b === 12) noise(0.09, 3000, 900, 0.16, at, { type: 'bandpass', to: tune }); if (b % 2) noise(0.02, 8000, 6000, 0.05, at, { type: 'highpass', to: tune, echo: 0 });
      // The tune sits out the first half of every other round, so it does not wear thin.
      if (l != null && (round === 0 || bar > 7)) box(l + (r === 5 && !s.xmas ? 5 : 0), 0.12, 0.5); if (round && b % 4 === 2) box(r + [0, third, 7, 12][b >> 2], 0.06, 0.3);
    }
  }
  function pump() { if (!ctx || ctx.state !== 'running') return; const now = ctx.currentTime; if (due < now) due = now + 0.08; while (due < now + 0.5) { play(song, step++, due - now); due += SONGS[song].step; } }
  function band() { const go = live && song && api.on && api.music; if (go && !timer) { boot(); tune.gain.cancelScheduledValues(0); tune.gain.setTargetAtTime(0.3, ctx.currentTime, 0.2); timer = setInterval(pump, 160); } else if (!go && timer) { clearInterval(timer); timer = 0; if (ctx) tune.gain.setTargetAtTime(0, ctx.currentTime, 0.08); } }

  api.play = k => { if (api.on) try { boot(); FX[k](); } catch { /* sound is never worth stopping a match for */ } };
  api.voice = (k, cost, mood) => { if (api.on) try { boot(); voice(k, cost, mood); } catch { /* same */ } };
  api.festive = festive;
  api.song = name => { if (name && festive()) name += 'X'; if (name !== song) { song = name; step = 0; } try { band(); } catch { /* same */ } };
  api.set = (on, music) => { api.on = on; api.music = music; try { band(); } catch { /* same */ } };
  // For checking by machine: draw a sound or some seconds of a song into a buffer.
  api.sample = async (secs, what) => { const keep = [ctx, out, wet, tune, shh], C = window.OfflineAudioContext; build(new C(2, secs * 44100, 44100)); const c = ctx; what({ FX, voice, song: n => { for (let i = 0; i * SONGS[n].step < secs; i++) play(n, i, i * SONGS[n].step); } }); [ctx, out, wet, tune, shh] = keep; return c.startRendering(); };
  // Browsers allow sound only after the first touch. A hidden game is a silent one.
  for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, () => { live = true; try { if (api.on) boot(); band(); } catch { /* same */ } }, true);
  document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : api.on && ctx.resume(); });
  window.Sfx = api;
})();
