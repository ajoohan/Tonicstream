// 소개 영상(motion/promo, motion/promo-mobile) 뽑기: 확장 화면을 새로 찍어 넣고, 장면마다 프레임을 찍어 MP4로 잇는다.
const { chromium } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '../..'), EXT = path.join(ROOT, 'extension'), FPS = 30;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); let m;
  const send = (d, t) => { r.setHeader('content-type', t); r.end(d); };
  // 한 장면만 담은 페이지: 바탕(index.html)에 장면 파일의 내용을 바로 넣는다
  if ((m = u.match(/^\/p\/([\w-]+)\/scene\/(\w+)$/))) {
    const dir = path.join(ROOT, 'motion', m[1]), html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    const comp = fs.readFileSync(path.join(dir, 'compositions', m[2] + '.html'), 'utf8').match(/<template>([\s\S]*)<\/template>/)[1].replace(/#root\b/g, '#croot').replace(/id="root"/g, 'id="croot"');
    return send(html.replace('<head>', `<head><base href="/p/${m[1]}/"><script>window.__timelines={}</script>`).replace(/(\s*<div id="\w+" data-composition-id="\w+" data-composition-src[^\n]*)+/, () => comp), TYPES['.html']);
  }
  const f = u.startsWith('/ext/') ? path.join(EXT, u.slice(5)) : u.startsWith('/p/') ? path.join(ROOT, 'motion', u.slice(3)) : path.join(__dirname, u);
  fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } send(d, TYPES[path.extname(f)] || 'application/octet-stream'); }); }).listen(0);
(async () => {
  const b = await chromium.launch(), base = `http://localhost:${srv.address().port}`;
  // 1) 확장 화면 새로 찍기 (사용법 장면의 상태를 그대로 빌려 쓴다)
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'light', timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  await p.addInitScript({ path: path.join(__dirname, 'stub.js') });
  const put = (f, buf) => { for (const d of ['promo', 'promo-mobile']) fs.writeFileSync(path.join(ROOT, 'motion', d, 'assets', f), buf); };
  await p.goto(base + '/scene.html');
  await p.evaluate(async () => { document.body.style.cssText = 'width:1400px;height:1000px'; $s.style.cssText = 'width:1400px;height:1000px'; window.A = await ext('popup.html', 0, 0, 380, 412, 1, shortState('trench', '트렌치코트 룩북', 42)); });
  put('popup-top.png', await p.screenshot({ clip: { x: 0, y: 0, width: 380, height: 412 } }));
  const r = await p.evaluate(async () => { A.style.display = 'none'; const e = await ext('popup.html', 0, 0, 380, 700, 1, shortState('runner', '러닝화 신제품', 42)); e.find('구간 녹화').click(); const i = e.d.querySelectorAll('.range input'); i[0].value = '0:10'; i[1].value = '0:25'; const c = e.d.querySelector('.video').getBoundingClientRect(), t = e.d.querySelector('.cta').getBoundingClientRect(); return { x: c.left + 1, y: t.top - 10, width: c.width - 2, height: c.bottom - t.top + 9 }; });
  put('card-range.png', await p.screenshot({ clip: r }));
  await p.evaluate(async () => { $s.innerHTML = ''; await SCENES.library.init(); const f = document.querySelector('.frame'); $s.replaceChildren(f); f.style.cssText = 'left:0;top:0;width:1200px;height:900px;border-radius:0'; f.firstChild.style.width = '1200px'; });
  await p.waitForTimeout(400); put('library.png', await p.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 780 } })); await p.close();
  // 2) 장면별로 나눠 찍기
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promo-')), q = [];
  for (const [d, w, h, W, H] of [['promo', 1920, 1080, 1280, 720], ['promo-mobile', 1080, 1350, 720, 900]]) {
    const idx = fs.readFileSync(path.join(ROOT, 'motion', d, 'index.html'), 'utf8'); fs.mkdirSync(path.join(tmp, d));
    for (const m of idx.matchAll(/data-composition-id="(\w+)" data-composition-src="[^"]*" data-start="([\d.]+)" data-duration="([\d.]+)"/g)) q.push({ d, w, h, W, H, n: m[1], from: +m[2], dur: +m[3] });
  }
  const sizes = [...new Map(q.map(s => [s.d, s])).values()];
  await Promise.all([0, 1, 2, 3].map(async () => { let s; while ((s = q.shift())) {
    const p = await b.newPage({ viewport: { width: s.w, height: s.h } }); p.on('pageerror', e => console.log(s.d, s.n, 'ERR', e.message));
    await p.goto(`${base}/p/${s.d}/scene/${s.n}`); await p.evaluate(() => document.fonts.ready);
    for (let i = 0, N = Math.round(s.dur * FPS); i < N; i++) { const t = i / FPS; await p.evaluate(([n, t, g]) => { __timelines.main.seek(g, false); __timelines[n].seek(t, false); }, [s.n, t, s.from + t]);
      await p.screenshot({ type: 'jpeg', quality: 94, path: path.join(tmp, s.d, String(Math.round(s.from * FPS) + i).padStart(4, '0') + '.jpg') }); }
    await p.close(); } }));
  await b.close();
  for (const s of sizes) { const seq = path.join(tmp, s.d, '%04d.jpg'), out = path.join(ROOT, 'docs/assets', s.d);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-r', FPS, '-i', seq, '-vf', `scale=${s.W}:${s.H}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out + '.mp4']);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(tmp, s.d, '0075.jpg'), '-vf', `scale=${s.W}:${s.H}:flags=lanczos`, '-q:v', '3', out + '-poster.jpg']); console.log(s.d, Math.round(fs.statSync(out + '.mp4').size / 1024) + 'KB'); }
  fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
