// 시연 영상 녹화: headless Chrome으로 #tour를 재생하며 화면을 프레임으로 저장
// node tools/record_tour.mjs <url> <frames_dir> [width height scale]
// 예: node tools/record_tour.mjs http://127.0.0.1:8010/ frames 1280 720 1.5
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, unlinkSync, rmdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const [url, outDir, W = '1280', H = '720', SCALE = '1.5'] = process.argv.slice(2);
if (!url || !outDir) { console.error('usage: record_tour.mjs <url> <frames_dir> [w h scale]'); process.exit(2); }
const w = +W, h = +H, scale = +SCALE;
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Node 24 rmSync는 Windows 한글 경로에서 프로세스가 죽는 경우가 있어 직접 지움
function clearDir(d) {
  for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? (clearDir(p), rmdirSync(p)) : unlinkSync(p); }
}
mkdirSync(outDir, { recursive: true });
clearDir(outDir);
const profile = join(tmpdir(), `aura-rec-${Date.now()}`);
mkdirSync(profile, { recursive: true });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  `--window-size=${w},${h}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--force-color-profile=srgb', '--lang=ko-KR', 'about:blank',
], { stdio: 'ignore' });

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
}
if (!target) { chrome.kill(); throw new Error('chrome did not start'); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const handlers = {};
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
  else if (m.method && handlers[m.method]) handlers[m.method](m.params);
});
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: process.env.SCHEME || 'light' }] });
await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false });
const sep = url.includes('?') ? '&' : '?';
await send('Page.navigate', { url: `${url.replace(/#.*$/, '')}${sep}wait=1#tour` });
for (let i = 0; i < 100; i++) {
  await sleep(200);
  if (await evaluate('!!window.__tourStart && !!document.querySelector("#msg") && document.fonts.status === "loaded"')) break;
}
if (!(await evaluate('!!window.__tourStart && !!document.querySelector("#msg")'))) {
  console.error('page not ready: #tour script or app did not load'); ws.close(); chrome.kill(); process.exit(1);
}
await sleep(800);

const frames = [];
handlers['Page.screencastFrame'] = ({ data, metadata, sessionId }) => {
  const f = join(outDir, `f${String(frames.length).padStart(5, '0')}.jpg`);
  writeFileSync(f, Buffer.from(data, 'base64'));
  frames.push({ f, t: metadata.timestamp });
  send('Page.screencastFrameAck', { sessionId }).catch(() => {});
};
await send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: Math.round(w * scale), maxHeight: Math.round(h * scale), everyNthFrame: 1 });
await sleep(600);
const t0 = Date.now() / 1000;
await evaluate('window.__tourStart()');
let done = '';
for (let i = 0; i < 1200 && !done; i++) { await sleep(250); done = await evaluate('document.body.dataset.tourDone || ""'); }
const t1 = Date.now() / 1000;
await send('Page.stopScreencast');
await sleep(300);
const errors = await evaluate('document.body.dataset.tourDone');

// ffmpeg concat 목록: 프레임마다 다음 프레임까지 머문 시간
const lines = [];
for (let i = 0; i < frames.length; i++) {
  const next = i + 1 < frames.length ? frames[i + 1].t : Math.max(frames[i].t + 0.5, frames[0].t + (t1 - t0));
  lines.push(`file '${frames[i].f.replace(/\\/g, '/')}'`, `duration ${Math.max(0.001, next - frames[i].t).toFixed(4)}`);
}
if (frames.length) lines.push(`file '${frames.at(-1).f.replace(/\\/g, '/')}'`);
writeFileSync(join(outDir, 'list.txt'), lines.join('\n'));
console.log(JSON.stringify({ frames: frames.length, seconds: +(frames.at(-1).t - frames[0].t).toFixed(1), status: errors }));
ws.close(); chrome.kill();
await sleep(500);
try { clearDir(profile); rmdirSync(profile); } catch {}
