// A robot player for tuning. node bot.js <runs> <skill 0 to 1>
const { Game, DT, turn } = require('./sim.js');
function play(seed, skill, keep, level = 0, slow = +process.env.SLOW || 0, max = 400) {
  const g = new Game({ seed, level, keep }), h = g.me; let s = seed * 7919 + 1; const r = () => (s = s * 16807 % 2147483647) / 2147483647, seen = new Set(), log = {}; let hold = 0;
  while (g.state === 'play' && g.t < max) {
    const I = g.in; I.x = I.y = 0; I.block = hold > 0 ? 1 : 0; hold -= DT; const foes = g.foes(h); let e = null, m = 99; for (const q of foes) { const d = Math.hypot(q.x - h.x, q.y - h.y); if (d < m) { m = d; e = q; } }
    if (!e) { I.y = -1; } else {
      const u = Math.atan2(e.x - h.x, e.y - h.y); if (m > 1.7) { I.x = Math.sin(u); I.y = Math.cos(u); }
      for (const q of foes) { const a = q.a; if (!a?.w || a.phase !== 'wind' || a.t < a.wind - .12 || seen.has(a)) continue; const d = Math.hypot(q.x - h.x, q.y - h.y); if (d > (a.r || q.K.reach || 0) + 1.3 && !a.leap) continue; seen.add(a); if (r() < skill) { if (r() < .5) hold = .4; else { const b = Math.atan2(q.x - h.x, q.y - h.y) + 1.9; I.x = Math.sin(b); I.y = Math.cos(b); g.press('dodge'); } } }
      if (hold <= 0 && m < 2.2 && h.breath > 20 && r() < DT * (slow ? 1.5 : 3 + skill * 5)) g.press('attack'); if (g.t % 6 < DT) g.command(process.env.ORDER || 'follow'); if (m < 3 && h.aura > 70 && !h.lit && r() < DT) g.press('aura'); if (m > 4 && h.shafts > 0 && r() < DT * 1.2) g.press('bow'); if (h.hp < h.max * .45 && g.band > 0 && r() < DT * 2) g.press('band'); }
    g.step(); for (const v of g.ev) { log[v.k] = (log[v.k] || 0) + 1; if (v.k === 'clear') { if (v.tell === 'hild' && !g.men.hild) g.join('hild'); if (v.gift) g.give(g.gifts()[0].id); } } g.ev.length = 0;
  }
  return { g, log, won: g.state === 'won' };
}
module.exports = { play };
if (require.main === module) { const n = +process.argv[2] || 20, k = +(process.argv[3] ?? .6); let a = 0, b = 0, t1 = 0, t2 = 0, r1 = 0, r2 = 0; const at = {}; for (let i = 1; i <= n; i++) { const p = play(i, k); t1 += p.g.t; if (!p.won) { at['1.' + p.g.cur] = (at['1.' + p.g.cur] || 0) + 1; continue; } a++; r1 += p.g.rank; const q = play(i + 99, k, p.g.keep(), 1); t2 += q.g.t; if (q.won) { b++; r2 += q.g.rank; } else at['2.' + q.g.cur] = (at['2.' + q.g.cur] || 0) + 1; } console.log(`skill ${k}: wood won ${a}/${n} in ${(t1 / n).toFixed(0)}s, rank ${(r1 / a).toFixed(1)}; town won ${b}/${a} in ${(t2 / a).toFixed(0)}s, rank ${(r2 / b).toFixed(1)}; lost at`, at); }
