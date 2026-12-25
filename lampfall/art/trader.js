// Pym, the trader: a round old person in a patchwork cloak, sat on a crate with a pack as big as they are. Faces right. Origin = the ground under the crate.
const { P } = require('./giants.js'), { part, flat, buf, INK } = require('./delver.js'), cap = P.cap, ell = P.ell;
const plum = P.hueRamp(7, { hue: 318, sat: .32, light: [.12, .56], shift: 35 }), teal = P.hueRamp(6, { hue: 172, sat: .36, light: [.16, .56], shift: 25 }), skin = P.hueRamp(6, { hue: 20, sat: .42, light: [.3, .72], shift: 10 }), wool = P.hueRamp(6, { hue: 40, sat: .12, light: [.4, .93], shift: 20 }), hide = P.hueRamp(7, { hue: 26, sat: .44, light: [.1, .54], shift: 30 }), tin = P.hueRamp(6, { hue: 205, sat: .12, light: [.22, .8], shift: 20 });
function trader(q) {
  const b = buf(), y = q.breathe;
  // The pack, its bedroll, a pan and a mug
  part(b, [cap(-12, -6, -12, -19, 6.6, 6)], hide); part(b, [cap(-17, -27, -7, -27, 2.8, 2.8)], teal); b.line(-14, -24, -14, -4, hide[1]); b.line(-9, -24, -9, -4, hide[1]); part(b, [cap(-15, -10, -10, -10, 3, 3)], hide.slice(1));
  part(b, [ell(-20, -15, 3, 3.4)], tin); b.line(-20, -20, -20, -23, tin[1]);
  // Crate
  for (let i = 0; i < 3; i++) flat(b, [[-6, -8 + i * 3], [8, -8 + i * 3], [8, -5.4 + i * 3], [-6, -5.4 + i * 3]], hide.slice(1), x => .75 - (x + 6) * .02);
  // Legs, then the cloak in patches
  part(b, [cap(4, -8, 9, -6, 2.4, 2), cap(9, -6, 9.6, -2, 2, 1.7)], hide.slice(0, 5)); part(b, [cap(9.4, -1.4, 12, -1.2, 1.4, 1.3)], hide);
  part(b, [cap(0, -9, 1, -17 + y, 7, 5), cap(-3, -7, 5, -7, 3.4, 3)], plum, { after: s => { for (const [x, v, c] of [[-4, -11, teal[3]], [3, -8, hide[4]], [-1, -16, teal[2]]]) { s.rect(x, v, x + 4, v + 3, c); s.pset(x - 1, v, wool[4]); s.pset(x + 4, v + 2, wool[4]); } } });
  // Head: hood, face, small round glasses, a great white beard
  const hx = 3, hy = -23 + y; part(b, [ell(hx, hy, 5.6, 5.4), cap(hx - 3, hy - 3, hx - 7, hy - 6, 3, .8)], plum);
  part(b, [ell(hx + 2, hy + .6, 3.4, 3.6)], skin, { ambient: .7 }); part(b, [cap(hx + 2.4, hy + 3.4, hx + 2.6, hy + 8, 3.2, 1.4)], wool, { ambient: .7 });
  b.pset(hx + 6, hy + 1, skin[4]); b.pset(hx + 5, hy + 1, skin[4]);
  for (const x of [hx + 1, hx + 4]) { b.rect(x, hy - 1, x + 2, hy + 1, q.blink ? skin[2] : '#ffe9a8'); b.pset(x - 1, hy, INK); b.pset(x + 2, hy, INK); } b.pset(hx + 1, hy - 2, wool[4]); b.pset(hx + 4, hy - 2, wool[4]);
  // Hands round a warm cup
  part(b, [cap(1, -15 + y, 7, -12, 2.4, 1.8)], plum); part(b, [ell(9, -12, 1.8, 1.7)], tin); b.pset(8, -11, skin[4]); b.pset(7, -12, skin[4]);
  return b;
}
module.exports = { frames: [{ breathe: 0 }, { breathe: 1 }, { breathe: 1, blink: 1 }].map(trader) };
