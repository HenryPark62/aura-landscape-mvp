/* 주민 투표 화면 (휴대폰). 주소: static/vote.html?p=투표방번호 */
(function () {
  const $m = document.getElementById('vote');
  const esc = window.AuraPlot.esc;
  const pid = (new URLSearchParams(location.search).get('p') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  // 웹 체험판(GitHub Pages)에는 서버가 없어 서버판 API를 씀
  const BASE = location.hostname.endsWith('github.io') ? 'https://aura-same-space.onrender.com/' : new URL('../', location.href).href;
  const VOTES = [
    { k: 'A', label: 'A안 선호' }, { k: 'B', label: 'B안 선호' },
    { k: 'more', label: '추가 정보 필요' }, { k: 'none', label: '둘 다 비선호' },
  ];
  const voter = (() => {
    try {
      let v = localStorage.getItem('aura-voter');
      if (!v) { v = 'v' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('aura-voter', v); }
      return v;
    } catch { return 'v' + Math.random().toString(36).slice(2) + Date.now().toString(36); }
  })();
  // 응답자 특성 (선택). 이 기기에 기억해 두고 투표할 때 함께 보냄
  const AGES = [['young', '청년·신혼'], ['family', '자녀 양육'], ['middle', '중장년'], ['senior', '고령']];
  const FLOORS = [['low', '저층 1~3층'], ['mid', '중층 4~10층'], ['high', '고층 11층 이상']];
  const me = (() => { try { return JSON.parse(localStorage.getItem('aura-voter-prof')) || {}; } catch { return {}; } })();
  const saveMe = () => { try { localStorage.setItem('aura-voter-prof', JSON.stringify(me)); } catch {} };
  let P = null, show = 'A', sending = false, msg = '';
  let pin = undefined; // 아직 안 건드리면 undefined → 서버에 저장된 내 위치(mine_pin)를 그대로 씀

  async function call(path, body) {
    const res = await fetch(BASE + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (res.status === 404 || res.status === 409) throw Object.assign(new Error(String(res.status)), { code: res.status });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }

  function render() {
    if (!P) return;
    const old = document.getElementById('c'), typed = old ? old.value : '', focused = document.activeElement === old;
    const plan = P.plans.find((p) => p.key === show) || P.plans[0];
    const L = plan.layout;
    const pct = (n) => (P.n ? Math.round((n / P.n) * 100) : 0);
    const mine = VOTES.find((o) => o.k === P.mine);
    const myPin = pin === undefined ? P.mine_pin : pin;
    const same = (q, r) => r && q.plan === r.plan && q.x === r.x && q.y === r.y;
    // 서버에 저장된 내 위치는 굵게. 새로 찍었으면 저장된 내 위치 대신 새 위치를 보여 줌
    const pins = (P.pins || []).filter((q) => q.plan === plan.key && !(pin !== undefined && same(q, P.mine_pin)))
      .map((q) => ({ ...q, mine: pin === undefined && same(q, P.mine_pin) }));
    if (pin && pin.plan === plan.key) pins.push({ ...pin, n: '내', mine: true });
    const closed = !!P.closed;
    const recent = (P.comments || []).slice(-5).reverse();
    $m.innerHTML = `
      <div class="page-title"><div>
        <h1>${esc(P.headline || '배치안 투표')}</h1>
        <p>두 안의 도면과 수치를 보고 마음에 드는 쪽을 골라 주세요. 한 기기에 한 표, 다시 누르면 바뀜.</p>
        ${P.summary ? `<p class="plain">${esc(P.summary)}</p>` : ''}
        ${P.request ? `<p class="small muted">요청: “${esc(P.request)}”</p>` : ''}
      </div></div>
      ${P.plans.length > 1 ? `<div class="seg vote-ab" role="group" aria-label="안 전환">${P.plans.map((p) => `<button data-show="${p.key}" aria-pressed="${p.key === plan.key}">${p.key}안</button>`).join('')}</div>` : ''}
      <article class="card plan">
        <div class="plan-head"><span class="key">${plan.key}</span><h3>${esc(plan.title)}</h3></div>
        ${plan.note ? `<p class="plan-note">${esc(plan.note)}</p>` : ''}
        ${window.AuraPlot.planSVG(L, P.site, { label: `${plan.key}안 배치도${closed ? '' : '. 누르면 의견 위치 표시'}`, pins, pinnable: !closed })}
        ${closed ? '' : `<p class="pin-hint small">${myPin
          ? `<b>의견 위치${pin === undefined ? ' (저장됨)' : ''}</b> ${myPin.plan}안 · ${esc(window.AuraPlot.describeSpot((P.plans.find((q) => q.key === myPin.plan) || plan).layout, P.site, myPin.x, myPin.y))} <button type="button" class="link-btn" data-pin-clear>지우기</button>`
          : '도면을 누르면 의견 위치를 표시할 수 있음 (선택)'}</p>`}
        <div class="metrics">
          <div class="metric"><div class="k">그늘 쉼터</div><div class="n">${L.shelter_count}<small>곳</small></div></div>
          <div class="metric"><div class="k">벤치</div><div class="n">${L.bench_count}<small>개</small></div></div>
          <div class="metric"><div class="k">식재 면적</div><div class="n">${L.planting_m2}<small>㎡</small></div></div>
        </div>
      </article>
      <section class="card votes">
        ${closed ? `<p class="closed-note">투표 마감 · ${esc(String(P.closed).slice(11, 16))} · 최종 결과</p>` : ''}
        <h2 style="font-size:18px">${mine ? `내 선택: ${mine.label}` : closed ? '최종 결과' : '어느 안이 좋으세요?'}</h2>
        ${closed ? '' : `<label for="c" class="field small muted" style="display:block;margin:10px 0 4px">한 줄 의견 (선택)</label>
        <input id="c" autocomplete="off" maxlength="80" placeholder="예: 그늘이 더 중요해요" class="vote-input">
        <div class="resp"><p class="small muted">응답자 정보 (선택) · 연령대·층별로 선호가 다른지 보는 데만 씀</p>
          <div class="resp-row"><span>연령대</span><div class="chips">${AGES.map(([k, t]) => `<button type="button" data-age="${k}" aria-pressed="${(me.age || P.mine_age) === k}">${t}</button>`).join('')}</div></div>
          <div class="resp-row"><span>사는 층</span><div class="chips">${FLOORS.map(([k, t]) => `<button type="button" data-floor="${k}" aria-pressed="${(me.floor || P.mine_floor) === k}">${t}</button>`).join('')}</div></div>
        </div>
        <div class="vote-btns">${VOTES.filter((o) => o.k !== 'B' || P.plans.length > 1).map((o) => `<button class="btn ${P.mine === o.k ? 'primary' : ''}" data-k="${o.k}" ${sending ? 'disabled' : ''}>${o.label}</button>`).join('')}</div>
        ${pin !== undefined && (pin || P.mine_pin) ? `<p class="small muted" style="margin:6px 0 0">${pin ? '의견 위치는 투표 버튼을 누를 때 함께 전송' : '위치를 지우려면 투표 버튼을 다시 눌러 주세요'}</p>` : ''}`}
        ${msg ? `<p class="small" style="margin:10px 0 0;color:var(--accent-text)">${esc(msg)}</p>` : ''}
        <table class="vote-table" style="margin-top:14px"><tbody>
          ${VOTES.map((o) => `<tr><th scope="row">${o.label}</th><td class="bar-cell"><span class="bar"><i style="width:${pct(P.counts[o.k])}%"></i></span><b>${P.counts[o.k]}</b><span class="muted">${pct(P.counts[o.k])}%</span></td></tr>`).join('')}
        </tbody></table>
        <p class="small muted" style="margin:10px 0 0">${closed ? '최종' : '지금까지'} ${P.n}명 · 참고용 선호 조사이며 법정 의결이 아님</p>
        <p class="small muted" style="margin:6px 0 0">결과는 입주자대표회의·관리주체에 전달되고 조경 설계·시공 담당이 검토함 · 이름·연락처는 받지 않음</p>
        ${recent.length ? `<ul class="vote-comments">${recent.map((v) => `<li>${v.pin ? `<span class="pin-no">${v.pin}</span>` : ''}<span class="muted">${esc((VOTES.find((o) => o.k === v.k) || {}).label || '')}</span> ${esc(v.comment)}</li>`).join('')}</ul>` : ''}
      </section>`;
    const inp = document.getElementById('c');
    if (inp && typed) inp.value = typed;
    if (inp && focused) inp.focus();
  }

  async function refresh() {
    try { P = await call(`api/polls/${pid}?voter=${encodeURIComponent(voter)}`); render(); }
    catch (e) {
      if (P) return;
      $m.innerHTML = e.code === 404
        ? '<div class="card"><h2>투표방을 찾지 못했어요</h2><p class="muted">QR을 다시 찍거나 주소를 확인해 주세요.</p></div>'
        : '<div class="card"><h2>서버에 연결하는 중</h2><p class="muted">잠들어 있던 서버가 깨어나는 데 30초쯤 걸려요. 잠시 후 자동으로 다시 시도함.</p></div>';
      if (e.code !== 404) setTimeout(refresh, 5000);
    }
  }

  document.addEventListener('click', async (ev) => {
    const s = ev.target.closest('[data-show]');
    if (s) { show = s.dataset.show; render(); return; }
    if (ev.target.closest('[data-pin-clear]')) { pin = null; msg = ''; render(); return; }
    const ag = ev.target.closest('[data-age]'), fl = ev.target.closest('[data-floor]');
    if (ag || fl) {
      const [key, v] = ag ? ['age', ag.dataset.age] : ['floor', fl.dataset.floor];
      me[key] = (me[key] || P[`mine_${key}`]) === v ? null : v; saveMe(); render(); return;
    }
    const svg = ev.target.closest('svg.plot.pinnable');
    if (svg && P && !P.closed) {
      const at = window.AuraPlot.toSite(svg, ev.clientX, ev.clientY, P.site);
      if (at) { pin = { plan: show, ...at }; msg = ''; render(); }
      return;
    }
    const b = ev.target.closest('[data-k]');
    if (!b || sending) return;
    const comment = (document.getElementById('c')?.value || '').trim().slice(0, 80);
    const sendPin = pin === undefined ? P.mine_pin : pin;
    sending = true; render();
    try {
      P = { ...P, ...(await call(`api/polls/${pid}/vote`, { k: b.dataset.k, voter, comment, ...(sendPin ? { pin: sendPin } : {}), ...(me.age || P.mine_age ? { age: me.age || P.mine_age } : {}), ...(me.floor || P.mine_floor ? { floor: me.floor || P.mine_floor } : {}) })) };
      P.mine = b.dataset.k; pin = undefined; msg = '투표가 반영됐어요. 다시 누르면 바뀜.';
      const el = document.getElementById('c'); if (el) el.value = '';
    } catch (e) {
      if (e.code === 409) { msg = ''; await refresh(); sending = false; return; }
      msg = '전송하지 못했어요. 잠시 후 다시 눌러 주세요.';
    }
    sending = false; render();
  });

  if (!pid) { $m.innerHTML = '<div class="card"><h2>투표방 번호가 없어요</h2><p class="muted">QR을 다시 찍어 주세요.</p></div>'; return; }
  refresh();
  setInterval(() => { if (document.visibilityState === 'visible' && P && !P.closed && !sending) refresh(); }, 6000);
})();
