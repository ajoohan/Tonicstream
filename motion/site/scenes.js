// 장면 목록. at(t)를 부르면 그 시각의 화면이 된다. 시작과 끝을 같은 모습으로 두어 반복 재생이 이어진다.
const $s = document.getElementById('stage');
const clamp = x => Math.min(1, Math.max(0, x));
const io = x => (x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const out = x => 1 - (1 - x) ** 4;
const seg = (t, a, b, f = io) => f(clamp((t - a) / (b - a)));
// 여러 지점을 잇는 값: [[시각, 값(들)], …]
function key(t, ks, f = io) {
  if (t <= ks[0][0]) return ks[0].slice(1);
  for (let i = 1; i < ks.length; i++) if (t <= ks[i][0]) { const p = seg(t, ks[i - 1][0], ks[i][0], f); return ks[i].slice(1).map((v, j) => ks[i - 1][j + 1] + (v - ks[i - 1][j + 1]) * p); }
  return ks.at(-1).slice(1);
}
const add = (html, css = '') => { const d = document.createElement('div'); d.innerHTML = html.trim(); const e = d.firstChild; e.style.cssText += css; $s.append(e); return e; };
const box = (x, y, w, h) => `left:${x}px;top:${y}px;width:${w}px;${h ? `height:${h}px;` : ''}`;
const show = (e, o, tf = '') => { e.style.opacity = o; e.style.visibility = o > .004 ? 'visible' : 'hidden'; e.style.transform = tf; };
const img = n => `background-image:url(/img/${n}.jpg)`;
const bg = n => add('<div class="bg"></div>', img(n));
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function video(n, x, y, w, h) {
  const e = add(`<div class="vid"><div class="im" style="${img(n)}"></div><div class="pg"><i></i></div><div class="ring" style="opacity:0"></div><div class="flash" style="opacity:0"></div></div>`, box(x, y, w, h));
  const im = e.children[0], pg = e.children[1].firstChild;
  // 멈춘 그림을 천천히 당기고 옮겨 재생 중인 영상처럼 보이게 (처음과 끝이 같다)
  e.play = (t, dur) => { const p = (1 - Math.cos(t / dur * 2 * Math.PI)) / 2; im.style.transform = `scale(${1.04 + .1 * p}) translate(${-1.6 * p}%,${1.4 * p}%)`; pg.style.width = `${12 + 76 * t / dur}%`; };
  e.ring = o => { e.children[2].style.opacity = o; }; e.flash = o => { e.children[3].style.opacity = o; };
  return e;
}
window.initial = {};
let nk = 0;
// 실제 확장 화면을 배율에 맞춰 띄운다
async function ext(page, x, y, cw, ch, scale, state = {}) {
  const k = 'k' + nk++; window.initial[k] = state;
  const e = add(`<div class="frame"><iframe src="/ext/${page}?k=${k}" style="width:${cw}px;height:${ch}px;transform:scale(${scale})"></iframe></div>`, box(x, y, cw * scale, ch * scale));
  const f = e.firstChild; await new Promise(r => { f.onload = r; }); await sleep(500);
  e.w = f.contentWindow; e.d = f.contentDocument;
  e.find = q => (q[0] === '#' || q[0] === '.' ? e.d.querySelector(q) : [...e.d.querySelectorAll('button')].find(b => b.textContent === q));
  e.pos = (q, fx = .55, fy = .6) => { const r = e.find(q).getBoundingClientRect(); return [x + (r.left + r.width * fx) * scale, y + (r.top + r.height * fy) * scale]; };
  e.press = (q, t, at) => { const b = e.find(q); if (!b) return; b.classList.toggle('hov', t > at - .3 && t < at + .3); b.classList.toggle('press', t > at && t < at + .16); };
  return e;
}
function cursor() {
  const e = add('<div class="cur"><i></i><svg viewBox="0 0 24 24"><path d="M3 2l15.500 10.600-7 1.200-3.900 6.200z" fill="#fff" stroke="#17171c" stroke-width="1.300" stroke-linejoin="round"/></svg></div>');
  e.go = (t, path, clicks = []) => { const [x, y] = key(t, path); e.style.left = x + 'px'; e.style.top = y + 'px';
    const c = clicks.find(c => t >= c && t < c + .5); const p = c == null ? 1 : (t - c) / .5; e.firstChild.style.transform = `scale(${.3 + out(p) * .9})`; e.firstChild.style.opacity = c == null ? 0 : 1 - p;
    e.lastElementChild.style.transform = c != null && p < .3 ? 'scale(.88)' : ''; };
  return e;
}
const recbar = (x, y) => { const e = add('<div class="bar"><span class="d"></span><span>녹화 중</span><b>0:00</b><u>정지 후 저장</u></div>', `left:${x}px;top:${y}px`); e.time = s => { e.children[2].textContent = mmss(s); e.children[0].style.boxShadow = `0 0 0 ${8 * (s % 1)}px rgba(255,90,95,${.5 * (1 - s % 1)})`; }; return e; };
const saved = (n, name, info, x, y, w, ph) => add(`<div class="save"><div class="p" style="height:${ph}px"><i class="b" style="${img(n)}"></i><i style="${img(n)}"></i></div><div class="t"><span class="ok ic i-check"></span><div><b>${name}</b><small>${info}</small></div></div></div>`, box(x, y, w));
const shortState = (n, title, dur, time = 2) => ({ img: n, files: [{ url: 'https://shorts.example.com/video.mp4', size: dur * 71e4, type: 'video/mp4' }], page: { id: 1, title, url: 'https://shorts.example.com/v' },
  videos: [{ id: '1', active: true, visible: true, width: 1080, height: 1920, duration: dur, area: 9e5, playing: true, time, directSrc: 'https://shorts.example.com/v.mp4' }] });
const wide = (n, title, dur) => { const s = shortState(n, title, dur); Object.assign(s.videos[0], { width: 1920, height: 1080 }); return s; };
const HOW = [1400, 952], GUIDE = [1008, 644];
const leave = (e, p, dx = 90) => show(e, 1 - p, `translateX(${dx * p}px) scale(${1 - .04 * p})`);
const pop = (e, p, dx = 0) => show(e, clamp(p * 1.6), `translate(${dx * (1 - p)}px,${50 * (1 - p)}px) scale(${.9 + .1 * p})`);

const SCENES = {
  rec: { size: HOW, dur: 8, async init() {
    bg('latte'); const v = video('latte', 74, 46, 484, 860), p = await ext('popup.html', 650, 70, 380, 472, 1.72, shortState('latte', '라떼 아트 클로즈업', 14));
    const bar = recbar(464, 84), card = saved('latte', '라떼 아트 클로즈업.mp4', '1080×1920 · 0:14 · 저장했습니다', 700, 210, 590, 400), c = cursor(), a = p.pos('처음부터 끝까지 녹화');
    bar.style.transform = 'none'; const bw = bar.offsetWidth;
    return t => { const mid = seg(t, 1.8, 2.5) - seg(t, 5.5, 6.1); v.style.left = 74 + 384 * mid + 'px'; v.play(t, 8); v.ring(seg(t, 2.1, 2.4) - seg(t, 5.4, 5.6));
      const x = 700 - bw / 2; bar.style.left = x + 'px'; show(bar, seg(t, 2.3, 2.6) - seg(t, 5.4, 5.6), `translateY(${-30 * (1 - seg(t, 2.3, 2.7, out))}px)`); bar.time(Math.max(0, (t - 2.5) * 4.9));
      leave(p, seg(t, 1.7, 2.2) - seg(t, 7.6, 8)); p.press('처음부터 끝까지 녹화', t, 1.35); pop(card, seg(t, 5.7, 6.3, out) - seg(t, 7.4, 7.7));
      c.go(t, [[.2, 1180, 860], [1.2, ...a], [2.6, ...a], [4.9, x + bw - 80, 128], [5.6, x + bw - 80, 128], [7, 1180, 860]], [1.35, 5.2]); }; } },
  range: { size: HOW, dur: 8.5, async init() {
    bg('runner'); const v = video('runner', 74, 46, 484, 860), p = await ext('popup.html', 700, 42, 380, 550, 1.6, shortState('runner', '러닝화 신제품 15초', 15, 1));
    const tl = add('<div style="height:64px;border-radius:14px;background:rgba(13,13,16,.72)"><i style="position:absolute;top:0;bottom:0;border-radius:12px;background:rgba(255,90,95,.45);box-shadow:inset 0 0 0 5px #ff5a5f"></i><i style="position:absolute;top:-6px;bottom:-6px;width:5px;border-radius:5px;background:#fff"></i></div>', box(100, 816, 432));
    const card = saved('runner', '러닝화 신제품 15초.mp4', '0:04 ~ 0:09 · 5초만 저장했습니다', 700, 210, 590, 400), c = cursor();
    const a = p.pos('구간 녹화'); p.find('구간 녹화').click(); const I = () => p.d.querySelectorAll('.range input'), f = q => p.pos(q);
    const r1 = I()[0].getBoundingClientRect(), r2 = I()[1].getBoundingClientRect(), g = f('이 구간 녹화'), q = r => [700 + (r.left + 48) * 1.6, 42 + (r.top + 24) * 1.6];
    v.children[1].style.display = 'none';
    return t => { v.play(t, 8.5); const open = t > 1.2; p.d.querySelector('.range').hidden = !open; const go = seg(t, 4.3, 4.8) - seg(t, 8.1, 8.5);
      I()[0].value = t < 1.9 ? '0:01' : t < 2.1 ? '0:' : t < 2.3 ? '0:0' : '0:04'; I()[1].value = t < 2.9 ? '0:15' : t < 3.1 ? '0:' : t < 3.3 ? '0:0' : '0:09';
      I()[0].style.outline = t > 1.7 && t < 2.6 ? '3px solid var(--accent)' : ''; I()[1].style.outline = t > 2.7 && t < 3.6 ? '3px solid var(--accent)' : '';
      const A = t < 1.2 ? 0 : 4 / 15 * seg(t, 1.9, 2.5), B = 1 - 6 / 15 * seg(t, 2.9, 3.5); show(tl, open ? seg(t, 1.2, 1.6) - seg(t, 8, 8.4) : 0); tl.children[0].style.left = A * 100 + '%'; tl.children[0].style.width = (B - A) * 100 + '%';
      tl.children[1].style.left = (4 + 5 * clamp((t - 4.7) / 1.5)) / 15 * 100 + '%'; tl.children[1].style.opacity = t > 4.6 ? 1 : 0; v.ring(t > 4.6 && t < 6.2 ? 1 : 0);
      leave(p, go); p.press('구간 녹화', t, 1.1); p.press('이 구간 녹화', t, 4.0); pop(card, seg(t, 6.2, 6.8, out) - seg(t, 7.9, 8.2));
      c.go(t, [[.1, 1240, 880], [1, ...a], [1.3, ...a], [1.75, ...q(r1)], [2.4, ...q(r1)], [2.75, ...q(r2)], [3.4, ...q(r2)], [3.9, ...g], [4.8, ...g], [6, 1240, 880]], [1.1, 1.75, 2.75, 4.0]); }; } },
  capture: { size: HOW, dur: 8.5, async init() {
    bg('serum'); const v = video('serum', 74, 46, 484, 860), p = await ext('popup.html', 650, 70, 380, 472, 1.72, shortState('serum', '세럼 신제품 티저', 24));
    const shot = saved('serum', '세럼 신제품 티저.png', '장면 한 장 · 원본 크기 그대로', 700, 120, 590, 560), c = cursor(), a = p.pos('장면 캡처'), b = p.pos('콘티 시트');
    const Z = [[50, 50, 100], [50, 12, 210], [48, 45, 230], [10, 88, 260], [92, 8, 240], [50, 78, 220], [50, 30, 160], [14, 40, 300], [55, 62, 300], [80, 80, 200], [50, 5, 320], [50, 55, 130]];
    const grid = add(`<div class="save" style="padding:20px"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">${Z.map(([x, y, z], i) => `<div style="position:relative;height:214px;border-radius:8px;${img('serum')};background-size:${z}%;background-position:${x}% ${y}%"><span style="position:absolute;left:7px;bottom:7px;background:rgba(13,13,16,.75);color:#fff;font-size:16px;font-weight:700;padding:2px 8px;border-radius:6px">0:${String(i * 2 + 1).padStart(2, '0')}</span></div>`).join('')}</div><div class="t" style="padding:20px 4px 0"><span class="ok ic i-check"></span><div><b>콘티 시트.png</b><small>12장면을 한 장으로</small></div></div></div>`, box(690, 62, 610));
    return t => { v.play(t, 8.5); v.flash(t > 1.3 ? .95 * (1 - seg(t, 1.3, 1.75)) : 0); leave(p, seg(t, 1.6, 2) - seg(t, 3.5, 3.9) + seg(t, 5, 5.4) - seg(t, 8.1, 8.5)); p.press('장면 캡처', t, 1.25); p.press('콘티 시트', t, 4.7);
      pop(shot, seg(t, 1.8, 2.4, out) - seg(t, 3.2, 3.5)); show(grid, seg(t, 5.2, 5.5) - seg(t, 7.8, 8.1)); [...grid.firstChild.children].forEach((e, i) => { const q = seg(t, 5.3 + i * .09, 5.7 + i * .09, out); e.style.opacity = q; e.style.transform = `scale(${.8 + .2 * q})`; });
      c.go(t, [[.1, 1240, 890], [1.1, ...a], [2, ...a], [3, 1240, 890], [3.6, 1240, 890], [4.5, ...b], [5.2, ...b], [6.4, 1240, 890]], [1.25, 4.7]); }; } },
  screen: { size: HOW, dur: 9, async init() {
    bg('kitchen'); const v = video('kitchen', 56, 54, 1150, 647), p = await ext('popup.html', 770, 330, 380, 360, 1.55, wide('kitchen', '주방용품 라이브 방송', 3600));
    p.w.scrollTo(0, p.find('.ways').getBoundingClientRect().top - 92); await sleep(100);
    const tc = await ext('tabctl.html', 790, 610, 320, 165, 1.7, { page: { id: 1, title: '주방용품 라이브 방송' }, session: { tabRec: { tabId: 1, startedAt: Date.now() } } });
    const rc = await ext('recorder.html', 640, 40, 460, 560, 1.55, {}), c = cursor(), a = p.pos('탭 녹화 시작'), s = tc.pos('#stop', .7), m = rc.pos('#mic'), g = rc.pos('#start', .75);
    return t => { v.play(t, 9); v.ring(seg(t, 1.9, 2.2) - seg(t, 4.3, 4.5)); leave(p, seg(t, 1.6, 2) - seg(t, 8.6, 9)); p.press('탭 녹화 시작', t, 1.3); p.press('탭 녹화 시작', t, 1.3);
      tc.w.eval('startedAt=null'); tc.find('#timer').textContent = `● ${mmss(Math.max(0, (t - 2) * 6))}`; pop(tc, seg(t, 1.9, 2.4, out) - seg(t, 4.4, 4.7)); tc.press('#stop', t, 4.1);
      pop(rc, seg(t, 4.8, 5.4, out) - seg(t, 8.3, 8.6)); rc.find('#mic').checked = t > 6.3; rc.press('#start', t, 7.6);
      c.go(t, [[.1, 1290, 900], [1.15, ...a], [2.2, ...a], [3.8, ...s], [4.6, ...s], [6.1, ...m], [6.6, ...m], [7.4, ...g], [8.1, ...g], [8.9, 1290, 900]], [1.3, 4.1, 6.3, 7.6]); }; } },
  download: { size: HOW, dur: 9, async init() {
    const st = wide('coast', '해안 도로 드론 영상', 94);
    st.stream = { lists: [{ url: 'a' }], probe: { ok: true, kind: 'HLS', duration: 94, est: 61e6, variants: [{ id: '1', label: '1080p · 5.0Mbps' }, { id: '2', label: '720p · 2.8Mbps' }], audios: [], variant: '1', audio: '' } };
    bg('coast'); const v = video('coast', 56, 54, 1150, 647), p = await ext('popup.html', 720, 120, 380, 500, 1.6, st), c = cursor(); await sleep(400);
    const top = () => p.w.scrollTo(0, 1e4); const place = () => { const h = p.d.querySelector('#files').getBoundingClientRect(); p.w.scrollBy(0, h.top - 92); }; place(); await sleep(60); const a = p.pos('#card-get', .7);
    let last = '';
    return async t => { v.play(t, 9); const pct = Math.round(100 * clamp((t - 1.7) / 3.6)), two = t > 3, pct2 = Math.round(100 * clamp((t - 5.4) / 5));
      const sig = t < 1.6 || t > 8.6 ? 'none' : `${pct} ${two} ${pct2}`;
      if (sig !== last) { last = sig; const job = (id, fileName, n, on, sz) => ({ id, title: fileName, fileName, pageUrl: st.page.url, state: n >= 100 ? 'done' : on ? 'running' : 'queued', total: 100, done: n, bytes: n * sz, size: 100 * sz, seconds: 94, startedAt: Date.now() - n * 90, quality: '1080p' });
        p.w.S.jobs = sig === 'none' ? [] : [job('a', '해안 도로 드론 영상.mp4', pct, true, 61e4), ...(two ? [job('b', '전망대 타임랩스.mp4', pct2, pct >= 100, 34e4)] : [])]; await p.w.renderJobs(); place(); }
      p.press('#card-get', t, 1.4); c.go(t, [[.2, 1290, 900], [1.25, ...a], [2, ...a], [3.2, 1290, 900]], [1.4]); }; } },
  library: { size: HOW, dur: 10, async init() {
    const D = [['라떼 아트 클로즈업', 'latte', '영상 녹화', 5, '카페 캠페인', '훅, 오프닝', '첫 2초 붓는 컷 참고'], ['러닝화 신제품 15초', 'runner', '구간 녹화', 4, '스포츠', '로우 앵글', '속도감'], ['세럼 신제품 티저', 'serum', '장면 캡처', 5, '뷰티', '제품컷', '물방울 연출'], ['해안 도로 드론 영상', 'coast', '스트리밍 다운로드', 4, '여행', '드론', ''], ['주방용품 라이브 방송', 'kitchen', '탭 녹화', 3, '라이브', '진행 톤', ''], ['비빔밥 플레이팅', 'bibimbap', '콘티 시트', 5, '카페 캠페인', '탑뷰', '색 대비'], ['트렌치코트 룩북', 'trench', '영상 녹화', 4, '스포츠', '워킹', '']];
    const small = n => new Promise(r => { const i = new Image(); i.onload = () => { const k = 480 / Math.max(i.width, i.height), c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); r(c.toDataURL('image/jpeg', .85)); }; i.src = `/img/${n}.jpg`; });
    const T0 = Date.UTC(2026, 11, 24, 2, 25), library = []; for (const [i, [title, n, kind, rating, board, tags, memo]] of D.entries()) library.push({ id: 'x' + i, ts: T0 - i * 52e5, title, site: ['shorts', 'reels', 'beauty', 'travel', 'live', 'food', 'style', 'cafe'][i] + '.example.com', pageUrl: 'https://example.com/', filename: `${title}.${/캡처|콘티/.test(kind) ? 'png' : 'mp4'}`, kind, rating, board, tags, memo, thumb: await small(n) });
    bg('serum'); const e = await ext('library.html', 50, 44, 1300, 908, 1, { library }); e.style.borderRadius = '24px 24px 0 0'; const c = cursor(); await sleep(300);
    const chip = n => { const b = [...e.d.querySelectorAll('.chipbtn')].find(b => b.textContent.startsWith(n)).getBoundingClientRect(); return [50 + b.left + b.width * .6, 44 + b.top + b.height * .65]; }, a = chip('카페 캠페인'), z = chip('전체'); let on = false;
    return t => { const w = t > 1.4 && t < 3.6; if (w !== on) { on = w; e.w.eval(`view.board=${w ? '"카페 캠페인"' : 'null'};render()`); } e.w.scrollTo(0, 470 * (seg(t, 4.6, 6.8) - seg(t, 8, 9.8)));
      c.go(t, [[.1, 1200, 780], [1.2, ...a], [2.4, ...a], [3.3, ...z], [3.9, ...z], [5, 1200, 780]], [1.4, 3.6]); }; } },

  i1: { size: GUIDE, dur: 6, async init() { return desk('Tonicstream-Setup.exe', 'Tonicstream 설치', 'Tonicstream 파일을 설치했습니다.', '확장 화면을 열고 폴더 경로를<br>복사해 두었습니다.'); } },
  u1: { size: GUIDE, dur: 6, async init() { return desk('Tonicstream 업데이트', 'Tonicstream 업데이트', '새 버전으로 바꿨습니다.', '브라우저에서 Tonicstream 아이콘을<br>누르고 <b style="display:inline;font-size:inherit">[지금 적용]</b>을 눌러 주세요.'); } },
  i2: { size: GUIDE, dur: 5.5, async init() {
    bg('coast'); const w = browser(64, 62, 880, 520, ''), u = w.querySelector('.url'), h = w.querySelector('.pg2'); h.innerHTML = '<h1>확장</h1><p style="color:#62626e;margin:14px 0 0">설치된 확장이 여기에 보입니다</p>'; const k = add('<div class="key">Enter ↵</div>', 'left:400px;top:330px'); const s = 'edge://extensions';
    return t => { const n = Math.floor(clamp((t - .5) / 1.7) * s.length), done = t > 3; u.innerHTML = `<span>${t > 5.2 ? '' : s.slice(0, n)}</span>${done ? '' : `<s style="opacity:${t % 1 < .55 || (t > .5 && t < 2.2) ? 1 : 0}"></s>`}`; u.classList.toggle('f', !done || t > 5.2); show(h, seg(t, 3, 3.3) - seg(t, 5, 5.3));
      const d = t > 2.75 && t < 2.95 ? 6 : 0; show(k, seg(t, 2.2, 2.5) - seg(t, 3.1, 3.3), `translateY(${d}px)`); }; } },
  i3: { size: GUIDE, dur: 5.5, async init() {
    bg('coast'); const w = browser(64, 62, 880, 520, 'edge://extensions'), h = w.querySelector('.pg2'); h.innerHTML = '<h1>확장</h1>';
    const row = add('<div style="display:flex;align-items:center;justify-content:space-between;padding:0 30px;height:112px;border-radius:18px;background:#f3f3f6;font-size:36px;font-weight:800">개발자 모드<span class="sw"><i></i></span></div>', box(102, 428, 480)), bs = add('<div style="display:flex;gap:14px"><span class="b2">압축 풀린 항목 로드</span><span class="b2">확장 압축</span><span class="b2">업데이트</span></div>', 'left:102px;top:262px'), c = cursor(), sw = row.lastChild;
    return t => { const p = seg(t, 1.7, 1.95) - seg(t, 5.1, 5.4); sw.style.background = p > .5 ? '#d93a40' : '#c3c3cc'; sw.firstChild.style.transform = `translateX(${46 * p}px)`; row.style.boxShadow = `0 0 0 ${5 * (seg(t, .7, 1.1) - seg(t, 3.6, 4))}px #ff5a5f`;
      [...bs.children].forEach((b, i) => { const q = seg(t, 2.1 + i * .12, 2.6 + i * .12, out) - seg(t, 5, 5.3); b.style.opacity = q; b.style.transform = `translateY(${24 * (1 - q)}px)`; }); c.go(t, [[.2, 840, 560], [1.4, 520, 492], [3, 520, 492], [4.6, 840, 560]], [1.65]); }; } },
  i4: { size: GUIDE, dur: 8, async init() {
    bg('coast'); const w = browser(64, 62, 880, 520, 'edge://extensions'), h = w.querySelector('.pg2'); h.innerHTML = '<h1>확장</h1><p style="margin:26px 0 0;display:flex;gap:14px"><span class="b2">압축 풀린 항목 로드</span><span class="b2">확장 압축</span></p>';
    const d = add('<div class="dlg"><div class="h">폴더 선택</div><div style="padding:20px 24px 24px"><div class="url" style="height:58px;border-radius:10px;display:flex;align-items:center;padding:0 18px;font-size:25px;font-weight:600;background:#f3f3f6;box-shadow:0 0 0 3px #ff5a5f"></div><div style="margin:14px 0"><div class="fold ic i-folder">문서</div><div class="fold ic i-folder" id="tf">Tonicstream</div></div><div style="text-align:right"><span class="b2 r">폴더 선택</span></div></div></div>', box(190, 120, 628)), k = add('<div style="display:flex;gap:16px"><span class="key">Ctrl</span><span class="key">V</span></div>', 'left:396px;top:470px');
    const card = add('<div style="display:flex;align-items:center;gap:22px;padding:24px 28px;border-radius:18px;background:#f3f3f6"><img src="/ext/icons/icon128.png" style="width:84px"><div style="flex:1"><b style="font-size:33px;font-weight:800;letter-spacing:-.035em">Tonicstream</b><br><span style="font-size:23px;color:#62626e">보고 있는 영상을 MP4로 저장</span></div><span class="sw" style="background:#d93a40"><i style="transform:translateX(46px)"></i></span></div>', box(102, 366, 804)), c = cursor(), u = d.querySelector('.url'), tf = d.querySelector('#tf');
    return t => { show(d, seg(t, 1.5, 1.8) - seg(t, 5, 5.25), `scale(${.94 + .06 * seg(t, 1.5, 1.9, out)})`); u.textContent = t > 2.9 ? 'C:\\Users\\…\\Tonicstream' : ''; tf.classList.toggle('on', t > 3.2); const dn = t > 2.8 && t < 3.05 ? 6 : 0; show(k, seg(t, 2.1, 2.4) - seg(t, 3.4, 3.7), `translateY(${dn}px)`); pop(card, seg(t, 5.3, 5.9, out) - seg(t, 7.6, 7.9));
      c.go(t, [[.1, 860, 560], [1, 260, 296], [1.8, 260, 296], [4.3, 730, 497], [5.2, 730, 497], [6.4, 860, 560]], [1.25, 4.7]); }; } },
  u2: { size: GUIDE, dur: 6, async init() {
    bg('coast'); const st = shortState('trench', '트렌치코트 룩북', 22); const p = await ext('popup.html', 219, 36, 380, 440, 1.5, { ...st, update: true }), c = cursor(), ok = add('<div class="pill"><span class="ok ic i-check"></span>새 버전으로 켜졌습니다</div>', 'left:318px;top:452px'); await sleep(200); const a = p.pos('지금 적용'), u = p.d.querySelector('#update');
    return t => { const gone = t > 1.9 && t < 5.7; u.hidden = gone; show(p, t < 1.6 ? 1 : t < 2.2 ? 1 - seg(t, 1.6, 1.75) + seg(t, 1.95, 2.2) : t < 5.5 ? 1 : 1 - seg(t, 5.5, 5.7) + seg(t, 5.75, 6)); p.press('지금 적용', t, 1.35); pop(ok, seg(t, 2.3, 2.9, out) - seg(t, 5.2, 5.5)); c.go(t, [[.1, 880, 590], [1.2, ...a], [2, ...a], [3.4, 880, 590]], [1.35]); }; } },
};
function browser(x, y, w, h, url) { return add(`<div class="bw"><div class="top"><span class="dots"><i></i><i></i><i></i></span><span class="url">${url}</span></div><div class="pg2"></div></div>`, box(x, y, w, h)); }
function desk(label, title, head, body) {
  add('<div class="wall"></div>', img('coast')); add('<div class="task"><i></i><i></i><i></i><i></i></div>');
  const i = add(`<div class="icn"><img src="/ext/icons/icon128.png" alt="">${label}</div>`, 'left:46px;top:190px;width:250px'), d = add(`<div class="dlg"><div class="h">${title}</div><div class="c"><span class="ok ic i-check"></span><div><b>${head}</b>${body}</div></div><div class="f"><span class="b2 r">확인</span></div></div>`, box(352, 146, 612)), c = cursor();
  return t => { i.style.background = t > 1.1 && t < 5.6 ? 'rgba(255,255,255,.22)' : ''; i.style.outline = t > 1.1 && t < 5.6 ? '14px solid rgba(255,255,255,.22)' : ''; i.style.borderRadius = '6px'; const p = seg(t, 1.9, 2.4, out) - seg(t, 5.3, 5.6); show(d, clamp(p * 1.4), `scale(${.92 + .08 * p})`); c.go(t, [[.1, 560, 500], [1.1, 178, 280], [2.6, 178, 280], [4.2, 890, 440], [5.2, 890, 440], [6, 560, 500]], [1.2, 1.5, 4.8]); };
}
window.start = async n => { const s = SCENES[n]; [document.body.style.width, document.body.style.height] = [$s.style.width, $s.style.height] = s.size.map(v => v + 'px'); await document.fonts.ready; window.at = await s.init(); await window.at(0); await document.fonts.ready; await sleep(200); return { dur: s.dur, size: s.size }; };
window.names = Object.keys(SCENES);
