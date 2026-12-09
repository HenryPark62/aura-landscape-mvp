import './cad.js';
import './cadplot.js';

const C = window.AuraCad;
const esc = (value) => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fieldKey = 'aura-field-v1';
const read = (key) => JSON.parse(localStorage.getItem(key) || 'null');

function savedDrawing() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('aura-field', 1);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('kv');
      const get = tx.objectStore('kv').get('drawing');
      tx.oncomplete = () => { db.close(); resolve(get.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function open(project) {
  const app = document.getElementById('app');
  for (const el of document.querySelectorAll('#steps, #compactStep, #tabbar, .roles-wrap')) el.remove();
  const state = read(fieldKey);
  const version = state?.project === project && C.planVersion(state);
  const saved = version && await savedDrawing();
  const unavailable = '이 기기의 도면 화면에서 해당 단지를 연 뒤 주민 의견 수렴을 다시 선택해 주세요.';
  if (!saved || saved.project !== project || saved.revision !== state.drawingRevision) {
    app.innerHTML = `<section class="card"><h1>단지 도면을 열 수 없음</h1><p>${unavailable}</p><a class="btn" href="../">도면 화면</a></section>`;
    return;
  }

  const { model } = C.loadSet(saved.files.map(f => ({ name: f.name, input: f.text, enc: f.enc })), { layerMap: state.layerMap });
  const changed = state.changes.length > 0;
  const original = C.applyChanges(model, []);
  const revised = changed ? C.applyChanges(model, state.changes) : null;
  const key = `aura-project-voice-v1:${project}`;
  const found = read(key);
  const previous = found?.version === version ? found : {};
  const figures = [['A안 · 원 설계', original, 'design'], ...(revised ? [['B안 · 현장 수정안', revised, 'revised']] : [])];
  app.innerHTML = `<section class="card"><h1>${esc(state.name)}</h1>
    <p>도면 대지 ${C.checks(model).site_m2.toLocaleString('ko-KR')}㎡ · ${changed ? '원 설계와 현재 현장 변경안을 비교합니다.' : '원 설계에 대한 의견을 남길 수 있습니다.'}</p>
    <div class="plans project-plans">${figures.map(([label, plan, mode]) => `<figure class="plan"><figcaption><b>${label}</b></figcaption>${window.AuraPlot.planSvg(plan, { mode, title: label })}</figure>`).join('')}</div>
    <form id="project-opinion">
      ${changed ? `<fieldset><legend>선호하는 배치안</legend>${figures.map(([label], i) => {
        const value = i ? 'B' : 'A';
        return `<label><input type="radio" name="choice" value="${value}" ${previous.choice === value ? 'checked' : ''}> ${label}</label>`;
      }).join(' ')}</fieldset>` : ''}
      <p><label>의견 <textarea name="opinion" rows="3" maxlength="2000" placeholder="유지하거나 바꾸고 싶은 점">${esc(previous.comment)}</textarea></label></p>
      <button class="btn primary" type="submit">이 기기에 의견 저장</button>
      <p id="project-opinion-status" role="status">${found && !previous.version ? '도면이 바뀌었습니다. 현재 배치안을 보고 의견을 다시 남겨 주세요.' : ''}</p>
    </form></section>`;
  const form = document.getElementById('project-opinion');
  const status = document.getElementById('project-opinion-status');
  form.onsubmit = (event) => {
    event.preventDefault();
    try {
      const current = read(fieldKey);
      if (current?.project !== project || C.planVersion(current) !== version) {
        status.textContent = '도면이 바뀌었습니다. 새로고침하여 현재 배치안을 확인해 주세요.';
        return;
      }
      const data = new FormData(form);
      const choice = data.get('choice') || null, comment = data.get('opinion').trim();
      if (!choice && !comment) { status.textContent = '선호하는 안을 고르거나 의견을 입력해 주세요.'; return; }
      localStorage.setItem(key, JSON.stringify({ version, choice, comment }));
      status.textContent = '의견을 저장했습니다. 도면 받기 화면과 검토 보고서에서 확인할 수 있습니다.';
    } catch { status.textContent = '이 기기에 의견을 저장하지 못했습니다.'; }
  };
}
