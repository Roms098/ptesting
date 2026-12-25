// Sample only: two simple tents over the packed game. node samples/tent-simple.js out.png [width height] [plain|monster]
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const [,, out = 'tent.png', w = 844, h = 390, kind = 'plain'] = process.argv, dist = path.join(__dirname, '../dist'), mon = kind === 'monster';
const RUG = `'<ellipse cx="776" cy="694" rx="280" ry="38" fill="#2c5560" opacity=".85"/>' + pool(776, 664, 420, 90, 'fire', .85)`;
const plain = `() => { const body = 'M776 92Q650 226 424 258Q404 470 330 650Q440 668 560 650H992Q1110 668 1222 650Q1148 470 1128 258Q902 226 776 92Z', door = 'M776 150Q650 330 560 652H992Q902 330 776 150Z';
    return pool(776, 400, 560, 380, 'fire', .4) + F(body, '#8c2348') + F('M776 92Q650 226 424 258Q404 470 330 650Q400 660 450 659Q500 420 776 92Z', '#5f1636') + F('M776 92Q902 226 1128 258Q1148 470 1222 650Q1152 660 1102 659Q1052 420 776 92Z', '#5f1636')
      + [[470, 400, 24], [500, 556, 18], [1082, 400, 24], [1052, 556, 18]].map(([x, y, r]) => F('M' + Array.from({ length: 10 }, (_, i) => { const k = i % 2 ? r * .45 : r, a = -Math.PI / 2 + i * Math.PI / 5; return (x + Math.cos(a) * k).toFixed(1) + ' ' + (y + Math.sin(a) * k).toFixed(1); }).join('L') + 'Z', '#ffc83a')).join('')
      + l(body, '#12050c', 11) + F(door, 'url(#h-fire)') + pool(776, 560, 210, 120, 'paper', .9) + l('M560 652Q650 330 776 150Q902 330 992 652', '#12050c', 26) + l('M560 652Q650 330 776 150Q902 330 992 652', '#ffd23f', 13) + ${RUG}; }`;
const monster = `() => { const body = 'M776 78C610 78 520 190 476 350C446 460 400 560 336 640Q372 676 410 648Q448 684 488 652Q526 684 562 652H990Q1026 684 1064 652Q1104 684 1142 648Q1180 676 1216 640C1152 560 1106 460 1076 350C1032 190 942 78 776 78Z', mouth = 'M556 654C548 440 612 330 776 330C940 330 1004 440 996 654Z';
    const eye = (x, r, k) => '<g class="eye">' + dot(x, 222, r + 7, '#12050c') + dot(x, 222, r, '#fff6dc') + dot(x + k, 230, r * .46, '#12050c') + dot(x + k - 7, 220, r * .15, '#fff') + '</g>';
    const tooth = (x, y, w, t) => F('M' + (x - w) + ' ' + y + 'L' + x + ' ' + (y + t) + 'L' + (x + w) + ' ' + y + 'Z', '#fff6dc') + l('M' + (x - w) + ' ' + y + 'L' + x + ' ' + (y + t) + 'L' + (x + w) + ' ' + y, '#12050c', 6);
    return pool(776, 400, 580, 400, 'fire', .4) + F(body, '#4b45c0') + F('M776 78C610 78 520 190 476 350C446 460 400 560 336 640Q372 676 410 648Q440 676 466 662C540 470 560 210 776 78Z', '#35309a') + F('M1064 652Q1104 684 1142 648Q1180 676 1216 640C1152 560 1106 460 1076 350C1100 480 1090 570 1064 652Z', '#35309a')
      + '<g transform="translate(498 498) rotate(-12)">' + F('M-38 -34H38V36H-38Z', '#ff8a3a') + l('M-38 -34H38V36H-38Z', '#fff0c8', 4).replace('<path', '<path stroke-dasharray="10 8"') + '</g>'
      + l(body, '#12050c', 11) + F(mouth, 'url(#h-fire)') + pool(776, 560, 230, 130, 'paper', .9)
      + tooth(652, 382, 27, 56) + tooth(712, 340, 32, 48) + tooth(840, 340, 32, 48) + tooth(900, 382, 27, 56) + l('M556 654C548 440 612 330 776 330C940 330 1004 440 996 654', '#12050c', 15)
      + eye(690, 50, 10) + eye(862, 58, -8) + l('M626 158Q680 128 736 160', '#12050c', 13) + l('M808 150Q872 112 934 150', '#12050c', 13) + ${RUG}; }`;
(async () => {
  let js = fs.readFileSync(path.join(dist, 'home.js'), 'utf8'); const sub = (a, b) => { if (!js.includes(a)) throw Error(a); js = js.replace(a, () => b); };
  const i = js.indexOf('  const tent = () =>'), j = js.indexOf('  const star = ', i); js = js.slice(0, i) + '  const tent = ' + (mon ? monster : plain) + ';\n' + js.slice(j);
  const a = js.indexOf("art: () => F('M622 640Q622"), b0 = js.indexOf("'go-album': {", a); js = js.slice(0, a) + `art: () => ''${mon ? '' : ', imgs: [[590, 440, 206], [764, 452, 200]]'} },\n    ` + js.slice(b0);
  sub("name: [778, 412, 112, 290]", mon ? 'name: [776, 520, 158, 370]' : 'name: [776, 392, 122, 270]');
  sub("bulbs([[[424, 262], [776, 96], [1130, 262]]])", 'bulbs([])'); // the lights stay on the wall
  if (mon) sub("M776 40L788 72L822 74L796 94L806 128L776 108L746 128L756 94L730 74L764 72Z", "M776 4L791 42L832 45L800 70L811 110L776 87L741 110L752 70L720 45L761 42Z");
  else sub("$('#go-set img').src =", "document.querySelectorAll('#go-play img').forEach((e, i) => { e.src = Art.creature(['crumb', 'peeper'][i]); }); $('#go-set img').src =");
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2 }); p.on('pageerror', e => console.log('ERR', e.message));
  await p.route('**/home.js', r => r.fulfill({ body: js, contentType: 'text/javascript' })); await p.goto('file://' + dist + '/index.html'); await p.waitForTimeout(2300); await p.evaluate(() => document.querySelectorAll('dialog').forEach(d => d.close())); await p.waitForTimeout(300); await p.screenshot({ path: out }); await b.close();
})();
