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
setTimeout(() => { console.error('timeout'); finish(1); }, 60000);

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
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function until(expr, what) {
  for (let i = 0; i < 150; i++) { if (await js(expr)) return; await sleep(100); }
  throw new Error('기다리다 시간 초과: ' + what);
}

try {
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
  for (const k of ['resident', 'office', 'pro']) { await js(`__t.role('${k}')`); out.roles[k] = await js('__t.snap()'); }

  // 관리사무소: 자료 상태 변경 기록
  await js(`__t.role('office')`);
  await js(`__t.change('[data-input="status"]', 3, '자료 요청 중')`);
  out.afterStatus = await js('__t.snap()');
  out.statusLogWho = await js(`[...document.querySelectorAll('.log li')].map((li) => li.textContent).find((t) => t.includes('자료 상태'))`);

  // 설계·시공: 판단을 하나씩 적으며 승인 버튼 상태 확인
  await js(`__t.role('pro')`);
  out.approveByJudged = [];
  const n = out.roles.pro.items;
  for (let i = 0; i < n; i++) {
    await js(`__t.change('[data-input="judge"]', ${i}, '도면 대조 완료 ${i + 1}')`);
    out.approveByJudged.push((await js('__t.snap()')).approveEnabled);
  }
  await js(`document.querySelector('[data-action="approve"]').click()`);
  out.afterApprove = await js('__t.snap()');
  // 승인 후 입주민으로 바꾸면 다시 잠김
  await js(`__t.role('resident')`);
  out.residentAfter = await js('__t.snap()');

  // 보고서 MD
  await js(`document.querySelector('[data-action="download-md"]').click()`);
  await until('!!window.__dl', '보고서 내려받기');
  out.md = await js(`fetch(__dl.href).then((r) => r.text())`);
  out.mdName = await js('__dl.name');
  finish(0, out);
} catch (e) {
  console.error(e.stack || String(e));
  finish(1);
}
