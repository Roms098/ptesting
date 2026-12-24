// All sounds are made on the spot with Web Audio; there are no audio files.
(function () {
  'use strict';
  let ctx, out; const api = { on: true };
  const boot = () => { if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createGain(); out.gain.value = 0.35; out.connect(ctx.destination); } if (ctx.state === 'suspended') ctx.resume(); };
  function tone(f0, f1, dur, type = 'sine', vol = 0.5, at = 0) { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur); }
  function noise(dur, f, vol = 0.5, at = 0) { const n = ctx.sampleRate * dur | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2; const s = ctx.createBufferSource(), q = ctx.createBiquadFilter(), g = ctx.createGain(); q.type = 'lowpass'; q.frequency.value = f; g.gain.value = vol; s.buffer = b; s.connect(q).connect(g).connect(out); s.start(ctx.currentTime + at); }
  const FX = {
    charge: () => { tone(90, 640, 0.3, 'sawtooth', 0.12); tone(300, 1300, 0.3, 'sine', 0.1); }, slam: () => { noise(0.22, 520, 1.1); tone(130, 38, 0.28, 'sine', 0.9); },
    crack: () => { noise(0.4, 3200, 0.9); noise(0.7, 260, 1.2, 0.05); tone(80, 30, 0.7, 'sine', 0.8, 0.04); }, tap: () => tone(420, 300, 0.07, 'triangle', 0.4), card: () => { noise(0.09, 2600, 0.3); tone(300, 420, 0.08, 'triangle', 0.2); }, step: () => noise(0.06, 420, 0.5),
    summon: () => { tone(120, 520, 0.32, 'sawtooth', 0.16); noise(0.3, 1400, 0.3); tone(660, 880, 0.2, 'sine', 0.2, 0.18); }, hit: () => { noise(0.14, 1500, 0.9); tone(190, 60, 0.16, 'square', 0.25); },
    zap: () => tone(1500, 180, 0.2, 'sawtooth', 0.22), throw: () => tone(260, 620, 0.2, 'triangle', 0.3), boom: () => { noise(0.55, 700, 1.2); tone(110, 32, 0.5, 'sine', 0.9); }, die: () => { tone(330, 70, 0.4, 'sawtooth', 0.2); noise(0.25, 900, 0.5); },
    glass: () => { for (let i = 0; i < 5; i++) tone(1800 + Math.random() * 2400, 1500, 0.16, 'triangle', 0.16, i * 0.03); tone(90, 40, 0.3, 'sine', 0.8); }, heal: () => [520, 660, 780].forEach((f, i) => tone(f, f, 0.16, 'sine', 0.2, i * 0.06)), poison: () => tone(180, 90, 0.25, 'square', 0.14),
    freeze: () => [1800, 2300, 2900].forEach((f, i) => tone(f, f * 0.9, 0.2, 'sine', 0.13, i * 0.04)), lock: () => { noise(0.05, 3500, 0.5); tone(520, 780, 0.13, 'square', 0.13, 0.05); }, turn: () => { tone(196, 196, 0.28, 'triangle', 0.35); tone(294, 294, 0.34, 'triangle', 0.3, 0.12); },
    riff: () => [784, 988, 1319, 1568].forEach((f, i) => tone(f, f, 0.22, 'triangle', 0.12, i * 0.06)),
    tick: () => tone(1100, 900, 0.05, 'square', 0.1), win: () => [392, 494, 587, 784, 988].forEach((f, i) => tone(f, f, 0.35, 'triangle', 0.32, i * 0.12)), lose: () => [392, 370, 330, 247].forEach((f, i) => tone(f, f * 0.97, 0.42, 'triangle', 0.3, i * 0.2)), no: () => tone(160, 120, 0.14, 'square', 0.14)
  };
  api.play = k => { if (api.on) try { boot(); FX[k](); } catch { /* sound is never worth stopping a match for */ } };
  window.Sfx = api;
})();
