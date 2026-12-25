// Hero portraits: the same painted figure that walks the world, cropped to head and shoulders.
(function () {
  'use strict';
  const BACK = { you: ['#5a1a22', '#150a10'], 5: ['#b9832c', '#24140a'], 3: ['#54429a', '#120d22'], 2: ['#2f6274', '#0a141b'], 1: ['#4a525e', '#0f1116'] };
  window.portrait = function (h, w = 180, hh = 240, dead) {
    const you = h.cls === 'you', kind = you ? 'you' : h.cls, id = Crowd.KIT[kind][0], k = 4, p = Sprites.index(id, 'idle', 0, false, k), pal = Sprites.colours(you ? {} : Crowd.wear(kind, h.look | 0)), c = document.createElement('canvas'), n = 168, m = Math.round(n * hh / w), x0 = 77 * k - n / 2 | 0, y0 = 49 * k - m * .5 | 0; c.width = n; c.height = m; c.style.imageRendering = 'pixelated';
    const g = c.getContext('2d'), b = BACK[you ? 'you' : h.stars > 4 ? 5 : h.stars > 2 ? 3 : h.stars > 1 ? 2 : 1], v = g.createRadialGradient(n * .4, m * .35, 4, n * .5, m * .5, m * .75); v.addColorStop(0, b[0]); v.addColorStop(1, b[1]); g.fillStyle = v; g.fillRect(0, 0, n, m);
    const d = g.getImageData(0, 0, n, m); for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) { const Y = y + y0, X = x + x0, q = Y < 0 || X < 0 || Y >= p.h || X >= p.w ? 0 : p.data[Y * p.w + X], o = (y * n + x) * 4; if (q) for (let j = 0; j < 3; j++) d.data[o + j] = pal[q * 4 + j]; if (dead) { const l = (d.data[o] + d.data[o + 1] + d.data[o + 2]) / 3 * .5; d.data[o] = d.data[o + 1] = d.data[o + 2] = l; } } g.putImageData(d, 0, 0); return c;
  };
})();
