/* 같은공간 MVP — 요청 듣기 → 배치 비교 → 시공 전 검토 */
(function () {
  const { planSVG, frontierSVG, esc } = window.AuraPlot;
  const $app = document.getElementById('app');
  const KEY = 'aura-mvp-v1';
  const ROLES = { resident: '입주민', office: '관리사무소', pro: '설계·시공' };
  const STEPS = [
    { n: 1, label: '요청 듣기' },
    { n: 2, label: '배치 비교' },
    { n: 3, label: '시공 전 검토' },
  ];

  const blankReq = () => ({
    shelters: { value: null, priority: '미정', evidence: '' },
    planting_m2: { value: null, priority: '미정', evidence: '' },
    other_requests: [],
    question: null,
  });
  const fresh = () => ({
    step: 1, role: 'resident', messages: [], req: null,
    src: { shelters: null, planting_m2: null }, plantingOpen: false, mode: null,
    result: null, abShow: 'A', chosen: null, reason: '',
    edit: { selected: null, preview: null, error: null },
    review: { items: null, log: [], approved: null },
  });

  let S = (() => { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return fresh(); } })();
  let SITE = null, STATUSES = [], busy = false, modal = null, listening = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
  const now = () => new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return res.json();
  }

  // ------------------------------------------------------------ 공통 조각
  const icon = {
    send: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    mic: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    chat: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    grid: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>',
    person: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  };

  const reachable = (n) => n === 1 || (n === 2 && S.result) || (n === 3 && S.chosen);
  const priOf = (e) => (e.priority === '미정' ? '선호' : e.priority);
  const condText = (req) => {
    const r = req || blankReq();
    const s = r.shelters.value != null ? `쉼터 ${r.shelters.value}곳 (${priOf(r.shelters)})` : '쉼터 수 미정';
    const p = r.planting_m2.value != null ? `식재 ${r.planting_m2.value}㎡ 이상 (${priOf(r.planting_m2)})`
      : S.plantingOpen ? '식재 기준 없음 · 최대로' : '식재 기준 미정';
    return `${s} · ${p}`;
  };

  // ------------------------------------------------------------ 헤더·탭
  function renderChrome() {
    document.getElementById('steps').innerHTML = STEPS.map((st, i) => {
      const cls = st.n === S.step ? 'now' : st.n < S.step || (st.n === 2 && S.result && S.step !== 2) || (st.n === 3 && S.review.approved) ? 'done' : '';
      return `${i ? '<li class="sep" aria-hidden="true"></li>' : ''}<li><button class="step ${cls}" data-action="go" data-step="${st.n}" ${reachable(st.n) ? '' : 'disabled'} ${st.n === S.step ? 'aria-current="step"' : ''}><span class="num">${st.n}</span>${st.label}</button></li>`;
    }).join('');
    document.getElementById('compactStep').textContent = `${S.step}/3 ${STEPS[S.step - 1].label}`;
    document.getElementById('roles').innerHTML = Object.entries(ROLES).map(([k, v]) =>
      `<button data-action="role" data-role="${k}" aria-pressed="${S.role === k}">${v}</button>`).join('');
    const tabs = [
      { n: 1, label: '요청', ic: icon.chat }, { n: 2, label: '비교', ic: icon.grid }, { n: 3, label: '검토', ic: icon.check },
    ];
    document.getElementById('tabbar').innerHTML = tabs.map((t) =>
      `<button data-action="go" data-step="${t.n}" ${reachable(t.n) ? '' : 'disabled'} ${S.step === t.n ? 'aria-current="page"' : ''}><span class="ic">${t.ic}</span>${t.label}</button>`).join('')
      + `<button data-action="role-cycle" aria-label="보는 사람 바꾸기"><span class="ic">${icon.person}</span>${ROLES[S.role]}</button>`;
  }

  // ------------------------------------------------------------ 1. 요청 듣기
  const EXAMPLES = [
    '쉼터 두 곳은 꼭 필요하고, 식재 면적도 136㎡ 이상이면 좋겠어요.',
    '산책로는 그대로 두고 그늘 쉼터를 두 곳 만들어 주세요.',
    '저는 쉼터 1곳이면 되는데 옆집은 쉼터 2곳을 원해요. 밤에 어두워서 조명도 있었으면 해요.',
  ];

  function renderListen() {
    const r = S.req || blankReq();
    const msgs = S.messages.map((m, i) => {
      if (m.who === 'me') return `<div class="msg me"><div class="bubble">${esc(m.text)}</div></div>`;
      const fu = m.followUp && !m.answered && i === S.messages.length - 1 ? m.followUp : null;
      return `<div class="msg ai"><div class="bubble">
          <div class="${m.followUp ? 'q' : ''}">${esc(m.text)}</div>
          ${m.read ? `<div class="read">${m.read.map((x) => `<span class="tag ${x.kind}">${esc(x.label)}</span>`).join('')}</div>` : ''}
        </div></div>
        ${fu ? `<div class="chips">${fu.options.map((o) => `<button class="chip" data-action="chip" data-field="${fu.field}" data-value="${o.value === null ? '' : o.value}" data-label="${esc(o.label)}">${esc(o.label)}</button>`).join('')}<button class="chip dashed" data-action="focus-input">직접 입력</button></div>` : ''}`;
    }).join('');

    const srcText = (f) => {
      const s = S.src[f];
      if (!s) return '';
      return `<span class="src">${s === 'user' ? '직접 수정' : s === 'claude' ? 'AI 해석' : '규칙 해석'}</span>`;
    };
    const priSeg = (f, e) => `<span class="seg" role="group" aria-label="중요도">
        <button class="must" data-action="pri" data-field="${f}" data-p="필수" aria-pressed="${e.value != null && e.priority === '필수'}" ${e.value == null ? 'disabled' : ''}>필수</button>
        <button data-action="pri" data-field="${f}" data-p="선호" aria-pressed="${e.value != null && e.priority !== '필수'}" ${e.value == null ? 'disabled' : ''}>선호</button></span>`;
    const ev = (e) => e.evidence ? `<div class="evidence">원문 <q>${esc(e.evidence)}</q></div>` : '';
    const sv = r.shelters, pv = r.planting_m2;
    const mode = !S.mode ? '' : S.mode.source === 'claude'
      ? '<span class="mode on">Claude 해석</span>'
      : `<span class="mode" title="${esc(S.mode.note || '')}">체험 모드 · 규칙 해석</span>`;
    const canSolve = sv.value != null;

    $app.innerHTML = `
    <div class="listen">
      <section class="chat" aria-label="요청 대화">
        <div class="chat-head">
          <h2>입주민 요청</h2>
          <p>평소 말투로 적으면 쉼터 수와 식재 면적을 조건으로 옮겨요.</p>
        </div>
        <div class="chat-body">
          ${S.messages.length ? '' : `<div class="examples"><span class="label">예시 문장</span>${EXAMPLES.map((t) => `<button data-action="example" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
          <div class="chat-log">${msgs}
            ${busy ? '<div class="msg ai"><div class="bubble"><span class="typing">해석 중…</span></div></div>' : ''}
          </div>
        </div>
        <form class="composer" data-form="send">
          <button type="button" class="round mic ${listening ? 'on' : ''} ${'webkitSpeechRecognition' in window || 'SpeechRecognition' in window ? '' : 'hidden'}" data-action="mic" aria-label="${listening ? '듣기 멈추기' : '말로 입력'}">${icon.mic}</button>
          <label for="msg" class="hidden">요청 입력</label>
          <input id="msg" autocomplete="off" placeholder="예: 쉼터는 두 곳 꼭 필요해요" ${busy ? 'disabled' : ''}>
          <button class="round send" type="submit" aria-label="보내기" ${busy ? 'disabled' : ''}>${icon.send}</button>
        </form>
      </section>

      <aside class="notes" aria-label="정리된 조건">
        <div class="card">
          <div class="notes-head"><h2>정리된 조건</h2>${mode}</div>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">그늘 쉼터 (최소)${srcText('shelters')}</span>${priSeg('shelters', sv)}</div>
            <div class="cond-top">
              <span class="cond-val">
                <button class="step-btn" data-action="s-dec" aria-label="쉼터 줄이기">−</button>
                <span class="v">${sv.value == null ? '<span class="unknown">미정</span>' : `${sv.value}곳`}</span>
                <button class="step-btn" data-action="s-inc" aria-label="쉼터 늘리기">+</button>
              </span>
              <span class="small muted">${sv.value ? `벤치 ${sv.value * 2}개` : '3m×3m, 벤치 2개'}</span>
            </div>
            ${ev(sv)}
          </div>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">식재 면적 (최소)${srcText('planting_m2')}</span>${priSeg('planting_m2', pv)}</div>
            <div class="cond-top">
              <span class="cond-val">
                <input class="num-in" type="number" min="0" step="4" inputmode="numeric" data-input="planting" value="${pv.value ?? ''}" placeholder="${S.plantingOpen ? '최대' : '미정'}" aria-label="식재 면적 ㎡"><span>㎡</span>
              </span>
              <label class="small"><input type="checkbox" data-input="planting-open" ${S.plantingOpen && pv.value == null ? 'checked' : ''}> 기준 없음 (최대로)</label>
            </div>
            ${ev(pv)}
          </div>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">산책로 · 출입구</span><span class="small muted">고정</span></div>
          </div>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">그 밖의 요청</span><span class="small muted">${r.other_requests.length}건 · 시공 전 검토로</span></div>
            ${r.other_requests.length ? `<div class="others">${r.other_requests.map((o, i) => `<div class="other"><span class="cat">${esc(o.category)}</span><span style="flex:1">${esc(o.text)}</span><button class="del" data-action="other-del" data-i="${i}" aria-label="${esc(o.category)} 요청 빼기">빼기</button></div>`).join('')}</div>`
              : '<div class="evidence">조명, 배수, 높낮이처럼 배치 계산 밖의 요청</div>'}
          </div>
        </div>
        <button class="btn primary big" data-action="solve" ${canSolve && !busy ? '' : 'disabled'}>배치 계산</button>
        <p class="solve-note">${canSolve ? '배치 가능 여부와 면적은 계산값으로만 표시해요.' : '쉼터 수를 정하면 계산할 수 있어요.'}</p>
        ${S.messages.length ? '<button class="btn ghost" data-action="reset">처음부터 다시</button>' : ''}
      </aside>
    </div>`;
    const log = $app.querySelector('.chat-log');
    if (log && S.messages.length) log.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }

  function nextFollowUp() {
    const r = S.req;
    if (r.shelters.value == null) {
      return { field: 'shelters', text: r.question && r.question.includes('쉼터') ? r.question : '그늘 쉼터는 최소 몇 곳이 필요할까요?',
        options: [{ label: '1곳', value: 1 }, { label: '2곳', value: 2 }, { label: '필요 없어요', value: 0 }] };
    }
    if (r.planting_m2.value == null && !S.plantingOpen) {
      return { field: 'planting_m2', text: r.question && /식재|㎡/.test(r.question) ? r.question : '식재 면적의 최소 기준이 있나요? 없으면 남는 자리에 최대로 배치해요.',
        options: [{ label: '120㎡ 이상', value: 120 }, { label: '136㎡ 이상', value: 136 }, { label: '기준 없음 (최대로)', value: null }] };
    }
    return null;
  }

  function readPills(req) {
    const out = [];
    const s = req.shelters, p = req.planting_m2;
    out.push(s.value != null ? { label: `쉼터 ${s.value}곳 · ${priOf(s)}`, kind: s.priority === '필수' ? 'must' : '' } : { label: '쉼터 수 미정', kind: '' });
    out.push(p.value != null ? { label: `식재 ${p.value}㎡ 이상 · ${priOf(p)}`, kind: p.priority === '필수' ? 'must' : '' }
      : { label: S.plantingOpen ? '식재 최대로' : '식재 기준 미정', kind: '' });
    if (req.other_requests.length) out.push({ label: `그 밖의 요청 ${req.other_requests.length}건`, kind: '' });
    return out;
  }

  function invalidate() { S.result = null; S.chosen = null; S.edit = { selected: null, preview: null, error: null }; S.review = { items: null, log: [], approved: null }; }

  async function send(text) {
    text = (text || '').trim();
    if (!text || busy) return;
    S.messages.push({ who: 'me', text });
    S.messages.forEach((m) => { if (m.followUp) m.answered = true; });
    busy = true; render();
    try {
      const prev = S.req;
      const res = await api('/api/parse', { text, previous: prev });
      for (const f of ['shelters', 'planting_m2']) {
        if (!prev || JSON.stringify(prev[f]) !== JSON.stringify(res.requirements[f])) S.src[f] = res.source;
      }
      if (res.requirements.planting_m2.value != null) S.plantingOpen = false;
      S.req = res.requirements;
      S.mode = { source: res.source, note: res.note };
      invalidate();
      const fu = nextFollowUp();
      S.messages.push({ who: 'ai', text: '이렇게 받아 적었어요.', read: readPills(S.req) });
      if (fu) S.messages.push({ who: 'ai', text: fu.text, followUp: fu });
      else S.messages.push({ who: 'ai', text: '조건이 다 모였어요. 확인하고 배치 계산을 눌러 주세요.' });
    } catch (e) {
      S.messages.push({ who: 'ai', text: '해석하지 못했어요. 조건 칸에 직접 넣어도 같은 계산을 해요.' });
    } finally {
      busy = false; render();
      document.getElementById('msg')?.focus();
    }
  }

  function answerChip(field, raw, label) {
    S.req = S.req || blankReq();
    S.messages.forEach((m) => { if (m.followUp) m.answered = true; });
    S.messages.push({ who: 'me', text: label });
    if (field === 'planting_m2' && raw === '') {
      S.plantingOpen = true;
    } else {
      const e = S.req[field];
      e.value = Number(raw);
      if (e.priority === '미정') e.priority = '선호';
      S.src[field] = 'user';
    }
    S.req.question = null;
    invalidate();
    const fu = nextFollowUp();
    if (fu) S.messages.push({ who: 'ai', text: fu.text, followUp: fu });
    else S.messages.push({ who: 'ai', text: '조건이 다 모였어요. 확인하고 배치 계산을 눌러 주세요.', read: readPills(S.req) });
    render();
  }

  async function solve() {
    const r = S.req;
    busy = true; render();
    try {
      S.result = await api('/api/solve', {
        shelters: { value: r.shelters.value, priority: priOf(r.shelters) },
        planting_m2: { value: r.planting_m2.value, priority: priOf(r.planting_m2) },
      });
      S.chosen = null; S.abShow = 'A'; S.step = 2;
      S.edit = { selected: null, preview: null, error: null };
    } catch (e) {
      alertBox('계산 서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.');
    } finally { busy = false; render(); window.scrollTo(0, 0); }
  }

  // ------------------------------------------------------------ 2. 배치 비교
  function metricsHTML(l) {
    return `<div class="metrics">
      <div class="metric"><div class="k">그늘 쉼터</div><div class="n">${l.shelter_count}<small>곳</small></div></div>
      <div class="metric"><div class="k">벤치</div><div class="n">${l.bench_count}<small>개</small></div></div>
      <div class="metric"><div class="k">식재 면적</div><div class="n">${l.planting_m2}<small>㎡</small></div></div>
      <div class="metric"><div class="k">산책로 침범</div><div class="n">${l.walkway_intrusions + l.entrance_intrusions}<small>건</small></div></div>
    </div>`;
  }
  const diffText = (d) => `${d.item} 목표 ${d.goal}${d.unit} → ${d.result}${d.unit} (${d.diff > 0 ? '+' : ''}${d.diff}${d.unit})`;

  function renderCompare() {
    const R = S.result;
    const tone = R.status === 'ok' ? 'ok' : R.status === 'conflict' ? 'conflict' : 'bad';
    const plans = R.plans.map((p) => {
      const chosen = S.chosen && S.chosen.key === p.key;
      const status = p.requires_consent ? '<span class="status warn">필수 조건 변경 필요</span>'
        : p.recommended ? `<span class="status good">${p.meets_all ? '조건 모두 충족' : '필수 조건 유지'}</span>`
        : p.kind === 'compare' ? '<span class="status gray">비교용</span>' : '';
      return `<article class="card plan ${chosen ? 'chosen' : ''}" data-key="${p.key}">
        <div class="plan-head"><span class="key">${p.key}</span><h3>${esc(p.title)}</h3>${status}</div>
        ${planSVG(p.layout, SITE, { label: `${p.key}안 배치도` })}
        ${metricsHTML(p.layout)}
        ${p.diffs.length ? p.diffs.map((d) => `<div class="diff">${esc(diffText(d))}</div>`).join('') : '<div class="diff ok">요청 조건 충족</div>'}
        ${p.requires_consent ? `<div class="consent-note">${esc(p.consent_reason)}. 선택하려면 변경 동의 필요.</div>` : ''}
        <button class="btn ${chosen ? '' : 'primary'}" data-action="choose" data-key="${p.key}" ${chosen ? 'disabled' : ''}>${chosen ? '선택됨' : `${p.key}안 선택`}</button>
      </article>`;
    }).join('');
    const checked = R.frontier.reduce((a, f) => a + f.combos_checked, 0);

    $app.innerHTML = `
    <div class="page-title ${tone}">
      <div><h1>${esc(R.headline)}</h1><p>${esc(R.detail)}</p><p class="small muted">요청: ${esc(condText(S.req))}</p></div>
      <button class="btn" data-action="go" data-step="1">조건 수정</button>
    </div>
    ${R.plans.length > 1 ? `<div class="ab-toggle seg" role="group" aria-label="안 전환">${R.plans.map((p) => `<button data-action="ab" data-key="${p.key}" aria-pressed="${S.abShow === p.key}">${p.key}안</button>`).join('')}</div>` : ''}
    <div class="plans" data-show="${S.abShow}">${plans}</div>
    <div class="below">
      <section class="card">
        <h2>쉼터 수별 최대 식재 면적</h2>
        <p class="sub">산책로 옆 쉼터 후보 ${R.site.candidates}곳, 쉼터 0~${R.site.max_shelters}곳 조합 ${checked.toLocaleString()}개 전수 계산</p>
        ${frontierSVG(R.frontier, R.request, R.plans)}
      </section>
      <section class="card" style="display:flex;flex-direction:column;gap:14px">
        <h2>도면 범례</h2>
        <div class="legend">
          <span><i class="sw" style="background:var(--shelter)"></i>그늘 쉼터 3m×3m, 벤치 2개</span>
          <span><i class="sw" style="background:var(--tile)"></i>식재 구역 2m×2m</span>
          <span><i class="sw" style="background:var(--walk)"></i>산책로 (고정)</span>
          <span><i class="sw" style="background:var(--sun)"></i>출입구</span>
        </div>
        <dl class="spec">
          <dt>대상지</dt><dd>16m × 12m 가상 부지, 격자 1m</dd>
          <dt>수목 규격</dt><dd><code>H4.0×R15</code> = 수고 4m, 근원직경 15cm (식재 시점)</dd>
          <dt>도면의 원</dt><dd>식재 위치 표시. 실제 수관 폭은 아님</dd>
        </dl>
      </section>
    </div>
    ${S.chosen ? renderEditPanel() : ''}`;
  }

  function cellMap(l) {
    const m = {};
    for (const t of l.tiles) for (let i = 0; i < t.w; i++) for (let j = 0; j < t.h; j++) m[`${t.x + i},${t.y + j}`] = 'p';
    for (const s of l.shelters) for (let i = 0; i < s.w; i++) for (let j = 0; j < s.h; j++) m[`${s.x + i},${s.y + j}`] = 's';
    return m;
  }
  function changedCells(a, b) {
    const ma = cellMap(a), mb = cellMap(b), out = [];
    for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) if (ma[k] !== mb[k]) { const [x, y] = k.split(',').map(Number); out.push({ x, y }); }
    return out;
  }

  function renderEditPanel() {
    const C = S.chosen, E = S.edit;
    const shown = E.preview ? E.preview.layout : C.layout;
    const changed = E.preview ? changedCells(C.layout, E.preview.layout) : [];
    const delta = E.preview ? E.preview.layout.planting_m2 - C.layout.planting_m2 : 0;
    return `
    <section class="card edit-panel" id="editPanel" aria-label="고른 안 다듬기">
      <div class="plot-wrap">
        <div class="plan-head" style="margin-bottom:8px"><span class="key">${C.key}</span><h3>선택한 안 수정</h3><span class="status gray">v${C.version}${E.preview ? ' → 미리보기' : ''}</span></div>
        ${planSVG(shown, SITE, { interactive: true, selectedId: E.selected, changed, label: '고른 안 배치도. 쉼터를 눌러 고를 수 있어요' })}
        ${E.preview ? `<div class="legend" style="margin-top:8px"><span><i class="sw" style="border:2px solid var(--changed)"></i>바뀌는 칸 ${changed.length}개</span></div>` : ''}
      </div>
      <div class="side">
        <p>도면에서 쉼터를 누르고 화살표로 1m씩 옮겨요. 다른 쉼터와 산책로는 그대로 두고 겹친 식재 구역만 다시 놓아요.</p>
        <div class="dpad" aria-label="쉼터 옮기기">
          <span></span><button data-action="move" data-dx="0" data-dy="-1" aria-label="위로 1m" ${E.selected ? '' : 'disabled'}>↑</button><span></span>
          <button data-action="move" data-dx="-1" data-dy="0" aria-label="왼쪽으로 1m" ${E.selected ? '' : 'disabled'}>←</button>
          <span class="c">${E.selected ? esc(E.selected) : '—'}</span>
          <button data-action="move" data-dx="1" data-dy="0" aria-label="오른쪽으로 1m" ${E.selected ? '' : 'disabled'}>→</button>
          <span></span><button data-action="move" data-dx="0" data-dy="1" aria-label="아래로 1m" ${E.selected ? '' : 'disabled'}>↓</button><span></span>
        </div>
        ${E.error ? `<div class="preview-note bad" role="alert">${esc(E.error)}</div>` : ''}
        ${E.preview ? `<div class="preview-note"><b>식재 ${C.layout.planting_m2}㎡ → ${E.preview.layout.planting_m2}㎡ (${delta >= 0 ? '+' : ''}${delta}㎡)</b><br>${esc(E.preview.note)}</div>
          <div style="display:flex;gap:8px"><button class="btn primary" data-action="edit-apply">이대로 적용</button><button class="btn" data-action="edit-cancel">되돌리기</button></div>` : ''}
        ${C.edits.length ? `<div class="small muted">고친 내용: ${C.edits.map((e) => esc(e)).join(' · ')}</div>` : ''}
        <label for="reason" class="field">선택 이유 <span class="small muted">검토 요약에 남음</span></label>
        <textarea id="reason" data-input="reason" placeholder="예: 쉼터 두 곳이 더 중요해서 식재 4㎡를 줄이는 쪽을 골랐어요">${esc(S.reason)}</textarea>
        <button class="btn primary big" data-action="to-review">시공 전 검토로</button>
      </div>
    </section>`;
  }

  function choose(key) {
    const p = S.result.plans.find((x) => x.key === key);
    if (p.requires_consent) {
      modal = { kind: 'consent', key };
      renderModal();
      return;
    }
    setChosen(p, false);
  }

  function setChosen(p, consent) {
    S.chosen = {
      key: p.key, title: p.title, layout: p.layout, diffs: p.diffs, consent,
      consentReason: consent ? p.consent_reason : '', version: 1, edits: [],
    };
    S.edit = { selected: null, preview: null, error: null };
    S.review = {
      items: null, approved: null,
      log: [{ what: `${p.key}안을 선호안으로 선택${consent ? ' (필수 조건 변경 동의)' : ''}`, who: ROLES[S.role], at: now() }],
    };
    render();
    setTimeout(() => document.getElementById('editPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  }

  async function move(dx, dy) {
    const E = S.edit;
    const base = E.preview ? E.preview.layout : S.chosen.layout;
    try {
      const res = await api('/api/edit/move', { layout: base, target_id: E.selected, dx, dy });
      if (res.ok) { E.preview = { layout: res.layout, note: res.note }; E.error = null; }
      else E.error = res.reason;
    } catch { E.error = '계산 서버에 연결하지 못했어요.'; }
    render();
  }

  // ------------------------------------------------------------ 3. 시공 전 검토
  async function ensureReview() {
    if (S.review.items) return;
    const res = await api('/api/review', { other_requests: (S.req && S.req.other_requests) || [] });
    S.review.items = res.items;
    STATUSES = res.statuses;
    render();
  }

  function renderReview(opts = {}) {
    const C = S.chosen, Rv = S.review, r = S.req || blankReq();
    if (!Rv.items) { $app.innerHTML = '<p class="muted">점검표 불러오는 중…</p>'; ensureReview(); return; }
    const canStatus = S.role !== 'resident', canJudge = S.role === 'pro';
    const ready = Rv.items.filter((i) => i.status === STATUSES[2]).length;
    const judged = Rv.items.filter((i) => i.judgement.trim()).length;
    const items = Rv.items.map((it, idx) => {
      const st = STATUSES.indexOf(it.status);
      return `<article class="card flat item st-${st}">
        <h3>${esc(it.title)}</h3>
        <select data-input="status" data-i="${idx}" aria-label="${esc(it.title)} 자료 상태" ${canStatus ? '' : 'disabled title="관리사무소·설계·시공 담당만 변경"'}>
          ${STATUSES.map((s) => `<option ${s === it.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
        <dl><dt>필요 자료</dt><dd>${esc(it.docs)}</dd><dt>확인 내용</dt><dd>${esc(it.check)}</dd><dt>담당</dt><dd>${esc(it.owner)}</dd></dl>
        ${it.notes.map((n) => `<div class="note">${esc(n)}</div>`).join('')}
        <div class="judge">
          <label for="j${idx}">담당자 판단${canJudge ? '' : ' · 설계·시공 담당 기록'}</label>
          <textarea id="j${idx}" data-input="judge" data-i="${idx}" ${canJudge ? '' : 'disabled'} placeholder="${canJudge ? '예: 기초 위치에 매설관 없음 확인, 방수층 보호 상세 필요' : '아직 기록 없음'}">${esc(it.judgement)}</textarea>
        </div>
      </article>`;
    }).join('');
    const must = [], pref = [];
    for (const [f, lab, unit] of [['shelters', '쉼터', '곳'], ['planting_m2', '식재', '㎡']]) {
      const e = r[f];
      if (e.value == null) continue;
      (e.priority === '필수' ? must : pref).push(`${lab} ${e.value}${unit}`);
    }
    const L = C.layout;
    const id = `${L.site_id || 'site'}-${C.key}-v${C.version}`;
    const original = S.messages.filter((m) => m.who === 'me').map((m) => m.text);

    const html = `
    <div class="page-title">
      <div><h1>시공 전 검토</h1><p class="muted">항목마다 필요 도면과 담당을 정리. 자료 확보와 검토 완료는 따로 기록함.</p></div>
      <button class="btn" data-action="go" data-step="2">배치로 돌아가기</button>
    </div>
    <div class="review">
      <section class="list" aria-label="점검 항목">
        <div class="card flat" style="display:flex;flex-direction:column;gap:10px">
          <div class="tally"><span>자료 확보 <b>${ready}</b> / ${Rv.items.length}</span><span>담당자 판단 <b>${judged}</b> / ${Rv.items.length}</span></div>
          <div class="progress" aria-hidden="true"><div style="width:${(judged / Rv.items.length) * 100}%"></div></div>
          <p class="small muted" style="margin:0">보는 사람 <b style="color:var(--ink)">${ROLES[S.role]}</b> · 입주민 열람, 관리사무소 자료 상태 변경, 설계·시공 담당 판단 기록</p>
        </div>
        ${items}
      </section>
      <aside>
        <div class="card summary">
          <h2>검토 요약</h2>
          ${planSVG(L, SITE, { label: '고른 안 배치도' })}
          <dl>
            <dt>배치 ID</dt><dd>${esc(id)}</dd>
            <dt>선택한 안</dt><dd>${C.key}안 · 쉼터 ${L.shelter_count}곳 · 벤치 ${L.bench_count}개 · 식재 ${L.planting_m2}㎡</dd>
            <dt>필수 조건</dt><dd>${esc(must.join(', ') || '없음')}</dd>
            <dt>선호 조건</dt><dd>${esc(pref.join(', ') || '없음')}</dd>
            <dt>목표와 차이</dt><dd>${C.diffs.length ? esc(C.diffs.map(diffText).join(' / ')) : '없음'}</dd>
            <dt>조건 변경</dt><dd>${esc(C.consentReason || '없음')}</dd>
            <dt>고친 내용</dt><dd>${esc(C.edits.join(' · ') || '없음')}</dd>
            <dt>선택 이유</dt><dd>${esc(S.reason || '기록 없음')}</dd>
            <dt>원래 요청</dt><dd>${original.map((t) => `“${esc(t)}”`).join('<br>') || '직접 입력'}</dd>
          </dl>
        </div>
        <div class="card flat">
          <h2>기록</h2>
          <ul class="log">
            ${Rv.log.map((l) => `<li><span class="dot"></span><span><b>${esc(l.what)}</b><br><span class="small muted">${esc(l.who)} · ${esc(l.at)}</span></span></li>`).join('')}
            ${Rv.approved ? '' : '<li><span class="dot wait"></span><span><b>시공 승인</b><br><span class="small muted">미기록. 선호안 선택과 별도</span></span></li>'}
          </ul>
        </div>
        <button class="btn primary big" data-action="approve" ${S.role === 'pro' && judged === Rv.items.length && !Rv.approved ? '' : 'disabled'}>${Rv.approved ? '시공 승인 기록됨' : '시공 승인 기록'}</button>
        ${S.role === 'pro' ? (judged < Rv.items.length ? `<p class="small muted" style="margin:-6px 0 0;text-align:center">모든 항목에 판단을 적어야 기록 가능 (${judged}/${Rv.items.length})</p>` : '') : '<p class="small muted" style="margin:-6px 0 0;text-align:center">시공 승인은 설계·시공 담당만 기록</p>'}
        <div class="no-print exports">
          <button class="btn" data-action="download-md">요약 MD</button>
          <button class="btn" data-action="download-json">데이터 JSON</button>
          <button class="btn" data-action="print">인쇄</button>
        </div>
      </aside>
    </div>`;
    if (opts.sideOnly) {
      const tmp = document.createElement("div");
      tmp.innerHTML = html;
      $app.querySelector(".review aside").replaceWith(tmp.querySelector(".review aside"));
      $app.querySelector(".review .list > .card").replaceWith(tmp.querySelector(".review .list > .card"));
      return;
    }
    $app.innerHTML = html;
  }

  function summaryMarkdown() {
    const C = S.chosen, L = C.layout, r = S.req || blankReq();
    const lines = [
      `# 같은공간 검토 요약 — ${L.site_id}-${C.key}-v${C.version}`, '',
      `- 부지: ${SITE.name}`,
      `- 고른 안: ${C.key}안 (${C.title}) · 쉼터 ${L.shelter_count}곳 · 벤치 ${L.bench_count}개 · 식재 ${L.planting_m2}㎡ · 산책로 침범 ${L.walkway_intrusions}건`,
      `- 요청 조건: ${condText(r)}`,
      `- 목표와 차이: ${C.diffs.length ? C.diffs.map(diffText).join(' / ') : '없음'}`,
      `- 필수 조건 변경: ${C.consentReason || '없음'}`,
      `- 고친 내용: ${C.edits.join(' · ') || '없음'}`,
      `- 고른 이유: ${S.reason || '기록 없음'}`, '',
      '## 원래 요청', ...S.messages.filter((m) => m.who === 'me').map((m) => `> ${m.text}`), '',
      '## 시공 전 점검', '| 항목 | 필요 자료 | 담당 | 자료 상태 | 담당자 판단 |', '|---|---|---|---|---|',
      ...S.review.items.map((i) => `| ${i.title} | ${i.docs} | ${i.owner} | ${i.status} | ${i.judgement || '—'} |`),
      '', '## 기록', ...S.review.log.map((l) => `- ${l.at} · ${l.who} · ${l.what}`),
      `- 시공 승인: ${S.review.approved ? `${S.review.approved.who} · ${S.review.approved.at}` : '아직 아님'}`,
      '', '_AI 제안과 선호안 선택은 시공 승인이 아님. 수치는 가상 부지 계산값._',
    ];
    return lines.join('\n');
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ------------------------------------------------------------ 모달
  function alertBox(text) { modal = { kind: 'alert', text }; renderModal(); }
  function renderModal() {
    const root = document.getElementById('modalRoot');
    if (!modal) { root.innerHTML = ''; return; }
    if (modal.kind === 'alert') {
      root.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="card"><p>${esc(modal.text)}</p><div class="row"><button class="btn primary" data-action="modal-close">확인</button></div></div></div>`;
    } else {
      const p = S.result.plans.find((x) => x.key === modal.key);
      root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="card">
        <h2 id="mt">필수 조건이 바뀌는 안</h2>
        <p style="margin:0">${esc(p.consent_reason)}.</p>
        <p class="small muted">원래 요청은 그대로 두고, 바뀐 내용을 검토 요약에 함께 기록해요.</p>
        <label><input type="checkbox" id="consentBox"> 필수 조건 변경에 동의하고 ${p.key}안을 선택</label>
        <div class="row"><button class="btn" data-action="modal-close">취소</button><button class="btn primary" data-action="consent-ok" id="consentOk" disabled>${p.key}안 선택</button></div>
      </div></div>`;
      root.querySelector('#consentBox').addEventListener('change', (e) => { root.querySelector('#consentOk').disabled = !e.target.checked; });
    }
    root.querySelector('button')?.focus();
  }

  // ------------------------------------------------------------ 렌더·이벤트
  function render() {
    if (!reachable(S.step)) S.step = 1;
    // 다시 그려도 입력 중이던 칸(포커스·커서·쓰던 글)을 유지
    const act = document.activeElement;
    const keep = act && act.id && $app.contains(act)
      ? { id: act.id, value: act.value, start: act.selectionStart, end: act.selectionEnd } : null;
    const scrollY = window.scrollY;
    renderChrome();
    if (!SITE) { $app.innerHTML = '<p class="muted">불러오는 중…</p>'; return; }
    if (S.step === 1) renderListen();
    else if (S.step === 2) renderCompare();
    else renderReview();
    if (keep) {
      const el = document.getElementById(keep.id);
      if (el && !el.disabled) {
        if (typeof keep.value === 'string' && el.value !== keep.value && el.tagName !== 'SELECT') el.value = keep.value;
        el.focus({ preventScroll: true });
        try { if (keep.start != null) el.setSelectionRange(keep.start, keep.end); } catch {}
      }
      window.scrollTo(0, scrollY);
    }
    save();
  }

  document.addEventListener('click', (ev) => {
    const shelter = ev.target.closest('[data-shelter]');
    if (shelter && S.step === 2) { S.edit.selected = shelter.dataset.shelter; S.edit.error = null; render(); return; }
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    if (el.tagName === 'A') ev.preventDefault();
    switch (a) {
      case 'go': if (reachable(+el.dataset.step)) { S.step = +el.dataset.step; render(); window.scrollTo(0, 0); } break;
      case 'role': S.role = el.dataset.role; render(); break;
      case 'role-cycle': { const ks = Object.keys(ROLES); S.role = ks[(ks.indexOf(S.role) + 1) % ks.length]; render(); break; }
      case 'example': send(el.dataset.text); break;
      case 'focus-input': document.getElementById('msg')?.focus(); break;
      case 'chip': answerChip(el.dataset.field, el.dataset.value, el.dataset.label); break;
      case 's-inc': case 's-dec': {
        S.req = S.req || blankReq();
        const e = S.req.shelters;
        e.value = Math.max(0, Math.min(20, (e.value ?? (a === 's-inc' ? 0 : 1)) + (a === 's-inc' ? 1 : -1)));
        if (e.priority === '미정') e.priority = '선호';
        S.src.shelters = 'user'; invalidate(); render(); break;
      }
      case 'pri': { const e = S.req[el.dataset.field]; e.priority = el.dataset.p; S.src[el.dataset.field] = 'user'; invalidate(); render(); break; }
      case 'other-del': S.req.other_requests.splice(+el.dataset.i, 1); invalidate(); render(); break;
      case 'solve': solve(); break;
      case 'reset': if (S.messages.length) { const role = S.role; S = fresh(); S.role = role; render(); } break;
      case 'ab': S.abShow = el.dataset.key; render(); break;
      case 'choose': choose(el.dataset.key); break;
      case 'consent-ok': { const p = S.result.plans.find((x) => x.key === modal.key); modal = null; renderModal(); setChosen(p, true); break; }
      case 'modal-close': modal = null; renderModal(); break;
      case 'move': move(+el.dataset.dx, +el.dataset.dy); break;
      case 'edit-apply': {
        const E = S.edit, C = S.chosen;
        const d = E.preview.layout.planting_m2 - C.layout.planting_m2;
        const desc = `${E.selected} 이동 (식재 ${d >= 0 ? '+' : ''}${d}㎡)`;
        C.layout = E.preview.layout; C.version += 1; C.edits.push(desc);
        S.review.log.push({ what: `v${C.version}: ${desc}`, who: ROLES[S.role], at: now() });
        S.review.items = null; E.preview = null; render(); break;
      }
      case 'edit-cancel': S.edit.preview = null; S.edit.error = null; render(); break;
      case 'to-review': S.step = 3; render(); window.scrollTo(0, 0); break;
      case 'approve': S.review.approved = { who: ROLES[S.role], at: now() }; S.review.log.push({ what: '시공 승인 기록', who: ROLES[S.role], at: now() }); render(); break;
      case 'download-md': download(`같은공간_검토요약_${S.chosen.key}-v${S.chosen.version}.md`, summaryMarkdown(), 'text/markdown'); break;
      case 'download-json': download(`같은공간_계획안_${S.chosen.key}-v${S.chosen.version}.json`, JSON.stringify({ site: SITE.id, request: S.req, messages: S.messages.filter((m) => m.who === 'me').map((m) => m.text), chosen: S.chosen, reason: S.reason, review: S.review }, null, 2), 'application/json'); break;
      case 'print': window.print(); break;
      case 'mic': toggleMic(); break;
    }
  });

  document.addEventListener('keydown', (ev) => {
    const sh = ev.target.closest && ev.target.closest('[data-shelter]');
    if (sh && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); S.edit.selected = sh.dataset.shelter; render(); }
    if (ev.key === 'Escape' && modal) { modal = null; renderModal(); }
  });

  document.addEventListener('submit', (ev) => {
    if (ev.target.dataset.form === 'send') { ev.preventDefault(); send(document.getElementById('msg').value); }
  });

  document.addEventListener('change', (ev) => {
    const t = ev.target, k = t.dataset.input;
    if (!k) return;
    if (k === 'planting') {
      S.req = S.req || blankReq();
      const e = S.req.planting_m2;
      const v = t.value === '' ? null : Math.max(0, Math.round(Number(t.value)));
      e.value = v; e.priority = v == null ? '미정' : (e.priority === '미정' ? '선호' : e.priority);
      if (v != null) S.plantingOpen = false;
      S.src.planting_m2 = 'user'; invalidate(); render();
    } else if (k === 'planting-open') {
      S.req = S.req || blankReq();
      S.plantingOpen = t.checked;
      if (t.checked) { S.req.planting_m2 = { value: null, priority: '미정', evidence: S.req.planting_m2.evidence }; S.src.planting_m2 = 'user'; }
      invalidate(); render();
    } else if (k === 'status') {
      const it = S.review.items[+t.dataset.i];
      it.status = t.value;
      S.review.log.push({ what: `자료 상태: ${it.title} → ${t.value}`, who: ROLES[S.role], at: now() });
      render();
    } else if (k === 'judge') {
      const it = S.review.items[+t.dataset.i];
      const had = it.judgement.trim();
      it.judgement = t.value;
      if (t.value.trim() && !had) S.review.log.push({ what: `담당자 판단 기록: ${it.title}`, who: ROLES[S.role], at: now() });
      renderReview({ sideOnly: true }); save();
    } else if (k === 'reason') { S.reason = t.value; save(); }
  });

  // 음성 입력 (지원 브라우저만)
  let rec = null;
  function toggleMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    if (listening && rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'ko-KR'; rec.interimResults = true;
    rec.onresult = (e) => { document.getElementById('msg').value = Array.from(e.results).map((r) => r[0].transcript).join(''); };
    rec.onend = () => { listening = false; const v = document.getElementById('msg')?.value; render(); if (v) document.getElementById('msg').value = v; };
    listening = true; render(); rec.start();
  }

  // 시작
  render();
  // 발표용 바로가기: #demo → 예시 문장 입력부터 비교 화면까지 자동 진행, #demo-review → 검토 화면까지
  async function runDemo(toReview) {
    S = fresh(); render();
    await send(EXAMPLES[0]);
    await solve();
    if (toReview) { choose('A'); S.reason = '쉼터 두 곳이 더 중요해서 식재 4㎡를 줄이는 쪽을 골랐어요'; S.step = 3; render(); }
    history.replaceState(null, '', location.pathname);
  }

  api('/api/status').then((st) => {
    SITE = st.site; STATUSES = st.statuses; render();
    if (location.hash === '#demo' || location.hash === '#demo-review') runDemo(location.hash === '#demo-review');
  })
    .catch(() => { $app.innerHTML = '<div class="card"><h2>서버에 연결하지 못했어요</h2><p class="muted">잠시 후 새로고침해 주세요. 무료 서버는 첫 접속 때 깨어나는 데 30초쯤 걸려요.</p></div>'; });
})();
