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
