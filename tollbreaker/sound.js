// Synthesised: bells, thumps and a drum loop that gains layers as Resonance fills. No audio files.
const Sound = (() => {
  let a, out, noise, on = true;
  const start = () => { try { if (!a) { a = new (window.AudioContext || window.webkitAudioContext)(); out = a.createGain(); out.gain.value = 0.5; const k = a.createDynamicsCompressor(); out.connect(k); k.connect(a.destination); noise = a.createBuffer(1, a.sampleRate, a.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } if (a.state === 'suspended') a.resume().catch(() => {}); } catch (e) { a = null; } };
  const tone = (f, to, len, vol, type = 'sine') => { const t = a.currentTime, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g); g.connect(out); o.start(t); o.stop(t + len); };
  const hiss = (f, to, len, vol) => { const t = a.currentTime, n = a.createBufferSource(), b = a.createBiquadFilter(), g = a.createGain(); n.buffer = noise; b.type = 'bandpass'; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); n.connect(b); b.connect(g); g.connect(out); n.start(t); n.stop(t + len); };
  const bell = (f, len, vol) => { for (const [m, v] of [[0.5, 0.5], [1, 1], [1.19, 0.5], [2, 0.4], [2.74, 0.25]]) tone(f * m, f * m * 0.998, len / (0.6 + m * 0.4), vol * v); };
  const NOTE = [0, 3, 5, 7, 10];
  function play(s) {
    if (!a || !on) return;
    for (const e of s.events) {
      if (e.e === 'beat') { if (s.cine || s.phase === 'ko') continue; const n = e.n, r = s.p.voice ? 100 : s.p.res; tone(120, 42, 0.16, n % 2 ? 0.2 : 0.36); if (r > 25) hiss(7000, 5000, 0.05, 0.12); if (r > 55) tone([55, 55, 65.4, 49][(n >> 2) % 4], 48, 0.4, 0.13, 'sawtooth'); if (r > 85) bell(220 * Math.pow(2, NOTE[(n * 3) % 5] / 12), 0.4, 0.06); }
      else if (e.e === 'hit') { hiss(e.big ? 700 : 1500, 200, e.big ? 0.25 : 0.08, e.big ? 0.7 : 0.35); if (e.big) tone(150, 34, 0.35, 0.7); bell(e.beat ? 660 : 330 * Math.pow(2, NOTE[s.combo % 5] / 12), e.big ? 1.3 : 0.45, e.big ? 0.22 : 0.1); }
      else if (e.e === 'swing') hiss(900, 2600, 0.09, e.big ? 0.22 : 0.1);
      else if (e.e === 'vanish') { hiss(5000, 700, 0.12, 0.4); tone(1400, 200, 0.1, 0.12, 'square'); }
      else if (e.e === 'dash' || e.e === 'fly') hiss(500, 3000, 0.18, 0.22);
      else if (e.e === 'gather') tone(110, 520, 1.1, 0.13, 'sawtooth');
      else if (e.e === 'bolt') { tone(900, 260, 0.13, 0.16, 'triangle'); hiss(3000, 900, 0.08, 0.15); }
      else if (e.e === 'beam') { hiss(300, 1400, 0.9, 0.7); tone(82, 55, 0.95, 0.4, 'sawtooth'); bell(165, 1.8, 0.25); }
      else if (e.e === 'awaken') { tone(48, e.stage === 2 ? 420 : 240, 1.8, 0.28, 'sawtooth'); hiss(150, 4200, 1.8, 0.3); }
      else if (e.e === 'burst' || e.e === 'toll') { bell(e.stage === 1 ? 110 : 73, 3.4, 0.55); hiss(200, 5000, 0.8, 0.6); tone(60, 26, 1.2, 0.7); }
      else if (e.e === 'clash') { hiss(250, 3000, 1.4, 0.6); tone(70, 140, 3, 0.3, 'sawtooth'); }
      else if (e.e === 'shove') { tone(180, 90, 0.12, 0.3, 'square'); }
      else if (e.e === 'clashend') { bell(82, 2.8, 0.5); hiss(3000, 200, 0.8, 0.7); }
      else if (e.e === 'raise') tone(70, 300, 0.8, 0.25, 'sawtooth');
      else if (e.e === 'rage') { bell(82, 2.6, 0.5); hiss(4000, 300, 0.7, 0.5); }
      else if (e.e === 'ko') { bell(98, 3, 0.5); tone(110, 26, 0.8, 0.7); }
      else if (e.e === 'fight') bell(440, 1.1, 0.25);
      else if (e.e === 'block') bell(520, 0.2, 0.12);
      else if (e.e === 'ping') bell(1240, 0.18, 0.05);
      else if (e.e === 'escape') hiss(5000, 700, 0.12, 0.35);
      else if (e.e === 'full') bell(880, 0.9, 0.12);
      else if (e.e === 'break') { bell(98, 2.4, 0.4); hiss(3000, 400, 0.6, 0.6); }
      else if (e.e === 'slam' || e.e === 'wall') { tone(90, 28, 0.4, 0.7); hiss(400, 120, 0.3, 0.5); }
      else if (e.e === 'hurt') { tone(200, 60, 0.18, 0.4, 'square'); }
      else if (e.e === 'hum') tone(140, 175, 0.35, 0.09, 'triangle');
    }
  }
  return { start, play, toggle: () => (on = !on) };
})();
