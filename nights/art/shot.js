// node shot.js <page.html> <out folder>: opens a page and saves every picture in window.out. Needs Codixel (github.com/mankidev/codixel).
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const [page0, out] = process.argv.slice(2), core = path.join(process.env.CODIXEL || process.env.HOME + '/.claude/skills/codixel', 'core/pixel.js');
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; try { const b = fs.readFileSync(u === '/codixel/pixel.js' ? core : [__dirname, path.join(__dirname, 'forest'), path.join(__dirname, '..'), path.join(__dirname, '../../village/art'), path.join(__dirname, '../../village')].map(d => path.join(d, path.basename(u))).find(fs.existsSync)); r.setHeader('content-type', u.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(b); } catch { r.statusCode = 404; r.end(); } });
srv.listen(0, async () => {
  const b = await chromium.launch(), p = await b.newPage(); p.on('pageerror', e => { console.log('ERROR', e.message, e.stack); process.exit(1); }); p.on('console', m => console.log(m.text())); p.setDefaultTimeout(180000);
  await p.goto(`http://localhost:${srv.address().port}/${page0}`); await p.waitForFunction(() => window.out); fs.mkdirSync(out, { recursive: true });
  for (const [k, v] of Object.entries(await p.evaluate(() => window.out))) fs.writeFileSync(path.join(out, k + (v.startsWith('data:image/gif') ? '.gif' : v.startsWith('data:x') ? '.json' : '.png')), Buffer.from(v.split(',')[1], 'base64'));
  await b.close(); srv.close();
});
