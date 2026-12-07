/* 같은공간 · 조경 도면 현장 연계
 * 1 도면 올리기 (DXF 자동 인식) → 2 3D에서 보고 고치기 (거주자 옵션·현장 변경·충돌 실시간) → 3 도면 받기 (수정 DXF·준공 DXF)
 * 계산은 static/cad.js, 3D는 static/site3d.js, 2D는 static/cadplot.js
 */
(function () {
  'use strict';
  const C = window.AuraCad, PL = window.AuraPlot;
  const KEY = 'aura-field-v1';
  const $app = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r1 = (v) => Math.round(v * 10) / 10;
  const today = () => new Date().toISOString().slice(0, 10);
  const stamp = () => new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // 주요 사용자: 입주자(리모델링 조합) · 시공사 조경 담당
  const ROLES = [['resident', '입주자·조합'], ['lh', '시공사 조경 담당']];
  const ROLE_FULL = { resident: '입주자(리모델링 조합)', lh: '시공사 조경 담당' };
  const STEPS = [[1, '도면 올리기'], [2, '3D에서 보고 고치기'], [3, '도면 받기']];
  const blankProfile = () => ({ kind: 'apt', region: null, floor: null, near: [], life: [] });
  const S = Object.assign({ step: 1, role: 'lh', name: null, text: null, enc: null, layerMap: {}, changes: [], profile: blankProfile(), tab: 'option', ui: 'tree', tool: null, sel: null, moving: false, plot: 'revised' }, load());
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
  if (!ROLE_FULL[S.role]) S.role = 'lh';   // 예전 역할(시공사·설계사) 저장값
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { try { localStorage.setItem(KEY, JSON.stringify({ ...S, text: null })); } catch {} } }

  // 도면 상태
  let DOC = null, MODEL = null, CUR = null, CONF = [], CK = null, ADV = [], viewer = null, view3d = null, msg = null;
  function openDrawing(input, name, enc) {
    const r = C.load(input, { layerMap: S.layerMap, enc });
    DOC = r.doc; MODEL = r.model;
    S.name = name; S.enc = DOC.enc;
    if (typeof input !== 'string') S.text = DOC.lines.join('\r\n') + '\r\n';
    recompute();
  }
  function recompute() {
    S.changes.forEach((c, i) => { c.n = i + 1; });
    CUR = C.applyChanges(MODEL, S.changes);
    CONF = C.conflicts(CUR);
    CK = C.checks(CUR);
    ADV = null;   // 옵션 탭을 열 때 계산
  }
  const advice = () => (ADV = ADV || C.advise(CUR, S.profile));
  if (S.text) { try { openDrawing(S.text, S.name, S.enc); } catch { S.text = null; S.step = 1; } }
  if (!MODEL) S.step = 1;

  // ------------------------------------------------------------ 헤더
  function renderTop() {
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
  function go(n) { if (n > 1 && !MODEL) return; S.step = n; S.tool = null; S.moving = false; render(); window.scrollTo(0, 0); }

  // ------------------------------------------------------------ 1. 도면 올리기
  function step1() {
    if (!MODEL) {
      $app.innerHTML = `<section class="f-hero">
        <div class="f-hero-text">
          <h1>조경 도면을 올리면<br>3D로 세워 보고, 고친 내용은 도면으로 돌아감</h1>
          <ol class="f-flow"><li><b>1</b>DXF 도면 올리기</li><li><b>2</b>3D에서 보고 고치기</li><li><b>3</b>수정 도면·준공도면 받기</li></ol>
          <div class="f-drop" id="drop">
            <input type="file" id="file" accept=".dxf" hidden>
            <p><b>DXF 파일을 여기에 끌어 놓기</b><br><span class="muted small">DWG는 CAD에서 DXF로 저장 · 레이어 이름으로 수목·시설·포장을 자동 구분</span></p>
            <div class="f-drop-btns"><button class="btn primary" data-act="pick">파일 고르기</button><button class="btn" data-act="sample">예시 도면으로 시작</button></div>
          </div>
          ${msg ? `<p class="f-msg warn">${esc(msg)}</p>` : ''}
        </div>
        <figure class="f-hero-fig"><img src="static/sample/preview.svg" alt="예시 도면: 단지 중앙광장 48m×32m" onerror="this.parentElement.remove()"><figcaption class="small muted">예시 도면: 가상의 단지 중앙광장 48m × 32m</figcaption></figure>
      </section>`;
      const drop = document.getElementById('drop'), file = document.getElementById('file');
      file.onchange = () => file.files[0] && readFile(file.files[0]);
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); };
      return;
    }
    const objs = CUR.objects.filter((o) => !o.deleted && o.origin === 'design');
    const n = (f) => objs.filter(f).length;
    const warn = [];
    if (MODEL.boundaryGuessed) warn.push('대지 경계 레이어 없음: 도면 전체 범위를 대지로 봄');
    if (!MODEL.areas.some((a) => a.cls === 'planting')) warn.push('식재지 레이어 없음: 조경면적·식재 수량 검토 불가');
    const unknown = MODEL.layers.filter((l) => l.cls === 'other' && l.count);
    $app.innerHTML = `<div class="page-title"><div><h1>${esc(S.name || '도면')}</h1><p class="muted">레이어 이름으로 자동 구분한 결과. 맞으면 바로 3D로 넘어가면 됨</p></div>
        <div class="f-title-btns"><button class="btn" data-act="reopen">다른 도면</button><button class="btn primary" data-go="2">3D로 보기 →</button></div></div>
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
          <p class="small muted">단위 ${MODEL.units} · 레이어 ${MODEL.layers.length}개 · ${DOC.enc === 'euc-kr' ? '한글 cp949' : 'UTF-8'}</p>
          ${warn.map((w) => `<p class="f-msg warn small">${esc(w)}</p>`).join('')}
          ${CONF.length ? `<p class="f-msg small">원 설계에서 이미 충돌 ${CONF.length}건 확인 · 2단계에서 위치 표시</p>` : ''}
          <details class="f-layers" ${unknown.length ? 'open' : ''}><summary>레이어 구분 고치기${unknown.length ? ` · 구분 못 한 레이어 ${unknown.length}개` : ''}</summary>
            <table><thead><tr><th>레이어</th><th>개수</th><th>구분</th></tr></thead><tbody>
            ${MODEL.layers.filter((l) => l.count).map((l) => `<tr><td>${esc(l.name)}</td><td class="num">${l.count}</td><td><select data-layer="${esc(l.name)}">${Object.entries(C.LAYER_CLASSES).map(([k, t]) => `<option value="${k}" ${l.cls === k ? 'selected' : ''}>${t}</option>`).join('')}</select></td></tr>`).join('')}
            </tbody></table>
            ${S.changes.length ? '<p class="small muted">구분을 바꾸면 현장 변경 기록은 비워짐</p>' : ''}
          </details>
        </div>
      </div>`;
  }
  async function readFile(f) {
    msg = null;
    if (!/\.dxf$/i.test(f.name)) { msg = /\.dwg$/i.test(f.name) ? 'DWG는 바로 읽지 못함. CAD에서 "다른 이름으로 저장 → DXF"로 저장해 올려 주세요.' : 'DXF 파일만 읽음'; render(); return; }
    try { S.layerMap = {}; S.changes = []; S.sel = null; openDrawing(new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.dxf$/i, '')); }
    catch (e) { msg = `도면을 읽지 못함: ${e.message}`; MODEL = null; }
    render();
  }
  async function openSample() {
    const res = await fetch('static/sample/sample_site.dxf');
    S.layerMap = {}; S.changes = []; S.sel = null;
    openDrawing(new Uint8Array(await res.arrayBuffer()), '예시단지 중앙광장 조경 계획도');
    render();
  }

  // ------------------------------------------------------------ 2. 3D에서 보고 고치기
  const floorSet = () => C.PROFILE.floorBy[S.profile.kind] || C.PROFILE.floorBy.apt;
  const floorOf = () => { const f = floorSet().opts, o = f.find((q) => q[0] === S.profile.floor) || f[Math.min(1, f.length - 1)]; return o[2]; };
  function step2() {
    if (!document.getElementById('stage')) {
      $app.innerHTML = `<div class="f-work">
        <section class="f-stage">
          <div class="f-kindbar" id="kindbar" role="group" aria-label="단지 종류"></div>
          <div class="f-status" id="status"></div>
          <div class="f-canvas-wrap"><div class="f-canvas" id="stage"><p class="viewer-msg">3D 불러오는 중…</p></div>
          <div class="f-views" id="views"></div></div>
          <p class="f-hint" id="hint"></p>
        </section>
        <aside class="f-side" id="side"></aside>
      </div>`;
      loadViewer();
    }
    renderKind(); renderStatus(); renderViews(); renderSide();
  }
  function renderKind() {
    const el = document.getElementById('kindbar'); if (!el) return;
    el.innerHTML = C.KINDS.map((k) => `<button data-prof="kind" data-v="${k.key}" aria-pressed="${S.profile.kind === k.key}">${k.label}</button>`).join('');
  }
  async function loadViewer() {
    const box = document.getElementById('stage');
    try {
      view3d = view3d || await import('./site3d.js');
      if (S.step !== 2 || !document.getElementById('stage')) return;
      box.innerHTML = '';
      viewer = view3d.mount(box, { model: CUR, conflicts: CONF, selected: S.sel, onPick, onHover, kind: S.profile.kind });
    } catch (e) { box.innerHTML = '<p class="viewer-msg">이 기기에서는 3D를 열 수 없음. 인터넷 연결을 확인해 주세요.</p>'; }
  }
  function refresh(opts = {}) {
    recompute();
    if (viewer) viewer.update(CUR, { conflicts: CONF, selected: S.sel });
    renderStatus(); renderSide(opts); save();
  }
  function renderStatus() {
    const el = document.getElementById('status'); if (!el) return;
    const hard = CONF.filter((c) => c.sev === '충돌').length, soft = CONF.length - hard, bad = CK.items.filter((i) => !i.ok).length;
    el.innerHTML = `<button class="f-chip ${hard ? 'bad' : 'ok'}" data-tab="review">충돌 ${hard}</button><button class="f-chip ${soft ? 'mid' : 'ok'}" data-tab="review">주의 ${soft}</button><button class="f-chip ${bad ? 'bad' : 'ok'}" data-tab="review">기준 미달 ${bad}</button><button class="f-chip" data-tab="edit">현장 변경 ${S.changes.length}건</button>`;
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = S.tool ? `${C.TYPES[S.tool].label}: 놓을 자리를 누름 · 다시 누르면 계속 놓음` : S.moving ? `${S.sel}: 옮길 자리를 누름` : '객체를 누르면 선택 · 끌어서 돌리기, 두 손가락으로 확대';
  }
  function renderViews() {
    const el = document.getElementById('views'); if (!el) return;
    const cur = viewer ? viewer.view() : 'oblique';
    el.innerHTML = [['oblique', '비스듬히'], ['top', '위에서'], ['eye', '사람 눈높이'], ['floor', `${floorOf()}층${S.profile.kind === 'apt' ? ' 창' : ''}에서`]].map(([k, t]) => `<button data-view="${k}" aria-pressed="${cur === k}">${t}</button>`).join('');
  }
  function renderSide(opts = {}) {
    const el = document.getElementById('side'); if (!el) return;
    const tabs = [['option', '옵션'], ['edit', '고치기'], ['review', '검토']];
    el.innerHTML = `<div class="f-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${t}${k === 'review' && CONF.length ? ` <span class="dot">${CONF.length}</span>` : ''}</button>`).join('')}</div>
      <div class="f-pane">${S.tab === 'option' ? optionPane() : S.tab === 'edit' ? editPane() : reviewPane()}</div>
      <div class="f-next"><button class="btn primary big" data-go="3">도면 받기 →</button></div>`;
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
    return `<div class="f-group"><h3>${PR.region.label}</h3>${seg('region', PR.region.opts, true)}</div>
      <div class="f-group"><h3>${floorSet().label}</h3>${seg('floor', floorSet().opts, true)}</div>
      <div class="f-group"><h3>${PR.near.label} <small>여러 개</small></h3>${seg('near', PR.near.opts)}</div>
      <div class="f-group"><h3>${PR.life.label} <small>여러 개</small></h3>${seg('life', PR.life.opts)}</div>
      <div class="f-group"><h3>추천 ${adv.length}건</h3>
        ${adv.length ? `<ul class="f-advice">${adv.map((a, i) => `<li><span class="tag">${esc(a.tag)}</span><b>${esc(a.title)}</b><p class="small muted">${esc(a.why)}</p>
          <div class="f-adv-btns">${a.act ? `<button class="btn sm primary" data-adv="${i}">도면에 반영 (${a.act.spots.length}곳)</button>` : ''}${a.view ? `<button class="btn sm" data-advview="${a.view}">${a.view}층 시점</button>` : ''}${a.act && !a.act.spots.length ? '<span class="small muted">빈 자리 없음</span>' : ''}</div></li>`).join('')}</ul>`
        : '<p class="small muted">위 옵션을 고르면 이 도면에 맞춘 추천이 나옴</p>'}
      </div>`;
  }
  // 고치기: 팔레트, 선택한 객체, 변경 기록
  function editPane() {
    const items = Object.entries(C.TYPES).filter(([, t]) => t.ui === S.ui && t.kinds.includes(S.profile.kind));
    const o = S.sel && CUR.objects.find((q) => q.id === S.sel && !q.deleted);
    const last = o && [...S.changes].reverse().find((c) => c.id === o.id);
    const sc = o ? CONF.filter((c) => c.a === o.id || c.b === o.id) : [];
    return `<div class="f-group"><h3>추가하기</h3>
        <div class="f-cats" role="tablist">${C.UI_CATS.map((c) => `<button role="tab" data-ui="${c.key}" aria-selected="${S.ui === c.key}">${c.label}</button>`).join('')}</div>
        ${(() => {
          const btn = ([k, t]) => `<button data-tool="${k}" aria-pressed="${S.tool === k}"><b>${t.label}</b><small>${t.r ? `ø${r1(t.r * 2)}m` : `${t.w}×${t.d}m`}</small></button>`;
          if (!items.length) return '<div class="f-items"><span class="small muted">이 단지 종류에서 쓰는 항목 없음</span></div>';
          const grps = [...new Set(items.map(([, t]) => t.grp || ''))];
          return grps.map((gname) => `${gname ? `<p class="f-grp">${gname}</p>` : ''}<div class="f-items">${items.filter(([, t]) => (t.grp || '') === gname).map(btn).join('')}</div>`).join('');
        })()}
        ${S.tool ? '<button class="btn sm ghost" data-tool="">놓기 그만</button>' : ''}
      </div>
      <div class="f-group f-selbox">${o ? `<h3>${esc(o.id)} ${esc(o.label)} <small>${o.origin === 'field' ? '현장 추가' : o.moved ? `원 설계에서 ${r1(Math.hypot(o.x - o.x0, o.y - o.y0))}m 이동` : '원 설계 위치'}</small></h3>
          <p class="small muted">위치 (${r1(o.x)}, ${r1(o.y)}) m</p>
          ${sc.map((c) => `<p class="f-msg ${c.sev === '충돌' ? 'warn' : ''} small">${esc(c.msg)}</p>`).join('')}
          ${sc.length && o.cat !== 'obstacle' ? (() => { const nc = C.nearestClear(CUR, o.id); return nc ? `<button class="btn sm primary f-fix" data-fix="${nc.x},${nc.y}">충돌 없는 가까운 자리로 ${nc.d}m 옮기기</button>` : '<p class="small muted">5m 안에 충돌 없는 자리 없음</p>'; })() : ''}
          <div class="f-nudge"><button data-nudge="-0.5,0" aria-label="서쪽으로 0.5m">←</button><button data-nudge="0,0.5" aria-label="북쪽으로 0.5m">↑</button><button data-nudge="0,-0.5" aria-label="남쪽으로 0.5m">↓</button><button data-nudge="0.5,0" aria-label="동쪽으로 0.5m">→</button><span class="small muted">0.5m씩</span></div>
          <div class="f-sel-btns"><button class="btn sm ${S.moving ? 'primary' : ''}" data-act="moving">${S.moving ? '옮길 자리 누르는 중' : '눌러서 옮기기'}</button>${o.origin === 'design' && (o.moved) ? '<button class="btn sm" data-act="restore">원위치</button>' : ''}<button class="btn sm" data-act="del">빼기</button></div>
          ${last ? `<label class="f-reason">변경 사유 (R${last.n})<input id="reason" value="${esc(last.reason || '')}" placeholder="예: 현장 맨홀 확인, 배수 경사"></label>` : ''}`
        : '<h3>선택한 객체 없음</h3><p class="small muted">3D에서 나무·시설·맨홀을 누르면 여기서 옮기거나 뺄 수 있음</p>'}
      </div>
      <div class="f-group"><h3>현장 변경 ${S.changes.length}건</h3>${changeList(true)}</div>`;
  }
  function changeList(compact) {
    if (!S.changes.length) return '<p class="small muted">아직 없음</p>';
    const rows = C.changeRows(MODEL, S.changes);
    return `<ol class="f-log">${rows.map((r) => `<li><button class="link" data-selid="${esc(r.id)}">R${r.n} ${esc(r.id)}</button> ${esc(r.what)}${r.reason ? ` · <span class="muted">${esc(r.reason)}</span>` : ''}${compact ? '' : ` · ${esc(r.by)}`} <span class="status ${r.approved ? 'good' : 'gray'}">${r.approved ? '승인' : '검토중'}</span></li>`).join('')}</ol>`;
  }
  function reviewPane() {
    const byCause = (k) => CONF.filter((c) => c.cause === k);
    const list = (arr) => arr.length ? `<ul class="f-conf">${arr.map((c) => `<li class="${c.sev === '충돌' ? 'bad' : 'mid'}"><button class="link" data-selid="${esc(c.a)}">${esc(c.a)}</button> <span class="tag">${esc(c.kind)}</span> ${esc(c.msg.replace(/^[^:]*: /, ''))}</li>`).join('')}</ul>` : '<p class="small muted">없음</p>';
    return `<div class="f-group"><h3>현장 변경으로 생긴 충돌 ${byCause('field').length}</h3>${list(byCause('field'))}</div>
      <div class="f-group"><h3>원 설계에 있던 충돌 ${byCause('design').length}</h3>${list(byCause('design'))}</div>
      <div class="f-group"><h3>기준 검토</h3>${checksTable(true)}</div>`;
  }
  function checksTable(compact) {
    return `<table class="f-checks"><tbody>${CK.items.map((i) => `<tr class="${i.ok ? '' : 'bad'}"><th>${esc(i.label)}</th><td class="num">${esc(i.value)}</td><td class="small muted">${esc(i.need)}</td><td><span class="status ${i.ok ? 'good' : 'warn'}">${i.ok ? '충족' : '미달'}</span></td></tr>
      ${compact ? '' : `<tr class="basis"><td colspan="4">${esc(i.detail)} · 근거: ${esc(i.basis)} <span class="tag">${esc(i.level)}</span></td></tr>`}`).join('')}</tbody></table>
      ${compact ? '<p class="small muted">근거·확인 수준은 3단계 보고서에 표시</p>' : ''}`;
  }

  // 변경 기록
  const roleName = () => ROLE_FULL[S.role];
  function pushChange(c) { S.changes.push({ ...c, by: roleName(), at: stamp(), approved: false }); }
  function addAt(type, x, y, reason) { pushChange({ op: 'add', type, x: r1(x), y: r1(y), reason: reason || '' }); }
  function moveTo(id, x, y) {
    const last = S.changes[S.changes.length - 1];
    if (last && last.op === 'move' && last.id === id) { last.x = r1(x); last.y = r1(y); last.at = stamp(); last.approved = false; }
    else {
      const add = S.changes.find((c) => c.op === 'add' && c.id === id);
      if (add) { add.x = r1(x); add.y = r1(y); }   // 현장에서 추가한 것은 추가 위치를 고침
      else pushChange({ op: 'move', id, x: r1(x), y: r1(y), reason: '' });
    }
  }
  function removeSel() {
    const o = CUR.objects.find((q) => q.id === S.sel); if (!o) return;
    if (o.origin === 'field') S.changes = S.changes.filter((c) => c.id !== o.id);
    else pushChange({ op: 'delete', id: o.id, reason: '' });
    S.sel = null; S.moving = false;
  }

  // 3D 누르기
  function onPick({ id, pt }) {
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
    if (id && S.tab === 'option') S.tab = 'edit';
    refresh();
  }
  function onHover({ pt }) {
    if (!viewer) return;
    if (!S.tool && !(S.moving && S.sel)) { viewer.setGhost(null); return; }
    if (!pt) { viewer.setGhost(null); return; }
    const type = S.tool || (CUR.objects.find((o) => o.id === S.sel) || {}).type;
    const t = C.TYPES[type]; if (!t) return;
    const bad = S.tool ? C.placeCheck(CUR, type, pt.x, pt.y) : C.moveCheck(CUR, S.sel, pt.x, pt.y);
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
    const hard = CONF.filter((c) => c.sev === '충돌').length, bad = CK.items.filter((i) => !i.ok).length, pend = rows.filter((r) => !r.approved).length;
    const lh = S.role === 'lh';
    $app.innerHTML = `<div class="page-title ${hard || bad ? 'bad' : 'ok'}"><div><h1>현장 변경 ${rows.length}건 · 충돌 ${hard} · 기준 미달 ${bad}</h1>
        <p class="muted">${hard || bad ? '남은 충돌·미달은 보고서에 그대로 표시됨' : '충돌과 기준 미달 없음'}${pend ? ` · 승인 대기 ${pend}건` : ''}</p></div>
        <div class="f-title-btns"><button class="btn" data-go="2">← 3D로 돌아가기</button></div></div>
      <div class="f-out">
        <section class="f-out-plot">
          <div class="seg" role="group" aria-label="도면">${[['design', '원 설계'], ['revised', '수정 도면'], ['asbuilt', '준공도면']].map(([k, t]) => `<button data-plot="${k}" aria-pressed="${S.plot === k}">${t}</button>`).join('')}</div>
          <div class="f-sheet">${PL.planSvg(CUR, { mode: S.plot, conflicts: S.plot === 'design' ? [] : CONF, title: { design: '원 설계 도면', revised: '수정 도면', asbuilt: '준공도면' }[S.plot] })}</div>
          <p class="small muted">${S.plot === 'revised' ? '빨간 원·R번호: 현장 변경 · 점선 원: 원래 자리 · 화살표: 이동' : S.plot === 'asbuilt' ? '최종 위치만 표시. 현장에서 확인한 매설물 포함' : '올린 도면 그대로'}</p>
        </section>
        <section class="f-out-side">
          <div class="f-dl">
            <button class="btn primary big" data-dl="revised">수정 도면 DXF</button>
            <button class="btn big" data-dl="asbuilt">준공도면 DXF</button>
            <div class="f-dl-row"><button class="btn" data-dl="csv">변경 내역 CSV</button><button class="btn" data-dl="md">검토 보고서</button><button class="btn" data-act="print">인쇄</button></div>
            <p class="small muted">원본 DXF는 그대로 두고 바뀐 객체만 고침. 수정 도면에는 REV-현장변경 레이어로 변경 표시·내역을 추가함</p>
          </div>
          <h2 class="f-h2">변경 내역 ${lh ? '' : '<small class="muted">입주자 요청은 시공사 조경 담당이 승인</small>'}</h2>
          ${rows.length ? `<table class="f-table"><thead><tr><th>번호</th><th>내용</th><th>작성</th><th>승인</th></tr></thead><tbody>
            ${rows.map((r, i) => `<tr><td>R${r.n}</td><td>${esc(r.id)} ${esc(r.what)}${r.reason ? `<br><span class="small muted">${esc(r.reason)}</span>` : ''}</td><td class="small">${esc(r.by)}<br><span class="muted">${esc(r.at)}</span></td>
              <td><label class="f-ap"><input type="checkbox" data-approve="${i}" ${r.approved ? 'checked' : ''} ${lh ? '' : 'disabled'}> ${r.approved ? '승인' : '검토중'}</label></td></tr>`).join('')}
          </tbody></table>${lh && pend ? '<button class="btn sm" data-act="approve-all">모두 승인</button>' : ''}` : '<p class="small muted">현장 변경 없음</p>'}
          <h2 class="f-h2">기준 검토</h2>
          ${checksTable(false)}
          <h2 class="f-h2">남은 충돌 ${CONF.length}</h2>
          ${CONF.length ? `<ul class="f-conf">${CONF.map((c) => `<li class="${c.sev === '충돌' ? 'bad' : 'mid'}"><span class="tag">${c.cause === 'field' ? '현장 변경' : '원 설계'}</span> ${esc(c.msg)}</li>`).join('')}</ul>` : '<p class="small muted">없음</p>'}
          ${S.profile.region || S.profile.floor || S.profile.near.length || S.profile.life.length ? `<h2 class="f-h2">거주자 옵션</h2><p class="small">${esc(profileText())}</p>` : ''}
        </section>
      </div>`;
  }
  const profileText = () => {
    const P = S.profile, PR = C.PROFILE, lab = (k, v) => (PR[k].opts.find((o) => o[0] === v) || [, v])[1];
    return [C.KINDS.find((k) => k.key === P.kind).label, P.region && lab('region', P.region), P.floor && lab('floor', P.floor), ...P.near.map((v) => lab('near', v)), ...P.life.map((v) => lab('life', v))].filter(Boolean).join(' · ');
  };
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportFile(kind) {
    const base = (S.name || '도면').replace(/[\\/:*?"<>|]/g, '_'), d = today();
    if (kind === 'revised' || kind === 'asbuilt') {
      const text = C.exportDxf(DOC, MODEL, S.changes, { mode: kind, date: d });
      download(`${base}_${kind === 'revised' ? '수정' : '준공'}_${d}.dxf`, new Blob([C.encode(text, DOC.enc)], { type: 'application/dxf' }));
    } else if (kind === 'csv') {
      const rows = C.changeRows(MODEL, S.changes);
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = ['번호,객체,종류,내용,사유,작성,시각,승인', ...rows.map((r, i) => [`R${r.n}`, r.id, S.changes[i].op, r.what, r.reason, r.by, r.at, r.approved ? '승인' : '검토중'].map(q).join(','))].join('\r\n');
      download(`${base}_변경내역_${d}.csv`, '﻿' + csv, 'text/csv');
    } else if (kind === 'md') download(`${base}_검토보고서_${d}.md`, reportMd(), 'text/markdown');
  }
  function reportMd() {
    const rows = C.changeRows(MODEL, S.changes);
    return [`# ${S.name} 현장 변경 검토 보고서`, '', `- 작성: ${today()} · ${roleName()}`, `- 도면: ${S.name}.dxf (단위 ${MODEL.units}, 대지 ${CK.site_m2}㎡, 식재지 ${CK.planting_m2}㎡)`, `- 거주자 옵션: ${profileText()}`, '',
      `## 현장 변경 ${rows.length}건`, '', '| 번호 | 내용 | 사유 | 작성 | 승인 |', '|---|---|---|---|---|', ...rows.map((r) => `| R${r.n} | ${r.id} ${r.what} | ${r.reason || '—'} | ${r.by} ${r.at} | ${r.approved ? '승인' : '검토중'} |`), '',
      `## 충돌 ${CONF.length}건`, '', ...(CONF.length ? CONF.map((c) => `- [${c.sev}·${c.cause === 'field' ? '현장 변경' : '원 설계'}] ${c.msg}`) : ['- 없음']), '',
      '## 기준 검토', '', '| 항목 | 도면 값 | 기준 | 판정 | 근거 | 확인 수준 |', '|---|---|---|---|---|---|', ...CK.items.map((i) => `| ${i.label} | ${i.value} | ${i.need} | ${i.ok ? '충족' : '미달'} | ${i.basis} | ${i.level} |`), '',
      '> 기준값은 검토 보조용. 법령·조례·발주처 기준 원문 확인 필요. 정식 설계·시공 승인을 대신하지 않음.', ''].join('\n');
  }

  // ------------------------------------------------------------ 이벤트
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('button,[data-go]'); if (!el || el.disabled) return;
    const d = el.dataset;
    if (d.go) { e.preventDefault(); go(+d.go); return; }
    if (d.role) { S.role = d.role; render(); return; }
    if (d.act === 'pick') { document.getElementById('file').click(); return; }
    if (d.act === 'sample') { await openSample(); return; }
    if (d.act === 'reopen') { MODEL = null; DOC = null; S.text = null; S.name = null; S.changes = []; S.sel = null; render(); return; }
    if (d.act === 'print') { window.print(); return; }
    if (d.view) { if (!viewer) return; d.view === 'floor' ? viewer.setView('floor', floorOf()) : viewer.setView(d.view); setTimeout(renderViews, 0); return; }
    if (d.tab) { S.tab = d.tab; renderSide(); save(); return; }
    if (d.prof) {
      const P = S.profile, k = d.prof, v = d.v;
      if (C.PROFILE[k] && !C.PROFILE[k].one) P[k] = P[k].includes(v) ? P[k].filter((x) => x !== v) : [...P[k], v];
      else P[k] = P[k] === v && k !== 'kind' ? null : v;
      if (k === 'kind') {
        if (!floorSet().opts.some((o) => o[0] === P.floor)) P.floor = null;   // 상가·주택에는 고층이 없음
        if (S.tool && !C.TYPES[S.tool].kinds.includes(v)) S.tool = null;
        if (viewer) viewer.setKind(v);
        const kl = C.KINDS.find((q) => q.key === v).label;
        setTimeout(() => flash(`${kl}: 건물 모양·추가 목록·추천이 바뀜`), 0);
      }
      ADV = null; renderKind(); renderSide(); renderViews(); save();
      if (k === 'floor' && P.floor && viewer) { viewer.setView('floor', floorOf()); setTimeout(renderViews, 0); }
      return;
    }
    if (d.adv != null) {
      const a = advice()[+d.adv]; if (!a || !a.act) return;
      a.act.spots.forEach((p) => addAt(a.act.type, p.x, p.y, a.act.reason));
      refresh(); flash(`${a.tag}: ${C.TYPES[a.act.type].label} ${a.act.spots.length}개 반영`); return;
    }
    if (d.advview) { if (viewer) { viewer.setView('floor', +d.advview); setTimeout(renderViews, 0); } return; }
    if (d.ui) { S.ui = d.ui; S.tool = null; renderSide(); renderStatus(); return; }
    if (d.tool != null) { S.tool = d.tool || null; S.moving = false; if (!S.tool && viewer) viewer.setGhost(null); renderSide(); renderStatus(); return; }
    if (d.selid) {
      S.sel = d.selid; S.tab = S.step === 2 ? 'edit' : S.tab;
      const o = CUR.objects.find((q) => q.id === d.selid);
      if (viewer && o) viewer.focus(o.x, o.y);
      refresh(); return;
    }
    if (d.nudge && S.sel) {
      const [dx, dy] = d.nudge.split(',').map(Number), o = CUR.objects.find((q) => q.id === S.sel);
      if (o) { moveTo(o.id, o.x + dx, o.y + dy); refresh(); } return;
    }
    if (d.fix && S.sel) { const [x, y] = d.fix.split(',').map(Number); moveTo(S.sel, x, y); refresh({ focusReason: true }); flash(`${S.sel} 옮김 · 충돌 없음`); return; }
    if (d.act === 'moving') { S.moving = !S.moving; S.tool = null; renderSide(); renderStatus(); return; }
    if (d.act === 'restore' && S.sel) { S.changes = S.changes.filter((c) => !(c.id === S.sel && c.op === 'move')); refresh(); return; }
    if (d.act === 'del') { removeSel(); refresh(); return; }
    if (d.plot) { S.plot = d.plot; render(); return; }
    if (d.dl) { exportFile(d.dl); return; }
    if (d.act === 'approve-all') { S.changes.forEach((c) => { c.approved = true; }); render(); return; }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.layer) { S.layerMap[t.dataset.layer] = t.value; S.changes = []; S.sel = null; openDrawing(S.text, S.name, S.enc); render(); }
    if (t.dataset.approve != null && S.role === 'lh') { S.changes[+t.dataset.approve].approved = t.checked; render(); }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'reason' && S.sel) {
      const last = [...S.changes].reverse().find((c) => c.id === S.sel);
      if (last) { last.reason = e.target.value; save(); }
    }
  });
  window.addEventListener('keydown', (e) => {
    if (S.step !== 2 || e.target.closest('input,textarea,select')) return;
    if (e.key === 'Escape') { S.tool = null; S.moving = false; if (viewer) viewer.setGhost(null); renderSide(); renderStatus(); }
    const k = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, 0.5], ArrowDown: [0, -0.5] }[e.key];
    if (k && S.sel) { e.preventDefault(); const o = CUR.objects.find((q) => q.id === S.sel); if (o) { moveTo(o.id, o.x + k[0], o.y + k[1]); refresh(); } }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { removeSel(); refresh(); }
  });

  // 시연: #demo 는 예시 도면을 열고 2단계로
  if (location.hash === '#demo') { history.replaceState(null, '', location.pathname); S.step = 1; openSample().then(() => go(2)); }
  else render();
})();
