// 시연 영상 녹화용 자동 진행: 주소 끝에 #tour
// 화면 조작은 실제 사용자와 같은 DOM 이벤트로만 함 (앱 내부 상태를 직접 건드리지 않음)
(function () {
  if (location.hash !== '#tour') return;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);

  const css = document.createElement('style');
  css.textContent = `
    .tour-cursor{position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;
      background:rgba(20,24,22,.55);border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.25);z-index:9999;pointer-events:none;
      transition:transform .55s cubic-bezier(.3,.7,.3,1),background .15s}
    .tour-cursor.down{background:rgba(30,106,68,.85)}
    .tour-cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:9998;pointer-events:none;
      background:#141816;color:#fff;font:600 17px/1.45 Pretendard,system-ui,sans-serif;padding:10px 18px;border-radius:6px;
      max-width:min(880px,92vw);text-align:center;opacity:0;transition:opacity .25s}
    .tour-cap.on{opacity:1}
    .tour-cap small{display:block;font-weight:500;font-size:13px;opacity:.7;margin-bottom:2px}`;
  document.head.appendChild(css);
  const cur = document.createElement('div'); cur.className = 'tour-cursor';
  const cap = document.createElement('div'); cap.className = 'tour-cap';
  document.body.append(cur, cap);
  let cx = innerWidth * 0.6, cy = innerHeight * 0.6;
  cur.style.transform = `translate(${cx}px,${cy}px)`;

  async function caption(step, text) {
    cap.classList.remove('on'); await sleep(200);
    cap.innerHTML = `${step ? `<small>${step}</small>` : ''}${text}`;
    cap.classList.add('on');
  }
  async function waitFor(sel, ms = 8000) {
    const t0 = Date.now();
    for (;;) {
      const el = typeof sel === 'function' ? sel() : $(sel);
      if (el && !el.disabled) return el;
      if (Date.now() - t0 > ms) throw new Error('tour: not found ' + sel);
      await sleep(80);
    }
  }
  async function scrollTo(el, block = 'center') {
    const r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 120) { el.scrollIntoView({ behavior: 'smooth', block }); await sleep(650); }
  }
  async function pointAt(el) {
    await scrollTo(el);
    const r = el.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    cur.style.transform = `translate(${cx}px,${cy}px)`;
    await sleep(600);
  }
  async function click(sel, after = 500) {
    const el = await waitFor(sel);
    await pointAt(el);
    cur.classList.add('down'); await sleep(140);
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    cur.classList.remove('down');
    await sleep(after);
  }
  async function type(sel, text, perChar = 55) {
    const el = await waitFor(sel);
    await pointAt(el);
    el.focus();
    for (const ch of text) { el.value += ch; await sleep(perChar); }
  }
  async function smoothScroll(y, ms = 900) {
    const y0 = scrollY, t0 = performance.now();
    for (;;) {
      const k = Math.min(1, (performance.now() - t0) / ms);
      window.scrollTo(0, y0 + (y - y0) * (1 - Math.pow(1 - k, 3)));
      if (k === 1) break;
      await sleep(16);
    }
  }
  function change(el, value) { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); }
  const btn = (action, extra = '') => `[data-action="${action}"]${extra}`;
  const byText = (sel, text) => () => [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text));

  async function run() {
    await waitFor('#msg', 15000);

    // 1. 요청 듣기
    await caption('1 · 요청 듣기', '주민이 평소 말로 요청');
    await sleep(600);
    await type('#msg', '쉼터 두 곳은 꼭 필요하고, 식재 면적도 136㎡ 이상이면 좋겠어요.', 22);
    await click('button.send', 300);
    await caption('1 · 요청 듣기', '필수·선호로 나눠 정리, 원문 근거 표시');
    await waitFor(btn('solve'));
    await sleep(1200);
    await click(btn('solve'), 300);

    // 2. 배치 비교
    await waitFor(byText('[data-action="choose"]', 'A안'));
    await caption('2 · 배치 비교', '쉼터 2곳과 식재 136㎡는 동시 충족 불가 → 같은 축척 도면 2장으로 비교');
    window.scrollTo(0, 0);
    await sleep(1400);
    const plans = $('.plans') || $('.plan');
    if (plans) await smoothScroll(plans.getBoundingClientRect().top + scrollY - 64, 700);
    await caption('2 · 배치 비교', 'A안 쉼터 2곳·식재 132㎡(−4㎡) / B안 쉼터 1곳·식재 136㎡(−1곳)');
    await sleep(1400);

    // 쉼터 위치: 산책로 양쪽에 나누기
    const toggle = async (on) => {
      const el = await waitFor('[data-input="spread"]');
      await pointAt(el);
      cur.classList.add('down'); await sleep(120);
      el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true }));
      cur.classList.remove('down');
    };
    await caption('2 · 배치 비교', 'A안은 쉼터 2곳이 한쪽에 모임 → 산책로 양쪽에 나누면 식재 −4㎡');
    await toggle(true);
    await sleep(1300);
    await toggle(false);
    await sleep(300);

    // 휴대폰 투표
    await caption('2 · 주민 투표', 'QR로 휴대폰 투표방 열기 · 주민은 각자 휴대폰으로 투표');
    await click(btn('poll-open'), 200);
    await waitFor('#pollQR svg', 60000);
    await pointAt($('.poll-qr'));
    await sleep(600);
    {
      // 시연용 투표 3건: 다른 휴대폰에서 들어온 것처럼 투표방 API로 전송
      const st = JSON.parse(localStorage.getItem('aura-mvp-v1'));
      const id = st.poll.id;
      const base = location.hostname.endsWith('github.io') ? 'https://aura-same-space.onrender.com/' : '';
      // 위치 의견: A안 첫 쉼터 한가운데, B안 오른쪽 식재 구역
      const s0 = st.result.plans[0].layout.shelters[0];
      const hasB = st.result.plans.length > 1;
      const demo = [
        ['A', '그늘 쉼터 두 곳이 좋아요', s0 ? { plan: 'A', x: s0.x + s0.w / 2, y: s0.y + s0.h / 2 } : null],
        ['A', '', null],
        ['more', '여기 나무가 더 있으면', { plan: hasB ? 'B' : 'A', x: 12.5, y: 6.5 }],
      ];
      // 차례로 보내야 위치 번호가 1(쉼터), 2(식재 구역) 순서로 붙음
      for (const [i, [k, comment, pin]] of demo.entries()) {
        await fetch(`${base}api/polls/${id}/vote`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ k, comment, voter: `tour-phone-${i}-${id}`, ...(pin ? { pin } : {}) }),
        });
      }
    }
    await caption('2 · 주민 투표', '휴대폰 투표와 도면 위 위치 의견이 바로 집계 · 사전 설문 136명과 비교 (시연용 투표)');
    await click(btn('vote', '[data-k="A"]'), 300);
    // 도면 위 위치 번호 → 집계 표 순서로 보여 줌
    // 투표 응답이 와서 도면을 다시 그릴 때까지 기다림 (서버가 늦으면 300ms로 모자람)
    let pinEl = null;
    try { pinEl = await waitFor('.card.plan .pin', 6000); } catch { /* 위치 의견이 안 오면 표로 바로 */ }
    if (pinEl) { await pointAt(pinEl); await sleep(700); }
    await pointAt($('#voteTable'));
    await sleep(pinEl ? 600 : 1500);

    // 필수 조건 변경은 동의 필요
    await caption('2 · 배치 비교', '필수 조건을 바꾸는 B안은 동의 확인을 거쳐야 선택 가능');
    await click(byText('[data-action="choose"]', 'B안'), 1000);
    await click(btn('modal-close'), 400);
    await click(byText('[data-action="choose"]', 'A안'), 700);

    // 일부 수정
    await caption('2 · 일부 수정', '쉼터를 눌러 1m씩 이동 → 바뀌는 칸과 식재 변화를 미리 보기');
    const sh = await waitFor(() => $('#editPanel [data-shelter="S02"]') || $('#editPanel [data-shelter]'));
    await click(() => $(`#editPanel [data-shelter="${sh.dataset.shelter}"]`), 500);
    await click('#editPanel [data-action="move"][data-dy="1"]', 1700);
    await click(btn('edit-apply'), 900);
    await caption('2 · 일부 수정', '적용하면 v2로 기록. 다른 쉼터와 산책로는 그대로');
    await sleep(900);

    // 3D 보기
    await caption('2 · 3D 보기', '실제 치수 모형으로 확인 · 쉼터 높이 2.6m, 나무 높이 4m');
    await click('#editPanel [data-action="view3d"]', 200);
    await waitFor('#v3d canvas', 15000);
    await sleep(1100);
    await click('[data-action="view"][data-view="eye"]', 1300);
    await click('.viewer [data-action="modal-close"]', 300);
    await click(btn('to-review'), 600);

    // 3. 시공 전 검토
    await waitFor('.review .item');
    await caption('3 · 시공 전 검토', '항목별 필요 도면·담당 정리. 입주민은 열람만');
    await sleep(900);
    await click(btn('role', '[data-role="pro"]'), 500);
    await caption('3 · 시공 전 검토', '조경 설계·시공 담당이 자료 상태와 판단을 기록');
    const judgements = [
      ['보행', '산책로 폭 유지, 쉼터 앞 단차 없음'], ['배수', '배수 경사 2% 확보, 급수전 위치 확인'],
      ['식재', '토심 60cm 확보 확인'], ['구조', '기초 위치 매설관 없음, 방수층 보호 상세 반영'],
      ['공용부', '입주자대표회의 동의 절차 확인'], ['조명', '야간 조도 기준 확인'],
    ];
    const items = [...document.querySelectorAll('.review .item h3')].map((h) => h.textContent);
    const n = items.length;
    const say = (i) => (judgements.find(([k]) => items[i].includes(k)) || [, '확인함'])[1];
    for (let i = 0; i < n; i++) {
      const sel = await waitFor(`select[data-input="status"][data-i="${i}"]`);
      if (i < 1) await pointAt(sel);
      change(sel, sel.options[sel.options.length - 1].value);
      const ta = await waitFor(`textarea[data-input="judge"][data-i="${i}"]`);
      if (i < 1) { await type(`textarea[data-input="judge"][data-i="${i}"]`, say(i), 30); change(ta, ta.value); }
      else { change(ta, say(i)); await sleep(150); }
    }
    await caption('3 · 시공 전 검토', '선호안 선택과 시공 승인은 따로 기록');
    await click(btn('approve'), 600);
    const log = $('.log');
    if (log) await pointAt(log);
    await sleep(700);
    await caption('', '같은공간 · AURA<br><span style="font-weight:500;font-size:15px">henrypark62.github.io/aura-landscape-mvp</span>');
    await sleep(1400);
    document.body.dataset.tourDone = '1';
  }

  // 녹화 시작 신호를 기다림 (녹화 도구가 window.__tourStart를 부름). 직접 열면 1.5초 뒤 시작
  let started = false;
  const start = () => { if (started) return; started = true; history.replaceState(null, '', location.pathname); run().catch((e) => { console.error(e); document.body.dataset.tourDone = 'error'; }); };
  window.__tourStart = start;
  if (!new URLSearchParams(location.search).has('wait')) setTimeout(start, 1500);
})();
