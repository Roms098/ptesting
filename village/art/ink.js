// Small things drawn as inked shapes, large, and brought down to the game's pixels with Codixel (global P).
const INK = '#0c090b';
const css = c => `rgb(${c.map(v => Math.round(v)).join()})`;
const dark = (c, k = .42) => P.mix(c, [22, 16, 34], k), lite = (c, k = .22) => P.mix(c, [255, 236, 196], k);

function canvas(w, h, scale) {
  const c = document.createElement('canvas'); c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d', { willReadFrequently: true }); g.scale(scale, scale); g.lineJoin = g.lineCap = 'round'; return g;
}
function toBuf(g, w, h, colors = 26) {
  const d = g.getImageData(0, 0, g.canvas.width, g.canvas.height), b = new P.Buf(d.width, d.height);
  b.px.set(new Uint32Array(d.data.buffer));
  return P.cleanup(P.quantize(P.resize(b, w, h, { alpha: .42 }), colors).buf, { tol: 14 });
}
// Closed shape; r rounds the corners (0 to 1).
function path(g, p, r = .5) {
  g.beginPath(); const n = p.length, m = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], s = m(b, a, r / 2), e = m(b, c, r / 2);
    i ? g.lineTo(...s) : g.moveTo(...s); g.quadraticCurveTo(...b, ...e);
  }
  g.closePath();
}
// Fill, one shade side, one lit side, folds, then ink.
function part(g, p, c, o = {}) {
  const xs = p.map(q => q[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), w = x1 - x0;
  path(g, p, o.r); g.fillStyle = css(c); g.fill(); g.save(); path(g, p, o.r); g.clip();
  g.fillStyle = css(dark(c, o.sh ?? .34)); g.beginPath(); g.moveTo(x1 + 1, -200); g.lineTo(x1 - w * .3, -200); g.quadraticCurveTo(x1 - w * .42, -30, x1 - w * .26, 200); g.lineTo(x1 + 1, 200); g.fill();
  g.fillStyle = css(lite(c)); g.fillRect(x0 - 1, -200, 1 + w * .2, 400);
  for (const f of o.folds || []) { g.strokeStyle = css(dark(c, .5)); g.lineWidth = .75; g.beginPath(); g.moveTo(f[0], f[1]); g.quadraticCurveTo(f[2], f[3], f[4], f[5]); g.stroke(); }
  if (o.draw) o.draw(g);
  g.restore(); path(g, p, o.r); g.strokeStyle = INK; g.lineWidth = o.lw ?? 1.05; g.stroke();
}
function limb(g, a, b, c, w, col, w2 = w * .8) {
  g.strokeStyle = INK; g.lineWidth = w + 1.9; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...c); g.stroke();
  g.strokeStyle = css(dark(col, .26)); g.lineWidth = w; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...c); g.stroke();
  g.strokeStyle = css(lite(col, .1)); g.lineWidth = w * .5; g.beginPath(); g.moveTo(a[0] - w * .2, a[1]); g.lineTo(b[0] - w * .2, b[1]); g.lineTo(c[0] - w * .2, c[1]); g.stroke();
}
const WOOD = [122, 94, 66], IRON = [150, 152, 156], SKIN = [206, 160, 126];
function stick(g, a, b, w = 1.3, c = WOOD) { g.strokeStyle = INK; g.lineWidth = w + 1.7; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.strokeStyle = css(c); g.lineWidth = w; g.stroke(); }

