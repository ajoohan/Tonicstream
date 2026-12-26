// 화면 녹화 창: 모니터 전체·프로그램 창·탭을 골라 녹화하고 MP4로 저장한다.
// 브라우저는 화면 선택(getDisplayMedia)을 사용자가 이 창에서 직접 클릭했을 때만 허용하므로
// 팝업이 아닌 별도 창에서 진행한다. 녹화가 이 창 안에서 이뤄지므로 창을 닫으면 녹화가 취소된다.

const $ = s => document.querySelector(s);
const say = t => { $('#msg').textContent = t || ''; };
const show = id => ['idle', 'counting', 'recording', 'done'].forEach(s => { $(`#${s}`).hidden = s !== id; });
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pad = n => String(n).padStart(2, '0');

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=avc1,opus',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm',
];

let rec = null; // { recorder, streams, audioCtx, startedAt, timer }
let myWindowId;
// 화면 선택 창은 이 창 안에 그려진다. 고를 때는 크게, 녹화 중·저장 후에는 작게 둔다.
const BIG = { width: 720, height: 800 }, SMALL = { width: 420, height: 340 };
const resize = size => { if (myWindowId != null) chrome.windows.update(myWindowId, { state: 'normal', ...size }).catch(() => {}); };
chrome.windows.getCurrent().then(w => { myWindowId = w.id; if (w.width < BIG.width || w.height < BIG.height) resize(BIG); });

function fileName(d = new Date()) {
  return `화면 녹화 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function surfaceLabel(track) {
  const s = track.getSettings().displaySurface;
  return { monitor: '모니터 전체를 녹화하고 있습니다.', window: '프로그램 창을 녹화하고 있습니다.', browser: '브라우저 탭을 녹화하고 있습니다.' }[s] || '';
}

// 화면 소리와 마이크를 하나의 오디오 트랙으로 합친다.
function mixAudio(tracks) {
  if (tracks.length <= 1) return { tracks, audioCtx: null };
  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();
  for (const t of tracks) audioCtx.createMediaStreamSource(new MediaStream([t])).connect(dest);
  return { tracks: dest.stream.getAudioTracks(), audioCtx };
}

let starting = false;
async function start() {
  if (starting || rec) return; // 버튼을 연달아 눌러도 녹화는 하나만
  starting = true;
  $('#start').disabled = true;
  try { await begin(); } finally { starting = false; $('#start').disabled = false; }
}
async function begin() {
  say('');
  // 화면 선택 창이 잘리지 않게, 창이 작아져 있으면 먼저 키운다
  if (myWindowId != null) {
    const w = await chrome.windows.get(myWindowId).catch(() => null);
    if (w && (w.state !== 'normal' || w.width < BIG.width || w.height < BIG.height)) { resize(BIG); await new Promise(r => setTimeout(r, 200)); }
  }
  const q = qualityOf(await getNaming());
  let display, mic;
  try {
    display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 30 }, width: { max: q.w }, height: { max: q.h } },
      audio: true,
      systemAudio: 'include',
      selfBrowserSurface: 'exclude', // 이 녹화 창 자체는 목록에서 제외
      surfaceSwitching: 'include',
      monitorTypeSurfaces: 'include',
    });
  } catch (e) {
    if (e.name !== 'NotAllowedError') say(`화면을 선택하지 못했습니다: ${e.message}`);
    return;
  }
  if ($('#mic').checked) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      say('마이크를 쓸 수 없어 마이크 없이 녹화합니다. (주소창 왼쪽의 권한 설정을 확인해 주세요)');
    }
  }

  const [video] = display.getVideoTracks();
  // 시크릿 창에서 시작했는지는 녹화를 시작할 때 정해 둔다 (끝날 때 읽으면 그 사이 값이 바뀔 수 있다)
  const incognito = !!(await chrome.storage.session.get('screenRecIncognito')).screenRecIncognito;
  // 3초 카운트다운 (그 사이 공유를 끊으면 취소)
  if ($('#countdown').checked) {
    show('counting');
    for (let n = 3; n > 0 && video.readyState === 'live'; n--) {
      $('#count').textContent = n;
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  // 세는 동안이나 마이크 권한을 묻는 동안 공유가 끝났으면 시작하지 않는다. 여기부터 녹화 시작까지는 기다리는 곳이 없어야 한다.
  if (video.readyState !== 'live') {
    [display, mic].forEach(s => s?.getTracks().forEach(t => t.stop()));
    show('idle');
    say('화면 공유가 끝나 녹화를 시작하지 않았습니다.');
    return;
  }
  let audio, audioCtx, stream, mimeType, recorder;
  const chunks = [];
  try {
    ({ tracks: audio, audioCtx } = mixAudio([...display.getAudioTracks(), ...(mic?.getAudioTracks() || [])]));
    stream = new MediaStream([video, ...audio]);
    mimeType = MIME_CANDIDATES.find(t => MediaRecorder.isTypeSupported(t)) || '';
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: q.bits });
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    recorder.start(1000);
  } catch (e) {
    // 준비 도중 실패하면 화면 공유와 마이크를 풀고 처음 화면으로 돌아간다
    [display, mic].forEach(s => s?.getTracks().forEach(t => t.stop()));
    audioCtx?.close();
    show('idle');
    say(`녹화를 시작하지 못했습니다: ${e.message}`);
    return;
  }
  const name = fileName();
  const thumbP = grabThumb(display);
  recorder.onstop = () => finish(chunks, recorder.mimeType || mimeType || 'video/webm', name, thumbP, incognito);
  recorder.onerror = () => recorder.state !== 'inactive' && recorder.stop();
  // 브라우저의 "공유 중지"를 누르거나 녹화하던 창이 닫히면 자동 저장
  video.addEventListener('ended', stop);

  const startedAt = Date.now();
  // 일시정지한 시간은 녹화 시간에서 뺀다
  const elapsed = () => (Date.now() - startedAt - rec.pausedMs - (rec.pausedAt ? Date.now() - rec.pausedAt : 0)) / 1000;
  rec = {
    recorder, audioCtx, startedAt, pausedMs: 0, pausedAt: 0, streams: [display, mic].filter(Boolean),
    timer: setInterval(() => { $('#timer').textContent = `${rec.pausedAt ? '❚❚' : '●'} ${fmtTime(elapsed())}`; }, 500),
  };
  $('#pause').textContent = '일시정지';
  $('#timer').textContent = '● 0:00';
  $('#what').textContent = surfaceLabel(video);
  show('recording');
  document.title = '● 녹화 중 - Tonicstream';
  await chrome.storage.session.set({ screenRec: { startedAt, windowId: myWindowId } });
  chrome.action.setBadgeBackgroundColor({ color: '#e5484d' });
  chrome.action.setBadgeText({ text: 'REC' });
  // 녹화 화면에 이 창이 가리지 않도록 내려 둔다
  if (video.getSettings().displaySurface === 'monitor' && myWindowId != null) {
    chrome.windows.update(myWindowId, { state: 'minimized' }).catch(() => {});
  } else {
    resize(SMALL);
  }
}

function stop() {
  if (rec && rec.recorder.state !== 'inactive') rec.recorder.stop(); // 일시정지 상태에서도 저장
}

// 팝업 등 다른 화면이 같은 녹화 시간을 보여줄 수 있게 일시정지 정보를 함께 남긴다
const shareState = () => chrome.storage.session.set({ screenRec: { startedAt: rec.startedAt, windowId: myWindowId, pausedMs: rec.pausedMs, pausedAt: rec.pausedAt } });

function togglePause() {
  if (!rec) return;
  if (rec.recorder.state === 'recording') {
    rec.recorder.pause(); rec.pausedAt = Date.now();
    $('#pause').textContent = '이어서 녹화';
    shareState();
  } else if (rec.recorder.state === 'paused') {
    rec.recorder.resume(); rec.pausedMs += Date.now() - rec.pausedAt; rec.pausedAt = 0;
    $('#pause').textContent = '일시정지';
    shareState();
  }
}

// 웹캠을 항상 위에 뜨는 작은 창(PIP)으로 띄운다. 모니터 전체를 녹화하면 화면에 보이는 그대로 함께 찍힌다.
let camStream = null, camBusy = false;
const stopCam = () => { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $('#camv').srcObject = null; $('#cam').textContent = '웹캠 창 띄우기'; };
async function toggleCam() {
  if (camBusy) return; // 연달아 눌러도 카메라를 한 번만 켠다
  camBusy = true;
  const v = $('#camv');
  try {
    if (document.pictureInPictureElement) { await document.exitPictureInPicture().catch(() => {}); return; }
    // 1) 카메라 켜기 (이미 켜 둔 것이 있으면 그대로 쓴다)
    if (!camStream) {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } });
      } catch (e) {
        say(e.name === 'NotAllowedError' ? '웹캠 사용이 허용되지 않았습니다. 주소창 왼쪽의 권한 설정을 확인해 주세요.'
          : e.name === 'NotFoundError' ? '연결된 웹캠을 찾지 못했습니다.' : `웹캠을 켜지 못했습니다: ${e.message}`);
        return;
      }
      v.srcObject = camStream;
      await v.play().catch(() => {});
    }
    // 2) 작은 창으로 띄우기. 권한 창에서 시간이 걸리면 브라우저가 "방금 누른 것"으로 쳐 주지 않아 거절할 수 있다.
    //    그때는 카메라를 켜 둔 채로 한 번 더 누르게 한다.
    try {
      await v.requestPictureInPicture();
      $('#cam').textContent = '웹캠 창 닫기';
      say('');
    } catch (e) {
      $('#cam').textContent = '웹캠 창 띄우기 (한 번 더)';
      say('웹캠은 준비됐습니다. 버튼을 한 번 더 누르면 창이 뜹니다.');
    }
  } finally {
    camBusy = false;
  }
}
$('#camv').addEventListener('leavepictureinpicture', stopCam);
addEventListener('pagehide', stopCam);

function cleanup() {
  if (!rec) return;
  clearInterval(rec.timer);
  rec.streams.forEach(s => s.getTracks().forEach(t => t.stop()));
  rec.audioCtx?.close();
  rec = null;
  document.title = 'Tonicstream 화면 녹화';
  chrome.storage.session.remove('screenRec'); // 배지는 배경이 저장소 변화를 보고 맞춘다 (공지 N 등)
}

// 보관함 미리보기용: 녹화 화면의 한 장면을 작은 그림으로
async function grabThumb(stream) {
  try {
    const v = Object.assign(document.createElement('video'), { muted: true, srcObject: new MediaStream(stream.getVideoTracks()) });
    await v.play();
    await new Promise(r => setTimeout(r, 400));
    const k = Math.min(1, 240 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    v.srcObject = null;
    return c.toDataURL('image/jpeg', 0.6);
  } catch { return ''; }
}

let saving = false;
let unsaved = null; // 저장하지 못한 녹화 { url, name, ext, thumb, incognito }. "다시 저장"할 수 있게 버리지 않고 둔다.
async function finish(chunks, type, name, thumbP, incognito) {
  saving = chunks.length > 0; // 맨 먼저: 저장이 끝날 때까지 창을 닫으면 경고가 나오게
  cleanup();
  if (myWindowId != null) chrome.windows.update(myWindowId, { state: 'normal', focused: true, ...SMALL }).catch(() => {});
  // 이 창을 일반 창에서 다시 쓰는 경우 시크릿 표시가 남아 있지 않게 되돌린다 (다음 녹화가 보관함에서 빠지지 않게)
  chrome.storage.session.set({ screenRecIncognito: false });
  if (!chunks.length) { show('idle'); say('녹화된 내용이 없습니다.'); return; }
  // 미리보기는 화면이 한 번도 그려지지 않으면(최소화한 창 등) 끝내 나오지 않을 수 있어 잠깐만 기다린다
  const thumb = Promise.race([thumbP, new Promise(r => setTimeout(() => r(''), 1500))]);
  await saveRecording({ url: URL.createObjectURL(new Blob(chunks, { type })), name, ext: type.includes('mp4') ? 'mp4' : 'webm', thumb, incognito });
}

async function saveRecording(r) {
  saving = true;
  unsaved = r;
  // 긴 녹화는 파일을 쓰는 데 시간이 걸린다. 다 쓸 때까지 창을 닫지 못하게 한다 (닫으면 임시 파일이 사라져 저장이 끊긴다)
  $('#saved').textContent = '저장 중입니다… 창을 닫지 마세요.';
  $('#mark').className = 'mark ic i-down';
  $('#resave').hidden = true;
  $('#again').disabled = $('#close').disabled = true;
  show('done');
  let why = '';
  try {
    // 이름에 이미 날짜가 있으므로 저장 폴더 설정만 적용
    const filename = await buildName(r.name, '', r.ext, { plain: true });
    const downloadId = await safeDownload(r.url, filename);
    const logged = r.thumb.then(thumb => chrome.runtime.sendMessage({ type: 'log-save', entry: { kind: '화면 녹화', title: r.name, pageUrl: '', filename, downloadId, thumb, incognito: r.incognito } })).catch(() => {});
    const d = await waitDownload(downloadId);
    await logged; // 보관함에 적기 전에 창을 닫으면 기록이 빠지므로, 다 적은 뒤에 끝났다고 알린다
    if (d?.state === 'complete') unsaved = null;
    else why = d?.error === 'FILE_NO_SPACE' ? '저장 공간이 부족합니다. 공간을 비운 뒤 ' : '';
  } catch (e) { why = `${e.message} `; }
  if (unsaved) {
    $('#saved').textContent = `저장하지 못했습니다. ${why}[다시 저장]을 눌러 주세요. 이 창을 닫으면 녹화한 내용이 사라집니다.`;
  } else {
    $('#saved').textContent = `저장했습니다: ${r.name}.${r.ext}`;
    URL.revokeObjectURL(r.url); // 저장이 끝났으니 녹화 데이터를 메모리에서 놓아 준다 ("다시 녹화"를 반복해도 쌓이지 않게)
  }
  $('#mark').className = `mark ic i-${unsaved ? 'warn' : 'check'}`;
  $('#resave').hidden = !unsaved;
  $('#again').classList.toggle('primary', !unsaved);
  saving = false;
  $('#again').disabled = $('#close').disabled = false;
}

async function waitDownload(id) {
  for (;;) {
    const [d] = await chrome.downloads.search({ id });
    if (!d || d.state !== 'in_progress') return d;
    await new Promise(r => setTimeout(r, 300));
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (_sender.tab) return; // 팝업·배경이 보낸 것만 (웹페이지 속 스크립트는 거절)
  if (msg.type === 'screenrec-stop') { const was = !!rec; stop(); sendResponse({ ok: true, recording: was }); }
  // [지금 적용]이 확장을 다시 켜기 전에 묻는다. 다시 켜면 이 창이 경고 없이 닫힌다.
  if (msg.type === 'screenrec-busy') sendResponse({ busy: !!(rec || starting || saving), unsaved: !!unsaved });
});

// 녹화 도중 창을 닫으면 상태 표시만 정리 (녹화 내용은 저장되지 않음)
addEventListener('pagehide', () => { if (rec) cleanup(); });
addEventListener('beforeunload', e => { if (rec || saving || unsaved) e.preventDefault(); });

$('#start').onclick = start;
$('#stop').onclick = stop;
$('#pause').onclick = togglePause;
$('#cam').onclick = toggleCam;
$('#resave').onclick = () => { if (unsaved && !saving) saveRecording(unsaved); };
$('#again').onclick = () => {
  if (unsaved) {
    if (!confirm('저장하지 못한 녹화가 있습니다. 버리고 다시 녹화할까요?')) return;
    URL.revokeObjectURL(unsaved.url); unsaved = null;
  }
  resize(BIG); show('idle'); say('');
};
$('#close').onclick = () => window.close();
