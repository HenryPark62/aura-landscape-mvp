/* 같은공간 · 공동주택 조경 설계·개선 의사결정 지원 (도면 → 3D → 수정 도면)
 * 1 도면 올리기 (DXF·DWG, 여러 장 묶음 자동 인식) → 2 3D에서 보고 고치기 (거주자 옵션·현장 변경·충돌 실시간) → 3 도면 받기 (수정 DXF·준공 DXF)
 * 도면 파일은 이 브라우저 안에서만 읽고 저장함 (IndexedDB). 서버로 보내지 않음
 * 계산은 static/cad.js, 3D는 static/site3d.js, 2D는 static/cadplot.js
 */
(function () {
  'use strict';
  const C = window.AuraCad, PL = window.AuraPlot, L = window.AuraLaw;
  const KEY = 'aura-field-v1', VIEW = 'aura-field-view-v1', Projects = window.AuraProjects;
  const $app = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r1 = (v) => Math.round(v * 10) / 10;
  const today = () => new Date().toISOString().slice(0, 10);
  const stamp = () => new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // 핵심 사용자: 조경 설계·시공 담당 / 의사결정 참여: 입주자대표회의·관리주체 / 최종 수혜: 입주민
  const ROLES = [['resident', '입주자대표·관리주체'], ['lh', '조경 설계·시공 담당']];
  const ROLE_FULL = { resident: '입주자대표회의·관리주체', lh: '조경 설계·시공 담당' };
  const STEPS = [[1, '도면 올리기'], [2, '3D에서 보고 고치기'], [3, '도면 받기']];
  const blankProfile = () => ({ kind: 'apt', age: null, region: null, floor: null, near: [], life: [] });
  const S = Object.assign({ step: 1, role: 'lh', project: null, name: null, files: null, text: null, enc: null, layerMap: {}, changes: [], profile: blankProfile(), site: {}, tab: 'option', ui: 'tree', tool: null, sel: null, moving: false, plot: 'revised' }, load());
  const fields = ['project', 'name', 'files', 'enc', 'drawingRevision', 'site', 'profile', 'kindManual', 'layerMap', 'changes'];
  const viewFields = ['project', 'step', 'role', 'tab', 'ui', 'plot', 'present', 'siteOpen', 'lawOpen', 'revOpen', 'parcelsOn'];
  function load() {
    try { return { ...JSON.parse(localStorage.getItem(KEY)), ...JSON.parse(sessionStorage.getItem(VIEW)) }; }
    catch { return {}; }
  }
  if (!ROLE_FULL[S.role]) S.role = 'lh';   // 예전 역할(시공사·설계사) 저장값
  if (!S.project && S.kindFor !== S.name) S.kindManual = false;
  const pick = (keys) => Object.fromEntries(keys.map(key => [key, S[key]]));
  let projectContext = null, savedProjects = [];
  function rememberProject({ project: id, name }) {
    savedProjects = [{ id, name }, ...savedProjects.filter(p => p.id !== id)];
  }
  function saveView() { try { sessionStorage.setItem(VIEW, JSON.stringify(pick(viewFields))); } catch {} }
  function mirror(force = false) {
    if (!projectContext?.committed || projectContext.stale) return;
    try {
      const current = JSON.parse(localStorage.getItem(KEY));
      const { committed, version } = projectContext;
      if (current?.project === S.project && (current.recordVersion || 0) > version) return;
      if (!force && current?.project !== S.project) return;
      localStorage.setItem(KEY, JSON.stringify({ ...pick(viewFields), ...JSON.parse(committed), recordVersion: version }));
    } catch {}
  }
  function save() {
    if (openingDrawing) return;
    saveView();
    if (!projectContext || storageUnavailable) return;
    const state = JSON.stringify(pick(fields));
    if (state !== projectContext.requested) writeProject(state);
    else mirror();
  }
  const newProjectId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const residentUrl = () => (S.planGen ? 'static/resident.html?view=plans' : 'static/resident.html' + (MODEL && S.project ? `?project=${S.project}` : ''));   // 계획 자동 생성 단지는 계획안 비교로

  function writeProject(state, drawing) {
    const context = projectContext;
    context.requested = state;
    context.pending = context.pending.then(async () => {
      if (context.stale) return false;
      try {
        const data = JSON.parse(state);
        context.version = await Projects.write(data, context.version, drawing);
        context.committed = state;
        rememberProject(data);
        if (context === projectContext) {
          storageUnavailable = false;
          document.getElementById('f-project-save-error')?.remove();
          mirror(!!drawing);
        }
        return true;
      } catch (error) {
        context.stale = error?.code === 'STALE_PROJECT';
        context.requested = context.committed;
        if (context === projectContext) {
          storageUnavailable ||= !!drawing;
          if (context.stale) showStaleProject();
          else showSaveError();
        }
        return false;
      }
    });
    return context.pending;
  }

  // DWG → DXF: 처음 DWG를 열 때만 변환기(LibreDWG, WebAssembly)를 내려받아 이 브라우저에서 변환
  const DWG_LIB = 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.10';
  let dwgLib = null;
  const isDwg = (b) => b.length > 6 && b[0] === 0x41 && b[1] === 0x43 && b[2] === 0x31;   // "AC1…"
  async function dwgToDxf(bytes) {
    if (!dwgLib) { const m = await import(`${DWG_LIB}/dist/libredwg-web.js`); dwgLib = await m.LibreDwg.create(`${DWG_LIB}/wasm`); }
    const out = dwgLib.dwg_write_dxf(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (!out || !out.length) throw new Error('DWG 변환 실패 (지원하지 않는 버전일 수 있음)');
    return out;
  }

  // 도면 상태: 여러 장이면 외부참조(배경도)를 같은 좌표에 합침
  let ANCHORS = null;
  let DOC = null, DOCS = [], FILES = [], MODEL = null, CUR = null, CONF = [], CK = null, ADV = [], viewer = null, view3d = null, msg = null, busyMsg = null;
  let pickingDrawing = false, storageUnavailable = false;
  function trackProject(record) {
    const state = record ? JSON.stringify(pick(fields)) : null;
    projectContext = { version: record?.version ?? 0, requested: state, committed: state, pending: Promise.resolve(true), stale: false };
    storageUnavailable = false;
    document.getElementById('f-stale-project')?.remove();
    document.getElementById('f-project-save-error')?.remove();
  }
  function resetProject() {
    Object.assign(S, { project: null, site: {}, profile: blankProfile(), kindManual: false, kindFor: null, siteOpen: false, plot: 'revised', present: false,
      name: null, files: null, text: null, enc: null, drawingRevision: null, layerMap: {}, changes: [], sel: null, tool: null, moving: false });
  }
  // 계획 자동 생성 (plan.js): 연 도면(현황)을 바탕으로 현행 기준 계획 도면 데이터를 만들어 그것을 보여 줌. S.planGen이 켜져 있으면 다시 열 때도 생성
  let PLANLIB = null, BASEMODEL = null, BASEANCH = null, PLANINFO = null;
  async function loadPlanLib() { if (!PLANLIB) { const [P, SL, Z] = await Promise.all([import('./plan.js'), import('./site-layout.js'), import('./zones.js')]); PLANLIB = { P, SL, Z }; } return PLANLIB; }
  function applyPlan() {
    const { P, SL, Z } = PLANLIB, base = C.applyChanges(BASEMODEL, []);
    const { zones } = SL.buildLayout(base, BASEANCH, { kind: 'apt', autoGate: false, fireZones: false });
    const g = P.generate(base, { Zones: Z, entrances: zones.entrances.filter((e) => e.edge).map((e) => ({ at: e.edge.at, n: e.edge.n })), households: S.site.households, name: 'plan', focus: typeof S.planGen === 'string' ? S.planGen : undefined });
    if (!g) return false;
    MODEL = g.model; PLANINFO = g.plan; ANCHORS = { ...(BASEANCH || {}), ...g.plan.anchors }; window.__plan = g.plan;
    return true;
  }
  function openSet(files, title, { fresh = false, record = null, anchors = ANCHORS, site = {}, plan = null, layerMap = record?.state.layerMap ?? (fresh ? {} : S.layerMap) } = {}) {
    const r = C.loadSet(files, { layerMap });
    const nextFiles = r.docs.map(({ name, doc }) => ({ name, input: doc.lines.join('\r\n') + '\r\n', enc: doc.enc }));
    const changed = !record && MODEL && (FILES.length !== nextFiles.length || nextFiles.some((f, i) =>
      f.name !== FILES[i].name || f.input !== FILES[i].input || f.enc !== FILES[i].enc) || layerMap !== S.layerMap);
    const changes = record ? record.state.changes : fresh ? [] : changed && S.changes.length ? C.rebaseChanges({ docs: DOCS, model: MODEL }, r, S.changes) : S.changes;
    invalidateViewer();
    if (fresh) { resetProject(); S.site = { ...site }; }
    if (record) { resetProject(); Object.assign(S, record.state); }
    if (changed) S.sel = null;
    if (changed || !S.drawingRevision) S.drawingRevision = newProjectId();
    Object.assign(S, { layerMap, changes });
    S.project ||= newProjectId();
    ANCHORS = anchors;
    DOCS = r.docs; MODEL = r.model; DOC = DOCS[0].doc;
    FILES = nextFiles;
    if (fresh) S.planGen = plan ? (typeof plan === 'string' ? plan : true) : false;   // 문자열이면 계획 방향 (plan.js FOCUS)
    BASEMODEL = r.model; BASEANCH = anchors; PLANINFO = null;
    if (S.planGen) { if (PLANLIB) applyPlan(); else loadPlanLib().then(() => { if (S.planGen && MODEL === BASEMODEL && applyPlan()) { invalidateViewer(); recompute(); render(); } }); }
    const main = MODEL.docs.slice().sort((a, b) => b.n - a.n)[0];
    S.name = title || (!fresh && !changed && S.name) || (FILES.length > 1 ? `${main.name} 외 ${FILES.length - 1}장` : FILES[0].name);
    S.files = FILES.map((f) => f.name); S.enc = DOC.enc;
    KIND_AUTO = C.detectKind(MODEL);
    if (!S.kindManual) S.profile.kind = KIND_AUTO.kind;
    pickingDrawing = false;
    recompute();
    if (record || fresh || !projectContext) trackProject(record);
  }
  async function storeFiles() {
    const files = FILES.map((f) => ({ name: f.name, text: f.input, enc: f.enc }));
    if (!await writeProject(JSON.stringify(pick(fields)), { files, anchors: ANCHORS })) {
      msg = '이 기기에 도면을 저장하지 못했습니다. 브라우저를 닫기 전에 변경 도면과 기록을 받아 주세요.';
    }
  }
  function busy(text) {
    busyMsg = text;
    let el = document.getElementById('busy');
    if (!el) { el = document.createElement('div'); el.id = 'busy'; el.className = 'f-busy'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text || ''; el.classList.toggle('on', !!text);
  }
  const tick = () => new Promise((r) => setTimeout(r, 30));
  let clearanceModules, clearanceContext;
  function clearanceNotes() {
    if (!clearanceModules) return [];
    const [Zones, Terrain, Layout] = clearanceModules;
    if (clearanceContext?.model !== MODEL || clearanceContext.anchors !== ANCHORS || clearanceContext.kind !== S.profile.kind) {
      const terrain = Terrain.build(MODEL, ANCHORS);
      clearanceContext = {
        model: MODEL, anchors: ANCHORS, kind: S.profile.kind,
        layout: Zones.clearanceLayout(MODEL, ANCHORS, terrain?.at, S.profile.kind),
        trees: Layout.treeDimensions(ANCHORS),
      };
    }
    const proposals = Zones.clearanceProposals(clearanceContext.layout, CUR.objects, CUR.stalls);
    const included = new Set(proposals.map(p => p.id));
    for (const o of CUR.objects) {
      if (o.cat !== 'tree' || o.deleted || included.has(o.id) || !clearanceContext.trees.treeOv(o)?.remove) continue;
      proposals.push({ id: o.id, label: o.label, kind: 'object', reason: '현장 앵커에 철거된 수목으로 표시됨', x: o.x, y: o.y });
    }
    return proposals.map(p => ({
      sev: '주의', kind: p.stair ? '계단 확보' : '현장 정리', a: p.id, b: null, cause: 'anchor', clearance: true,
      msg: `${p.label} · ${p.reason}`, reason: p.reason, x: p.x, y: p.y, r: 1,
    }));
  }
  function recompute() {
    S.changes.forEach((c, i) => { c.n = i + 1; });
    CUR = C.applyChanges(MODEL, S.changes);
    // 법령 기준(law.js): 단지 설정(지자체·용도지역·세대수·대지면적)으로 의무 조경면적을 정하고, 도면 엔진도 같은 값으로 계산
    const base = C.checks(CUR), l0 = L.evaluate(CUR, S.site);
    GUIDE = { ...C.GUIDE, landscapeRatio: { ...C.GUIDE.landscapeRatio, value: base.site_m2 ? l0.duty_m2 / base.site_m2 : C.GUIDE.landscapeRatio.value } };
    CONF = C.conflicts(CUR, GUIDE).concat(clearanceNotes(), viewer?.zoneConflicts(CUR) || []);
    CK = C.checks(CUR, GUIDE);
    LAW = L.evaluate(CUR, S.site, { walk: CK.items.find((i) => i.key === 'walkWidth'), fire: viewer && viewer.fire ? viewer.fire() : null });
    const sk = JSON.stringify(S.site);   // 원 설계의 판정 (현장 변경 전후 비교용): 도면이나 단지 설정이 바뀔 때만 다시 계산
    if (LAW0key !== MODEL || LAW0site !== sk) { LAW0 = L.evaluate(C.applyChanges(MODEL, []), S.site); LAW0key = MODEL; LAW0site = sk; }
    PROC = L.procedure(MODEL, S.changes, C.TYPES);
    ADV = null;   // 옵션 탭을 열 때 계산
  }
  const CAUSE = { field: '현장 변경', design: '원 설계', anchor: '도면·현장 차이' };
  // 화면에서 뺄 것: 자동 처리 기록·크기 추정 시설·도면 오차 범위 경계 걸침·현장 자료끼리(개발용). 보고서(md)에는 그대로 남김
  const HIDDEN = (c) => c.sev === '기록' || c.guess || c.tol || c.dev;
  const SHOWN = () => CONF.filter((c) => !HIDDEN(c));
  // 고칠 것: 현장 변경·도면 현장 차이만 (원 설계 도면에서 나온 것은 '원 설계 참고'로 따로, 상단 숫자에 넣지 않음)
  const ACTION = () => SHOWN().filter((c) => c.cause !== 'design');
  let GUIDE = C.GUIDE, LAW = null, LAW0 = null, LAW0key = null, LAW0site = '', PROC = null;
  const SPACING = ['buildingClear', 'utilityClear', 'treeSpacing'];   // 이격 기준(사내 가이드)은 도면 엔진 판정을 그대로 씀
  // 이격 거리(사내 설계 가이드): 원 설계 그대로면 '참고', 현장 변경으로 생긴 미달이 있을 때만 '미달'
  const SPACE_KIND = { buildingClear: '건물 이격', utilityClear: '매설물 이격', treeSpacing: '교목 간격' };
  const spacing = () => CK.items.filter((i) => SPACING.includes(i.key)).map((i) => (i.ok === false && !CONF.some((c) => c.kind === SPACE_KIND[i.key] && c.cause === 'field') ? { ...i, ok: 'ref', value: `${i.value} (원 설계)` } : i));
  const needHouseholds = (i) => /세대수 (미입력|입력 필요)/.test(`${i.value} ${i.need}`);   // 결과가 아니라 입력 안내
  const badCount = () => LAW.counts.bad + spacing().filter((i) => i.ok === false).length;
  // 빈 자리 찾기·충돌 없는 자리: 3D 쪽 규칙 배치 시설(소방차 전용구역·문주·계단 등)과 현장 자료도 피함
  const zoneAvoid = (o) => !!(viewer && viewer.zoneHits && viewer.zoneHits(o).length);
  const advice = () => (ADV = ADV || C.advise(CUR, S.profile, GUIDE, { avoid: zoneAvoid }));
  const fileInputs = (files) => files.map(f => ({ name: f.name, input: f.text, enc: f.enc }));
  function restoreStored(record) {
    openSet(fileInputs(record.files), record.state.name, { record, anchors: record.anchors });
    mirror(true);
  }
  async function projectList() { try { savedProjects = await Projects.list(); } catch { savedProjects = []; } }
  async function boot() {
    try {
      const record = S.project && await Projects.project(S.project);
      if (record) { restoreStored(record); return; }
      if (S.files?.length) {
        if (S.project) {
          const saved = await Projects.read('drawing');
          if (saved?.project === S.project && saved.files?.length && (!S.drawingRevision || !saved.revision || saved.revision === S.drawingRevision)) {
            const oldExample = saved.anchors?.exampleWalk && S.name?.startsWith('가상 노후 단지') && !saved.anchors.oldEntries;
            const anchors = oldExample ? { ...saved.anchors, oldEntries: true } : saved.anchors;
            openSet(fileInputs(saved.files), S.name, { anchors });
            await storeFiles();
          }
        } else {
          const [files, anchors] = await Promise.all([Projects.read('files'), Projects.read('anchors')]);
          if (files?.length && files.length === S.files.length && files.every((f, i) => f.name === S.files[i])) {
            openSet(fileInputs(files), S.name, { anchors });
            await storeFiles();
          }
        }
      } else if (S.text) {
        openSet([{ name: S.name, input: S.text, enc: S.enc }], S.name);
        S.text = null; await storeFiles();
      }
    } catch (e) {
      MODEL = null;
      if (S.files?.length) {
        msg = `저장한 도면을 열지 못했습니다. ${e.message}`;
        S.step = 1;
        return;
      }
    }
    if (!MODEL && S.files?.length) {
      msg = '저장한 도면과 현재 변경 기록을 연결할 수 없습니다.';
      S.step = 1;
      return;
    }
    if (!MODEL) { resetProject(); S.step = 1; }
  }

  function showStaleProject() {
    projectContext.stale = true;
    if (document.getElementById('f-stale-project')) return;
    const box = document.createElement('div');
    box.id = 'f-stale-project';
    box.className = 'f-msg warn';
    box.setAttribute('role', 'alert');
    box.innerHTML = '다른 탭에 이 단지의 더 최신 기록이 있습니다. <button class="btn sm" data-act="reload-project">최신 기록 열기</button>';
    $app.before(box);
  }
  function showSaveError() {
    if (document.getElementById('f-project-save-error')) return;
    const box = document.createElement('div');
    box.id = 'f-project-save-error';
    box.className = 'f-msg warn';
    box.setAttribute('role', 'alert');
    box.textContent = '이 기기에 변경을 저장하지 못했습니다. 현재 화면에서 도면과 변경 내역을 받을 수 있습니다.';
    $app.before(box);
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY || !event.newValue) return;
    try {
      const saved = JSON.parse(event.newValue);
      if (!saved.project || !saved.recordVersion) return;
      rememberProject(saved);
      if (projectContext && saved.project === S.project && saved.recordVersion > projectContext.version) showStaleProject();
    } catch {}
  });

  // ------------------------------------------------------------ 헤더
  function syncReview() { window.AuraSiteReview.sync(MODEL, ANCHORS, S.profile.kind, S.changes); }
  function renderTop() {
    document.querySelector('.f-alt').href = residentUrl();
    document.getElementById('steps').innerHTML = STEPS.map(([n, t]) => `<li><button class="step ${S.step === n ? 'now' : S.step > n ? 'done' : ''}" data-go="${n}" ${n > 1 && !MODEL ? 'disabled' : ''}><span class="num">${n}</span>${t}</button></li>`).join('');
    document.getElementById('roles').innerHTML = ROLES.map(([k, t]) => `<button data-role="${k}" aria-pressed="${S.role === k}">${t}</button>`).join('');
    document.getElementById('tabbar').innerHTML = STEPS.map(([n, t]) => `<button data-go="${n}" class="${S.step === n ? 'on' : ''}" ${n > 1 && !MODEL ? 'disabled' : ''}><b>${n}</b><span>${t.replace('3D에서 ', '')}</span></button>`).join('');
  }
  function render() {
    renderTop();
    if (S.step !== 2 && viewer) { viewer.dispose(); viewer = null; }
    if (S.step === 1) step1();
    else if (S.step === 2) step2();
    else step3();
    save();
  }
  function go(n) { if (n > 1 && !MODEL) return; pickingDrawing = false; S.step = n; S.tool = null; S.moving = false; roadDraft = null; render(); window.scrollTo(0, 0); }

  // ------------------------------------------------------------ 1. 도면 올리기
  function step1() {
    if (!MODEL || pickingDrawing) {
      $app.innerHTML = `<section class="f-hero">
        <div class="f-hero-text">
          <h1>조경 도면 올리기</h1>
          <p class="f-lead">DWG·DXF를 올리면 3D로 세워 보고, 현장에서 고친 내용은 수정 도면·준공도면으로 받음</p>
          <div class="f-drop" id="drop">
            <input type="file" id="file" accept=".dxf,.dwg,.json,.zip,.shp,.dbf,.shx,.prj,.cpg" multiple hidden>
            <p><b>파일을 여기에 끌어 놓기</b><br><span class="muted small">배경도·식재·시설 도면을 여러 장 한 번에. 수치지도(zip·SHP·DXF)를 같이 올리면 땅 높이도 반영</span></p>
            <div class="f-drop-btns"><button class="btn primary f-pick" data-act="pick">파일 고르기</button><button class="btn" data-act="sampleset">예시 단지 묶음 3장</button><button class="btn" data-act="sampleset" data-set="old-before">노후 단지 현황</button><button class="btn" data-act="sampleset" data-set="old-plan">노후 단지 → 계획 자동 생성</button><button class="btn" data-act="sampleset" data-set="old-after">노후 단지 리모델링 계획 (손 도면)</button><button class="btn" data-act="sample">예시 광장 1장</button></div>
          </div>
          ${MODEL ? '<button class="btn" data-act="cancel-reopen">현재 도면으로 돌아가기</button>' : ''}
          ${savedProjects.length ? `<details class="f-group" open><summary>저장한 단지 열기</summary><ul class="f-files">${savedProjects.map(p =>
            `<li><button class="link" data-project-open="${esc(p.id)}">${esc(p.name)}</button></li>`).join('')}</ul></details>` : ''}
          ${msg ? `<p class="f-msg warn">${esc(msg)}</p>` : ''}
          <p class="small muted f-privacy">도면은 이 기기 브라우저 안에서만 읽음. 서버로 보내지 않음</p>
        </div>
        <figure class="f-hero-fig"><img src="static/sample/preview.svg" alt="예시 도면: 단지 중앙광장 48m×32m" onerror="this.parentElement.remove()"><figcaption class="small muted">예시 도면: 가상의 단지 중앙광장 48m × 32m</figcaption></figure>
      </section>
      ${whenStrip()}`;
      const drop = document.getElementById('drop'), file = document.getElementById('file');
      file.onchange = () => file.files.length && readFiles(file.files);
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files.length) readFiles(e.dataTransfer.files); };
      return;
    }
    const objs = CUR.objects.filter((o) => !o.deleted && o.origin === 'design');
    const n = (f) => objs.filter(f).length;
    const warn = [];
    if (MODEL.boundaryGuessed) warn.push('대지 경계 레이어 없음: 도면 전체 범위를 대지로 봄');
    if (!MODEL.areas.some((a) => a.cls === 'planting')) warn.push('식재지 레이어 없음: 조경면적·식재 수량 검토 불가');
    const unknown = MODEL.layers.filter((l) => l.cls === 'other' && l.count);
    const docs = MODEL.docs || [];
    $app.innerHTML = `<div class="page-title"><div><h1>${esc(S.name || '도면')}</h1><p class="muted">레이어 이름으로 자동 구분한 결과. 맞으면 바로 3D로 넘어가면 됨</p></div>
        <div class="f-title-btns"><button class="btn" data-act="reopen">다른 도면</button><button class="btn" data-act="addfile">도면 더하기</button><button class="btn primary" data-go="2">3D로 보기 →</button></div></div>
      <input type="file" id="file" accept=".dxf,.dwg,.json,.zip,.shp,.dbf,.shx,.prj,.cpg" multiple hidden>
      ${msg ? `<p class="f-msg warn">${esc(msg)}</p>` : ''}
      <div class="f-load">
        <div class="f-sheet">${PL.planSvg(CUR, { mode: 'design', title: '원 설계 도면' })}</div>
        <div class="f-recog">
          <dl class="f-facts">
            <div><dt>대지</dt><dd>${CK.site_m2}㎡</dd></div>
            <div><dt>식재지</dt><dd>${CK.planting_m2}㎡</dd></div>
            <div><dt>교목</dt><dd>${CK.trees}주 <small>상록 ${CK.evergreen}</small></dd></div>
            <div><dt>관목</dt><dd>${CK.shrubs}주 <small>관목군 ${CK.shrubmass_m2}㎡</small></dd></div>
            <div><dt>시설물</dt><dd>${n((o) => o.cat === 'facility')}개</dd></div>
            <div><dt>매설물</dt><dd>${n((o) => o.cat === 'obstacle')}곳</dd></div>
          </dl>
          <p class="small muted f-anchor">현장 앵커 ${ANCHORS ? `시설 ${(ANCHORS.objects || []).length} · 통로 ${(ANCHORS.passages || []).length} · 옹벽 ${(ANCHORS.retaining || []).length}${ANCHORS.terrain ? ' · 지형 격자' : ''}${ANCHORS.mapRoads ? ` · 주변 도로 ${ANCHORS.mapRoads.length}` : ''}` : '없음 · 출입구·문주 위치 파일(.json)은 도면 더하기로 추가'}</p>
          <p class="small muted f-anchor">지형 ${ANCHORS && ANCHORS.terrain ? esc(((ANCHORS._mapReport && ANCHORS._mapReport.text) || '지형 격자 (앵커)').split(' · ')[0].replace(/^지형: /, '')) : '평지 · 수치지도(zip·SHP·DXF)를 도면 더하기로 올리면 땅 높이 반영'}</p>
          ${docs.length > 1 ? `<ul class="f-files">${docs.map((d) => `<li><b>${esc(d.name)}</b><span class="small muted">${[d.xf && '배경도 · 외부참조로 합침', d.n && `객체 ${d.n}`, d.a && `구역 ${d.a}`].filter(Boolean).join(' · ') || '표기만 (3D 객체 없음)'}</span></li>`).join('')}</ul>` : ''}
          ${(MODEL.missingXrefs || []).length ? `<p class="f-msg small">외부참조 ${MODEL.missingXrefs.map(esc).join(', ')} 파일 없음 · 함께 올리면 반영됨 (도곽·열쇠도면이면 없어도 됨)</p>` : ''}
          <p class="small muted">단위 ${MODEL.units} · 레이어 ${MODEL.layers.length}개 · ${DOC.enc === 'euc-kr' ? '한글 cp949' : 'UTF-8'}${MODEL.speciesBlocks ? ` · 수종 표기 연결 ${MODEL.speciesBlocks}종` : ''}</p>
          ${warn.map((w) => `<p class="f-msg warn small">${esc(w)}</p>`).join('')}
          ${((ANCHORS && ANCHORS._mapReport && ANCHORS._mapReport.skipped) || []).map((w) => `<p class="f-msg small">수치지도 · ${esc(w)}</p>`).join('')}
          ${CONF.length ? `<p class="f-msg small">원 설계에서 이미 ${[(n => n && `충돌 ${n}건`)(CONF.filter((c) => c.sev === '충돌').length), (n => n && `주의 ${n}건`)(CONF.filter((c) => c.sev !== '충돌').length)].filter(Boolean).join(' · ')} 확인 · 2단계에서 위치 표시</p>` : ''}
          <details class="f-layers" ${unknown.length ? 'open' : ''}><summary>레이어 구분 고치기${unknown.length ? ` · 구분 못 한 레이어 ${unknown.length}개` : ''}</summary>
            <table><thead><tr><th>레이어</th><th>개수</th><th>구분</th></tr></thead><tbody>
            ${MODEL.layers.filter((l) => l.count).map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${l.count}</td><td><select data-layer="${esc(l.name)}">${Object.entries(C.LAYER_CLASSES).map(([k, t]) => `<option value="${k}" ${l.cls === k ? 'selected' : ''}>${t}</option>`).join('')}</select></td></tr>`).join('')}
            </tbody></table>
            ${S.changes.length ? '<p class="small muted">변경 기록의 원본 객체를 확인할 수 있으면 레이어 구분을 변경합니다.</p>' : ''}
          </details>
        </div>
      </div>`;
    { const f2 = document.getElementById('file'); if (f2) f2.onchange = () => f2.files.length && readFiles(f2.files, true); }   // 도면 더하기·현장 앵커(.json) 파일
  }
  // 언제 쓰나: 단지 생애 흐름에서 이 서비스를 쓰는 시점
  const WHEN = [
    ['신축 · 설계·시공 이전', 'on', '설계 대안 비교, 입주 예정자·고객 의견(VoC) 반영'],
    ['분양설명회', 'ask', '입주민 의견 반영 절차 확인 중'],
    ['시공', 'also', '현장 변경을 3D로 보고 도면에 반영 · 준공도면'],
    ['입주 직후', 'off', '하자 보수 단계'],
    ['기존 단지 · 개선·리모델링', 'on', '노후 조경 개선 의사결정: 입주자대표회의·관리주체와 입주민 의견'],
  ];
  function whenStrip() {
    const tag = { on: '쓰는 시점', also: '함께 씀', ask: '확인 중', off: '' };
    return `<section class="f-when" aria-label="쓰는 시점"><h2>언제 쓰나</h2>
      <ol>${WHEN.map(([t, k, d]) => `<li class="${k}"><b>${t}</b>${tag[k] ? `<span class="f-when-tag">${tag[k]}</span>` : ''}<small>${d}</small></li>`).join('')}</ol>
      <p class="small muted">핵심 사용자: 조경 설계·시공 담당 · 의사결정 참여: 입주자대표회의·관리주체 · 최종 수혜: 입주민</p></section>`;
  }

  // 여러 장: 같은 이름은 새 파일로 바꿈. append면 지금 묶음에 더함
  // 수치지도·지적 파일: zip·SHP 묶음, 수치지도 DXF(레이어가 지형지물 코드). 도면 DXF와는 내용으로 구분
  const MAP_EXT = /\.(zip|shp|dbf|shx|prj|cpg)$/i;
  async function splitMaps(list) {
    const maps = [], rest = [];
    for (const f of list) {
      if (MAP_EXT.test(f.name)) { maps.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }); continue; }
      if (/\.dxf$/i.test(f.name)) {
        const data = new Uint8Array(await f.arrayBuffer()), MD = await import('./mapdata.js');
        if (MD.isMapDxf(new TextDecoder('euc-kr').decode(data.subarray(0, 400000)))) { maps.push({ name: f.name, data }); continue; }
      }
      rest.push(f);
    }
    return { maps, rest };
  }
  // 도면과 맞춰 지형 격자·지적선을 만들어 앵커에 넣음 (이 브라우저 저장소에만)
  async function applyMaps(mfiles) {
    busy('수치지도 읽는 중'); await tick();
    const MD = await import('./mapdata.js');
    const { maps, parcels } = await MD.ingest(mfiles);
    busy('도면과 지도 맞추는 중'); await tick();
    const tr = MD.buildTerrain(MODEL, maps), pr = MD.buildParcels(MODEL, parcels, tr.xform), rr = MD.buildRoads(MODEL, maps, tr.xforms), sum = MD.summary(tr.report, pr.report, rr.report);
    ANCHORS = { ...(ANCHORS || {}) };
    if (tr.terrain) ANCHORS.terrain = tr.terrain;
    if (pr.parcels) ANCHORS.parcels = pr.parcels;
    if (rr.roads) ANCHORS.mapRoads = rr.roads;   // 단지 둘레 도로 (roads.js fromMap이 차로·보도·교차로로 만듦. streets[].road보다 먼저)
    ANCHORS._mapReport = { text: sum.text || (ANCHORS.terrain ? '지형 격자 (이전 자료)' : ''), skipped: sum.skipped };
    if (!tr.terrain && !pr.parcels && !rr.roads && !sum.skipped.length) ANCHORS._mapReport.skipped = ['읽을 수 있는 등고선·건물·지적이 없음 (수치지도 Ver2.0 zip·SHP 또는 v1.0 DXF)'];

  }
  let openingDrawing = false;
  async function readFiles(list, append = false) {
    if (openingDrawing) return;
    openingDrawing = true;
    msg = null;
    try {
      await projectContext?.pending;
      if (append && projectContext?.stale) throw new Error('이 단지의 최신 기록을 먼저 열어 주세요.');
      busy('파일 살펴보는 중'); await tick();
      const { maps, rest } = await splitMaps(list);
      const drawings = rest.filter(f => /\.(dxf|dwg)$/i.test(f.name));
      const anchorFile = rest.find(f => /\.json$/i.test(f.name));
      let anchors = append || !drawings.length ? ANCHORS : null;
      if (anchorFile) {
        try { anchors = JSON.parse(await anchorFile.text()); }
        catch (e) { msg = `앵커 파일을 읽지 못함 (${e.message})`; }
      }

      if (drawings.length) {
        const files = append ? FILES.slice() : [];
        for (const file of drawings) {
          const name = file.name.replace(/\.(dxf|dwg)$/i, '');
          busy(`${name} 읽는 중`); await tick();
          let input = new Uint8Array(await file.arrayBuffer());
          if (/\.dwg$/i.test(file.name) || isDwg(input)) {
            busy(dwgLib ? `${name} DWG → DXF 변환 중` : `DWG 변환기 준비 중 (처음 한 번 약 8MB) · ${name}`); await tick();
            input = await dwgToDxf(input);
          }
          const index = files.findIndex(f => f.name.toLowerCase() === name.toLowerCase());
          if (index >= 0) files[index] = { name, input }; else files.push({ name, input });
        }
        files.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
        busy('도면 합치는 중'); await tick();
        openSet(files, null, { fresh: !append || !MODEL, anchors });
      } else if (!maps.length && !anchorFile) {
        throw Error('DWG·DXF 도면을 선택해 주세요.');
      } else if (!MODEL) {
        throw Error('수치지도와 현장 앵커는 도면과 함께 올려 주세요.');
      } else {
        ANCHORS = anchors;
        invalidateViewer();
      }

      if (maps.length) {
        try { await applyMaps(maps); }
        catch (e) { msg = `수치지도를 읽지 못함 (${e.message})`; }
      }
      recompute();
      await storeFiles();
    } catch (e) {
      msg = `파일을 열지 못했습니다. ${e.message}`;
    } finally {
      openingDrawing = false; busy(null); render();
    }
  }
  // 가상 예시 단지: 배경도 + 식재계획도 + 시설물계획도 (외부참조로 묶인 실무 구성)
  // 가상 노후 단지 (1990년 준공 가정) 전후: 현황 / 리모델링 조경 계획 (tools/make_old_set.py)
  //   단지 설정도 함께: 504세대, 보유 차량 세대당 1.25대 (주차면 0.84대/세대라 현황은 차로에 이중주차, 계획은 지하주차장), 준공 1990 (구축 외벽)
  //   예시 앵커: 단지 밖 도로 (남쪽 왕복 4차로, 서쪽·북쪽 왕복 2차로) → 보행 분석·경계 처리
  const SAMPLE_WALK = {
    exampleWalk: true,
    mapRoads: [{ pts: [[-6, -50], [-6, 130]], width: 8, lanes: 2, edge: [4, 4], walk: [3, 3] }],
    objects: [{ type: 'pedgate', x: 0, y: 40 }],
  };
  const OLD_WALK = {
    exampleWalk: true,
    oldEntries: true,
    mapRoads: [
      { pts: [[-150, -12], [-8, -12]], width: 20, lanes: 4, edge: [10, 10], walk: [3, 3] },
      { pts: [[-8, -12], [380, -12]], width: 20, lanes: 4, edge: [10, 10], walk: [3, 3] },
      { pts: [[-8, -12], [-8, 178]], width: 12, lanes: 2, edge: [6, 6], walk: [3, 3] },
      { pts: [[-8, 178], [-8, 330]], width: 12, lanes: 2, edge: [6, 6], walk: [3, 3] },
      { pts: [[-8, 178], [380, 178]], width: 12, lanes: 2, edge: [6, 6], walk: [3, 3] },   // 북쪽 이면도로 (북쪽 보행 쪽문이 닿는 길)
    ],
  };
  // 노후 단지 현황: 중앙 도로는 왕복 4차로(3m × 4) + 양쪽 갓길 주차 (단지 안 도로라도 차선 표시). 남쪽 끝은 큰길 중심선(y=-12) 위 점에서 시작해 T자 교차로로 이어짐
  const OLD_WALK_BEFORE = { ...OLD_WALK, roads: { nodes: [{ id: 'cmA', x: 94.5, y: -12 }, { id: 'cmB', x: 94.5, y: 158.9 }],
    edges: [{ id: 'main', a: 'cmA', b: 'cmB', spec: { cls: 'complex', fwd: 2, bwd: 2, laneW: 3.0, sidewalk: [0, 0], markings: true }, park: true }] } };
  const SETS = {
    set: { dir: 'set', names: ['BASE', 'L-01 식재계획도', 'L-02 시설물계획도'], label: '예시 단지 조경 도면 묶음', anchors: SAMPLE_WALK },
    'old-before': { dir: 'old/before', names: ['BASE', 'L-01 식재현황도', 'L-02 시설물현황도'], label: '가상 노후 단지 현황 (1990년 준공 가정)', anchors: OLD_WALK_BEFORE, site: { households: 504, carsPer: 1.25, built: 1990 } },
    'old-plan': { dir: 'old/before', names: ['BASE', 'L-01 식재현황도', 'L-02 시설물현황도'], label: '가상 노후 단지 → 리모델링 계획 자동 생성', anchors: OLD_WALK, plan: true, site: { households: 504, carsPer: 1.25, built: 1990, remodeled: true } },
    // 주민 계획안 비교(static/resident.html#plans)의 3D 버튼이 여는 대안: 같은 현황에서 계획 방향만 다름
    'old-plan-play': { dir: 'old/before', names: ['BASE', 'L-01 식재현황도', 'L-02 시설물현황도'], label: '가상 노후 단지 → 계획 자동 생성 (놀이 중심안)', anchors: OLD_WALK, plan: 'play', site: { households: 504, carsPer: 1.25, built: 1990, remodeled: true } },
    'old-plan-green': { dir: 'old/before', names: ['BASE', 'L-01 식재현황도', 'L-02 시설물현황도'], label: '가상 노후 단지 → 계획 자동 생성 (녹지·휴게 중심안)', anchors: OLD_WALK, plan: 'green', site: { households: 504, carsPer: 1.25, built: 1990, remodeled: true } },
    'old-after': { dir: 'old/after', names: ['BASE', 'L-01 식재계획도', 'L-02 시설물계획도'], label: '가상 노후 단지 리모델링 조경 계획', anchors: OLD_WALK, site: { households: 504, carsPer: 1.25, built: 1990, remodeled: true } },
  };
  async function openExample(loadFiles, title, { anchors = null, site = {}, plan = null } = {}) {
    if (openingDrawing) return false;
    openingDrawing = true;
    msg = null;
    try {
      await projectContext?.pending;
      busy('예시 도면 읽는 중'); await tick();
      if (plan) await loadPlanLib();
      openSet(await loadFiles(), title, { fresh: true, anchors, site, plan });
      await storeFiles();
      return true;
    } catch (e) {
      msg = `예시 도면을 열지 못했습니다. ${e.message}`;
      return false;
    } finally {
      openingDrawing = false; busy(null); render();
    }
  }
  async function sampleFile(url, name) {
    const res = await fetch(url);
    if (!res.ok) throw Error(`${name} 다운로드 실패 (${res.status})`);
    return { name, input: new Uint8Array(await res.arrayBuffer()) };
  }
  function openSampleSet(key = 'set') {
    const sample = SETS[key];
    return openExample(
      () => Promise.all(sample.names.map(name => sampleFile(`static/sample/${sample.dir}/${encodeURIComponent(name)}.dxf`, name))),
      sample.label, sample,
    );
  }
  const openSample = () => openExample(
    async () => [await sampleFile('static/sample/sample_site.dxf', '예시단지 중앙광장 조경 계획도')],
    '예시단지 중앙광장 조경 계획도',
  );

  // ------------------------------------------------------------ 2. 3D에서 보고 고치기
  const floorSet = () => C.PROFILE.floorBy[S.profile.kind] || C.PROFILE.floorBy.apt;
  const floorOf = () => { const f = floorSet().opts, o = f.find((q) => q[0] === S.profile.floor) || f[Math.min(1, f.length - 1)]; return o[2]; };
  function step2() {
    if (!document.getElementById('stage')) {
      $app.innerHTML = `<div class="f-work">
        <section class="f-stage">
          <div class="f-canvas-wrap"><div class="f-canvas" id="stage"><p class="viewer-msg">3D 불러오는 중…</p></div>
          <div class="f-stats f-stats-over" id="status"></div>
          <div class="f-views" id="views"></div>
          <label class="f-analysis-mode" hidden>분석 보기 <select id="analysis-mode">
            <option value="">기본 3D</option>
            <optgroup label="환산 일조시간"><option value="spring">봄 일조 · 3월 21일</option><option value="summer">여름 일조 · 6월 21일</option><option value="winter">겨울 일조 · 12월 21일</option></optgroup>
            <optgroup label="현관 → 외부 보도"><option value="walk">보행 동선</option><option value="accessible">무장애 동선</option></optgroup>
          </select></label>
          <div id="solar-detail" class="f-solar-detail f-bubble" role="dialog" aria-label="일조 결과" hidden></div>
          <div id="walk-detail" class="f-walk-detail f-bubble walk" role="dialog" aria-label="동선 안내" hidden></div></div>
          <p id="analysis-legend" class="small" role="status" hidden></p>
          <p class="f-hint" id="hint"></p>
          <p class="f-basis small muted">치수와 위치는 도면 값 그대로 · 나무는 심을 때 규격 높이라 자라면 더 커짐</p>
        </section>
        <aside class="f-side" id="side"></aside>
      </div>`;
      loadViewer();
    }
    renderStatus(); renderViews(); renderSide();
  }
  // 단지 종류: 상단 탭 대신 도면에서 자동 판정 (cad.js detectKind). 사람이 고친 값은 단지 설정의 선택 칸에서, 그 도면에 한해 유지
  let KIND_AUTO = { kind: 'apt', label: '아파트 단지', why: '' };
  function setKind(v) {
    const P = S.profile; P.kind = v;
    if (!floorSet().opts.some((o) => o[0] === P.floor)) P.floor = null;   // 상가·주택에는 고층이 없음
    if (S.tool && !C.TYPES[S.tool].kinds.includes(v)) S.tool = null;
  }
  let viewerRequest = 0, viewerGates, keepView = null;
  function invalidateViewer() {
    viewerRequest++;
    if (viewer) viewer.dispose();
    viewer = null;
    document.getElementById('stage')?.remove();
  }
  // 3D를 다시 만들어야 하는 변경: 문주(출입구 경로)·현장 도로(도로망·구획)
  const gateKey = (m) => JSON.stringify([m.objects.filter((o) => !o.deleted && /^(pedgate|gate)$/.test(o.type)).map((o) => [o.type, o.x, o.y]), (m.roads || []).filter((r) => !r.deleted).map((r) => [r.id, r.kind, r.pts])]);
  async function loadViewer() {
    const request = ++viewerRequest, box = document.getElementById('stage');
    viewerFailed = false;
    try {
      view3d = view3d || await import('./site3d.js');
      if (S.step !== 2 || request !== viewerRequest || document.getElementById('stage') !== box) return;
      if (viewer) { viewer.dispose(); viewer = null; }
      box.innerHTML = '';
      viewer = view3d.mount(box, { model: CUR, conflicts: ACTION(), selected: S.sel, onPick, onHover, kind: S.profile.kind, present: S.present, anchors: ANCHORS, parcels: S.parcelsOn !== false, cars: { perHousehold: S.site.carsPer, households: S.site.households }, built: S.site.built, remodeled: !!S.site.remodeled });
      viewerGates = gateKey(CUR);
      drawDraft();
      if (keepView && keepView !== 'oblique') { keepView === 'floor' ? viewer.setView('floor', floorOf()) : viewer.setView(keepView); setTimeout(renderViews, 0); }
      keepView = null;
      if (S.present) viewer.setPresent(true);
      if (viewer.zoneConflicts(CUR).length || viewer.fire()?.placed) refresh();   // 규칙 배치·앵커 충돌을 개수·목록·3D 표시에 더함
      renderOverlay();
    } catch (e) {
      console.error('3D 열기 실패', e);   // 화면에는 짧은 안내만, 원인은 콘솔에
      if (request !== viewerRequest || document.getElementById('stage') !== box) return;
      viewerFailed = true;
      box.innerHTML = '<p class="viewer-msg">이 기기에서는 3D를 열 수 없음. 인터넷 연결을 확인해 주세요.</p>';
      renderOverlay();
    }
  }
  function refresh(opts = {}) {
    recompute();
    if (viewer && viewerGates !== gateKey(CUR)) {
      keepView = viewer.view(); viewer.dispose(); viewer = null; loadViewer();   // 도로·문주가 바뀌어 3D를 다시 만들어도 보던 시점은 그대로
    } else if (viewer) viewer.update(CUR, { conflicts: ACTION(), selected: S.sel });   // 3D 링은 고칠 것만 (원 설계 참고는 검토 탭에서)
    renderStatus(); renderSide(opts); save();
  }
  function renderStatus() {
    const el = document.getElementById('status'); if (!el) return;
    el.hidden = !!S.present;   // 발표 보기에서는 3D 위 숫자 카드를 숨김
    const A = ACTION(), hard = A.filter((c) => c.sev === '충돌').length, soft = A.filter((c) => c.sev === '주의' && !c.clearance).length, bad = badCount();   // 현장 변경·도면 현장 차이만 (원 설계·숨김 항목은 검토 탭 '원 설계 참고')
    const cell = (n, label, cls, tab, jump) => `<button class="f-stat ${cls}" data-tab="${tab}"${jump ? ` data-jumpto="${jump}"` : ''}><b>${n}</b><span>${label}</span></button>`;
    el.innerHTML = cell(hard, '충돌', hard ? 'bad' : 'ok', 'review', 'rev-fix') + cell(soft, '확인', soft ? 'mid' : 'ok', 'review', 'rev-fix') + cell(bad, '기준 미달', bad ? 'bad' : 'ok', 'review', 'rev-law') + cell(S.changes.length, '현장 변경', S.changes.length ? 'info' : '', 'edit');
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = S.tool ? `${C.TYPES[S.tool].label}: 놓을 자리를 누름 · 다시 누르면 계속 놓음` : S.moving ? `${S.sel}: 옮길 자리를 누름` : (matchMedia('(pointer: fine)').matches ? '객체를 누르면 선택 · 끌어서 돌리기, 휠로 확대 · WASD 이동, Q/E 높이, 화살표 둘러보기(고른 객체는 옮기기), Shift 빠르게' : '객체를 누르면 선택 · 끌어서 돌리기, 두 손가락으로 확대');
  }
  let overlayRequest = 0, viewerFailed = false;
  let walkTarget = null, walkBase;
  // 일조 말풍선: 3D를 누른 화면 자리(캔버스 기준). 화면을 끌거나 확대하면 닫음
  let solarAt = null, lastTap = null, walkAt = null;
  document.addEventListener('pointerup', (e) => { const w = e.target.closest && e.target.closest('#stage'); if (w) { const r = (w.closest('.f-canvas-wrap') || w).getBoundingClientRect(); lastTap = { x: e.clientX - r.left, y: e.clientY - r.top }; } }, true);   // 말풍선 틀(캔버스 틀) 기준 좌표
  const closeBubble = () => {
    if (solarAt) { solarAt = null; const d = document.getElementById('solar-detail'); if (d) d.hidden = true; }
    if (walkAt) { walkAt = null; renderOverlay(); }   // 동선 말풍선은 왼쪽 아래 카드로 돌아감
  };
  let dragFrom = null;
  document.addEventListener('pointerdown', (e) => { dragFrom = e.target.closest && e.target.closest('#stage') ? [e.clientX, e.clientY] : null; }, true);
  document.addEventListener('pointermove', (e) => { if (dragFrom && e.buttons && Math.hypot(e.clientX - dragFrom[0], e.clientY - dragFrom[1]) > 8) { dragFrom = null; closeBubble(); } }, true);
  document.addEventListener('wheel', (e) => { if (e.target.closest && e.target.closest('#stage')) closeBubble(); }, { capture: true, passive: true });
  // 일조 말풍선 내용: 계절 띠 · 대상 이름과 층 · 8방위 장미(꽃잎 길이·색 = 시간) + 방위별 막대 · 외벽·옥상 평균 칩
  const SUN_SEASON = { spring: ['봄', '3월 21일', '일출~일몰'], summer: ['여름', '6월 21일', '10~16시'], winter: ['겨울', '12월 21일', '9~15시'] };
  const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  const sunColor = (f) => `rgb(${Math.round(36 + f * 212)},${Math.round(60 + f * 156)},${Math.round(115 - f * 35)})`;   // 지면 일조 지도와 같은 색 (남색 0 → 노랑 최대)
  const hrs = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}시간`);
  function sunRose(vals, day) {   // vals[8] (null이면 그 방위 벽 없음), 북이 위
    const R = 34, c = 40, wedge = (d, f) => { const a0 = (d * 45 - 22.5 - 90) * Math.PI / 180, a1 = (d * 45 + 22.5 - 90) * Math.PI / 180, r = 6 + (R - 6) * f;
      return `<path d="M${c},${c} L${(c + r * Math.cos(a0)).toFixed(1)},${(c + r * Math.sin(a0)).toFixed(1)} A${r.toFixed(1)},${r.toFixed(1)} 0 0 1 ${(c + r * Math.cos(a1)).toFixed(1)},${(c + r * Math.sin(a1)).toFixed(1)} Z" fill="${sunColor(f)}" stroke="#fff" stroke-width="1"/>`; };
    return `<svg class="f-rose" viewBox="0 0 80 80" width="80" height="80" aria-hidden="true"><circle cx="${c}" cy="${c}" r="${R}" fill="#f4f1e6"/><circle cx="${c}" cy="${c}" r="${R / 2}" fill="none" stroke="#e2dccb"/>${vals.map((v, d) => (v == null ? '' : wedge(d, day ? Math.min(1, v / day) : 0))).join('')}<text x="${c}" y="9" text-anchor="middle">N</text></svg>`;
  }
  function sunBubble(sol, season, target, floor) {
    const r = sol.receivers, nb = r.buildings.length; if (!nb && !r.tops.length) return '';
    const day = sol.periods[season].daylight, [sn, date, span] = SUN_SEASON[season];
    const opts = (items, off) => items.map((o, i) => `<option value="${i + off}"${i + off === target ? ' selected' : ''}>${esc(o.name || [o.id, o.label].filter(Boolean).join(' ') || '상단 표본 ' + (i + 1))}</option>`).join('');
    const head = `<div class="f-sb-head"><span>☀️ <b>${sn}</b> · ${date} · ${span}</span><button class="f-bubble-x" data-act="solar-close" aria-label="닫기">×</button></div>`;
    const pick = `<label>대상 <select id="solar-target"><optgroup label="건물">${opts(r.buildings, 0)}</optgroup><optgroup label="수목·시설 상단">${opts(r.tops, nb)}</optgroup></select></label>`;
    const bar = (label, v) => `<div class="f-sb-bar"><span>${label}</span><i><em style="width:${day ? Math.round(Math.min(1, (v || 0) / day) * 100) : 0}%;background:${sunColor(day ? Math.min(1, (v || 0) / day) : 0)}"></em></i><b>${hrs(v)}</b></div>`;
    const b = r.buildings[target];
    if (!b) {
      const o = r.tops[target - nb]; if (!o) return head;
      const v = r.periods[season][o.probe];
      return `${head}<div class="f-sb-title"><strong>${esc(o.label || o.id || '수목·시설')} 상단</strong><span>높이 ${o.h.toFixed(1)}m</span></div><div class="f-sb-ctl">${pick}</div>${bar('상단', v)}<p class="f-sb-foot">하루 일조 가능 ${day}시간 기준</p>`;
    }
    const sum = b.summary[season], level = Math.min(b.floors, Math.max(1, floor)), vals = sum.floors[level - 1];
    const name = /^\d+$/.test(String(b.name)) ? `${b.name}동` : b.name;   // 도면 동 이름이 숫자뿐이면 '동'을 붙임
    const rows = vals.map((v, d) => (v == null ? '' : bar(`${DIRS[d]}향`, v))).join('');
    return `${head}<div class="f-sb-title"><strong>${esc(name)} ${level}층</strong><span>${b.assumed ? '층수 추정 · ' : ''}${b.floors}층 건물</span></div>
      <div class="f-sb-ctl">${pick}<label>층 <select id="solar-floor">${sum.floors.map((_, i) => `<option value="${i + 1}"${level === i + 1 ? ' selected' : ''}>${i + 1}층</option>`).join('')}</select></label></div>
      <div class="f-sb-body">${sunRose(vals, day)}<div class="f-sb-bars">${rows}</div></div>
      <div class="f-sb-chips"><span>외벽 전체 평균 <b>${hrs(sum.mean)}</b></span><span>옥상 평균 <b>${hrs(sum.roof)}</b></span><span class="muted">하루 일조 가능 ${day}시간</span></div>`;
  }
  // 동선 안내: 머리 띠(보행·무장애) · 현관 이름과 거리 · 우회율·연결 칩 · 사유 · 현관 고르기 · 범례
  function walkBubble(w, accessible, selected, lean = false) {   // lean: 3D에서 누른 자리 말풍선 (고르기·범례 없이)
    if (!w.doors || !w.doors.length) return '';
    const doorName = (d) => [/^\d+$/.test(String(d.building)) ? `${d.building}동` : d.building, `현관 ${d.id + 1}`].filter(Boolean).join(' · ');
    const door = w.doors.find((d) => d.id === selected), m = w.metrics || {}, connected = accessible ? m.bf : m.reached;
    const head = `<div class="f-sb-head wk"><span>🚶 <b>${accessible ? '무장애 동선' : '보행 동선'}</b> · 현관 → 단지 밖 보도</span>${door ? '<button class="f-bubble-x" data-act="walk-close" aria-label="닫기">×</button>' : ''}</div>`;
    const picker = `<div class="f-sb-ctl"><label for="walk-entrance">경로 보기</label><select id="walk-entrance"><option value="">전체 현관</option>${w.doors.map((d) => `<option value="${d.id}"${d === door ? ' selected' : ''}>${esc(doorName(d))}${accessible && d.bfRelaxed ? ' · 1/12 완화 후보' : ''}</option>`).join('')}</select></div>`;
    const key = w.note ? '' : `<ul class="f-walk-key" aria-label="동선 범례"><li><i class="f-walk-arrow ${accessible ? 'accessible' : ''}">›</i>이동 방향</li><li><i class="f-walk-ring"></i>외부 보도 연결점</li>${connected < w.doors.length ? '<li><i class="f-walk-dot"></i>미연결 현관</li>' : ''}</ul>`;
    if (!door) return `${head}<div class="f-sb-title"><strong>${w.note ? '현관 위치 추정' : `${connected}/${w.doors.length}곳 연결`}</strong><span>${accessible ? (w.hasTerrain && !m.slopeRef ? '폭·계단·기울기 1/18' : w.hasTerrain ? '폭·계단 (경사 참고)' : '폭·계단 · 경사 미확인') : '외부 보도까지'}</span></div>${picker}${key}<p class="f-sb-foot">3D의 현관 번호 표식을 누르면 그 현관 경로와 거리를 보여 줍니다.</p>`;
    // 현관 말풍선: 꼭 필요한 것만 (거리·연결·우회율, 손볼 사유). 지형 추정 단차 설명·우회율 문장·고르기·범례는 빼고 왼쪽 아래 카드에만
    const dist = accessible ? door.bfDistance : door.distance, ok = dist != null, far = door.prd != null && door.prd > 1.6;
    const ACT = accessible ? ['door-closed', 'door-bf-relaxed', 'door-steps', 'door-not-bf', 'door-no-path'] : ['door-closed', 'door-no-path'];
    const reasons = (w.issues || []).filter((i) => i.door === door.id && ACT.includes(i.rule));
    return `${head}<div class="f-walk-result f-sb-title" aria-live="polite"><span class="nm">${esc(doorName(door))}</span><strong>${w.note ? '위치 추정' : ok ? `외부 보도까지 ${dist}m` : '미연결'}</strong></div>
      <div class="f-sb-chips">${ok ? '<span class="good">연결</span>' : '<span class="bad">미연결</span>'}${!accessible && door.prd != null ? `<span class="${far ? 'bad' : ''}" title="공동현관 → 보행 출입구 실제 거리 ÷ 직선 거리 (1.6 넘으면 우회적, 권장 1.2~1.5)">우회율 <b>${door.prd}배</b></span>` : ''}${accessible && door.distance != null && door.bfDistance != null && door.bfDistance > door.distance ? `<span>일반 경로보다 +${Math.round((door.bfDistance - door.distance) * 10) / 10}m</span>` : ''}</div>
      ${reasons.length ? `<ul class="f-walk-issues">${reasons.map((i) => `<li>${esc(i.msg)}</li>`).join('')}</ul>` : ''}${lean ? '' : picker + key}`;
  }
  function placeBubble(el, at) {   // 누른 자리 위(자리가 모자라면 아래)에 꼬리를 달고, 캔버스 밖으로 나가지 않게
    const wrap = el.parentElement, W = wrap.clientWidth, H = wrap.clientHeight;
    el.style.left = '0px'; el.style.top = '0px'; el.classList.remove('below');
    const bw = el.offsetWidth, bh = el.offsetHeight, gap = 14;
    const below = at.y - bh - gap < 8;
    const x = Math.max(8, Math.min(W - bw - 8, at.x - bw / 2)), y = below ? Math.min(H - bh - 8, at.y + gap) : at.y - bh - gap;
    el.style.left = `${x}px`; el.style.top = `${y}px`; el.classList.toggle('below', below);
    el.style.setProperty('--tail', `${Math.max(14, Math.min(bw - 14, at.x - x))}px`);
  }
  let solarTarget = 0, solarFloor = 1, solarSelection, solarBase, pickedSurface, pickedData;
  async function renderOverlay() {
    const control = document.getElementById('analysis-mode'), legend = document.getElementById('analysis-legend');
    if (!control) return;
    const mode = control.value, request = ++overlayRequest;
    const detail = document.getElementById('solar-detail');
    const walkDetail = document.getElementById('walk-detail');
    detail.hidden = true;
    walkDetail.hidden = true;
    legend.hidden = !mode;
    const review = window.AuraSiteReview;
    if (!mode || !review.result) viewer?.setAnalysis(null, '');
    if (!mode) return;
    if (!review.result) legend.textContent = '도면 분석 중…';
    if (!await review.ready(CUR, true) || request !== overlayRequest || !control.isConnected) return;
    const data = review.result;
    if (data !== pickedData) { pickedData = null; pickedSurface = null; }
    if (walkBase !== MODEL) { walkBase = MODEL; walkTarget = null; }
    if (walkTarget != null && !data?.walk.doors?.some(d => d.id === walkTarget)) walkTarget = null;
    viewer?.setAnalysis(data, mode, walkTarget);
    let text;
    if (!data) text = review.failure || '분석 결과를 불러오지 못했습니다.';
    else if (mode === 'walk' || mode === 'accessible') {
      const w = data.walk;
      text = w.note ? (w.doors?.length ? '회색 표식은 추정 현관입니다. ' : '') + w.note :
        `${w.example ? '가상 보도·출입구 · ' : ''}${mode === 'walk' ? `${w.metrics.reached}/${w.doors.length}곳 연결` : review.accessSummary(w)} · 번호 표식을 누르면 현관별 경로를 강조합니다.`;
      walkDetail.innerHTML = walkBubble(w, mode === 'accessible', walkTarget, !!(walkAt && walkTarget != null));
      walkDetail.hidden = !walkDetail.innerHTML;
      // 3D에서 현관 표식을 누르면 그 자리 말풍선, 아니면(전체 보기·목록에서 고름) 캔버스 왼쪽 아래 카드
      const docked = !(walkAt && walkTarget != null);
      walkDetail.classList.toggle('dock', docked);
      if (!walkDetail.hidden) { if (docked) { walkDetail.style.left = ''; walkDetail.style.top = ''; walkDetail.classList.remove('below'); } else placeBubble(walkDetail, walkAt); }
    } else {
      const p = data.solar?.periods[mode];
      text = !p ? data.solarError :
        `${{spring:'일출~일몰', summer:'10~16시', winter:'9~15시'}[mode]} 환산 일조 · 남색 0시간 → 노랑 ${p.daylight}시간 · 지면·외벽·옥상·에셋 표본 · 서울, 도면 위쪽을 북쪽으로 가정`;
      if (p) {
        const r = data.solar.receivers;
        if (solarBase !== MODEL) { solarBase=MODEL; solarTarget=0; solarFloor=1; solarSelection=null; }
        if (solarSelection !== S.sel) {
          solarSelection = S.sel;
          const i = S.sel ? r.tops.findIndex(o=>o.id===S.sel) : -1;
          if (i>=0) { solarTarget=r.buildings.length+i; solarAt = lastTap || solarAt; }   // 나무·시설을 고르면 그 상단 일조를 말풍선으로
        }
        solarTarget=Math.min(solarTarget,Math.max(0,r.buildings.length+r.tops.length-1));
        const html = sunBubble(data.solar, mode, solarTarget, solarFloor);
        detail.innerHTML = html;
        detail.title = '외벽 각 층 중간 높이에서 약 6m 이하 간격으로 햇빛을 계산하고, 같은 방위 표본은 벽 길이로 가중합니다. 창 위치와 실내 채광은 별도입니다.';   // 계산 방법은 마우스를 올렸을 때
        if (pickedData === data && pickedSurface?.target === solarTarget && (pickedSurface.probe != null || pickedSurface.roof)) {
          const value = pickedSurface.roof ? r.buildings[solarTarget].summary[mode].roof : r.periods[mode][pickedSurface.probe];
          if (Number.isFinite(value)) text += ` · 선택한 ${pickedSurface.roof?'옥상':'외벽 구간'} ${value.toFixed(2)}시간`;
        }
        detail.hidden = !html || !solarAt;   // 3D에서 외벽·상단 표식을 눌렀을 때만 그 자리에 말풍선
        if (!detail.hidden) placeBubble(detail, solarAt);
      }
    }
    legend.textContent = viewerFailed ? '3D 표시를 열 수 없습니다. 검토 탭에서 분석을 확인하세요. ' + text : text;
  }
  // 분석 보기: 일조·동선 메뉴 (시점 메뉴와 같은 방식). 고른 값은 숨긴 #analysis-mode에 넣어 분석 표시·범례·검토 탭이 그대로 읽음.
  //  3D 분석 표시는 한 번에 하나라 한쪽을 켜면 다른 쪽은 꺼짐
  const ANALYSIS_MENUS = [
    { key: 'sun', name: '일조', title: '계절별 환산 일조시간 (지면·외벽·시설 상단)', items: [['spring', '봄 · 3월 21일'], ['summer', '여름 · 6월 21일'], ['winter', '겨울 · 12월 21일']],
      icon: '<span class="f-emoji" aria-hidden="true">☀️</span>' },
    { key: 'walk', name: '동선', title: '공동현관 → 단지 밖 보도 경로', items: [['walk', '보행 동선'], ['accessible', '무장애 동선']],
      icon: '<span class="f-emoji" aria-hidden="true">🚶</span>' },
  ];
  const analysisMode = () => (document.getElementById('analysis-mode') || {}).value || '';
  function analysisMenu(M) {
    const cur = analysisMode(), on = M.items.find(([k]) => k === cur);
    const state = on ? on[1].split(' · ')[0].replace(' 동선', '') : '끔';   // 켜져 있으면 아이콘 옆에 지금 값 (여름·보행·무장애)
    return `<div class="f-viewmenu"><button class="f-viewbtn f-iconbtn" aria-haspopup="true" aria-pressed="${!!on}" aria-label="${M.name}: ${state}" title="${M.name}: ${state} · ${M.title}">${M.icon}${on ? `<span class="f-iconstate">${state}</span>` : ''} <span aria-hidden="true">▾</span></button>`
      + `<div class="f-viewlist" role="menu">${M.items.map(([k, t]) => `<button role="menuitemradio" data-analysis="${k}" aria-pressed="${cur === k}" aria-checked="${cur === k}">${t}</button>`).join('')}`
      + `<button role="menuitemradio" class="f-viewpresent" data-analysis="" data-menu="${M.key}" aria-pressed="${!on}" aria-checked="${!on}">끄기</button></div></div>`;
  }
  function setAnalysis(mode) {
    const s = document.getElementById('analysis-mode'); if (!s || s.value === mode) { renderViews(); return; }
    s.value = mode; s.dispatchEvent(new Event('change', { bubbles: true }));   // 기존 처리(syncReview·renderOverlay)를 그대로 탐
  }
  function renderViews() {
    const el = document.getElementById('views'); if (!el) return;
    const cur = viewer ? viewer.view() : 'oblique';
    // 시점 버튼 하나로 묶음: 마우스를 올리거나(키보드·터치는 눌러서 포커스) 아래로 네 시점이 펼쳐짐. 버튼 이름은 지금 시점
    const views = [['oblique', '비스듬히'], ['top', '위에서'], ['eye', '사람 눈높이'], ['floor', `${floorOf()}층${S.profile.kind === 'apt' ? ' 창' : ''}에서`]];
    const now = (views.find(([k]) => k === cur) || views[0])[1];
    //  발표 보기(충돌·선택 표시를 숨기고 천천히 돌아봄)는 시점과 함께 켜고 끄는 모드라 목록 맨 아래 구분선 밑에 따로 둠. 켜짐은 항목 색으로만 표시
    el.innerHTML = `<div class="f-viewmenu"><button class="f-viewbtn" aria-haspopup="true" title="시점 바꾸기">시점: ${now} <span aria-hidden="true">▾</span></button>`
      + `<div class="f-viewlist" role="menu">${views.map(([k, t]) => `<button role="menuitemradio" data-view="${k}" aria-pressed="${cur === k}" aria-checked="${cur === k}">${t}</button>`).join('')}`
      + `<button role="menuitemcheckbox" class="f-viewpresent" data-act="present" aria-pressed="${!!S.present}" aria-checked="${!!S.present}" title="충돌·선택 표시를 숨기고 천천히 돌아봄">발표 보기</button></div></div>`
      + ANALYSIS_MENUS.map(analysisMenu).join('');
  }
  function renderSide(opts = {}) {
    const el = document.getElementById('side'); if (!el) return;
    const tabs = [['option', '옵션'], ['edit', '고치기'], ['review', '검토']];
    el.innerHTML = `${selCard()}<div class="f-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${t}${k === 'review' && ACTION().length ? ` <span class="dot">${ACTION().length}</span>` : ''}</button>`).join('')}</div>
      <div class="f-pane">${S.tab === 'option' ? optionPane() : S.tab === 'edit' ? editPane() : reviewPane()}</div>
      <div class="f-next"><button class="btn primary big" data-go="3">도면 받기 →</button></div>`;
    syncReview();
    renderOverlay();
    if (S.tab === 'review') window.AuraSiteReview.draw(CUR);
    if (opts.focusReason) { const r = el.querySelector('#reason'); if (r) r.focus(); }
  }

  // 옵션: 단지 종류·거주 지역·층·인근 시설·생활 방식 → 추천
  function optionPane() {
    const P = S.profile, PR = C.PROFILE;
    const seg = (key, list, one) => `<div class="f-opts">${list.map(([k, t]) => {
      const on = one ? P[key] === k : (P[key] || []).includes(k);
      return `<button data-prof="${key}" data-v="${k}" aria-pressed="${on}">${t}</button>`;
    }).join('')}</div>`;
    const adv = advice();
    const picked = ['age', 'floor', 'region'].filter((k) => P[k]).length + (P.near || []).length + (P.life || []).length;
    const tagCls = (t) => (t === '기준' ? 'law' : PR.age.opts.some(([, l]) => l === t) || t === '고령자' ? 'age' : '');
    const advN = S.changes.filter((c) => c.op === 'add' && c.adv).length;
    return `<div class="f-optbar"><span class="small muted">${picked ? `옵션 ${picked}개 선택` : '입주민 특성을 고르면 이 도면에 맞춘 추천이 바뀜'}</span><button class="f-jump" data-jump="f-recs">추천 ${adv.length}건 ↓</button></div>
      ${picked || advN ? `<div class="f-resetbar">${picked ? '<button class="btn sm" data-act="profreset">옵션 선택 지우기</button>' : ''}${advN ? `<button class="btn sm" data-act="advreset">반영한 추천 ${advN}개 모두 취소</button>` : ''}</div>` : ''}
      <div class="f-group"><h3>${PR.age.label} <small>입주민 특성</small></h3>${seg('age', PR.age.opts, true)}</div>
      <div class="f-group"><h3>${floorSet().label}</h3>${seg('floor', floorSet().opts, true)}</div>
      <div class="f-group"><h3>${PR.region.label}</h3>${seg('region', PR.region.opts, true)}</div>
      <div class="f-group"><h3>${PR.near.label} <small>여러 개</small></h3>${seg('near', PR.near.opts)}</div>
      <div class="f-group"><h3>${PR.life.label} <small>여러 개</small></h3>${seg('life', PR.life.opts)}</div>
      ${ANCHORS && Array.isArray(ANCHORS.parcels) && ANCHORS.parcels.length ? `<div class="f-group"><h3>지도 표시 <small>수치지도와 함께 올린 지적</small></h3><div class="f-opts"><button data-act="parcels" aria-pressed="${S.parcelsOn !== false}">지적선 (필지 ${ANCHORS.parcels.length}개)</button></div></div>` : ''}
      <div class="f-group" id="f-recs"><h3>추천 ${adv.length}건</h3>
        ${adv.length ? `<ul class="f-advice">${adv.map((a, i) => `<li class="${tagCls(a.tag)}"><span class="tag">${esc(a.tag)}</span><b>${esc(a.title)}</b><p class="small muted">${esc(a.why)}</p>
          <div class="f-adv-btns">${a.act && advDone(a.key) ? `<span class="f-done">반영됨 ${advDone(a.key)}개</span><button class="btn sm" data-advundo="${esc(a.key)}">반영 취소</button>` : a.act ? `<button class="btn sm primary" data-adv="${i}"${a.act.spots.length ? '' : ' disabled'}>도면에 반영 (${a.act.spots.length}곳)</button>` : ''}${a.view ? `<button class="btn sm" data-advview="${a.view}">${a.view}층 시점</button>` : ''}${a.act && !a.act.spots.length && !advDone(a.key) ? '<span class="small muted">빈 자리 없음</span>' : ''}</div></li>`).join('')}</ul>`
        : '<p class="small muted">위 옵션을 고르면 이 도면에 맞춘 추천이 나옴</p>'}
      </div>`;
  }
  // 객체 분류 색: 3D·2D와 같은 계열
  const SW = { tree: 'tree', shrub: 'shrub', facility: 'fac', obstacle: 'obs', building: 'bld', structure: 'fac', art: 'art', road: 'road' };
  const swOf = (t, cat) => (cat === 'shrub' ? 'shrub' : SW[t.ui] || SW[cat] || 'fac');
  const sizeOf = (t) => (t.r && !t.w ? `ø${r1(t.r * 2)}m` : `${r1(t.w)}×${r1(t.d)}m`);
  // 고치기: 추가 목록과 변경 기록 (선택한 객체는 패널 맨 위 카드)
  const ROAD_NOTE = { car: '왕복 2차로 · 단지 안 도로', fire: '편도 1차로 · 소방차 진입', walk: '포장 보행로 · 녹지를 포장으로' };
  function roadPane() {
    const btn = ([k, t]) => `<button data-roadkind="${k}" aria-pressed="${roadDraft?.kind === k}"><i class="f-sw road ${k}"></i><span><b>${t.label}</b><small>폭 ${t.w}m · ${ROAD_NOTE[k]}</small></span></button>`;
    const bar = roadDraft ? `<div class="f-toolbar road"><span><b>${esc(C.ROAD_KINDS[roadDraft.kind].label)}</b> 그리는 중 · 점 ${roadDraft.pts.length}개${roadDraft.pts.length >= 2 ? ` · ${r1(C.roadLen(roadDraft.pts))}m` : ''}<small>3D 바닥을 차례로 누름 · 처음·끝 점은 기존 도로 ${ROAD_SNAP}m 안이면 붙음 · Enter 완료 · Backspace 한 점 빼기 · Esc 그만</small></span>
      <button class="btn sm primary" data-act="road-done"${roadDraft.pts.length < 2 ? ' disabled' : ''}>완료</button><button class="btn sm" data-act="road-back"${roadDraft.pts.length ? '' : ' disabled'}>한 점 빼기</button><button class="btn sm" data-roadkind="">그만</button></div>` : '';
    return `<p class="small muted">그린 도로는 도로망·주차·소방·동선 판정을 다시 계산하고, 겹치는 나무·시설·건물은 충돌로 알림. 덮인 주차면과 식재지는 수량에서 빠짐</p>
      <div class="f-items">${Object.entries(C.ROAD_KINDS).map(btn).join('')}</div>${bar}`;
  }
  function editPane() {
    const items = Object.entries(C.TYPES).filter(([, t]) => t.ui === S.ui && t.kinds.includes(S.profile.kind));
    const cats = [...C.UI_CATS, { key: 'road', label: '도로' }];
    return `<div class="f-group"><h3>추가하기 <small>${S.ui === 'road' ? '종류를 고른 뒤 3D에서 점을 찍음' : '고른 뒤 3D에서 놓을 자리를 누름'}</small></h3>
        <div class="f-cats" role="tablist">${cats.map((c) => `<button role="tab" data-ui="${c.key}" aria-selected="${S.ui === c.key}"><i class="f-sw ${SW[c.key] || 'fac'}"></i>${c.label}</button>`).join('')}</div>
        ${S.ui === 'road' ? roadPane() : (() => {
          const btn = ([k, t]) => `<button data-tool="${k}" aria-pressed="${S.tool === k}"><i class="f-sw ${swOf(t, t.cat)}"></i><span><b>${t.label}</b><small>${sizeOf(t)}</small></span></button>`;
          if (!items.length) return '<div class="f-items"><span class="small muted">이 단지 종류에서 쓰는 항목 없음</span></div>';
          const grps = [...new Set(items.map(([, t]) => t.grp || ''))];
          return grps.map((gname) => `${gname ? `<p class="f-grp">${gname}</p>` : ''}<div class="f-items">${items.filter(([, t]) => (t.grp || '') === gname).map(btn).join('')}</div>`).join('');
        })()}
        ${S.tool ? `<div class="f-toolbar"><span><b>${esc(C.TYPES[S.tool].label)}</b> 놓는 중 · 3D에서 자리를 누름</span><button class="btn sm" data-tool="">그만</button></div>` : ''}
      </div>
      <div class="f-group"><h3>현장 변경 ${S.changes.length}건</h3>${undoBar()}${changeList(true)}</div>`;
  }
  // 선택한 객체 카드: 상태 → 문제 → 바로 고치기 → 옮기기·빼기
  function selCard() {
    const o = S.sel && CUR && CUR.objects.find((q) => q.id === S.sel && !q.deleted);
    if (!o) return '';
    const t = C.TYPES[o.type] || {};
    const last = [...S.changes].reverse().find((c) => c.id === o.id);
    const sc = CONF.filter((c) => c.a === o.id || c.b === o.id);
    const moved = o.moved ? r1(Math.hypot(o.x - o.x0, o.y - o.y0)) : 0;
    const badge = o.origin === 'field' ? ['field', '현장 추가'] : moved ? ['moved', `${moved}m 이동`] : ['design', '원 설계'];
    const name = o.label && o.label !== t.label ? o.label : t.label || o.label;
    const meta = [o.label && o.label !== t.label ? esc(t.label) : null, o.spec ? `${esc(C.specText(o.spec) || '')} <small class="f-spec">${esc(o.spec)}</small>` : null, o.cat === 'tree' || o.cat === 'shrub' ? `수관 ø${r1(o.r ? o.r * 2 : o.w)}m` : o.w ? `${r1(o.w)}×${r1(o.d)}m` : o.r ? `ø${r1(o.r * 2)}m` : null].filter(Boolean).join(' · ');
    const nc = sc.length && o.cat !== 'obstacle' ? C.nearestClear(CUR, o.id, GUIDE, 5, zoneAvoid) : null;
    return `<section class="f-selcard ${sc.some((c) => c.sev === '충돌') ? 'bad' : sc.length ? 'mid' : ''}" aria-label="선택한 객체">
      <header><i class="f-sw ${swOf(t, o.cat)}"></i><div class="f-selname"><b>${esc(name)}</b><span>${esc(o.id)}${meta ? ` · ${meta}` : ''}</span></div>
        <span class="f-badge ${badge[0]}">${badge[1]}</span><button class="f-x" data-act="unsel" aria-label="선택 해제">×</button></header>
      ${sc.length ? `<ul class="f-issues">${sc.map((c) => `<li class="${c.sev === '충돌' ? 'bad' : 'mid'}"><b>${esc(c.kind)}</b> ${esc(c.msg.replace(/^[^:]*: /, ''))}</li>`).join('')}</ul>` : '<p class="f-ok">충돌 없음</p>'}
      ${whatIf(o)}
      ${nc ? `<button class="btn primary f-fix" data-fix="${nc.x},${nc.y}">충돌 없는 자리로 ${nc.d}m 옮기기</button>` : sc.length && o.cat !== 'obstacle' ? '<p class="small muted">5m 안에 충돌 없는 자리 없음 · 직접 옮기거나 빼기</p>' : ''}
      <div class="f-move">
        <div class="f-pad" role="group" aria-label="0.5m씩 옮기기"><button data-nudge="-0.5,0" aria-label="서쪽으로 0.5m">←</button><button data-nudge="0,0.5" aria-label="북쪽으로 0.5m">↑</button><button data-nudge="0,-0.5" aria-label="남쪽으로 0.5m">↓</button><button data-nudge="0.5,0" aria-label="동쪽으로 0.5m">→</button></div>
        <span class="f-step">0.5m씩</span>
      </div>
      <div class="f-acts">
        <button class="btn sm ${S.moving ? 'primary' : ''}" data-act="moving">${S.moving ? '3D에서 자리 누르기…' : '눌러서 옮기기'}</button>
        ${o.origin === 'design' && moved ? '<button class="btn sm" data-act="restore">원위치</button>' : ''}
        <button class="btn sm danger" data-act="del">빼기</button>
      </div>
      ${last ? `<label class="f-reason">변경 사유 · R${last.n}<input id="reason" value="${esc(last.reason || '')}" placeholder="예: 현장 맨홀 확인, 배수 경사"></label>` : ''}
    </section>`;
  }
  function undoBar() {
    if (!S.changes.length) return '';
    return `<div class="f-resetbar"><button class="btn sm" data-act="undo">↶ 마지막 변경 되돌리기</button><button class="btn sm ${resetArm > Date.now() ? 'danger-solid' : 'danger'}" data-act="reset">${resetArm > Date.now() ? `한 번 더 누르면 ${S.changes.length}건 모두 지움` : '처음 상태로'}</button></div>`;
  }
  function changeList(compact) {
    if (!S.changes.length) return '<p class="f-empty">3D에서 객체를 옮기거나 더하면 R1, R2 … 순서로 여기에 남음</p>';
    const rows = C.changeRows(MODEL, S.changes);
    return `<ol class="f-log">${rows.map((r) => `<li><button class="link" data-selid="${esc(r.id)}">R${r.n} ${esc(r.id)}</button> ${esc(r.what)}${r.reason ? ` · <span class="muted">${esc(r.reason)}</span>` : ''}${compact ? '' : ` · ${esc(r.by)}`} <span class="status ${r.approved ? 'good' : 'gray'}">${r.approved ? '승인' : '검토중'}</span>${compact ? ` <button class="link f-undo1" data-undo="${r.n}" aria-label="R${r.n} 취소">취소</button>` : ''}</li>`).join('')}</ol>`;
  }
  // 검토 탭: 맨 위 한눈에 카드 4장(법령·고칠 것·동선 일조·변경 절차) → 질문별 구획. 처음에는 중요한 것만 펼침, 펼침 상태는 S.revOpen에 기억
  //   등급: 미달(법령) · 충돌(겹쳐서 불가) · 확인(사람이 볼 것, sev '주의') · 기록(자동 처리 결과, sev '기록')
  const REV_DEFAULT = { law: true, fix: true, walk: true, design: false, proc: true };
  const revOpen = (k) => ((S.revOpen || {})[k] ?? REV_DEFAULT[k]);
  // 항목: 앞의 객체 번호는 버튼으로, 나머지 설명(무엇과 겹치는지 포함)은 그대로
  const confItem = (c) => `<li class="${c.sev === '충돌' ? 'bad' : c.sev === '기록' ? 'rec' : 'mid'}">${c.a ? `<button class="link" data-selid="${esc(c.a)}">${esc(c.a)}</button> ` : ''}${esc(c.a && c.msg.startsWith(c.a) ? c.msg.slice(c.a.length).trim() : c.msg)}</li>`;
  // 가장 가까운 동 이름 (묶음을 동별로 나눌 때)
  function nearDong(x, y) {
    let best = null, bd = Infinity;
    (MODEL ? MODEL.areas : []).forEach((a, i) => { if (a.cls !== 'building') return; const xs = a.pts.map((q) => q[0]), ys = a.pts.map((q) => q[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, d = Math.hypot(cx - x, cy - y); if (d < bd) { bd = d; best = a.name ? (/동$/.test(a.name) ? a.name : `${a.name}동`) : `${i + 1}번 건물`; } });
    return best || '단지';
  }
  // 종류별 묶음: 묶음마다 건수·원인 칩, 펼치면 8건 넘으면 가까운 동별로 나눔
  function confGroups(arr, open) {
    const m = new Map(); for (const c of arr) { if (!m.has(c.kind)) m.set(c.kind, []); m.get(c.kind).push(c); }
    return [...m].sort((a, b) => b[1].length - a[1].length).map(([kind, list]) => {
      const ce = Object.entries(list.reduce((o, c) => { const k = CAUSE[c.cause] || '원 설계'; o[k] = (o[k] || 0) + 1; return o; }, {}));
      const causes = ce.length > 1 ? ce.map(([k, n]) => `<span class="chip">${esc(k)} ${n}</span>`).join('') : '';   // 원인이 여럿일 때만 칩 (한 가지면 구획 제목이 말해 줌)
      let body;
      if (list.length > 8) {
        const byD = new Map(); for (const c of list) { const d = nearDong(c.x, c.y); if (!byD.has(d)) byD.set(d, []); byD.get(d).push(c); }
        body = [...byD].sort((a, b) => b[1].length - a[1].length).map(([d, l]) => `<details class="f-cdong"><summary>${esc(d)} 주변 ${l.length}건</summary><ul class="f-conf">${l.map(confItem).join('')}</ul></details>`).join('');
      } else body = `<ul class="f-conf">${list.map(confItem).join('')}</ul>`;
      return `<details class="f-cgrp ${list[0].sev === '충돌' ? 'bad' : list[0].sev === '기록' ? 'rec' : 'mid'}"${open ? ' open' : ''}><summary><b>${esc(kind)}</b> ${list.length}건 ${causes}</summary>${body}</details>`;
    }).join('');
  }
  // 동선·일조 카드: 분석이 끝나면(aura-review-done) 이 카드만 다시 그림
  function walkCard() {
    const rv = window.AuraSiteReview && window.AuraSiteReview.result, wm = rv && rv.walk && rv.walk.metrics;
    const terr = rv && rv.walk && rv.walk.hasTerrain;
    const main = wm ? `무장애 ${wm.bf}/${wm.doors}곳` : '분석 전';
    const sub = wm ? `외부 보도 연결 ${wm.reached}/${wm.doors}곳${!terr ? ' · 경사 미확인' : wm.slopeRef ? ` · 경사 반영 ${wm.bfSlope}곳(참고)` : ' · 기울기 1/18'}${wm.bfRelaxed ? ` · 1/12 완화 후보 ${wm.bfRelaxed}곳` : ''}` : '눌러서 분석 칸으로';
    return `<button class="f-rcard ${wm && (wm.bf < wm.doors || !terr) ? 'mid' : wm ? 'ok' : ''}" data-jump="rev-walk"><span class="t">동선·일조</span><b>${main}</b><span class="s">${sub}</span></button>`;
  }
  document.addEventListener('aura-review-done', () => { const c = document.querySelector('.f-rcard[data-jump="rev-walk"]'); if (c) c.outerHTML = walkCard(); });
  function reviewPane() {
    const A = ACTION(), hardL = A.filter((c) => c.sev === '충돌'), checkL = A.filter((c) => c.sev === '주의' && !c.clearance);
    const designL = SHOWN().filter((c) => c.cause === 'design'), hidden = CONF.filter(HIDDEN);
    // 현장 정리 제안: 현장 동선·현관 계단과 겹치는 도면 수목·시설. 도면은 그대로 두고, 제거 변경으로 추가해야 3D·준공 DXF에서 빠짐
    const proposals = A.filter((c) => c.clearance), suggested = proposals.filter((c) => c.a);
    const kinds = (arr) => new Set(arr.map((c) => c.kind)).size;
    const topKind = (arr) => { const m = {}; for (const c of arr) m[c.kind] = (m[c.kind] || 0) + 1; const e = Object.entries(m).sort((a, b) => b[1] - a[1])[0]; return e ? `${e[0]} ${e[1]}건` : ''; };
    const lawItems = [...LAW.groups.flatMap((g) => g.items), ...spacing()];
    const lawBad = lawItems.filter((i) => i.ok === false), firstBad = lawBad[0];
    const lawCheck = lawItems.filter((i) => (i.ok == null) && !needHouseholds(i)).length;   // 확인: 세대수 입력 안내는 빼고
    const card = (jump, title, main, sub, cls) => `<button class="f-rcard ${cls}" data-jump="${jump}"><span class="t">${title}</span><b>${main}</b><span class="s">${sub}</span></button>`;
    const cards = `<div class="f-rcards">
      ${card('rev-law', '법령', `미달 ${badCount()} · 확인 ${lawCheck}`, firstBad ? `${esc(firstBad.label)}${firstBad.margin != null && firstBad.margin < 0 ? ` ${Math.abs(firstBad.margin)}${esc(firstBad.unit || '')} 부족` : ''}` : '미달 없음', badCount() ? 'bad' : 'ok')}
      ${card('rev-fix', '고칠 것', `충돌 ${hardL.length} · 확인 ${checkL.length}`, proposals.length ? `정리 제안 ${proposals.length}건${hardL.length + checkL.length ? ` · 가장 많음 ${esc(topKind([...hardL, ...checkL]))}` : ''}` : A.length ? `가장 많음 ${esc(topKind(A))}` : '현장 변경·도면 현장 차이 없음', hardL.length ? 'bad' : checkL.length || proposals.length ? 'mid' : 'ok')}
      ${walkCard()}
      ${card('rev-proc', '변경 절차', PROC && PROC.tier !== 'none' ? esc(PROC.label) : '변경 없음', S.changes.length ? `현장 변경 ${S.changes.length}건` : '도면 그대로', PROC && PROC.tier === 'permit' ? 'bad' : PROC && PROC.tier === 'report' ? 'mid' : 'ok')}
    </div>`;
    const sec = (k, id, title, small, body) => `<details class="f-rsec" id="${id}" data-rsec="${k}"${revOpen(k) ? ' open' : ''}><summary><h3>${title}${small ? ` <small>${small}</small>` : ''}</h3></summary>${body}</details>`;
    const okN = lawItems.filter((i) => i.ok === true).length, restN = lawItems.filter((i) => i.ok === true || i.ok === 'na' || i.ok === 'ref').length;
    const law = sec('law', 'rev-law', '법령 기준', `미달 ${badCount()} · 확인 ${lawCheck} · 충족 ${okN}`,   // 미달 수는 상단 '기준 미달'과 같은 기준
      `${siteForm()}${lawDiff()}${checksTable(true, 'issues')}<details class="f-fold f-lawall"><summary>충족·참고·해당 없음 ${restN}개까지 전체 보기</summary>${checksTable(true, 'all')}</details>`);
    const byCause = (arr, k) => arr.filter((c) => c.cause === k);
    const fieldL = byCause(A, 'field'), diffL = byCause(A, 'anchor').filter((c) => !c.clearance);
    const fix = sec('fix', 'rev-fix', '고칠 것', `충돌 ${hardL.length} · 확인 ${checkL.length}`,
      `<h4 class="f-lawgrp">현장 변경으로 생긴 것</h4>${fieldL.length ? confGroups(fieldL, true) : '<p class="small muted">없음 · 고치기 탭에서 옮기거나 더하면 여기서 바로 판정</p>'}
      ${diffL.length ? `<h4 class="f-lawgrp">도면과 현장이 다른 곳 <small>현장에서 확인한 시설·차로·현관 계단과 도면 객체가 겹침</small></h4>${confGroups(diffL, kinds(diffL) <= 3)}` : ''}
      ${proposals.length ? `<h4 class="f-lawgrp">현장 정리 제안 ${proposals.length}건 <small>현장 동선·현관 계단 자리의 도면 객체</small></h4><div class="f-group">
        <p class="small muted">수목·시설을 빼기로 하면 변경 기록에 추가됩니다. 주차면은 CAD에서 확인해 주세요.</p>
        ${suggested.length > 1 ? `<button class="btn sm" data-act="apply-clearance">수목·시설 ${suggested.length}건을 제거 변경으로 추가</button>` : ''}
        <ul class="f-conf">${proposals.map(c => `<li class="mid">${c.a ? `<button class="link" data-selid="${esc(c.a)}">${esc(c.a)}</button> ` : ''}${esc(c.msg)}${c.a ? ` <button class="btn sm" data-clearance="${esc(c.a)}">제거 변경 추가</button>` : ''}</li>`).join('')}</ul></div>` : ''}`);
    const walk = sec('walk', 'rev-walk', '동선·일조', '3D 위 일조·동선 메뉴로 표시', '<section class="f-group" id="site-analysis" aria-label="보행·일조 분석"></section>');
    const dHard = designL.filter((c) => c.sev === '충돌');
    const hidN = (f) => hidden.filter(f).length;
    const design = sec('design', 'rev-design', '원 설계 참고', `${designL.length}건 · 승인 도면에서 읽은 것이라 판정 참고`,
      `<p class="small muted">원 설계 도면에서 나온 겹침·간격입니다. 도면을 읽을 때 블록 위치·크기를 짐작한 탓일 수 있어 상단 숫자에 넣지 않습니다.</p>
      ${dHard.length ? `<div class="f-resolve"><p><b>원 설계 충돌 ${dHard.length}건</b> <span class="small muted">나무·시설을 가장 가까운(10m 안) 충돌 없는 자리로 옮기고 변경 기록(검토중)으로 남김</span></p><button class="btn primary" data-act="resolveall">충돌 한 번에 정리</button></div>` : ''}
      ${confGroups(designL, false)}
      ${hidden.length ? `<p class="small muted">판정에서 뺀 것: ${[[(c) => c.guess, '크기를 추정한 시설의 겹침'], [(c) => c.tol, '도면 오차 범위(1m 안)의 경계 걸침'], [(c) => c.sev === '기록', '계단·동선 확보로 치운 나무(보고서에 기록)']].map(([f, t]) => hidN(f) ? `${t} ${hidN(f)}건` : '').filter(Boolean).join(' · ')}</p>` : ''}`);
    const proc = sec('proc', 'rev-proc', '변경 절차', '사용 중인 단지 기준', procBox() || '<p class="small muted">현장 변경이 없어 절차 판정 없음</p>');
    return cards + law + fix + walk + design + proc;
  }
  // 단지 설정: 지자체·용도지역·세대수에 따라 기준값이 달라짐
  function siteForm() {
    const st = LAW.site, opt = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${v.label}</option>`).join('');
    const num = (key, label, ph, unit) => `<label>${label}<span><input type="number" min="0" step="any" data-site="${key}" value="${key === 'ratioPct' ? (S.site.ratio ? Math.round(S.site.ratio * 1000) / 10 : '') : S.site[key] != null ? S.site[key] : ''}" placeholder="${ph}">${unit}</span></label>`;
    return `<details class="f-site"${S.siteOpen ? ' open' : ''}><summary>단지 설정 <span class="small muted">${L.REGIONS[st.region].label} · ${L.ZONES[st.zone].label} · ${st.households ? `${st.households}세대` : '세대수 미입력'} · 의무 조경면적 ${LAW.duty_m2}㎡</span></summary>
      <div class="f-site-grid">
        <label>단지 종류<select data-kindsel="1"><option value="">자동 · ${KIND_AUTO.label}</option>${C.KINDS.map((k) => `<option value="${k.key}"${S.kindManual && S.profile.kind === k.key ? ' selected' : ''}>${k.label}</option>`).join('')}</select></label>
        <label>지자체<select data-site="region">${opt(L.REGIONS, st.region)}</select></label>
        <label>용도지역<select data-site="zone">${opt(L.ZONES, st.zone)}</select></label>
        ${num('households', '세대수', '예: 699', '세대')}
        ${num('carsPer', '보유 차량', '예: 1.2', '대/세대')}
        ${num('built', '준공 연도', '예: 1990', '년')}
        <label>리모델링<span><input type="checkbox" data-site="remodeled"${S.site.remodeled ? ' checked' : ''}> 외관 새 단장</span></label>
        ${num('siteArea', '대지면적', `도면 ${LAW.drawn_m2}`, '㎡')}
        ${num('ratioPct', '조경면적 비율', `${Math.round(LAW.ratio * 1000) / 10}`, '%')}
        ${num('road', '접한 도로 폭', st.road != null ? String(st.road) : '예: 20', 'm')}
      </div>
      <p class="small muted">단지 종류 자동 판정: ${esc(KIND_AUTO.why || '도면을 열면 판정')} (건물 모양·추가 시설 목록·추천 기준이 이걸 따름)</p>
      <p class="small muted">조경면적 비율은 지자체 건축 조례가 정함. 법정 대지면적이 도면 경계선 면적과 다르면 직접 입력. 보유 차량을 넣으면 3D에 그만큼 차를 세움 (지하주차장이 없으면 주차면을 넘는 차는 차로에 이중주차). 준공 연도가 2000년 전이면 3D 외벽·바닥·놀이시설을 구축 모습으로 (리모델링을 켜면 동 외벽·바닥·놀이시설은 새 단장, 상가·관리동은 그대로)</p></details>`;
  }
  // 현장 변경으로 달라진 법령 기준 (원 설계 대비)
  function lawDiff() {
    if (!S.changes.length || !LAW0) return '';
    const d = L.diff(LAW0, LAW); if (!d.length) return '<p class="f-msg small">현장 변경으로 달라진 법령 기준 없음</p>';
    return `<ul class="f-lawdiff">${d.map((q) => `<li class="${q.broke ? 'bad' : q.fixed ? 'good' : ''}"><b>${esc(q.label)}</b> ${esc(q.before)} → ${esc(q.after)}${q.broke ? ' · <span class="status warn">미달로 바뀜</span>' : q.fixed ? ' · <span class="status good">충족으로 바뀜</span>' : q.margin != null ? ` · ${q.margin < 0 ? '부족' : '여유'} ${Math.abs(q.margin)}${q.unit || ''}` : ''}</li>`).join('')}</ul>`;
  }
  // 변경 절차: 지금까지의 현장 변경이 허가·신고 대상인지 (공동주택관리법)
  function procBox() {
    if (!PROC || PROC.tier === 'none') return '';
    const cls = { minor: 'good', report: 'check', permit: 'warn' }[PROC.tier];
    return `<div class="f-proc">
      <p><span class="status ${cls}">${PROC.label}</span> <span class="small">${esc(PROC.how)}</span></p>
      <ul class="small muted">${PROC.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      <p class="small muted">근거: ${esc(PROC.basis)}</p></div>`;
  }
  const STAT = (ok) => ok === true ? ['good', '충족'] : ok === false ? ['warn', '미달'] : ok === 'na' ? ['gray', '해당 없음'] : ok === 'ref' ? ['gray', '참고'] : ['check', '확인'];
  // 빼기 전에: 이 객체를 빼면 달라지는 법령 기준
  function whatIf(o) {
    if (!o || o.origin !== 'design' || o.cat === 'obstacle') return '';
    const d = L.diff(LAW, L.evaluate(C.applyChanges(MODEL, [...S.changes, { op: 'delete', id: o.id }]), S.site, { walk: CK.items.find((i) => i.key === 'walkWidth') }));
    if (!d.length) return '<p class="small muted f-whatif">빼도 법령 기준 수치는 그대로</p>';
    return `<p class="small f-whatif ${d.some((q) => q.broke) ? 'bad' : ''}">빼면: ${d.map((q) => `${esc(q.label)} ${q.broke ? '<b>미달</b>' : q.margin != null ? `${q.margin < 0 ? '부족' : '여유'} ${Math.abs(q.margin)}${q.unit || ''}` : esc(q.after)}`).join(' · ')}</p>`;
  }
  function checksTable(compact, only = 'all') {   // only 'issues': 미달·확인만 (충족·해당 없음 빼고)
    const row = (i) => {
      const [c, t] = STAT(i.ok), open = !compact || S.lawOpen === (i.id || i.key);
      const room = i.margin != null && i.ok !== 'na' ? `<br><span class="${i.margin < 0 ? 'short' : 'room'}">${i.margin < 0 ? '부족' : '여유'} ${Math.abs(i.margin)}${i.unit || ''}</span>` : '';
      return `<tr class="${i.ok === false ? 'bad' : ''}${compact ? ' tap' : ''}" data-law="${esc(i.id || i.key)}"><th>${esc(i.label)}</th><td class="num">${esc(i.value)}</td><td class="small muted">${esc(i.need)}${room}</td><td><span class="status ${c}">${t}</span></td></tr>
      ${open ? `<tr class="basis"><td colspan="4">${esc(i.detail || '')} · 근거: ${esc(i.basis)} <span class="tag">${esc(i.level)}</span>${compact && i.ids && i.ids.length ? ` <button class="link" data-selid="${esc(i.ids[0])}">해당 수목 보기 (${i.ids.length})</button>` : ''}</td></tr>` : ''}`;
    };
    const keep = (i) => only !== 'issues' || (i.ok !== true && i.ok !== 'na' && i.ok !== 'ref' && !needHouseholds(i));
    const hh = only === 'issues' ? LAW.groups.flatMap((g) => g.items).filter((i) => needHouseholds(i) && i.ok !== true) : [];
    const grp = (label, items) => { const its = items.filter(keep); return its.length ? `<h4 class="f-lawgrp">${label}</h4><table class="f-checks"><tbody>${its.map(row).join('')}</tbody></table>` : ''; };
    const body = LAW.groups.map((g) => grp(esc(g.label), g.items)).join('') + grp('이격 거리 <small>사내 설계 가이드</small>', spacing());
    return `${body || '<p class="small muted">미달·확인 항목 없음</p>'}${hh.length ? `<p class="f-msg small">세대수를 넣으면 ${hh.length}개 항목(${hh.map((i) => esc(i.label)).join(', ')})을 판정합니다 · 위 단지 설정</p>` : ''}
      ${compact && only === 'issues' ? '<p class="small muted">항목을 누르면 계산 근거와 조문이 보임. 판정은 도면 수치 계산이며 정식 인허가 검토를 대신하지 않음</p>' : ''}`;
  }

  // 변경 기록
  const roleName = () => ROLE_FULL[S.role];
  const hasPendingApproval = () => S.changes.some(c => c.approved !== true);
  function pushChange(c) { S.changes.push({ ...c, by: roleName(), at: stamp(), approved: false }); }
  function addAt(type, x, y, reason, adv) { pushChange({ op: 'add', type, x: r1(x), y: r1(y), reason: reason || '', ...(adv ? { adv } : {}) }); }
  // 변경 하나 취소: 추가를 취소하면 그 객체에 걸린 이동·삭제도 함께 지움
  function dropChange(i) {
    const c = S.changes[i]; if (!c) return null;
    S.changes = c.op === 'add' ? S.changes.filter((q, j) => j !== i && q.id !== c.id) : S.changes.filter((_, j) => j !== i);
    if (S.sel === c.id && c.op === 'add') S.sel = null;
    return c;
  }
  function dropAdv(key) {
    const ids = new Set(S.changes.filter((c) => c.op === 'add' && (key ? c.adv === key : c.adv)).map((c) => c.id));
    S.changes = S.changes.filter((c) => !ids.has(c.id));
    if (ids.has(S.sel)) S.sel = null;
    return ids.size;
  }
  const advDone = (key) => S.changes.filter((c) => c.op === 'add' && c.adv === key).length;
  let resetArm = 0;   // '처음 상태로'는 두 번 눌러야 실행 (3초 안)
  function moveTo(id, x, y) {
    x = r1(x); y = r1(y);
    const last = S.changes[S.changes.length - 1];
    const change = last?.op === 'move' && last.id === id ? last : S.changes.find(c => c.op === 'add' && c.id === id);
    if (!change) { pushChange({ op: 'move', id, x, y, reason: '' }); return; }
    if (change.x !== x || change.y !== y) Object.assign(change, { x, y, by: roleName(), at: stamp(), approved: false });
  }
  // 충돌 한 번에 정리: 충돌마다 움직일 객체(나무·시설)를 5m 안 가장 가까운 충돌 없는 자리로 옮기고 변경 기록(R번호, 검토중)으로 남김
  function resolveAll() {
    const tried = new Set(), moved = [];
    for (let round = 0; round < 3; round++) {
      const todo = CONF.filter((c) => c.sev === '충돌' && !tried.has(c.a));
      if (!todo.length) break;
      for (const c of todo) {
        if (tried.has(c.a)) continue; tried.add(c.a);
        const o = CUR.objects.find((q) => q.id === c.a && !q.deleted);
        if (!o || o.cat === 'obstacle') continue;
        if (!CONF.some((k) => k.sev === '충돌' && (k.a === o.id || k.b === o.id))) continue;   // 앞에서 옮긴 것으로 이미 풀림
        const nc = C.nearestClear(CUR, o.id, GUIDE, 5, zoneAvoid) || C.nearestClear(CUR, o.id, GUIDE, 10, zoneAvoid); if (!nc) continue;
        moveTo(o.id, nc.x, nc.y);
        const ch = S.changes.filter((q) => q.id === o.id).pop(); if (ch && !ch.reason) ch.reason = `충돌 정리: ${c.kind}`;
        moved.push(o.id); recompute();
      }
    }
    const left = CONF.filter((c) => c.sev === '충돌').length;
    return { moved, left };
  }
  function removeSel() {
    const o = CUR.objects.find((q) => q.id === S.sel); if (!o) return;
    const approvedAddition = S.changes.some(c => c.id === o.id && c.op === 'add' && c.approved === true);
    if (o.origin === 'field' && !approvedAddition) S.changes = S.changes.filter(c => c.id !== o.id);
    else pushChange({ op: 'delete', id: o.id, reason: '' });
    S.sel = null; S.moving = false;
  }

  // 고치기 탭 '도로': 3D 바닥을 차례로 눌러 중심선 점을 찍고 '완료'로 변경 기록 한 줄 (op 'road').
  //   첫 점·마지막 점은 기존 도로 중심선(규칙 차도·도로망) ROAD_SNAP m 안이면 그 위로 붙여 교차로가 되게 함
  let roadDraft = null;   // { kind, pts }
  const ROAD_SNAP = 3;
  function snapRoad(x, y) {
    let best = null;
    for (const L of (viewer && viewer.roadLines ? viewer.roadLines() : [])) for (let k = 1; k < L.length; k++) {
      const [ax, ay] = L[k - 1], [bx, by] = L[k], vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
      const q = [ax + vx * t, ay + vy * t], d = Math.hypot(q[0] - x, q[1] - y);
      if (d < ROAD_SNAP && (!best || d < best.d)) best = { d, q };
    }
    return best ? [r1(best.q[0]), r1(best.q[1])] : [r1(x), r1(y)];
  }
  function drawDraft() { if (viewer && viewer.setDraft) viewer.setDraft(roadDraft ? roadDraft.pts : null, roadDraft ? C.ROAD_KINDS[roadDraft.kind].w : 0, roadDraft && roadDraft.kind); }
  function roadStart(kind) {
    roadDraft = kind && C.ROAD_KINDS[kind] ? { kind, pts: [] } : null;
    S.tool = null; S.moving = false; if (viewer) viewer.setGhost(null);
    drawDraft(); renderSide(); renderStatus();
  }
  function roadFinish() {
    if (!roadDraft) return;
    if (roadDraft.pts.length < 2) { flash('점을 두 개 이상 찍어야 도로가 됨'); return; }
    const { kind } = roadDraft, pts = roadDraft.pts.slice();
    pts[pts.length - 1] = snapRoad(...pts[pts.length - 1]);
    if (!pts.some((p) => C.geom.inPoly(p, MODEL.boundary))) { flash('대지 안을 지나는 도로만 그릴 수 있음'); return; }
    roadDraft = null; drawDraft();
    pushChange({ op: 'road', kind, pts, w: C.ROAD_KINDS[kind].w, reason: '' });
    recompute();
    const added = S.changes[S.changes.length - 1], hits = CONF.filter((c) => c.a === added.id || c.b === added.id);
    refresh();
    flash(`${added.id} ${C.ROAD_KINDS[kind].label} ${r1(C.roadLen(pts))}m 추가${hits.length ? ` · 충돌·확인 ${hits.length}건: ${hits[0].msg}` : ' · 충돌 없음'}`);
  }

  // 3D 누르기
  function onPick({ id, pt, receiver }) {
    if (roadDraft) {
      if (!pt) return;
      roadDraft.pts.push(roadDraft.pts.length ? [r1(pt.x), r1(pt.y)] : snapRoad(pt.x, pt.y));
      drawDraft(); renderSide(); return;
    }
    if (receiver && !S.tool && !S.moving) {
      if (receiver.door != null) {
        walkTarget = walkTarget === receiver.door ? null : receiver.door; walkAt = walkTarget == null ? null : (lastTap || null);
        renderOverlay(); return;
      }
      solarSelection=S.sel; solarTarget=receiver.target; solarFloor=receiver.floor || 1; solarAt = lastTap || { x: 120, y: 120 };
      pickedSurface=receiver; pickedData=window.AuraSiteReview.result;
      renderOverlay(); return;
    }
    if (S.tool) {
      if (!pt || !C.geom.inPoly([pt.x, pt.y], MODEL.boundary)) { flash('대지 밖'); return; }
      addAt(S.tool, pt.x, pt.y);
      recompute();
      const added = S.changes[S.changes.length - 1];
      S.sel = added.id;
      const hits = CONF.filter((c) => c.a === added.id || c.b === added.id);
      refresh();
      if (hits.length) flash(`${added.id} 충돌 ${hits.length}건: ${hits[0].msg}`);
      return;
    }
    if (S.moving && S.sel && pt) {
      moveTo(S.sel, pt.x, pt.y); S.moving = false;
      refresh({ focusReason: true });
      const hits = CONF.filter((c) => c.a === S.sel || c.b === S.sel);
      flash(hits.length ? `옮긴 자리에서 충돌 ${hits.length}건: ${hits[0].msg}` : '옮김 · 충돌 없음');
      return;
    }
    S.sel = id || null;
    refresh();
    if (id) showCard();
  }
  // 휴대폰: 카드가 화면 밖이면 보이게
  function showCard() {
    requestAnimationFrame(() => {
      const c = document.querySelector('.f-selcard'); if (!c) return;
      const r = c.getBoundingClientRect();
      if (r.top < 70 || r.top > innerHeight - 140) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  function onHover({ pt }) {
    if (!viewer) return;
    if (!S.tool && !(S.moving && S.sel)) { viewer.setGhost(null); return; }
    if (!pt) { viewer.setGhost(null); return; }
    const type = S.tool || (CUR.objects.find((o) => o.id === S.sel) || {}).type;
    const t = C.TYPES[type]; if (!t) return;
    const zh = viewer.zoneHits ? viewer.zoneHits(S.tool ? { id: '새 객체', type, cat: t.cat, w: t.w, d: t.d, r: t.r, x: pt.x, y: pt.y } : { ...CUR.objects.find((o) => o.id === S.sel), x: pt.x, y: pt.y }) : [];
    const bad = (S.tool ? C.placeCheck(CUR, type, pt.x, pt.y) : C.moveCheck(CUR, S.sel, pt.x, pt.y)).concat(zh);   // 규칙 배치·앵커 시설과 겹쳐도 미리보기를 빨갛게
    viewer.setGhost({ x: pt.x, y: pt.y, r: t.r || Math.max(t.w, t.d) / 2, h: Math.min(t.h || 1, 4), ok: !bad.filter((c) => c.sev === '충돌').length });
  }
  let flashT = null;
  function flash(text) {
    const h = document.getElementById('hint'); if (!h) return;
    h.textContent = text; h.classList.add('on');
    clearTimeout(flashT); flashT = setTimeout(() => { h.classList.remove('on'); renderStatus(); }, 3200);
  }

  // ------------------------------------------------------------ 3. 도면 받기
  function step3() {
    const rows = C.changeRows(MODEL, S.changes);
    const hard = CONF.filter((c) => c.sev === '충돌').length, bad = badCount(), pend = S.changes.filter(c => c.approved !== true).length;
    const lh = S.role === 'lh';
    const plot = pend && S.plot === 'asbuilt' ? 'revised' : S.plot;
    const cell = (n, label, cls) => `<div class="f-stat ${cls}"><b>${n}</b><span>${label}</span></div>`;
    $app.innerHTML = `<div class="f-head3"><button class="f-back" data-go="2">← 3D로 돌아가기</button>
        <h1>도면 받기</h1>
        <div class="f-stats">${cell(rows.length, '현장 변경', rows.length ? 'info' : '')}${cell(hard, '충돌', hard ? 'bad' : 'ok')}${cell(bad, '기준 미달', bad ? 'bad' : 'ok')}${cell(pend, '승인 대기', pend ? 'mid' : 'ok')}</div>
        <p class="small muted">${hard || bad ? '남은 충돌·미달은 보고서에 그대로 표시됨' : '충돌과 기준 미달 없음'}</p></div>
      <div class="f-out">
        <section class="f-out-plot">
          <div class="seg" role="group" aria-label="도면">${[['design', '원 설계'], ['revised', '수정 도면'], ['asbuilt', '준공도면']].map(([k, t]) => `<button data-plot="${k}" aria-pressed="${plot === k}" ${k === 'asbuilt' && pend ? 'disabled' : ''}>${t}</button>`).join('')}</div>
          <div class="f-sheet">${PL.planSvg(CUR, { mode: plot, conflicts: plot === 'design' ? [] : CONF, title: { design: '원 설계 도면', revised: '수정 도면', asbuilt: '준공도면' }[plot] })}</div>
          <p class="small muted">${plot === 'revised' ? '빨간 원·R번호: 현장 변경 · 점선 원: 원래 자리 · 화살표: 이동' : plot === 'asbuilt' ? '최종 위치만 표시. 현장에서 확인한 매설물 포함' : '올린 도면 그대로'}</p>
        </section>
        <section class="f-out-side">
          <ol class="f-hand" aria-label="전달 흐름">
            <li class="${rows.length ? 'done' : ''}"><b>1 변경·요청 기록</b><span>입주자대표회의·관리주체 요청, 현장 확인</span><em>${rows.length}건</em></li>
            <li class="${rows.length && !pend ? 'done' : rows.length ? 'now' : ''}"><b>2 검토·승인</b><span>조경 설계·시공 담당</span><em>${rows.length ? `${rows.length - pend}/${rows.length} 승인` : '—'}</em></li>
            <li class="${rows.length && !pend ? 'now' : ''}"><b>3 CAD 반영</b><span>조경 설계 담당: 수정 DXF의 REV-현장변경 레이어를 원 도면에 반영 → 준공도면 확정</span><em>${rows.length && !pend ? '전달 가능' : '승인 후'}</em></li>
          </ol>
          <div class="f-dl">
            <button class="btn primary big" data-dl="revised">수정 도면 DXF</button>
            <button class="btn big" data-dl="asbuilt" ${pend ? 'disabled aria-describedby="asbuilt-status"' : ''}>준공도면 DXF</button>
            ${pend ? '<p id="asbuilt-status" class="small muted">모든 현장 변경을 승인하면 준공도면을 받을 수 있습니다. 검토 중에는 수정 도면을 사용하세요.</p>' : ''}
            <div class="f-dl-row"><button class="btn" data-dl="csv">변경 내역 CSV</button><button class="btn" data-dl="md">검토 보고서</button><button class="btn" data-dl="cover">전달 표지</button><button class="btn" data-act="print">인쇄</button></div>
            <p class="small muted">원본은 그대로 두고 바뀐 객체만 고침. 수정 도면에는 REV-현장변경 레이어로 변경 표시·내역을 추가함${DOCS.length > 1 ? ' · 여러 장이면 바뀐 도면마다 한 장씩 받음' : ''}</p>
          </div>
          ${voiceBox()}
          <h2 class="f-h2">변경 내역 ${lh ? '' : '<small class="muted">입주자대표회의·관리주체 요청은 조경 설계·시공 담당이 승인</small>'}</h2>
          ${rows.length ? `<table class="f-table"><thead><tr><th>번호</th><th>내용</th><th>작성</th><th>승인</th></tr></thead><tbody>
            ${rows.map((r, i) => `<tr><td>R${r.n}</td><td>${esc(r.id)} ${esc(r.what)}${r.reason ? `<br><span class="small muted">${esc(r.reason)}</span>` : ''}</td><td class="small">${esc(r.by)}<br><span class="muted">${esc(r.at)}</span></td>
              <td><label class="f-ap"><input type="checkbox" data-approve="${i}" ${r.approved ? 'checked' : ''} ${lh ? '' : 'disabled'}> ${r.approved ? '승인' : '검토중'}</label></td></tr>`).join('')}
          </tbody></table>${lh && pend ? '<button class="btn sm" data-act="approve-all">모두 승인</button>' : ''}` : '<p class="small muted">현장 변경 없음</p>'}
          <h2 class="f-h2">기준 검토</h2>
          ${checksTable(false)}
          <h2 class="f-h2">남은 충돌 ${CONF.length}</h2>
          ${CONF.length ? `<ul class="f-conf">${CONF.map((c) => `<li class="${c.sev === '충돌' ? 'bad' : 'mid'}"><span class="tag">${CAUSE[c.cause] || '원 설계'}</span> ${esc(c.msg)}</li>`).join('')}</ul>` : '<p class="small muted">없음</p>'}
          ${S.profile.age || S.profile.region || S.profile.floor || S.profile.near.length || S.profile.life.length ? `<h2 class="f-h2">거주자 옵션</h2><p class="small">${esc(profileText())}</p>` : ''}
        </section>
      </div>`;
  }
  const profileText = () => {
    const P = S.profile, PR = C.PROFILE, lab = (k, v) => (PR[k].opts.find((o) => o[0] === v) || [, v])[1];
    return [C.KINDS.find((k) => k.key === P.kind).label, P.age && lab('age', P.age), P.region && lab('region', P.region), P.floor && lab('floor', P.floor), ...P.near.map((v) => lab('near', v)), ...P.life.map((v) => lab('life', v))].filter(Boolean).join(' · ');
  };
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function exportFile(kind) {
    const context = projectContext;
    await context?.pending;
    if (context !== projectContext) return;
    try {
      const latest = context?.version && await Projects.project(S.project);
      if (context !== projectContext) return;
      if (latest && latest.version > context.version) { showStaleProject(); return; }
    } catch { /* The current drawing can still be recovered by downloading it. */ }
    if (context?.stale) return;
    const base = (S.name || '도면').replace(/[\\/:*?"<>|]/g, '_'), d = today();
    if (kind === 'revised' || kind === 'asbuilt') {
      if (kind === 'asbuilt' && hasPendingApproval()) { alertMsg('모든 현장 변경을 승인한 뒤 준공도면을 받을 수 있습니다.'); return; }
      const outs = C.exportSet(DOCS, MODEL, S.changes, { mode: kind, date: d });
      if (!outs.length) { alertMsg('바뀐 객체가 있는 도면 없음 · 현장 변경을 먼저 기록'); return; }
      outs.forEach((o, i) => setTimeout(() => download(`${o.name.replace(/[\\/:*?"<>|]/g, '_')}_${kind === 'revised' ? '수정' : '준공'}_${d}.dxf`, new Blob([C.encode(o.text, o.enc)], { type: 'application/dxf' })), i * 400));
    } else if (kind === 'csv') {
      const rows = C.changeRows(MODEL, S.changes);
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = ['번호,객체,종류,내용,사유,작성,시각,승인', ...rows.map((r, i) => [`R${r.n}`, r.id, S.changes[i].op, r.what, r.reason, r.by, r.at, r.approved ? '승인' : '검토중'].map(q).join(','))].join('\r\n');
      download(`${base}_변경내역_${d}.csv`, '﻿' + csv, 'text/csv');
    } else if (kind === 'md') {
      const project = S.project, model = CUR;
      syncReview();
      if (await window.AuraSiteReview.ready(model) && project === S.project && model === CUR) {
        download(`${base}_검토보고서_${d}.md`, reportMd(), 'text/markdown');
      }
    }
    else if (kind === 'cover') download(`${base}_전달표지_${d}.md`, coverMd(), 'text/markdown');
  }
  function alertMsg(text) { const el = document.querySelector('.f-dl'); if (!el) return; let p = el.querySelector('.f-msg'); if (!p) { p = document.createElement('p'); p.className = 'f-msg small'; el.appendChild(p); } p.textContent = text; }
  // 입주민 의견은 표시한 원 설계·현장 수정안의 버전에 연결한다.
  function residentVoice() {
    if (!S.project) return null;
    try {
      const voice = JSON.parse(localStorage.getItem(`aura-project-voice-v1:${S.project}`));
      return voice?.version === C.planVersion(S) ? voice : null;
    } catch { return null; }
  }
  const voicePlan = (choice) => ({ A: 'A안 원 설계', B: 'B안 현장 수정안' })[choice];
  function voiceBox() {
    const voice = residentVoice(), plan = voicePlan(voice?.choice);
    return `<div class="f-voice${voice ? '' : ' empty'}"><b>입주민 의견</b>
      ${!voice ? '<p class="small muted">이 기기에서 현재 도면의 의견을 남길 수 있습니다.</p>' : ''}
      ${plan ? `<p class="small">고른 배치안: <b>${plan}</b></p>` : ''}
      ${voice?.comment ? `<p class="small">${esc(voice.comment)}</p>` : ''}
      <a class="btn sm" href="${residentUrl()}">주민 의견 수렴 →</a></div>`;
  }
  const voiceMd = () => {
    const voice = residentVoice(), plan = voicePlan(voice?.choice);
    if (!voice) return ['- 현재 도면에 연결된 주민 의견 없음'];
    return ['- 이 기기에 저장한 의견', ...(plan ? [`- 고른 배치안: ${plan}`] : []),
      ...(voice.comment ? [`- 의견: ${voice.comment.replace(/\r?\n/g, ' ')}`] : [])];
  };
  const mdRow = (...cells) => `| ${cells.map(value => String(value ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n?|\n/g, ' ')).join(' | ')} |`;
  // 전달 표지: 설계사에게 수정 도면을 넘길 때 함께 보내는 한 장
  function coverMd() {
    const rows = C.changeRows(MODEL, S.changes), d = today(), base = (S.name || '도면').replace(/[\\/:*?"<>|]/g, '_');
    let docs = [];
    try { docs = C.exportSet(DOCS, MODEL, S.changes, { mode: 'revised', date: d }).map((o) => o.name.replace(/[\/:*?"<>|]/g, '_')); } catch { docs = []; }
    const pend = rows.filter((r) => !r.approved).length, hard = CONF.filter((c) => c.sev === '충돌').length;
    return [`# 조경 도면 현장 변경 전달 표지`, '',
      `| 항목 | 내용 |`, `|---|---|`,
      mdRow('단지·도면', S.name), `| 보내는 쪽 | 조경 시공 담당 |`, `| 받는 쪽 | 조경 설계 담당 (CAD 반영) |`, `| 작성일 | ${d} |`,
      `| 현장 변경 | ${rows.length}건 (승인 ${rows.length - pend} · 검토중 ${pend}) |`, `| 남은 충돌 · 기준 미달 | ${hard} · ${badCount()} |`, '',
      '## 함께 보내는 파일', '',
      ...(docs.length ? docs.map((n) => `- ${n}_수정_${d}.dxf — 바뀐 객체만 고친 도면, REV-현장변경 레이어에 R번호 표시`) : ['- 수정 도면 없음 (현장 변경 없음)']),
      `- ${base}_변경내역_${d}.csv — R번호별 객체·내용·사유·작성·승인`, `- ${base}_검토보고서_${d}.md — 충돌·법령 기준·변경 절차`, '',
      '## 입주민 의견', '', ...voiceMd(), '',
      '## 요청', '', '1. REV-현장변경 레이어의 R번호 위치를 원 CAD 도면에 반영', '2. 반영 뒤 REV 레이어는 끄거나 지우고 준공도면으로 확정', '3. 검토중 항목은 승인 뒤 반영', '',
      '## 변경 목록', '', '| 번호 | 내용 | 사유 | 승인 |', '|---|---|---|---|',
      ...rows.map(r => mdRow(`R${r.n}`, `${r.id} ${r.what}`, r.reason || '—', r.approved ? '승인' : '검토중')), ''].join('\n');
  }
  function reportMd() {
    syncReview();
    const rows = C.changeRows(MODEL, S.changes);
    return [`# ${S.name} 현장 변경 검토 보고서`, '', `- 작성: ${today()} · ${roleName()}`, `- 도면: ${(S.files || [S.name]).join(', ')} (단위 ${MODEL.units}, 대지 ${CK.site_m2}㎡, 식재지 ${CK.planting_m2}㎡)`, `- 거주자 옵션: ${profileText()}`, '',
      `## 현장 변경 ${rows.length}건`, '', '| 번호 | 내용 | 사유 | 작성 | 승인 |', '|---|---|---|---|---|', ...rows.map(r => mdRow(`R${r.n}`, `${r.id} ${r.what}`, r.reason || '—', `${r.by} ${r.at}`, r.approved ? '승인' : '검토중')), '',
      ...window.AuraSiteReview.markdown(),
      '## 입주민 의견', '', ...voiceMd(), '',
      `## 충돌 ${CONF.length}건`, '', ...(CONF.length ? CONF.map((c) => `- [${c.sev}·${CAUSE[c.cause] || '원 설계'}] ${c.msg}`) : ['- 없음']), '',
      '## 변경 절차 (공동주택관리법)', '', ...(PROC.tier === 'none' ? ['- 변경 없음'] : [`- 판정: **${PROC.label}** · ${PROC.how}`, ...PROC.reasons.map((r) => `- ${r}`), `- 근거: ${PROC.basis}`]), '',
      '## 법령 기준', '', `- 단지 설정: ${L.REGIONS[LAW.site.region].label}, ${L.ZONES[LAW.site.zone].label}, ${LAW.site.households ? `${LAW.site.households}세대` : '세대수 미입력'}, 대지 ${LAW.site_m2}㎡, 의무 조경면적 ${LAW.duty_m2}㎡ (${Math.round(LAW.ratio * 1000) / 10}%)`, '',
      '| 구분 | 항목 | 도면 값 | 기준 | 판정 | 근거 | 확인 수준 |', '|---|---|---|---|---|---|---|',
      ...LAW.groups.flatMap((g) => g.items.map(i => mdRow(g.label, i.label, i.value, i.need, STAT(i.ok)[1], i.basis, i.level))),
      ...spacing().map(i => mdRow('이격 거리', i.label, i.value, i.need, STAT(i.ok)[1], i.basis, i.level)), '',
      '> 기준값은 검토 보조용. 법령·조례·발주처 기준 원문 확인 필요. 정식 설계·시공 승인을 대신하지 않음.', ''].join('\n');
  }

  // ------------------------------------------------------------ 이벤트
  document.addEventListener('click', async (e) => {
    const residentLink = e.target.closest('a[href*="resident.html?project="]');
    if (residentLink && projectContext) {
      e.preventDefault();
      const context = projectContext, href = residentLink.href;
      const saved = await context.pending;
      if (saved && context === projectContext && !context.stale) location.assign(href);
      return;
    }
    const sm = e.target.closest('.f-site > summary'); if (sm) { S.siteOpen = !sm.parentElement.open; save(); return; }
    const rs = e.target.closest('details[data-rsec] > summary'); if (rs) { S.revOpen = { ...(S.revOpen || {}), [rs.parentElement.dataset.rsec]: !rs.parentElement.open }; save(); return; }   // 검토 구획 펼침 기억
    const lawRow = !e.target.closest('button') && e.target.closest('tr[data-law].tap');   // 법령 항목: 누르면 근거 펼침
    if (lawRow) { S.lawOpen = S.lawOpen === lawRow.dataset.law ? null : lawRow.dataset.law; renderSide(); return; }
    const el = e.target.closest('button,[data-go]'); if (!el || el.disabled) return;
    const d = el.dataset;
    if (d.jumpto) { S.tab = 'review'; S.revOpen = { ...(S.revOpen || {}), [d.jumpto.replace('rev-', '')]: true }; renderSide(); save(); setTimeout(() => { const t = document.getElementById(d.jumpto); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 0); return; }   // 상단 숫자 → 검토 탭의 그 구획
    if (d.jump) { const sec = document.getElementById(d.jump); if (sec && sec.tagName === 'DETAILS' && !sec.open) { sec.open = true; if (sec.dataset.rsec) { S.revOpen = { ...(S.revOpen || {}), [sec.dataset.rsec]: true }; save(); } } }
    if (d.jump) { const t = document.getElementById(d.jump); if (t) { const pane = t.closest('.f-pane'); if (pane && pane.scrollHeight > pane.clientHeight + 4) pane.scrollTo({ top: t.offsetTop - pane.offsetTop - 8, behavior: 'smooth' }); else t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    if (d.go) { e.preventDefault(); go(+d.go); return; }
    if (d.role) { S.role = d.role; render(); return; }
    if (d.act === 'pick') { document.getElementById('file').click(); return; }
    if (d.act === 'addfile') { const f = document.getElementById('file'); f.onchange = () => f.files.length && readFiles(f.files, true); f.click(); return; }
    if (d.act === 'sample') { await openSample(); return; }
    if (d.act === 'sampleset') { await openSampleSet(d.set || 'set'); return; }
    if (d.act === 'resolveall') { const r = resolveAll(); save(); refresh(); flash(r.moved.length ? `${r.moved.length}개 옮김 · 남은 충돌 ${r.left}건${r.left ? ' (10m 안에 빈 자리 없음 · 직접 옮기거나 빼기)' : ''}` : '옮길 자리를 찾지 못함 · 직접 옮기거나 빼기'); return; }
    if (d.act === 'reopen' || d.act === 'cancel-reopen') {
      if (openingDrawing) return;
      pickingDrawing = d.act === 'reopen';
      msg = null;
      render(); return;
    }
    if (d.act === 'reload-project') { location.reload(); return; }
    if (d.projectOpen && !openingDrawing) {
      openingDrawing = true;
      try {
        await projectContext?.pending;
        const record = await Projects.project(d.projectOpen);
        if (!record) throw new Error('이 기기에서 단지를 찾을 수 없습니다.');
        restoreStored(record);
        S.step = 1; msg = null;
      } catch (error) { msg = `저장한 도면을 열지 못했습니다. ${error.message}`; }
      finally { openingDrawing = false; render(); }
      return;
    }
    if (d.act === 'print') { window.print(); return; }
    if (d.act === 'parcels') { S.parcelsOn = S.parcelsOn === false; if (viewer) viewer.setParcels(S.parcelsOn); renderSide(); save(); return; }   // 지적선 켜기·끄기 (앵커 parcels)
    if (d.act === 'solar-close') { closeBubble(); return; }
    if (d.act === 'walk-close') { walkAt = null; walkTarget = null; renderOverlay(); return; }
    if (d.act === 'present') { S.present = !S.present; if (viewer) viewer.setPresent(S.present); renderViews(); renderStatus(); save(); return; }
    if (d.analysis !== undefined) { const M = ANALYSIS_MENUS.find((q) => q.key === d.menu); if (d.analysis === '' && M && !M.items.some(([k]) => k === analysisMode())) { renderViews(); return; } setAnalysis(d.analysis); return; }   // '끄기'는 그 메뉴가 켜져 있을 때만
    if (d.view) { if (!viewer) return; d.view === 'floor' ? viewer.setView('floor', floorOf()) : viewer.setView(d.view); setTimeout(renderViews, 0); return; }
    if (d.tab) { S.tab = d.tab; renderSide(); save(); return; }
    if (d.prof) {
      const P = S.profile, k = d.prof, v = d.v;
      if (C.PROFILE[k] && !C.PROFILE[k].one) P[k] = P[k].includes(v) ? P[k].filter((x) => x !== v) : [...P[k], v];
      else P[k] = P[k] === v && k !== 'kind' ? null : v;
      if (k === 'kind') { S.kindManual = true; setKind(v); }
      ADV = null; renderSide(); renderViews(); save();
      if (k === 'floor' && P.floor && viewer) { viewer.setView('floor', floorOf()); setTimeout(renderViews, 0); }
      return;
    }
    if (d.advundo) { const n = dropAdv(d.advundo); refresh(); flash(`반영한 추천 ${n}개 취소 · 도면은 반영 전으로`); return; }
    if (d.undo) { const c = dropChange(+d.undo - 1); refresh(); if (c) flash(`R${d.undo} 취소`); return; }
    if (d.act === 'undo') { const c = dropChange(S.changes.length - 1); refresh(); if (c) flash(`마지막 변경(R${c.n}) 되돌림`); return; }
    if (d.act === 'reset') {
      if (resetArm > Date.now()) { const n = S.changes.length; S.changes = []; S.sel = null; resetArm = 0; refresh(); flash(`변경 ${n}건을 지우고 원 설계 상태로 돌아감`); return; }
      resetArm = Date.now() + 3000; renderSide(); setTimeout(() => { if (resetArm && resetArm <= Date.now()) { resetArm = 0; renderSide(); } }, 3100); return;
    }
    if (d.act === 'profreset') { const k = S.profile.kind; S.profile = { ...blankProfile(), kind: k }; ADV = null; renderSide(); renderViews(); save(); flash('옵션 선택을 지움 · 단지 종류는 그대로'); return; }
    if (d.act === 'advreset') { const n = dropAdv(null); refresh(); flash(`반영한 추천 ${n}개 모두 취소`); return; }
    if (d.adv != null) {
      const a = advice()[+d.adv]; if (!a || !a.act || advDone(a.key)) return;
      a.act.spots.forEach((p) => addAt(a.act.type, p.x, p.y, a.act.reason, a.key));
      refresh(); flash(`${a.tag}: ${C.TYPES[a.act.type].label} ${a.act.spots.length}개 반영`); return;
    }
    if (d.advview) { if (viewer) { viewer.setView('floor', +d.advview); setTimeout(renderViews, 0); } return; }
    if (d.clearance || d.act === 'apply-clearance') {
      const proposed = CONF.filter(c => c.clearance && c.a && (!d.clearance || c.a === d.clearance));
      for (const c of proposed) pushChange({ op: 'delete', id: c.a, reason: c.reason });
      if (proposed.some(c => c.a === S.sel)) { S.sel = null; S.moving = false; }
      refresh(); if (proposed.length) flash(`제거 변경 ${proposed.length}건 추가 · 승인 대기`);
      return;
    }
    if (d.ui) { S.ui = d.ui; S.tool = null; if (d.ui !== 'road' && roadDraft) { roadDraft = null; drawDraft(); } renderSide(); renderStatus(); return; }
    if (d.roadkind != null) { roadStart(d.roadkind === roadDraft?.kind ? null : d.roadkind); return; }
    if (d.act === 'road-done') { roadFinish(); return; }
    if (d.act === 'road-back') { if (roadDraft) { roadDraft.pts.pop(); drawDraft(); renderSide(); } return; }
    if (d.tool != null) { S.tool = d.tool || null; S.moving = false; if (roadDraft) { roadDraft = null; drawDraft(); } if (!S.tool && viewer) viewer.setGhost(null); renderSide(); renderStatus(); return; }
    if (d.selid && /^D\d+$/.test(d.selid)) {   // 현장 도로: 객체 선택 대신 그 도로 가운데로 화면 이동
      const rd = (CUR.roads || []).find((q) => q.id === d.selid), m = rd && rd.pts[Math.floor((rd.pts.length - 1) / 2)];
      if (viewer && m) { viewer.focus(m[0], m[1]); setTimeout(renderViews, 0); }
      return;
    }
    if (d.selid) {
      S.sel = d.selid;
      const o = CUR.objects.find((q) => q.id === d.selid);
      if (viewer && o) { viewer.focus(o.x, o.y); setTimeout(renderViews, 0); }
      refresh(); if (S.step === 2) showCard(); return;
    }
    if (d.nudge && S.sel) {
      const [dx, dy] = d.nudge.split(',').map(Number), o = CUR.objects.find((q) => q.id === S.sel);
      if (o) { moveTo(o.id, o.x + dx, o.y + dy); refresh(); } return;
    }
    if (d.fix && S.sel) { const [x, y] = d.fix.split(',').map(Number); moveTo(S.sel, x, y); refresh({ focusReason: true }); flash(`${S.sel} 옮김 · 충돌 없음`); return; }
    if (d.act === 'moving') { S.moving = !S.moving; S.tool = null; renderSide(); renderStatus(); return; }
    if (d.act === 'restore' && S.sel) {
      const original = MODEL.objects.find(o => o.id === S.sel);
      if (!original) return;
      if (S.changes.some(c => c.id === S.sel && c.op === 'move' && c.approved === true)) {
        pushChange({ op: 'move', id: original.id, x: original.x0, y: original.y0, reason: '원위치로 복귀' });
      } else S.changes = S.changes.filter(c => c.id !== S.sel || c.op !== 'move');
      refresh(); return;
    }
    if (d.act === 'del') { removeSel(); refresh(); return; }
    if (d.act === 'unsel') { S.sel = null; S.moving = false; if (viewer) viewer.setGhost(null); refresh(); return; }
    if (d.plot) { S.plot = d.plot; render(); return; }
    if (d.dl) { exportFile(d.dl); return; }
    if (d.act === 'approve-all' && S.role === 'lh') { S.changes.forEach((c) => { c.approved = true; }); render(); return; }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'analysis-mode') { solarAt = null; walkAt = null; syncReview(); renderOverlay(); renderViews(); return; }
    if (t.id === 'walk-entrance') {
      walkTarget = t.value === '' ? null : +t.value; walkAt = null;
      renderOverlay().then(() => document.getElementById(t.id)?.focus()); return;
    }
    if (t.id === 'solar-target' || t.id === 'solar-floor') {
      pickedSurface=null;
      if (t.id === 'solar-target') { solarTarget=+t.value; solarFloor=1; }
      else solarFloor=+t.value;
      renderOverlay().then(()=>document.getElementById(t.id)?.focus()); return;
    }
    if (t.dataset.kindsel) {   // 단지 종류: 빈 값이면 자동 판정으로 되돌림
      S.kindManual = !!t.value; setKind(t.value || KIND_AUTO.kind);
      ADV = null; refresh(); renderViews(); loadViewer(); save();
      flash(`${C.KINDS.find((q) => q.key === S.profile.kind).label}${S.kindManual ? '' : ' (자동)'}: 건물 모양·추가 목록·추천이 바뀜`); return;
    }
    if (t.dataset.site) {
      const k = t.dataset.site, v = t.value.trim();
      if (k === 'region' || k === 'zone') S.site[k] = v;
      else if (k === 'remodeled') { if (t.checked) S.site.remodeled = true; else delete S.site.remodeled; }
      else if (k === 'ratioPct') { if (v && +v > 0) S.site.ratio = +v / 100; else delete S.site.ratio; }
      else if (v && +v >= 0) S.site[k] = +v; else delete S.site[k];
      S.siteOpen = true; refresh(); if (k === 'carsPer' || k === 'households' || k === 'built' || k === 'remodeled') loadViewer(); return;
    }
    if (t.dataset.layer) {
      if (openingDrawing || projectContext?.stale) return;
      openingDrawing = true;
      msg = null;
      try {
        openSet(FILES, S.name, { layerMap: { ...S.layerMap, [t.dataset.layer]: t.value } });
        storeFiles().finally(() => { openingDrawing = false; render(); });
      } catch (error) {
        msg = error.message; openingDrawing = false; render();
      }
      return;
    }
    if (t.dataset.approve != null && S.role === 'lh' && S.changes[+t.dataset.approve]) {
      S.changes[+t.dataset.approve].approved = t.checked; render();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'reason' && S.sel) {
      const last = [...S.changes].reverse().find((c) => c.id === S.sel);
      if (last && (last.reason || '') !== e.target.value) {
        Object.assign(last, { reason: e.target.value, by: roleName(), at: stamp(), approved: false });
        save();
      }
    }
  });
  window.addEventListener('keydown', (e) => {
    if (S.step !== 2 || e.target.closest('input,textarea,select')) return;
    if (roadDraft) {   // 도로 그리는 중: Enter 완료 · Backspace 한 점 빼기 · Esc 그만
      if (e.key === 'Enter') { e.preventDefault(); roadFinish(); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); roadDraft.pts.pop(); drawDraft(); renderSide(); }
      else if (e.key === 'Escape') roadStart(null);
      return;
    }
    if (e.key === 'Escape') { S.tool = null; S.moving = false; if (viewer) viewer.setGhost(null); renderSide(); renderStatus(); }
    const k = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, 0.5], ArrowDown: [0, -0.5] }[e.key];
    if (k && S.sel) { e.preventDefault(); const o = CUR.objects.find((q) => q.id === S.sel); if (o) { moveTo(o.id, o.x + k[0], o.y + k[1]); refresh(); } }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { removeSel(); refresh(); }
  });

  async function start() {
    try {
      clearanceModules = await Promise.all([import('./zones.js'), import('./terrain.js'), import('./site-layout.js')]);
    } catch (e) { console.warn('현장 정리 제안 모듈을 열지 못했습니다.', e); }
    if (S.project || S.files?.length) busy('저장한 도면 여는 중');
    await boot();
    await projectList();
    const sample = location.hash.slice(1);
    if (Object.hasOwn(SETS, sample) || sample === 'demo') {
      history.replaceState(null, '', location.pathname + location.search);
      S.step = 1;
      if (sample !== 'demo') await openSampleSet(sample);
      else if (await openSample()) go(2);
      return;
    }
    busy(null); render();
  }
  start();
})();
