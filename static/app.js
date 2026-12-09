/* 같은공간 MVP — 요청 듣기 → 배치 비교 → 시공 전 검토 */
(function () {
  const { planSVG, frontierSVG, esc, describeSpot } = window.AuraPlot;
  const $app = document.getElementById('app');
  const project = new URLSearchParams(location.search).get('project');
  const demo = location.hash === '#demo' || location.hash === '#demo-review';
  if (project && !demo) {
    import('./resident-project.js').then(({ open }) => open(project)).catch(() => {
      $app.textContent = '이 기기에서 연결된 단지 도면을 열지 못했습니다.';
    });
    return;
  }
  // 계획안 비교: 같은 단지에서 계획 생성기가 만든 안 3개 (resident-plans.js)
  if (new URLSearchParams(location.search).get('view') === 'plans' || location.hash === '#plans') {
    import('./resident-plans.js').then(({ open }) => open()).catch(() => { $app.textContent = '계획안 비교 화면을 열지 못했습니다.'; });
    return;
  }
  const KEY = 'aura-mvp-v1';
  // 의사결정 참여: 입주자대표회의·관리주체 / 핵심 사용자: 조경 설계·시공 담당
  const ROLES = { resident: '입주자대표·관리주체', pro: '조경 설계·시공 담당' };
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
    confirmLog: [], votes: [], spread: false, poll: null,
  });

  let S = (() => { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return fresh(); } })();
  if (!ROLES[S.role]) S.role = 'pro';   // 예전 역할(관리사무소) 저장값
  if (S.review.approved && !S.review.approved.version) {
    // 예전 기록은 최종 도면의 검토가 끝나고 승인한 경우만 현재 버전에 연결한다.
    const approval = S.review.log.findLastIndex(e => e.what === '시공 승인 기록');
    const revision = S.review.log.findLastIndex(e => /^v\d+:/.test(e.what));
    if (S.chosen && approval > revision && S.review.items?.every(it => it.judgement.trim())) {
      Object.assign(S.review.approved, { plan: S.chosen.key, version: S.chosen.version });
    } else S.review.approved = null;
  }
  const currentApproval = () => {
    const a = S.review.approved;
    return a && S.chosen && a.plan === S.chosen.key && a.version === S.chosen.version ? a : null;
  };
  function revokeApproval(reason) {
    if (!S.review.approved) return;
    S.review.approved = null;
    S.review.log.push({ what: reason, who: ROLES[S.role], at: now() });
  }
  const SRC = { claude: '자동 정리(Claude)', rules: '자동 정리(규칙)', user: '직접 입력' };
  const VOTES = [
    { k: 'A', label: 'A안 선호' }, { k: 'B', label: 'B안 선호' },
    { k: 'more', label: '추가 정보 필요' }, { k: 'none', label: '둘 다 비선호' },
  ];
  // 사업화 전략 4쪽: 같은 가상 부지의 A(쉼터 2곳·132㎡) / B(쉼터 1곳·136㎡) 도면에 대한 사전 설문 136명
  const SURVEY = { n: 136, A: 75, B: 24, more: 32, none: 5 };
  const surveyMatches = (R) => R && R.plans.length === 2
    && R.plans[0].layout.shelter_count === 2 && R.plans[0].layout.planting_m2 === 132
    && R.plans[1].layout.shelter_count === 1 && R.plans[1].layout.planting_m2 === 136;
  const logConfirm = (what) => S.confirmLog.push({ what, who: ROLES[S.role], at: now() });
  let SITE = null, STATUSES = [], busy = false, modal = null, listening = false, viewer = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
  const now = () => new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // 서버(/api)가 없으면 브라우저 안 계산(static/local.js)으로 전환. GitHub Pages 배포용
  let LOCAL = false;
  // 이 화면은 static/resident.html에 있음: API와 정적 파일 경로를 사이트 맨 위 기준으로 맞춤
  const ROOT = location.pathname.includes('/static/') ? '../' : '';
  async function api(path, body) {
    if (LOCAL) return window.AuraLocal.handle(path, body === undefined ? {} : JSON.parse(JSON.stringify(body)));
    path = ROOT + path.replace(/^\//, '');
    const res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return res.json();
  }

  // 주민 투표방은 서버에 모아야 해서 웹 체험판에서도 서버판 API를 씀
  const POLL_BASE = () => (LOCAL ? 'https://aura-same-space.onrender.com/' : ROOT);
  async function pollApi(path, body) {
    const res = await fetch(POLL_BASE() + path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return res.json();
  }
  const VOTER = (() => {
    const mk = () => 'v' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { let v = localStorage.getItem('aura-voter'); if (!v) { v = mk(); localStorage.setItem('aura-voter', v); } return v; } catch { return mk(); }
  })();
  let pollTimer = null, pollQR = '', pollBusy = false;

  // ------------------------------------------------------------ 공통 조각
  const icon = {
    qr: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>',
    cube: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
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
      const cls = st.n === S.step ? 'now' : st.n < S.step || (st.n === 2 && S.result && S.step !== 2) || (st.n === 3 && currentApproval()) ? 'done' : '';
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
  // 설문 서술형 응답 요지 (R040, R128, R131)
  const SURVEY_EXAMPLES = [
    '약 50m 직선 주로가 있으면 좋겠어요.',
    '반려견 산책로와 야간 조명이 필요해요. 쉼터는 한 곳이면 돼요.',
    '고령자와 어린이가 같이 쓰는 공간이고, 겨울철에도 유지관리가 쉬웠으면 해요.',
  ];

  function renderListen() {
    const r = S.req || blankReq();
    const msgs = S.messages.map((m, i) => {
      if (m.who === 'me') return `<div class="msg me"><span class="who">요청</span><div class="bubble">${esc(m.text)}</div></div>`;
      const fu = m.followUp && !m.answered && i === S.messages.length - 1 ? m.followUp : null;
      const who = m.notice ? '안내' : m.followUp ? '확인' : m.read ? '정리' : '다음';
      return `<div class="msg ai ${m.notice ? 'notice' : ''} ${m.followUp ? 'ask' : ''}"><span class="who">${who}</span><div class="bubble">
          ${m.text ? `<div class="${m.followUp ? 'q' : ''}">${esc(m.text)}</div>` : ''}
          ${m.read ? `<div class="read">${m.read.map((x) => `<span class="tag ${x.kind}">${esc(x.label)}</span>`).join('')}</div>` : ''}
        </div></div>
        ${fu ? `<div class="chips">${fu.options.map((o) => `<button class="chip" data-action="chip" data-field="${fu.field}" data-value="${o.value === null ? '' : o.value}" data-label="${esc(o.label)}">${esc(o.label)}</button>`).join('')}<button class="chip dashed" data-action="focus-input">직접 입력</button></div>` : ''}`;
    }).join('');

    const srcText = (f) => {
      const s = S.src[f];
      if (!s) return '';
      return s === 'user' ? '<span class="src">직접 수정</span>' : '';
    };
    const priSeg = (f, e) => `<span class="seg" role="group" aria-label="중요도">
        <button class="must" data-action="pri" data-field="${f}" data-p="필수" aria-pressed="${e.value != null && e.priority === '필수'}" ${e.value == null ? 'disabled' : ''}>필수</button>
        <button data-action="pri" data-field="${f}" data-p="선호" aria-pressed="${e.value != null && e.priority !== '필수'}" ${e.value == null ? 'disabled' : ''}>선호</button></span>`;
    const ev = (e) => e.evidence ? `<div class="evidence">원문 <q>${esc(e.evidence)}</q></div>` : '';
    const sv = r.shelters, pv = r.planting_m2;
    const mode = '';
    const canSolve = sv.value != null;

    $app.innerHTML = `
    <div class="page-title intro">
      <div><h1>어떤 조경 공간을 원하세요?</h1>
        <dl class="site-facts"><div><dt>대상지</dt><dd>단지 내 공터 ${SITE.width}m × ${SITE.height}m</dd></div><div><dt>고정</dt><dd>가운데 산책로, 남·북 출입구</dd></div><div><dt>쉼터 후보</dt><dd>${SITE.candidates || 20}곳</dd></div></dl>
        <p class="route small"><b>의견이 가는 곳</b> 입주민 요청·투표 → 입주자대표회의·관리주체 → 조경 설계·시공 담당 검토 → 도면 반영 · 진행 상황은 3단계 '검토'에서 확인</p></div>
    </div>
    <div class="listen">
      <div class="listen-main">
      <section class="chat" aria-label="요청 대화">
        <div class="chat-head"><h2>요청</h2></div>
        <div class="chat-body">
          ${S.messages.length ? '' : `<div class="examples"><span class="label">예시로 시작하기</span>${EXAMPLES.map((t) => `<button data-action="example" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div>
          <div class="examples"><span class="label">설문에서 많이 나온 요청</span>${SURVEY_EXAMPLES.map((t) => `<button data-action="example" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
          <div class="chat-log">${msgs}
            ${busy ? '<div class="msg ai"><div class="bubble"><span class="typing">정리 중…</span></div></div>' : ''}
          </div>
        </div>
        <form class="composer" data-form="send">
          <button type="button" class="round mic ${listening ? 'on' : ''} ${'webkitSpeechRecognition' in window || 'SpeechRecognition' in window ? '' : 'hidden'}" data-action="mic" aria-label="${listening ? '듣기 멈추기' : '말로 입력'}">${icon.mic}</button>
          <label for="msg" class="hidden">요청 입력</label>
          <input id="msg" autocomplete="off" placeholder="원하는 점을 적어 주세요. 예: 쉼터는 두 곳 꼭 필요해요" ${busy ? 'disabled' : ''}>
          <button class="round send" type="submit" aria-label="보내기" ${busy ? 'disabled' : ''}>${icon.send}</button>
        </form>
      </section>
      <figure class="site-sheet">${planSVG({ tiles: [], shelters: [] }, SITE, { label: '대상지 도면' })}<figcaption>대상지 도면 · 가운데 산책로와 남·북 출입구는 위치 고정, 나머지 칸에 쉼터와 식재 구역을 배치</figcaption></figure>
      </div>

      <aside class="notes" aria-label="정리된 조건">
        <div class="card">
          <div class="notes-head"><h2>정리된 조건</h2>${mode}</div>
          <p class="help">필수는 반드시 지킴, 선호는 가능하면 지킴</p>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">그늘 쉼터${srcText('shelters')}</span>${priSeg('shelters', sv)}</div>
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
            <div class="cond-top"><span class="cond-label">식재 면적 <span class="src">나무·화단</span>${srcText('planting_m2')}</span>${priSeg('planting_m2', pv)}</div>
            <div class="cond-top">
              <span class="cond-val">
                <input class="num-in" type="number" min="0" step="4" inputmode="numeric" data-input="planting" value="${pv.value ?? ''}" placeholder="${S.plantingOpen ? '최대' : '미정'}" aria-label="식재 면적 ㎡"><span>㎡</span>
              </span>
              <label class="small"><input type="checkbox" data-input="planting-open" ${S.plantingOpen && pv.value == null ? 'checked' : ''}> 최대한 넓게</label>
            </div>
            ${ev(pv)}
          </div>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">산책로 · 출입구</span><span class="small muted">고정</span></div>
          </div>
          <div class="cond">
            <div class="cond-top"><span class="cond-label">그 밖의 요청</span><span class="small muted">${r.other_requests.length}건 · 시공 전 검토로</span></div>
            ${r.other_requests.length ? `<div class="others">${r.other_requests.map((o, i) => `<div class="other"><span class="cat">${esc(o.category)}</span><span style="flex:1">${esc(o.text)}</span><button class="del" data-action="other-del" data-i="${i}" aria-label="${esc(o.category)} 요청 빼기">빼기</button></div>`).join('')}</div>`
              : '<div class="evidence">조명, 배수, 높낮이, 반려동물, 유지관리처럼 배치 계산 밖의 요청</div>'}
          </div>
        </div>
        <button class="btn primary big" data-action="solve" ${canSolve && !busy ? '' : 'disabled'}>배치안 계산하기</button>
        <p class="solve-note">${canSolve ? '' : '쉼터 수를 정하면 계산할 수 있어요.'}</p>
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
        options: [{ label: '120㎡ 이상', value: 120 }, { label: '136㎡ 이상', value: 136 }, { label: '최대한 넓게', value: null }] };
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

  function invalidate() { S.explain = null; S.digest = null; S.votes = []; S.poll = null; S.pollData = null; pollQR = ''; S.result = null; S.chosen = null; S.edit = { selected: null, preview: null, error: null }; S.review = { items: null, log: [], approved: null }; }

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
      S.messages.push({ who: 'ai', text: '', read: readPills(S.req) });
      for (const n of res.notices || []) S.messages.push({ who: 'ai', text: n, notice: true });
      logConfirm(`요청 해석 (${SRC[res.source] || res.source}): “${text}” → ${condText(S.req)}`);
      if (fu) S.messages.push({ who: 'ai', text: fu.text, followUp: fu });
      else S.messages.push({ who: 'ai', text: '빠진 조건 없음. 조건 칸에서 값을 확인하고 배치안을 계산하세요.' });
    } catch (e) {
      S.messages.push({ who: 'ai', text: '조건을 찾지 못한 문장이에요. 조건 칸에 직접 넣을 수 있어요.', notice: true });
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
    logConfirm(`되물음 답변: ${label}`);
    invalidate();
    const fu = nextFollowUp();
    if (fu) S.messages.push({ who: 'ai', text: fu.text, followUp: fu });
    else S.messages.push({ who: 'ai', text: '빠진 조건 없음. 조건 칸에서 값을 확인하고 배치안을 계산하세요.', read: readPills(S.req) });
    render();
  }

  async function solve() {
    const r = S.req;
    busy = true; render();
    try {
      S.result = await api('/api/solve', {
        shelters: { value: r.shelters.value, priority: priOf(r.shelters) },
        planting_m2: { value: r.planting_m2.value, priority: priOf(r.planting_m2) },
        spread: !!S.spread,
      });
      S.chosen = null; S.abShow = 'A'; S.step = 2; S.votes = []; S.poll = null; S.pollData = null; pollQR = '';
      const srcOf = (f) => SRC[S.src[f]] || '—';
      logConfirm(`조건 확인 후 배치 계산: ${condText(r)} (쉼터 ${srcOf('shelters')}, 식재 ${S.plantingOpen && r.planting_m2.value == null ? '기준 없음' : srcOf('planting_m2')})`);
      S.edit = { selected: null, preview: null, error: null };
      S.explain = null; S.digest = null;
      loadExplain();
    } catch (e) {
      alertBox('계산 서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.');
    } finally { busy = false; render(); window.scrollTo(0, 0); }
  }

  // 쉬운 설명: 서버판은 Claude(수치는 엔진 값만 허용), 웹 체험판·키 없음은 규칙 문장
  async function loadExplain() {
    const R = S.result;
    if (!R) return;
    try {
      const d = await api('/api/explain', { result: R, request: { shelters: S.req.shelters, planting_m2: S.req.planting_m2 } });
      if (S.result !== R) return;
      S.explain = d; save();
      if (S.step === 2) render();
    } catch { /* 설명 없이 진행 */ }
  }
  // 의견 정리: 의견이 바뀌었을 때만 다시 부름
  let digestBusy = '';
  function digestInput() {
    return voteComments().filter((v) => v.comment).map((v) => {
      const q = v.pin ? pollPins().find((x) => x.n === v.pin) : null;
      return { k: v.k, comment: v.comment, ...(v.pin ? { pin: v.pin } : {}), ...(q ? { spot: `${q.plan}안 ${spotText(q)}` } : {}) };
    });
  }
  async function ensureDigest() {
    const input = digestInput();
    const key = JSON.stringify(input);
    if (!input.length) { if (S.digest) { S.digest = null; save(); } return; }
    if ((S.digest && S.digest.key === key) || digestBusy === key) return;
    digestBusy = key;
    try {
      const d = await api('/api/digest', { comments: input });
      if (JSON.stringify(digestInput()) !== key) return;
      S.digest = { ...d, key }; save();
      const box = document.getElementById('digestBox');
      if (box) box.outerHTML = digestHTML();
      else if (S.step !== 1) render();
    } catch { /* 정리 없이 진행 */ } finally { digestBusy = ''; }
  }
  function digestHTML() {
    const D = S.digest;
    if (!D || !D.themes.length) return '<div id="digestBox"></div>';
    return `<div id="digestBox" class="digest">
      <b>의견 정리</b><span class="small muted"> · 의견 ${D.n}건</span>
      <ul>${D.themes.map((t) => `<li><span class="d-title">${esc(t.title)}</span><span class="d-n">${t.count}건</span>${t.pins.map((n) => `<span class="pin-no">${n}</span>`).join('')}<span class="d-q">“${esc(t.quotes[0])}”</span></li>`).join('')}</ul>
    </div>`;
  }

  // ------------------------------------------------------------ 2. 배치 비교
  function tabHTML(R) {
    const ps = R.plans.slice(0, 3), req = S.req || blankReq();
    const short = (p, item) => (p.diffs || []).find((d) => d.item === item && d.diff < 0);
    const goal = (c, u) => (c && c.value != null ? `${c.value}${u} <span class="pri">${priOf(c)}</span>` : '—');
    const row = (label, reqCell, cell) => `<tr><th scope="row">${label}</th><td class="req">${reqCell}</td>${ps.map((p) => `<td>${cell(p)}</td>`).join('')}</tr>`;
    const num = (v, u, bad) => `<b class="${bad ? 'short' : ''}">${v}</b>${u}`;
    return `<table class="tab-compare">
      <thead><tr><th></th><th class="req">요청</th>${ps.map((p) => `<th>${p.key}안</th>`).join('')}</tr></thead>
      <tbody>
        ${row('그늘 쉼터', goal(req.shelters, '곳'), (p) => num(p.layout.shelter_count, '곳', short(p, '쉼터')))}
        ${row('식재 면적', goal(req.planting_m2, '㎡'), (p) => num(p.layout.planting_m2, '㎡', short(p, '식재')))}
        ${row('벤치', '—', (p) => num(p.layout.bench_count, '개'))}
        ${row('교목', '—', (p) => num(p.layout.trees_total ?? (p.layout.tiles || []).length, '주'))}
        ${R.plans.some((p) => (p.layout.extras || []).length) ? row('그 밖의 시설', '—', (p) => ((p.layout.extras || []).length ? `${(p.layout.extras || []).length}개` : '—')) : ''}
        ${row('산책로 침범', '0건', (p) => num(p.layout.walkway_intrusions + p.layout.entrance_intrusions, '건', p.layout.walkway_intrusions + p.layout.entrance_intrusions > 0))}
        ${row('필수 조건', '유지', (p) => (p.requires_consent ? '<span class="short">변경 · 동의 필요</span>' : '유지'))}
      </tbody>
    </table>`;
  }
  const diffText = (d) => `${d.item} 목표 ${d.goal}${d.unit} → ${d.result}${d.unit} (${d.diff > 0 ? '+' : ''}${d.diff}${d.unit})`;

  function spreadHTML(R) {
    const sp = R.spread;
    if (!sp) return '';
    const cost = sp.loss_m2 > 0 ? `식재 −${sp.loss_m2}㎡ (${sp.one_side_m2}㎡ → ${sp.spread_m2}㎡)` : '식재 변화 없음';
    const note = sp.on ? `쉼터 ${sp.shelters}곳을 산책로 양쪽에 나눠 계산함`
      : sp.one_side ? `지금 배치는 쉼터 ${sp.shelters}곳이 산책로 한쪽에 모여 있음` : '지금 배치도 산책로 양쪽에 나뉘어 있음';
    return `<label class="spread-opt"><input type="checkbox" data-input="spread" ${sp.on ? 'checked' : ''} ${busy ? 'disabled' : ''}>
      <span><b>쉼터를 산책로 양쪽에 나누기</b> <span class="cost">${cost}</span><br><span class="small muted">${note}</span></span></label>`;
  }

  function renderCompare() {
    const R = S.result;
    const tone = R.status === 'ok' ? 'ok' : R.status === 'conflict' ? 'conflict' : 'bad';
    const plans = R.plans.map((p) => {
      const chosen = S.chosen && S.chosen.key === p.key;
      const status = p.requires_consent ? '<span class="status warn">필수 조건 변경 필요</span>'
        : p.recommended ? `<span class="status good">${p.meets_all ? '조건 모두 충족' : '필수 조건 유지'}</span>`
        : p.kind === 'compare' ? '<span class="status gray">비교용</span>'
        : p.kind === 'custom' ? '<span class="status gray">직접 배치</span>' : '';
      return `<article class="card plan ${chosen ? 'chosen' : ''}" data-key="${p.key}">
        <div class="plan-head"><span class="key">${p.key}</span><h3>${esc(p.title)}</h3>${status}</div>
        ${S.explain && S.explain.plans[p.key] ? `<p class="plan-note">${esc(S.explain.plans[p.key])}</p>` : ''}
        ${p.kind === 'custom' && p.engine_best_m2 != null ? `<p class="plan-note">주민이 직접 놓은 배치${p.layout.kind_label ? ` (${esc(p.layout.kind_label)}${(p.layout.extras || []).length ? ` · 시설 ${p.layout.extras.length}개` : ''})` : ''}. 쉼터 ${p.layout.shelter_count}곳 기준 계산 최대 ${p.engine_best_m2}㎡${p.gap_m2 ? ` 대비 ${p.gap_m2}㎡` : '와 같음'}</p>` : ''}
        ${p.kind === 'custom' ? '<button class="link-btn" data-action="build-open">다시 배치하기</button>' : ''}
        ${planSVG(p.layout, SITE, { label: `${p.key}안 배치도`, pins: pinsFor(p.key) })}
        ${p.diffs.length ? p.diffs.map((d) => `<div class="diff">${esc(diffText(d))}</div>`).join('') : '<div class="diff ok">요청 조건 충족</div>'}
        ${p.requires_consent ? `<div class="consent-note">${esc(p.consent_reason)}. 선택하려면 변경 동의 필요.</div>` : ''}
        <div class="plan-actions">
          <button class="btn ${chosen || (p.requires_consent && R.plans.some((q) => !q.requires_consent)) ? '' : 'primary'}" data-action="choose" data-key="${p.key}" ${chosen ? 'disabled' : ''}>${chosen ? '선택됨' : `${p.key}안 선택`}</button>
          <button class="btn" data-action="view3d" data-src="plan" data-key="${p.key}">${icon.cube}3D</button>
        </div>
      </article>`;
    }).join('');
    const checked = R.frontier.reduce((a, f) => a + f.combos_checked, 0);

    $app.innerHTML = `
    <div class="page-title ${tone}">
      <div><h1>${esc(R.headline)}</h1><p>${esc(R.detail)}</p>${S.explain ? `<p class="plain">${esc(S.explain.summary)}</p>` : ''}<p class="small muted">요청: ${esc(condText(S.req))}</p>
        <p class="next-hint">${S.chosen ? `${S.chosen.key}안 선택됨 · 아래에서 쉼터 위치 조정 후 시공 전 검토로` : (R.plans.length > 1 ? '두 안 중 하나를 고르면 쉼터 위치를 조정할 수 있음' : '배치안을 확인하고 선택')}</p></div>
      <button class="btn" data-action="go" data-step="1">조건 수정</button>
    </div>
    ${spreadHTML(R)}
    ${tabHTML(R)}
    ${R.plans.length > 1 ? `<div class="ab-toggle seg" role="group" aria-label="안 전환">${R.plans.map((p) => `<button data-action="ab" data-key="${p.key}" aria-pressed="${S.abShow === p.key}">${p.key}안 도면</button>`).join('')}</div>` : ''}
    <div class="plans" data-show="${S.abShow}">${plans}</div>
    <div class="legend inline">
      <span><i class="sw" style="background:var(--shelter)"></i>그늘 쉼터 3m×3m, 벤치 2개</span>
      <span><i class="sw" style="background:var(--tile)"></i>식재 구역 2m×2m</span>
      <span><i class="sw" style="background:var(--walk)"></i>산책로 (고정)</span>
      <span><i class="sw" style="background:var(--sun)"></i>출입구</span>
    </div>
    <section class="card build-entry">
      <div><h2>직접 배치해 보기</h2><p class="small muted">3D 부지에 쉼터와 식재 구역을 놓으면 수치가 바로 바뀜. 정한 배치는 C안으로 비교에 추가</p></div>
      <button class="btn" data-action="build-open">${icon.cube}직접 배치</button>
    </section>
    <section class="card pp-link">
      <div><h2>단지 전체 계획안 비교</h2><p class="small muted">이 공터 비교는 단지의 한 곳만 다룸. 단지 전체를 신축 기준으로 다시 짠 안 3개(균형·놀이 중심·녹지·휴게 중심)를 나란히 비교</p></div>
      <a class="btn" href="resident.html?view=plans">계획안 비교 →</a>
    </section>
    ${R.plans.length > 1 ? renderVotes(R) : ''}
    <details class="more">
      <summary>계산 근거 보기 (쉼터 수별 최대 식재 면적, 수목 규격)</summary>
    <div class="below">
      <section class="card">
        <h2>쉼터 수별 최대 식재 면적</h2>
        <p class="sub">산책로 옆 쉼터 후보 ${R.site.candidates}곳, 쉼터 0~${R.site.max_shelters}곳 조합 ${checked.toLocaleString()}개 전수 계산</p>
        ${frontierSVG(R.frontier, R.request, R.plans)}
      </section>
      <section class="card" style="display:flex;flex-direction:column;gap:14px">
        <h2>도면 기준</h2>
        <dl class="spec">
          <dt>대상지</dt><dd>16m × 12m 가상 부지, 격자 1m</dd>
          <dt>수목 규격</dt><dd><code>H4.0×R15</code> = 수고 4m, 근원직경 15cm (식재 시점)</dd>
          <dt>도면의 원</dt><dd>식재 위치 표시. 실제 수관 폭은 아님</dd>
        </dl>
      </section>
    </div>
    </details>
    ${S.chosen ? renderEditPanel() : ''}`;
    (window.requestIdleCallback || setTimeout)(() => load3D().catch(() => {}));
  }

  const polling = () => !!(S.poll && S.pollData);
  function voteCounts() {
    if (polling()) return { ...S.pollData.counts };
    const c = { A: 0, B: 0, more: 0, none: 0 };
    for (const v of S.votes) c[v.k] += 1;
    return c;
  }
  const voteN = () => (polling() ? S.pollData.n : S.votes.length);
  const voteComments = () => (polling() ? S.pollData.comments : S.votes.filter((v) => v.comment));
  const voteLabel = () => (polling() ? '휴대폰 투표' : '이번 집계');
  const pollPins = () => (polling() ? S.pollData.pins || [] : []);
  const pinsFor = (key) => pollPins().filter((q) => q.plan === key);
  const pollClosed = () => !!(polling() && S.pollData.closed);
  const hhmm = (iso) => String(iso || '').slice(11, 16);
  function spotText(q) {
    const p = S.result && S.result.plans.find((x) => x.key === q.plan);
    return p ? describeSpot(p.layout, SITE, q.x, q.y) : `${q.x}m, ${q.y}m`;
  }

  function pollBox() {
    if (!S.poll) {
      return `<div class="poll-open">
        <button type="button" class="btn primary" data-action="poll-open" ${pollBusy ? 'disabled' : ''}>${icon.qr}${pollBusy ? '투표방 여는 중…' : '휴대폰 투표 열기'}</button>
        <p class="small muted">${pollBusy ? '서버가 잠들어 있으면 30초쯤 걸림' : 'QR을 띄우면 주민이 각자 휴대폰으로 투표하고, 결과가 여기에 모임'}</p>
      </div>`;
    }
    return `<div class="poll-qr">
      <div class="qr" id="pollQR">${pollQR || '<span class="small muted">QR 만드는 중…</span>'}</div>
      <div class="poll-info">
        <b>투표방 ${esc(S.poll.id)}</b>
        <a href="${esc(S.poll.url)}" target="_blank" rel="noopener" class="small">${esc(S.poll.url.replace(/^https?:\/\//, ''))}</a>
        <p class="small muted">휴대폰 카메라로 QR을 찍으면 투표 화면이 열림. 도면을 눌러 의견 위치도 남길 수 있음. 6초마다 갱신</p>
        ${S.poll.admin ? `<button type="button" class="btn sm" data-action="poll-end">투표 마감</button>` : `<button type="button" class="btn sm" data-action="poll-close">투표방 닫기</button>`}
      </div>
    </div>`;
  }
  function pollClosedBox() {
    return `<div class="poll-closed">
      <div><b>투표방 ${esc(S.poll.id)} 마감</b><span class="small muted"> · ${esc(hhmm(S.pollData.closed))} · 최종 ${S.pollData.n}명${pollPins().length ? ` · 위치 의견 ${pollPins().length}건` : ''}</span></div>
      <button type="button" class="btn sm" data-action="poll-open">새 투표방 열기</button>
    </div>`;
  }
  // 연령대·거주 층별 선호 (휴대폰 투표에서 응답한 사람만)
  const GROUPS = { age: [['young', '청년·신혼'], ['family', '자녀 양육'], ['middle', '중장년'], ['senior', '고령']], floor: [['low', '저층'], ['mid', '중층'], ['high', '고층']] };
  function groupRows() {
    const g = polling() && S.pollData.groups; if (!g) return [];
    return ['age', 'floor'].flatMap((f) => GROUPS[f].filter(([k]) => g[f] && g[f][k]).map(([k, t]) => ({ f, t, ...g[f][k] })));
  }
  function groupHTML() {
    const rows = groupRows(); if (!rows.length) return '';
    const answered = rows.filter((r) => r.f === 'age').reduce((s, r) => s + r.n, 0);
    const top = (r) => Math.max(...VOTES.map((o) => r[o.k]));
    const cellP = (r, k) => (r[k] ? `<td class="${r[k] === top(r) ? 'top' : ''}"><b>${Math.round((r[k] / r.n) * 100)}%</b><span class="muted"> ${r[k]}명</span></td>` : '<td class="muted">—</td>');
    return `<div class="group-table"><b>연령대·거주 층별</b> <span class="small muted">연령대 응답 ${answered}명 · 선택 문항</span>
      <table class="vote-table"><thead><tr><th></th><th>응답</th>${VOTES.map((o) => `<th>${o.label.replace(' 선호', '')}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${i && rows[i - 1].f !== r.f ? 'sep' : ''}"><th scope="row">${r.t}</th><td>${r.n}명</td>${VOTES.map((o) => cellP(r, o.k)).join('')}</tr>`).join('')}</tbody></table>
      <p class="small muted" style="margin:6px 0 0">그룹 인원이 적으면 비율 차이를 일반화하기 어려움</p></div>`;
  }
  function voteTableHTML(R) {
    const c = voteCounts(), n = voteN(), sv = surveyMatches(R);
    const rows = VOTES.map((o) => `<tr><th scope="row">${o.label}</th>
        <td class="bar-cell"><span class="bar"><i style="width:${n ? (c[o.k] / n) * 100 : 0}%"></i></span><b>${c[o.k]}</b><span class="muted">${pct(c[o.k], n)}</span></td>
        ${sv ? `<td><b>${SURVEY[o.k]}</b><span class="muted">${pct(SURVEY[o.k], SURVEY.n)}</span></td>` : ''}</tr>`).join('');
    const comments = voteComments().slice(-4).reverse();
    const pinNote = (v) => (v.pin ? `<span class="pin-no" title="${esc(spotText(pollPins().find((q) => q.n === v.pin) || {}))}">${v.pin}</span>` : '');
    return `<table class="vote-table">
        <thead><tr><th></th><th>${voteLabel()} ${n}명</th>${sv ? `<th>사전 설문 ${SURVEY.n}명</th>` : ''}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${sv ? '<p class="small muted" style="margin:8px 0 0">사전 설문: 같은 가상 부지의 A·B 도면을 보여 주고 받은 응답</p>' : ''}
      ${groupHTML()}
      ${pollPins().length ? `<div class="pin-list"><b>위치 의견 ${pollPins().length}건</b>${pollPins().slice(-5).reverse().map((q) => `<span><span class="pin-no">${q.n}</span>${q.plan}안 ${esc(spotText(q))}</span>`).join('')}</div>` : ''}
      ${comments.length ? `<ul class="vote-comments">${comments.map((v) => `<li>${pinNote(v)}<span class="muted">${esc(VOTES.find((o) => o.k === v.k).label)}</span> ${esc(v.comment)}</li>`).join('')}</ul>` : ''}
      ${showDigest() ? digestHTML() : ''}`;
  }
  // 진행 중인 투표방은 의견이 계속 바뀌므로 마감 뒤에 정리
  const showDigest = () => !S.poll || pollClosed();
  async function openPoll() {
    const R = S.result;
    if (!R || pollBusy) return;
    pollBusy = true; clearInterval(pollTimer); render();
    try {
      const d = await pollApi('api/polls', {
        headline: R.headline, request: (S.messages.find((m) => m.who === 'me') || {}).text || '',
        summary: (S.explain && S.explain.summary) || '',
        plans: R.plans.slice(0, 2).map((p) => ({ key: p.key, title: p.title, layout: p.layout, note: (S.explain && S.explain.plans[p.key]) || '' })),
      });
      S.poll = { id: d.id, url: new URL(`${ROOT}static/vote.html?p=${d.id}`, document.baseURI).href, admin: d.admin };
      S.pollData = d; pollQR = '';
      logConfirm(`휴대폰 투표방 ${d.id} 열림`);
      startPoll(); makeQR();
    } catch (e) {
      alertBox('투표방을 열지 못했어요. 잠시 후 다시 눌러 주세요.');
    } finally { pollBusy = false; render(); }
  }
  async function makeQR() {
    if (!S.poll || !window.AuraQR) return;
    const id = S.poll.id;
    try {
      const svg = await window.AuraQR.svg(S.poll.url, `투표방 ${id} QR 코드`);
      if (S.poll && S.poll.id === id) { pollQR = svg; const el = document.getElementById('pollQR'); if (el) el.innerHTML = svg; }
    } catch { const el = document.getElementById('pollQR'); if (el) el.innerHTML = '<span class="small muted">QR을 불러오지 못함. 아래 주소를 공유하세요.</span>'; }
  }
  function startPoll() {
    clearInterval(pollTimer);
    if (!S.poll) return;
    pollTimer = setInterval(async () => {
      if (!S.poll || S.step !== 2 || document.hidden || pollClosed()) return;
      try {
        const d = await pollApi(`api/polls/${S.poll.id}`);
        if (!S.poll || d.id !== S.poll.id) return;
        const changed = !S.pollData || d.n !== S.pollData.n || JSON.stringify(d.counts) !== JSON.stringify(S.pollData.counts)
          || d.comments.length !== S.pollData.comments.length;
        const pinsChanged = JSON.stringify(d.pins || []) !== JSON.stringify((S.pollData && S.pollData.pins) || []);
        S.pollData = { ...d, mine: S.pollData && S.pollData.mine }; save();
        if (changed) { const t = document.getElementById('voteTable'); if (t && S.result) t.innerHTML = voteTableHTML(S.result); }
        if (pinsChanged && S.result) {
          // 도면만 바꿔 끼움 (입력 중인 의견 칸은 그대로)
          for (const p of S.result.plans) {
            const svg = document.querySelector(`.card.plan[data-key="${p.key}"] svg.plot`);
            if (svg) svg.outerHTML = planSVG(p.layout, SITE, { label: `${p.key}안 배치도`, pins: pinsFor(p.key) });
          }
        }
      } catch { /* 다음 주기에 다시 */ }
    }, 6000);
  }
  const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');

  function renderVotes(R) {
    return `<section class="card votes" aria-label="주민 선호 집계">
      <div class="votes-head">
        <div><h2>주민 선호 집계</h2><p class="sub">입주민 무료 참여. 집계는 참고 자료이며 법정 의결이 아님.</p></div>
      </div>
      <div class="votes-grid">
        <div>
          ${pollClosed() ? pollClosedBox() : pollBox()}
          ${pollClosed() ? '' : `<form class="vote-form" data-form="vote">
            <label for="voteComment" class="field">${S.poll ? '이 기기에서 투표' : '한 줄 의견'} <span class="small muted">${S.poll ? '의견은 선택' : '선택'}</span></label>
            <input id="voteComment" autocomplete="off" maxlength="80" placeholder="예: 그늘이 더 중요해요">
            <div class="vote-btns">${VOTES.map((o) => `<button type="button" class="btn ${S.poll && S.pollData && S.pollData.mine === o.k ? 'primary' : ''}" data-action="vote" data-k="${o.k}">${o.label}</button>`).join('')}</div>
            <p class="small muted" style="margin:0">${S.poll ? '한 기기에 한 표, 다시 누르면 바뀜' : `${ROLES[S.role]} 이름으로 기록${S.role === 'resident' ? '' : ' (입주자 의견 대리 입력)'}`}</p>
          </form>`}
        </div>
        <div id="voteTable">${voteTableHTML(R)}</div>
      </div>
    </section>`;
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
        ${planSVG(shown, SITE, { interactive: true, selectedId: E.selected, changed, label: '고른 안 배치도. 쉼터를 누르면 선택됨' })}
        ${E.preview ? `<div class="legend" style="margin-top:8px"><span><i class="sw" style="border:2px solid var(--changed)"></i>바뀌는 칸 ${changed.length}개</span></div>` : ''}
      </div>
      <div class="side">
        <p>도면에서 쉼터를 누른 뒤 화살표로 1m씩 옮겨요. 겹친 식재 구역만 다시 배치돼요.</p>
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
        <button class="btn" data-action="view3d" data-src="edit">${icon.cube}3D로 보기${E.preview ? ' (미리보기)' : ''}</button>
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
    const review = S.review, chosen = S.chosen, version = chosen?.version;
    const res = await api('/api/review', { other_requests: (S.req && S.req.other_requests) || [] });
    if (review !== S.review || chosen !== S.chosen || version !== S.chosen?.version || review.items) return;
    review.items = res.items;
    STATUSES = res.statuses;
    render();
  }

  // 수량 요약: 배치 엔진 결과에서 바로 셈. 단가·공사비는 넣지 않음 (시공사 견적 범위)
  function quantities(L) {
    const sh = L.shelters || [], tl = L.tiles || [];
    const s0 = sh[0] || { w: 3, h: 3 }, t0 = tl[0] || { w: 2, h: 2 };
    const walk = (SITE.walkways || []).reduce((a, w) => a + w.w * w.h, 0);
    const per = sh.length ? Math.round((L.bench_count || 0) / sh.length) : 2;
    return [
      ['그늘 쉼터', `${sh.length}곳`, `${s0.w}m × ${s0.h}m, 그늘막`],
      ['벤치', `${L.bench_count}개`, `쉼터당 ${per}개`],
      ['식재 구역', `${tl.length}곳`, `${t0.w}m × ${t0.h}m`],
      ['교목', `${L.trees_total ?? tl.length}주`, L.trees_total != null && L.trees_total !== tl.length ? `식재 구역 ${tl.length}주 + 직접 놓은 나무 ${L.trees_total - tl.length}주` : '식재 구역당 1주 (3D 기준 식재 시점 높이 4m)'],
      ['식재 면적', `${L.planting_m2}㎡`, '식재 구역 합계'],
      ['산책로', `${walk}㎡`, `${(SITE.walkways || []).map((w) => `폭 ${Math.min(w.w, w.h)}m`).join(', ')} · 위치 고정`],
      // 직접 배치안: 단지 종류와 그 밖의 시설
      ...(L.kind_label ? [['단지 종류', L.kind_label, '직접 배치에서 고름']] : []),
      ...CATALOG.items.filter((it) => (L.extra_counts || {})[it.key] && it.key !== 'tree' && it.key !== 'conifer')
        .map((it) => [it.label, `${L.extra_counts[it.key]}${it.cat === 'tree' ? '주' : '곳'}`, `${it.w}m × ${it.h}m${it.cat === 'building' ? `, 높이 ${it.height}m` : ''}`]),
      ...(L.extra_counts && (L.extra_counts.tree || L.extra_counts.conifer) ? [['직접 놓은 나무', `${(L.extra_counts.tree || 0) + (L.extra_counts.conifer || 0)}주`, `교목 ${L.extra_counts.tree || 0} · 침엽수 ${L.extra_counts.conifer || 0}`]] : []),
      ...(L.built_m2 ? [['건축 면적', `${L.built_m2}㎡`, '건물 바닥 합계']] : []),
    ];
  }
  function renderReview(opts = {}) {
    const C = S.chosen, Rv = S.review, r = S.req || blankReq();
    if (!Rv.items) { $app.innerHTML = '<p class="muted">점검표 불러오는 중…</p>'; ensureReview(); return; }
    const canStatus = S.role === 'pro', canJudge = S.role === 'pro';
    const ready = Rv.items.filter((i) => i.status === STATUSES[2]).length;
    const judged = Rv.items.filter((i) => i.judgement.trim()).length;
    const items = Rv.items.map((it, idx) => {
      const st = STATUSES.indexOf(it.status);
      return `<article class="card flat item st-${st}">
        <h3>${esc(it.title)}</h3>
        <select data-input="status" data-i="${idx}" aria-label="${esc(it.title)} 자료 상태" ${canStatus ? '' : 'disabled title="조경 설계·시공 담당만 변경"'}>
          ${STATUSES.map((s) => `<option ${s === it.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
        <dl><dt>필요 자료</dt><dd>${esc(it.docs)}</dd><dt>확인 내용</dt><dd>${esc(it.check)}</dd><dt>담당</dt><dd>${esc(it.owner)}</dd></dl>
        ${it.notes.map((n) => `<div class="note">${esc(n)}</div>`).join('')}
        <div class="judge">
          <label for="j${idx}">담당자 판단${canJudge ? '' : ' · 조경 설계·시공 담당 기록'}</label>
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
          <p class="small muted" style="margin:0">보는 사람 <b style="color:var(--ink)">${ROLES[S.role]}</b> · 입주자대표회의·관리주체 열람·선호 선택, 조경 설계·시공 담당 자료 상태·판단·승인 기록</p>
        </div>
        ${items}
      </section>
      <aside>
        <div class="card summary">
          <h2>검토 요약</h2>
          ${planSVG(L, SITE, { label: '고른 안 배치도' })}
          <button class="btn sm no-print" data-action="view3d" data-src="review" style="margin-top:8px">${icon.cube}3D로 보기</button>
          <dl>
            <dt>배치 ID</dt><dd>${esc(id)}</dd>
            <dt>선택한 안</dt><dd>${C.key}안 · 쉼터 ${L.shelter_count}곳 · 벤치 ${L.bench_count}개 · 식재 ${L.planting_m2}㎡</dd>
            <dt>필수 조건</dt><dd>${esc(must.join(', ') || '없음')}</dd>
            <dt>선호 조건</dt><dd>${esc(pref.join(', ') || '없음')}</dd>
            <dt>목표와 차이</dt><dd>${C.diffs.length ? esc(C.diffs.map(diffText).join(' / ')) : '없음'}</dd>
            <dt>조건 변경</dt><dd>${esc(C.consentReason || '없음')}</dd>
            <dt>고친 내용</dt><dd>${esc(C.edits.join(' · ') || '없음')}</dd>
            <dt>선택 이유</dt><dd>${esc(S.reason || '기록 없음')}</dd>
            <dt>주민 선호</dt><dd>${voteN() ? `${voteN()}명 · ${VOTES.map((o) => `${o.label.replace(' 선호', '')} ${voteCounts()[o.k]}`).join(' · ')}${pollPins().length ? ` · 위치 의견 ${pollPins().length}건` : ''}${polling() ? (pollClosed() ? ` · ${hhmm(S.pollData.closed)} 마감` : ' · 진행 중') : ''}` : '집계 없음'}</dd>
            <dt>원래 요청</dt><dd>${original.map((t) => `“${esc(t)}”`).join('<br>') || '직접 입력'}</dd>
          </dl>
        </div>
        ${S.digest && S.digest.themes.length ? `<div class="card flat"><h2>주민 의견 정리</h2>${digestHTML()}</div>` : ''}
        <div class="card flat">
          <h2>수량 요약</h2>
          <table class="qty-table"><tbody>
            ${quantities(L).map(([k, v, d]) => `<tr><th scope="row">${esc(k)}</th><td><b>${esc(v)}</b></td><td class="small muted">${esc(d)}</td></tr>`).join('')}
          </tbody></table>
          <p class="small muted" style="margin:8px 0 0">배치 엔진 계산값. 단가·공사비는 시공사 견적으로 따로 산정</p>
        </div>
        <div class="card flat">
          <h2>기록</h2>
          <ul class="log">
            ${Rv.log.map((l) => `<li><span class="dot"></span><span><b>${esc(l.what)}</b><br><span class="small muted">${esc(l.who)} · ${esc(l.at)}</span></span></li>`).join('')}
            ${currentApproval() ? '' : '<li><span class="dot wait"></span><span><b>시공 승인</b><br><span class="small muted">현재 배치 버전 승인 대기</span></span></li>'}
          </ul>
        </div>
        <button class="btn primary big" data-action="approve" ${S.role === 'pro' && judged === Rv.items.length && !currentApproval() ? '' : 'disabled'}>${currentApproval() ? '시공 승인 기록됨' : '시공 승인 기록'}</button>
        ${S.role === 'pro' ? (judged < Rv.items.length ? `<p class="small muted" style="margin:-6px 0 0;text-align:center">모든 항목에 판단을 적어야 기록 가능 (${judged}/${Rv.items.length})</p>` : '') : '<p class="small muted" style="margin:-6px 0 0;text-align:center">시공 승인은 조경 설계·시공 담당만 기록</p>'}
        <div class="no-print exports">
          <button class="btn" data-action="download-md">보고서 MD</button>
          <button class="btn" data-action="download-json">데이터 JSON</button>
          <button class="btn" data-action="print">인쇄</button>
        </div>
        <p class="scope-note">전문 설계, 현장 안전 판정, 법적 시공 승인을 대신하지 않음. 실측·정식 설계도·구조 검토·공사는 제외 범위.</p>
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
    const C = S.chosen, L = C.layout, r = S.req || blankReq(), R = S.result;
    const cell = (t) => String(t ?? '—').replace(/\|/g, '/').replace(/\n/g, ' ');
    const condRow = (f, lab, unit) => {
      const e = r[f];
      const v = e.value != null ? `${e.value}${unit} 이상` : f === 'planting_m2' && S.plantingOpen ? '최대한 넓게' : '미정';
      return `| ${lab} | ${v} | ${e.value != null ? priOf(e) : '—'} | ${cell(e.evidence ? `“${e.evidence}”` : '—')} | ${SRC[S.src[f]] || '—'} |`;
    };
    const plans = R ? R.plans : [];
    const pRow = (lab, fn) => `| ${lab} | ${plans.map((p) => cell(fn(p))).join(' | ')} |`;
    const c = voteCounts(), n = voteN(), sv = surveyMatches(R);
    const lines = [
      `# 같은공간 납품 보고서 — ${L.site_id}-${C.key}-v${C.version}`, '',
      `- 대상: ${SITE.name} · 개선 구역 1곳`,
      `- 작성: ${now()} · ${ROLES[S.role]}`, '',
      '## 1. 요구 수집 및 AI 분석', '',
      '### 원문', ...(S.messages.filter((m) => m.who === 'me').map((m) => `> ${m.text}`)), '',
      '### 조건표', '| 항목 | 값 | 중요도 | 근거 원문 | 출처 |', '|---|---|---|---|---|',
      condRow('shelters', '그늘 쉼터', '곳'), condRow('planting_m2', '식재 면적', '㎡'),
      '| 산책로·출입구 | 유지 | 고정 | — | 부지 조건 |', '',
      '### 배치 계산 밖의 요청 (시공 전 검토로 이관)',
      ...(r.other_requests.length ? ['| 분류 | 원문 |', '|---|---|', ...r.other_requests.map((o) => `| ${o.category} | ${cell(o.text)} |`)] : ['없음']), '',
      '### 사용자 확인 이력', ...(S.confirmLog.length ? S.confirmLog.map((l) => `- ${l.at} · ${l.who} · ${l.what}`) : ['- 기록 없음']), '',
      '## 2. 정량 배치 비교', '',
      R ? `판단: ${R.headline}. ${R.detail}` : '', '',
      `| 항목 | ${plans.map((p) => `${p.key}안 (${p.title})`).join(' | ')} |`, `|---|${plans.map(() => '---').join('|')}|`,
      pRow('그늘 쉼터', (p) => `${p.layout.shelter_count}곳`),
      pRow('벤치', (p) => `${p.layout.bench_count}개`),
      pRow('식재 면적', (p) => `${p.layout.planting_m2}㎡`),
      pRow('산책로 침범', (p) => `${p.layout.walkway_intrusions + p.layout.entrance_intrusions}건`),
      pRow('목표와 차이', (p) => (p.diffs.length ? p.diffs.map(diffText).join(' / ') : '없음')),
      pRow('필수 조건 변경', (p) => p.consent_reason || '없음'), '',
      ...(S.explain ? [`쉽게 말하면: ${S.explain.summary}`, ...plans.filter((p) => S.explain.plans[p.key]).map((p) => `- ${p.key}안: ${S.explain.plans[p.key]}`),
        `(설명 문장: ${S.explain.source === 'claude' ? 'Claude 작성, 수치는 엔진 계산값만 허용' : '규칙 문장'})`, ''] : []),
      ...(R && R.spread ? [`- 쉼터 위치: ${R.spread.on ? `산책로 양쪽에 나눔 (한쪽 배치 대비 식재 −${R.spread.loss_m2}㎡)` : `제한 없음 (양쪽에 나누면 식재 −${R.spread.loss_m2}㎡)`}`, ''] : []),
      `- 선택: ${C.key}안 v${C.version} · 쉼터 ${L.shelter_count}곳 · 벤치 ${L.bench_count}개 · 식재 ${L.planting_m2}㎡`,
      `- 필수 조건 변경 동의: ${C.consentReason || '해당 없음'}`,
      `- 고친 내용: ${C.edits.join(' · ') || '없음'}`,
      `- 선택 이유: ${S.reason || '기록 없음'}`,
      `- 계산 범위: 산책로 옆 쉼터 후보 ${R ? R.site.candidates : '—'}곳 전수 계산. 수치는 배치 엔진 계산값`, '',
      `### 수량 요약 (${C.key}안 v${C.version})`, '| 항목 | 수량 | 규격·기준 |', '|---|---|---|',
      ...quantities(L).map(([k, v, d]) => `| ${k} | ${v} | ${d} |`), '',
      '단가·공사비는 시공사 견적으로 따로 산정 (이 보고서 범위 밖).', '',
      '## 3. 주민 의견 수렴', '',
      `| 구분 | ${voteLabel()} (${n}명) |${sv ? ` 사전 설문 (${SURVEY.n}명) |` : ''}`, `|---|---|${sv ? '---|' : ''}`,
      ...VOTES.map((o) => `| ${o.label} | ${c[o.k]} (${pct(c[o.k], n)}) |${sv ? ` ${SURVEY[o.k]} (${pct(SURVEY[o.k], SURVEY.n)}) |` : ''}`), '',
      ...(groupRows().length ? ['### 연령대·거주 층별', `| 구분 | 응답 | ${VOTES.map((o) => o.label).join(' | ')} |`, `|---|---|${VOTES.map(() => '---').join('|')}|`,
        ...groupRows().map((r) => `| ${r.t} | ${r.n}명 | ${VOTES.map((o) => `${r[o.k]} (${pct(r[o.k], r.n)})`).join(' | ')} |`), '(선택 문항 응답자만. 그룹 인원이 적으면 일반화 어려움)', ''] : []),
      ...(voteComments().length ? ['의견', ...voteComments().map((v) => `- ${v.pin ? `[위치 ${v.pin}] ` : ''}${VOTES.find((o) => o.k === v.k).label}: ${v.comment}`), ''] : []),
      ...(S.digest && S.digest.themes.length ? ['### 의견 정리', '| 주제 | 의견 수 | 위치 번호 | 대표 의견 |', '|---|---|---|---|',
        ...S.digest.themes.map((t) => `| ${cell(t.title)} | ${t.count} | ${t.pins.join(', ') || '—'} | ${cell(t.quotes.join(' / '))} |`),
        `(묶음: ${S.digest.source === 'claude' ? 'Claude 분류, 의견 수·대표 의견은 원문에서 셈' : '규칙 분류'})`, ''] : []),
      ...(pollPins().length ? ['### 위치 의견', '| 번호 | 도면 | 위치 | 좌표 (m) | 선택 | 의견 |', '|---|---|---|---|---|---|',
        ...pollPins().map((q) => `| ${q.n} | ${q.plan}안 | ${spotText(q)} | ${q.x}, ${q.y} | ${VOTES.find((o) => o.k === q.k).label} | ${cell(q.comment || '—')} |`), ''] : []),
      ...(S.poll ? [`휴대폰 투표방 ${S.poll.id} (한 기기 한 표) · ${polling() && S.pollData.created ? `${S.pollData.created.replace('T', ' ').slice(0, 16)} 시작` : ''}${pollClosed() ? ` · ${S.pollData.closed.replace('T', ' ').slice(0, 16)} 마감` : ' · 진행 중'}`, ''] : []),
      '선호도 집계는 참고 자료이며 법정 의결이 아님.', '',
      '## 4. 시공 전 점검', '', '| 항목 | 필요 자료 | 담당 | 자료 상태 | 담당자 판단 |', '|---|---|---|---|---|',
      ...S.review.items.map((i) => `| ${i.title} | ${i.docs} | ${i.owner} | ${i.status} | ${cell(i.judgement || '—')} |`),
      '', '### 기록', ...S.review.log.map((l) => `- ${l.at} · ${l.who} · ${l.what}`),
      `- 시공 승인: ${currentApproval() ? `${currentApproval().who} · ${currentApproval().at}` : '아직 아님'}`, '',
      '## 제외 범위', '',
      '- 실측, 정식 설계도, 구조 검토, 공사, 법적 승인, 복잡한 3D 모델링',
      '- 전문 설계·현장 안전 판정·법적 시공 승인을 대신하지 않음. 선호안 선택은 시공 승인이 아님',
      `- 수치는 ${SITE.name} 계산값. 실제 단지 적용 시 도면·실측 자료로 다시 계산`,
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
  const VIEWS = [['oblique', '비스듬히'], ['top', '위에서'], ['eye', '눈높이']];
  // 비교 화면에 들어오면 3D 모듈을 미리 받아 둠 (버튼을 눌렀을 때 바로 열리도록)
  let view3dLoad = null;
  const load3D = () => (view3dLoad = view3dLoad || import('./view3d.js').catch((e) => { view3dLoad = null; throw e; }));
  function open3D(src, key) {
    let layout, selectedId = null, changed = [], title;
    if (src === 'plan') { const p = S.result.plans.find((x) => x.key === key); layout = p.layout; title = `${p.key}안 · ${p.title}`; }
    else {
      const C = S.chosen;
      layout = src === 'edit' && S.edit.preview ? S.edit.preview.layout : C.layout;
      if (src === 'edit') { selectedId = S.edit.selected; changed = S.edit.preview ? changedCells(C.layout, S.edit.preview.layout) : []; }
      title = `${C.key}안 v${C.version}${src === 'edit' && S.edit.preview ? ' 미리보기' : ''}`;
    }
    modal = { kind: '3d', title, layout, selectedId, changed };
    renderModal();
  }

  // ------------------------------------------------------------ 직접 배치 (C안)
  // 단지 종류 → 분류(건물·나무·구조물·단지 조형물) → 항목. 쉼터·식재 구역은 엔진과 같은 항목이라 각각 구조물·나무에 둠
  let CATALOG = { kinds: [], categories: [], items: [] };
  const BASE_ITEMS = { shelter: { key: 'shelter', cat: 'structure', label: '그늘 쉼터', w: 3, h: 3, height: 2.6, walk: true },
    tile: { key: 'tile', cat: 'tree', label: '식재 구역', w: 2, h: 2, height: 0.6, walk: false } };
  const itemsFor = (kind, cat) => [...Object.values(BASE_ITEMS).filter((b) => b.cat === cat), ...CATALOG.items.filter((it) => it.cat === cat && it.kinds.includes(kind))];
  const specOf = (key) => BASE_ITEMS[key] || CATALOG.items.find((it) => it.key === key);
  function openBuild() {
    const R = S.result, base = (R.plans.find((p) => p.key === 'C') || (S.chosen && S.chosen.key !== 'C' && S.chosen) || R.plans[0]).layout;
    modal = { kind: 'build', complex: base.kind || 'apt', cat: 'tree', tool: 'tile', msg: '', ...fromLayout(base) };
    renderModal();
  }
  const fromLayout = (L) => ({ shelters: L.shelters.map((r) => ({ x: r.x, y: r.y })), tiles: L.tiles.map((r) => ({ x: r.x, y: r.y })),
    extras: (L.extras || []).map((e) => ({ type: e.type, x: e.x, y: e.y })) });
  const buildBody = (m) => ({ kind: m.complex, shelters: m.shelters, tiles: m.tiles, extras: m.extras,
    request: { shelters: { value: S.req.shelters.value, priority: priOf(S.req.shelters) }, planting_m2: { value: S.req.planting_m2.value, priority: priOf(S.req.planting_m2) } } });
  // 수치 막대용 계산은 브라우저에서 바로 (정할 때는 서버 엔진이 다시 검사)
  const buildFrontier = () => (S.result && !(S.result.spread && S.result.spread.on) ? S.result.frontier : null);
  function buildStatsHTML(m) {
    const c = window.AuraSandbox.check(SITE, buildFrontier(), buildBody(m), CATALOG), L = c.plan.layout, req = S.req;
    const short = (item) => c.plan.diffs.find((d) => d.item === item && d.diff < 0);
    const goal = (t, u) => (t.value != null ? `<span class="goal">요청 ${t.value}${u}·${priOf(t)}</span>` : '');
    const gap = c.engine_best_m2 == null ? '' : c.gap_m2 === 0 ? `<span class="good">쉼터 ${L.shelter_count}곳 기준 계산 최대와 같음</span>`
      : `쉼터 ${L.shelter_count}곳 기준 계산 최대 ${c.engine_best_m2}㎡ · <b class="short">${c.gap_m2}㎡</b>`;
    const ex = CATALOG.items.filter((it) => L.extra_counts[it.key]).map((it) => `${it.label} ${L.extra_counts[it.key]}`).join(' · ');
    return `<div class="bstat"><span class="k">그늘 쉼터</span><b class="${short('쉼터') ? 'short' : ''}">${L.shelter_count}곳</b>${goal(req.shelters, '곳')}</div>
      <div class="bstat"><span class="k">식재 면적</span><b class="${short('식재') ? 'short' : ''}">${L.planting_m2}㎡</b>${goal(req.planting_m2, '㎡')}</div>
      <div class="bstat"><span class="k">교목</span><b>${L.trees_total}주</b></div>
      <div class="bstat"><span class="k">건축 면적</span><b>${L.built_m2}㎡</b></div>
      <div class="bline">${gap}${c.problems.length ? ` · <b class="short">규칙 위반 ${c.problems.length}건</b>` : ''}${ex ? `<br>${esc(ex)}` : ''}</div>`;
  }
  function buildLayout(m) { return window.AuraSandbox.check(SITE, null, buildBody(m), CATALOG).plan.layout; }
  function buildRefresh() {
    const m = modal; if (!m || m.kind !== 'build') return;
    const st = document.getElementById('buildStats'); if (st) st.innerHTML = buildStatsHTML(m);
    const msg = document.getElementById('buildMsg'); if (msg) { msg.textContent = m.msg || tipOf(m.tool); msg.classList.toggle('warn', !!m.bad); }
    if (viewer) viewer.update(buildLayout(m));
  }
  function tipOf(tool) {
    if (tool === 'erase') return '놓인 시설을 누르면 뺌';
    const it = specOf(tool); if (!it) return '';
    const extra = tool === 'shelter' ? ', 벤치 2개' : tool === 'tile' ? ', 교목 1주 · 식재 면적에 포함' : '';
    return `${it.label} ${it.w}m×${it.h}m${extra}. ${it.walk ? '산책로에 붙은 칸' : '빈 칸'}을 누르면 놓음`;
  }
  function buildSpot(m, pt) {
    if (!pt || m.tool === 'erase') return null;
    const it = specOf(m.tool); if (!it) return null;
    const x = Math.round(pt.x - it.w / 2), y = Math.round(pt.y - it.h / 2);
    return { kind: m.tool, height: it.height, ...window.AuraSandbox.canPlace(SITE, m, m.tool, x, y, CATALOG) };
  }
  function buildTap(pt) {
    const m = modal; if (!m || m.kind !== 'build') return;
    if (!pt) { m.msg = '부지 밖을 누름'; m.bad = true; buildRefresh(); return; }
    const hit = window.AuraSandbox.itemAt(SITE, m, Math.floor(pt.x), Math.floor(pt.y), CATALOG);
    if (m.tool === 'erase') {
      if (hit) {
        const list = hit.kind === 'shelter' ? m.shelters : hit.kind === 'tile' ? m.tiles : m.extras;
        const name = hit.kind === 'extra' ? specOf(list[hit.i].type).label : hit.kind === 'shelter' ? '쉼터' : '식재 구역';
        list.splice(hit.i, 1); m.msg = `뺌: ${name}`; m.bad = false;
      }
    } else if (hit) { m.msg = '이미 놓인 자리. 빼려면 "빼기"를 고름'; m.bad = true; }
    else {
      const g = buildSpot(m, pt);
      if (g.ok) {
        if (g.kind === 'shelter') m.shelters.push({ x: g.rect.x, y: g.rect.y });
        else if (g.kind === 'tile') m.tiles.push({ x: g.rect.x, y: g.rect.y });
        else m.extras.push({ type: g.kind, x: g.rect.x, y: g.rect.y });
        m.msg = ''; m.bad = false;
      } else { m.msg = g.reason; m.bad = true; }
    }
    if (viewer) viewer.setGhost(null);
    buildRefresh();
  }
  function buildToolsHTML(m) {
    const items = itemsFor(m.complex, m.cat);
    return `<div class="cats" role="tablist" aria-label="분류">${CATALOG.categories.map((c) => `<button role="tab" data-action="build-cat" data-cat="${c.key}" aria-selected="${m.tool !== 'erase' && m.cat === c.key}">${esc(c.label)}</button>`).join('')}
        <button role="tab" data-action="build-tool" data-tool="erase" class="erase" aria-selected="${m.tool === 'erase'}">빼기</button></div>
      <div class="items" role="group" aria-label="항목">${items.map((it) => `<button data-action="build-tool" data-tool="${it.key}" aria-pressed="${m.tool === it.key}"><b>${esc(it.label)}</b><small>${it.w}×${it.h}m</small></button>`).join('')}</div>`;
  }
  function renderBuild(root) {
    const m = modal;
    root.innerHTML = `<div class="modal viewer-modal" role="dialog" aria-modal="true" aria-labelledby="bt"><div class="viewer build">
      <div class="viewer-head"><div><h2 id="bt">직접 배치</h2><p class="small muted">단지 종류를 고르고 시설을 놓으면 수치가 바로 바뀜 · 규칙은 배치 엔진과 같음</p></div>
        <button class="btn sm" data-action="modal-close">닫기</button></div>
      <div class="kinds" role="group" aria-label="단지 종류">${CATALOG.kinds.map((k) => `<button data-action="build-kind" data-k="${k.key}" aria-pressed="${m.complex === k.key}"><b>${esc(k.label)}</b><small>${esc(k.desc)}</small></button>`).join('')}</div>
      <div class="build-stats" id="buildStats">${buildStatsHTML(m)}</div>
      <div class="viewer-canvas" id="v3d"><p class="viewer-msg">3D 부지 불러오는 중…</p></div>
      <div class="viewer-foot build-foot">
        <div class="palette" id="buildTools">${buildToolsHTML(m)}</div>
        <p class="build-msg" id="buildMsg">${esc(tipOf(m.tool))}</p>
        <span class="build-load"><button class="btn sm" data-action="build-load" data-key="A">A안</button><button class="btn sm" data-action="build-load" data-key="B">B안</button><button class="btn sm" data-action="build-clear">비우기</button></span>
        <button class="btn primary" data-action="build-done">이 배치로 정하기</button>
      </div>
    </div></div>`;
    const box = root.querySelector('#v3d');
    load3D().then((mod) => {
      if (modal !== m) return;
      box.innerHTML = '';
      viewer = mod.mount(box, { layout: buildLayout(m), site: SITE, build: true, catalog: CATALOG,
        onHover: (pt) => { if (viewer && modal === m) viewer.setGhost(buildSpot(m, pt)); },
        onTap: buildTap });
    }).catch(() => { box.innerHTML = '<p class="viewer-msg">이 기기에서는 3D를 열 수 없어요. 인터넷 연결을 확인해 주세요.</p>'; });
  }
  function buildSetKind(k) {
    const m = modal; if (!m || m.complex === k) return;
    const before = m.extras.length;
    m.complex = k;
    m.extras = m.extras.filter((e) => { const it = specOf(e.type); return it && it.kinds.includes(k); });
    const gone = before - m.extras.length, label = (CATALOG.kinds.find((x) => x.key === k) || {}).label;
    if (!itemsFor(k, m.cat).some((it) => it.key === m.tool) && m.tool !== 'erase') { m.cat = 'tree'; m.tool = 'tile'; }
    m.msg = gone ? `단지 종류: ${label} · 쓰지 않는 시설 ${gone}개를 뺌` : `단지 종류: ${label}`; m.bad = false;
    document.querySelectorAll('.kinds button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k)));
    document.getElementById('buildTools').innerHTML = buildToolsHTML(m);
    if (viewer) viewer.setKind(k);
    buildRefresh();
  }
  async function buildDone() {
    const m = modal;
    let res;
    try { res = await api('/api/layout/check', buildBody(m)); } catch { m.msg = '계산 서버에 연결하지 못했어요.'; m.bad = true; buildRefresh(); return; }
    if (!res.ok) { m.msg = `규칙 위반: ${res.problems.slice(0, 2).join(' / ')}${res.problems.length > 2 ? ` 외 ${res.problems.length - 2}건` : ''}`; m.bad = true; buildRefresh(); return; }
    const R = S.result, plan = { ...res.plan, engine_best_m2: res.engine_best_m2, gap_m2: res.gap_m2 };
    R.plans = [...R.plans.filter((p) => p.key !== 'C'), plan];
    if (S.chosen && S.chosen.key === 'C') { S.chosen = null; S.edit = { selected: null, preview: null, error: null }; }
    S.abShow = 'C';
    modal = null; renderModal(); save();
    choose('C');
  }

  function renderModal() {
    const root = document.getElementById('modalRoot');
    if (viewer) { viewer.dispose(); viewer = null; }
    document.body.classList.toggle('modal-open', !!modal);
    if (!modal) { root.innerHTML = ''; return; }
    if (modal.kind === '3d') {
      const L = modal.layout;
      root.innerHTML = `<div class="modal viewer-modal" role="dialog" aria-modal="true" aria-labelledby="vt"><div class="viewer">
        <div class="viewer-head"><div><h2 id="vt">${esc(modal.title)}</h2><p class="small muted">쉼터 ${L.shelter_count}곳 · 벤치 ${L.bench_count}개 · 식재 ${L.planting_m2}㎡</p></div>
          <button class="btn sm" data-action="modal-close">닫기</button></div>
        <div class="viewer-canvas" id="v3d"><p class="viewer-msg">3D 모형 불러오는 중…</p></div>
        <div class="viewer-foot">
          <span class="seg" role="group" aria-label="시점">${VIEWS.map(([k, t], i) => `<button data-action="view" data-view="${k}" aria-pressed="${i === 0}">${t}</button>`).join('')}</span>
          <span class="small muted">한 손가락 회전 · 두 손가락 확대 · 나무 높이 4m(식재 시점), 쉼터 높이 2.6m</span>
        </div>
      </div></div>`;
      const box = root.querySelector('#v3d'), m = modal;
      load3D().then((mod) => {
        if (modal !== m) return;
        box.innerHTML = '';
        viewer = mod.mount(box, { layout: m.layout, site: SITE, selectedId: m.selectedId, changed: m.changed });
      }).catch(() => { box.innerHTML = '<p class="viewer-msg">이 기기에서는 3D 보기를 열 수 없어요. 인터넷 연결을 확인해 주세요.</p>'; });
      root.querySelector('button')?.focus();
      return;
    }
    if (modal.kind === 'build') { renderBuild(root); return; }
    if (modal.kind === 'alert') {
      root.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="card"><p>${esc(modal.text)}</p><div class="row"><button class="btn primary" data-action="modal-close">확인</button></div></div></div>`;
    } else {
      const p = S.result.plans.find((x) => x.key === modal.key);
      root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="card">
        <h2 id="mt">필수 조건이 바뀌는 안</h2>
        <p style="margin:0">${esc(p.consent_reason)}.</p>
        <p class="small muted">바뀐 조건은 검토 요약에 기록돼요.</p>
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
    if (S.step >= 2 && S.result && showDigest()) ensureDigest();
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
      case 'view3d': open3D(el.dataset.src, el.dataset.key); break;
      case 'build-open': openBuild(); break;
      case 'build-tool': modal.tool = el.dataset.tool; modal.msg = ''; modal.bad = false;
        document.getElementById('buildTools').innerHTML = buildToolsHTML(modal);
        if (viewer) viewer.setGhost(null); buildRefresh(); break;
      case 'build-cat': { const m = modal; m.cat = el.dataset.cat; const first = itemsFor(m.complex, m.cat)[0]; if (first) m.tool = first.key; m.msg = ''; m.bad = false;
        document.getElementById('buildTools').innerHTML = buildToolsHTML(m); if (viewer) viewer.setGhost(null); buildRefresh(); break; }
      case 'build-kind': buildSetKind(el.dataset.k); break;
      case 'build-load': { const p = S.result.plans.find((x) => x.key === el.dataset.key); if (p) Object.assign(modal, fromLayout(p.layout), { extras: modal.extras, msg: `${p.key}안의 쉼터·식재 구역을 불러옴 (다른 시설은 그대로)`, bad: false });
        const keep = modal.extras.length; modal.extras = modal.extras.filter((e) => { const it = specOf(e.type); return window.AuraSandbox.canPlace(SITE, { shelters: modal.shelters, tiles: modal.tiles, extras: [] }, e.type, e.x, e.y, CATALOG).ok || !it; });
        if (keep !== modal.extras.length) modal.msg += ` · 겹친 시설 ${keep - modal.extras.length}개 뺌`;
        buildRefresh(); break; }
      case 'build-clear': Object.assign(modal, { shelters: [], tiles: [], extras: [], msg: '모두 비움', bad: false }); buildRefresh(); break;
      case 'build-done': buildDone(); break;
      case 'view': {
        if (viewer) viewer.setView(el.dataset.view);
        el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
        break;
      }
      case 'move': move(+el.dataset.dx, +el.dataset.dy); break;
      case 'edit-apply': {
        const E = S.edit, C = S.chosen;
        const d = E.preview.layout.planting_m2 - C.layout.planting_m2;
        const desc = `${E.selected} 이동 (식재 ${d >= 0 ? '+' : ''}${d}㎡)`;
        revokeApproval(`v${C.version} 승인 해제 · 배치 수정`);
        C.layout = E.preview.layout; C.version += 1; C.edits.push(desc);
        S.review.log.push({ what: `v${C.version}: ${desc}`, who: ROLES[S.role], at: now() });
        S.review.items = null; E.preview = null; render(); break;
      }
      case 'edit-cancel': S.edit.preview = null; S.edit.error = null; render(); break;
      case 'to-review': S.step = 3; render(); window.scrollTo(0, 0); break;
      case 'approve':
        if (S.role === 'pro' && S.chosen && S.review.items?.length && S.review.items.every(it => it.judgement.trim()) && !currentApproval()) {
          S.review.approved = { plan: S.chosen.key, version: S.chosen.version, who: ROLES[S.role], at: now() };
          S.review.log.push({ what: '시공 승인 기록', who: ROLES[S.role], at: now() }); render();
        }
        break;
      case 'download-md': download(`같은공간_납품보고서_${S.chosen.key}-v${S.chosen.version}.md`, summaryMarkdown(), 'text/markdown'); break;
      case 'download-json': download(`같은공간_계획안_${S.chosen.key}-v${S.chosen.version}.json`, JSON.stringify({ site: SITE.id, request: S.req, messages: S.messages.filter((m) => m.who === 'me').map((m) => m.text), chosen: S.chosen, reason: S.reason, votes: polling() ? { poll: S.poll.id, created: S.pollData.created, closed: S.pollData.closed, counts: S.pollData.counts, n: S.pollData.n, comments: S.pollData.comments, pins: pollPins() } : S.votes, explain: S.explain || null, digest: S.digest ? { ...S.digest, key: undefined } : null, quantities: quantities(S.chosen.layout).map(([item, qty, basis]) => ({ item, qty, basis })), confirm_log: S.confirmLog, review: S.review }, null, 2), 'application/json'); break;
      case 'print': window.print(); break;
      case 'mic': toggleMic(); break;
      case 'vote': {
        const inp = document.getElementById('voteComment');
        const comment = (inp?.value || '').trim().slice(0, 80);
        if (S.poll) {
          const k = el.dataset.k;
          pollApi(`api/polls/${S.poll.id}/vote`, { k, voter: VOTER, comment })
            .then((d) => { S.pollData = { ...d, mine: k }; save(); render(); })
            .catch(() => alertBox('투표를 보내지 못했어요. 잠시 후 다시 눌러 주세요.'));
          break;
        }
        S.votes.push({ k: el.dataset.k, comment, who: ROLES[S.role], at: now() });
        if (inp) inp.value = '';
        render(); break;
      }
      case 'poll-open': openPoll(); break;
      case 'poll-end': {
        if (!S.poll || !S.poll.admin) break;
        const id = S.poll.id;
        pollApi(`api/polls/${id}/close`, { admin: S.poll.admin })
          .then((d) => {
            if (!S.poll || S.poll.id !== id) return;
            clearInterval(pollTimer);
            S.pollData = { ...d, mine: S.pollData && S.pollData.mine };
            logConfirm(`휴대폰 투표방 ${id} 마감 · ${d.n}명${(d.pins || []).length ? ` · 위치 의견 ${d.pins.length}건` : ''}`);
            save(); render();
          })
          .catch(() => alertBox('마감하지 못했어요. 잠시 후 다시 눌러 주세요.'));
        break;
      }
      case 'poll-close': clearInterval(pollTimer); logConfirm(`휴대폰 투표방 ${S.poll ? S.poll.id : ''} 닫음`); S.poll = null; S.pollData = null; pollQR = ''; render(); break;
    }
  });

  document.addEventListener('keydown', (ev) => {
    const sh = ev.target.closest && ev.target.closest('[data-shelter]');
    if (sh && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); S.edit.selected = sh.dataset.shelter; render(); }
    if (ev.key === 'Escape' && modal) { modal = null; renderModal(); }
  });

  document.addEventListener('submit', (ev) => {
    if (ev.target.dataset.form === 'send') { ev.preventDefault(); send(document.getElementById('msg').value); }
    if (ev.target.dataset.form === 'vote') ev.preventDefault();
  });

  document.addEventListener('change', (ev) => {
    const t = ev.target, k = t.dataset.input;
    if (!k) return;
    if (k === 'spread') {
      S.spread = t.checked;
      logConfirm(`쉼터 위치 조건: ${S.spread ? '산책로 양쪽에 나누기' : '제한 없음'}`);
      solve(); return;
    }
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
      if (it.status !== t.value) revokeApproval(`v${S.chosen.version} 승인 해제 · 자료 상태 변경`);
      it.status = t.value;
      S.review.log.push({ what: `자료 상태: ${it.title} → ${t.value}`, who: ROLES[S.role], at: now() });
      render();
    } else if (k === 'judge') {
      const it = S.review.items[+t.dataset.i];
      const had = it.judgement.trim();
      if (it.judgement !== t.value) revokeApproval(`v${S.chosen.version} 승인 해제 · 검토 판단 변경`);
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

  async function boot() {
    try { return await api('/api/status'); } catch (e) {
      const res = await fetch(`${ROOT}static/engine-data.json`);
      if (!res.ok || !window.AuraLocal) throw e;
      window.AuraLocal.init(await res.json());
      LOCAL = true;
      return api('/api/status');
    }
  }
  boot().then((st) => {
    SITE = st.site; STATUSES = st.statuses; if (st.catalog) CATALOG = st.catalog; render();
    if (S.poll) { startPoll(); makeQR(); }
    if (location.hash === '#demo' || location.hash === '#demo-review') runDemo(location.hash === '#demo-review');
  })
    .catch(() => { $app.innerHTML = '<div class="card"><h2>서버에 연결하지 못했어요</h2><p class="muted">잠시 후 새로고침해 주세요. 무료 서버는 첫 접속 때 깨어나는 데 30초쯤 걸려요.</p></div>'; });
})();
