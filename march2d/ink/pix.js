// The codixel people: pixel sheets made from Blender models, edged with the same ink as the land.
import META from './people/people.js';
const IMG = {}, SHEET = {}, U = 2, S = .93, M = 42 * S, MAP = { red: 'raider' }, name = p => MAP[p.kind] || p.kind; // U: every pixel is made this much bigger first, so all stay the same size
export const loadPix = () => Promise.all(Object.keys(META).map(async n => { const i = new Image(); i.src = `people/${n}.webp`; await i.decode(); IMG[n] = i; }));
export function inkPix(mood) { for (const n in IMG) { const i = IMG[n], a = document.createElement('canvas'), b = document.createElement('canvas'); a.width = b.width = i.width * U; a.height = b.height = i.height * U; const x = a.getContext('2d'), y = b.getContext('2d'); x.imageSmoothingEnabled = y.imageSmoothingEnabled = false; x.drawImage(i, 0, 0, a.width, a.height); x.globalCompositeOperation = 'source-in'; x.fillStyle = `rgb(${mood.ink.join()})`; x.fillRect(0, 0, a.width, a.height); y.globalAlpha = .9; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) y.drawImage(a, dx * U, dy * U); y.globalAlpha = 1; y.drawImage(i, 0, 0, a.width, a.height); SHEET[n] = b; } }
const gait = (p, run) => { const A = META[name(p)].a; return run && A.run ? 'run' : A.walk ? 'walk' : 'run'; };
export const pixSpeed = (p, run) => (p.kind === 'hero' ? 4.2 : run ? 3.7 : 1.5) * M;
export function drawPix(c, p, t, dt) {
  const m = META[name(p)], A = m.a; let k = 'idle', f = 0; if (p.act) { p.at += dt; if (p.at > .72) p.act = null; }
  if (p.act) { k = p.kind === 'hero' ? 'cut1' : 'hit'; f = Math.min(A[k].n - 1, Math.floor(p.at / .72 * A[k].n)); } else if (Math.abs(p.v) > 4) { k = gait(p, p.run > .5); p.far = (p.far || 0) + Math.abs(p.v) * dt / M; f = Math.floor(p.far / A[k].s * A[k].n) % A[k].n; } else if (p.guard && (A.wall || A.block)) k = A.wall ? 'wall' : 'block'; else f = Math.floor(t * 5 + p.seed) % A.idle.n; // steps follow the way that was walked, so no foot slides
  const i = A[k].i + f, x = i % m.cols, y = Math.floor(i / m.cols); c.save(); c.translate(p.x, 373); c.scale(p.d * S, S); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(SHEET[name(p)], x * m.w * U, y * m.h * U, m.w * U, m.h * U, -m.w / 2, -m.foot, m.w, m.h); c.restore();
}
