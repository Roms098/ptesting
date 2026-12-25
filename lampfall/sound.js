// Every sound is made here in code. Nothing plays until the first tap or key.
(function (root) {
  'use strict';
  let ac = null, out = null, echo = null, muted = false, beat = 0, drip = 2, pad = null;
  function start() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
    ac = new AC(); out = ac.createGain(); out.gain.value = muted ? 0 : 0.55; out.connect(ac.destination);
    const d = ac.createDelay(1), fb = ac.createGain(), lp = ac.createBiquadFilter(); d.delayTime.value = 0.29; fb.gain.value = 0.42; lp.frequency.value = 1600; echo = ac.createGain(); echo.gain.value = 0.5; echo.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(out);
    const g = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; g.gain.value = 0.055; f.connect(g); g.connect(out);
    pad = [0, 1, 2].map(i => { const o = ac.createOscillator(); o.type = i === 2 ? 'sine' : 'sawtooth'; o.detune.value = i * 7; o.connect(f); o.start(); return o; }); tune(0);
  }
  function tune(depth) { if (!pad) return; const r = [73.4, 69.3, 65.4, 55, 41.2][depth]; [r, r * 1.5, r * (depth > 2 ? 2.38 : 3)].forEach((v, i) => pad[i].frequency.setTargetAtTime(v, ac.currentTime, 2)); }
  function tone(f0, f1, len, vol, type, when, wet) {
    if (!ac || muted) return; const t = ac.currentTime + (when || 0), o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g); g.connect(out); if (wet) g.connect(echo); o.start(t); o.stop(t + len + 0.02);
  }
  let buf = null;
  function hiss(freq, len, vol, q, when, wet) {
    if (!ac || muted) return; if (!buf) { buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const t = ac.currentTime + (when || 0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = buf; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f); f.connect(g); g.connect(out); if (wet) g.connect(echo); s.start(t, Math.random()); s.stop(t + len);
  }
  const FX = {
    step: e => hiss(e.loud ? 700 : 420, 0.07, e.loud ? 0.16 : 0.05, 1.2), jump: () => hiss(900, 0.1, 0.09), grab: () => { hiss(1400, 0.09, 0.14); hiss(600, 0.12, 0.1, 1, 0.05); },
    land: e => { const v = Math.min(0.6, 0.08 + e.h * 0.06); tone(130, 45, 0.16, v); hiss(300, 0.12, v * 0.6); },
    hurt: e => { tone(300, 110, 0.22, 0.24, 'triangle'); hiss(1800, 0.09, 0.2); if (e.broken) { hiss(2600, 0.05, 0.6, 3); tone(170, 60, 0.12, 0.4, 'square', 0.03); } },
    meet: () => { tone(55, 41, 2.4, 0.4, 'sawtooth', 0, 1); tone(82, 62, 2.4, 0.18, 'triangle', 0.1, 1); }, loom: () => tone(90, 200, 0.4, 0.22, 'sawtooth'),
    roar: e => { const f = [70, 95, 240, 330, 150][e.n]; tone(f, f * 1.9, 0.5, 0.4, 'sawtooth', 0, 1); tone(f * 1.9, f * 0.7, 0.9, 0.4, 'sawtooth', 0.45, 1); hiss(f * 5, 1, 0.35, 0.8, 0.1, 1); },
    slam: () => { tone(75, 28, 0.6, 0.8); hiss(220, 0.5, 0.8, 0.6, 0, 1); },
    page: () => { hiss(3200, 0.12, 0.3, 1); tone(392, 392, 0.3, 0.14, 'triangle', 0.1, 1); tone(587, 587, 0.5, 0.14, 'triangle', 0.24, 1); }, relic: () => { tone(520, 520, 0.12, 0.16, 'triangle', 0, 1); tone(780, 780, 0.2, 0.16, 'triangle', 0.09, 1); }, item: () => tone(420, 640, 0.13, 0.15, 'triangle'),
    final: () => [392, 494, 587, 784, 988].forEach((f, i) => tone(f, f, 0.9, 0.12, 'triangle', i * 0.13, 1)), treated: () => { tone(440, 660, 0.18, 0.13, 'sine'); hiss(2400, 0.15, 0.06); }, treating: () => hiss(2600, 0.3, 0.07, 2),
    lamp: e => { hiss(e.on ? 3000 : 1500, 0.06, 0.18, 4); tone(e.on ? 500 : 300, e.on ? 800 : 200, 0.08, 0.06); }, fire: () => { hiss(1200, 0.7, 0.3, 0.6); hiss(400, 1, 0.2, 0.6, 0.1); }, throw: () => hiss(1600, 0.12, 0.09, 2), tick: () => { hiss(3200, 0.04, 0.35, 5, 0, 1); tone(1300, 900, 0.05, 0.1, 'triangle', 0, 1); }, bonk: () => tone(600, 200, 0.14, 0.25, 'square'),
    crack: () => { hiss(2200, 0.06, 0.35, 3); hiss(1800, 0.06, 0.3, 3, 0.16); hiss(2500, 0.06, 0.3, 3, 0.31); }, smash: () => { hiss(500, 0.4, 0.6, 0.7, 0, 1); tone(110, 35, 0.35, 0.45); }, creak: () => tone(210, 330, 0.5, 0.1, 'sawtooth'), snap: () => { hiss(1500, 0.12, 0.6, 1.5); tone(240, 70, 0.2, 0.3, 'square'); }, slip: () => hiss(2000, 0.35, 0.16, 2),
    click: () => { for (let i = 0; i < 4; i++) hiss(3800, 0.025, 0.12, 9, i * 0.07, 1); }, heard: () => { tone(190, 420, 0.4, 0.17, 'sawtooth', 0, 1); }, rear: () => tone(260, 700, 0.32, 0.2, 'sawtooth'), snapjaw: () => { hiss(1300, 0.08, 0.5, 2); tone(150, 60, 0.12, 0.3, 'square'); }, chill: () => { tone(900, 420, 1.1, 0.06, 'sine', 0, 1); tone(930, 400, 1.1, 0.06, 'sine', 0, 1); },
    stolen: () => [900, 1150, 1000, 1350].forEach((f, i) => tone(f, f * 1.2, 0.08, 0.13, 'square', i * 0.08)), bristle: () => { for (let i = 0; i < 7; i++) hiss(4200, 0.03, 0.2, 6, i * 0.09); }, shoot: () => { hiss(2600, 0.1, 0.5, 3); tone(900, 300, 0.12, 0.15, 'sawtooth'); }, venom: () => tone(180, 90, 0.7, 0.25, 'sawtooth', 0, 1), drink: () => { for (let i = 0; i < 3; i++) tone(240, 420, 0.09, 0.14, 'sine', i * 0.16); }, sleep: () => tone(300, 180, 0.8, 0.09, 'sine', 0, 1), caught: () => tone(1200, 500, 0.25, 0.16, 'square'), drag: () => { tone(220, 55, 1.6, 0.3, 'sine', 0, 1); tone(233, 58, 1.6, 0.25, 'sine', 0, 1); }, quake: () => { tone(48, 30, 1.6, 0.6); hiss(140, 1.4, 0.7, 0.6); },
    omen: e => { if (e.n === 1) for (let i = 0; i < 6; i++) tone(90 + i * 12, 200 + i * 20, 0.22, 0.22, 'sine', i * 0.3, 1); else if (e.n === 2) { hiss(500, 2.4, 0.3, 4, 0, 1); hiss(760, 2, 0.2, 6, 0.4, 1); } else for (let i = 0; i < 7; i++) hiss(2600 + i * 260, 0.22, 0.13, 5, i * 0.28, 1); },
    weather: e => { if (e.n === 1) hiss(260, 6, 0.4, 0.5, 0, 1); else if (e.n === 2) { hiss(420, 6, 0.6, 1.4, 0, 1); hiss(900, 5, 0.25, 5, 0.3, 1); } else tone(60, 38, 3.4, 0.35, 'sine', 0, 1); },
    snuff: () => { hiss(900, 0.5, 0.4, 0.8); tone(420, 90, 0.5, 0.12); }, snare: () => { hiss(1500, 0.08, 0.5, 2); tone(200, 90, 0.2, 0.3, 'square'); }, free: () => hiss(1100, 0.25, 0.25, 1), snapweed: () => { hiss(1500, 0.08, 0.35, 2, 0, 1); tone(180, 80, 0.15, 0.16, 'square'); }, chime: () => [1568, 1976, 2349].forEach((f, i) => tone(f, f * 0.99, 0.5, 0.09, 'sine', i * 0.07, 1)),
    making: () => { for (let i = 0; i < 5; i++) hiss(1800, 0.1, 0.09, 2, i * 0.35); }, made: () => { tone(330, 330, 0.12, 0.14, 'triangle'); tone(495, 495, 0.2, 0.14, 'triangle', 0.1); }, skill: () => [440, 554, 659, 880].forEach((f, i) => tone(f, f, 0.35, 0.13, 'triangle', i * 0.09, 1)), pym: () => [294, 370, 440].forEach((f, i) => tone(f, f, 0.6, 0.1, 'triangle', i * 0.16, 1)), sold: () => { tone(1200, 1200, 0.07, 0.13, 'triangle'); tone(1600, 1600, 0.12, 0.13, 'triangle', 0.06); },
    home: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.5, 0.15, 'triangle', i * 0.12, 1)), dead: () => [330, 277, 220, 165].forEach((f, i) => tone(f, f * 0.97, 0.7, 0.16, 'triangle', i * 0.28, 1)), tap: () => tone(600, 480, 0.05, 0.08, 'triangle'),
  };
  function ambient(dt, blood, depth) {
    if (!ac) return;
    if ((drip -= dt) < 0) { drip = 1.5 + Math.random() * 5; const f = 700 + Math.random() * 900; tone(f, f * 1.7, 0.07, 0.05, 'sine', 0, 1); }
    if (blood < 40 && (beat -= dt) < 0) { beat = 0.55 + blood / 90; tone(70, 40, 0.14, 0.4); tone(62, 38, 0.14, 0.28, 'sine', 0.17); }
    if (depth !== ambient.d) { ambient.d = depth; tune(depth); }
  }
  root.Sound = { start, play: e => { if (FX[e.t]) FX[e.t](e); }, tap: () => FX.tap(), ambient, set muted(v) { muted = v; if (out) out.gain.value = v ? 0 : 0.55; }, get muted() { return muted; } };
})(this);
