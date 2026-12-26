// 확장 화면(/ext/…)을 보통 페이지로 띄우기 위한 가짜 chrome. 장면이 넣어 준 상태(window.S)만 돌려준다.
if (location.pathname.startsWith('/ext/')) {
  const S = window.S = { videos: [], files: [], stream: null, jobs: [], library: [], local: {}, session: {}, update: false, img: '', ...(parent.initial?.[new URLSearchParams(location.search).get('k')] || {}) };
  const ev = { addListener() {} };
  const area = k => ({ get: async () => ({ ...S[k], ...(k === 'local' ? { library: S.library } : {}) }), set: async o => Object.assign(S[k], o), remove: async () => {} });
  const page = S.page || { id: 1, title: '영상', url: 'https://example.com/' };
  const thumb = async () => { const b = await (await fetch(`/img/${S.img}.jpg`)).blob(); return new Promise(r => { const f = new FileReader(); f.onload = () => r({ thumb: f.result }); f.readAsDataURL(b); }); };
  window.chrome = {
    runtime: { id: 'x', getURL: p => '/ext/' + p, getManifest: () => ({ version: '0.16.10' }), onMessage: ev, getContexts: async () => [], reload() {},
      sendMessage: async m => { const a = { getMedia: S.files, 'tabrec-status': null, 'get-stream': { any: !!S.stream, lists: S.stream?.lists || [], jobs: S.jobs, fetching: [], unsaved: [] },
        'hls-probe': S.stream?.probe, 'news-get': { items: [] } }; return m.type in a ? a[m.type] : { ok: true }; } },
    tabs: { query: async () => [page], get: async () => page, create() {}, sendMessage: async (_t, m) => (m.type === 'list' ? { videos: S.videos } : m.type === 'thumb' ? thumb() : { ok: true, urls: [] }) },
    scripting: { executeScript: async () => [{ frameId: 0, documentId: 'd' }] },
    storage: { local: area('local'), session: area('session'), onChanged: ev },
    downloads: { search: async () => [], onCreated: ev, onChanged: ev },
    management: { getSelf: async () => ({ installType: S.update ? 'development' : 'normal' }) },
    windows: { getCurrent: async () => ({ id: 1, width: 900, height: 900 }), update: async () => {}, get: async () => null },
  };
  addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style');
    st.textContent = 'html{overflow:hidden;scrollbar-width:none}*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent}.hov{background:var(--btn-hover)!important}.primary.hov{background:var(--fill-hover)!important}.press{transform:scale(.95)}';
    document.head.append(st);
  });
}
