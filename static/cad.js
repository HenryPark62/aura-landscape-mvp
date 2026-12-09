/* 같은공간 · 도면 엔진 (브라우저와 Node에서 같이 씀)
 *
 * 1. DXF(ASCII, R12~R2018) 읽기 → 레이어 분류 → 조경 객체 모델 (단위 m)
 * 2. 현장 변경(이동·추가·삭제·장애물) 적용
 * 3. 충돌 탐지: 원 설계에 있던 충돌과 현장 변경으로 생긴 충돌을 나눠 표시
 * 4. 기준 검토: 조경면적, 식재 수량, 상록 비율, 보행 유효폭, 이격 거리
 * 5. 내보내기: 원본 DXF를 그대로 두고 바뀐 객체만 고친 수정 도면, 준공도면
 *
 * 수치는 모두 이 파일의 계산으로만 냄. 기준값은 GUIDE에 모아 둠 (근거와 확인 수준 같이 표시).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AuraCad = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------ 기준값
  const GUIDE = {
    landscapeRatio: { value: 0.15, label: '조경면적 비율', unit: '%', basis: '건축법 제42조·시행령 제27조, 지자체 건축조례 (대지·연면적 규모에 따라 다름)', level: '프로젝트별 확인' },
    treePerM2: { value: 0.2, label: '교목 수량', unit: '주/㎡', basis: '조경기준(국토교통부 고시) 식재수량: 조경면적 ㎡당 교목. 큰 나무는 규격에 따라 2·4·8주로 인정 (같은 고시 교목 산정 기준)', level: '원문 확인 필요' },
    shrubPerM2: { value: 1.0, label: '관목 수량', unit: '주/㎡', basis: '조경기준(국토교통부 고시) 식재수량: 조경면적 ㎡당 관목', level: '원문 확인 필요' },
    evergreenRatio: { value: 0.2, label: '상록 교목 비율', unit: '%', basis: '조경기준 수종 비율', level: '원문 확인 필요' },
    walkWidth: { value: 1.2, label: '보행 유효폭', unit: 'm', basis: '장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙 별표 1 (접근로 유효폭 1.2m 이상)', level: '법령 원문 확인' },
    buildingClear: { value: 2.0, label: '교목-건물 이격', unit: 'm', basis: '사내 설계 가이드 예시값', level: '사내 기준' },
    utilityClear: { value: 1.5, label: '교목-매설물 이격', unit: 'm', basis: '사내 시공 가이드 예시값 (매설물 보호)', level: '사내 기준' },
    treeSpacing: { value: 1.5, label: '교목 간격', unit: 'm', basis: '사내 설계 가이드 예시값', level: '사내 기준' },
    shrubDensity: { value: 3, label: '관목군 식재 밀도', unit: '주/㎡', basis: '관목군 면적으로 수량을 셀 때 쓰는 값', level: '도면 표기 우선' },
  };

  // ------------------------------------------------------------ 수목 규격 → 인정 수량
  // 규격 표기 "H4.0xR15" "H3.5xB12" "H2.5xW1.5": H 수고(m), B 흉고직경(cm), R 근원직경(cm), W 수관폭(m)
  function parseSpec(spec) {
    const out = {};
    String(spec || '').toUpperCase().replace(/×/g, 'X').split(/[X*\s]+/).forEach((t) => {
      const m = /^([HBRW])\s*([0-9]+(?:\.[0-9]+)?)/.exec(t.trim());
      if (m) out[m[1]] = parseFloat(m[2]);
    });
    return out;
  }
  // 규격 표기를 풀어 씀: "H4.0xR15" → "높이 4m · 밑동 지름 15cm" (설문: 도면 나무 높이 문항 정답률 49%)
  function specText(spec) {
    const p = parseSpec(spec), out = [];
    if (p.H) out.push(`높이 ${p.H}m`);
    if (p.R) out.push(`밑동 지름 ${p.R}cm`);
    if (p.B) out.push(`가슴높이 줄기 지름 ${p.B}cm`);
    if (p.W) out.push(`가지 폭 ${p.W}m`);
    return out.join(' · ');
  }
  // 조경기준 교목 산정: 낙엽 H4·B12(R15) → 2주, H5·B18(R20) → 4주, B25(R30) → 8주
  //                    상록 H4·W2 → 2주, H5·W3 → 4주, W5 → 8주. 규격 표기가 없으면 1주
  function creditOf(o) {
    if (o.cat !== 'tree' || !o.spec) return 1;
    const { H = 0, B = 0, R = 0, W = 0 } = parseSpec(o.spec);
    if (o.evergreen) {
      if (W >= 5) return 8;
      if (H >= 5 && W >= 3) return 4;
      if (H >= 4 && W >= 2) return 2;
      return 1;
    }
    if (B >= 25 || R >= 30) return 8;
    if (H >= 5 && (B >= 18 || R >= 20)) return 4;
    if (H >= 4 && (B >= 12 || R >= 15)) return 2;
    return 1;
  }

  // ------------------------------------------------------------ 객체 종류
  // ui: 현장 변경 팔레트 분류 (건물·나무·구조물·단지 조형물·장애물), kinds: 이 단지 종류에서 쓰는 항목
  const ALL = ['apt', 'mall', 'villa'];
  const TYPES = {
    tree: { cat: 'tree', ui: 'tree', label: '낙엽교목', r: 1.5, h: 5, kinds: ALL },
    conifer: { cat: 'tree', ui: 'tree', label: '상록교목', r: 1.2, h: 5, evergreen: true, kinds: ALL },
    shrub: { cat: 'shrub', ui: 'tree', label: '관목', r: 0.5, h: 1, kinds: ALL },
    community: { cat: 'facility', ui: 'building', label: '커뮤니티 센터', w: 8, d: 6, h: 4.2, kinds: ['apt'] },
    office: { cat: 'facility', ui: 'building', label: '관리동', w: 6, d: 4, h: 3.5, kinds: ['apt', 'mall'] },
    guard: { cat: 'facility', ui: 'building', label: '경비실', w: 2.5, d: 2.5, h: 3, kinds: ['apt'] },
    kiosk: { cat: 'facility', ui: 'building', label: '카페 키오스크', w: 2.4, d: 2.4, h: 3, kinds: ['mall'] },
    annex: { cat: 'facility', ui: 'building', label: '별채', w: 4, d: 4, h: 3.8, kinds: ['villa'] },
    shed: { cat: 'facility', ui: 'building', label: '창고', w: 2, d: 2, h: 2.6, kinds: ['villa'] },
    // 구조물: grp = 팔레트 안 묶음 (쉼터·휴게 / 놀이·운동 / 수경·정원 / 편의)
    shelter: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '파고라', w: 3, d: 3, h: 2.8, kinds: ALL },
    pavilion: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '정자', w: 3.6, d: 3.6, h: 4.2, kinds: ['apt', 'villa'] },
    canopy: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '그늘막', w: 4, d: 4, h: 3, kinds: ALL },
    bench: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '벤치', w: 1.8, d: 0.6, h: 0.5, kinds: ALL },
    seatwall: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '앉음벽', w: 3, d: 0.5, h: 0.45, kinds: ALL },
    picnic: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '피크닉 테이블', w: 2, d: 1.8, h: 0.8, kinds: ALL },
    parasol: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '파라솔 테이블', w: 2.4, d: 2.4, h: 2.5, kinds: ['mall', 'villa'] },
    swingbench: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '흔들 벤치', w: 2.2, d: 1.4, h: 2.1, kinds: ['apt', 'villa'] },
    play: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '놀이시설', w: 5, d: 4, h: 3, kinds: ['apt', 'villa'] },
    swing: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '그네', w: 3.4, d: 2, h: 2.4, kinds: ['apt', 'villa'] },
    slide: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '미끄럼틀', w: 3.6, d: 1.4, h: 2.2, kinds: ['apt', 'villa'] },
    seesaw: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '시소', w: 3, d: 0.8, h: 0.8, kinds: ['apt'] },
    fitness: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '운동기구', w: 2, d: 2, h: 2.2, kinds: ['apt'] },
    dogpark: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '반려견 놀이터', w: 6, d: 4.5, h: 1.2, kinds: ['apt'] },
    stage: { cat: 'facility', ui: 'structure', grp: '놀이·운동', label: '계단식 스탠드', w: 6, d: 3.6, h: 1.4, kinds: ['apt', 'mall'] },
    pool: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '반사 수조', w: 25.2, d: 7.2, h: 1.4, kinds: ['apt', 'mall'] },
    cafe: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '카페 파빌리온', w: 11.6, d: 8.8, h: 3.9, kinds: ['apt', 'mall'] },
    framebench: { cat: 'facility', ui: 'structure', grp: '쉼터·휴게', label: '강관 프레임 평상', w: 2.3, d: 2.3, h: 2.4, kinds: ALL },
    fountain: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '분수', w: 3, d: 3, h: 1.2, kinds: ['apt', 'mall'] },
    waterwall: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '벽천', w: 3, d: 1, h: 2.2, kinds: ['apt', 'mall'] },
    pond: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '연못', w: 4, d: 3, h: 0.3, kinds: ['apt', 'villa'] },
    garden: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '텃밭 상자', w: 2.1, d: 1.9, h: 0.55, kinds: ['apt', 'villa'] },
    planter: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '플랜터', w: 1.6, d: 1.6, h: 0.8, kinds: ALL },
    arch: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '아치 트렐리스', w: 2.2, d: 0.8, h: 2.7, kinds: ['apt', 'villa'] },
    deck: { cat: 'facility', ui: 'structure', grp: '수경·정원', label: '데크', w: 3, d: 2, h: 0.3, kinds: ['mall', 'villa'] },
    firezone: { cat: 'facility', ui: 'structure', grp: '편의', label: '소방차 전용구역', w: 6, d: 12, h: 0.02, kinds: ['apt'] },
    bike: { cat: 'facility', ui: 'structure', grp: '편의', label: '자전거 보관대', w: 5, d: 2, h: 2.3, kinds: ['apt', 'mall'] },
    recycle: { cat: 'facility', ui: 'structure', grp: '편의', label: '분리수거장', w: 4, d: 2, h: 2.4, kinds: ['apt'] },
    vent: { cat: 'facility', ui: 'structure', grp: '편의', label: '지하 급배기 박스', w: 2.8, d: 1.5, h: 1.2, kinds: ['apt', 'mall'] },
    drink: { cat: 'facility', ui: 'structure', grp: '편의', label: '음수대', w: 0.6, d: 0.6, h: 1, kinds: ['apt', 'mall'] },
    bbq: { cat: 'facility', ui: 'structure', grp: '편의', label: '바비큐 그릴', w: 1.2, d: 0.7, h: 1, kinds: ['villa'] },
    sculpture: { cat: 'facility', ui: 'art', label: '단지 조형물', w: 1.2, d: 1.2, h: 2.6, kinds: ALL },
    clock: { cat: 'facility', ui: 'art', label: '시계탑', w: 1, d: 1, h: 3.6, kinds: ['apt', 'mall'] },
    lamp: { cat: 'facility', ui: 'art', label: '보안등', w: 0.4, d: 0.4, h: 5, kinds: ALL },
    bollard: { cat: 'facility', ui: 'art', label: '볼라드', w: 0.2, d: 0.2, h: 0.9, kinds: ALL },
    // 출입·외곽: 실제 신축 단지 정문·외곽 로드뷰에서 본 형태 (KR-GTE·PRK·WAL 에셋)
    gate: { cat: 'facility', ui: 'structure', grp: '출입·외곽', label: '차량 문주', w: 31.1, d: 6.1, h: 7.6, kinds: ['apt'] },
    pedgate: { cat: 'facility', ui: 'structure', grp: '출입·외곽', label: '보행 문주', w: 4.7, d: 3.8, h: 4.4, kinds: ['apt'] },
    parking: { cat: 'facility', ui: 'structure', grp: '출입·외곽', label: '지하주차장 출입구', w: 14.3, d: 26.1, h: 5.1, kinds: ['apt', 'mall'] },
    parkwall: { cat: 'facility', ui: 'structure', grp: '출입·외곽', label: '지하주차장 출입구 (옹벽형)', w: 16.1, d: 7.6, h: 5.5, kinds: ['apt', 'mall'] },
    carbar: { cat: 'facility', ui: 'structure', grp: '출입·외곽', label: '차량 차단기', w: 4.0, d: 0.4, h: 1.8, kinds: ['apt', 'mall'] },
    barrier: { cat: 'facility', ui: 'structure', grp: '출입·외곽', label: '방음벽', w: 10.3, d: 0.5, h: 6.5, kinds: ['apt'] },
    facility: { cat: 'facility', ui: null, label: '시설물', w: 1.5, d: 1.5, h: 1.5, kinds: [] },
    manhole: { cat: 'obstacle', ui: 'obstacle', label: '맨홀', r: 0.45, kinds: ALL },
    utility: { cat: 'obstacle', ui: 'obstacle', label: '매설관', r: 0.3, kinds: ALL },
    rock: { cat: 'obstacle', ui: 'obstacle', label: '암반·지장물', r: 1.0, kinds: ALL },
  };
  const KINDS = [{ key: 'apt', label: '아파트 단지' }, { key: 'mall', label: '상가 단지' }, { key: 'villa', label: '별장·주택 정원' }];
  // 단지 종류 자동 판정 (도면에서): 동마다 용도를 보고 건물 바닥면적이 가장 큰 쪽을 단지 종류로
  //   아파트: 동 외곽선·공동주택 레이어, 층수 5층 이상(도면 'NNF'), 동 번호 글자('203동')
  //   상가: 상가·근린생활·판매 글자나 레이어 / 주택: 3층 이하 300㎡ 미만 독립 건물 / 근거가 없는 동은 세지 않음
  //   건물이 없거나 근거가 하나도 없으면 아파트(이 도구의 기본 대상)
  function detectKind(m) {
    const B = ((m && m.areas) || []).filter((a) => a.cls === 'building' && a.pts && a.pts.length >= 3);
    const sum = { apt: 0, mall: 0, villa: 0 }, n = { apt: 0, mall: 0, villa: 0 };
    for (const b of B) {
      const ar = Math.abs(b.pts.reduce((t, p, i) => { const q = b.pts[(i + 1) % b.pts.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
      const tx = ((m.texts) || []).filter((t) => inPoly([t.x, t.y], b.pts)).map((t) => String(t.s || '').trim());
      const lay = String(b.layer || '').replace(/^.*\$0\$/, ''), fl = b.floors || Math.max(0, ...tx.map((s) => (/^(\d{1,2})\s*F$/i.exec(s) || [])[1] || 0).map(Number));
      let k = null;
      if (/상가|근린|근생|판매|MALL|SHOP/i.test(lay) || tx.some((s) => /상가|근린생활|판매시설|점포/.test(s))) k = 'mall';
      else if (/동외곽|공동주택|APT/i.test(lay) || fl >= 5 || tx.some((s) => /^\d{2,4}\s*동$/.test(s))) k = 'apt';
      else if (fl > 0 && fl <= 3 && ar < 300) k = 'villa';
      if (k) { sum[k] += ar; n[k] += 1; }
    }
    const best = ['apt', 'mall', 'villa'].reduce((a, k) => (sum[k] > sum[a] ? k : a), 'apt');
    const label = KINDS.find((q) => q.key === best).label;
    const why = !B.length ? '도면에 건물이 없어 아파트 단지로 봄' : !(n.apt + n.mall + n.villa) ? '건물 용도 근거가 없어 아파트 단지로 봄'
      : `${[['apt', '아파트'], ['mall', '상가'], ['villa', '주택']].filter(([k]) => n[k]).map(([k, t]) => `${t} ${n[k]}동`).join(' · ')} → ${label}`;
    return { kind: best, label, why, counts: n };
  }
  const UI_CATS = [{ key: 'building', label: '건물' }, { key: 'tree', label: '나무' }, { key: 'structure', label: '구조물' }, { key: 'art', label: '단지 조형물' }, { key: 'obstacle', label: '현장 장애물' }];
  const PREFIX = { tree: 'T', shrub: 'U', facility: 'F', obstacle: 'O' };
  // 현장 도로 (고치기 탭 '도로'): 중심선 꺾은선 pts + 종류. 차로는 3D·구획에서 도로망(roads.js) 간선, 보행로는 포장면
  //   변경 기록 { op: 'road', id: 'D01', kind, pts: [[x, y]...], w } · 빼기는 { op: 'delete', id: 'D01' }
  const ROAD_KINDS = {
    car: { label: '단지 차로', w: 6, spec: { cls: 'complex', fwd: 1, bwd: 1, laneW: 3, sidewalk: [0, 0], markings: true } },
    fire: { label: '소방차 통로', w: 4, spec: { cls: 'complex', fwd: 1, bwd: 0, laneW: 4, sidewalk: [0, 0] } },
    walk: { label: '보행로', w: 3 },
  };
  const nrm = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dy / L, -dx / L]; };   // 진행 방향 오른쪽 법선
  const roadLen = (pts) => { let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return L; };
  function roadDist(pts, x, y) {   // 점 → 중심선 최단 거리
    let best = Infinity;
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2)) : 0;
      best = Math.min(best, Math.hypot(x - ax - vx * t, y - ay - vy * t));
    }
    return best;
  }
  // 도로 띠 위 0.5m 격자 표본 (면적·겹침 계산용)
  function roadSamples(r, step = 0.5) {
    const xs = r.pts.map((q) => q[0]), ys = r.pts.map((q) => q[1]), h = r.w / 2, out = [];
    for (let x = Math.min(...xs) - h + step / 2; x < Math.max(...xs) + h; x += step)
      for (let y = Math.min(...ys) - h + step / 2; y < Math.max(...ys) + h; y += step) if (roadDist(r.pts, x, y) <= h) out.push([x, y]);
    return out;
  }
  const roadCovers = (r, st) => { const q = st.pts; if (!q || q.length < 3) return false; const cx = q.reduce((s, p) => s + p[0], 0) / q.length, cy = q.reduce((s, p) => s + p[1], 0) / q.length; return roadDist(r.pts, cx, cy) <= r.w / 2 + 0.5; };
  // 도로가 덮은 식재지 면적 (㎡): 법령 조경면적·도면 식재 면적에서 뺌
  const lossCache = new WeakMap();
  function roadPlantingLoss(m) {
    const live = (m.roads || []).filter((r) => !r.deleted); if (!live.length) return { total: 0, natural: 0 };
    if (lossCache.has(m.roads)) return lossCache.get(m.roads);
    const planting = m.areas.filter((a) => a.cls === 'planting' && a.pts && a.pts.length >= 3), seen = new Set();
    let total = 0, natural = 0;
    for (const r of live) for (const p of roadSamples(r)) {
      const k = `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`; if (seen.has(k)) continue; seen.add(k);
      const a = planting.find((q) => inPoly(p, q.pts)); if (!a) continue;
      total += 0.25; if (/자연/.test(a.layer || '')) natural += 0.25;
    }
    const out = { total: Math.round(total * 10) / 10, natural: Math.round(natural * 10) / 10 };
    lossCache.set(m.roads, out); return out;
  }

  const BLOCK_RULES = [
    ['pedgate', /보행.*문주|쪽문|PED.*GATE/i],
    ['gate', /문주|GATE/i],
    ['parking', /지하.*주차.*(출입|입구)|주차.*(램프|경사로)|PARKING.?(RAMP|ENTR)/i],
    ['barrier', /방음벽|방음판|NOISE.?(WALL|BARRIER)/i],
    ['carbar', /차단기|차단봉|BARRIER.?GATE|BOOM/i],
    ['conifer', /소나무|해송|잣나무|주목|측백|향나무|전나무|구상|편백|PINE|CONIFER|상록/i],
    ['tree', /느티|벚|단풍|이팝|산수유|목련|은행|메타|자작|팽나무|층층|TREE|교목|수목/i],
    ['shrub', /관목|SHRUB|회양|철쭉|영산홍|사철|조릿대|화살|산철/i],
    ['pavilion', /정자|PAVILION/i],
    ['canopy', /그늘막|차양막|CANOPY|SHADE/i],
    ['shelter', /파고라|퍼걸러|PERGOLA|쉼터|SHELTER/i],
    ['swingbench', /흔들\s*(벤치|의자)|SWING.?BENCH/i],
    ['parasol', /파라솔|PARASOL/i],
    ['picnic', /피크닉|테이블|PICNIC|TABLE/i],
    ['seatwall', /앉음벽|SEAT.?WALL/i],
    ['bench', /벤치|BENCH|의자|SEAT/i],
    ['dogpark', /반려견|애견|DOG/i],
    ['swing', /그네|SWING/i],
    ['slide', /미끄럼|SLIDE/i],
    ['seesaw', /시소|SEESAW/i],
    ['stage', /무대|스탠드|STAGE|AMPHI/i],
    ['pool', /수경시설|반사|미러|수조|POOL/i],
    ['cafe', /카페|CAFE/i],
    ['framebench', /평상/i],
    ['waterwall', /벽천|WATER.?WALL/i],
    ['pond', /연못|POND/i],
    ['garden', /텃밭|KITCHEN.?GARDEN/i],
    ['planter', /플랜터|화분|PLANTER/i],
    ['arch', /아치|트렐리스|ARCH|TRELLIS/i],
    ['firezone', /소방.*전용|전용.*소방|FIRE.?LANE/i],
    ['bike', /자전거|BIKE|BICYC/i],
    ['recycle', /분리수거|재활용|쓰레기|RECYCL/i],
    ['vent', /급배기|환기구|배기탑|VENT/i],
    ['bollard', /볼라드|BOLLARD|차량진입/i],
    ['drink', /음수|DRINK/i],
    ['bbq', /바비큐|BBQ|GRILL/i],
    ['lamp', /조명|보안등|정원등|가로등|볼라드|LAMP|LIGHT/i],
    ['play', /놀이|PLAY/i],
    ['fitness', /운동|FITNESS/i],
    ['fountain', /분수|FOUNT|수경/i],
    ['sculpture', /조형|SCULP|상징/i],
    ['clock', /시계/i],
    ['deck', /데크|DECK/i],
    ['community', /커뮤니티|COMMUNITY|주민공동/i],
    ['guard', /경비/i],
    ['office', /관리동|관리사무/i],
    ['manhole', /맨홀|MANHOLE|MH\b|우수|오수|배수|집수/i],
    ['utility', /가스|GAS|배관|매설|전력|통신|UTIL|PIPE/i],
    ['rock', /암반|바위|ROCK/i],
  ];
  const LAYER_RULES = [
    // 표기용 레이어(수종명·규격·인출선·물량표·범례·도곽)는 3D에서 뺌
    ['text', /[_-](Name|Size|Tag|Line|Text|Txt|Dim)$|물량|범례|LEGEND|도곽|표제|TITLE|ANNO|치수|^DIM|Sector|^_?ns$|^_?MV$|Defpoints/i],
    ['other', /^pl[_-]|상세-bound/i],   // 필지·용도 구획선, 상세도 범위
    ['obstacle', /^U-|UTIL|맨홀|MANHOLE|매설|장애|OBST|지장물/i],
    ['boundary', /경계|구역계|BOUND|^SITE$|대지|PROP/i],
    ['building', /건물|건축|BLDG|BUILD|^A-|주동|동외곽|부대동/i],
    ['shrubmass', /관목군|생울|HEDGE|SHRUB|관목_Out/i],
    ['tree', /교목|TREE|수목/i],
    ['planting', /식재지|식재|PLANT|잔디|LAWN|화단|GREEN|녹지/i],
    ['paving', /포장|PAVE|보도|산책|PATH|WALK|광장|PLAZA/i],
    ['facility', /시설|FURN|놀이|PLAY|벤치|조명/i],
    ['text', /문자|TEXT/i],
  ];
  const LAYER_CLASSES = { boundary: '대지 경계', building: '건물', paving: '포장', planting: '식재지', shrubmass: '관목군', tree: '수목', facility: '시설물', obstacle: '매설물·장애물', text: '문자', other: '기타 (3D 제외)' };

  const fieldLayer = (type) => type === 'manhole' ? '현장-장애물' : `현장-객체-${type}`;
  const fieldType = (layer) => layer === '현장-장애물' ? 'manhole' : /^현장-객체-([a-z][a-z0-9]*)$/i.exec(layer)?.[1];
  const fieldClass = (type) => TYPES[type]?.cat === 'shrub' ? 'shrubmass' : TYPES[type]?.cat;
  const classifyLayer = (name) => { const cls = fieldClass(fieldType(name)); if (cls) return cls; for (const [k, re] of LAYER_RULES) if (re.test(name)) return k; return 'other'; };
  // 결합된 외부참조 이름 "xref-plan$0$놀이시설" → "놀이시설"
  const plainName = (n) => String(n || '').replace(/^.*\$0\$/, '');
  const blockType = (name, layerCls, layer = '') => {
    for (const [k, re] of BLOCK_RULES) if (re.test(plainName(name))) return k;
    if (layerCls === 'facility') for (const [k, re] of BLOCK_RULES) if (TYPES[k] && TYPES[k].cat === 'facility' && re.test(plainName(layer))) return k;
    if (layerCls === 'tree') return 'tree';
    if (layerCls === 'obstacle') return 'manhole';
    if (layerCls === 'facility') return 'facility';
    if (layerCls === 'shrubmass') return 'shrub';
    return null;
  };

  // ------------------------------------------------------------ 글자 인코딩
  function decode(input) {
    if (typeof input === 'string') return { text: input.replace(/^﻿/, ''), enc: 'utf-8' };  // 저장해 둔 글은 load(text, { enc })로 원래 인코딩 지정
    const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
    const head = new TextDecoder('latin1').decode(buf.subarray(0, Math.min(buf.length, 40000)));
    const ver = (head.match(/\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d+)/) || [])[1] || '';
    const cp = (head.match(/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/) || [])[1] || '';
    let enc = 'utf-8';
    if (!(ver && ver >= 'AC1021')) {
      let utf8 = true;
      try { new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { utf8 = false; }
      const ascii = !/[-ÿ]/.test(head) && buf.every((b) => b < 0x80);
      if (utf8 && !ascii) enc = 'utf-8';
      else if (/949|KOR|HANG/i.test(cp)) enc = 'euc-kr';
      else if (!utf8) enc = /1252/.test(cp) ? 'windows-1252' : 'euc-kr';
    }
    const text = new TextDecoder(enc).decode(buf).replace(/^﻿/, '');
    return { text, enc };
  }
  let CP949 = null;
  function encode(text, enc) {
    if (enc !== 'euc-kr') return new TextEncoder().encode(text);
    if (!CP949) {
      // 2바이트 코드마다 줄바꿈을 붙여 한 번에 풀고, 한 글자로 풀린 것만 역방향 표에 넣음
      CP949 = new Map();
      const bytes = [], keys = [];
      for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x41; b <= 0xfe; b++) {
        if ((b > 0x5a && b < 0x61) || (b > 0x7a && b < 0x81)) continue;
        bytes.push(a, b, 0x0a); keys.push([a, b]);
      }
      const parts = new TextDecoder('euc-kr').decode(new Uint8Array(bytes)).split('\n');
      keys.forEach((k, i) => { const ch = parts[i]; if (ch && ch.length === 1 && ch !== '�' && !CP949.has(ch)) CP949.set(ch, k); });
    }
    const out = [];
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (c < 0x80) out.push(c);
      else { const m = CP949.get(ch); if (m) out.push(m[0], m[1]); else out.push(0x3f); }
    }
    return new Uint8Array(out);
  }
  const unescapeText = (s) => s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

  // ------------------------------------------------------------ DXF 읽기
  function readDoc(input) {
    const { text, enc } = decode(input);
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const P = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const c = parseInt(lines[i].trim(), 10);
      if (Number.isNaN(c)) throw new Error(`DXF 형식이 아님 (${i + 1}번째 줄)`);
      P.push({ c, v: lines[i + 1], li: i });
    }
    const doc = { lines, P, enc, header: {}, layers: [], blocks: {}, entities: [], sections: {} };
    let sec = null;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.c === 0 && p.v.trim() === 'SECTION') { sec = P[i + 1].v.trim(); doc.sections[sec] = { start: i }; i++; continue; }
      if (p.c === 0 && p.v.trim() === 'ENDSEC') { if (sec) doc.sections[sec].end = i; sec = null; continue; }
      if (sec === 'HEADER' && p.c === 9) {
        const key = p.v.trim(), vals = {};
        let j = i + 1;
        for (; j < P.length && P[j].c !== 9 && P[j].c !== 0; j++) vals[P[j].c] = P[j].v.trim();
        doc.header[key] = { vals, idx: i };
        i = j - 1;
      }
    }
    // 레이어 표
    const T = doc.sections.TABLES;
    if (T) {
      let inLayer = false;
      for (let i = T.start; i < T.end; i++) {
        const p = P[i];
        if (p.c === 0 && p.v.trim() === 'TABLE') { inLayer = P[i + 1].c === 2 && P[i + 1].v.trim() === 'LAYER'; if (inLayer) doc.layerTable = { start: i }; continue; }
        if (inLayer && p.c === 0 && p.v.trim() === 'ENDTAB') { doc.layerTable.end = i; inLayer = false; continue; }
        if (inLayer && p.c === 0 && p.v.trim() === 'LAYER') {
          let j = i + 1, name = null;
          for (; j < P.length && P[j].c !== 0; j++) if (P[j].c === 2) name = unescapeText(P[j].v.trim());
          doc.layers.push({ name, start: i, end: j });
          i = j - 1;
        }
      }
    }
    // 블록: 이름 → 기준점·도형 범위
    const B = doc.sections.BLOCKS;
    if (B) {
      let cur = null;
      for (let i = B.start; i < B.end; i++) {
        const p = P[i];
        if (p.c !== 0) continue;
        const t = p.v.trim();
        if (t === 'BLOCK') {
          const e = readEntity(P, i);
          cur = { name: unescapeText(e.str(2) || ''), bx: e.num(10), by: e.num(20), ext: null, xref: (e.num(70) & 4) === 4, path: e.str(1) || '' };
          i = e.end - 1;
        } else if (t === 'ENDBLK') { if (cur) doc.blocks[cur.name] = cur; cur = null; }
        else if (cur) { const e = readEntity(P, i); extend(cur, e); i = e.end - 1; }
      }
    }
    const E = doc.sections.ENTITIES;
    if (E) {
      for (let i = E.start + 2; i < E.end; i++) {
        if (P[i].c !== 0) continue;
        const e = readEntity(P, i);
        doc.entities.push(e);
        i = e.end - 1;
      }
    }
    return doc;
  }
  // 엔티티 하나: POLYLINE·속성 있는 INSERT는 SEQEND까지
  function readEntity(P, i) {
    const type = P[i].v.trim();
    let j = i + 1;
    while (j < P.length && P[j].c !== 0) j++;
    const main = { start: i, end: j };
    const verts = [];
    let end = j;
    const complex = type === 'POLYLINE' || (type === 'INSERT' && P.slice(i, j).some((p) => p.c === 66 && p.v.trim() === '1'));
    if (complex) {
      let k = j;
      while (k < P.length && !(P[k].c === 0 && P[k].v.trim() === 'SEQEND')) {
        if (P[k].c === 0 && P[k].v.trim() === 'VERTEX') {
          let x = 0, y = 0, m = k + 1;
          for (; m < P.length && P[m].c !== 0; m++) { if (P[m].c === 10) x = +P[m].v; if (P[m].c === 20) y = +P[m].v; }
          verts.push([x, y]); k = m;
        } else k++;
      }
      k++;
      while (k < P.length && P[k].c !== 0) k++;
      end = k;
    }
    const codes = P.slice(i + 1, j);
    const first = (c) => { const p = codes.find((q) => q.c === c); return p ? p.v : null; };
    const e = {
      type, start: i, end, mainEnd: j, codes,
      str: (c) => { const v = first(c); return v == null ? null : v.trim(); },
      num: (c, d = 0) => { const v = first(c); return v == null ? d : +v; },
      all: (c) => codes.filter((q) => q.c === c).map((q) => +q.v),
    };
    e.layer = unescapeText(e.str(8) || '0');
    e.handle = e.str(5);
    if (type === 'LWPOLYLINE') {
      const xs = e.all(10), ys = e.all(20);
      e.pts = xs.map((x, k) => [x, ys[k]]);
      e.closed = (e.num(70) & 1) === 1;
    } else if (type === 'POLYLINE') { e.pts = verts; e.closed = (e.num(70) & 1) === 1; }
    else if (type === 'HATCH') {
      const loops = hatchLoops(codes);
      if (loops.length) { e.pts = loops.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a)); e.closed = true; e.hatch = true; }
    }
    return e;
  }
  // 해치 경계: 폴리선 경계(92 & 2)와 선·호 경계를 점 목록으로 (가장 큰 고리 = 바깥 경계)
  function hatchLoops(codes) {
    const out = [];
    let i = codes.findIndex((q) => q.c === 91);
    if (i < 0) return out;
    const nLoops = +codes[i].v; i++;
    const v = () => +codes[i].v;
    const want = (c) => { while (i < codes.length && codes[i].c !== c) i++; return i < codes.length; };
    for (let L = 0; L < nLoops; L++) {
      if (!want(92)) break;
      const flag = v(); i++;
      const pts = [];
      if (flag & 2) {
        if (!want(72)) break; const bulge = v() === 1; i++;
        want(93); const n = v(); i++;
        for (let k = 0; k < n; k++) {
          if (!want(10)) break; const x = v(); i++;
          want(20); const y = v(); i++;
          if (bulge && i < codes.length && codes[i].c === 42) i++;
          pts.push([x, y]);
        }
      } else {
        if (!want(93)) break; const ne = v(); i++;
        for (let k = 0; k < ne; k++) {
          if (!want(72)) break; const et = v(); i++;
          if (et === 1) { want(10); const x = v(); i++; want(20); const y = v(); i++; want(11); const x2 = v(); i++; want(21); const y2 = v(); i++; pts.push([x, y], [x2, y2]); }
          else if (et === 2) {
            want(10); const cx = v(); i++; want(20); const cy = v(); i++; want(40); const r = v(); i++;
            want(50); let a0 = v(); i++; want(51); let a1 = v(); i++; want(73); const ccw = v() !== 0; i++;
            if (!ccw) { [a0, a1] = [-a0, -a1]; }
            if (a1 < a0) a1 += 360;
            const st = Math.max(2, Math.ceil((a1 - a0) / 15));
            for (let q = 0; q <= st; q++) { const a = ((a0 + (a1 - a0) * q / st) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * (ccw ? Math.sin(a) : -Math.sin(a))]); }
          } else break;   // 타원·스플라인 경계는 건너뜀
        }
      }
      const clean = pts.filter((q, k) => !k || Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]) > 1e-9);
      if (clean.length >= 3) out.push(clean);
    }
    return out;
  }
  function extend(b, e) {
    const add = (x, y) => {
      x -= b.bx; y -= b.by;
      if (!b.ext) b.ext = [x, y, x, y];
      else { b.ext[0] = Math.min(b.ext[0], x); b.ext[1] = Math.min(b.ext[1], y); b.ext[2] = Math.max(b.ext[2], x); b.ext[3] = Math.max(b.ext[3], y); }
    };
    if (e.type === 'CIRCLE' || e.type === 'ARC') { const r = e.num(40); add(e.num(10) - r, e.num(20) - r); add(e.num(10) + r, e.num(20) + r); }
    else if (e.type === 'LINE') { add(e.num(10), e.num(20)); add(e.num(11), e.num(21)); }
    else if (e.pts) e.pts.forEach(([x, y]) => add(x, y));
  }

  // ------------------------------------------------------------ 기하
  const area = (pts) => Math.abs(pts.reduce((a, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + x * y2 - x2 * y; }, 0)) / 2;
  const perimeter = (pts) => pts.reduce((a, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + Math.hypot(x2 - x, y2 - y); }, 0);
  function inPoly([x, y], pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function segDist([px, py], [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  const edgeDist = (p, pts, closed = true) => {
    let d = Infinity;
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) d = Math.min(d, segDist(p, pts[i], pts[(i + 1) % pts.length]));
    return d;
  };
  // 띠 모양 다각형의 폭: 같은 넓이·둘레의 직사각형 짧은 변
  const stripWidth = (pts) => {
    if (pts.length === 4) {
      const s = pts.map((p, i) => Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]));
      return Math.min(...s);
    }
    const A = area(pts), Pm = perimeter(pts), q = Pm * Pm / 4 - 4 * A;
    return q > 0 ? (Pm / 2 - Math.sqrt(q)) / 2 : Math.sqrt(A);
  };
  const r2 = (v) => Math.round(v * 100) / 100;
  const r1 = (v) => Math.round(v * 10) / 10;

  // 객체 바닥 모양: 둥근 것(r) 또는 회전 직사각형(w·d·rot)
  function corners(o) {
    const c = Math.cos((o.rot || 0) * Math.PI / 180), s = Math.sin((o.rot || 0) * Math.PI / 180);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [o.x + (a * o.w / 2) * c - (b * o.d / 2) * s, o.y + (a * o.w / 2) * s + (b * o.d / 2) * c]);
  }
  const isRound = (o) => o.cat === 'tree' || o.cat === 'shrub' || (o.cat === 'obstacle' && !o.pts);
  // 점과 객체 바닥 사이 거리 (안쪽이면 0)
  function distTo(p, o) {
    if (o.pts) return edgeDist(p, o.pts, false);
    if (isRound(o)) return Math.max(0, Math.hypot(p[0] - o.x, p[1] - o.y) - (o.cat === 'obstacle' ? o.r : 0));
    const cs = corners(o);
    return inPoly(p, cs) ? 0 : edgeDist(p, cs);
  }
  function rectsOverlap(a, b) {
    const A = corners(a), B = corners(b);
    for (const poly of [A, B]) {
      for (let i = 0; i < 4; i++) {
        const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4], nx = y2 - y1, ny = x1 - x2;
        const pa = A.map(([x, y]) => x * nx + y * ny), pb = B.map(([x, y]) => x * nx + y * ny);
        if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false;
      }
    }
    return true;
  }

  // ------------------------------------------------------------ 모델
  const UNIT = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };
  const bbOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const inBB = ([x, y], b, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
  const bbA = (a) => a.bb || (a.bb = bbOf(a.pts));
  const inArea = (p, a) => inBB(p, bbA(a)) && inPoly(p, a.pts);
  const docScale = (doc) => {
    const units = +(doc.header.$INSUNITS ? doc.header.$INSUNITS.vals[70] : 0);
    if (UNIT[units]) return UNIT[units];
    // 단위 표기 없음: 크기로 추정 (2000 넘으면 mm)
    let mx = 0;
    doc.entities.forEach((e) => { if (e.pts) e.pts.forEach(([x, y]) => { mx = Math.max(mx, Math.abs(x), Math.abs(y)); }); else mx = Math.max(mx, Math.abs(e.num(10)), Math.abs(e.num(20))); });
    return mx > 2000 ? 0.001 : 1;
  };
  // 도면 하나 → 조경 객체 (단위 m). xf: 외부참조로 끼워질 때 이동·배율 { dx, dy, s } (m)
  function rawModel(doc, map, src = 0, xf = null) {
    const scale = docScale(doc);
    const k = xf ? xf.s : 1, ox = xf ? xf.dx : 0, oy = xf ? xf.dy : 0;
    const S = (v) => v * scale * k, X = (v) => v * scale * k + ox, Y = (v) => v * scale * k + oy;
    const XY = ([x, y]) => [X(x), Y(y)];
    const out = { scale, areas: [], lines: [], objects: [], texts: [], legend: [], stalls: [], counts: {} };
    doc.entities.forEach((e, ei) => {
      const cls = map[e.layer] || 'other';
      out.counts[e.layer] = (out.counts[e.layer] || 0) + 1;
      if (e.hatch) {   // 해치는 포장 면으로만 씀 (식재지는 경계선과 겹쳐 면적이 두 번 셈)
        if (cls !== 'paving') return;
        const pts = e.pts.map(XY), bb = bbOf(pts);
        if (!out.areas.some((a) => a.cls === 'paving' && Math.abs(a.bb[0] - bb[0]) + Math.abs(a.bb[1] - bb[1]) + Math.abs(a.bb[2] - bb[2]) + Math.abs(a.bb[3] - bb[3]) < 0.2))
          out.areas.push({ cls, layer: e.layer, pts, ent: ei, src, area: area(pts), bb, hatch: true });
        return;
      }
      if (e.pts && e.pts.length >= 2) {
        const pts = e.pts.map(XY);
        const shut = e.closed || (pts.length >= 4 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01);
        if (shut && pts.length >= 3 && ['boundary', 'building', 'paving', 'planting', 'shrubmass', 'facility'].includes(cls)) out.areas.push({ cls, layer: e.layer, pts, ent: ei, src, area: area(pts), bb: bbOf(pts) });
        else if (cls === 'obstacle') out.objects.push(mk('utility', { x: pts[0][0], y: pts[0][1], pts, ent: ei, layer: e.layer, src }));
        else if (cls !== 'text') out.lines.push({ cls, layer: e.layer, pts, closed: !!e.closed });
        return;
      }
      if (e.type === 'LINE' && cls !== 'text') { out.lines.push({ cls, layer: e.layer, pts: [[X(e.num(10)), Y(e.num(20))], [X(e.num(11)), Y(e.num(21))]] }); return; }
      if (e.type === 'TEXT' || e.type === 'MTEXT') {
        const s = unescapeText(e.str(1) || '').replace(/\\P/g, ' ').replace(/\{\\[^;]*;|\}/g, '').replace(/\\[A-Za-z][^;]*;/g, '').trim();
        if (s) out.texts.push({ x: X(e.num(10)), y: Y(e.num(20)), h: S(e.num(40, 1)), s, layer: e.layer });
        return;
      }
      if (e.type === 'LEADER') {   // 인출선: 화살 끝(수목)과 꼬리(수종명) 연결
        const xs = e.all(10), ys = e.all(20);
        if (xs.length >= 2) out.texts.push({ leader: true, layer: e.layer, src, ent: ei, pts: xs.map((x, i) => [X(x), Y(ys[i])]) });
        return;
      }
      if (e.type === 'CIRCLE' && ['tree', 'shrubmass', 'obstacle', 'facility'].includes(cls)) {
        const tagged = fieldType(e.layer);
        const type = fieldClass(tagged) === cls ? tagged : cls === 'tree' ? 'tree' : cls === 'shrubmass' ? 'shrub' : cls === 'obstacle' ? 'manhole' : 'facility';
        const r = S(e.num(40));
        const shape = tagged === type && cls === 'facility' ? {} : { r, w: 2 * r, d: 2 * r };
        out.objects.push(mk(type, { x: X(e.num(10)), y: Y(e.num(20)), ...shape, ent: ei, layer: e.layer, src }));
        return;
      }
      if (e.type === 'INSERT') {
        const name = unescapeText(e.str(2) || '');
        if (cls === 'text' || cls === 'other') out.legend.push({ block: name, x: X(e.num(10)), y: Y(e.num(20)) });   // 범례·물량표 안 기호: 수종 짝짓기에 씀
        if (cls === 'text') return;
        const b = doc.blocks[name];
        if (b && b.xref) return;      // 외부참조는 따로 합침
        // 주차면: 이름·레이어가 주차(PARK)이고 블록 크기가 주차 한 칸(폭 2~3.5m, 길이 4.5~7m)이면 네 꼭짓점으로 (구획 계층 zones.js가 씀)
        if (b && b.ext && /park|주차/i.test(plainName(name) + ' ' + plainName(e.layer))) {
          const sx = e.num(41, 1), sy = e.num(42, 1), bw = S(Math.abs((b.ext[2] - b.ext[0]) * sx)), bd = S(Math.abs((b.ext[3] - b.ext[1]) * sy));
          if (Math.min(bw, bd) >= 2 && Math.min(bw, bd) <= 3.5 && Math.max(bw, bd) >= 4.5 && Math.max(bw, bd) <= 7) {
            const a = e.num(50) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), ix = e.num(10), iy = e.num(20);
            const pts = [[b.ext[0], b.ext[1]], [b.ext[2], b.ext[1]], [b.ext[2], b.ext[3]], [b.ext[0], b.ext[3]]].map(([lx, ly]) => XY([ix + lx * sx * ca - ly * sy * sa, iy + lx * sx * sa + ly * sy * ca]));
            out.stalls.push({ pts, w: r2(Math.min(bw, bd)), d: r2(Math.max(bw, bd)), ent: ei, layer: e.layer, src });
            return;
          }
        }
        const dong = /(\d{3,4})\s*동/.exec(plainName(name));
        if (dong) { out.texts.push({ x: X(e.num(10)), y: Y(e.num(20)), h: 1, s: `${dong[1]}동`, layer: e.layer }); return; }   // 동 표지
        const type = blockType(name, cls, e.layer);
        if (!type) return;
        const sx = Math.abs(e.num(41, 1)), sy = Math.abs(e.num(42, 1));
        const ext = b && b.ext ? [S((b.ext[2] - b.ext[0]) * sx), S((b.ext[3] - b.ext[1]) * sy)] : null;
        const o = mk(type, { x: X(e.num(10)), y: Y(e.num(20)), rot: e.num(50), ent: ei, layer: e.layer, block: name, src });
        // 블록 범위가 비정상(주석·도곽이 섞인 블록)이면 종류 기본 크기 사용
        if (ext && ext[0] > 0.05 && ext[1] > 0.05 && ext[0] < 30 && ext[1] < 30) {
          if (isRound(o)) o.r = r2(Math.max(ext[0], ext[1]) / 2);
          else { o.w = r2(ext[0]); o.d = r2(ext[1]); }
        }
        const pn = plainName(name), sp = pn.replace(/^(TREE|FURN|U|L|SHRUB)[-_]/i, '');
        if (sp && sp !== pn && o.cat !== 'obstacle') o.label = sp;
        else if (o.cat === 'facility' && /[가-힣]{2,}/.test(pn) && !/^[A-Z0-9$_-]+$/i.test(pn)) o.label = pn.replace(/\d+$/, '');
        out.objects.push(o);
      }
    });
    function mk(type, f) {
      const t = TYPES[type];
      const o = { id: '', type, cat: t.cat, label: t.label, r: t.r, w: t.w, d: t.d, h: t.h, rot: 0, evergreen: !!t.evergreen, origin: 'design', ...f };
      if (isRound(o)) { o.w = 2 * o.r; o.d = 2 * o.r; }
      return o;
    }
    return out;
  }

  // 수목 수량표(범례): '기호' 칸의 블록과 같은 줄의 품명·규격을 짝지음 → { 블록 이름: { sp, sizes } }
  // 도면에 수량표가 있으면 인출선 추정보다 정확함 (블록 하나가 수종 하나). 같은 수종에 규격이 여럿이면 줄마다 sizes에 쌓임
  function readLegend(inserts, texts, objects) {
    const used = new Set(objects.filter((o) => o.cat === 'tree' && o.block).map((o) => o.block));
    const tx = texts.filter((t) => !t.leader && t.s), out = {};
    for (const g of inserts) {
      if (!used.has(g.block)) continue;
      const row = tx.filter((t) => Math.abs(t.y - g.y) <= t.h * 1.2 && t.x > g.x && t.x - g.x < t.h * 60).sort((a, b) => a.x - b.x);   // 글자 높이 기준: 표가 종이 공간(작은 좌표)에 있어도 맞음
      const sp = row.find((t) => /^[가-힣]{2,}[가-힣\s]*$/.test(t.s) && !/^(주|본|식|개소|구분|기호|품명|규격|단위|비고|교목|관목)$/.test(t.s) && !/합계|수량|인정/.test(t.s));
      if (!sp) continue;
      const size = row.find((t) => t.x > sp.x && /^[HBRW]\s*[\d.]+/i.test(t.s));
      const e = (out[g.block] ||= { sp: sp.s.replace(/\s+/g, ''), sizes: [] });
      if (size && !e.sizes.includes(size.s)) e.sizes.push(size.s);
    }
    return out;
  }

  // 시설 이름 표기 + 인출선: 블록 없이 선으로만 그린 시설(파고라·의자·앉음벽·수경시설 등)을 화살 끝 자리에 종류 기본 크기로 세움
  // 같은 종류 시설이 이미 그 근처에 있으면 더하지 않는다. 인출선의 원본을 기록해 도면에 변경할 수 있게 한다.
  function readFacilityLabels(m, boundary) {
    const leaders = m.texts.filter((t) => t.leader && t.pts.length >= 2);
    const labels = m.texts.filter((t) => !t.leader && /[가-힣]{2,}/.test(t.s) && !/_(Name|Size)$/i.test(t.layer) && !/^\d+\s*-/.test(t.s));
    const typeOf = (name) => { const q = name.replace(/\s+/g, ''); for (const [k, re] of BLOCK_RULES) if (TYPES[k] && TYPES[k].cat === 'facility' && TYPES[k].ui === 'structure' && re.test(q)) return k; return null; };
    let n = 0;
    for (const t of labels) {
      if (/^하부|^상부/.test(t.s)) continue;   // '하부: 평의자'처럼 다른 시설에 딸린 설명
      const type = typeOf(t.s); if (!type) continue;
      const x1 = t.x + t.s.length * t.h * 0.9;   // 글자 줄의 끝 (인출선 꼬리는 글자 앞이나 뒤에 붙음)
      for (const l of leaders) {
        const tail = l.pts[l.pts.length - 1], tip = l.pts[0];
        const dx = tail[0] < t.x ? t.x - tail[0] : tail[0] > x1 ? tail[0] - x1 : 0, dy = Math.abs(tail[1] - (t.y + t.h / 2));
        if (Math.hypot(dx, dy) > Math.max(1.2, t.h * 1.6)) continue;
        if (boundary && !inPoly(tip, boundary)) continue;
        const T = TYPES[type];
        if (m.objects.some((o) => o.type === type && Math.hypot(o.x - tip[0], o.y - tip[1]) < Math.max(5, o.w || 0, o.d || 0))) continue;
        m.objects.push({ id: '', type, cat: T.cat, label: t.s.replace(/\s+/g, ''), r: T.r, w: T.w, d: T.d, h: T.h, rot: 0, evergreen: false, origin: 'design', x: tip[0], y: tip[1], layer: t.layer, byLabel: true, src: l.src, ent: l.ent });
        n += 1;
      }
    }
    return n;
  }

  // 수종명 표기("6-느티나무")와 규격("H4.5xR20")을 인출선으로 수목 블록에 연결 → 블록마다 가장 많이 가리킨 수종
  function readPlantLabels(m) {
    const names = m.texts.filter((t) => !t.leader && /_Name$/i.test(t.layer) && /^\d+\s*-\s*\S/.test(t.s));
    const sizes = m.texts.filter((t) => !t.leader && /_Size$/i.test(t.layer));
    const leaders = m.texts.filter((t) => t.leader);
    const trees = m.objects.filter((o) => o.cat === 'tree' && o.block);
    const near = (list, p, max) => { let b = null, bd = max; for (const q of list) { const d = Math.hypot(q.x - p[0], q.y - p[1]); if (d < bd) { bd = d; b = q; } } return b; };
    const parse = (t) => { const mm = /^(\d+)\s*-\s*(.+)$/.exec(t.s); return { n: +mm[1], sp: mm[2].replace(/\s+[HW][\d.]+.*$/i, '').trim() }; };
    const votes = {};
    for (const t of names) {
      if (!/교목/.test(t.layer) && /관목|지피|초화/.test(t.layer)) continue;
      const { n, sp } = parse(t);
      const sz = near(sizes, [t.x, t.y - t.h * 1.2], Math.max(3, t.h * 4));
      // 이 표기에 붙은 인출선의 화살 끝 → 수목
      const ld = leaders.filter((l) => { const e = l.pts[l.pts.length - 1]; return Math.hypot(e[0] - t.x, e[1] - t.y) < Math.max(4, t.h * 8); });
      const tips = ld.length ? ld.map((l) => l.pts[0]) : [[t.x, t.y]];
      for (const p of tips) {
        const o = near(trees, p, ld.length ? 3 : 15); if (!o) continue;
        const v = (votes[o.block] ||= {}); const key = sp + '|' + (sz ? sz.s : '');
        v[key] = (v[key] || 0) + (ld.length ? 3 : 1) + n * 0.001;
      }
    }
    const byBlock = {};
    for (const [blk, v] of Object.entries(votes)) {
      const [key] = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
      const [sp, size] = key.split('|');
      byBlock[blk] = { sp, size };
    }
    // 수량표에서 읽은 블록은 그 수종으로. 규격이 여럿이면 인출선으로 찾은 규격이 그중 하나일 때만 쓰고, 아니면 마지막 줄(작은 규격)로 둠
    for (const [blk, lg] of Object.entries(m.legend || {})) {
      const v = byBlock[blk];
      byBlock[blk] = { sp: lg.sp, size: lg.sizes.length === 1 ? lg.sizes[0] : v && v.sp === lg.sp && lg.sizes.includes(v.size) ? v.size : lg.sizes[lg.sizes.length - 1] || (v && v.sp === lg.sp ? v.size : '') };
    }
    // 규격이 여러 줄인데 인출선으로 정해지지 않은 블록: 도면에 그린 크기(블록 배율 → r)가 큰 기호부터 큰 규격을 차례로 (예: 소나무 H6.0·R30 / H5.5·R25 / H5.0·R20)
    const rankSize = {};
    for (const [blk, lg] of Object.entries(m.legend || {})) {
      if (lg.sizes.length < 2) continue;
      const v = votes[blk] && byBlock[blk]; if (v && Object.keys(votes[blk]).some((k) => k.split('|')[1] && lg.sizes.includes(k.split('|')[1]))) continue;   // 인출선 규격이 있으면 그대로
      const rs = [...new Set(trees.filter((o) => o.block === blk).map((o) => Math.round((o.r || 0) * 100)))].sort((x, y) => y - x);
      if (rs.length < 2) continue;
      const hOf = (z) => +((/H\s*([\d.]+)/i.exec(z) || [0, 0])[1]), sz = lg.sizes.slice().sort((x, y) => hOf(y) - hOf(x));
      rankSize[blk] = (r) => sz[Math.round(rs.indexOf(Math.round((r || 0) * 100)) * (sz.length - 1) / (rs.length - 1))];
    }
    for (const o of trees) {
      const lb0 = byBlock[o.block], lb = lb0 && rankSize[o.block] ? { ...lb0, size: rankSize[o.block](o.r) } : lb0;
      const ever = /^TE\d/i.test(o.block) || (lb && BLOCK_RULES[0][1].test(lb.sp));
      if (ever && o.type === 'tree') { o.type = 'conifer'; o.evergreen = true; }
      if (lb) {
        o.label = lb.sp; o.spec = lb.size || '';
        const h = /H\s*([\d.]+)/i.exec(lb.size || ''); if (h) o.h = +h[1];
      }
    }
    // 관목: 관목군 외곽선에 수량 표기
    const shrubAreas = m.areas.filter((a) => a.cls === 'shrubmass');
    for (const t of names) {
      if (!/관목/.test(t.layer)) continue;
      const { n, sp } = parse(t);
      let a = shrubAreas.find((q) => inArea([t.x, t.y], q));
      if (!a) { let bd = 6; for (const q of shrubAreas) { if (!inBB([t.x, t.y], bbA(q), bd)) continue; const d = edgeDist([t.x, t.y], q.pts); if (d < bd) { bd = d; a = q; } } }
      if (a) { a.count = (a.count || 0) + n; (a.species ||= []).push(sp); }
    }
    return Object.keys(byBlock).length;
  }

  // 여러 도면(배경도 + 식재·시설 도면)을 한 단지로: 외부참조 이름으로 배경도를 찾아 같은 좌표에 놓음
  function buildSet(docs, opts = {}) {
    const layerNames = new Map();
    docs.forEach((d) => { d.doc.layers.forEach((l) => layerNames.set(l.name, 0)); d.doc.entities.forEach((e) => layerNames.set(e.layer, 0)); });
    const map = { ...Object.fromEntries([...layerNames.keys()].map((n) => [n, classifyLayer(n)])), ...(opts.layerMap || {}) };
    const base = (n) => String(n || '').replace(/^.*[\\/]/, '').replace(/\.(dwg|dxf)$/i, '').toLowerCase();
    // 외부참조: 블록(xref) 이름 또는 경로 → 함께 올린 파일
    const xf = docs.map(() => null), missing = new Set();
    docs.forEach((d) => {
      const sc = docScale(d.doc);
      for (const e of d.doc.entities) {
        if (e.type !== 'INSERT') continue;
        const nm = unescapeText(e.str(2) || ''), b = d.doc.blocks[nm];
        if (!b || !b.xref) continue;
        const j = docs.findIndex((q) => base(q.name) === nm.toLowerCase() || base(q.name) === base(b.path));
        if (j < 0) { missing.add(nm); continue; }
        const angle = e.num(50) % 360, sx = e.num(41, 1), sy = e.num(42, 1);
        const unsupported = [];
        if (Math.min(Math.abs(angle), 360 - Math.abs(angle)) > 1e-9) unsupported.push(`회전 ${angle}°`);
        if (sx <= 0 || sy <= 0 || Math.abs(sx - sy) > 1e-9) unsupported.push(`X·Y 배율 ${sx}, ${sy}`);
        if (b.bx || b.by || e.num(210) || e.num(220) || e.num(230, 1) !== 1) unsupported.push('기준점 또는 좌표축 변경');
        if (e.num(70, 1) > 1 || e.num(71, 1) > 1) unsupported.push('배열 삽입');
        if (unsupported.length) {
          const error = new Error(`${d.name}의 외부참조 ${nm}에 지원하지 않는 변환(${unsupported.join(' · ')})이 있습니다. CAD에서 참조를 배치된 좌표의 선·면으로 변환해 DXF를 다시 올려 주세요.`);
          error.code = 'XREF_TRANSFORM';
          throw error;
        }
        const sj = docScale(docs[j].doc), s = sx * sj / sc;
        const placement = { dx: e.num(10) * sc, dy: e.num(20) * sc, s: Math.abs(s - 1) < 1e-9 ? 1 : s, by: d.name };
        const previous = xf[j];
        if (previous) {
          if (Math.abs(previous.dx - placement.dx) > 1e-6 || Math.abs(previous.dy - placement.dy) > 1e-6 || Math.abs(previous.s - placement.s) > 1e-9) {
            const error = new Error(`외부참조 ${docs[j].name}의 배치가 ${previous.by}와 ${d.name}에서 다릅니다. CAD에서 두 도면의 참조 위치와 배율을 맞춰 주세요.`);
            error.code = 'XREF_TRANSFORM';
            throw error;
          }
        } else xf[j] = placement;
      }
    });
    const parts = docs.map((d, i) => rawModel(d.doc, map, i, xf[i] && (xf[i].dx || xf[i].dy || xf[i].s !== 1) ? xf[i] : null));
    const counts = {};
    parts.forEach((p) => Object.entries(p.counts).forEach(([k, v]) => { counts[k] = (counts[k] || 0) + v; }));
    const m = {
      units: parts[0].scale === 0.001 ? 'mm' : parts[0].scale === 1 ? 'm' : `x${parts[0].scale}`, scale: parts[0].scale, layerMap: map,
      areas: parts.flatMap((p) => p.areas), lines: parts.flatMap((p) => p.lines), objects: parts.flatMap((p) => p.objects), texts: parts.flatMap((p) => p.texts),
      stalls: parts.flatMap((p) => p.stalls),   // 주차면 (네 꼭짓점)
      docs: docs.map((d, i) => ({ name: d.name, scale: parts[i].scale, xf: xf[i], n: parts[i].objects.length })),
      missingXrefs: [...missing],
    };
    m.layers = [...layerNames.keys()].sort().map((name) => ({ name, cls: map[name] || 'other', count: counts[name] || 0 }));
    m.legend = readLegend(parts.flatMap((p) => p.legend), m.texts, m.objects);   // 대지 밖 물량표를 걸러 내기 전에 읽음
    // 대지 경계: 경계 레이어 중 가장 큰 것. 있으면 바깥(범례·물량표·도곽)은 뺌
    const bnd = m.areas.filter((a) => a.cls === 'boundary').sort((a, b) => b.area - a.area)[0];
    if (bnd) {
      const pad = 5, keep = (p) => inBB(p, bnd.bb, pad);
      m.areas = m.areas.filter((a) => a === bnd || (a.cls !== 'boundary' && keep([(a.bb[0] + a.bb[2]) / 2, (a.bb[1] + a.bb[3]) / 2])));
      m.objects = m.objects.filter((o) => keep([o.x, o.y]));
      m.lines = m.lines.filter((l) => l.pts.every(keep));
      m.texts = m.texts.filter((t) => keep(t.leader ? t.pts[0] : [t.x, t.y]));
      m.stalls = m.stalls.filter((q) => keep(q.pts[0]));
    }
    m.docs.forEach((d, i) => { d.n = m.objects.filter((o) => o.src === i).length; d.a = m.areas.filter((q) => q.src === i).length; });   // 대지 안에 남은 객체·구역 수
    m.speciesBlocks = readPlantLabels(m);
    // 동 층수: 건물 외곽선 안 "24F"·"24층" 표기
    for (const a of m.areas.filter((q) => q.cls === 'building')) {
      const f = m.texts.filter((t) => !t.leader && inArea([t.x, t.y], a)).map((t) => /^(\d{1,2})\s*(F|층)$/i.exec(t.s)).filter(Boolean).map((r) => +r[1]);
      if (f.length) a.floors = Math.max(...f);
      const nm = m.texts.find((t) => !t.leader && inArea([t.x, t.y], a) && /^\d{2,4}\s*동$/.test(t.s));
      if (nm && m.texts.filter((t) => t.s === nm.s).length === 1) a.name = nm.s.replace(/\s+/g, '');   // 같은 동 이름이 여러 곳이면(기준층 블록) 안 씀
    }
    m.labelFacilities = readFacilityLabels(m, bnd ? bnd.pts : null);
    for (const o of m.objects) {
      const T = TYPES[o.type];
      if (o.cat !== 'facility' || !T || !T.w || !o.w || o.w * o.d <= 4 * T.w * T.d) continue;
      const half = (q) => Math.abs(q.x - o.x) < o.w / 2 && Math.abs(q.y - o.y) < o.d / 2;
      if (!m.objects.some((q) => q !== o && q.cat === 'facility' && half(q))) continue;
      o.blockW = o.w; o.blockD = o.d; o.w = T.w; o.d = T.d; o.sizeGuess = true;   // 3D·충돌은 기본 크기, 수정 도면은 원본 블록 그대로
    }
    // 번호: 종류별 순번 (파일 순서대로)
    const seq = { tree: 0, shrub: 0, facility: 0, obstacle: 0 };
    m.objects.forEach((o) => { seq[o.cat] += 1; o.id = `${PREFIX[o.cat]}${String(seq[o.cat]).padStart(2, '0')}`; });
    const all = [...(bnd ? [bnd.pts] : []), ...m.areas.map((a) => a.pts), m.objects.map((o) => [o.x, o.y]), ...m.lines.map((l) => l.pts)].flat();
    const ext = all.length ? bbOf(all) : [0, 0, 10, 10];
    m.boundary = bnd ? bnd.pts : [[ext[0], ext[1]], [ext[2], ext[1]], [ext[2], ext[3]], [ext[0], ext[3]]];
    m.boundaryGuessed = !bnd;
    m.ext = ext;
    m.objects.forEach((o) => { o.x0 = o.x; o.y0 = o.y; });
    return m;
  }
  function buildModel(doc, opts = {}) { return buildSet([{ name: opts.name || 'drawing', doc }], opts); }

  function load(input, opts = {}) {
    const doc = readDoc(input);
    if (opts.enc) doc.enc = opts.enc;
    if (!doc.sections.ENTITIES) throw new Error('ENTITIES 구역이 없는 DXF');
    return { doc, model: buildModel(doc, opts) };
  }
  // files: [{ name, input, enc }] → { docs, model }. 배경도(외부참조 대상)를 앞에 둠
  function loadSet(files, opts = {}) {
    const docs = files.map((f) => {
      const doc = readDoc(f.input);
      if (f.enc) doc.enc = f.enc;
      if (!doc.sections.ENTITIES) throw new Error(`${f.name}: ENTITIES 구역이 없는 DXF`);
      return { name: f.name, doc };
    });
    return { docs, model: buildSet(docs, opts) };
  }

  // ------------------------------------------------------------ 현장 변경
  // 파일을 추가할 때 객체 순번이 바뀔 수 있다. 출처와 원래 형상이 같은 객체에만 변경을 옮긴다.
  function rebaseChanges(before, after, changes) {
    const key = (drawing, o) => {
      const source = drawing.docs[o.src || 0];
      const ent = source?.doc.entities[o.ent];
      return JSON.stringify([source?.name.toLowerCase(), ent?.handle ?? o.ent,
        o.layer, o.type, o.label, o.x0, o.y0, o.rot, o.r, o.w, o.d, o.h, o.pts]);
    };
    const oldObjects = new Map(before.model.objects.map(o => [o.id, o]));
    const candidates = new Map(), occupied = new Set();
    for (const o of after.model.objects) {
      const k = key(after, o);
      candidates.set(k, candidates.has(k) ? null : o.id);
      occupied.add(o.id);
    }
    const ids = new Map();
    for (const c of changes) if (c.op === 'add' && !occupied.has(c.id)) {
      ids.set(c.id, c.id); occupied.add(c.id);
    }
    for (const c of changes) if (c.op === 'add' && !ids.has(c.id)) {
      const prefix = PREFIX[TYPES[c.type].cat];
      let n = Number(c.id.slice(1)), id;
      do { id = `${prefix}${String(++n).padStart(2, '0')}`; } while (occupied.has(id));
      ids.set(c.id, id); occupied.add(id);
    }
    return changes.map(c => {
      if (c.op === 'road' || /^D\d+$/.test(c.id || '')) return c;   // 현장 도로는 도면 객체와 무관 (좌표 그대로)
      const old = oldObjects.get(c.id);
      const id = ids.get(c.id) || (old && candidates.get(key(before, old)));
      if (!id) throw new Error(`변경 기록 ${c.id}의 원본 객체를 새 도면에서 확인할 수 없습니다. 이 도면은 원본과 별도로 열어 비교해 주세요.`);
      return { ...c, id };
    });
  }

  // 같은 도면의 수정 전후 비교. 승인 상태와 편집 사유만 바뀌면 배치 버전은 그대로다.
  const planVersion = (s) => s.drawingRevision && JSON.stringify([s.drawingRevision,
    (s.changes || []).map(c => [c.op, c.id, c.type, c.x, c.y, c.label, ...(c.pts ? [c.kind, c.pts] : [])])]);

  // change: { n, op: 'move'|'add'|'delete', id, x, y, type, reason, by, at, approved }
  function applyChanges(model, changes) {
    const objs = model.objects.map((o) => ({ ...o, x: o.x0, y: o.y0, moved: false, deleted: false, rev: [] }));
    const byId = new Map(objs.map((o) => [o.id, o]));
    const seq = {};
    objs.forEach((o) => { const n = +o.id.slice(1); seq[o.cat] = Math.max(seq[o.cat] || 0, n); });
    const roads = (model.roads || []).map((r) => ({ ...r, deleted: false, rev: [] })), roadById = new Map(roads.map((r) => [r.id, r]));
    let rseq = roads.reduce((n, r) => Math.max(n, +r.id.slice(1) || 0), 0);
    for (const c of changes) {
      if (c.op === 'road') {
        const k = ROAD_KINDS[c.kind]; if (!k || !c.pts || c.pts.length < 2) continue;
        rseq += 1; if (c.id) rseq = Math.max(rseq, +c.id.slice(1) || 0);
        let id = c.id || `D${String(rseq).padStart(2, '0')}`;
        while (!c.id && roadById.has(id)) { rseq += 1; id = `D${String(rseq).padStart(2, '0')}`; }
        c.id = id;
        const r = { id, kind: c.kind, label: k.label, w: c.w || k.w, pts: c.pts.map(([x, y]) => [x, y]), origin: 'field', deleted: false, rev: [c.n] };
        roads.push(r); roadById.set(id, r);
        continue;
      }
      if (roadById.has(c.id)) { const r = roadById.get(c.id); if (c.op === 'delete') r.deleted = true; r.rev.push(c.n); continue; }
      if (c.op === 'add') {
        const t = TYPES[c.type]; if (!t) continue;
        seq[t.cat] = (seq[t.cat] || 0) + 1;
        if (c.id) seq[t.cat] = Math.max(seq[t.cat], +c.id.slice(1) || 0);
        let id = c.id || `${PREFIX[t.cat]}${String(seq[t.cat]).padStart(2, '0')}`;
        while (!c.id && byId.has(id)) { seq[t.cat] += 1; id = `${PREFIX[t.cat]}${String(seq[t.cat]).padStart(2, '0')}`; }
        c.id = id;
        const o = { id, type: c.type, cat: t.cat, label: c.label || t.label, r: t.r, w: t.w, d: t.d, h: t.h, rot: 0, evergreen: !!t.evergreen, origin: 'field', x: c.x, y: c.y, x0: c.x, y0: c.y, moved: false, deleted: false, rev: [c.n] };
        if (isRound(o)) { o.w = 2 * o.r; o.d = 2 * o.r; }
        objs.push(o); byId.set(id, o);
      } else {
        const o = byId.get(c.id); if (!o) continue;
        if (c.op === 'move') { o.x = c.x; o.y = c.y; o.moved = o.origin === 'design' ? Math.hypot(o.x - o.x0, o.y - o.y0) > 1e-6 : false; }
        if (c.op === 'delete') o.deleted = true;
        o.rev.push(c.n);
      }
    }
    if (!roads.length) return { ...model, objects: objs };
    // 현장 도로가 덮은 주차면은 빼고 따로 둠 (주차 대수·3D 주차선·구획에서 함께 빠짐)
    const live = roads.filter((r) => !r.deleted), covered = [];
    const stalls = (model.stalls || []).filter((st) => { const r = live.find((q) => roadCovers(q, st)); if (r) covered.push({ ...st, road: r.id }); return !r; });
    return { ...model, objects: objs, roads, stalls, stallsCovered: covered };
  }

  // ------------------------------------------------------------ 충돌 탐지
  function conflicts(m, guide = GUIDE, focus = null) {
    const live = m.objects.filter((o) => !o.deleted);
    const out = [];
    const F = focus ? live.find((o) => o.id === focus) : null;
    if (focus && !F) return out;
    const hasF = (...os) => !F || os.includes(F);
    // 둘씩 비교: focus가 있으면 그 객체가 낀 쌍만 (순서는 목록 순서 유지)
    const pairs = (list, fn) => {
      if (F) { const i = list.indexOf(F); if (i >= 0) list.forEach((b, j) => { if (j !== i) fn(j > i ? F : b, j > i ? b : F); }); return; }
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) fn(list[i], list[j]);
    };
    const near = (a, b, d) => Math.abs(a.x - b.x) <= d + Math.max(a.w || 0, a.d || 0, b.w || 0, b.d || 0) && Math.abs(a.y - b.y) <= d + Math.max(a.w || 0, a.d || 0, b.w || 0, b.d || 0);
    const field = (...os) => os.some((o) => o.origin === 'field' || o.moved);
    const guess = (o) => o && (o.byLabel || o.sizeGuess) && o.origin !== 'field' && !o.moved;
    const push = (sev, kind, a, b, msg) => {
      let est = false;
      if (sev === '충돌' && (guess(a) || guess(b))) { sev = '주의'; est = true; msg += ' · 도면 표기로 위치·크기를 추정한 시설이라 현장 확인'; }
      out.push({ sev, kind, a: a.id, b: b ? b.id : null, msg, x: a.x, y: a.y, cause: field(a, ...(b ? [b] : [])) ? 'field' : 'design', ...(est ? { guess: true } : {}), ...(kind === '대지 경계 걸침' ? { tol: true } : {}) });   // guess: 크기 추정 시설, tol: 도면 오차 범위 (화면 판정에서 뺌)
    };
    const planted = m.areas.filter((a) => a.cls === 'planting' || a.cls === 'shrubmass');
    const pav = m.areas.filter((a) => a.cls === 'paving');
    const bld = m.areas.filter((a) => a.cls === 'building');
    const trees = live.filter((o) => o.cat === 'tree');
    const plants = live.filter((o) => o.cat === 'tree' || o.cat === 'shrub');
    const facs = live.filter((o) => o.cat === 'facility');
    const obst = live.filter((o) => o.cat === 'obstacle');
    for (const o of live) {
      if (o.cat === 'obstacle' || !hasF(o)) continue;
      const pts = isRound(o) ? [[o.x, o.y]] : corners(o);
      const outs = pts.filter((p) => !inPoly(p, m.boundary));
      if (outs.length) {
        const far = Math.max(...outs.map((p) => edgeDist(p, m.boundary)));
        if (far <= 1) push('주의', '대지 경계 걸침', o, null, `${o.id} ${o.label}: 대지 경계선에서 ${r1(far)}m 밖 · 경계 식재·도면 오차 확인`);
        else push('충돌', '대지 밖', o, null, `${o.id} ${o.label}: 대지 경계에서 ${r1(far)}m 밖`);
      }
      for (const b of bld) if (pts.some((p) => inArea(p, b))) { push('충돌', '건물 겹침', o, null, `${o.id} ${o.label}: 건물 안`); break; }
    }
    for (const t of plants) {
      if (!hasF(t)) continue;
      if (planted.some((a) => inArea([t.x, t.y], a))) continue;   // 포장 안 식재 섬
      for (const a of pav) if (inArea([t.x, t.y], a)) {
        const w = stripWidth(a.pts);
        // 통로(폭 4m 미만) 위는 보행을 막아 충돌, 넓은 광장 포장 안 식재는 수목보호판·식재 구멍이 흔해 주의
        if (w < 4) push('충돌', '포장 위 식재', t, null, `${t.id} ${t.label}: 보행폭 ${r1(w)}m 통로 위에 식재`);
        else push('주의', '포장 안 식재', t, null, `${t.id} ${t.label}: 광장 포장 안 식재 · 수목보호판·식재 구멍 확인`);
        break;
      }
    }
    for (const t of trees) {
      if (hasF(t)) for (const b of bld) {
        if (!inBB([t.x, t.y], bbA(b), guide.buildingClear.value) || inPoly([t.x, t.y], b.pts)) continue;
        const d = edgeDist([t.x, t.y], b.pts);
        if (d < guide.buildingClear.value) push('주의', '건물 이격', t, null, `${t.id} ${t.label}: 건물과 ${r1(d)}m (기준 ${guide.buildingClear.value}m)`);
      }
      for (const u of obst) {
        if (!hasF(t, u)) continue;
        const d = distTo([t.x, t.y], u);
        if (d < guide.utilityClear.value) push('충돌', '매설물 이격', t, u, `${t.id} ${t.label}: ${u.id} ${u.label}${wa(u.label)} ${r1(d)}m (기준 ${guide.utilityClear.value}m)`);
      }
    }
    pairs(trees, (a, b) => {
      if (Math.abs(a.x - b.x) >= guide.treeSpacing.value) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < guide.treeSpacing.value) push(d < 0.3 ? '충돌' : '주의', '교목 간격', field(b) && !field(a) ? b : a, field(b) && !field(a) ? a : b, `${a.id}·${b.id}: 간격 ${r1(d)}m (기준 ${guide.treeSpacing.value}m)`);
    });
    for (const f of facs) {
      const ff = hasF(f);
      for (const u of obst) {
        if (!hasF(f, u)) continue;
        const hit = u.pts ? u.pts.some((p) => inPoly(p, corners(f))) || distTo([f.x, f.y], u) < Math.min(f.w, f.d) / 2
          : distTo([u.x, u.y], f) < u.r;
        if (hit) push('충돌', '매설물 위 시설', f, u, `${f.id} ${f.label}: ${u.id} ${u.label} 위`);
      }
      const fin = { ...f, w: Math.max(0.2, f.w - 0.6), d: Math.max(0.2, f.d - 0.6) };   // 0.3m 안쪽 (맞닿게 그린 생울타리는 겹침 아님)
      const hedge = ff && m.areas.find((a) => a.cls === 'shrubmass' && inBB([f.x, f.y], bbA(a), Math.max(f.w, f.d)) && (corners(fin).some((c) => inPoly(c, a.pts)) || a.pts.some((q) => inPoly(q, corners(fin)))));
      if (hedge) push('충돌', '관목군 겹침', f, null, `${f.id} ${f.label}: 관목군(생울타리)과 겹침`);
      for (const t of plants) if (hasF(t, f) && near(t, f, 0.2) && distTo([t.x, t.y], f) < 0.2) push('충돌', '시설·식재 겹침', field(t) && !field(f) ? t : f, field(t) && !field(f) ? f : t, `${f.id} ${f.label}·${t.id} ${t.label}: 겹침`);
      // 시설이 놓인 포장 중 가장 넓은 곳 기준 (광장 안이면 통로 폭 검사 안 함)
      const ws = ff ? pav.filter((a) => inArea([f.x, f.y], a)).map((a) => stripWidth(a.pts)) : [];
      if (ws.length) {
        const w = Math.max(...ws), left = w - Math.min(f.w, f.d);
        if (w < 4 && left < guide.walkWidth.value) push('충돌', '보행 유효폭', f, null, `${f.id} ${f.label}: 통로 남은 폭 ${r1(Math.max(0, left))}m (기준 ${guide.walkWidth.value}m)`);
      }
    }
    pairs(facs, (a, b) => {
      if (near(a, b, 0) && rectsOverlap(a, b)) push('충돌', '시설 겹침', field(b) && !field(a) ? b : a, field(b) && !field(a) ? a : b, `${a.id} ${a.label}·${b.id} ${b.label}: 겹침`);
    });
    // 현장 도로: 사용자가 그린 길이라 허용하되, 그 위 나무·시설·건물과 덮인 주차면을 알림 (원인은 현장 변경)
    for (const r of (m.roads || []).filter((q) => !q.deleted)) {
      const h = r.w / 2, mid = r.pts[Math.floor(r.pts.length / 2)], rx = { id: r.id, label: r.label, x: mid[0], y: mid[1], origin: 'field' };
      for (const o of live) {
        if (!hasF(o)) continue;
        const reach = o.cat === 'tree' || o.cat === 'shrub' ? 0.4 : o.cat === 'obstacle' ? -0.2 : Math.min(o.w || 0, o.d || 0) / 2 || (o.r || 0.5);
        if (roadDist(r.pts, o.x, o.y) < h + reach) push(o.cat === 'obstacle' ? '주의' : '충돌', '도로 위 객체', o, rx, `${o.id} ${o.label}: ${r.id} ${r.label} 위`);
      }
      if (F) continue;
      const hitB = bld.find((b) => roadSamples(r, 1).some((p) => inPoly(p, b.pts)));
      if (hitB) out.push({ sev: '충돌', kind: '건물을 지나는 도로', a: r.id, b: null, msg: `${r.id} ${r.label}: 건물 외곽선을 지남`, x: mid[0], y: mid[1], cause: 'field', road: true });
      const cov = (m.stallsCovered || []).filter((st) => st.road === r.id).length;
      if (cov) out.push({ sev: '주의', kind: '도로가 덮은 주차면', a: r.id, b: null, msg: `${r.id} ${r.label}: 주차면 ${cov}칸을 덮어 주차 대수에서 뺌`, x: mid[0], y: mid[1], cause: 'field', road: true });
    }
    return out;
  }

  // ------------------------------------------------------------ 기준 검토
  // 선으로 그린 포장(닫히지 않은 경계선): 길이 2m 넘는 선분마다 마주 보는 평행 선분(각도 차 8° 이내, 겹침 2m 이상)까지 거리
  // 0.9~6m 사이에서 가장 가까운 값 = 그 자리 통로 폭. 연석·줄눈 같은 0.9m 미만 간격은 통로로 보지 않음
  const lineWCache = new WeakMap();
  function lineWalkWidths(lines) {
    if (lineWCache.has(lines)) return lineWCache.get(lines);
    const segs = [];
    lines.filter((l) => l.cls === 'paving').forEach((l) => {
      for (let i = 0; i + 1 < l.pts.length; i++) {
        const [a, b] = [l.pts[i], l.pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len >= 2) segs.push({ a, b, len, ux: (b[0] - a[0]) / len, uy: (b[1] - a[1]) / len });
      }
    });
    const G = 6, grid = new Map(), key = (i, j) => i * 100003 + j;
    segs.forEach((sg, k) => {
      const i0 = Math.floor(Math.min(sg.a[0], sg.b[0]) / G), i1 = Math.floor(Math.max(sg.a[0], sg.b[0]) / G);
      const j0 = Math.floor(Math.min(sg.a[1], sg.b[1]) / G), j1 = Math.floor(Math.max(sg.a[1], sg.b[1]) / G);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const q = key(i, j); if (!grid.has(q)) grid.set(q, []); grid.get(q).push(k); }
    });
    const res = [];
    segs.forEach((sa, ka) => {
      const seen = new Set(); let best = Infinity, at = null;
      const i0 = Math.floor(Math.min(sa.a[0], sa.b[0]) / G) - 1, i1 = Math.floor(Math.max(sa.a[0], sa.b[0]) / G) + 1;
      const j0 = Math.floor(Math.min(sa.a[1], sa.b[1]) / G) - 1, j1 = Math.floor(Math.max(sa.a[1], sa.b[1]) / G) + 1;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) (grid.get(key(i, j)) || []).forEach((kb) => {
        if (kb === ka || seen.has(kb)) return; seen.add(kb);
        const sb = segs[kb];
        if (Math.abs(sa.ux * sb.uy - sa.uy * sb.ux) > 0.14) return;          // 평행 아님
        const nx = -sa.uy, ny = sa.ux;
        const d1 = (sb.a[0] - sa.a[0]) * nx + (sb.a[1] - sa.a[1]) * ny, d2 = (sb.b[0] - sa.a[0]) * nx + (sb.b[1] - sa.a[1]) * ny;
        if (Math.sign(d1) !== Math.sign(d2) && Math.abs(d1 - d2) > 0.05) return;
        const d = Math.abs((d1 + d2) / 2);
        if (d < 0.9 || d > 6 || d >= best) return;
        const t1 = (sb.a[0] - sa.a[0]) * sa.ux + (sb.a[1] - sa.a[1]) * sa.uy, t2 = (sb.b[0] - sa.a[0]) * sa.ux + (sb.b[1] - sa.a[1]) * sa.uy;
        const ov = Math.min(sa.len, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
        if (ov < 2) return;
        best = d; at = [(sa.a[0] + sa.b[0]) / 2 + nx * (d1 + d2) / 4, (sa.a[1] + sa.b[1]) / 2 + ny * (d1 + d2) / 4];
      });
      if (at) res.push({ w: best, x: at[0], y: at[1] });
    });
    const out = { n: segs.length, pairs: res };
    lineWCache.set(lines, out);
    return out;
  }

  // 꼭짓점과 변 교차점 사이에서는 단면 구간의 양끝이 선형이다.
  // 각 구간의 중앙 단면에서 겹친 높이를 한 번만 세면 합집합 면적을 얻는다.
  function coverageArea(shapes) {
    const xs = new Set(), edges = [];
    let areaWithoutOutline = 0;
    for (const [id, shape] of shapes.entries()) {
      const pts = shape.pts;
      if (!pts || pts.length < 3) { areaWithoutOutline += shape.area || 0; continue; }
      for (const [i, [x, y]] of pts.entries()) {
        const [u, v] = pts[(i + 1) % pts.length];
        xs.add(x);
        if (x === u) continue;
        edges.push(x < u ? { id, x, y, u, v } : { id, x: u, y: v, u: x, v: y });
      }
    }
    edges.sort((a, b) => a.x - b.x);
    const at = (e, x) => e.y + (e.v - e.y) * (x - e.x) / (e.u - e.x);
    for (const [i, a] of edges.entries()) {
      for (let j = i + 1; j < edges.length && edges[j].x < a.u; j++) {
        const b = edges[j];
        if (a.id === b.id || Math.max(a.y, a.v) < Math.min(b.y, b.v) || Math.max(b.y, b.v) < Math.min(a.y, a.v)) continue;
        const right = Math.min(a.u, b.u), left = b.x;
        const da = at(a, left) - at(b, left), db = at(a, right) - at(b, right);
        if (da * db < 0) xs.add(left + (right - left) * da / (da - db));
      }
    }
    const boundaries = [...xs].sort((a, b) => a - b);
    let total = areaWithoutOutline, first = 0, active = [];
    for (let i = 1; i < boundaries.length; i++) {
      const dx = boundaries[i] - boundaries[i - 1];
      if (dx <= 1e-9) continue;
      const x = boundaries[i - 1] + dx / 2, atPolygon = new Map();
      while (first < edges.length && edges[first].x < x) active.push(edges[first++]);
      active = active.filter(e => e.u > x);
      for (const e of active) {
        if (!atPolygon.has(e.id)) atPolygon.set(e.id, []);
        atPolygon.get(e.id).push(at(e, x));
      }
      const segments = [];
      for (const ys of atPolygon.values()) {
        ys.sort((a, b) => a - b);
        for (let j = 1; j < ys.length; j += 2) segments.push([ys[j - 1], ys[j]]);
      }
      let top = -Infinity;
      for (const [lo, hi] of segments.sort((a, b) => a[0] - b[0])) {
        total += Math.max(0, hi - Math.max(lo, top)) * dx;
        top = Math.max(top, hi);
      }
    }
    return total;
  }

  const plantingCache = new WeakMap();
  function plantingAreas(areas) {
    if (plantingCache.has(areas)) return plantingCache.get(areas);
    const planting = areas.filter(a => a.cls === 'planting');
    const natural = planting.filter(a => /자연/.test(a.layer || ''));
    const formed = planting.filter(a => !natural.includes(a) && /인공|옥상|데크/.test(a.layer || ''));
    const ground = coverageArea(natural);
    const amounts = { total: coverageArea(planting), natural: ground,
      artificial: Math.max(0, coverageArea([...natural, ...formed]) - ground) };
    plantingCache.set(areas, amounts);
    return amounts;
  }

  function checks(m, guide = GUIDE) {
    const live = m.objects.filter((o) => !o.deleted);
    const site = area(m.boundary);
    const plantA = Math.max(0, plantingAreas(m.areas).total - roadPlantingLoss(m).total);   // 현장 도로가 덮은 식재지는 뺌
    const shrubA = m.areas.filter((a) => a.cls === 'shrubmass').reduce((s, a) => s + a.area, 0);
    const trees = live.filter((o) => o.cat === 'tree'), ever = trees.filter((o) => o.evergreen).length;
    const credit = trees.reduce((s, o) => s + creditOf(o), 0), big = trees.filter((o) => creditOf(o) > 1).length;
    const hedges = m.areas.filter((a) => a.cls === 'shrubmass'), labeled = hedges.filter((a) => a.count).length;
    const shrubs = live.filter((o) => o.cat === 'shrub').length + hedges.reduce((s, a) => s + (a.count || Math.round(a.area * guide.shrubDensity.value)), 0);
    // 수량 기준은 의무 조경면적(대지 × 조례 비율)까지만 적용 (조경기준 제7조 제1항). 넘겨 조성한 식재지에는 적용하지 않음
    const duty = site * guide.landscapeRatio.value;
    const needT = Math.ceil(duty * guide.treePerM2.value - 1e-9), needS = Math.ceil(duty * guide.shrubPerM2.value - 1e-9);
    const pav = m.areas.filter((a) => a.cls === 'paving' && a.area >= 2).map((a) => stripWidth(a.pts));
    const lw = lineWalkWidths(m.lines || []), lineW = lw.pairs.map((q) => q.w);
    const narrow = lw.pairs.filter((q) => q.w < guide.walkWidth.value - 1e-9);
    const minA = pav.length ? Math.min(...pav) : null, minL = lineW.length ? Math.min(...lineW) : null;
    // 면(폴리선·해치)으로 그린 포장으로 판정. 선만 있으면 마주 보는 선 사이 거리로 추정하고 '확인'으로 둠 (경계석·줄눈 선이 섞일 수 있음)
    const cf = conflicts(m, guide);
    const cnt = (kind) => cf.filter((c) => c.kind === kind).length;
    const walkOk = cnt('보행 유효폭') ? false : minA != null ? minA >= guide.walkWidth.value - 1e-9 : narrow.length ? null : true;
    const row = (key, value, need, ok, detail) => ({ key, label: guide[key].label, value, need, ok, detail, basis: guide[key].basis, level: guide[key].level });
    return {
      site_m2: r1(site), duty_m2: r1(duty), planting_m2: r1(plantA), shrubmass_m2: r1(shrubA), trees: trees.length, treeCredit: credit, evergreen: ever, shrubs,
      narrowWalks: narrow.map((q) => ({ w: r1(q.w), x: q.x, y: q.y })),
      items: [
        row('landscapeRatio', `${r1(plantA / site * 100)}%`, `${guide.landscapeRatio.value * 100}% 이상`, plantA / site >= guide.landscapeRatio.value, `식재지 ${r1(plantA)}㎡ / 대지 ${r1(site)}㎡${m.boundaryGuessed ? ' (대지 경계 레이어 없음: 도면 범위로 계산)' : ''}`),
        row('treePerM2', credit > trees.length ? `인정 ${credit}주` : `${trees.length}주`, `${needT}주 이상`, credit >= needT, `의무 조경면적 ${r1(duty)}㎡ × ${guide.treePerM2.value}주 · 실수량 ${trees.length}주${big ? `, 큰 나무 ${big}주를 규격으로 2·4·8주 인정` : ''}${credit < needT ? ` · ${needT - credit}주 부족` : ''}${trees.some((o) => !o.spec) ? ` · 규격 표기 없는 ${trees.filter((o) => !o.spec).length}주는 1주로 셈` : ''}`),
        row('shrubPerM2', `${shrubs}주`, `${needS}주 이상`, shrubs >= needS, `${labeled ? `도면 수량 표기 ${labeled}곳` : ''}${labeled && labeled < hedges.length ? ' + ' : ''}${labeled < hedges.length ? `관목군 ${r1(hedges.filter((a) => !a.count).reduce((s, a) => s + a.area, 0))}㎡ × ${guide.shrubDensity.value}주/㎡ 추정` : ''} + 개별 관목${shrubs < needS ? ` · ${needS - shrubs}주 부족` : ''}`),
        row('evergreenRatio', trees.length ? `${r1(ever / trees.length * 100)}%` : '—', `${guide.evergreenRatio.value * 100}% 이상`, !trees.length || ever / trees.length >= guide.evergreenRatio.value - 1e-9, `상록 ${ever}주 / 교목 ${trees.length}주`),
        row('walkWidth', minA != null ? `최소 ${r1(minA)}m` : minL != null ? `선 추정 ${r1(minL)}m` : '—', `${guide.walkWidth.value}m 이상`, walkOk, [pav.length && `포장 면 ${pav.length}곳${m.areas.some((a) => a.hatch) ? ' (해치 포함)' : ''}`, lw.pairs.length && `포장 경계선 ${lw.pairs.length}곳은 마주 보는 선 사이 거리로 추정${narrow.length ? ` · ${guide.walkWidth.value}m 미만 ${narrow.length}곳은 경계석·줄눈 선일 수 있어 도면·현장 확인` : ''}`, !pav.length && !lw.pairs.length && '포장이 면·평행선으로 그려지지 않아 계산 불가', cnt('보행 유효폭') && `시설로 좁아진 곳 ${cnt('보행 유효폭')}`].filter(Boolean).join(' · ')),
        row('buildingClear', cnt('건물 이격') ? `${cnt('건물 이격')}건 미달` : '모두 충족', `${guide.buildingClear.value}m 이상`, !cnt('건물 이격'), '교목 줄기 중심과 건물 외곽선 거리'),
        row('utilityClear', cnt('매설물 이격') ? `${cnt('매설물 이격')}건 미달` : '모두 충족', `${guide.utilityClear.value}m 이상`, !cnt('매설물 이격'), '교목 줄기 중심과 맨홀·매설관 거리'),
        row('treeSpacing', cnt('교목 간격') ? `${cnt('교목 간격')}건 미달` : '모두 충족', `${guide.treeSpacing.value}m 이상`, !cnt('교목 간격'), '교목 줄기 중심 사이 거리'),
      ],
    };
  }

  // ------------------------------------------------------------ DXF 쓰기
  function fmt(v) { return (Math.round(v * 1000) / 1000).toString(); }
  function writer(doc) {
    const modern = doc.entities.some((e) => e.codes.some((c) => c.c === 100)) || (doc.header.$ACADVER && doc.header.$ACADVER.vals[1] > 'AC1009');
    let seed = 0;
    if (modern) {
      doc.P.forEach((p) => { if (p.c === 5 || p.c === 105) { const h = parseInt(p.v.trim(), 16); if (h > seed) seed = h; } });
      if (doc.header.$HANDSEED) seed = Math.max(seed, parseInt(doc.header.$HANDSEED.vals[5], 16) || 0);
    }
    const owner = (doc.entities.find((e) => e.str(330)) || { str: () => null }).str(330);
    const handle = () => (++seed).toString(16).toUpperCase();
    const ent = (type, layer, sub, fields, color) => {
      const L = ['0', type];
      if (modern) { L.push('5', handle()); if (owner) L.push('330', owner); L.push('100', 'AcDbEntity'); }
      L.push('8', layer);
      if (color != null) L.push('62', String(color));
      if (modern && sub) L.push('100', sub);
      fields.forEach(([c, v]) => L.push(String(c), String(v)));
      if (modern && type === 'TEXT') L.push('100', 'AcDbText');
      return L;
    };
    return {
      modern, owner,
      line: (layer, a, b, color) => ent('LINE', layer, 'AcDbLine', [[10, fmt(a[0])], [20, fmt(a[1])], [30, 0], [11, fmt(b[0])], [21, fmt(b[1])], [31, 0]], color),
      circle: (layer, c, r, color) => ent('CIRCLE', layer, 'AcDbCircle', [[10, fmt(c[0])], [20, fmt(c[1])], [30, 0], [40, fmt(r)]], color),
      text: (layer, p, h, s, color) => ent('TEXT', layer, 'AcDbText', [[10, fmt(p[0])], [20, fmt(p[1])], [30, 0], [40, fmt(h)], [1, s]], color),
      insert: (layer, name, p) => ent('INSERT', layer, 'AcDbBlockReference', [[2, name], [10, fmt(p[0])], [20, fmt(p[1])], [30, 0]]),
      layer: (name, color) => {
        if (doc.layers.some((l) => l.name === name)) return [];
        const base = doc.layers.find((l) => l.name === '0') || doc.layers[0];
        if (modern && base) {
          // 기존 레이어 레코드를 복사해 이름·색·핸들만 바꿈 (플롯 스타일 등 필수 코드 유지)
          const L = [];
          for (let i = base.start; i < base.end; i++) {
            const p = doc.P[i];
            if (p.c === 5) L.push('5', handle());
            else if (p.c === 2) L.push('2', name);
            else if (p.c === 62) L.push('62', String(color));
            else L.push(String(p.c), p.v.trim());
          }
          return L;
        }
        return ['0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS'];
      },
      seed: () => seed,
    };
  }

  // 원본 줄 배열에서 엔티티 단위로 고쳐 쓴 새 DXF 문자열
  function exportDxf(doc, model, changes, opts = {}) {
    const mode = opts.mode || 'revised';   // 'revised' 수정 도면 | 'asbuilt' 준공도면
    const cur = applyChanges(model, changes);
    const W = writer(doc), inv = 1 / model.scale, U = (v) => v * inv;
    const byEnt = new Map(cur.objects.filter(o => o.ent != null && !o.byLabel).map(o => [o.ent, o]));
    const replacedLeaders = new Set(cur.objects.filter(o => o.byLabel && o.ent != null && (o.deleted || o.moved)).map(o => o.ent));
    const REV = 'REV-현장변경', ABL = '준공-표기';
    const out = [];
    const emit = (pairs) => { for (let k = 0; k < pairs.length; k += 2) out.push(pairs[k].length < 3 ? pairs[k].padStart(3, ' ') : pairs[k], pairs[k + 1]); };
    const L = doc.lines;
    const E = doc.sections.ENTITIES;
    const lt = doc.layerTable;
    const blockFor = (type) => { const o = model.objects.find((q) => q.type === type && q.block); return o ? o.block : null; };
    const added = cur.objects.filter(o => !o.deleted && (o.origin === 'field' || (o.byLabel && replacedLeaders.has(o.ent)))).map(o => {
      const block = o.origin === 'field' && o.cat !== 'obstacle' ? blockFor(o.type) : null;
      const layer = block ? model.objects.find(q => q.type === o.type && q.block === block).layer : fieldLayer(o.type);
      return { o, layer, block };
    });
    const date = opts.date || new Date().toISOString().slice(0, 10);
    const ext = model.ext, tx = U(ext[2] + 3), th = U(0.6);
    const roadsOut = (cur.roads || []).filter((r) => r.origin === 'field' && !r.deleted), roadLayer = (r) => `현장-도로-${r.kind}`;
    let i = 0;
    const P = doc.P;
    // 헤더 핸들 시드 갱신은 마지막에
    let seedLine = null;
    if (W.modern && doc.header.$HANDSEED) seedLine = P[doc.header.$HANDSEED.idx + 1].li + 1;
    const copy = (from, to) => { for (let k = from; k < to; k++) out.push(L[k]); };
    // 1) 엔티티 앞까지: 레이어 표에 새 레이어 추가
    const firstEnt = P[E.start + 2] ? P[E.start + 2].li : P[E.end].li;
    if (lt) {
      copy(0, P[lt.end].li);
      if (mode === 'revised') emit(W.layer(REV, 1));
      if (mode === 'asbuilt') emit(W.layer(ABL, 5));
      const knownLayers = new Set(doc.layers.map(l => l.name.toLowerCase()));
      for (const r of roadsOut) { const nm = roadLayer(r); if (!knownLayers.has(nm.toLowerCase())) { emit(W.layer(nm, 8)); knownLayers.add(nm.toLowerCase()); } }
      for (const { o, layer, block } of added) {
        for (const name of (!block && o.cat === 'facility' ? [layer, `${layer}-Name`] : [layer])) {
          if (knownLayers.has(name.toLowerCase())) continue;
          emit(W.layer(name, o.cat === 'obstacle' ? 6 : 7));
          knownLayers.add(name.toLowerCase());
        }
      }
      i = P[lt.end].li;
    }
    copy(i, firstEnt);
    // 2) 엔티티: 이동은 좌표만, 삭제는 빼고, 나머지는 그대로
    doc.entities.forEach((e, ei) => {
      const o = byEnt.get(ei);
      const a = P[e.start].li, b = e.end < P.length ? P[e.end].li : L.length;
      if (replacedLeaders.has(ei) || (o && o.deleted)) return;
      if (o && (o.x !== o.x0 || o.y !== o.y0)) {
        const seg = L.slice(a, b);
        const mainLen = P[e.mainEnd] ? P[e.mainEnd].li - a : seg.length;
        let dx = false, dy = false;
        for (let k = 2; k < mainLen; k += 2) {
          const c = parseInt(seg[k], 10);
          if (c === 10 && !dx) { seg[k + 1] = fmt(U(o.x)); dx = true; }
          else if (c === 20 && !dy) { seg[k + 1] = fmt(U(o.y)); dy = true; }
        }
        out.push(...seg);
      } else copy(a, b);
    });
    // 3) 현장 추가 객체
    for (const { o, layer, block } of added) {
      if (block) emit(W.insert(layer, block, [U(o.x), U(o.y)]));
      else if (o.cat === 'facility') {   // 블록 없는 시설: 중심 원(다시 읽을 때 위치 유지) + 외곽선 + 이름
        emit(W.circle(layer, [U(o.x), U(o.y)], U(Math.min(o.w, o.d) / 2)));
        const cs = corners(o);
        cs.forEach((c, k) => emit(W.line(layer, [U(c[0]), U(c[1])], [U(cs[(k + 1) % 4][0]), U(cs[(k + 1) % 4][1])])));
        emit(W.text(`${layer}-Name`, [U(o.x - Math.min(o.w, 2.4) / 2), U(o.y - 0.15)], U(0.3), `${o.id} ${o.label}`));
      }
      else emit(W.circle(layer, [U(o.x), U(o.y)], U(o.r || Math.max(o.w, o.d) / 2), o.cat === 'obstacle' ? 6 : null));
      if (o.cat === 'obstacle') emit(W.text(layer, [U(o.x + (o.r || 0.5) + 0.2), U(o.y)], U(0.35), `${o.id} ${o.label} (현장 확인 ${date})`));
    }
    // 3-1) 현장 도로: 중심선 + 양쪽 가장자리 선 (꺾인 점은 두 변의 오프셋 선을 만나는 점으로) + 이름
    for (const r of roadsOut) {
      const nm = roadLayer(r), P2 = r.pts, h = r.w / 2;
      const off = (sg) => P2.map((p, k) => {
        const n0 = k > 0 ? nrm(P2[k - 1], p) : null, n1 = k < P2.length - 1 ? nrm(p, P2[k + 1]) : null;
        let nx = (n0 ? n0[0] : 0) + (n1 ? n1[0] : 0), ny = (n0 ? n0[1] : 0) + (n1 ? n1[1] : 0); const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
        const cosv = n0 && n1 ? Math.max(0.35, nx * n0[0] + ny * n0[1]) : 1;   // 꺾인 점: 오프셋 선이 만나게 (아주 뾰족하면 제한)
        return [p[0] + sg * nx * h / cosv, p[1] + sg * ny * h / cosv];
      });
      for (const line of [P2, off(1), off(-1)]) for (let k = 1; k < line.length; k++) emit(W.line(nm, [U(line[k - 1][0]), U(line[k - 1][1])], [U(line[k][0]), U(line[k][1])]));
      const mid = P2[Math.floor((P2.length - 1) / 2)];
      emit(W.text(nm, [U(mid[0] + h + 0.3), U(mid[1])], U(0.5), `${r.id} ${r.label} 폭 ${r.w}m`));
      if (mode === 'revised') emit(W.text(REV, [U(mid[0] - h - 1.5), U(mid[1])], U(0.45), r.rev.map((n) => `R${n}`).join(','), 1));
    }
    // 4) 수정 도면: 변경 표시와 변경 내역 / 준공도면: 표제와 수량표
    if (mode === 'revised') {
      for (const o of cur.objects) {
        if (!o.rev.length) continue;
        const tag = o.rev.map((n) => `R${n}`).join(',');
        const rr = Math.max(o.r || Math.max(o.w, o.d) / 2, 0.6) + 0.4;
        if (o.deleted) {
          emit(W.line(REV, [U(o.x - rr), U(o.y - rr)], [U(o.x + rr), U(o.y + rr)], 1));
          emit(W.line(REV, [U(o.x - rr), U(o.y + rr)], [U(o.x + rr), U(o.y - rr)], 1));
        } else {
          if (o.x !== o.x0 || o.y !== o.y0) emit(W.line(REV, [U(o.x0), U(o.y0)], [U(o.x), U(o.y)], 1));
          emit(W.circle(REV, [U(o.x), U(o.y)], U(rr), 1));
        }
        emit(W.text(REV, [U(o.x + rr * 0.75), U(o.y + rr * 0.75)], U(0.45), tag, 1));
      }
      const rows = changeRows(model, changes);
      emit(W.text(REV, [tx, U(ext[3])], U(0.8), `현장 변경 내역 (${date} · ${rows.length}건)`, 1));
      rows.forEach((r, k) => emit(W.text(REV, [tx, U(ext[3] - 1.4 - k * 0.9)], th, r.line, 1)));
    } else {
      const sm = opts.summary || asbuiltRows(cur, changes.length);
      emit(W.text(ABL, [tx, U(ext[3])], U(0.8), sm.title.replace('{date}', date), 5));
      const rows = sm.rows;
      rows.forEach((s, k) => emit(W.text(ABL, [tx, U(ext[3] - 1.4 - k * 0.9)], th, s, 5)));
    }
    // 5) ENDSEC부터 끝까지
    copy(P[E.end].li, L.length);
    // 핸들 시드
    if (seedLine != null) out[seedLine] = (W.seed() + 1).toString(16).toUpperCase();  // 헤더는 그대로 복사돼 줄 번호가 같음
    return out.join('\r\n') + '\r\n';
  }

  // 준공 수량표: 전체 단지 기준
  function asbuiltRows(cur, nChanges) {
    const ck = checks(cur);
    const tally = {};
    cur.objects.filter((o) => !o.deleted && o.cat !== 'obstacle').forEach((o) => { const k = o.spec ? `${o.label} ${o.spec}` : o.label; tally[k] = (tally[k] || 0) + 1; });
    return {
      title: `준공도면 · {date} · 현장 변경 ${nChanges}건 반영`,
      rows: [`교목 ${ck.trees}주 (상록 ${ck.evergreen}주)`, `관목 ${ck.shrubs}주`, `식재지 ${ck.planting_m2}㎡ / 대지 ${ck.site_m2}㎡`,
        ...Object.entries(tally).map(([k, v]) => `${k} ${v}`), ...cur.objects.filter((o) => o.cat === 'obstacle' && o.origin === 'field').map((o) => `현장 확인 장애물 ${o.id} ${o.label}`)],
    };
  }
  // 여러 도면: 바뀐 객체가 있는 도면마다 따로 고쳐 씀. 현장 추가 객체는 같은 종류가 가장 많은 도면에 넣음
  function exportSet(docs, model, changes, opts = {}) {
    const cur = applyChanges(model, changes);
    const src = new Map(cur.objects.map((o) => [o.id, o.src || 0]));
    const cnt = (f) => docs.map((_, i) => model.objects.filter((o) => (o.src || 0) === i && f(o)).length);
    const argmax = (a) => a.indexOf(Math.max(...a));
    const target = (cat) => { const c = cnt((o) => o.cat === cat); return Math.max(...c) > 0 ? argmax(c) : argmax(cnt(() => true)); };
    cur.objects.forEach((o) => { if (o.origin === 'field') src.set(o.id, target(o.cat === 'shrub' ? 'tree' : o.cat)); });
    (cur.roads || []).forEach((r) => src.set(r.id, target('facility')));   // 현장 도로는 시설 도면에
    const summary = opts.mode === 'asbuilt' ? asbuiltRows(cur, changes.length) : null;
    const out = [];
    docs.forEach((d, i) => {
      const mine = changes.filter((c) => src.get(c.id) === i);
      if (!mine.length && !(opts.mode === 'asbuilt' && i === target('tree'))) return;
      const info = (model.docs && model.docs[i]) || { scale: model.scale };
      let sub = { ...model, scale: info.scale, objects: model.objects.filter((o) => (o.src || 0) === i) }, ch = mine;
      const xf = info.xf;
      if (xf && (xf.dx || xf.dy || xf.s !== 1)) {   // 외부참조로 옮겨 놓은 도면: 원래 좌표로 되돌려 씀
        const fx = (x) => (x - xf.dx) / xf.s, fy = (y) => (y - xf.dy) / xf.s;
        sub.objects = sub.objects.map((o) => ({ ...o, x: fx(o.x), y: fy(o.y), x0: fx(o.x0), y0: fy(o.y0), r: o.r && o.r / xf.s, w: o.w / xf.s, d: o.d / xf.s }));
        sub.ext = [fx(model.ext[0]), fy(model.ext[1]), fx(model.ext[2]), fy(model.ext[3])];
        ch = mine.map((c) => ({ ...c, x: c.x == null ? c.x : fx(c.x), y: c.y == null ? c.y : fy(c.y), ...(c.pts ? { pts: c.pts.map(([x, y]) => [fx(x), fy(y)]), w: (c.w || ROAD_KINDS[c.kind]?.w || 0) / xf.s } : {}) }));
      }
      out.push({ name: d.name, text: exportDxf(d.doc, sub, ch, { ...opts, summary }), enc: d.doc.enc, n: mine.length });
    });
    return out;
  }

  function changeRows(model, changes) {
    const cur = applyChanges(model, changes);
    const byId = new Map(cur.objects.map((o) => [o.id, o]));
    const o0 = new Map(model.objects.map((o) => [o.id, o]));
    return changes.map((c) => {
      const o = byId.get(c.id) || {};
      const base = o0.get(c.id);
      let what;
      const rd = c.op === 'road' || (cur.roads || []).some((q) => q.id === c.id) ? (cur.roads || []).find((q) => q.id === c.id) || {} : null;
      if (rd) what = c.op === 'road' ? `${rd.label} 추가 (길이 ${r2(roadLen(rd.pts || []))}m · 폭 ${rd.w}m)` : `${rd.label} 삭제`;
      else if (c.op === 'add') what = `${o.label} 추가 (${r2(c.x)}, ${r2(c.y)})`;
      else if (c.op === 'delete') what = `${o.label} 삭제`;
      else {
        const from = base ? [base.x0, base.y0] : [c.fx, c.fy];
        what = `${o.label} 이동 ${r2(Math.hypot(c.x - from[0], c.y - from[1]))}m`;
      }
      const line = [`R${c.n} ${c.id} ${what}`, c.reason, c.by, c.approved ? '승인' : '검토중'].filter(Boolean).join(' · ');
      return { n: c.n, id: c.id, op: c.op, what, reason: c.reason || '', by: c.by || '', at: c.at || '', approved: !!c.approved, line };
    });
  }

  // 받침 있으면 '과', 없으면 '와'
  function wa(w) { const c = String(w).charCodeAt(String(w).length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '과' : '와'; }
  // 충돌 없는 가장 가까운 자리 (0.5m 격자, 최대 5m)
  // avoid(o): 화면 쪽 판정(규칙 배치 시설·현장 자료와 겹침)을 함께 피할 때. 옮긴 객체를 받아 겹치면 true
  function nearestClear(m, id, guide = GUIDE, max = 5, avoid = null) {
    const o = m.objects.find((q) => q.id === id); if (!o) return null;
    let best = null;
    for (let dx = -max; dx <= max; dx += 0.5) for (let dy = -max; dy <= max; dy += 0.5) {
      const d = Math.hypot(dx, dy); if (!d || (best && d >= best.d)) continue;
      if (!inPoly([o.x + dx, o.y + dy], m.boundary)) continue;
      if (moveCheck(m, id, o.x + dx, o.y + dy, guide).length) continue;
      if (avoid && avoid({ ...o, x: o.x + dx, y: o.y + dy })) continue;
      best = { x: r1(o.x + dx), y: r1(o.y + dy), d: r1(d) };
    }
    return best;
  }
  // ------------------------------------------------------------ 놓기 전 확인과 빈 자리 찾기
  function newObj(m, type, x, y) {
    const t = TYPES[type];
    const o = { id: '_NEW', type, cat: t.cat, label: t.label, r: t.r, w: t.w, d: t.d, h: t.h, rot: 0, evergreen: !!t.evergreen, origin: 'field', x, y, x0: x, y0: y, moved: false, deleted: false, rev: [] };
    if (isRound(o)) { o.w = 2 * o.r; o.d = 2 * o.r; }
    return o;
  }
  // 이 자리에 놓으면 생기는 충돌 (원래 있던 충돌은 빼고)
  function placeCheck(m, type, x, y, guide = GUIDE) {
    const o = newObj(m, type, x, y);
    const mm = { ...m, objects: [...m.objects, o] };
    return conflicts(mm, guide, '_NEW').filter((c) => c.a === '_NEW' || c.b === '_NEW').map((c) => ({ ...c, msg: c.msg.replace(/_NEW /g, '') }));
  }
  function moveCheck(m, id, x, y, guide = GUIDE) {
    const mm = { ...m, objects: m.objects.map((o) => (o.id === id ? { ...o, x, y, moved: true } : o)) };
    return conflicts(mm, guide, id).filter((c) => c.a === id || c.b === id);
  }
  // 빈 자리: zone 'planting' 식재지 안 | 'lawn' 포장·식재지 밖 잔디 | 'any'. near: {x, y, min, max}로 거리 제한
  // 빈 자리: zone 'planting' 식재지 안 | 'lawn' 포장·식재지 밖 잔디 | 'any'. near: {x, y, min, max}로 거리 제한
  function findSpots(m, type, n, opts = {}, guide = GUIDE) {
    const T = TYPES[type], zone = opts.zone || (T.cat === 'facility' ? 'lawn' : 'planting');
    const plant = m.areas.filter((a) => a.cls === 'planting'), pav = m.areas.filter((a) => a.cls === 'paving' || a.cls === 'shrubmass' || a.cls === 'building');
    const walk = [...m.areas.filter((a) => a.cls === 'paving'), ...m.lines.filter((l) => l.cls === 'paving').map((l) => ({ pts: l.pts, open: true }))], bld = m.areas.filter((a) => a.cls === 'building');
    let [x0, y0, x1, y1] = bbOf(m.boundary);
    if (opts.near) { x0 = Math.max(x0, opts.near.x - opts.near.max); x1 = Math.min(x1, opts.near.x + opts.near.max); y0 = Math.max(y0, opts.near.y - opts.near.max); y1 = Math.min(y1, opts.near.y + opts.near.max); }
    // 넓은 단지는 격자를 키워 후보 수를 2만 개 안쪽으로
    const step = Math.max(opts.step || 0.5, Math.ceil(Math.sqrt(((x1 - x0) * (y1 - y0)) / 20000) * 2) / 2);
    const half = T.w ? Math.max(T.w, T.d) / 2 : 0, gap = opts.pathGap || 1.5;
    const pref = T.cat === 'tree' ? 2.6 : T.cat === 'shrub' ? 0.6 : 2.5, dminOk = T.cat === 'tree' ? 0.3 : pref * 0.5;
    const ref = opts.near || { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const CELL = 8, key = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    const grid = new Map(), addG = (o) => { const k = key(o.x, o.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); };
    m.objects.forEach((o) => { if (!o.deleted && o.cat !== 'obstacle') addG(o); });
    const neighbour = (x, y) => {
      let d = Infinity; const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(`${gx + i},${gy + j}`) || []) d = Math.min(d, Math.hypot(o.x - x, o.y - y) - (o.r || Math.max(o.w, o.d) / 2));
      return d;
    };
    const out = [];
    let cur = m;
    for (let k = 0; k < n; k++) {
      let best = null;
      for (let x = x0 + 0.5; x <= x1 - 0.5; x += step) for (let y = y0 + 0.5; y <= y1 - 0.5; y += step) {
        const p = [x, y];
        if (opts.near) { const d = Math.hypot(x - opts.near.x, y - opts.near.y); if (d < (opts.near.min || 0) || d > opts.near.max) continue; }
        if (!inPoly(p, m.boundary)) continue;
        if (zone === 'planting' && !plant.some((a) => inArea(p, a))) continue;
        if (zone === 'lawn' && (pav.some((a) => inArea(p, a)) || plant.some((a) => inArea(p, a)))) continue;
        if (zone === 'lawn' && T.w) {   // 큰 시설: 네 모서리도 포장·관목군·건물·식재지 밖
          const cs = corners({ ...T, x, y, rot: 0 });
          if (cs.some((c) => pav.some((a) => inArea(c, a)) || plant.some((a) => inArea(c, a)))) continue;
        }
        if (opts.nearBuilding != null) { let d = Infinity; for (const a of bld) if (inBB(p, bbA(a), opts.nearBuilding)) d = Math.min(d, edgeDist(p, a.pts)); if (!(d <= opts.nearBuilding)) continue; }
        if (zone === 'lawn' && walk.length) {   // 시설은 보행로 옆 (큰 시설은 가장자리 기준)
          let pavD = Infinity; for (const a of walk) if (inBB(p, bbA(a), gap + half)) pavD = Math.min(pavD, edgeDist(p, a.pts, !a.open));
          if (pavD - half > gap) continue;
        }
        // 이웃과 알맞은 간격(pref)에 가까운 곳, 같으면 기준점에 가까운 곳
        const dmin = neighbour(x, y);
        if (dmin < dminOk) continue;
        const score = -Math.abs(Math.min(dmin, 8) - pref) * 10 - Math.hypot(x - ref.x, y - ref.y) * 0.05;
        if (best && score <= best.score) continue;
        if (placeCheck(cur, type, x, y, guide).length) continue;
        if (opts.avoid && opts.avoid({ ...T, type, x, y, rot: 0 })) continue;   // 규칙 배치 시설(소방구역 등)·현장 자료와 겹치는 자리
        best = { x: r1(x), y: r1(y), score };
      }
      if (!best) break;
      out.push({ x: best.x, y: best.y });
      const o = newObj(cur, type, best.x, best.y); o.id = `_S${k}`;
      cur = { ...cur, objects: [...cur.objects, o] }; addG(o);
    }
    return out;
  }

  // ------------------------------------------------------------ 거주자 옵션 → 추천
  const PROFILE = {
    // 주 연령대: 발표 피드백 (12-08) · 고령 입주민은 식재보다 앉아 쉬는 공간을 선호할 수 있음 → 주민 투표 연령대 집계로 확인
    age: { label: '주 연령대', one: true, opts: [['young', '청년·신혼'], ['family', '자녀 양육'], ['middle', '중장년'], ['senior', '고령']] },
    region: { label: '거주 지역', one: true, opts: [['urban', '도심'], ['suburb', '교외'], ['coast', '해안'], ['hill', '산자락']] },
    floor: { label: '주로 보는 층', one: true, opts: [['low', '저층 1~3층'], ['mid', '중층 4~10층'], ['high', '고층 11층 이상']] },
    // 단지 종류별 층 선택지와 시점 층수
    floorBy: {
      apt: { label: '주로 보는 층', opts: [['low', '저층 1~3층', 2], ['mid', '중층 4~10층', 7], ['high', '고층 11층 이상', 15]] },
      mall: { label: '보는 위치', opts: [['low', '1층 매장 앞', 1], ['mid', '2층 테라스', 2]] },
      villa: { label: '보는 위치', opts: [['low', '1층 거실', 1], ['mid', '2층 창', 2]] },
    },
    near: { label: '인근 시설', opts: [['school', '초등학교'], ['park', '공원'], ['shops', '상가'], ['station', '지하철역'], ['river', '하천']] },
    life: { label: '생활 방식', opts: [['pet', '반려동물'], ['kids', '어린이'], ['senior', '고령자'], ['walk', '운동·산책'], ['quiet', '조용한 휴식'], ['night', '야간 산책'], ['smoke', '흡연 분리']] },
  };
  // extra.avoid: findSpots에 넘겨 규칙 배치 시설·현장 자료와 겹치는 자리를 뺌
  function advise(m, prof = {}, guide = GUIDE, extra = {}) {
    const ck = checks(m, guide), it = Object.fromEntries(ck.items.map((i) => [i.key, i]));
    const has = (k, v) => (Array.isArray(prof[k]) ? prof[k].includes(v) : prof[k] === v);
    const live = m.objects.filter((o) => !o.deleted);
    const out = [];
    const addAct = (type, spots, reason) => (spots.length ? { kind: 'add', type, spots, reason } : null);
    const plantA = ck.planting_m2;
    const have = ck.treeCredit != null ? ck.treeCredit : ck.trees;
    const needT = Math.ceil(ck.duty_m2 * guide.treePerM2.value - 1e-9) - have;
    if (needT > 0) {
      const evShort = (ck.evergreen) / (ck.trees + needT) < guide.evergreenRatio.value;
      const type = evShort ? 'conifer' : 'tree', first = Math.min(needT, 6);
      out.push({ key: 'trees', tag: '기준', title: needT > first ? `교목 인정 수량 ${needT}주 부족 → 우선 빈 자리 ${first}곳에 ${TYPES[type].label}` : `교목 ${needT}주 부족 → 식재지 빈 자리에 ${TYPES[type].label} ${needT}주`,
        why: `의무 조경면적 ${ck.duty_m2}㎡ × ${guide.treePerM2.value}주 = ${have + needT}주 필요, 현재 인정 ${have}주 (실수량 ${ck.trees}주)${needT > first ? ' · 남은 수량은 큰 규격(수고 4m 이상) 교목으로 바꾸면 1주를 2~8주로 인정받아 줄일 수 있음' : ''}`, act: addAct(type, findSpots(m, type, first, {}, guide), '기준: 교목 수량') });
    }
    const kind = prof.kind || 'apt';
    const age = prof.age || null, can0 = (t) => TYPES[t].kinds.includes(kind);
    const ageWhy = '연령대별 선호는 주민 투표의 연령대 집계로 확인';
    if (age === 'senior' && can0('shelter')) {
      const sp = findSpots(m, 'shelter', 1, { avoid: extra.avoid, zone: 'lawn' }, guide);
      out.push({ key: 'age-senior', tag: '고령', title: '식재보다 앉아 쉬는 곳 먼저: 보행로 옆 잔디에 그늘 파고라 1곳', why: `고령 입주민은 걷다가 쉬는 그늘·벤치를 식재보다 먼저 찾는 경우가 많음. 보행로와 단차 없이 연결 · ${ageWhy}`, act: addAct('shelter', sp, '옵션: 고령 휴게 그늘') });
    }
    if (age === 'young' && can0('picnic')) {
      const sp = findSpots(m, 'picnic', 1, { avoid: extra.avoid, zone: 'lawn' }, guide);
      out.push({ key: 'age-young', tag: '청년·신혼', title: '잔디에 피크닉 테이블 1곳 · 반려동물 동선 검토', why: `모임·야외 식사와 반려동물 산책 수요 · ${ageWhy}`, act: addAct('picnic', sp, '옵션: 청년·신혼 모임') });
    }
    if (age === 'middle') out.push({ key: 'age-middle', tag: '중장년', title: '단지 순환 산책 동선과 운동 거점 확인', why: `아침·저녁 걷기와 가벼운 운동 수요 · ${ageWhy}` });
    if (age === 'family') out.push({ key: 'age-family', tag: '자녀 양육', title: '놀이터 그늘과 보호자 대기 벤치 확인', why: `여름철 놀이시설 그늘, 보호자 시야 확보 · ${ageWhy}` });
    const fl = (PROFILE.floorBy[kind] || PROFILE.floorBy.apt).opts.find((o) => o[0] === prof.floor);
    const bld = m.areas.filter((a) => a.cls === 'building');
    const nearB = (o, d) => bld.some((a) => (inPoly([o.x, o.y], a.pts) ? 0 : edgeDist([o.x, o.y], a.pts)) <= d);
    if (kind === 'apt') {
      if (has('floor', 'low')) {
        const sp = findSpots(m, 'conifer', 2, { avoid: extra.avoid, zone: 'planting', nearBuilding: 12 }, guide);
        out.push({ key: 'low', tag: '저층', title: '1~3층 창 앞 시선 차단: 건물 가까운 식재지에 상록교목 2주', why: '저층 세대는 사생활 보호와 겨울철에도 유지되는 차폐가 중요', act: addAct('conifer', sp, '옵션: 저층 시선 차단'), view: 2 });
      }
      if (has('floor', 'mid')) out.push({ key: 'mid', tag: '중층', title: '7층 높이에서 보이는 모습 확인', why: '중층은 수관 윗면과 포장 패턴이 함께 보임', view: 7 });
      if (has('floor', 'high')) out.push({ key: 'high', tag: '고층', title: '15층 높이에서 내려다본 수관·포장 패턴 확인', why: '고층 세대는 위에서 보는 녹지 비율과 수관 연결이 중요', view: 15 });
    } else if (kind === 'mall') {
      const front = live.filter((o) => o.cat === 'tree' && nearB(o, 3)).length;
      out.push({ key: 'mall', tag: '상가 단지', title: front ? `매장 전면 3m 안 교목 ${front}주: 간판·진열창 가림 검토` : '매장 전면 3m 안 교목 없음: 간판·진열창 시야 확보', why: '매장 앞은 시야와 보행 공간이 우선. 그늘은 차양·파고라로 보완' });
      const sp = findSpots(m, 'bench', 2, { avoid: extra.avoid, zone: 'lawn' }, guide);
      out.push({ key: 'mall-rest', tag: '상가 단지', title: '이용객 대기용 벤치 2개', why: '매장 이용객과 보행 동선이 겹치지 않는 잔디 쪽', act: addAct('bench', sp, '옵션: 상가 이용객 휴식') });
      if (fl) out.push({ key: 'mall-view', tag: fl[1], title: `${fl[1]}에서 보이는 모습 확인`, why: '매장 쪽에서 본 조경 시야', view: fl[2] });
    } else {
      const sp = findSpots(m, 'shrub', 4, { avoid: extra.avoid, zone: 'planting', nearBuilding: 6 }, guide);
      out.push({ key: 'villa', tag: '주택 정원', title: '집 앞 식재지에 관목 4주로 낮은 생울타리', why: '대지 경계 울타리 안쪽으로 사생활 보호, 높이 1m 안팎으로 시야는 열어 둠', act: addAct('shrub', sp, '옵션: 주택 정원 생울타리') });
      if (fl) out.push({ key: 'villa-view', tag: fl[1], title: `${fl[1]}에서 정원 보기`, why: '거실·창에서 보이는 정원 구성 확인', view: fl[2] });
    }
    if (has('region', 'coast')) out.push({ key: 'coast', tag: '해안', title: '내염성 수종 권장: 해송·사철나무·돈나무', why: '바닷바람의 염분 피해. 상록교목 표기 수종 검토' });
    if (has('region', 'urban')) out.push({ key: 'urban', tag: '도심', title: '미세먼지 저감·차음 수종 권장: 느티나무·이팝나무·측백 생울타리', why: '도로 소음과 미세먼지 노출' });
    if (has('region', 'hill')) out.push({ key: 'hill', tag: '산자락', title: '주변 산림과 이어지는 향토수종 권장: 산딸나무·때죽나무', why: '주변 경관 연속성, 관리 부담 감소' });
    if (has('region', 'suburb')) out.push({ key: 'suburb', tag: '교외', title: '잔디 마당과 시야 열린 배치 유지', why: '개방감 선호. 관목 높이 1m 이하 권장' });
    if (has('near', 'school')) {
      const w = it.walkWidth.value;
      out.push({ key: 'school', tag: '초등학교', title: `통학 동선 보행폭 2m 이상 · 현재 ${w}`, why: '등하교 시간 보행 집중. 교차 지점 관목 0.6m 이하로 시야 확보' });
    }
    if (has('near', 'park')) out.push({ key: 'park', tag: '공원', title: '공원 쪽 출입구에 그늘 교목으로 연결 동선', why: '단지 밖 녹지와 이어지는 산책 동선' });
    if (has('near', 'shops')) {
      const sp = findSpots(m, 'conifer', 2, { avoid: extra.avoid, zone: 'planting' }, guide);
      out.push({ key: 'shops', tag: '상가', title: '상가 쪽 소음·시선 차폐용 상록교목 2주', why: '상가 이용객 시선과 소음 차단', act: addAct('conifer', sp, '옵션: 상가 차폐') });
    }
    const can = (t) => TYPES[t].kinds.includes(prof.kind || 'apt');
    if (has('near', 'station')) {
      const sp = can('bike') ? findSpots(m, 'bike', 1, { avoid: extra.avoid, zone: 'lawn' }, guide) : [];
      out.push({ key: 'station', tag: '지하철역', title: sp.length ? '보행로 옆 자전거 보관대 1곳' : '역 방향 출입구 근처 자전거 보관대 공간 검토', why: '역 이용 동선. 보행폭을 줄이지 않는 위치', act: addAct('bike', sp, '옵션: 역 이용 자전거') });
    }
    if (has('near', 'river')) out.push({ key: 'river', tag: '하천', title: '빗물 침투 녹지(빗물정원) 검토', why: '하천 방향 우수 유출 저감' });
    const play = live.find((o) => o.type === 'play');
    if ((has('life', 'kids') || age === 'family') && play) {
      const sp = findSpots(m, 'tree', 2, { avoid: extra.avoid, zone: 'any', near: { x: play.x, y: play.y, min: 3.5, max: 9 } }, guide);
      out.push({ key: 'kids', tag: '어린이', title: '놀이터 주변 그늘 교목 2주', why: '여름철 놀이시설 표면 온도 저감, 보호자 대기 그늘', act: addAct('tree', sp, '옵션: 놀이터 그늘') });
    }
    if (has('life', 'senior') || age === 'senior') {
      const benches = live.filter((o) => o.type === 'bench').length;
      const walkLen = m.areas.filter((a) => a.cls === 'paving').reduce((s, a) => s + perimeter(a.pts) / 2, 0);
      const need = Math.max(0, Math.ceil(walkLen / 30) - benches);
      const sp = need ? findSpots(m, 'bench', Math.min(need, 3), { avoid: extra.avoid, zone: 'lawn' }, guide) : [];
      if (!walkLen) out.push({ key: 'senior', tag: '고령자', title: '보행로가 면으로 그려지지 않아 벤치 간격 검토 불가', why: '포장 레이어를 닫힌 선으로 그리거나 레이어 구분에서 포장으로 지정하면 30m 간격 검토' });
      else out.push({ key: 'senior', tag: '고령자', title: need ? `쉬어 갈 벤치 ${Math.min(need, 3)}개 추가 (보행로 약 ${Math.round(walkLen)}m, 30m마다 1개 기준)` : `벤치 ${benches}개 · 보행로 약 ${Math.round(walkLen)}m로 30m마다 1개 충족`, why: '고령자 보행 중 휴식 간격', act: addAct('bench', sp, '옵션: 고령자 휴식') });
    }
    if (has('life', 'pet')) {
      const far = play ? { x: play.x, y: play.y, min: 8, max: 60 } : null;
      const dp = can('dogpark') ? findSpots(m, 'dogpark', 1, { avoid: extra.avoid, zone: 'lawn', near: far || undefined }, guide) : [];
      const dk = !dp.length && can('drink') ? findSpots(m, 'drink', 1, { avoid: extra.avoid, zone: 'lawn', near: far || undefined }, guide) : [];
      out.push({ key: 'pet', tag: '반려동물', title: dp.length ? '놀이터와 떨어진 잔디에 반려견 놀이터 1곳' : '놀이터와 떨어진 잔디 동선에 음수대·배변봉투함', why: '어린이 시설과 동선 분리, 잔디 훼손 관리', act: dp.length ? addAct('dogpark', dp, '옵션: 반려견 놀이터') : addAct('drink', dk, '옵션: 반려동물 음수대') });
    }
    if (has('life', 'walk') || age === 'middle') {
      const walkLen = m.areas.filter((a) => a.cls === 'paving').reduce((s, a) => s + perimeter(a.pts) / 2, 0);
      const sp = findSpots(m, 'fitness', 1, { avoid: extra.avoid, zone: 'lawn' }, guide);
      out.push({ key: 'walk', tag: '운동·산책', title: `산책 동선 약 ${Math.round(walkLen)}m · 운동기구 1곳 추가`, why: '짧은 순환 동선에 운동 거점', act: addAct('fitness', sp, '옵션: 운동 거점') });
    }
    if (has('life', 'night')) {
      const walkLen = m.areas.filter((a) => a.cls === 'paving').reduce((s, a) => s + perimeter(a.pts) / 2, 0);
      const lamps = live.filter((o) => o.type === 'lamp').length, need = Math.max(0, Math.ceil(walkLen / 25) - lamps);
      const sp = need && can('lamp') ? findSpots(m, 'lamp', Math.min(need, 4), { avoid: extra.avoid, zone: 'lawn' }, guide) : [];
      out.push({ key: 'night', tag: '야간 산책', title: need ? `보안등 ${Math.min(need, 4)}개 추가 (보행로 약 ${Math.round(walkLen)}m, 지금 ${lamps}개)` : `보안등 ${lamps}개 · 보행로 약 ${Math.round(walkLen)}m 기준 충분`,
        why: '퇴근 뒤 산책·반려견 산책 요구. 25m 간격은 검토용 가정값이라 조명 설계 기준으로 다시 확인', act: addAct('lamp', sp, '옵션: 야간 보행 조명') });
    }
    if (has('life', 'smoke')) {
      out.push({ key: 'smoke', tag: '흡연 분리', title: '흡연 구역을 놀이터·쉼터·저층 창에서 떨어진 곳으로 분리 검토',
        why: '설문 서술형에서 반복된 요구. 단지 금연구역 지정은 거주 세대 절반 이상 동의로 신청 (국민건강증진법 제9조 · 원문 확인)' });
    }
    if (has('life', 'quiet')) {
      const sh = live.find((o) => o.type === 'shelter');
      const sp = sh ? findSpots(m, 'shrub', 3, { avoid: extra.avoid, zone: 'any', near: { x: sh.x, y: sh.y, min: 2.2, max: 4.5 } }, guide) : [];
      out.push({ key: 'quiet', tag: '조용한 휴식', title: sh ? `${sh.id} 파고라 둘레 관목 3주로 아늑하게` : '휴게 공간 둘레 관목 차폐', why: '통행 동선과 휴게 공간 분리', act: addAct('shrub', sp, '옵션: 휴게 차폐') });
    }
    return out;
  }

  // 놀이·휴게시설의 실제 회전된 바닥 범위. 지붕이 있는 시설은 지면 일조 계산의 차양으로도 쓴다.
  function reviewSurfaces(model) {
    const roofs = new Set(['shelter', 'pavilion', 'canopy', 'parasol', 'cafe']);
    return model.objects.filter((o) => !o.deleted && o.w > 0 && o.d > 0
      && (TYPES[o.type]?.ui === 'building' || ['쉼터·휴게', '놀이·운동'].includes(TYPES[o.type]?.grp))).map((o) => ({
      id: o.id, label: o.label, x: o.x, y: o.y, pts: corners(o),
      roof: roofs.has(o.type) ? o.h || TYPES[o.type].h : 0,
      solid: TYPES[o.type]?.ui === 'building' ? o.h || TYPES[o.type].h : 0,
    }));
  }

  return { ROAD_KINDS, roadLen, roadDist, roadPlantingLoss, reviewSurfaces, GUIDE, TYPES, KINDS, detectKind, UI_CATS, PROFILE, advise, placeCheck, moveCheck, findSpots, nearestClear, LAYER_CLASSES, classifyLayer, blockType, decode, encode, readDoc, buildModel, buildSet, load, loadSet, applyChanges, rebaseChanges, planVersion, conflicts, checks, plantingAreas, exportDxf, exportSet, changeRows, creditOf, parseSpec, specText, lineWalkWidths, geom: { area, inPoly, stripWidth, corners, distTo, isRound } };
});
