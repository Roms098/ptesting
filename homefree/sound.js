/* Home Free: every sound is made here, live. No sound files. */
const Sound = (() => {
'use strict';
let ac, out, vol = .8, noise, drone, droneGain, humG, humP, humF, kidG, kidP, hum = 0, kid = 0, beat = 0, creak = 6, gentle = false, breathT = 0;
function start() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
  ac = new A(); const comp = ac.createDynamicsCompressor(); out = ac.createGain(); out.gain.value = vol; out.connect(comp); comp.connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  droneGain = ac.createGain(); droneGain.gain.value = 0; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180; droneGain.connect(out); f.connect(droneGain);
  for (const q of [41.2, 41.9, 61.7, 87.8]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = q; const g = ac.createGain(); g.gain.value = q > 80 ? .12 : .3; o.connect(g); g.connect(f); o.start(); }
  const wind = ac.createBufferSource(); wind.buffer = noise; wind.loop = true; const wf = ac.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 380; wf.Q.value = 3; const wg = ac.createGain(); wg.gain.value = .05; const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = .09; lg.gain.value = 160; l.connect(lg); lg.connect(wf.frequency); l.start(); wind.connect(wf); wf.connect(wg); wg.connect(droneGain); wind.start(); drone = f;
  [humG, humP, humF] = chan(); [kidG, kidP] = chan();
}
function chan() { const g = ac.createGain(), p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 4000; g.gain.value = 0; f.connect(g); g.connect(p); p.connect(out); return [g, p, f, f]; }
const now = () => ac.currentTime;
function tone(type, f0, f1, len, v, to, at = 0, att = .008) { const o = ac.createOscillator(), g = ac.createGain(), t = now() + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(g); g.connect(to || out); o.start(t); o.stop(t + len + .05); return o; }
function hiss(type, f, q, len, v, to, at = 0, f1, att = .004) { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(), t = now() + at; s.buffer = noise; b.type = type; b.frequency.setValueAtTime(f, t); if (f1) b.frequency.exponentialRampToValueAtTime(f1, t + len); b.Q.value = q; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + len); s.connect(b); b.connect(g); g.connect(to || out); s.start(t, Math.random()); s.stop(t + len + .05); }
// where a sound is, compared with where you face
function place(s, x, z, yaw, range) { const p = s.p, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), side = d > .1 ? (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d : 0; return { v: Math.pow(Math.max(0, 1 - d / range), 1.7), pan: side * .8, clear: Sim.canSee(p, { x, z }) }; }
function at(w) { const p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain(), f = ac.createBiquadFilter(), g = ac.createGain(); if (p.pan) p.pan.value = w.pan; f.type = 'lowpass'; f.frequency.value = w.clear ? 6000 : 650; g.gain.value = w.v; f.connect(g); g.connect(p); p.connect(out); return f; }
function voice(n, w, long) { // a dry, breathy syllable for each number
  const t = now(), o = ac.createOscillator(), g = ac.createGain(), to = at(w), len = long ? 1.5 : .42, base = 92 + (n * 37 % 5) * 6; o.type = 'sawtooth'; o.frequency.setValueAtTime(base * 1.12, t); o.frequency.linearRampToValueAtTime(base * .85, t + len);
  const V = [[660, 1100], [450, 850], [320, 2100], [560, 1750], [380, 950]][n * 3 % 5];
  V.forEach((f, i) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = 9; b.frequency.setValueAtTime(f * .8, t); b.frequency.linearRampToValueAtTime(f, t + .12); b.frequency.linearRampToValueAtTime(f * .75, t + len); o.connect(b); const k = ac.createGain(); k.gain.value = i ? 1.6 : 2.6; b.connect(k); k.connect(g); });
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.55, t + .05); g.gain.setValueAtTime(.5, t + len * .6); g.gain.exponentialRampToValueAtTime(.001, t + len); g.connect(to); o.start(t); o.stop(t + len); hiss('bandpass', V[1], 2, len, .12, to);
}
const TUNE = [0, 3, 0, -2, 0, 3, 7, 7, 5, 3, 5, 3, 0, -2, -4, null], KID = [12, 16, 19, 16, 14, 17, 21, null, 19, 16, 14, 12, null, null];
function event(e, s, yaw) {
  if (!ac) return; const I = s.it;
  switch (e.t) {
    case 'number': voice(e.n, place(s, I.x, I.z, yaw, 26)); tone('square', 900, 700, .03, .05, at(place(s, 10.3, 10.5, yaw, 14))); break;
    case 'seek': voice(1, place(s, I.x, I.z, yaw, 40), true); [98, 116.5, 138.6].forEach((f, i) => tone('triangle', f, f * .98, 3.5, .2, null, i * .12, .05)); break;
    case 'itstep': { const w = place(s, e.x, e.z, yaw, e.fast ? 15 : 10), to = at(w); tone('sine', 85, 42, .16, .9, to); hiss('lowpass', 420, 1, .1, .35, to); if (Math.random() < .25) tone('sawtooth', 210 + Math.random() * 90, 150, .3, .035, to, .05); break; }
    case 'step': hiss('lowpass', e.gait === 3 ? 700 : 420, 1, .08, [0, .03, .12, .3][e.gait]); tone('sine', 110, 60, .08, [0, .02, .08, .22][e.gait]); break;
    case 'check': { const to = at(place(s, I.x, I.z, yaw, 11)); if (e.certain) hiss('bandpass', 900, 4, .9, .5, to, .2, 300); else for (const t of [.25, .5, .95]) { tone('sine', 190, 120, .09, .8, to, t); hiss('bandpass', 900, 3, .05, .5, to, t); } break; }
    case 'slam': { const to = at(place(s, I.x, I.z, yaw, 14)); hiss('lowpass', 900, 1, .3, 1, to); tone('sine', 90, 40, .3, 1, to); break; }
    case 'heard': tone('sawtooth', 160, 230, .5, .12, at(place(s, I.x, I.z, yaw, 18)), 0, .1); break;
    case 'spotted': if (!gentle) hiss('bandpass', 1500, 5, 1.3, .5, null, 0, 2600, .02); [233, 247, 349.2, 370].forEach(f => tone('sawtooth', f, f * 1.03, 1.6, gentle ? .05 : .14, null, 0, .02)); break;
    case 'caught': { const v = gentle ? .3 : 1; hiss('bandpass', 1900, 1.5, 1.5, 1.1 * v, null, 0, 700, .01); [311, 329.6, 466, 493.9, 698].forEach((f, i) => tone('sawtooth', f, f * .7, 1.7, .22 * v, null, i * .01, .01)); tone('sine', 70, 28, 1.8, .9 * v); break; }
    case 'kid': [0, 4, 7, 12, 16, 19].forEach((n, i) => { const f = 523 * Math.pow(2, n / 12); tone('sine', f, f, 1.2, .13, null, i * .09); tone('sine', f * 3, f * 3, .4, .03, null, i * .09); }); for (const t of [.5, .66, .82, .98]) tone('triangle', 720, 980, .11, .07, null, t, .02); break;
    case 'empty': hiss('bandpass', 700, 5, .35, .22, null, 0, 1100, .1); break;
    case 'hide': case 'out': hiss('lowpass', 1100, 1, .3, .35, null, 0, 300, .08); tone('sawtooth', 130, 190, .28, .03); break;
    case 'gasp': hiss('bandpass', 900, 1.5, .6, .7, null, 0, 2400, .15); break;
    case 'candle': if (e.on) hiss('highpass', 2500, 1, .3, .3); else hiss('lowpass', 900, 1, .25, .4); break;
    case 'tired': hiss('bandpass', 1300, 2, .5, .3, null, 0, 700, .12); break;
    case 'known': tone('sawtooth', 87, 82, 2, .3, null, 0, .4); break;
    case 'final': for (let i = 0; i < 5; i++) for (const m of [1, 2.76, 5.4]) tone('sine', 110 * m, 109 * m, 3, .3 / m, null, i * 1.1); break;
    case 'won': [0, 4, 7, 12, 16].forEach((n, i) => tone('triangle', 262 * Math.pow(2, n / 12), 262 * Math.pow(2, n / 12), 3.4, .16, null, i * .16, .03)); break;
    case 'over': [0, 3, 6, -5].forEach((n, i) => tone('triangle', 196 * Math.pow(2, n / 12), 190 * Math.pow(2, n / 12), 3, .14, null, i * .5, .05)); break;
    case 'click': tone('triangle', 520, 420, .07, .12); break;
  }
}
function frame(s, yaw, dt, playing) {
  if (!ac) return; const t = now(), p = s.p, I = s.it, d = Math.hypot(I.x - p.x, I.z - p.z), set = (a, v, k = .12) => a.setTargetAtTime(v, t, k);
  const fear = !playing || I.mode === 'count' ? 0 : Math.max(0, 1 - d / 9);
  set(droneGain.gain, playing ? .16 + fear * .2 + (I.mode === 'chase' ? .2 : 0) : .14, .4); set(drone.frequency, 150 + fear * 260 + (I.mode === 'chase' ? 420 : 0), .3);
  if (!playing) { set(humG.gain, 0); set(kidG.gain, 0); return; }
  const w = place(s, I.x, I.z, yaw, 15); set(humG.gain, I.mode === 'count' || I.mode === 'chase' || I.mode === 'check' ? 0 : w.v * .8); if (humP.pan) set(humP.pan, w.pan); set(humF.frequency, w.clear ? 2600 : 520);
  hum -= dt; if (hum <= 0) { hum = .52; const n = TUNE[(frame.i = (frame.i || 0) + 1) % TUNE.length]; if (n !== null) { const f = 196 * Math.pow(2, n / 12), o = tone('triangle', f, f * .99, .62, .5, humF, 0, .09); const v = ac.createOscillator(), g = ac.createGain(); v.frequency.value = 5.2; g.gain.value = 5; v.connect(g); g.connect(o.frequency); v.start(); v.stop(t + .7); } }
  let best = null, bd = 9; for (const k of s.kids) if (!k.found) { const q = Sim.SPOTS[k.spot], e = Math.hypot(q.x - p.x, q.z - p.z); if (e < bd) { bd = e; best = q; } }
  if (best) { const k = place(s, best.x, best.z, yaw, 8); set(kidG.gain, k.v * .5); if (kidP.pan) set(kidP.pan, k.pan); kid -= dt; if (kid <= 0) { kid = .34; const n = KID[(frame.j = (frame.j || 0) + 1) % KID.length]; if (n !== null) { const f = 440 * Math.pow(2, n / 12); tone('sine', f, f, .8, .3, kidG); tone('sine', f * 4.1, f * 4.1, .2, .05, kidG); } } } else set(kidG.gain, 0);
  const alarm = I.mode === 'chase' ? 1 : p.hidden >= 0 && d < 4 ? .8 : fear * .8; beat -= dt; if (alarm > .2 && beat <= 0) { beat = 1.05 - alarm * .6; for (const q of [0, .16]) tone('sine', 62, 38, .15, .35 + alarm * .5, null, q); }
  if (p.hidden >= 0 && !p.holding) { breathT -= dt; if (breathT <= 0) { breathT = 1.7; hiss('bandpass', 800, 1.2, .7, .07, null, 0, 1500, .3); hiss('bandpass', 1300, 1.2, .8, .06, null, .85, 600, .2); } }
  creak -= dt; if (creak <= 0) { creak = 7 + Math.random() * 14; const a = { v: .25 + Math.random() * .3, pan: Math.random() * 1.6 - .8, clear: false }, to = at(a), f = 90 + Math.random() * 120; if (Math.random() < .6) for (let i = 0; i < 6; i++) tone('sawtooth', f + i * 9, f + i * 14, .07, .16, to, i * .07); else tone('sine', 120, 60, .2, .7, to); }
}
return { start, event, frame, setVolume(v) { vol = v; if (out) out.gain.value = v; }, setGentle(g) { gentle = g; }, quiet(q) { if (ac) { if (q) ac.suspend(); else ac.resume(); } } };
})();
