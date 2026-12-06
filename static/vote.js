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
  let P = null, show = 'A', sending = false, msg = '';

  async function call(path, body) {
    const res = await fetch(BASE + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (res.status === 404) throw Object.assign(new Error('404'), { code: 404 });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }

  function render() {
    if (!P) return;
    const plan = P.plans.find((p) => p.key === show) || P.plans[0];
    const L = plan.layout;
    const pct = (n) => (P.n ? Math.round((n / P.n) * 100) : 0);
    const mine = VOTES.find((o) => o.k === P.mine);
    $m.innerHTML = `
      <div class="page-title"><div>
        <h1>${esc(P.headline || '배치안 투표')}</h1>
        <p>두 안의 도면과 수치를 보고 마음에 드는 쪽을 골라 주세요. 한 기기에 한 표, 다시 누르면 바뀜.</p>
        ${P.request ? `<p class="small muted">요청: “${esc(P.request)}”</p>` : ''}
      </div></div>
      ${P.plans.length > 1 ? `<div class="seg vote-ab" role="group" aria-label="안 전환">${P.plans.map((p) => `<button data-show="${p.key}" aria-pressed="${p.key === plan.key}">${p.key}안</button>`).join('')}</div>` : ''}
      <article class="card plan">
        <div class="plan-head"><span class="key">${plan.key}</span><h3>${esc(plan.title)}</h3></div>
        ${window.AuraPlot.planSVG(L, P.site, { label: `${plan.key}안 배치도` })}
        <div class="metrics">
          <div class="metric"><div class="k">그늘 쉼터</div><div class="n">${L.shelter_count}<small>곳</small></div></div>
          <div class="metric"><div class="k">벤치</div><div class="n">${L.bench_count}<small>개</small></div></div>
          <div class="metric"><div class="k">식재 면적</div><div class="n">${L.planting_m2}<small>㎡</small></div></div>
        </div>
      </article>
      <section class="card votes">
        <h2 style="font-size:18px">${mine ? `내 선택: ${mine.label}` : '어느 안이 좋으세요?'}</h2>
        <label for="c" class="field small muted" style="display:block;margin:10px 0 4px">한 줄 의견 (선택)</label>
        <input id="c" autocomplete="off" maxlength="80" placeholder="예: 그늘이 더 중요해요" class="vote-input">
        <div class="vote-btns">${VOTES.filter((o) => o.k !== 'B' || P.plans.length > 1).map((o) => `<button class="btn ${P.mine === o.k ? 'primary' : ''}" data-k="${o.k}" ${sending ? 'disabled' : ''}>${o.label}</button>`).join('')}</div>
        ${msg ? `<p class="small" style="margin:10px 0 0;color:var(--accent-text)">${esc(msg)}</p>` : ''}
        <table class="vote-table" style="margin-top:14px"><tbody>
          ${VOTES.map((o) => `<tr><th scope="row">${o.label}</th><td class="bar-cell"><span class="bar"><i style="width:${pct(P.counts[o.k])}%"></i></span><b>${P.counts[o.k]}</b><span class="muted">${pct(P.counts[o.k])}%</span></td></tr>`).join('')}
        </tbody></table>
        <p class="small muted" style="margin:10px 0 0">지금까지 ${P.n}명 · 참고용 선호 조사이며 법정 의결이 아님</p>
      </section>`;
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
    const b = ev.target.closest('[data-k]');
    if (!b || sending) return;
    const comment = (document.getElementById('c')?.value || '').trim().slice(0, 80);
    sending = true; render();
    try {
      P = { ...P, ...(await call(`api/polls/${pid}/vote`, { k: b.dataset.k, voter, comment })) };
      P.mine = b.dataset.k; msg = '투표가 반영됐어요. 다시 누르면 바뀜.';
    } catch { msg = '전송하지 못했어요. 잠시 후 다시 눌러 주세요.'; }
    sending = false; render();
  });

  if (!pid) { $m.innerHTML = '<div class="card"><h2>투표방 번호가 없어요</h2><p class="muted">QR을 다시 찍어 주세요.</p></div>'; return; }
  refresh();
  setInterval(() => { if (document.visibilityState === 'visible' && P) refresh(); }, 6000);
})();
