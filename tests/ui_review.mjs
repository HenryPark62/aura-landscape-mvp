// tests/test_ui_review.py가 호출: 웹 체험판을 headless Chrome으로 열어 시공 전 검토 화면의 역할 권한과 보고서 MD를 확인
// node tests/ui_review.mjs <chrome 경로>   → stdout에 JSON 한 줄
// 임시 Chrome 프로필 위치: 기본은 OS 임시 폴더, CHROME_PROFILE_DIR 환경 변수로 바꿀 수 있음
// 서버 없이 static/만 내보내므로 앱은 브라우저 안 계산(local.js)으로 동작함 (GitHub Pages와 같은 구성)
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, existsSync, readdirSync, statSync, unlinkSync, rmdirSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// _site와 같은 배치: / → static/index.html, /static/* → static/*
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = p === '/' ? join(ROOT, 'static', 'index.html')
    : p.startsWith('/static/') ? join(ROOT, normalize(p)) : null;
  if (!file || !file.startsWith(join(ROOT, 'static')) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

// Windows + Node 24에서 경로에 한글(사용자 폴더 이름 등)이 있으면 fs.rmSync가 프로세스째 죽음(0xC0000409).
// 파일 단위로 직접 지움 (tools/record_tour.mjs의 clearDir과 같은 방식)
function removeTree(p) {
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const q = join(p, e.name);
    e.isDirectory() ? removeTree(q) : unlinkSync(q);
  }
  rmdirSync(p);
}
// Chrome이 막 꺼진 직후에는 파일을 잡고 있을 수 있어 몇 번 다시 시도
async function removeTreeRetry(p, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { if (existsSync(p)) removeTree(p); return; } catch { await sleep(200); }
  }
}

const TMP = process.env.CHROME_PROFILE_DIR || tmpdir();
mkdirSync(TMP, { recursive: true });
// 이전 실행에서 못 지운 임시 프로필(10분 이상 지난 것) 정리
for (const d of readdirSync(TMP)) {
  const p = join(TMP, d);
  try { if (d.startsWith('aura-ui-') && Date.now() - statSync(p).mtimeMs > 600000) removeTree(p); } catch {}
}
const profile = mkdtempSync(join(TMP, 'aura-ui-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900', '--lang=ko-KR',
  // GitHub Actions(ubuntu)에서는 사용자 네임스페이스 제한으로 샌드박스가 뜨지 않음. 로컬 파일만 여는 테스트라 CI에서만 끔
  ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []),
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let ws = null;
function finish(code, out) {
  if (out) process.stdout.write(JSON.stringify(out));
  server.close();
  // 정상 종료(Browser.close)해야 Windows에서 자식 프로세스까지 내려가 임시 프로필을 지울 수 있음
  chrome.once('exit', async () => { await removeTreeRetry(profile); process.exit(code); });
  try { ws ? ws.send(JSON.stringify({ id: 1e6, method: 'Browser.close' })) : chrome.kill(); } catch { chrome.kill(); }
  setTimeout(() => { try { chrome.kill(); } catch {} }, 3000).unref();
  setTimeout(() => process.exit(code), 15000).unref();
}
let stage = 'Chrome 시작';
setTimeout(() => { console.error(`timeout: ${stage}`); finish(1); }, 60000);

// --remote-debugging-port=0 → 실제 포트는 stderr에 나옴
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) resolve(m[1]); });
  chrome.on('exit', () => reject(new Error('chrome exited: ' + buf)));
});
const port = new URL(wsUrl).port;
let target;
for (let i = 0; i < 50 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  if (!target) await sleep(100);
}
ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
async function js(expr, sessionId) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function until(expr, what, sessionId) {
  stage = what;
  for (let i = 0; i < 150; i++) { if (await js(expr, sessionId)) return; await sleep(100); }
  throw new Error('기다리다 시간 초과: ' + what);
}


async function verifyFieldHandoff(click) {
  await send('Page.navigate', { url: url + '?handoff=1#set' });
  await until("document.querySelector('[data-go=\"2\"]:not([disabled])') && document.body.innerText.includes('예시 단지 조경 도면 묶음')", '인계 검증용 도면');
  const loaded = await js(`(async () => {
    const names = ['BASE', 'L-01 식재계획도', 'L-02 시설물계획도'];
    window.__drawings = await Promise.all(names.map(async name => ({
      name, input: new Uint8Array(await (await fetch('static/sample/set/' + encodeURIComponent(name) + '.dxf')).arrayBuffer()),
    })));
    const model = AuraCad.loadSet(__drawings).model;
    window.__target = model.objects.find(o => o.id === 'T61');
    const field = document.querySelector('#file');
    field.click = () => {};
    document.querySelector('[data-act=addfile]').click();
    const selection = new DataTransfer();
    const tree = __target;
    const terrain = { x0:-10, y0:-10, nx:31, ny:21, cell:5, h:Array.from({length:31*21}, (_,i) => Math.min(10,Math.max(0,5*(i%31)-20))/15) };
    const anchors = {
      terrain, mapRoads: [{ pts: [[-6,-50],[-6,130]], width:8, lanes:2, edge:[4,4], walk:[3,3] }],
      objects: [{ type:'pedgate', x:0, y:40 }], walks: [{ pts: [[tree.x-1,tree.y],[tree.x+1,tree.y]], w: 2 }],
    };
    selection.items.add(new File([JSON.stringify(anchors)], '현장앵커.json'));
    field.files = selection.files;
    field.dispatchEvent(new Event('change'));
    return tree.id;
  })()`);
  await until("document.querySelector('.f-anchor')?.innerText.includes('지형 격자')", '현장 앵커 불러오기');
  const project = await js("JSON.parse(localStorage.getItem('aura-field-v1')).project");
  await js(`(() => {
    const { name, doc } = AuraCad.loadSet(__drawings).docs.at(-1);
    const reference = doc.entities.find(e => e.type === 'INSERT' && doc.blocks[e.str(2)]?.xref);
    const lines = doc.lines.slice();
    lines.splice(reference.end * 2, 0, ' 50', '90');
    const field = document.querySelector('#file');
    const selection = new DataTransfer();
    selection.items.add(new File([AuraCad.encode(lines.join('\\r\\n') + '\\r\\n', doc.enc)], name + '.dxf'));
    field.files = selection.files;
    field.dispatchEvent(new Event('change'));
  })()`);
  await until("document.querySelector('.f-msg.warn')?.innerText.includes('회전 90°') && document.querySelector('.f-msg.warn').innerText.includes('외부참조 BASE')", '회전된 외부참조 업로드 안내');
  if (project !== await js("JSON.parse(localStorage.getItem('aura-field-v1')).project")) throw new Error('거부된 업로드가 현재 단지를 바꿨습니다.');
  await click('[data-go="2"]');
  await click('[data-analysis="accessible"]');
  await until("document.querySelector('#analysis-legend').innerText.includes('1/18 이하 0/3곳') && document.querySelector('#walk-entrance').options[1]?.text.includes('1/12 완화 후보')", '지형이 있을 때 1/18 경로와 1/12 완화 후보 구분');
  await click('button[role="tab"][data-tab="review"]');
  const proposal = `[data-clearance="${loaded}"]`;
  await until(`!!document.querySelector('${proposal}')`, '수목 정리 제안');
  const treeCount = () => js("window.AuraSiteReview.result?.solar.trees");
  const analyze = () => js("const trigger=document.querySelector('[data-analyze]');if(trigger)trigger.click();");
  await analyze();
  await until("Number.isFinite(window.AuraSiteReview.result?.solar.trees)", '제안 상태에서 기존 수목 포함');
  const before = await treeCount();
  await click(proposal);
  await until(`window.AuraSiteReview.result?.solar.trees===${before-1}`, '제안을 적용한 뒤 수목 제외');

  await click('[data-role="resident"]');
  await click('[data-go="3"]');
  await until("document.querySelector('[data-dl=asbuilt]').disabled && !document.querySelector('[data-dl=revised]').disabled && document.querySelector('[data-approve]').disabled", '승인 대기 중 준공 잠김');
  await js(`(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return click.call(this);
      window.__dxf = fetch(this.href).then(r => r.arrayBuffer()).then(bytes => ({ name: this.download, input: new Uint8Array(bytes) }));
    };
  })()`);
  await click('[data-dl=revised]');
  await until("!!window.__dxf", '검토용 수정 DXF 내려받기');
  if (!(await js("window.__dxf.then(d => d.name.includes('_수정_'))"))) throw Error('수정 DXF 이름');
  const { targetId } = await send('Target.createTarget', { url:'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten:true });
  await send('Page.navigate', { url:url+'?second-tab=1' }, sessionId);
  await until("document.querySelector('[data-approve]:not(:checked)')", '두 번째 탭에서 승인 대기 기록 열기', sessionId);
  await click('[data-role="lh"]');
  await click('[data-act="approve-all"]');
  await until("document.querySelector('#f-stale-project')", '다른 탭의 최신 기록 안내', sessionId);
  await js("document.querySelector('button[data-go=\"1\"]').click()", sessionId);
  const retained = await js(`AuraProjects.project('${project}').then(p => p.state.changes[0].approved)`);
  if (!retained) throw Error('두 번째 탭에서 단계만 바꾸자 승인 기록이 사라짐');
  await send('Target.closeTarget', { targetId });
  await until("!document.querySelector('[data-dl=asbuilt]').disabled", '승인 뒤 준공 열림');
  await js('delete window.__dxf');
  await click('[data-dl=asbuilt]');
  await until("!!window.__dxf", '승인된 준공 DXF 내려받기');
  const exported = await js(`window.__dxf.then(d => {
    const files = __drawings.map(f => d.name.startsWith(f.name + '_') ? { name: f.name, input: d.input } : f);
    const result = AuraCad.loadSet(files).model;
    return d.name.includes('_준공_') && !result.objects.some(o => o.type === __target.type && o.x === __target.x && o.y === __target.y);
  })`);
  if (!exported) throw Error('승인된 수목 제거를 준공 DXF에서 확인하지 못함');

  await click('[data-go="1"]');
  const approved = await js("JSON.parse(localStorage.getItem('aura-field-v1'))");
  await js(`(() => {
    const field = document.querySelector('#file');
    field.click = () => {};
    document.querySelector('[data-act=addfile]').click();
    const selection = new DataTransfer();
    selection.items.add(new File([__drawings[0].input], 'BASE.dxf'));
    field.files = selection.files;
    field.dispatchEvent(new Event('change'));
  })()`);
  await until("!document.querySelector('#busy')?.classList.contains('on')", '동일 배경도 다시 올리기');
  const appended = await js("JSON.parse(localStorage.getItem('aura-field-v1'))");
  if (appended.project !== approved.project || appended.drawingRevision !== approved.drawingRevision || !appended.changes[0]?.approved) throw Error('같은 배경도를 올린 뒤 변경 기록이 달라짐');
  await click('[data-act="reopen"]');
  await until("document.querySelector('[data-act=cancel-reopen]')", '다른 도면 선택 화면');
  await send('Page.reload', {});
  await until("document.querySelector('[data-act=addfile]')", '다른 도면을 선택하지 않은 상태에서 기존 도면 복원');
  if (!(await js("JSON.parse(localStorage.getItem('aura-field-v1')).changes[0]?.approved"))) throw Error('파일 선택 취소로 승인 변경을 잃음');

  await click('[data-act="reopen"]');
  await click('[data-act="sample"]');
  await until("document.querySelector('#app h1')?.innerText.includes('예시단지 중앙광장')", '다른 단지 저장');
  await click('[data-act="reopen"]');
  await click(`[data-project-open="${project}"]`);
  await until("document.querySelector('#app h1')?.innerText.includes('예시 단지 조경 도면 묶음')", '저장한 단지 다시 열기');
  if (!(await js(`AuraProjects.project('${project}').then(p => p.state.changes[0]?.approved)`))) throw Error('저장한 단지에서 승인 변경을 복원하지 못함');

  await click('[data-go="2"]');
  await click('button[role="tab"][data-tab="review"]');
  await js("const area=document.querySelector('[data-site=siteArea]');area.value='11111';area.dispatchEvent(new Event('change',{bubbles:true}));");
  const attach = await js(`(() => {
    const s = JSON.parse(localStorage.getItem('aura-field-v1'));
    localStorage.setItem('aura-mvp-v1:' + s.project, JSON.stringify({chosen:{key:'A',title:'이 단지 선택안'},votes:[]}));
    localStorage.setItem('aura-mvp-v1', JSON.stringify({chosen:{key:'B',title:'독립 예시 의견'},votes:[]}));
    return new URL(document.querySelector('.f-alt').href).searchParams.get('project') === s.project;
  })()`);
  await click('[data-go="3"]');
  await until("!!document.querySelector('.f-voice.empty') && !document.querySelector('.f-voice').textContent.includes('이 단지 선택안')", '예시 A/B 선택을 업로드 도면에서 제외');
  const resident = await js("document.querySelector('.f-voice a').href");
  await send('Page.navigate', { url: resident });
  await until("document.querySelectorAll('.project-plans svg').length === 2 && document.querySelector('#app').textContent.includes('9,600')", '실제 도면의 원 설계와 현장 수정안 비교');
  await js("document.querySelector('input[value=B]').checked=true;document.querySelector('textarea[name=opinion]').value='실제 도면의 수정안 선호';document.querySelector('#project-opinion').requestSubmit();");
  await until("document.querySelector('#project-opinion-status').textContent.includes('의견을 저장했습니다')", '실제 비교 의견 저장');
  await send('Page.navigate', { url });
  await until("document.querySelector('.f-voice')?.textContent.includes('실제 도면의 수정안 선호')", '연결된 주민 의견');
  await send('Page.reload',{});
  await until("document.querySelector('.f-voice')?.textContent.includes('B안 현장 수정안')", '새로고침 후 단지 연결 복원');
  await click('[data-go="2"]');
  await click('button[role="tab"][data-tab="edit"]');
  await click('[data-act="undo"]');
  await click('[data-go="3"]');
  await until("!!document.querySelector('.f-voice.empty')", '배치 변경 후 이전 버전 의견 제외');
  await click('[data-go="1"]');
  await click('[data-act="reopen"]');
  await click('[data-act="sample"]');
  await until("document.querySelector('#app h1')?.innerText.includes('예시단지 중앙광장 조경 계획도')", '다른 도면 불러오기');
  await click('[data-go="2"]');
  await click('button[role="tab"][data-tab="review"]');
  const emptySite = await js("document.querySelector('[data-site=siteArea]').value === ''");
  await click('[data-go="3"]');
  const emptyVoice = await js("!!document.querySelector('.f-voice.empty') && !document.querySelector('#app').textContent.includes('독립 예시 의견')");
  await click('[data-go="1"]');
  await click('[data-act="reopen"]');
  await click('[data-set="old-before"]');
  await until("document.querySelector('#app h1')?.textContent.includes('가상 노후 단지 현황')", '노후 단지 현황 세트');
  const oldId = await js("JSON.parse(localStorage.getItem('aura-field-v1')).project");
  await click('[data-go="2"]');
  await click('button[role="tab"][data-tab="review"]');
  await js("const cars=document.querySelector('[data-site=carsPer]');cars.value='2';cars.dispatchEvent(new Event('change',{bubbles:true}));");
  await click('[data-go="1"]');
  await click('[data-act="reopen"]');
  await click('[data-set="old-after"]');
  await until("document.querySelector('#app h1')?.textContent.includes('가상 노후 단지 리모델링 조경 계획')", '노후 단지 계획 세트');
  const preset = await js("JSON.parse(localStorage.getItem('aura-field-v1'))");
  const oldSets = preset.project !== oldId && preset.site.households === 504 && preset.site.built === 1990 && preset.site.carsPer === 1.25;
  return { exported, scoped: attach && emptySite && emptyVoice, oldSets };
}

async function fieldReview() {
  await send('Runtime.enable');
  // 이 테스트는 검토 UI와 Worker를 확인한다. 외부 3D 모듈 다운로드와 WebGL 초기화 시간은 CI 환경에 따라 다르다.
  stage = '현장 UI 네트워크 설정';
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://cdn.jsdelivr.net/npm/three@*'] });
  stage = '현장 도면 페이지 열기';
  await send('Page.navigate', { url: url + '#set' });
  await until("document.querySelector('[data-go=\"2\"]:not([disabled])') && document.body.innerText.includes('예시 단지 조경 도면 묶음')", '예시 도면 3장');
  const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await click('[data-go="2"]');
  const overlay = (mode) => js(`(() => { const s = document.querySelector('#analysis-mode'); s.value = ${JSON.stringify(mode)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await overlay('summer');
  await until("document.querySelector('#analysis-legend').innerText.includes('노랑 6시간') && document.querySelector('#analysis-legend').innerText.includes('도면 위쪽을 북쪽으로 가정')", '3D 여름 일조 범례의 방위 가정');
  await until("document.querySelector('#solar-detail')?.innerText.includes('외벽 전체 평균') && document.querySelector('#solar-detail').innerText.includes('실내 채광은 실내 평면과 유리 정보')", '동별 외벽 결과와 해석 범위');
  await js("const fl=document.querySelector('#solar-floor'); fl.selectedIndex=fl.options.length-1; fl.dispatchEvent(new Event('change',{bubbles:true}))");
  await until("document.querySelector('#solar-floor').selectedIndex>0 && document.querySelector('#solar-detail strong').innerText.endsWith(document.querySelector('#solar-floor').value+'층')", '고층 일조 결과');
  await js("const st=document.querySelector('#solar-target'); st.selectedIndex=st.options.length-1; st.dispatchEvent(new Event('change',{bubbles:true}))");
  await until("document.querySelector('#solar-detail strong')?.innerText.includes('상단')", '수목·시설 상단 결과');
  await overlay('walk');
  await until("document.querySelector('#analysis-legend').innerText.includes('3/3곳 연결') && document.querySelector('#walk-entrance')?.options.length===4", '예시 도면 보도 연결');
  await js("const door=document.querySelector('#walk-entrance');door.value='0';door.dispatchEvent(new Event('change',{bubbles:true}))");
  await until("/외부 보도까지 [0-9.]+m/.test(document.querySelector('.f-walk-result')?.innerText)", '현관별 보행 거리');
  await overlay('accessible');
  await until("document.querySelector('#analysis-legend').innerText.includes('경사 미확인') && document.querySelector('#walk-detail').innerText.includes('단차가 2cm 이하') && document.querySelector('.f-walk-arrow.accessible') && document.querySelector('#walk-entrance').value==='0'", '지형 미입력 무장애 동선의 계산 범위');
  await overlay('');
  await until("document.querySelector('#analysis-legend').hidden && document.querySelector('#walk-detail').hidden", '기본 3D 복원');
  // 시점 옆 일조·동선 메뉴: 메뉴로 고르면 같은 분석이 켜지고, 한쪽을 켜면 다른 쪽은 꺼짐, '끄기'로 기본 3D
  const menuText = "[...document.querySelectorAll('#views .f-viewbtn')].map((b) => b.getAttribute('aria-label') || b.innerText).join('|')";
  await until("!document.querySelector('.f-analysis-mode') || document.querySelector('.f-analysis-mode').offsetParent === null", '분석 선택 상자는 숨김');
  await click('[data-analysis="winter"]');
  await until(`(${menuText}).includes('일조: 겨울') && document.querySelector('#analysis-legend').innerText.includes('9~15시')`, '일조 메뉴로 겨울 일조');
  await click('[data-analysis="walk"]');
  await until(`(${menuText}).includes('동선: 보행') && (${menuText}).includes('일조: 끔') && document.querySelector('#analysis-mode').value === 'walk'`, '동선 메뉴로 바꾸면 일조는 꺼짐');
  await click('[data-analysis=""][data-menu="walk"]');
  await until(`(${menuText}).includes('동선: 끔') && document.querySelector('#analysis-legend').hidden`, '동선 끄기');
  await click('button[role="tab"][data-tab="review"]');
  await until("!!document.querySelector('.f-sun-map')", '보행·일조 계산');
  const initial = await js("document.querySelector('#site-analysis').innerText");
  const trees = await js("window.AuraSiteReview.result.solar.trees");
  const summerMap = await js("document.querySelector('.f-sun-map').toDataURL()");
  await click('.f-conf [data-selid^="T"]');
  await click('[data-act="del"]');
  await until(`!!document.querySelector('.f-sun-map') && window.AuraSiteReview.result.solar.trees === ${trees-1}`, '교목 삭제 후 재계산');
  // T61은 건물과 겹쳐 지면 그늘이 늘지 않는 수목이다. 수량은 바뀌고 지도는 같다.
  const shadedTree = await js("document.querySelector('.f-sun-map').toDataURL()");
  await click('button[role="tab"][data-tab="edit"]');
  await click('[data-act="undo"]');
  await click('button[role="tab"][data-tab="review"]');
  await until(`!!document.querySelector('.f-sun-map') && window.AuraSiteReview.result.solar.trees === ${trees}`, '교목 복원 후 재계산');
  const treeRestored = await js("document.querySelector('.f-sun-map').toDataURL()");
  await js("document.querySelector('#site-analysis [data-selid=\"F01\"]').closest('details').open = true");
  await click('#site-analysis [data-selid="F01"]');
  await click('[data-act="del"]');
  await until("!!document.querySelector('.f-sun-map') && document.querySelector('#site-analysis').textContent.includes('차양 0개')", '파고라 삭제 후 재계산');
  const withoutRoof = await js("document.querySelector('.f-sun-map').toDataURL()");
  await click('button[role="tab"][data-tab="edit"]');
  await click('[data-act="undo"]');
  await click('button[role="tab"][data-tab="review"]');
  await until("!!document.querySelector('.f-sun-map') && document.querySelector('#site-analysis').textContent.includes('차양 1개')", '파고라 복원 후 재계산');
  const restored = await js("document.querySelector('.f-sun-map').toDataURL()");
  await click('[data-season="winter"]');
  const winterMap = await js("document.querySelector('.f-sun-map').toDataURL()");
  await click('[data-go="3"]');
  stage = '현장 보고서 내려받기';
  await js(`HTMLAnchorElement.prototype.click = function () { if (this.download) window.__report = fetch(this.href).then(r => r.text()); }`);
  await click('[data-dl="md"]');
  const report = await js('window.__report');
  await click('[data-go="2"]');
  await click('button[role="tab"][data-tab="review"]');   // 단지 종류는 상단 탭 대신 단지 설정의 선택 칸 (기본은 도면 자동 판정)
  await click('.f-conf [data-selid^="T"]');
  await click('[data-nudge]');
  await js("const reason=document.querySelector('#reason');reason.value='현장 | 조경 협의';reason.dispatchEvent(new Event('input',{bubbles:true}));");
  await click('[data-go="3"]');
  await js('delete window.__report');
  await click('[data-dl="md"]');
  await until('window.__report', '세로줄이 든 사유의 보고서 내려받기');
  const escaped = await js('window.__report');
  if (!escaped.includes('현장 \\| 조경 협의')) throw Error('변경 사유의 세로줄이 표 열을 나눕니다.');
  await click('[data-go="2"]');
  await click('button[role="tab"][data-tab="edit"]');
  await click('[data-act="undo"]');
  await click('button[role="tab"][data-tab="review"]');
  await until("!!document.querySelector('select[data-kindsel]') && document.querySelector('select[data-kindsel]').options[0].text.includes('자동 · 아파트 단지')", '단지 종류 자동 판정');
  await js("const k=document.querySelector('select[data-kindsel]');k.value='villa';k.dispatchEvent(new Event('change',{bubbles:true}))");
  await until("!!document.querySelector('.f-sun-map') && document.querySelector('#site-analysis').innerText.includes('아파트 유형에서 계산')", '주택 유형으로 변경 뒤 자동 재계산');
  const villa = await js("document.querySelector('#site-analysis').innerText");
  const handoff = await verifyFieldHandoff(click);
  return { initial, differentSeasons: summerMap !== winterMap, editAndUndo: shadedTree === summerMap && treeRestored === summerMap && withoutRoof !== summerMap && restored === summerMap,
    report, villa, handoff };
}

if (process.argv.includes('--field')) {
  try { finish(0, await fieldReview()); } catch (e) { console.error(e.stack); finish(1); }
} else try {
  await send('Runtime.enable');
  await send('Page.navigate', { url: url + 'static/resident.html#demo-review' });
  await until(`!!document.querySelector('[data-action="approve"]') && document.querySelectorAll('[data-input="status"]').length > 0`, '검토 화면');

  // 화면 함수: 역할 바꾸기, 현재 잠김 상태 읽기
  await js(`(() => {
    window.__t = {
      role(k) { document.querySelector('[data-action="role"][data-role="' + k + '"]').click(); },
      snap() {
        const st = [...document.querySelectorAll('[data-input="status"]')], jd = [...document.querySelectorAll('[data-input="judge"]')];
        const ap = document.querySelector('[data-action="approve"]');
        return { items: st.length, statusEnabled: st.filter((e) => !e.disabled).length, judgeEnabled: jd.filter((e) => !e.disabled).length,
          approveEnabled: !ap.disabled, approveText: ap.textContent.trim(),
          log: [...document.querySelectorAll('.log li b')].map((b) => b.textContent) };
      },
      change(sel, i, v) { const e = document.querySelectorAll(sel)[i]; e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); },
    };
    // 내려받기 가로채기: a.download 클릭 → 내용 보관
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl = { name: this.download, href: this.href }; return; } return click.call(this); };
  })()`);

  const out = { roles: {} };
  for (const k of ['resident', 'pro']) { await js(`__t.role('${k}')`); out.roles[k] = await js('__t.snap()'); }

  // 조경 설계·시공 담당: 자료 상태 변경 기록
  await js(`__t.role('pro')`);
  await js(`__t.change('[data-input="status"]', 3, '자료 요청 중')`);
  out.afterStatus = await js('__t.snap()');
  out.statusLogWho = await js(`[...document.querySelectorAll('.log li')].map((li) => li.textContent).find((t) => t.includes('자료 상태'))`);

  // 조경 설계·시공 담당: 판단을 하나씩 적으며 승인 버튼 상태 확인
  await js(`__t.role('pro')`);
  out.approveByJudged = [];
  const n = out.roles.pro.items;
  for (let i = 0; i < n; i++) {
    await js(`__t.change('[data-input="judge"]', ${i}, '도면 대조 완료 ${i + 1}')`);
    out.approveByJudged.push((await js('__t.snap()')).approveEnabled);
  }
  await js(`document.querySelector('[data-action="approve"]').click()`);
  out.afterApprove = await js('__t.snap()');
  // 승인 후 입주자로 바꾸면 다시 잠김
  await js(`__t.role('resident')`);
  out.residentAfter = await js('__t.snap()');

  // 보고서 MD
  await js(`document.querySelector('[data-action="download-md"]').click()`);
  await until('!!window.__dl', '보고서 내려받기');
  out.md = await js(`fetch(__dl.href).then((r) => r.text())`);
  out.mdName = await js('__dl.name');

  await js(`__t.role('pro'); document.querySelector('[data-action="go"][data-step="2"]').click();`);
  await until("document.querySelector('#editPanel [data-shelter]')", '승인 뒤 배치 수정');
  const move = await js(`(() => {
    const layout = JSON.parse(localStorage.getItem('aura-mvp-v1')).chosen.layout;
    for (const shelter of layout.shelters) for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      if (AuraLocal.handle('api/edit/move', {layout, target_id:shelter.id, dx, dy}).ok) return {id:shelter.id, dx, dy};
    }
  })()`);
  if (!move) throw Error('수정 테스트에 이동 가능한 쉼터가 없습니다.');
  await js(`document.querySelector('#editPanel [data-shelter="${move.id}"]').dispatchEvent(new MouseEvent('click', {bubbles:true}));
    document.querySelector('[data-action="move"][data-dx="${move.dx}"][data-dy="${move.dy}"]').click();`);
  await until("document.querySelector('[data-action=edit-apply]')", '새 버전 미리보기');
  await js("document.querySelector('[data-action=edit-apply]').click(); document.querySelector('[data-action=to-review]').click();");
  await until("document.querySelector('[data-action=approve][disabled]')?.textContent.trim() === '시공 승인 기록' && JSON.parse(localStorage.getItem('aura-mvp-v1')).chosen.version === 2", 'v2의 승인 대기 확인');
  finish(0, out);
} catch (e) {
  console.error(e.stack || String(e));
  finish(1);
}
