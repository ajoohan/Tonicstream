// 레퍼런스 보관함: 저장 기록을 보드로 묶고, 별점·메모·태그를 달고, CSV나 HTML로 내보낸다.
// 기록은 이 브라우저의 chrome.storage.local('library')에만 있다.
const $ = s => document.querySelector(s);
const say = t => { $('#msg').textContent = t || ''; };
let items = [];
const view = { board: null, kind: '', minRating: 0, sort: 'new' }; // board: null 전체, '' 미분류, 그 밖은 보드 이름

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

const pad = n => String(n).padStart(2, '0');
const fmtDate = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const boardOf = it => it.board || '';
const ratingOf = it => it.rating || 0;
const boards = () => [...new Set(items.map(boardOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));

// 저장 도중 새 기록이 추가돼도 서로 덮어쓰지 않도록, 고치는 일은 모두 배경(background)의 한 줄 대기열에서 처리한다
// change: 바꿀 값, null이면 그 기록 삭제. (전체 삭제는 clearAll로 따로 보낸다)
const update = (id, change) => chrome.runtime.sendMessage({ type: 'library-update', id, change });
// 메모·태그는 화면에 이미 적혀 있으므로 저장 뒤 목록을 다시 그리지 않는다.
// (다시 그리면 막 누르려던 버튼이 사라져 클릭이 먹지 않는다)
let quietUntil = 0, pendingRender = false;
const edit = (id, change) => { quietUntil = Date.now() + 1500; return update(id, change); };

async function showFile(it) {
  const [d] = it.downloadId != null ? await chrome.downloads.search({ id: it.downloadId }) : [];
  // 다운로드 기록을 지운 뒤에는 같은 번호가 다른 파일에 쓰일 수 있으므로, 시작 시각이 이 기록과 맞는지도 본다
  const same = d && d.byExtensionId === chrome.runtime.id && Math.abs(Date.parse(d.startTime) - it.ts) < 10 * 60_000;
  if (same && d.exists) { say(''); return chrome.downloads.show(d.id); }
  say(`파일을 찾지 못했습니다. 옮기거나 지웠을 수 있습니다: ${it.filename}`);
}

function stars(it) {
  const box = el('div', { className: 'stars', role: 'group', ariaLabel: '별점' });
  for (let n = 1; n <= 5; n++) {
    box.append(el('button', { type: 'button', className: n <= ratingOf(it) ? 'on' : '', textContent: '★', title: `별점 ${n}점`,
      ariaLabel: `별점 ${n}점`, onclick: () => update(it.id, { rating: ratingOf(it) === n ? 0 : n }) })); // 같은 별을 다시 누르면 지움
  }
  return box;
}

// 게시물 정보(계정·게시일·조회수·좋아요·캡션·해시태그) 한 줄 요약
const fmtNum = n => (n >= 1e8 ? `${(n / 1e8).toFixed(1)}억` : n >= 1e4 ? `${(n / 1e4).toFixed(1)}만` : n.toLocaleString('ko-KR'));
const fmtPub = s => { const d = new Date(s); return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
function metaLine(m) {
  if (!m) return '';
  return [m.author, m.published && `게시 ${fmtPub(m.published)}`, m.views && `조회 ${fmtNum(m.views)}`, m.likes && `좋아요 ${fmtNum(m.likes)}`].filter(Boolean).join(' · ');
}
const metaText = m => (m ? [m.author, m.caption, (m.hashtags || []).map(h => '#' + h).join(' ')].join(' ') : '');

function card(it) {
  const okThumb = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(it.thumb || '');
  const thumb = el('div', { className: 'stage thumb', textContent: okThumb ? '' : '미리보기 없음' });
  if (okThumb) {
    // 그림은 비율에 상관없이 잘리지 않게 넣고, 남는 자리는 같은 그림을 흐리게 깔아 채운다 (popup.css의 .stage)
    thumb.style.setProperty('--t', `url("${it.thumb}")`);
    thumb.classList.add('has');
  }
  thumb.append(el('span', { className: 'live', textContent: it.kind }));
  const board = el('input', { type: 'text', value: boardOf(it), placeholder: '보드 (예: 가을 캠페인)', onchange: e => edit(it.id, { board: e.target.value.trim() }) });
  board.setAttribute('list', 'boards');
  const tags = el('input', { type: 'text', value: it.tags, placeholder: '태그 (쉼표로 구분)', onchange: e => edit(it.id, { tags: e.target.value.trim() }) });
  const memo = el('input', { type: 'text', value: it.memo, placeholder: '메모', onchange: e => edit(it.id, { memo: e.target.value.trim() }) });
  const acts = el('div', { className: 'acts' },
    el('button', { className: 'ic i-folder', textContent: '파일 위치 열기', onclick: () => showFile(it) }));
  if (it.pageUrl) acts.append(el('button', { textContent: '원본 페이지', onclick: () => chrome.tabs.create({ url: it.pageUrl }) }));
  acts.append(el('button', { className: 'del', textContent: '기록 삭제', onclick: () => update(it.id, null) }));
  return el('div', { className: 'item' }, thumb,
    el('div', { className: 'body' },
      el('div', { className: 'title', textContent: it.title || it.filename, title: it.filename }),
      el('div', { className: 'sub' }, `${fmtDate(it.ts)}${it.site ? ' · ' + it.site : ''}`),
      el('div', { className: 'file', textContent: it.filename, title: '저장된 파일 이름' }),
      ...(it.meta ? [el('div', { className: 'post' },
        el('div', { className: 'pline', textContent: metaLine(it.meta) }),
        ...(it.meta.caption ? [el('div', { className: 'cap', textContent: it.meta.caption, title: it.meta.caption })] : []),
        ...(it.meta.hashtags?.length ? [el('div', { className: 'hash', textContent: it.meta.hashtags.map(h => '#' + h).join(' ') })] : []))] : []),
      stars(it), el('div', { className: 'fields' }, board, tags, memo), acts));
}

// 지금 화면에 보이는 기록(보드·종류·별점·검색어로 거른 것). 내보내기도 이 목록을 쓴다.
function shown() {
  const q = $('#q').value.trim().toLowerCase();
  const list = items.filter(it =>
    (view.board === null || boardOf(it) === view.board) &&
    (!view.kind || it.kind === view.kind) &&
    ratingOf(it) >= view.minRating &&
    (!q || [it.title, it.site, it.tags, it.memo, it.kind, it.filename, boardOf(it), metaText(it.meta)].join(' ').toLowerCase().includes(q)));
  return view.sort === 'rating' ? [...list].sort((a, b) => ratingOf(b) - ratingOf(a) || b.ts - a.ts) : list;
}

function renderFilters() {
  const bs = boards();
  const none = items.filter(it => !boardOf(it)).length;
  // 고른 보드가 없어졌으면(이름 변경·삭제, 미분류가 0개가 됨) 전체 보기로 돌아간다
  if ((view.board && !bs.includes(view.board)) || (view.board === '' && !(bs.length && none))) view.board = null;
  const chip = (label, value, n) => el('button', { type: 'button', className: 'chipbtn' + (view.board === value ? ' on' : ''),
    textContent: `${label} ${n}`, onclick: () => { view.board = value; render(); } });
  $('#boardbar').replaceChildren(chip('전체', null, items.length),
    ...bs.map(b => chip(b, b, items.filter(it => boardOf(it) === b).length)),
    ...(bs.length && none ? [chip('미분류', '', none)] : []));
  $('#boards').replaceChildren(...bs.map(b => el('option', { value: b })));
  const kinds = [...new Set(items.map(it => it.kind).filter(Boolean))];
  if (view.kind && !kinds.includes(view.kind)) view.kind = '';
  $('#f-kind').replaceChildren(el('option', { value: '', textContent: '모든 저장 방법' }), ...kinds.map(k => el('option', { value: k, textContent: k })));
  $('#f-kind').value = view.kind;
}

function render() {
  renderFilters();
  const list = shown();
  $('#count').textContent = list.length === items.length ? `${items.length}개` : `${items.length}개 중 ${list.length}개`;
  $('#list').replaceChildren(...(list.length ? list.map(card)
    : [el('p', { className: `empty ic i-${items.length ? 'search' : 'lib'}`, textContent: items.length ? '조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. 영상을 저장하면 여기에 쌓입니다.' })]));
}

const stamp = () => fmtDate(Date.now()).slice(0, 10);
function saveFile(text, type, name) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function exportCsv() {
  // =, +, -, @ 로 시작하는 칸은 엑셀이 수식으로 실행할 수 있어서 앞에 '를 붙여 글자로 읽히게 한다
  const cell = v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const rows = [['날짜', '종류', '제목', '사이트', '원본 주소', '파일', '보드', '별점', '태그', '메모', '계정', '게시일', '조회수', '좋아요', '캡션', '해시태그'],
    ...shown().map(it => { const m = it.meta || {}; return [fmtDate(it.ts), it.kind, it.title, it.site, it.pageUrl, it.filename, boardOf(it), ratingOf(it) || '', it.tags, it.memo,
      m.author, m.published ? fmtPub(m.published) : '', m.views || '', m.likes || '', m.caption, (m.hashtags || []).map(h => '#' + h).join(' ')]; })];
  // 엑셀에서 한글이 깨지지 않도록 맨 앞에 BOM을 붙인다
  saveFile('﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8', `tonicstream-보관함-${stamp()}.csv`);
}

// 팀에 전달하기 좋은 한 장짜리 HTML. 미리보기 그림이 파일 안에 들어 있어 이 파일 하나만 보내면 된다.
function exportHtml() {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const list = shown();
  const title = view.board === null ? '레퍼런스 보관함' : view.board === '' ? '미분류 레퍼런스' : view.board;
  const cards = list.map(it => `
  <article>
    ${/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(it.thumb) ? `<div class="pic" style="--t:url(${it.thumb})">` : '<div class="pic none">미리보기 없음'}<span class="kind">${esc(it.kind)}</span></div>
    <div class="body">
      <h2>${esc(it.title || it.filename)}</h2>
      <p class="meta">${esc(fmtDate(it.ts))}${it.site ? ' · ' + esc(it.site) : ''}${ratingOf(it) ? ` · <span class="stars">${'★'.repeat(ratingOf(it))}</span>` : ''}</p>
      ${boardOf(it) ? `<p class="meta">보드: ${esc(boardOf(it))}</p>` : ''}
      ${metaLine(it.meta) ? `<p class="meta">${esc(metaLine(it.meta))}</p>` : ''}
      ${it.meta?.caption ? `<p class="cap">${esc(it.meta.caption)}</p>` : ''}
      ${it.meta?.hashtags?.length ? `<p class="tags">${it.meta.hashtags.map(h => `<span>#${esc(h)}</span>`).join(' ')}</p>` : ''}
      ${it.tags ? `<p class="tags">${it.tags.split(',').map(t => t.trim()).filter(Boolean).map(t => `<span>#${esc(t)}</span>`).join(' ')}</p>` : ''}
      ${it.memo ? `<p class="memo">${esc(it.memo)}</p>` : ''}
      ${/^https?:\/\//.test(it.pageUrl) ? `<p><a href="${esc(it.pageUrl)}" target="_blank" rel="noopener noreferrer">원본 페이지 열기</a></p>` : ''}
      <p class="file">${esc(it.filename)}</p>
    </div>
  </article>`).join('');
  saveFile(`<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${stamp()}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 56px 28px 80px; font: 15px/1.6 "Pretendard Variable", Pretendard, system-ui, "Malgun Gothic", sans-serif; background: #f3f3f6; color: #17171c; word-break: keep-all; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  main { max-width: 1240px; margin: 0 auto; }
  h1 { font-size: 38px; line-height: 1.2; letter-spacing: -.04em; margin: 0 0 8px; } .lead { color: #62626e; margin: 0 0 32px; }
  .grid { columns: 4 270px; column-gap: 18px; }
  article { break-inside: avoid; margin: 0 0 18px; background: #fff; border-radius: 18px; overflow: hidden; box-shadow: 0 1px 2px rgba(23,23,40,.05), 0 10px 24px -14px rgba(23,23,40,.2); }
  .pic { position: relative; height: 236px; overflow: hidden; background: #1d1d23; isolation: isolate; }
  .pic::before, .pic::after { content: ""; position: absolute; inset: -24px; background: var(--t) center/cover no-repeat; filter: blur(18px) brightness(.62) saturate(1.25); z-index: -2; }
  .pic::after { inset: 0; background-size: contain; filter: none; z-index: -1; }
  .none { display: grid; place-items: center; color: #a4a4b0; font-size: 13px; }
  .kind { position: absolute; left: 10px; top: 10px; padding: 2px 9px; border-radius: 7px; background: rgba(13,13,16,.78); color: #fff; font-size: 12px; font-weight: 700; }
  .body { padding: 14px 16px 16px; }
  h2 { font-size: 17px; line-height: 1.4; letter-spacing: -.02em; margin: 0 0 4px; overflow-wrap: anywhere; } p { margin: 5px 0; }
  .meta, .file { color: #62626e; font-size: 13px; } .file { word-break: break-all; font-size: 12px; }
  .cap { font-size: 13.5px; color: #3a3a44; } .stars { color: #d99400; } .tags span { display: inline-block; background: #f0f0f4; border-radius: 6px; padding: 1px 7px; margin: 0 2px 3px 0; font-size: 12.5px; } .memo { background: #f3f3f6; border-radius: 9px; padding: 8px 11px; }
  a { color: #c42f35; font-weight: 600; }
</style></head><body><main>
<h1>${esc(title)}</h1>
<p class="lead">${list.length}개 · ${stamp()} 기준 · Tonicstream 보관함에서 내보냄</p>
<div class="grid">${cards}
</div>
</main></body></html>`, 'text/html;charset=utf-8', `tonicstream-${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || '보관함'}-${stamp()}.html`);
}

// 버튼을 누르는 도중 다시 그리면 그 버튼이 사라져 클릭이 먹지 않으므로, 누르는 동안은 미룬다
let pressing = false;
addEventListener('pointerdown', () => { pressing = true; }, true);
addEventListener('pointerup', () => setTimeout(() => { pressing = false; flush(); }, 60), true);
addEventListener('pointercancel', () => { pressing = false; }, true);

async function load() {
  items = (await chrome.storage.local.get('library')).library || [];
  // 방금 메모·태그를 고쳤거나 입력 중인 칸이 있으면 미뤘다가 그린다
  if (pressing || Date.now() < quietUntil || document.activeElement?.matches('#list input')) {
    pendingRender = true;
    if (!pressing) renderFilters(); // 보드 버튼과 개수는 입력 칸 밖이라 바로 맞춘다 (누르는 중이면 클릭이 끝난 뒤에)
    if (Date.now() < quietUntil) setTimeout(flush, quietUntil - Date.now() + 50);
    return;
  }
  render();
}
function flush() {
  if (pendingRender && !pressing && Date.now() >= quietUntil && !document.activeElement?.matches('#list input')) { pendingRender = false; render(); }
}
$('#list').addEventListener('focusout', () => setTimeout(flush, 200));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.library) load();
  if (changes.libraryTrimmed?.newValue) showTrimmed(); // 이 화면에서 고치다가 정리된 경우에도 바로 알린다
});
$('#q').oninput = render;
$('#f-kind').onchange = e => { view.kind = e.target.value; render(); };
$('#f-rating').onchange = e => { view.minRating = Number(e.target.value); render(); };
$('#f-sort').onchange = e => { view.sort = e.target.value; render(); };
$('#csv').onclick = exportCsv;
// 백업: 보관함 전체(미리보기 그림 포함)를 파일 하나로. 다른 PC나 새로 설치한 확장으로 옮길 때 쓴다.
$('#backup').onclick = () => {
  saveFile(JSON.stringify({ app: 'tonicstream-library', version: 1, exportedAt: new Date().toISOString(), items }), 'application/json', `tonicstream-보관함-백업-${stamp()}.json`);
  say(`기록 ${items.length}개를 백업 파일로 저장했습니다.`);
};
$('#restore').onclick = () => $('#restore-file').click();
$('#restore-file').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data?.app !== 'tonicstream-library' || !Array.isArray(data.items)) throw new Error('Tonicstream 보관함 백업 파일이 아닙니다.');
    const res = await chrome.runtime.sendMessage({ type: 'library-import', items: data.items });
    say(res?.ok ? `${res.added}개를 가져왔습니다.${data.items.length - res.added ? ` (이미 있는 ${data.items.length - res.added}개는 건너뜀)` : ''}` : `가져오지 못했습니다: ${res?.error || ''}`);
  } catch (err) { say(`가져오지 못했습니다: ${err.message}`); }
};
$('#html').onclick = exportHtml;
$('#clear').onclick = async () => {
  if (items.length && confirm(`기록 ${items.length}개를 모두 지울까요? 영상 파일은 지워지지 않습니다.`)) await chrome.runtime.sendMessage({ type: 'library-update', clearAll: true });
};
load();
// 저장 공간이 모자라 오래된 기록을 덜어 냈으면 한 번 알려 준다
// 이미 보여 줬지만 배경이 아직 빼지 않은 개수는 다시 세지 않는다 (그사이 새로 정리된 것만 알린다)
let trimUnacked = 0;
function showTrimmed() {
  chrome.storage.local.get('libraryTrimmed').then(({ libraryTrimmed: t }) => {
    const n = (t?.removed || 0) - trimUnacked;
    if (n <= 0) return;
    say(`저장 공간이 모자라 보드·별점·메모·태그가 없는 오래된 기록 ${n}개를 정리했습니다. 남겨 둘 기록에는 별점이나 보드를 달아 두세요.`);
    trimUnacked += n;
    // 지우는 일은 배경이 보관함 대기열에서 한다 (보여 준 개수만큼만 뺀다)
    chrome.runtime.sendMessage({ type: 'library-trim-seen', removed: n }).catch(() => {}).finally(() => { trimUnacked -= n; showTrimmed(); }); // 그사이 새로 정리된 것이 있으면 이어서 알린다
  }).catch(() => {});
}
showTrimmed();
