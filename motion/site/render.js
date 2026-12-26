const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '../..'), EXT = path.join(ROOT, 'extension'), FPS = 24;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = u.startsWith('/ext/') ? path.join(EXT, u.slice(5)) : path.join(__dirname, u);
  fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream'); r.end(d); }); }).listen(0);
(async () => {
  const args = process.argv.slice(2), b = await chromium.launch(), base = `http://localhost:${srv.address().port}`;
  const open = async n => { const p = await b.newPage({ viewport: { width: 1400, height: 952 }, colorScheme: 'light', timezoneId: 'Asia/Seoul', locale: 'ko-KR' }); p.on('pageerror', e => console.log(n, 'ERR', e.message));
    await p.addInitScript({ path: path.join(__dirname, 'stub.js') }); await p.goto(base + '/scene.html'); if (!n) return p; const i = await p.evaluate(n => start(n), n); await p.setViewportSize({ width: i.size[0], height: i.size[1] }); return { p, ...i }; };
  if (args[0] === '--still') { for (const [k, n] of args[1].split(',').entries()) { const { p } = await open(n); for (const t of args[2].split(',')) { await p.evaluate(t => at(t), +t); await p.screenshot({ path: path.join(args[3] || '.', `still-${n}-${t}.png`) }); } await p.close(); } await b.close(); process.exit(0); }
  const all = await (await open()).evaluate(() => names), list = args.length ? args : all;
  const one = async n => { const { p, dur, size } = await open(n), dir = path.join(ROOT, 'docs/assets', /^[iu]\d$/.test(n) ? 'guide' : 'how');
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-r', FPS, '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, n + '.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
    const N = Math.round(dur * FPS); let first;
    for (let i = 0; i < N; i++) { await p.evaluate(t => at(t), i / FPS); const s = await p.screenshot({ type: 'jpeg', quality: 94 }); if (!i) first = await p.screenshot(); if (!ff.stdin.write(s)) await new Promise(r => ff.stdin.once('drain', r)); }
    ff.stdin.end(); await new Promise(r => ff.on('close', r)); await p.close();
    await new Promise(r => { const w = spawn('ffmpeg', ['-v', 'error', '-y', '-i', '-', '-c:v', 'libwebp', '-quality', '82', path.join(dir, n + '.webp')], { stdio: ['pipe', 'inherit', 'inherit'] }); w.on('close', r); w.stdin.end(first); });
    console.log(n, size.join('x'), dur + 's', Math.round(fs.statSync(path.join(dir, n + '.mp4')).size / 1024) + 'KB'); };
  const q = [...list]; await Promise.all([0, 1, 2, 3].map(async () => { while (q.length) await one(q.shift()); }));
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
