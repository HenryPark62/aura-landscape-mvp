/* 같은공간 · 법령 기준 (브라우저와 Node에서 같이 씀)
 *
 * 조경 도면 모델(static/cad.js)에 조경 관련 법령 기준을 걸어 판정한다.
 * 근거: docs의 '아파트 단지 조경 관련 법령 조사' 정리 (조경기준 2022-01-07 시행본, 서울시 건축 조례 2026-11-12 시행본 대조)
 *
 * - 판정은 모두 이 파일의 계산으로만 함. 언어모델은 판정에 쓰지 않음
 * - 기준값은 RULES·REGIONS·ZONES에 모아 둠. 지자체·용도지역·세대수는 단지 설정(site)으로 바꿈
 * - ok: true 충족 / false 미달 / null 확인 필요(도면만으로 판정 못 함) / 'na' 해당 없음
 * - margin: 기준까지 남은 여유 (수량·면적). 편집할 때 "몇 주까지 빼도 되는지"에 씀
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cad.js'));
  else root.AuraLaw = factory(root.AuraCad);
})(typeof self !== 'undefined' ? self : this, function (Cad) {
  'use strict';

  const r1 = (v) => Math.round(v * 10) / 10;
  const pct = (v) => `${r1(v * 100)}%`;
  const ceil = (v) => Math.ceil(v - 1e-9);

  // ------------------------------------------------------------ 기준값
  // 지자체: 조경면적 비율은 건축 조례가 정함. tiers = [연면적 합계 하한(㎡), 비율]
  const REGIONS = {
    seoul: { label: '서울특별시', tiers: [[2000, 0.15], [1000, 0.10], [0, 0.05]], basis: '서울특별시 건축 조례 제24조 제1항', level: '원문 대조' },
    yongin: { label: '용인시', tiers: [[2000, 0.15], [1000, 0.10], [0, 0.05]], basis: '용인시 건축 조례 (대지의 조경)', level: '조례 원문 확인 필요', local: ['전나무'] },
    other: { label: '그 밖의 지역', tiers: [[2000, 0.15], [1000, 0.10], [0, 0.05]], basis: '해당 지자체 건축 조례', level: '조례 원문 확인 필요' },
  };
  // 용도지역별 식재 수량 (조경기준 제7조): 조경면적 1㎡당
  const ZONES = {
    res: { label: '주거지역', tree: 0.2, shrub: 1.0 },
    com: { label: '상업지역', tree: 0.1, shrub: 1.0 },
    ind: { label: '공업지역', tree: 0.3, shrub: 1.0 },
    green: { label: '녹지지역', tree: 0.2, shrub: 1.0 },
  };
  const RULES = {
    plantingShare: 0.5,        // 식재면적: 의무 조경면적의 50% 이상 (조경기준 제4조)
    naturalShare: 0.1,         // 자연지반: 의무 조경면적의 10% 이상 (조경기준 제5조)
    evergreenShare: 0.2,       // 상록수: 교목·관목 각각 규정 수량의 20% 이상 (조경기준 제8조)
    localShare: 0.1,           // 지역 특성 수종: 교목 규정 수량의 10% 이상 (조경기준 제8조)
    roadsideShare: 0.2,        // 가로변 조경: 너비 20m 이상 도로에 접한 2,000㎡ 이상 대지 (조경기준 제5조 제3항)
    roadsideRoad: 20, roadsideSite: 2000,
    rootClear: 5,              // 뿌리가 강한 수종과 외벽·지하 시설물 (조경기준 제8조 제5항)
    openingClear: 1.5,         // 나뭇가지와 창문 등 개구부 (범죄예방 건축기준 제10조)
    treeSoil: 0.7,             // 인공지반 교목 토심 (조경기준 제15조)
    fireZone: [6, 12],         // 소방자동차 전용구역 (소방기본법 시행령 별표 2의5)
    fireHouseholds: 100,
    communityPer: 2.5,         // 주민공동시설: 100~999세대 세대당 2.5㎡ (주택건설기준 규정 제55조의2)
    communityBig: [500, 2],    // 1,000세대 이상: 500㎡ + 세대당 2㎡
    reportShare: 0.1,          // 신고로 바꿀 수 있는 범위: 사용검사 면적의 10% (공동주택관리법 시행규칙 제15조)
    ecoTarget: 0.3,            // 생태면적률 공동주택 목표 (서울시 운영지침, 참고)
    ecoWeight: { natural: 1.0, artificial: 0.6, paving: 0.0 },   // 인공지반 녹지는 토심 40~90cm 가정
  };
  const STRONG_ROOT = /메타세[쿼콰]이아|느티나무|낙우송|버드나무|포플러|플라타너스|양버즘/;
  const EVERGREEN_SHRUB_STRICT = /눈주목|주목|사철|회양목|남천|꽝꽝|호랑가시|피라칸|돈나무/;   // 영산홍 같은 반상록은 넣지 않음
  const INDOOR = /도서관|돌봄/;

  // ------------------------------------------------------------ 도형
  function polyArea(pts) { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(s) / 2; }
  function inPoly(x, y, pts) { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; }
  function distSeg(x, y, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)) : 0; return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); }
  function distPoly(x, y, pts) { if (inPoly(x, y, pts)) return 0; let d = Infinity; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, distSeg(x, y, pts[j], pts[i])); return d; }
  const bbOf = (pts) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; };

  // 수목 규격 → 인정 수량 (조경기준 제7조). cad.js의 creditOf와 같은 표
  function parseSpec(spec) {
    const out = {};
    String(spec || '').toUpperCase().replace(/×/g, 'X').split(/[X*\s]+/).forEach((t) => { const m = /^([HBRW])\s*([0-9]+(?:\.[0-9]+)?)/.exec(t.trim()); if (m) out[m[1]] = parseFloat(m[2]); });
    return out;
  }
  function creditOf(o) {
    if (o.cat !== 'tree' || !o.spec) return 1;
    const { H = 0, B = 0, R = 0, W = 0 } = parseSpec(o.spec);
    if (o.evergreen) { if (W >= 5) return 8; if (H >= 5 && W >= 3) return 4; if (H >= 4 && W >= 2) return 2; return 1; }
    if (B >= 25 || R >= 30) return 8;
    if (H >= 5 && (B >= 18 || R >= 20)) return 4;
    if (H >= 4 && (B >= 12 || R >= 15)) return 2;
    return 1;
  }
  // 교목 최소 규격: 수고 1.5m 이상이고 흉고 5cm·근원 6cm·수관폭 0.8m 중 하나 이상
  function belowMinSpec(o) {
    if (!o.spec) return false;
    const { H, B = 0, R = 0, W = 0 } = parseSpec(o.spec);
    if (H == null) return false;
    return H < 1.5 || !(B >= 5 || R >= 6 || W >= 0.8 || (!B && !R && !W));
  }

  // ------------------------------------------------------------ 단지 설정
  // region 지자체, zone 용도지역, ratio 조경면적 비율(직접 지정 시), siteArea 법정 대지면적(㎡, 도면 경계와 다를 때), gfa 연면적 합계(㎡), households 세대수, road 접한 도로 최대 폭(m), local 지역 특성 수종
  function defaults(model) {
    const texts = (model && model.texts) || [];
    let road = null;
    for (const t of texts) { const m = /^(\d+(?:\.\d+)?)\s*M\s*도로/i.exec(t.s || ''); if (m) road = Math.max(road || 0, parseFloat(m[1])); }
    return { region: 'seoul', zone: 'res', ratio: null, siteArea: null, gfa: null, households: null, road, local: null };
  }
  function ratioOf(site) {
    if (site.ratio) return site.ratio;
    const reg = REGIONS[site.region] || REGIONS.other, gfa = site.gfa == null ? Infinity : site.gfa;
    return (reg.tiers.find(([min]) => gfa >= min) || reg.tiers[reg.tiers.length - 1])[1];
  }

  // ------------------------------------------------------------ 집계
  const groundOf = (a) => /자연/.test(a.layer || '') ? 'natural' : /인공|옥상|데크/.test(a.layer || '') ? 'artificial' : 'unknown';
  function measure(model) {
    const live = model.objects.filter((o) => !o.deleted);
    const site = polyArea(model.boundary);
    const planting = model.areas.filter((a) => a.cls === 'planting'), hedges = model.areas.filter((a) => a.cls === 'shrubmass');
    const paving = model.areas.filter((a) => a.cls === 'paving'), buildings = model.areas.filter((a) => a.cls === 'building');
    const sum = (arr) => arr.reduce((s, a) => s + a.area, 0);
    const pa = Cad.plantingAreas(model.areas), loss = Cad.roadPlantingLoss ? Cad.roadPlantingLoss(model) : { total: 0, natural: 0 };   // 현장 도로가 덮은 식재지는 뺌
    const plantA = Math.max(0, pa.total - loss.total), natural = Math.max(0, pa.natural - loss.natural), artificial = Math.max(0, pa.artificial - (loss.total - loss.natural));
    const trees = live.filter((o) => o.cat === 'tree');
    const credit = trees.reduce((s, o) => s + creditOf(o), 0);
    const everCredit = trees.filter((o) => o.evergreen).reduce((s, o) => s + creditOf(o), 0);
    const soloShrubs = live.filter((o) => o.cat === 'shrub');
    const hedgeCount = (a) => a.count || Math.round(a.area * 3);
    const shrubs = soloShrubs.length + hedges.reduce((s, a) => s + hedgeCount(a), 0);
    const hasSpecies = hedges.some((a) => a.species && a.species.length);
    const everShrubs = hedges.filter((a) => (a.species || []).some((s) => EVERGREEN_SHRUB_STRICT.test(s))).reduce((s, a) => s + hedgeCount(a), 0)
      + soloShrubs.filter((o) => o.evergreen || EVERGREEN_SHRUB_STRICT.test(o.label || '')).length;
    return { live, site, planting, hedges, paving, buildings, plantA, natural, artificial, groundKnown: natural + artificial > 0, pavA: sum(paving),
      trees, credit, everCredit, shrubs, everShrubs, hasSpecies };
  }

  // ------------------------------------------------------------ 판정
  function evaluate(model, site0, ctx = {}) {
    const site = { ...defaults(model), ...(site0 || {}) };
    const reg = REGIONS[site.region] || REGIONS.other, zone = ZONES[site.zone] || ZONES.res;
    const M = measure(model), ratio = ratioOf(site);
    const drawn = M.site; if (site.siteArea) M.site = site.siteArea;   // 법정 대지면적은 기부채납·도로 제외 등으로 도면 경계선 면적과 다를 수 있음
    const duty = M.site * ratio;
    const needT = ceil(duty * zone.tree), needS = ceil(duty * zone.shrub);
    const texts = model.texts || [], has = (re) => texts.some((t) => re.test(t.s || '')) || M.live.some((o) => re.test(o.label || ''));
    const groups = [];
    const G = (key, label) => { const g = { key, label, items: [] }; groups.push(g); return (it) => { g.items.push({ ok: null, level: '원문 대조', ...it }); }; };

    // ---- 면적
    let add = G('area', '조경면적');
    add({ id: 'landscapeArea', label: '조경면적', value: `${r1(M.plantA)}㎡ (${pct(M.plantA / M.site)})`, need: `${r1(duty)}㎡ 이상 (대지의 ${pct(ratio)})`, ok: M.plantA >= duty - 1e-6, margin: r1(M.plantA - duty), unit: '㎡',
      detail: `대지 ${r1(M.site)}㎡ × ${pct(ratio)} = 의무 조경면적 ${r1(duty)}㎡. 도면의 식재지 면적만 셈 (휴게·놀이 등 조경시설공간은 더하지 않음)${site.siteArea ? ` · 대지면적은 직접 입력한 값 (도면 경계선 면적 ${r1(drawn)}㎡)` : model.boundaryGuessed ? ' · 대지 경계 레이어가 없어 도면 범위로 계산' : ' · 대지면적은 도면 경계선으로 잰 값. 법정 대지면적과 다르면 단지 설정에서 입력'}`,
      basis: `건축법 제42조, ${reg.basis}`, level: site.ratio ? '직접 지정' : reg.level });
    add({ id: 'plantingArea', label: '식재면적', value: `${r1(M.plantA)}㎡`, need: `${r1(duty * RULES.plantingShare)}㎡ 이상 (의무 조경면적의 50%)`, ok: M.plantA >= duty * RULES.plantingShare - 1e-6, margin: r1(M.plantA - duty * RULES.plantingShare), unit: '㎡',
      detail: '식재면적 하나는 한 변 1m, 넓이 1㎡ 이상이어야 인정', basis: '조경기준 제4조' });
    add({ id: 'naturalGround', label: '자연지반', value: M.groundKnown ? `${r1(M.natural)}㎡` : '구분 없음', need: `${r1(duty * RULES.naturalShare)}㎡ 이상 (의무 조경면적의 10%)`,
      ok: M.groundKnown ? M.natural >= duty * RULES.naturalShare - 1e-6 : null, margin: M.groundKnown ? r1(M.natural - duty * RULES.naturalShare) : null, unit: '㎡',
      detail: M.groundKnown ? `자연지반 녹지 ${r1(M.natural)}㎡ · 인공지반 녹지 ${r1(M.artificial)}㎡ (레이어 이름으로 구분)` : '도면 레이어에 자연지반·인공지반 구분이 없음. 지하 구조물 윤곽 확인 필요',
      basis: '조경기준 제5조 (하부에 구조물이 없는 자연지반, 표면은 토양이나 투수성 포장)' });
    const roadApplies = site.road != null && site.road >= RULES.roadsideRoad && M.site >= RULES.roadsideSite;
    add({ id: 'roadside', label: '가로변 조경', value: site.road == null ? '도로 폭 미입력' : `접한 도로 ${site.road}m`, need: `20m 이상 도로에 접하면 ${r1(duty * RULES.roadsideShare)}㎡를 가로변에`,
      ok: site.road == null ? null : roadApplies ? null : 'na', detail: roadApplies ? '가로변에 붙은 조경면적은 도면에서 따로 확인' : site.road == null ? '단지 설정에 접한 도로 폭을 넣으면 판정' : '접한 도로가 20m 미만이라 적용되지 않음',
      basis: '조경기준 제5조 제3항' });

    // ---- 식재
    add = G('planting', '식재 수량과 수종');
    const big = M.trees.filter((o) => creditOf(o) > 1).length;
    add({ id: 'treeCount', label: '교목 수량', value: M.credit > M.trees.length ? `인정 ${M.credit}주 (실수량 ${M.trees.length}주)` : `${M.trees.length}주`, need: `${needT}주 이상`, ok: M.credit >= needT, margin: M.credit - needT, unit: '주',
      detail: `의무 조경면적 ${r1(duty)}㎡ × ${zone.tree}주 (${zone.label})${big ? ` · 큰 나무 ${big}주는 규격에 따라 2·4·8주로 인정` : ''}. 의무면적을 넘겨 조성한 부분에는 수량 기준이 적용되지 않음`,
      basis: '조경기준 제7조' });
    add({ id: 'shrubCount', label: '관목 수량', value: `${M.shrubs}주`, need: `${needS}주 이상`, ok: M.shrubs >= needS, margin: M.shrubs - needS, unit: '주',
      detail: `의무 조경면적 ${r1(duty)}㎡ × ${zone.shrub}주. 관목군은 도면 수량 표기를 쓰고, 표기가 없으면 면적 × 3주로 추정`, basis: '조경기준 제7조' });
    const needET = ceil(needT * RULES.evergreenShare), needES = ceil(needS * RULES.evergreenShare);
    add({ id: 'evergreenTree', label: '상록 교목', value: `${M.everCredit}주`, need: `${needET}주 이상 (규정 수량의 20%)`, ok: M.everCredit >= needET, margin: M.everCredit - needET, unit: '주',
      detail: `교목 규정 수량 ${needT}주 × 20%`, basis: '조경기준 제8조' });
    add({ id: 'evergreenShrub', label: '상록 관목', value: M.hasSpecies ? `${M.everShrubs}주` : '수종 표기 없음', need: `${needES}주 이상 (규정 수량의 20%)`, ok: M.hasSpecies ? M.everShrubs >= needES : null, margin: M.hasSpecies ? M.everShrubs - needES : null, unit: '주',
      detail: M.hasSpecies ? '관목군의 수종 표기로 상록 여부를 구분 (눈주목·사철나무·회양목 등)' : '관목 수종 표기를 읽지 못해 판정 보류', basis: '조경기준 제8조' });
    const local = site.local || reg.local || null, needL = ceil(needT * RULES.localShare);
    const localN = local ? M.trees.filter((o) => local.some((s) => (o.label || '').includes(s))).reduce((s, o) => s + creditOf(o), 0) : null;
    add({ id: 'localSpecies', label: '지역 특성 수종', value: local ? `${localN}주 (${local.join('·')})` : '수종 미지정', need: `${needL}주 이상 (교목 규정 수량의 10%)`, ok: local ? localN >= needL : null, margin: local ? localN - needL : null, unit: '주',
      detail: local ? `${site.local ? '' : '시목(市木)을 특성 수종으로 가정. '}지자체가 정한 특성 수종 목록은 단지 설정에서 바꿈` : '지자체가 정한 특성 수종을 단지 설정에 넣으면 판정', basis: '조경기준 제8조', level: '지자체 고시 확인 필요' });
    const small = M.trees.filter(belowMinSpec);
    add({ id: 'minSpec', label: '교목 최소 규격', value: small.length ? `${small.length}주 미달` : '모두 충족', need: '수고 1.5m 이상 + 흉고 5cm·근원 6cm·수관폭 0.8m 중 하나', ok: !small.length, ids: small.map((o) => o.id),
      detail: `규격 표기가 있는 교목 ${M.trees.filter((o) => o.spec).length}주를 확인`, basis: '조경기준 제7조' });
    const bb = M.buildings.map((b) => ({ b, bb: b.bb || bbOf(b.pts) }));
    const near = (o, lim, crown) => { for (const { b, bb: q } of bb) { const pad = lim + (crown ? o.r || 0 : 0); if (o.x < q[0] - pad || o.x > q[2] + pad || o.y < q[1] - pad || o.y > q[3] + pad) continue; if (distPoly(o.x, o.y, b.pts) - (crown ? o.r || 0 : 0) < lim - 1e-9) return true; } return false; };
    const rooty = M.trees.filter((o) => STRONG_ROOT.test(o.label || '') && near(o, RULES.rootClear, false));
    add({ id: 'rootBarrier', label: '뿌리 강한 수종', value: rooty.length ? `${rooty.length}주가 외벽 5m 안` : '해당 없음', need: '외벽·지하 시설물과 5m 이상 또는 방근 조치', ok: rooty.length ? null : true, ids: rooty.map((o) => o.id),
      detail: '느티나무·메타세쿼이아처럼 뿌리가 왕성한 수종. 방근 조치를 하면 5m 안에도 심을 수 있어 도면만으로는 미달로 보지 않음', basis: '조경기준 제8조 제5항' });

    // ---- 인공지반
    add = G('ground', '인공지반');
    const arti = M.planting.filter((a) => groundOf(a) === 'artificial');
    const onArti = M.groundKnown ? M.trees.filter((o) => arti.some((a) => { const q = a.bb || bbOf(a.pts); return o.x >= q[0] && o.x <= q[2] && o.y >= q[1] && o.y <= q[3] && inPoly(o.x, o.y, a.pts); })) : [];
    add({ id: 'soilDepth', label: '교목 토심', value: M.groundKnown ? `인공지반 위 교목 ${onArti.length}주` : '구분 없음', need: `흙 깊이 ${RULES.treeSoil * 100}cm 이상 (인공토양 60cm)`, ok: M.groundKnown && !onArti.length ? true : null, count: onArti.length,
      detail: '토심은 평면 도면에 없어 단면·구조 도면으로 확인. 대관목 45cm, 소관목 30cm, 초화류 15cm. 기존 구조물 위에 흙을 더 올리면 구조 안전 확인 필요(제14조)', basis: '조경기준 제15조' });

    // ---- 안전과 접근
    add = G('safety', '안전과 접근');
    const zones = M.live.filter((o) => o.type === 'firezone').length + texts.filter((t) => /소방.*전용|전용.*소방/.test(t.s || '')).length;
    const fireApplies = site.households == null ? null : site.households >= RULES.fireHouseholds;
    // 도면에 표기가 없으면 구획 계층이 규칙으로 놓은 결과(ctx.fire: zones.fire)로 판정 (한 판정은 한 곳에서: 3D에 놓인 구역과 표가 같은 말을 함)
    const rule = !zones && ctx.fire && ctx.fire.placed ? ctx.fire : null;
    // 전용구역은 '동마다': 2층 이하·바닥 200㎡ 미만 부속 건물(경비실·티하우스 등)은 세지 않음
    const fireB = M.buildings.filter((b) => !((b.floors || 0) > 0 && b.floors <= 2 && polyArea(b.pts) < 200));
    add({ id: 'fireZone', label: '소방자동차 전용구역', value: zones ? `${zones}곳` : rule ? `규칙 배치 ${rule.placed}곳 (${rule.covered}/${rule.buildings}개 동${rule.shared ? `, ${rule.shared}개 동 공유` : ''})` : '도면에 표기 없음',
      need: `동마다 1곳 이상 (${rule ? rule.buildings : fireB.length}개 동) · ${RULES.fireZone[0]}m × ${RULES.fireZone[1]}m`,
      ok: fireApplies === false ? 'na' : rule ? rule.covered >= rule.buildings : zones >= fireB.length && fireB.length ? true : zones ? false : null,
      margin: rule ? rule.covered - rule.buildings : zones ? zones - fireB.length : null, unit: rule ? '개 동' : '곳',
      detail: '100세대 이상 아파트. 한 구역에서 여러 동에 접근할 수 있으면 동별로 두지 않을 수 있음. 전용구역은 식재·시설과 겹치면 안 됨. 2018년 8월 이후 승인 신청 단지부터 의무', basis: '소방기본법 시행령 제7조의12·제7조의13, 별표 2의5', level: '별표 원문 확인 필요' });
    if (ctx.walk) add({ id: 'walkWidth', label: '접근로 유효폭', value: ctx.walk.value, need: ctx.walk.need, ok: ctx.walk.ok, detail: `${ctx.walk.detail || ''} · 기울기 1/18 이하, 단차 2cm 이하는 평면 도면으로 판정 못 함`, basis: '장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙 별표 1', level: '법령 해설 자료 기준' });
    const close = M.trees.filter((o) => near(o, RULES.openingClear, true));
    add({ id: 'openingClear', label: '나뭇가지와 개구부', value: close.length ? `${close.length}주가 외벽 1.5m 안` : '해당 없음', need: '창문 등 개구부와 1.5m 이상', ok: close.length ? null : true, ids: close.map((o) => o.id),
      detail: '수관 가장자리에서 건물 외곽선까지 거리로 추림. 창문 위치는 평면 도면에 없어 해당 벽면에 개구부가 있는지 확인', basis: '범죄예방 건축기준 제10조', level: '조문 번호 확인 필요' });

    // ---- 단지 시설
    add = G('facility', '단지 시설');
    const hh = site.households;
    const needCom = hh == null ? null : hh >= 1000 ? RULES.communityBig[0] + hh * RULES.communityBig[1] : hh >= 100 ? hh * RULES.communityPer : 0;
    add({ id: 'communityArea', label: '주민공동시설 면적', value: '도면에 면적 없음', need: needCom == null ? '세대수 입력 필요' : `${r1(needCom)}㎡ 이상`, ok: needCom === 0 ? 'na' : null,
      detail: hh == null ? '단지 설정에 세대수를 넣으면 기준 면적을 계산' : `${hh}세대. 실외 어린이놀이터·주민운동시설은 부지 면적으로 셈. 조경을 넓히려고 이 시설을 줄이면 기준에 걸릴 수 있음`, basis: '주택건설기준 등에 관한 규정 제55조의2' });
    const req = [[150, '경로당', /경로당/], [150, '어린이놀이터', /어린이\s*놀이터|놀이터|놀이시설/], [300, '어린이집', /어린이집/], [500, '주민운동시설', /주민\s*운동|운동시설|운동기구/], [500, '작은도서관', /도서관/], [500, '다함께돌봄센터', /돌봄/]];
    const due = hh == null ? [] : req.filter(([min]) => hh >= min), miss = due.filter(([, , re]) => !has(re));
    const missOut = miss.filter(([, name]) => !INDOOR.test(name));
    add({ id: 'requiredFacility', label: '필수 주민공동시설', value: hh == null ? '세대수 미입력' : miss.length ? `표기 없음: ${miss.map((q) => q[1]).join('·')}` : `${due.length}종 표기 확인`, need: hh == null ? '세대수 입력 필요' : due.map((q) => q[1]).join('·') || '해당 없음',
      ok: hh == null ? null : !due.length ? 'na' : missOut.length ? false : miss.length ? null : true,
      detail: '도면의 글자·시설 이름으로 있는지만 확인. 작은도서관·돌봄센터 같은 실내 시설은 조경 도면에 없을 수 있어 건축 도면으로 확인', basis: '주택건설기준 등에 관한 규정 제55조의2' });

    // ---- 환경 (참고 지표)
    add = G('eco', '환경 지표 (참고)');
    const w = RULES.ecoWeight, eco = M.groundKnown ? (M.natural * w.natural + M.artificial * w.artificial) / M.site : M.plantA * w.artificial / M.site;
    add({ id: 'ecoRatio', label: '생태면적률', value: pct(eco), need: `${pct(RULES.ecoTarget)} 이상 (공동주택 목표)`, ok: null, ref: true, margin: r1((eco - RULES.ecoTarget) * M.site), unit: '㎡',
      detail: `자연지반 녹지 × 1.0 + 인공지반 녹지 × ${w.artificial} (토심 40~90cm 가정) + 불투수 포장 × 0. 투수포장·옥상·벽면 녹화는 넣지 않음. 변경안끼리 환경 성능을 비교하는 잣대로 씀`,
      basis: '환경영향평가 분야 별표 2의2, 서울시 생태면적률 운영지침', level: '의무 적용 근거 없음 (참고)' });

    const all = groups.flatMap((g) => g.items);
    return { site, ratio, site_m2: r1(M.site), drawn_m2: r1(drawn), duty_m2: r1(duty), needTrees: needT, needShrubs: needS, groups, items: all,
      counts: { bad: all.filter((i) => i.ok === false).length, check: all.filter((i) => i.ok === null && !i.ref).length, good: all.filter((i) => i.ok === true).length } };
  }

  // ------------------------------------------------------------ 변경 절차 (공동주택관리법)
  // 사용 중인 단지에서 조경을 바꿀 때: 경미한 행위(허가·신고 제외) / 신고(10% 이내) / 허가(그 이상, 입주자 2/3 동의)
  const MINOR_TYPES = /^(lamp|bike|recycle|sign|clock|drink)$/;   // 보안등·자전거보관소·폐기물보관시설·안내표지판 교체
  function procedure(base, changes, types = {}) {
    if (!changes || !changes.length) return { tier: 'none', label: '변경 없음', reasons: [], share: 0 };
    const byId = new Map(base.objects.map((o) => [o.id, o]));
    const M = measure(base), facA = base.objects.filter((o) => o.cat === 'facility').reduce((s, o) => s + (o.w || 0) * (o.d || 0), 0);
    const baseA = M.plantA + facA;
    let plants = 0, minor = 0, moved = 0, area = 0; const fac = [];
    const RK = Cad.ROAD_KINDS || {};
    for (const c of changes) {
      if (c.op === 'road') {   // 현장 도로: 포장 면적(길이 × 폭)을 시설 추가로 봄
        const k = RK[c.kind] || {}, a = (c.pts && Cad.roadLen ? Cad.roadLen(c.pts) : 0) * (c.w || k.w || 0);
        area += a; fac.push({ op: 'add', type: 'road', label: k.label || '도로', area: r1(a) }); continue;
      }
      if (/^D\d+$/.test(c.id || '') && !byId.has(c.id)) continue;   // 현장 도로 빼기는 추가를 되돌린 것
      const o = byId.get(c.id), type = c.type || (o && o.type), t = types[type] || {}, cat = (o && o.cat) || t.cat;
      if (cat === 'obstacle') continue;                       // 현장 확인 장애물 기록은 시설 변경이 아님
      if (cat === 'tree' || cat === 'shrub') { plants += 1; continue; }
      if (c.op === 'move') { moved += 1; continue; }
      if (MINOR_TYPES.test(type || '')) { minor += 1; continue; }
      const a = o ? (o.w || 0) * (o.d || 0) : (t.w || 0) * (t.d || 0);
      area += a; fac.push({ op: c.op, type, label: (o && o.label) || t.label || type, area: r1(a) });
    }
    const share = baseA ? area / baseA : 0, reasons = [];
    if (plants) reasons.push(`수목 ${plants}건: 일부 제거·교체는 허가·신고 대상이 아님 ('일부'의 범위는 법령에 기준이 없어 관할 지자체 확인)`);
    if (minor) reasons.push(`보안등·보관시설·표지판 등 ${minor}건: 교체는 허가·신고 대상이 아님`);
    if (moved) reasons.push(`시설 위치 이동 ${moved}건: 면적이 바뀌지 않는 교체로 봄`);
    if (fac.length) reasons.push(`시설 추가·철거 ${fac.length}건 (${fac.map((f) => f.label).join(', ')}): 바닥 면적 합 ${r1(area)}㎡ = 조경·시설 면적 ${r1(baseA)}㎡의 ${pct(share)}`);
    const tier = !fac.length ? 'minor' : share <= RULES.reportShare + 1e-9 ? 'report' : 'permit';
    const label = { minor: '허가·신고 없이 가능', report: '신고 대상', permit: '허가 대상' }[tier];
    const how = { minor: '입주자대표회의 의결과 관리규약이 정한 절차는 따로 거침', report: '입주자대표회의 동의 후 시장·군수·구청장에게 신고', permit: '전체 입주자 3분의 2 이상 동의 후 시장·군수·구청장 허가' }[tier];
    return { tier, label, how, reasons, share, area: r1(area), base_m2: r1(baseA), basis: '공동주택관리법 제35조, 시행령 별표 3, 시행규칙 제15조' };
  }

  // 바꾸기 전후 판정 비교: 상태가 달라졌거나 여유가 바뀐 항목만
  function diff(before, after) {
    const b = new Map(before.items.map((i) => [i.id, i])), out = [];
    for (const a of after.items) {
      const p = b.get(a.id); if (!p) continue;
      if (p.ok !== a.ok || (p.margin != null && a.margin != null && p.margin !== a.margin)) out.push({ id: a.id, label: a.label, from: p.ok, to: a.ok, before: p.value, after: a.value, margin: a.margin, unit: a.unit, broke: p.ok !== false && a.ok === false, fixed: p.ok === false && a.ok === true });
    }
    return out;
  }

  return { REGIONS, ZONES, RULES, defaults, ratioOf, measure, evaluate, procedure, diff, creditOf, parseSpec, geom: { polyArea, inPoly, distPoly } };
});
