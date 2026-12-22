// 탭 녹화 조절 창: 녹화 시간과 "정지 후 저장" 버튼을 항상 보이게 띄워 둔다.
// 녹화는 숨겨진 페이지(offscreen)에서 진행되므로 이 창을 닫아도 녹화는 계속된다.
const $ = s => document.querySelector(s);
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let startedAt = null;

async function init() {
  const { tabRec } = await chrome.storage.session.get('tabRec');
  if (!tabRec) return ended();
  startedAt = tabRec.startedAt;
  const tab = await chrome.tabs.get(tabRec.tabId).catch(() => null);
  $('#what').textContent = tab?.title || '';
  tick();
}

function tick() {
  if (startedAt) $('#timer').textContent = `● ${fmt((Date.now() - startedAt) / 1000)}`;
}

// 저장에 실패한 이 녹화가 남아 있는지. 배경이 실패를 알아채고 적어 두는 데 잠깐 걸릴 수 있어 몇 번 확인한다.
async function keptOf(r) {
  for (let i = 0; r && i < 6; i++) {
    const { unsavedRecs = [] } = await chrome.storage.session.get('unsavedRecs');
    const u = unsavedRecs.find(x => x.id === r.unsavedId || (r.downloadId != null && x.downloadId === r.downloadId));
    if (u) return u;
    await new Promise(res => setTimeout(res, 200));
  }
  return null;
}

let over = false;
async function ended() {
  if (over) return;
  over = true;
  startedAt = null;
  document.title = 'Tonicstream';
  const { tabRecResult } = await chrome.storage.session.get('tabRecResult');
  let saved = tabRecResult?.saved !== false;
  // 저장을 시작한 것만으로는 알 수 없다. 파일을 다 쓸 때까지 기다린 뒤 결과를 보여 준다 (이 창을 닫아도 저장은 계속된다).
  if (saved && tabRecResult?.downloadId != null) {
    $('#timer').textContent = '저장 중입니다…';
    $('#timer').style.color = 'var(--fg)';
    $('#stop').hidden = true;
    let d;
    while ((d = (await chrome.downloads.search({ id: tabRecResult.downloadId }).catch(() => []))[0])?.state === 'in_progress') await new Promise(r => setTimeout(r, 300));
    if (d?.state === 'interrupted') { saved = false; $('#timer').style.color = ''; }
  }
  $('#timer').textContent = saved ? '저장했습니다' : '저장하지 못했습니다';
  if (saved) $('#timer').style.color = 'var(--fg)';
  // 배경이 내용을 버리지 않고 두었으면 여기서 바로 다시 저장할 수 있다 (이 창을 닫아도 팝업의 내려받기 목록에 남아 있다)
  const kept = saved ? null : await keptOf(tabRecResult);
  if (kept) {
    $('#hint').textContent = `${kept.reason} 이 창을 닫아도 Tonicstream 아이콘을 눌러 다시 저장할 수 있습니다.`;
    Object.assign($('#stop'), { hidden: false, disabled: false, textContent: '다시 저장', onclick: async () => {
      $('#stop').disabled = true;
      const res = await chrome.runtime.sendMessage({ type: 'unsaved-save', id: kept.id }).catch(() => null);
      if (!res?.ok) { $('#hint').textContent = res?.error || '저장하지 못했습니다.'; $('#stop').disabled = false; return; }
      await chrome.storage.session.set({ tabRecResult: { saved: true, downloadId: res.downloadId, at: Date.now() } });
      over = false; ended();
    } });
    return;
  }
  $('#stop').hidden = true;
  $('#hint').textContent = saved ? '다운로드 폴더를 확인하세요. 이 창은 곧 닫힙니다.' : '녹화된 내용이 없거나 저장 중 문제가 생겼습니다. 다시 녹화해 주세요.';
  setTimeout(() => window.close(), saved ? 2500 : 8000);
}

$('#stop').onclick = async () => {
  $('#stop').disabled = true;
  $('#stop').textContent = '저장 중…';
  await chrome.runtime.sendMessage({ type: 'tabrec-stop' }).catch(() => {});
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.tabRec && !changes.tabRec.newValue) ended();
});
setInterval(tick, 500);
init();
