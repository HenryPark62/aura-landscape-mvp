// 주민 계획안 비교: 같은 가상 노후 단지에서 계획 생성기(plan.js)가 방향만 바꿔 만든 안 3개를 나란히 비교
//   - 세 안 모두 같은 법령 제약(조경면적·식재·소방·무장애 등)을 지킴. 다른 것은 프로그램 구성(놀이·휴게·텃밭·나무 무리)
//   - 판정·수치는 모두 코드 계산 (law.js · cad.js · plan.js). 이 화면은 보여 주고 고르게만 함
//   - 3D 버튼은 도면 화면(../#old-plan, #old-plan-play, #old-plan-green)에서 같은 안을 엶
//   - 고른 안·의견은 이 기기에만 저장 (aura-plan-voice-v1)
import './cad.js';
import './law.js';
import * as P from './plan.js';
import * as SL from './site-layout.js';
import * as Z from './zones.js';

const C = window.AuraCad, L = window.AuraLaw;
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'aura-plan-voice-v1';
const HOUSEHOLDS = 504;
const DIR = 'sample/old/before', NAMES = ['BASE', 'L-01 식재현황도', 'L-02 시설물현황도'];
// 도면 화면 'old-plan' 예시와 같은 바깥 도로 (field.js OLD_WALK.mapRoads와 같게 유지: 같은 출입구 → 같은 계획)
const ANCHORS = { exampleWalk: true, oldEntries: true, mapRoads: [
  { pts: [[-150, -12], [-8, -12]], width: 20, lanes: 4, edge: [10, 10], walk: [3, 3] },
  { pts: [[-8, -12], [380, -12]], width: 20, lanes: 4, edge: [10, 10], walk: [3, 3] },
  { pts: [[-8, -12], [-8, 178]], width: 12, lanes: 2, edge: [6, 6], walk: [3, 3] },
  { pts: [[-8, 178], [-8, 330]], width: 12, lanes: 2, edge: [6, 6], walk: [3, 3] },
  { pts: [[-8, 178], [380, 178]], width: 12, lanes: 2, edge: [6, 6], walk: [3, 3] },
] };
const PLANS = [
  { key: 'A', focus: 'balance', set: 'old-plan' },
  { key: 'B', focus: 'play', set: 'old-plan-play' },
  { key: 'C', focus: 'green', set: 'old-plan-green' },
];
// 생활 방식 → 맞는 안 (추천 표시만, 판정과 무관)
const LIFE = [
  ['play', '아이 키우는 집이 많아요'],
  ['green', '조용히 쉬고 걷는 게 좋아요'],
  ['balance', '두루 쓰는 게 좋아요'],
];

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch { return {}; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } };

// ---------------------------------------------------------------- 계획 만들기
async function loadBase() {
  const files = await Promise.all(NAMES.map(async (name) => {
    const res = await fetch(`${DIR}/${encodeURIComponent(name)}.dxf`);
    if (!res.ok) throw Error(`${name} 도면을 받지 못함 (${res.status})`);
    return { name, input: new Uint8Array(await res.arrayBuffer()) };
  }));
  return C.loadSet(files, { layerMap: {} }).model;
}
function generate(baseModel, focus) {
  const base = C.applyChanges(baseModel, []);
  const { zones } = SL.buildLayout(base, ANCHORS, { kind: 'apt', autoGate: false, fireZones: false });
  const entrances = zones.entrances.filter((e) => e.edge).map((e) => ({ at: e.edge.at, n: e.edge.n }));
  const g = P.generate(base, { Zones: Z, entrances, households: HOUSEHOLDS, name: 'plan', focus });   // 도면 화면과 같은 이름 → 같은 계획
  const m = C.applyChanges(g.model, []);
  const ev = L.evaluate(m, { households: HOUSEHOLDS });
  return { g, m, bad: ev.items.filter((i) => i.ok === false), conflicts: C.conflicts(m).length };
}
const areaOfPts = (pts) => { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(s) / 2; };
const centerOf = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
function figures(r) {
  const { g } = r, M = g.plan.metrics, yards = g.plan.yards;
  const of = (k) => yards.filter((y) => y.kind === k);
  const plays = of('play'), playC = plays.map((y) => centerOf(y.pts));
  const doors = g.plan.doors || [];
  const toPlay = playC.length && doors.length ? doors.reduce((s, d) => s + Math.min(...playC.map((c) => Math.hypot(c[0] - d[0], c[1] - d[1]))), 0) / doors.length : null;
  return {
    plantingRatio: M.plantingRatio, trees: M.trees, evergreen: M.evergreenRatio,
    plays: plays.length, playArea: Math.round(plays.reduce((s, y) => s + areaOfPts(y.pts), 0)),
    canopy: of('canopy').length, rest: of('rest').length, kitchen: of('kitchen').length, fitness: of('fitness').length,
    toPlay: toPlay == null ? null : Math.round(toPlay),
  };
}
// 비교 표 행: [키, 이름, 단위, 클수록 좋음?]
const ROWS = [
  ['plays', '어린이놀이터', '곳', true], ['playArea', '놀이 바닥', '㎡', true], ['toPlay', '현관에서 가장 가까운 놀이터 (평균, 직선)', 'm', false],
  ['canopy', '보호자 쉼터', '곳', true], ['rest', '휴게정원', '곳', true], ['kitchen', '텃밭', '곳', true],
  ['trees', '교목', '주', true], ['evergreen', '상록 교목 비율', '%', true], ['plantingRatio', '조경면적 비율', '%', true],
];
function gains(f, base) {
  const out = [];
  for (const [k, name, unit, more] of ROWS) {
    if (k === 'plantingRatio' || f[k] == null || base[k] == null) continue;
    const d = Math.round((f[k] - base[k]) * 10) / 10; if (!d) continue;
    out.push({ good: (d > 0) === more, text: `${name} ${d > 0 ? '+' : ''}${d}${unit}` });
  }
  return out;
}

// ---------------------------------------------------------------- 배치도 (위에서 본 그림, 역할별 색)
const PAVE = { trunk: '#D8D1C2', access: '#DDD6C8', link: '#E2DCD0', road: '#A3A3A5', ramp: '#8E8E91', stalls: '#B4B4B6', plaza: '#EADFC6', play: '#5CB8AE', fitness: '#A6D4A2', rest: '#D9CFBF', kitchen: '#D7C39A', canopy: '#E6D9C2', trail: '#E0CB9E', ring: '#E7E1D6', entry: '#E7E1D6', cross: '#EADDCD', 'yard-link': '#EADDCD', 'gate-link': '#EADDCD', apron: '#ECE6DA' };
const YARD_NAME = { plaza: '광장', play: '놀이터', canopy: '쉼터', rest: '휴게정원', kitchen: '텃밭', fitness: '운동' };
function planPicture(r, label) {
  const { m, g } = r, bd = m.boundary;
  const xs = bd.map((p) => p[0]), ys = bd.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 3;
  const W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad, X = (x) => (x - x0 + pad).toFixed(1), Y = (y) => (y1 - y + pad).toFixed(1);
  const pts = (ps) => ps.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
  let s = `<svg class="pp-plan" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" role="img" aria-label="${esc(label)}"><rect width="${W}" height="${H}" fill="#F3F1EA"/>`;
  s += `<polygon points="${pts(bd)}" fill="#CFE3BD"/>`;
  for (const a of m.areas) if (a.cls === 'lawn') s += `<polygon points="${pts(a.pts)}" fill="#DCEDC4"/>`;
  for (const a of m.areas) if (a.cls === 'paving') s += `<polygon points="${pts(a.pts)}" fill="${PAVE[a.role] || '#E4DED2'}"/>`;
  for (const a of m.areas) if (a.cls === 'shrubmass') s += `<polygon points="${pts(a.pts)}" fill="#86B56C"/>`;
  for (const a of m.areas) if (a.cls === 'building') s += `<polygon points="${pts(a.pts)}" fill="${/커뮤니티/.test(a.name || '') ? '#C98A5A' : '#8F8F8C'}" stroke="#6E6E6A" stroke-width=".4"/>`;
  for (const o of m.objects) if (!o.deleted && o.cat === 'tree') s += `<circle cx="${X(o.x)}" cy="${Y(o.y)}" r="${(o.r || 1.5).toFixed(1)}" fill="${o.evergreen ? '#2F6B45' : '#4E9A48'}" fill-opacity=".62"/>`;
  for (const o of m.objects) if (!o.deleted && o.cat === 'facility' && o.w && o.d && o.type !== 'firezone') s += `<rect x="${(+X(o.x) - o.w / 2).toFixed(1)}" y="${(+Y(o.y) - o.d / 2).toFixed(1)}" width="${o.w}" height="${o.d}" fill="#6B5A48" fill-opacity=".75"/>`;
  s += `<polygon points="${pts(bd)}" fill="none" stroke="#1F2A22" stroke-width="1"/>`;
  for (const y of g.plan.yards) { const n = YARD_NAME[y.kind]; if (!n) continue; const [cx, cy] = centerOf(y.pts);
    s += `<text x="${X(cx)}" y="${(+Y(cy) + 2.4).toFixed(1)}" text-anchor="middle" font-size="7" font-weight="700" fill="#1F2A22" stroke="#fff" stroke-width="2" paint-order="stroke">${n}</text>`; }
  return s + '</svg>';
}

// ---------------------------------------------------------------- 화면
const LEGEND = [['#5CB8AE', '놀이터'], ['#EADFC6', '광장'], ['#D9CFBF', '휴게정원·쉼터'], ['#D7C39A', '텃밭'], ['#A6D4A2', '운동'], ['#E0CB9E', '산책로'], ['#C98A5A', '커뮤니티센터'], ['#4E9A48', '나무']];
function render(app, results, st) {
  const base = results[0].f, rec = st.life || null;
  const cards = results.map((r) => {
    const F = P.FOCUS[r.focus], chosen = st.choice === r.key, gs = r.key === 'A' ? [] : gains(r.f, base);
    const legal = !r.bad.length && !r.conflicts;
    return `<article class="card plan pp-card${chosen ? ' chosen' : ''}${rec === r.focus ? ' rec' : ''}" data-key="${r.key}">
      <div class="plan-head"><span class="key">${r.key}</span><h3>${esc(F.label)}</h3>
        <span class="status ${legal ? 'good' : 'warn'}">${legal ? '법령 기준 모두 충족' : `기준 미달 ${r.bad.length}건 · 충돌 ${r.conflicts}건`}</span></div>
      <p class="plan-note">${esc(F.note)}${rec === r.focus ? ' · <b>고른 생활 방식에 맞는 안</b>' : ''}</p>
      ${planPicture(r, `${r.key}안 ${F.label} 배치도`)}
      <ul class="pp-gains">${r.key === 'A' ? '<li class="base">비교 기준</li>' : gs.length ? gs.map((x) => `<li class="${x.good ? 'up' : 'down'}">${esc(x.text)}</li>`).join('') : '<li class="base">균형안과 같음</li>'}</ul>
      <div class="plan-actions">
        <button class="btn ${chosen ? '' : 'primary'}" data-choose="${r.key}" ${chosen ? 'disabled' : ''}>${chosen ? '선택됨' : `${r.key}안 선택`}</button>
        <a class="btn" href="../#${r.set}">3D로 보기</a>
      </div>
    </article>`;
  }).join('');
  const cell = (r, k, unit) => (r.f[k] == null ? '—' : `<b>${r.f[k].toLocaleString('ko-KR')}</b>${unit}`);
  app.innerHTML = `
  <div class="page-title ok"><div>
    <h1>우리 단지 조경, 어떤 안이 좋을까요?</h1>
    <p>같은 단지(가상 노후 단지, ${HOUSEHOLDS}세대)를 신축 기준으로 다시 짠 안 3개입니다. 동 배치·지하주차장·소방 통로는 같고, 놀이·휴게·텃밭·나무 구성만 다릅니다.</p>
    <p class="small muted">세 안 모두 조경면적·식재 수량·소방차 전용구역·무장애 동선 같은 법령 기준을 코드로 판정했습니다. 수치는 계산값 그대로입니다.</p>
  </div></div>
  <section class="card pp-life"><h2>우리 동네는 어떤가요?</h2>
    <div class="pp-chips" role="group" aria-label="생활 방식">${LIFE.map(([k, t]) => `<button class="chip" data-life="${k}" aria-pressed="${rec === k}">${t}</button>`).join('')}</div>
    <p class="small muted">고르면 맞는 안에 표시만 합니다. 어느 안을 고를지는 주민이 정합니다.</p></section>
  <div class="plans pp-plans">${cards}</div>
  <div class="legend inline">${LEGEND.map(([c, t]) => `<span><i class="sw" style="background:${c}"></i>${t}</span>`).join('')}</div>
  <section class="card"><h2>한눈에 비교</h2>
    <table class="tab-compare pp-table"><thead><tr><th></th>${results.map((r) => `<th>${r.key}안 · ${esc(P.FOCUS[r.focus].label)}</th>`).join('')}</tr></thead><tbody>
      ${ROWS.map(([k, name, unit]) => `<tr><th scope="row">${name}</th>${results.map((r) => `<td>${cell(r, k, unit)}</td>`).join('')}</tr>`).join('')}
      <tr><th scope="row">법령 기준 미달 · 도면 충돌</th>${results.map((r) => `<td><b>${r.bad.length}</b>건 · <b>${r.conflicts}</b>건</td>`).join('')}</tr>
    </tbody></table>
    <p class="small muted">놀이터 거리는 공동현관 18곳에서 가장 가까운 놀이터 가운데까지의 직선거리 평균입니다.</p></section>
  <form class="card pp-voice" id="pp-voice"><h2>의견 남기기</h2>
    <p>${st.choice ? `고른 안: <b>${st.choice}안 · ${esc(P.FOCUS[PLANS.find((p) => p.key === st.choice).focus].label)}</b>` : '위에서 안을 하나 고른 뒤 의견을 남겨 주세요.'}</p>
    <label>의견 <textarea name="opinion" rows="3" maxlength="2000" placeholder="좋은 점, 바꾸고 싶은 점">${esc(st.comment)}</textarea></label>
    <button class="btn primary" type="submit">이 기기에 의견 저장</button>
    <p id="pp-status" class="small" role="status">${st.at ? `${esc(st.at)} 저장됨` : ''}</p>
  </form>`;
}

export async function open() {
  const app = document.getElementById('app');
  for (const el of document.querySelectorAll('#steps, #compactStep, #tabbar, .roles-wrap')) el.remove();
  document.title = '같은공간 · 계획안 비교';
  app.innerHTML = '<section class="card"><h1>계획안 만드는 중…</h1><p class="muted">같은 단지에서 방향이 다른 안 3개를 계산하고 있습니다.</p></section>';
  let results;
  try {
    const baseModel = await loadBase();
    results = [];
    for (const p of PLANS) {
      await new Promise((r) => setTimeout(r, 0));   // 안 하나씩 계산하는 사이에 화면이 멈추지 않게
      const r = generate(baseModel, p.focus); results.push({ ...p, ...r, f: figures(r) });
    }
  } catch (e) {
    app.innerHTML = `<section class="card"><h1>계획안을 만들지 못함</h1><p>${esc(e.message)}</p><a class="btn" href="../">도면 화면</a></section>`;
    return;
  }
  const st = read();
  const draw = () => render(app, results, st);
  app.addEventListener('click', (ev) => {
    const life = ev.target.closest('[data-life]'), pick = ev.target.closest('[data-choose]');
    if (life) { st.life = st.life === life.dataset.life ? null : life.dataset.life; write(st); draw(); }
    if (pick) { st.choice = pick.dataset.choose; write(st); draw(); }
  });
  app.addEventListener('submit', (ev) => {
    if (ev.target.id !== 'pp-voice') return;
    ev.preventDefault();
    const comment = new FormData(ev.target).get('opinion').trim(), status = document.getElementById('pp-status');
    if (!st.choice && !comment) { status.textContent = '안을 고르거나 의견을 입력해 주세요.'; return; }
    st.comment = comment; st.at = new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    status.textContent = write(st) ? `${st.at} 저장됨` : '이 기기에 저장하지 못했습니다.';
  });
  draw();
  window.__plans = results.map((r) => ({ key: r.key, focus: r.focus, f: r.f, bad: r.bad.map((i) => i.id), conflicts: r.conflicts }));   // 확인용
}
