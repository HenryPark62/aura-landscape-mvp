// 현장 도면 검토 탭. 계산은 버튼을 눌렀을 때 전용 Worker에서 실행한다.
(function () {
  'use strict';
  const workerUrl = new URL('./review-worker.js', document.currentScript.src);
  const periods = { spring: '3월 21일 · 일출~일몰', summer: '6월 21일 · 10~16시', winter: '12월 21일 · 9~15시' };
  const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v) => Math.round(v * 100) + '%';
  let drawing, anchors, editKey, kind, worker, result, failure, season = 'summer';
  let enabled = false, pending = null, settle = null;

  function sync(base, siteAnchors, siteKind, changes) {
    const key = JSON.stringify(changes.map(({ op, id, type, x, y, pts }) => [op, id, type, x, y, pts]));   // pts: 현장 도로
    if (base === drawing && siteAnchors === anchors && kind === siteKind && key === editKey) return;
    if (worker) worker.terminate();
    if (settle) settle(false);
    pending = settle = null;
    if (base !== drawing) enabled = false;
    drawing = base; anchors = siteAnchors; kind = siteKind; editKey = key;
    worker = null; result = null; failure = '';
  }

  function run(model) {
    pending = new Promise((resolve) => { settle = resolve; });
    try {
      const job = new Worker(workerUrl, { type: 'module' });
      worker = job; failure = '';
      const finish = (data, err) => {
        if (worker !== job) return;
        job.terminate(); worker = null; result = data; failure = err;
        settle(true); pending = settle = null; draw(model);
        document.dispatchEvent(new CustomEvent('aura-review-done'));   // 검토 탭 '동선·일조' 카드 갱신용
      };
      job.onmessage = (e) => finish(e.data, '');
      job.onerror = () => finish(null, '분석 모듈을 열지 못했습니다. 연결 상태를 확인하고 다시 계산해 주세요.');
      const cad = window.AuraCad;
      job.postMessage({ model, anchors, kind, surfaces: cad.reviewSurfaces(model), types: cad.TYPES });
    } catch {
      if (worker) worker.terminate();
      worker = null; failure = '이 브라우저에서 분석을 시작하지 못했습니다.';
      settle(true); pending = settle = null;
    }
    draw(model);
  }

  const walkLimits = '유효폭 1.2m 이상과 모형의 계단을 반영합니다. 주접근로 단차가 2cm 이하인지, 연석·포장 상태는 어떤지 현장에서 확인해야 합니다.';
  function accessSummary(w) {
    const m = w.metrics, count = `${m.bf}/${m.doors}곳 연결`;
    if (!w.hasTerrain) return `지형 미입력, 평지 가정 · 폭·계단으로 ${count} · 경사 미확인`;
    if (m.slopeRef) return `폭·계단으로 ${count} · 지형이 착공 전 수치지형이라 경사는 참고 (1/18 반영 시 ${m.bfSlope}곳 · 현장 확인)`;
    return `지형 모형에서 기울기 1/18 이하 ${count}${m.bfRelaxed ? ` · 1/12 완화 후보 ${m.bfRelaxed}곳` : ''}`;
  }

  function walkText(w) {
    if (w.note) return w.note;
    const m = w.metrics;
    return `${w.example ? '예시 도면의 가상 보도·출입구. ' : ''}추정 공동현관 ${m.doors}곳 중 외부 보도까지 연결 ${m.reached}곳. ${accessSummary(w)}. 보행 출입구 ${m.gates}곳${w.estimatedGate ? ' (위치 추정)' : ''}.`;
  }

  function doorName(door) {
    const building = /^\d+$/.test(door.building) ? door.building + '동' : door.building;
    return [building, `현관 ${door.id + 1}`].filter(Boolean).join(' · ');
  }

  function walkOverlay(w, accessible, selected) {
    if (!w.doors?.length) return '';
    const door = w.doors.find(d => d.id === selected);
    const connected = accessible ? w.metrics?.bf : w.metrics?.reached;
    const picker = `<label for="walk-entrance">경로 보기</label><select id="walk-entrance"><option value="">전체 현관</option>
      ${w.doors.map(d => `<option value="${d.id}" ${d === door ? 'selected' : ''}>${escape(doorName(d))}${accessible && d.bfRelaxed ? ' · 1/12 완화 후보' : ''}</option>`).join('')}</select>`;
    const legend = w.note ? '' : `<ul class="f-walk-key" aria-label="동선 범례">
      <li><i class="f-walk-arrow ${accessible ? 'accessible' : ''}">›</i>이동 방향</li>
      <li><i class="f-walk-ring"></i>외부 보도 연결점</li>
      ${connected < w.doors.length ? `<li><i class="f-walk-dot"></i>${accessible && w.hasTerrain ? '1/18 경로 미연결 현관' : '미연결 현관'}</li>` : ''}
      </ul>`;
    const conditions = accessible && !w.note ? `<p class="small muted">${walkLimits}</p>` : '';
    if (!door) return `<div class="f-walk-controls">${picker}</div>${legend}${conditions}`;
    const distance = accessible ? door.bfDistance : door.distance;
    const detail = w.note ? '위치 추정' : distance == null ? (accessible && w.hasTerrain ? '1/18 경로 미연결' : '미연결') : `외부 보도까지 ${distance}m`;
    const reasons = (w.issues || []).filter(i => i.door === door.id && (accessible || !['door-steps','door-not-bf','door-bf-relaxed'].includes(i.rule)));
    return `<div class="f-walk-controls">${picker}</div>${legend}
      <div class="f-walk-result" aria-live="polite">
        <span>${escape(doorName(door))}</span><strong>${detail}</strong>
        ${!accessible && door.prd != null ? `<span>출입구 우회율 ${door.prd}배</span>` : ''}
      </div>${reasons.length ? `<ul class="f-walk-issues">${reasons.map(i => `<li>${escape(i.msg)}</li>`).join('')}</ul>` : ''}${conditions}`;
  }

  function walkHtml(w) {
    let html = `<h4>공동현관 보행 경로</h4><p>${escape(walkText(w))}</p>`;
    if (w.note) return html;
    const rows = w.doors.map((d) => {
      const name = doorName(d);
      const reason = w.issues.filter((i) => i.door === d.id).map((i) => i.msg).join(' · ');
      return `<li><b>${escape(name)}</b> ${d.reach ? `외부 보도까지 ${d.distance}m` : '경로 미연결'}${d.prd != null ? ` · 출입구 우회율 ${d.prd}배` : ''}${reason ? `<br>${escape(reason)}` : ''}</li>`;
    });
    html += `<details><summary>현관별 거리와 경로 확인</summary><ul>${rows.join('')}</ul>
      <p class="small muted">현관 위치는 동 평면에서 추정합니다. 우회율은 출입구까지 걸은 거리를 직선거리로 나눈 값입니다.</p></details>
      <p class="small muted">${walkLimits} 1/12는 지형상 1/18 이하로 설치하기 곤란할 때 적용할 수 있습니다. <a href="https://law.go.kr/flDownload.do?flSeq=135226913#page=1" target="_blank" rel="noopener noreferrer">접근로 기준</a></p>`;
    if (w.detour != null) html += `<p>단지 밖 보도끼리의 최대 우회거리 ${w.detour}m${w.unlinked ? ` · 연결되지 않은 비교 구간 ${w.unlinked}쌍` : ''}</p>`;
    return html;
  }

  function sunText(s, key) {
    if (!s.count) return '건물을 제외한 대지에 계산할 지면 격자가 없습니다.';
    const p = s.periods[key];
    if (key === 'spring') return `환산 일조 2시간 이상인 지면 ${pct(p.twoHourShare)}`;
    if (key === 'summer') return `6시간 동안 평균 그늘 비율 ${pct(1 - p.mean / p.daylight)}`;
    return `6시간 동안 지면 평균 환산 일조 ${p.mean.toFixed(1)}시간`;
  }

  function assumptions(s) {
    return `서울(북위 37.57°, 동경 127°), 도면 위쪽을 북쪽으로 두고 15분 간격으로 계산. 지면 지도는 평지 투영이며, 외벽·옥상·에셋 표본은 입력된 지형 높이를 반영. 건물 ${s.buildings}동(기본 층수 적용 ${s.assumed}동), 교목 ${s.trees}그루, 차양 ${s.roofs}개. 수관 투과율은 여름과 상록수 3%, 봄·겨울 낙엽수 50%로 가정. 차양은 시설 바닥 크기의 불투명 지붕으로 가정. 구름, 발코니·창틀, 도면 밖 건물, 지형 자체의 그림자는 제외.`;
  }

  function facilityValue(a, key, daylight) {
    const mean = a.means[key];
    if (mean == null) return '지면 표본 없음';
    return (key === 'summer' ? pct(1 - mean / daylight) : mean.toFixed(1) + '시간') + (a.centerOnly ? ' (중심 한 칸)' : '');
  }

  function sunHtml(s) {
    const p = s.periods[season];
    return `<h4>계절별 일조·그늘</h4><div class="f-sun-period" role="group" aria-label="일조 기준일">
      ${Object.entries(periods).map(([k, label]) => `<button class="btn sm" data-season="${k}" aria-pressed="${k === season}">${label}</button>`).join('')}</div>
      <p aria-live="polite"><b>${sunText(s, season)}</b></p>
      ${s.receivers.buildings.length ? `<h4>동별 외벽·옥상 일조</h4><p class="small">외벽·옥상 표본 평균입니다. 세대 창에는 창 위치와 형상, 실내 채광에는 실내 평면과 유리 정보가 필요합니다.</p><table class="f-checks"><thead><tr><th>건물</th><th>외벽 평균</th><th>옥상 평균</th></tr></thead><tbody>${s.receivers.buildings.map(b=>`<tr><th>${escape(b.name)}</th><td>${duration(b.summary[season].mean)}</td><td>${duration(b.summary[season].roof)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${s.count ? `<canvas class="f-sun-map" width="${s.grid.nx}" height="${s.grid.ny}" aria-label="${periods[season]} 지면 환산 일조 지도" role="img"></canvas>
      <p class="small">북쪽 ↑ · 남색 0시간 → 노랑 ${p.daylight}시간 · 회색 건물</p>` : ''}
      ${s.amenities.length ? `<details><summary>놀이·휴게시설별 ${season === 'summer' ? '평균 그늘 비율' : '평균 환산 일조'} · ${s.amenities.length}곳</summary>
        <table class="f-checks"><thead><tr><th>시설</th><th>시설 바닥 평균</th></tr></thead><tbody>
        ${s.amenities.map((a) => `<tr><th><button class="link" data-selid="${escape(a.id)}">${escape(a.id)} ${escape(a.label)}</button></th><td>${facilityValue(a, season, p.daylight)}</td></tr>`).join('')}</tbody></table></details>` : ''}
      <details><summary>계산 조건</summary><p class="small">${assumptions(s)} 격자 한 변 ${s.grid.cell}m, 지면 ${s.count.toLocaleString('ko-KR')}칸${drawing?.boundaryGuessed ? ', 대지 경계 추정' : ''}.</p></details>`;
  }

  function paint(canvas, s) {
    const ctx = canvas.getContext('2d'), { nx, ny } = s.grid;
    const img = ctx.createImageData(nx, ny), p = s.periods[season];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, idx = ((ny - j - 1) * nx + i) * 4;
      if (!s.mask[k]) continue;
      const f = p.daylight ? p.hours[k] / p.daylight : 0;
      const rgb = s.mask[k] === 2 ? [103, 105, 106] : [36 + f * 212, 60 + f * 156, 115 - f * 35];
      img.data.set([...rgb, 255], idx);
    }
    ctx.putImageData(img, 0, 0);
  }

  function draw(model) {
    const el = document.getElementById('site-analysis');
    if (!el) return;
    if (enabled && !result && !worker && !failure) { run(model); return; }
    const button = '<button class="btn sm" data-analyze>현재 배치 분석</button>';
    el.innerHTML = (result ? walkHtml(result.walk)   // 제목은 바깥 검토 구획('동선·일조')이 붙임
      + (result.solar ? sunHtml(result.solar) : `<p>${escape(result.solarError)}</p>`)
      : worker ? '<p role="status">도면에서 경로와 계절별 그늘을 계산하고 있습니다…</p>'
      : (failure ? `<p role="alert">${escape(failure)}</p>` : '') + button);
    el.onclick = (e) => {
      const target = e.target.closest('button');
      if (!target) return;
      if (target.hasAttribute('data-analyze') && !worker) { enabled = true; run(model); }
      if (Object.hasOwn(periods, target.dataset.season)) {
        season = target.dataset.season; draw(model);
        el.querySelector(`[data-season="${season}"]`).focus();
      }
    };
    const canvas = el.querySelector('canvas');
    if (canvas) paint(canvas, result.solar);
  }

  const duration = (v) => v == null ? '—' : v.toFixed(2) + '시간';
  const directions = ['북','북동','동','남동','남','남서','서','북서'];
  function receiverHtml(s, season, target, floor) {
    const r = s.receivers, count = r.buildings.length;
    if (!count && !r.tops.length) return '';
    const options = (items, offset) => items.map((o,i) => {
      const value = i+offset;
      return `<option value="${value}" ${value===target?'selected':''}>${escape(o.name || [o.id,o.label].filter(Boolean).join(' ') || '상단 표본 '+(i+1))}</option>`;
    }).join('');
    const selector = `<label>일조 대상 <select id="solar-target"><optgroup label="건물">${options(r.buildings,0)}</optgroup><optgroup label="수목·시설 상단">${options(r.tops,count)}</optgroup></select></label>`;
    const b = r.buildings[target];
    if (!b) {
      const o=r.tops[target-count];
      return selector + (o ? ` <strong>상단 ${duration(r.periods[season][o.probe])}</strong> · 높이 ${o.h.toFixed(1)}m` : '');
    }
    const summary=b.summary[season], level=Math.min(b.floors,Math.max(1,floor));
    const values=summary.floors[level-1].flatMap((h,d)=>h==null ? [] : [`${directions[d]}향 ${duration(h)}`]);
    return selector + ` <label>층 <select id="solar-floor">${summary.floors.map((_,i)=>`<option value="${i+1}" ${level===i+1?'selected':''}>${i+1}층</option>`).join('')}</select></label>
      <p><strong>${escape(b.name)} ${level}층</strong> · ${values.join(' · ')}</p>
      <p class="small">외벽 전체 평균 ${duration(summary.mean)} · 옥상 평균 ${duration(summary.roof)}${b.assumed?' · 층수 추정':''}</p>
      <small>각 층 중간 높이의 외벽에서 약 6m 이하 간격으로 햇빛을 계산합니다. 같은 방위의 표본은 벽 길이로 가중합니다. 세대 창은 창 위치와 형상, 실내 채광은 실내 평면과 유리 정보가 필요합니다.</small>`;
  }
  function markdown() {
    if (!result) return failure ? ['## 보행·일조 분석', '', failure, ''] : [];
    const s = result.solar;
    return ['## 보행·일조 분석', '', '- ' + walkText(result.walk),
      ...(!result.walk.note ? ['- ' + walkLimits + ' 1/12는 지형상 1/18 이하로 설치하기 곤란할 때 적용할 수 있습니다.'] : []),
      ...(s ? Object.entries(periods).map(([key, name]) => `- ${name} · ${sunText(s, key)}`) : [`- ${result.solarError}`]),
      ...(s?.receivers.buildings.length ? ['', '### 건물 외벽 평균 환산 일조', '', '외벽 표본 평균입니다. 세대 창은 창 위치와 형상, 실내 채광은 실내 평면과 유리 정보가 필요합니다.', '', ...s.receivers.buildings.map(b => `- ${b.name} · ${Object.entries(periods).map(([k,date])=>date+' '+duration(b.summary[k].mean)).join(' / ')}`), ''] : []),
      ...(s ? ['- ' + assumptions(s) + ` 지면 ${s.count}칸, 격자 ${s.grid.cell}m.${drawing?.boundaryGuessed ? ' 대지 경계 추정.' : ''}`] : []),
      ...(s?.amenities.length ? ['', '### 놀이·휴게시설의 여름 그늘', '', ...s.amenities.map((a) => `- ${a.id} ${a.label} · ${facilityValue(a, 'summer', s.periods.summer.daylight)}`)] : []), ''];
  }
  function ready(model, request = false) {
    if (request) enabled = true;
    if (enabled && !result && !failure && !worker) run(model);
    return pending || Promise.resolve(true);
  }
  window.AuraSiteReview = { sync, draw, ready, markdown, receiverHtml, walkOverlay, accessSummary, get result() { return result; }, get failure() { return failure; } };
})();
