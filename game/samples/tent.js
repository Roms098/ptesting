// Sample only: a richer tent for the home screen, drawn over the packed game. node samples/tent.js out.png [width height] [team]
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const [,, out = 'tent.png', w = 844, h = 390, who = ''] = process.argv, dist = path.join(__dirname, '../dist');
const tent = `() => {
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], q = (a, c, b, t) => mix(mix(a, c, t), mix(c, b, t), t), P = p => p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    const COL = ['#2f6f70', '#8a3560', '#523488', '#b0762c', '#35508c', '#9a3440', '#2b5a68', '#6a3f96'];
    const star = (x, y, r) => 'M' + Array.from({ length: 10 }, (_, i) => { const k = i % 2 ? r * .45 : r, a = -Math.PI / 2 + i * Math.PI / 5; return (x + Math.cos(a) * k).toFixed(1) + ' ' + (y + Math.sin(a) * k).toFixed(1); }).join('L') + 'Z';
    const mark = (n, x, y) => n === 0 ? F(star(x, y, 15), '#ffe9b0', 'opacity=".55"') : n === 1 ? F('M' + (x + 7) + ' ' + (y - 14) + 'a15 15 0 1 0 5 24a12 12 0 1 1-5-24Z', '#ffe9b0', 'opacity=".5"') : n === 2 ? [-14, 0, 14].map((d, i) => dot(x + d, y + (i % 2 ? 9 : -6), 4.5, '#ffe9b0')).join('').replace(/<circle/g, '<circle opacity=".5"') : l('M' + (x - 14) + ' ' + (y + 6) + 'q7-14 14 0t14 0', '#ffe9b0', 4).replace('<path', '<path opacity=".45"');
    // One side of the tent: a sheet between the outer edge and the door, sewn from 3 x 5 pieces.
    const side = d => { const X = x => 776 + (x - 776) * d, top = [776, 92], O = v => { const t = v * 1.0; return t < 1 / 3 ? q([776, 92], [X(620), 226], [X(424), 258], t * 3) : q([X(424), 258], [X(404), 470], [X(330), 646], (t - 1 / 3) * 1.5); }, I = v => q([776, 160], [X(664), 330], [X(612), 646], v), at = (u, v) => mix(I(v), O(v), u); let s = '';
      for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) { const v0 = r / 6, v1 = (r + 1) / 6, u0 = c / 3, u1 = (c + 1) / 3, e = (f, a, b) => Array.from({ length: 7 }, (_, i) => P(f(a + (b - a) * i / 6))), ring = 'M' + [...e(u => at(u, v0), u0, u1), ...e(v => at(u1, v), v0, v1), ...e(u => at(u, v1), u1, u0), ...e(v => at(u0, v), v1, v0)].join('L') + 'Z', k = (r * 3 + c * 5 + (d < 0 ? 3 : 0)) % 8, m = at((u0 + u1) / 2, (v0 + v1) / 2), wide = Math.abs(at(u1, v1)[0] - at(u0, v1)[0]);
        s += F(ring, COL[k]) + (wide > 52 && r > 1 && (r + c) % 2 ? mark((r + c * 2) % 4, m[0], m[1]) : '') + '<path d="' + ring + '" fill="none" stroke="#1a0a12" stroke-width="4" opacity=".55"/><path d="' + ring + '" fill="none" stroke="#f6ecd0" stroke-width="2.4" stroke-dasharray="8 8" opacity=".5"/>'; }
      // folds, the shade of the far side, and the warm edge by the door
      const line = u => 'M' + Array.from({ length: 13 }, (_, i) => P(at(u, i / 12))).join('L');
      s += [.22, .5, .78].map((u, i) => '<path d="' + line(u) + '" fill="none" stroke="#12050c" stroke-width="' + (26 - i * 4) + '" opacity=".17"/><path d="' + line(u + .07) + '" fill="none" stroke="#ffd9a0" stroke-width="6" opacity=".13"/>').join('');
      const band = (a, b, c, o) => F('M' + Array.from({ length: 13 }, (_, i) => P(at(a, i / 12))).join('L') + 'L' + Array.from({ length: 13 }, (_, i) => P(at(b, 1 - i / 12))).join('L') + 'Z', c, 'opacity="' + o + '"'); s += band(.72, 1, '#0c0310', .3) + band(.88, 1, '#0c0310', .3) + band(0, .16, '#ffb04a', .24) + band(0, .07, '#ffd27a', .3);
      s += '<path d="' + line(1) + '" fill="none" stroke="#12050c" stroke-width="9" stroke-linejoin="round"/>';
      // hem lying on the floor
      const a = X(334), b = X(612), n = 7; let hem = 'M' + a + ' 634'; for (let i = 0; i < n; i++) { const x0 = a + (b - a) * i / n, x1 = a + (b - a) * (i + 1) / n; hem += 'Q' + ((x0 + x1) / 2).toFixed(1) + ' ' + (668 + i % 2 * 8) + ' ' + x1.toFixed(1) + ' 640'; } s += F(hem + 'L' + b + ' 624L' + X(338) + ' 624Z', '#d9b87c') + l('M' + X(338) + ' 624L' + b + ' 624', '#12050c', 4) + l('M' + X(338) + ' 624L' + hem.slice(1), '#12050c', 6);
      // the door curtain, tied back
      const cur = 'M776 158Q' + X(700) + ' 300 ' + X(640) + ' 432Q' + X(628) + ' 540 ' + X(650) + ' 650L' + X(560) + ' 650Q' + X(578) + ' 520 ' + X(604) + ' 436Q' + X(664) + ' 290 776 158Z';
      s += F(cur, '#d9483a') + [.25, .5, .75].map(t => l('M776 162Q' + X(664 + 36 * t) + ' ' + (292 + 6 * t) + ' ' + X(606 + 32 * t) + ' 434Q' + X(582 + 44 * t) + ' 530 ' + X(566 + 78 * t) + ' 648', t === .5 ? '#ff8a5a' : '#8f2230', 6)).join('') + l(cur, '#12050c', 5);
      s += F('M' + X(596) + ' 424L' + X(648) + ' 420L' + X(646) + ' 444L' + X(594) + ' 448Z', '#ffd23f') + l('M' + X(596) + ' 424L' + X(648) + ' 420L' + X(646) + ' 444L' + X(594) + ' 448Z', '#12050c', 4) + F('M' + X(600) + ' 438l' + -18 * d + ' 34l' + 14 * d + ' -4l' + 8 * d + ' 12l' + 8 * d + ' -40Z', '#ffd23f') + l('M' + X(600) + ' 438l' + -18 * d + ' 34l' + 14 * d + ' -4l' + 8 * d + ' 12l' + 8 * d + ' -40Z', '#12050c', 3);
      return s; };
    const peg = (x, y, r) => '<g transform="translate(' + x + ' ' + y + ') rotate(' + r + ')">' + F('M-7 -20H7L5 16H-5Z', '#d9b27a') + l('M-7 -20H7L5 16H-5ZM0 -20V16', '#12050c', 3) + l('M-8 -4H8', '#8a8a98', 4) + '</g>';
    const pillow = (x, y, r, w, c, k) => '<g transform="translate(' + x + ' ' + y + ') rotate(' + r + ') scale(' + w / 100 + ')">' + F('M-50 -24Q0 -36 50 -24Q42 0 50 24Q0 36 -50 24Q-42 0 -50 -24Z', c) + F('M-50 24Q0 36 50 24Q46 12 45 4Q0 22 -46 8Q-46 14 -50 24Z', k) + l('M-50 -24Q0 -36 50 -24Q42 0 50 24Q0 36 -50 24Q-42 0 -50 -24Z', '#12050c', 5) + '</g>';
    return l('M452 640L486 214M486 214V150M1096 640L1066 214M1066 214V150', '#12070b', 20)
      + F('M776 150Q640 330 580 646H972Q912 330 776 150Z', 'url(#h-fire)') + F('M776 150Q640 330 580 646H972Q912 330 776 150Z', '#5a0f14', 'opacity=".12"')
      + Array.from({ length: 9 }, (_, i) => l('M776 250L' + (560 + i * 54) + ' 646', '#fff0b0', 9).replace('<path', '<path opacity=".12"')).join('') + pool(776, 300, 150, 130, 'paper', .75) + pool(778, 590, 190, 90, 'paper', .7)
      + pillow(704, 622, -8, 118, '#7a48c0', '#4a2a80') + pillow(850, 624, 7, 122, '#2f8a80', '#1a5550') + pillow(778, 632, 2, 124, '#e0577a', '#9a2f50')
      + F('M596 640H960L1190 740H350Z', 'url(#h-spill)') + '<ellipse cx="776" cy="694" rx="280" ry="38" fill="#2c5560" opacity=".85"/><ellipse cx="776" cy="694" rx="250" ry="31" fill="none" stroke="#ffd88a" stroke-width="5" stroke-dasharray="16 12"/>' + pool(776, 660, 380, 80, 'fire', .7)
      + side(1) + side(-1)
      + l('M776 176V232', '#12050c', 5) + pool(776, 268, 90, 80, 'gold', .9) + F('M752 240H800L808 296H744Z', '#fff3c0') + F('M746 232H806V244H746ZM740 292H812V304H740Z', '#5a3a1c') + l('M752 240L744 296M800 240L808 296M776 240V296', '#5a3a1c', 5)
      + peg(560, 222, 62) + peg(650, 178, 50) + peg(992, 222, -62) + peg(902, 178, -50); }`;
(async () => {
  let js = fs.readFileSync(path.join(dist, 'home.js'), 'utf8'); const i = js.indexOf('  const tent = () =>'), j = js.indexOf('  const star = ', i); js = js.slice(0, i) + '  const tent = ' + tent + ';\n' + js.slice(j);
  const name = "name: [778, 412, 112, 290]"; if (!js.includes(name)) throw Error('name'); js = js.replace(name, 'name: [778, 388, 104, 250]');
  const pk = who.split(',').filter(Boolean);
  if (pk.length) { const a = js.indexOf("art: () => F('M622 640Q622"), b = js.indexOf("'go-album': {", a); js = js.slice(0, a) + `art: () => '', imgs: [[622, 452, 192], [768, 462, 186]] },\n    ` + js.slice(b); js = js.replace("$('#go-set img').src =", `document.querySelectorAll('#go-play img').forEach((e, i) => { e.src = Art.creature(${JSON.stringify(pk)}[i]); }); $('#go-set img').src =`); }
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2 }); p.on('pageerror', e => console.log('ERR', e.message));
  await p.route('**/home.js', r => r.fulfill({ body: js, contentType: 'text/javascript' })); await p.goto('file://' + dist + '/index.html'); await p.waitForTimeout(2300); await p.evaluate(() => document.querySelectorAll('dialog').forEach(d => d.close())); await p.waitForTimeout(300); await p.screenshot({ path: out }); await b.close();
})();
