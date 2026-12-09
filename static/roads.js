// 도로 구획: 중심선 그래프 → 횡단 구성 → 면(차도·교차로·보도·연석·중앙분리대) + 노면표시 + 차로 중심선 + 법령 판정
//
// 데이터 (저장·실행취소는 이것만): net = { nodes: [{ id, x, y }], edges: [{ id, a, b, via?: [[x, y]...], spec }] }
//   - 좌표는 도면 좌표(m, x 동쪽·y 북쪽). 간선은 노드 a→b가 정방향(fwd)
//   - spec: 프리셋 이름('two-2x2') 또는 { preset?, fwd, bwd, cls, area, speed, laneW, median, sidewalk: [왼쪽, 오른쪽], ... }
// 규칙 (AI 없음, 난수 없음: 같은 입력이면 같은 결과)
//   1. 우측통행: fwd 차로는 중심선 오른쪽, bwd 차로는 왼쪽. 1차로는 중앙선(진행 방향 왼쪽)에 붙은 차로
//   2. 차로 폭·길어깨·중앙분리대·보도 폭은 주지 않으면 법령 최소값(ROAD_LAW)으로 채움
//   3. 중앙선: 양방향이고 차도 폭 6m 이상일 때. 편도 1차로는 황색 단선(앞지르기 시거 확보 시 점선), 편도 2차로 이상은 황색 복선
//   4. 차선: 같은 방향 차로 사이 백색 점선 (도시 3m/5m, 지방 5m/8m, 고속 10m/10m). 교차로 앞은 진로변경제한선(백색 실선)
//   5. 길가장자리구역선: 보도가 없는 쪽. 교차로·횡단보도에는 잇지 않음
//   6. 교차로: 같은 구성으로 이어지는 간선은 한 도로로 합치고, 3갈래 이상(또는 구성이 바뀌는 곳)은 모퉁이를 연석 반지름으로 둥글린 교차로 면
//   7. 교차로로 들어가는 쪽: 양쪽 보도가 있으면 횡단보도, 차선이 있는 도로는 정지선·진행방향 화살표
// 모든 수치는 m. 방향 벡터 오른쪽 법선이 오프셋 +

export const ROAD_LAW = {
  laneWidth: {
    v: { expressway: { rural: 3.5, urban: 3.5 }, 80: { rural: 3.5, urban: 3.25 }, 70: { rural: 3.25, urban: 3.25 }, 60: { rural: 3.25, urban: 3.0 }, 0: { rural: 3.0, urban: 3.0 } },
    low: 2.75, lowSpeed: 40, unit: 'm',
    label: '차로 폭: 설계속도·지역별 최소 (도시지역 설계속도 40km/h 이하는 2.75m 이상 가능)',
    basis: '도로의 구조·시설 기준에 관한 규칙 제10조제3항·제4항', ok: true,
  },
  laneWidthTraffic: { v: 3.0, low: 2.75, unit: 'm', label: '차로 너비 3m 이상 (부득이하면 2.75m 이상)', basis: '도로교통법 시행규칙 제15조', ok: true },
  median: {
    lanes: 4, v: { expressway: { rural: 3.0, urban: 2.0 }, general: { rural: 1.5, urban: 1.0 } }, marginal: { fast: 0.5, slow: 0.25 }, unit: 'm',
    label: '4차로 이상 도로는 교통 상황에 따라 중앙분리대 설치. 최소 폭(측대 포함), 측대 80km/h 이상 0.5m·미만 0.25m',
    basis: '도로의 구조·시설 기준에 관한 규칙 제11조', ok: true,
  },
  shoulder: {
    v: { expressway: { rural: 3.0, urban: 2.0 }, 80: { rural: 2.0, urban: 1.5 }, 60: { rural: 1.5, urban: 1.0 }, 0: { rural: 1.0, urban: 0.75 } }, unit: 'm',
    label: '차도 오른쪽 길어깨 최소 폭 (보도·주정차대가 있으면 생략 가능)', basis: '도로의 구조·시설 기준에 관한 규칙 제12조', ok: true,
  },
  sidewalk: { v: 2.0, low: 1.5, unit: 'm', label: '보도 유효폭 2m 이상 (지방지역 도로·도시지역 국지도로는 부득이하면 1.5m)', basis: '도로의 구조·시설 기준에 관한 규칙 제16조', ok: true },
  curbMax: { v: 0.25, unit: 'm', label: '차도에 접한 연석 높이 25cm 이하', basis: '도로의 구조·시설 기준에 관한 규칙 제16조', ok: true },
  complexRoad: { v: 7, sidewalk: 1.5, unit: 'm', label: '단지 안 도로 폭 7m 이상 (보도 1.5m 이상 포함)', basis: '주택건설기준 등에 관한 규정 제26조제1항', ok: true },
  complexDeadEnd: { v: 4, len: 35, unit: 'm', label: '100세대 미만이고 길이 35m 미만인 막다른 단지 안 도로는 4m 이상', basis: '주택건설기준 등에 관한 규정 제26조제1항 단서', ok: false },
  complexCurb: { v: 0.10, unit: 'm', label: '단지 안 보도는 차도보다 10cm 이상 높이거나 화단·짧은 기둥으로 구분', basis: '주택건설기준 등에 관한 규칙 제6조제2항제2호', ok: true },
  centerline: {
    minWidth: 6, unit: 'm',
    label: '중앙선: 폭 6m 이상 양방향 도로. 편도 1차로는 단선, 편도 2차로 이상·중앙분리대 없는 다차로는 복선. 점선은 앞지르기 시거가 확보된 구간만',
    basis: '도로교통법 시행규칙 제15조·별표 6(501), 경찰청 교통노면표시 설치·관리 매뉴얼 제3장 1', ok: true,
  },
  passingSight: { v: { 80: 540, 70: 480, 60: 400, 50: 350, 40: 280, 30: 200, 20: 150 }, unit: 'm', label: '설계속도별 소요 앞지르기 시거', basis: '경찰청 교통노면표시 설치·관리 매뉴얼 표 3-1', ok: true },
  edgeLine: { label: '길가장자리구역선(백색 실선): 보도와 차도 구분이 없는 도로의 양쪽. 교차로·횡단보도에는 잇지 않음', basis: '도로교통법 시행규칙 제15조·별표 6(505), 경찰청 매뉴얼 제3장 6', ok: true },
  lines: {
    v: { center: { w: 0.15, dash: [3, 3] }, centerDouble: { w: 0.12, gap: 0.12 }, lane: { w: 0.12, dash: { urban: [3, 5], rural: [5, 8], expressway: [10, 10] } }, edge: { w: 0.15 }, noChange: { w: 0.12 } },
    label: '선 규격: 중앙선 너비 15~20cm·점선 3m/3m, 복선 너비·간격 10~15cm, 차선 너비 10~15cm·점선 도시 3m/5m·지방 5m/8m·고속 10m/10m, 길가장자리구역선 15~20cm',
    basis: '경찰청 교통노면표시 설치·관리 매뉴얼 표 2-1', ok: true,
  },
  stopLine: { v: { w: 0.45, setback: 2 }, unit: 'm', label: '정지선(백색 실선) 너비 30~60cm, 횡단보도 앞 2m 안팎', basis: '도로교통법 시행규칙 별표 6 (530 정지선)', ok: false },
  crosswalk: { v: { stripe: 0.45, gap: 0.45, width: 4, edge: 0.3 }, unit: 'm', label: '횡단보도 줄 폭 45cm·간격 45cm 안팎, 횡단보도 폭 4m 이상', basis: '도로교통법 시행규칙 별표 6 (532 횡단보도표시)', ok: false },
  arrow: { v: { len: 5, head: 1.5, headHalf: 0.5, shaftHalf: 0.12, back: 3 }, unit: 'm', label: '진행방향 화살표: 정지선 뒤 차로 가운데', basis: '도로교통법 시행규칙 별표 6 (537~541 진행방향)', ok: false },
  noChange: { v: 30, unit: 'm', label: '교차로 앞 진로변경제한선(백색 실선) 길이', basis: '경찰청 매뉴얼 제3장 7 (506, 공학적 판단)', ok: false },
  cornerR: { v: { complex: 6, local: 8, collector: 10, arterial: 12, expressway: 15 }, unit: 'm', label: '교차로 모퉁이 연석 반지름 (설계 기본값)', basis: '설계 기본값 (확인 필요)', ok: false },
  curb: { v: { h: 0.15, w: 0.15 }, unit: 'm', label: '보차도 경계석 높이·너비 (설계 기본값)', basis: '설계 기본값', ok: false },
};

export const CLS_LABEL = { complex: '단지 안 도로', local: '국지도로', collector: '집산도로', arterial: '간선도로', expressway: '고속도로' };
const CLS_SPEED = { complex: 20, local: 40, collector: 50, arterial: 60, expressway: 100 };

// 횡단 구성 프리셋. 빠진 값은 resolve()가 법령 최소값으로 채움
export const PRESETS = {
  'complex-2': { label: '단지 안 도로 · 양방향 (보도 한쪽)', cls: 'complex', fwd: 1, bwd: 1, laneW: 2.75, sidewalk: [0, 1.5] },
  'complex-1': { label: '단지 안 도로 · 일방통행 (양쪽 보도)', cls: 'complex', fwd: 1, bwd: 0, laneW: 3.7, sidewalk: [1.5, 1.5] },
  'oneway-1': { label: '일방통행 1차로', cls: 'local', fwd: 1, bwd: 0, speed: 30, sidewalk: [1.5, 1.5] },
  'oneway-2': { label: '일방통행 2차로', cls: 'local', fwd: 2, bwd: 0, speed: 40, sidewalk: [2, 2] },
  'oneway-3': { label: '일방통행 3차로', cls: 'collector', fwd: 3, bwd: 0, speed: 50, sidewalk: [2, 2] },
  'two-1x1': { label: '왕복 2차로', cls: 'local', fwd: 1, bwd: 1, speed: 40, sidewalk: [2, 2] },
  'two-2x2': { label: '왕복 4차로', cls: 'collector', fwd: 2, bwd: 2, speed: 50, sidewalk: [2.5, 2.5] },
  'two-3x3': { label: '왕복 6차로 (중앙분리대)', cls: 'arterial', fwd: 3, bwd: 3, speed: 60, median: 2, sidewalk: [3, 3] },
  'two-4x4': { label: '왕복 8차로 (중앙분리대)', cls: 'arterial', fwd: 4, bwd: 4, speed: 70, median: 3, sidewalk: [4, 4] },
};

// ---------------------------------------------------------------- 기하 도구
const unit = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const rightN = (t) => [t[1], -t[0]], leftN = (t) => [-t[1], t[0]];
const P = (o, u, t, n, d) => [o[0] + u[0] * t + n[0] * d, o[1] + u[1] * t + n[1] * d];   // o + u·t + n·d
const r3 = (v) => Math.round(v * 1000) / 1000;

export function cum(pts) { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return s; }
// 꺾은선 위 거리 s의 점과 접선
export function pointAt(pts, cs, s) {
  const L = cs[cs.length - 1]; s = Math.max(0, Math.min(L, s));
  let i = 1; while (i < cs.length - 1 && cs[i] < s) i++;
  const seg = cs[i] - cs[i - 1] || 1, k = (s - cs[i - 1]) / seg, a = pts[i - 1], b = pts[i];
  return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], t: unit(sub(b, a)) };
}
export function slice(pts, cs, s0, s1) {
  const out = [pointAt(pts, cs, s0).p];
  for (let i = 1; i < pts.length - 1; i++) if (cs[i] > s0 + 1e-6 && cs[i] < s1 - 1e-6) out.push(pts[i]);
  out.push(pointAt(pts, cs, s1).p); return out;
}
// 오프셋 (오른쪽 +). 꺾인 곳은 두 법선의 이등분 방향으로 맞춤 (너무 뾰족하면 4배에서 자름)
export function offset(pts, d) {
  if (!d) return pts.map((p) => [p[0], p[1]]);
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const r0 = i > 0 ? rightN(unit(sub(pts[i], pts[i - 1]))) : null, r1 = i < n - 1 ? rightN(unit(sub(pts[i + 1], pts[i]))) : null;
    let m = r0 && r1 ? [r0[0] + r1[0], r0[1] + r1[1]] : (r0 || r1);
    if (Math.hypot(m[0], m[1]) < 1e-6) m = r1 || r0; m = unit(m);
    const c = r0 && r1 ? Math.max(0.25, dot(m, r1)) : 1;
    out.push([pts[i][0] + m[0] * d / c, pts[i][1] + m[1] * d / c]);
  }
  return out;
}
const band = (line, a, b) => [...offset(line, a), ...offset(line, b).reverse()];   // 중심선에서 a~b 사이 띠
export function area(poly) { let s = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return Math.abs(s) / 2; }
const dedupe = (pts) => pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-4);
// 점 p에서 가장 가까운 꺾은선 위 거리 s
export function project(pts, cs, p) {
  let best = Infinity, bs = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], v = sub(b, a), L2 = dot(v, v) || 1, t = Math.max(0, Math.min(1, dot(sub(p, a), v) / L2)), q = [a[0] + v[0] * t, a[1] + v[1] * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best) { best = d; bs = cs[i - 1] + (cs[i] - cs[i - 1]) * t; }
  }
  return bs;
}
// 구간 목록 [[a, b, ...]]에서 빼는 구간 gaps [[a, b]]를 뺌
function cutOut(pieces, gaps) {
  let out = pieces;
  for (const [g0, g1] of gaps) out = out.flatMap((pc) => { const [a, b, ...rest] = pc; if (b <= g0 || a >= g1) return [pc]; const o = []; if (g0 > a) o.push([a, g0, ...rest]); if (g1 < b) o.push([g1, b, ...rest]); return o; });
  return out;
}
// 더글라스-포이커 단순화 (도로변 선의 들쭉날쭉한 꺾임 정리)
export function simplify(pts, tol) {
  if (pts.length < 3) return pts.map((p) => [p[0], p[1]]);
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [i0, i1] = st.pop(), a = pts[i0], b = pts[i1], v = sub(b, a), L = Math.hypot(v[0], v[1]) || 1; let md = -1, mi = -1;
    for (let i = i0 + 1; i < i1; i++) { const d = Math.abs(cross(v, sub(pts[i], a))) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([i0, mi], [mi, i1]); }
  }
  return pts.filter((_, i) => keep[i]).map((p) => [p[0], p[1]]);
}
function dashes(s0, s1, L1, L2) { const out = []; for (let s = s0; s < s1 - 0.05; s += L1 + L2) out.push([s, Math.min(s + L1, s1)]); return out; }
function arc(C, R, A, B) {   // 중심 C, A→B 짧은 쪽 호 (양 끝 제외)
  const a0 = Math.atan2(A[1] - C[1], A[0] - C[0]); let sw = Math.atan2(B[1] - C[1], B[0] - C[0]) - a0;
  while (sw > Math.PI) sw -= 2 * Math.PI; while (sw <= -Math.PI) sw += 2 * Math.PI;
  const n = Math.max(2, Math.ceil(Math.abs(sw) / (Math.PI / 24))), out = [];
  for (let k = 1; k < n; k++) { const a = a0 + sw * k / n; out.push([C[0] + R * Math.cos(a), C[1] + R * Math.sin(a)]); }
  return out;
}

// ---------------------------------------------------------------- 횡단 구성
const speedRow = (tab, v, cls) => (cls === 'expressway' ? tab.expressway : v >= 80 ? tab[80] : v >= 70 && tab[70] ? tab[70] : v >= 60 ? tab[60] : tab[0]);
export function laneMin(cls, area, speed) {
  if (cls === 'complex') return { v: ROAD_LAW.laneWidthTraffic.v, low: ROAD_LAW.laneWidthTraffic.low, law: ROAD_LAW.laneWidthTraffic };
  const v = speedRow(ROAD_LAW.laneWidth.v, speed, cls)[area];
  const low = area === 'urban' && speed <= ROAD_LAW.laneWidth.lowSpeed ? ROAD_LAW.laneWidth.low : v;
  return { v, low, law: ROAD_LAW.laneWidth };
}
export const shoulderMin = (cls, area, speed) => speedRow(ROAD_LAW.shoulder.v, speed, cls)[area];
export const medianMin = (cls, area) => ROAD_LAW.median.v[cls === 'expressway' ? 'expressway' : 'general'][area];

// 프리셋·덮어쓰기를 합쳐 빠진 값을 채운 spec (배열은 [왼쪽, 오른쪽] = 정방향 기준)
export function resolve(input) {
  const base = typeof input === 'string' ? PRESETS[input] : input && input.preset ? { ...PRESETS[input.preset], ...input } : { ...(input || {}) };
  if (!base) throw new Error(`도로 프리셋 없음: ${input}`);
  const cls = base.cls || 'local', area = cls === 'complex' ? 'urban' : (base.area || 'urban');
  const speed = base.speed || CLS_SPEED[cls] || 40;
  const fwd = Math.max(0, Math.min(6, base.fwd ?? 1 | 0)), bwd = Math.max(0, Math.min(6, base.bwd ?? 0 | 0));
  const lm = laneMin(cls, area, speed);
  const laneW = base.laneW || (cls === 'complex' ? lm.low : lm.v);
  const two = fwd > 0 && bwd > 0;
  const median = two ? (base.median ?? (fwd + bwd >= 6 ? Math.max(2, medianMin(cls, area)) : 0)) : 0;
  const sidewalk = base.sidewalk ? [base.sidewalk[0] || 0, base.sidewalk[1] || 0] : cls === 'complex' ? [0, 1.5] : [2, 2];
  const curbH = base.curbH ?? ROAD_LAW.curb.v.h, curbW = base.curbW ?? ROAD_LAW.curb.v.w;
  const shoulder = base.shoulder ? [...base.shoulder] : sidewalk.map((w) => (w > 0 || cls === 'complex' ? 0 : shoulderMin(cls, area, speed)));
  const edgeLine = base.edgeLine ? [...base.edgeLine] : sidewalk.map((w) => !(w > 0));
  return {
    preset: base.preset || (typeof input === 'string' ? input : undefined), label: base.label,
    cls, area, speed, fwd, bwd, laneW, median, sidewalk, curbH, curbW, shoulder, edgeLine,
    passing: !!base.passing, sight: base.sight || 0, crosswalk: base.crosswalk !== false, markings: base.markings ?? cls !== 'complex',
    cornerR: base.cornerR || ROAD_LAW.cornerR.v[cls] || 8,
  };
}
// 방향을 뒤집은 spec (간선을 거꾸로 이을 때)
export function flip(sp) {
  return { ...sp, fwd: sp.bwd, bwd: sp.fwd, sidewalk: [sp.sidewalk[1], sp.sidewalk[0]], shoulder: [sp.shoulder[1], sp.shoulder[0]], edgeLine: [sp.edgeLine[1], sp.edgeLine[0]] };
}
const specKey = (sp) => JSON.stringify({ ...sp, label: undefined, preset: undefined });

// spec → 띠 (오프셋 a<b): 차로·길어깨·중앙분리대·연석·보도
export function section(input) {
  const sp = input && input.laneW && input.sidewalk && input.shoulder ? input : resolve(input);
  const W = sp.laneW, two = sp.fwd > 0 && sp.bwd > 0, mid = two ? sp.median : 0;
  const strips = [], lanes = [];
  if (two) {
    for (let k = 0; k < sp.bwd; k++) lanes.push({ dir: -1, idx: k, a: -mid / 2 - (k + 1) * W, b: -mid / 2 - k * W });
    for (let k = 0; k < sp.fwd; k++) lanes.push({ dir: 1, idx: k, a: mid / 2 + k * W, b: mid / 2 + (k + 1) * W });
  } else {
    const n = sp.fwd || sp.bwd, dir = sp.fwd ? 1 : -1, x0 = -n * W / 2;
    for (let k = 0; k < n; k++) { const j = dir > 0 ? k : n - 1 - k; lanes.push({ dir, idx: k, a: x0 + j * W, b: x0 + (j + 1) * W }); }   // 1차로 = 진행 방향 왼쪽
  }
  for (const l of lanes) { l.a += 0; l.b += 0; }   // -0 없애기
  lanes.sort((p, q) => p.a - q.a);
  const laneL = lanes[0].a, laneR = lanes[lanes.length - 1].b;
  const cA = laneL - sp.shoulder[0], cB = laneR + sp.shoulder[1];
  for (const l of lanes) strips.push({ kind: 'lane', ...l });
  if (sp.shoulder[0] > 0) strips.push({ kind: 'shoulder', a: cA, b: laneL });
  if (sp.shoulder[1] > 0) strips.push({ kind: 'shoulder', a: laneR, b: cB });
  let median = null;
  if (mid > 0) {
    const mg = sp.speed >= 80 ? ROAD_LAW.median.marginal.fast : ROAD_LAW.median.marginal.slow, h = Math.max(0.1, mid / 2 - mg);
    median = { a: -mid / 2, b: mid / 2, raised: [-h, h] };
    strips.push({ kind: 'median', a: -mid / 2, b: mid / 2 });
  }
  let oA = cA, oB = cB;
  if (sp.sidewalk[0] > 0) { strips.push({ kind: 'curb', a: cA - sp.curbW, b: cA }, { kind: 'sidewalk', a: cA - sp.curbW - sp.sidewalk[0], b: cA - sp.curbW }); oA = cA - sp.curbW - sp.sidewalk[0]; }
  if (sp.sidewalk[1] > 0) { strips.push({ kind: 'curb', a: cB, b: cB + sp.curbW }, { kind: 'sidewalk', a: cB + sp.curbW, b: cB + sp.curbW + sp.sidewalk[1] }); oB = cB + sp.curbW + sp.sidewalk[1]; }
  strips.sort((p, q) => p.a - q.a);
  return { spec: sp, strips, lanes, carriage: [cA, cB], laneEdge: [laneL, laneR], outer: [oA, oB], median, width: oB - oA, carriageWidth: cB - cA, two };
}

// 세로 노면표시 (오프셋·색·점선). group: 차선이 나누는 차로의 진행 방향 (교차로 앞 실선 구간을 정할 때 씀)
export function lineMarks(sec) {
  const sp = sec.spec, Lw = ROAD_LAW.lines.v, out = [];
  if (!sp.markings) return out;
  const dashKey = sp.cls === 'expressway' ? 'expressway' : sp.area;
  if (sec.two && !sec.median) {
    if (sec.carriageWidth >= ROAD_LAW.centerline.minWidth - 1e-9) {
      if (sp.fwd === 1 && sp.bwd === 1) {
        const dashed = sp.passing && (sp.sight || 0) >= (ROAD_LAW.passingSight.v[Math.min(80, Math.max(20, Math.round(sp.speed / 10) * 10))] || Infinity);
        out.push({ kind: 'center', off: 0, color: 'yellow', w: Lw.center.w, dash: dashed ? Lw.center.dash : null });
      } else {
        const d = (Lw.centerDouble.gap + Lw.centerDouble.w) / 2;
        out.push({ kind: 'center', off: -d, color: 'yellow', w: Lw.centerDouble.w, dash: null }, { kind: 'center', off: d, color: 'yellow', w: Lw.centerDouble.w, dash: null });
      }
    }
  }
  if (sec.median) for (const s of [-1, 1]) out.push({ kind: 'median-edge', off: s * (sec.median.b - Lw.center.w / 2 - 0.02), color: 'yellow', w: Lw.center.w, dash: null });
  for (const dir of [-1, 1]) {
    const ls = sec.lanes.filter((l) => l.dir === dir).sort((p, q) => p.a - q.a);
    for (let k = 1; k < ls.length; k++) out.push({ kind: 'lane', off: ls[k].a, color: 'white', w: Lw.lane.w, dash: Lw.lane.dash[dashKey], group: dir });
  }
  const [lL, lR] = sec.laneEdge, w = Lw.edge.w;
  if (sp.edgeLine[0]) out.push({ kind: 'edge', off: sp.shoulder[0] >= w ? lL - w / 2 : lL + w / 2, color: 'white', w, dash: null });
  if (sp.edgeLine[1]) out.push({ kind: 'edge', off: sp.shoulder[1] >= w ? lR + w / 2 : lR - w / 2, color: 'white', w, dash: null });
  return out;
}

// ---------------------------------------------------------------- 법령 판정 (도로 하나)
export function checkSection(sec) {
  const sp = sec.spec, out = [];
  const lm = laneMin(sp.cls, sp.area, sp.speed);
  const minLane = Math.min(...sec.lanes.map((l) => l.b - l.a));
  out.push({ id: 'lane-width', label: lm.law.label, basis: lm.law.basis, verified: lm.law.ok, value: `차로 폭 ${r3(minLane)}m (기준 ${lm.v}m${lm.low < lm.v ? `, 예외 ${lm.low}m` : ''})`, ok: minLane >= lm.v - 1e-9 ? true : minLane >= lm.low - 1e-9 ? 'warn' : false });
  const walks = sp.sidewalk.filter((w) => w > 0);
  if (sp.cls === 'complex') {
    const L = ROAD_LAW.complexRoad;
    out.push({ id: 'complex-width', label: L.label, basis: L.basis, verified: L.ok, value: `도로 폭 ${r3(sec.width)}m, 보도 ${walks.length ? Math.max(...walks) : 0}m`, ok: sec.width >= L.v - 1e-9 && walks.some((w) => w >= L.sidewalk - 1e-9) });
    if (walks.length) { const C = ROAD_LAW.complexCurb; out.push({ id: 'complex-curb', label: C.label, basis: C.basis, verified: C.ok, value: `연석 높이 ${Math.round(sp.curbH * 100)}cm`, ok: sp.curbH >= C.v - 1e-9 }); }
  } else if (walks.length) {
    const S = ROAD_LAW.sidewalk, w = Math.min(...walks), lowOk = sp.area === 'rural' || sp.cls === 'local';
    out.push({ id: 'sidewalk', label: S.label, basis: S.basis, verified: S.ok, value: `보도 유효폭 ${r3(w)}m`, ok: w >= S.v - 1e-9 ? true : lowOk && w >= S.low - 1e-9 ? 'warn' : false });
  }
  if (walks.length) { const C = ROAD_LAW.curbMax; out.push({ id: 'curb-max', label: C.label, basis: C.basis, verified: C.ok, value: `연석 높이 ${Math.round(sp.curbH * 100)}cm`, ok: sp.curbH <= C.v + 1e-9 }); }
  if (sec.two && sp.fwd + sp.bwd >= ROAD_LAW.median.lanes && sp.cls !== 'complex') {
    const M = ROAD_LAW.median, need = medianMin(sp.cls, sp.area);
    out.push({ id: 'median', label: M.label, basis: M.basis, verified: M.ok, value: sec.median ? `중앙분리대 ${r3(sp.median)}m (최소 ${need}m)` : '중앙분리대 없음 (황색 복선으로 나눔)', ok: sec.median ? sp.median >= need - 1e-9 : 'warn' });
  }
  if (sp.cls !== 'complex') sp.sidewalk.forEach((w, i) => {
    if (w > 0) return; const need = shoulderMin(sp.cls, sp.area, sp.speed), S = ROAD_LAW.shoulder;
    out.push({ id: `shoulder-${i ? 'R' : 'L'}`, label: S.label, basis: S.basis, verified: S.ok, value: `${i ? '오른쪽' : '왼쪽'} 길어깨 ${r3(sp.shoulder[i])}m (최소 ${need}m)`, ok: sp.shoulder[i] >= need - 1e-9 });
  });
  if (sp.markings) {
    const C = ROAD_LAW.centerline, marks = lineMarks(sec).filter((m) => m.kind === 'center');
    const what = !sec.two ? '일방통행 (중앙선 없음)' : sec.median ? '중앙분리대' : !marks.length ? `차도 폭 ${r3(sec.carriageWidth)}m < 6m: 중앙선 없음` : marks.length === 2 ? '황색 실선 복선' : marks[0].dash ? '황색 점선 (앞지르기 허용)' : '황색 실선';
    out.push({ id: 'centerline', label: C.label, basis: C.basis, verified: C.ok, value: what, ok: true });
  }
  return out;
}

// ---------------------------------------------------------------- 도로망 → 면·노면표시
export function build(net, opts = {}) {
  const nodes = new Map((net.nodes || []).map((n) => [n.id, n])), issues = [];
  const pos = (id) => { const n = nodes.get(id); return [n.x, n.y]; };
  const edges = (net.edges || []).filter((e) => { const ok = nodes.has(e.a) && nodes.has(e.b) && e.a !== e.b; if (!ok) issues.push({ rule: 'bad-edge', id: e.id, msg: `도로 ${e.id}: 끝 노드가 없거나 같음` }); return ok; })
    .map((e) => ({ ...e, sp: resolve(e.spec || 'two-1x1') }));
  const inc = new Map(); for (const n of nodes.keys()) inc.set(n, []);
  for (const e of edges) { inc.get(e.a).push({ e, end: 0 }); inc.get(e.b).push({ e, end: 1 }); }
  const ptsOf = (e, rev) => { const p = [pos(e.a), ...(e.via || []).map((q) => [q[0], q[1]]), pos(e.b)]; return rev ? p.reverse() : p; };

  // 1. 같은 구성으로 이어지는 간선을 한 도로로 (가지 없는 노드에서만)
  const used = new Set(), roads = [], byId = new Map(edges.map((e) => [e.id, e]));
  for (const e of edges) {
    if (used.has(e.id)) continue; used.add(e.id);
    let pts = ptsOf(e), sp = e.sp, A = e.a, B = e.b, ids = [e.id], last = e;
    for (;;) {   // B 쪽으로
      const list = inc.get(B); if (list.length !== 2 || B === A) break;
      const nx = list.find((x) => x.e !== last); if (!nx || used.has(nx.e.id)) break;
      const rev = nx.end === 1, s2 = rev ? flip(nx.e.sp) : nx.e.sp; if (specKey(s2) !== specKey(sp)) break;
      pts = pts.concat(ptsOf(nx.e, rev).slice(1)); B = rev ? nx.e.a : nx.e.b; used.add(nx.e.id); ids.push(nx.e.id); last = nx.e;
    }
    last = e;
    for (;;) {   // A 쪽으로
      const list = inc.get(A); if (list.length !== 2 || B === A) break;
      const nx = list.find((x) => x.e !== last); if (!nx || used.has(nx.e.id)) break;
      const rev = nx.end === 0, s2 = rev ? flip(nx.e.sp) : nx.e.sp; if (specKey(s2) !== specKey(sp)) break;
      pts = ptsOf(nx.e, rev).slice(0, -1).concat(pts); A = rev ? nx.e.b : nx.e.a; used.add(nx.e.id); ids.unshift(nx.e.id); last = nx.e;
    }
    pts = dedupe(pts); const cs = cum(pts);
    const crossings = ids.flatMap((id) => byId.get(id).crossings || []);   // 블록 중간 횡단보도 자리 (도면 점)
    roads.push({ id: ids[0], edges: ids, a: A, b: B, pts, cs, L: cs[cs.length - 1], sec: section(sp), trim: [0, 0], ends: [null, null], crossings });
  }

  // 2. 노드마다 도로 끝 모으기 → 교차로 모퉁이
  const at = new Map(); for (const n of nodes.keys()) at.set(n, []);
  for (const r of roads) { at.get(r.a).push({ r, end: 0 }); at.get(r.b).push({ r, end: 1 }); }
  const junctions = [], polys = [], lines = [], marks = [];
  for (const [nid, list] of at) {
    if (list.length < 2) { for (const x of list) x.r.ends[x.end] = { kind: 'dead' }; continue; }
    const N = pos(nid);
    const E = list.map(({ r, end }) => {
      const tg = end === 0 ? pointAt(r.pts, r.cs, 0).t : pointAt(r.pts, r.cs, r.L).t, u = end === 0 ? tg : [-tg[0], -tg[1]];
      const [cA, cB] = r.sec.carriage, [oA, oB] = r.sec.outer, sw = r.sec.spec.sidewalk;
      const side = end === 0 ? { eL: -cA, eR: cB, oL: -oA, oR: oB, wL: sw[0] > 0, wR: sw[1] > 0 } : { eL: cB, eR: -cA, oL: oB, oR: -oA, wL: sw[1] > 0, wR: sw[0] > 0 };
      return { r, end, u, l: leftN(u), rt: rightN(u), ang: Math.atan2(u[1], u[0]), need: 0, R: r.sec.spec.cornerR, curbW: r.sec.spec.curbW, ...side };
    }).sort((p, q) => p.ang - q.ang || p.r.id.localeCompare?.(q.r.id) || 0);
    const k = E.length, corners = [];
    for (let i = 0; i < k; i++) {
      const A = E[i], B = E[(i + 1) % k];
      let th = B.ang - A.ang; if (th <= 1e-9) th += 2 * Math.PI;
      const c = { A, B, th, fillet: false };
      const solve = (dA, dB, R) => {   // A 왼쪽 선(dA+R)과 B 오른쪽 선(dB+R)의 교점 → 모퉁이 원 중심
        const rhs = [B.rt[0] * (dB + R) - A.l[0] * (dA + R), B.rt[1] * (dB + R) - A.l[1] * (dA + R)], bv = [-B.u[0], -B.u[1]], det = cross(A.u, bv);
        if (Math.abs(det) < 1e-6) return null;
        const t = cross(rhs, bv) / det, s = cross(A.u, rhs) / det;
        return { t, s, C: P(N, A.u, t, A.l, dA + R), Ta: P(N, A.u, t, A.l, dA), Tb: P(N, B.u, s, B.rt, dB) };
      };
      if (th > 0.05 && th < Math.PI - 0.05) {
        const R = Math.max(A.R, B.R), f = solve(A.eL, B.eR, R);
        if (f && f.t > -1e-6 && f.s > -1e-6) {
          Object.assign(c, { fillet: true, R, ...f }); A.need = Math.max(A.need, f.t); B.need = Math.max(B.need, f.s);
          c.walk = A.wL && B.wR;
          if (c.walk) {
            const R2 = Math.max(R - Math.max(A.oL - A.eL, B.oR - B.eR), 0.5), g = solve(A.oL, B.oR, R2);
            if (g && g.t > -1e-6 && g.s > -1e-6) { c.outer = { R: R2, ...g }; A.need = Math.max(A.need, g.t); B.need = Math.max(B.need, g.s); }
            else c.walk = false;
          }
        }
      }
      if (!c.fillet) {
        c.walk = A.wL && B.wR;
        if (c.walk && th > Math.PI + 0.05) {   // 바깥으로 꺾인 쪽: 보도 바깥선끼리 만나는 점
          const rhs = [B.rt[0] * B.oR - A.l[0] * A.oL, B.rt[1] * B.oR - A.l[1] * A.oL], bv = [-B.u[0], -B.u[1]], det = cross(A.u, bv);
          if (Math.abs(det) > 1e-6) { const t = cross(rhs, bv) / det; if (Math.abs(t) < 60) c.X = P(N, A.u, t, A.l, A.oL); }
        }
      }
      corners.push(c);
    }
    for (const e of E) { e.d = Math.max(e.need, 0) + 0.01; e.r.trim[e.end] = e.d; e.r.ends[e.end] = { kind: 'junction', node: nid, deg: k, minor: !!nodes.get(nid).minor }; }
    // 교차로 차도 면 (반시계): 도로마다 오른쪽 끝점 → 왼쪽 끝점 → 모퉁이 호 → 다음 도로
    const ring = [];
    for (let i = 0; i < k; i++) {
      const e = E[i], c = corners[i];
      ring.push(P(N, e.u, e.d, e.rt, e.eR), P(N, e.u, e.d, e.l, e.eL));
      if (c.fillet) { ring.push(c.Ta, ...arc(c.C, c.R, c.Ta, c.Tb), c.Tb); }
    }
    const jpoly = dedupe(ring);
    polys.push({ kind: 'junction', node: nid, pts: jpoly });
    // 모퉁이 연석·보도
    for (const c of corners) {
      if (!c.walk) continue;
      const A = c.A, B = c.B;
      const inner = dedupe(c.fillet ? [P(N, A.u, A.d, A.l, A.eL), c.Ta, ...arc(c.C, c.R, c.Ta, c.Tb), c.Tb, P(N, B.u, B.d, B.rt, B.eR)] : [P(N, A.u, A.d, A.l, A.eL), P(N, B.u, B.d, B.rt, B.eR)]);
      const outer = dedupe(c.fillet && c.outer ? [P(N, A.u, A.d, A.l, A.oL), c.outer.Ta, ...arc(c.outer.C, c.outer.R, c.outer.Ta, c.outer.Tb), c.outer.Tb, P(N, B.u, B.d, B.rt, B.oR)]
        : [P(N, A.u, A.d, A.l, A.oL), ...(c.X ? [c.X] : []), P(N, B.u, B.d, B.rt, B.oR)]);
      const cw = Math.max(A.curbW, B.curbW), curbOut = offset(inner, cw);   // 안쪽 선은 교차로를 반시계로 돌므로 오른쪽(+)이 바깥
      polys.push({ kind: 'curb', node: nid, pts: [...inner, ...curbOut.slice().reverse()] });
      polys.push({ kind: 'sidewalk', node: nid, pts: [...curbOut, ...outer.slice().reverse()] });
    }
    junctions.push({ node: nid, x: N[0], y: N[1], deg: k, minor: !!nodes.get(nid).minor, roads: E.map((e) => ({ road: e.r.id, end: e.end, trim: r3(e.d) })) });
  }

  // 3. 도로 띠·노면표시
  const LW = ROAD_LAW, CW = LW.crosswalk.v, SL = LW.stopLine.v, AR = LW.arrow.v, lanesOut = [];
  for (const r of roads) {
    const sec = r.sec, sp = sec.spec, [s0, s1] = [r.trim[0], r.L - r.trim[1]];
    if (s1 - s0 < 1) { issues.push({ rule: 'road-too-short', id: r.id, msg: `도로 ${r.id}: 교차로 모퉁이를 빼면 길이가 ${r3(s1 - s0)}m뿐 (연석 반지름을 줄이거나 노드를 떼어 놓기)` }); continue; }
    const line = slice(r.pts, r.cs, s0, s1);
    const [cA, cB] = sec.carriage;
    polys.push({ kind: 'carriage', road: r.id, pts: band(line, cA, cB) });
    for (const st of sec.strips) if (st.kind === 'curb' || st.kind === 'sidewalk') polys.push({ kind: st.kind, road: r.id, pts: band(line, st.a, st.b) });
    // 끝마다: 횡단보도·정지선 위치
    const walkBoth = sp.sidewalk[0] > 0 && sp.sidewalk[1] > 0;
    const endInfo = [0, 1].map((end) => {
      const j = r.ends[end] && r.ends[end].kind === 'junction' && !r.ends[end].minor, cw = j && sp.crosswalk && walkBoth;   // minor: 단지 진입로가 붙는 곳 (주 도로는 표시 없이 지나감)
      const sgn = end === 0 ? 1 : -1, base = end === 0 ? s0 : s1;   // base에서 도로 안쪽으로 sgn 방향
      const cwRange = cw ? [base + sgn * CW.edge, base + sgn * (CW.edge + CW.width)] : null;
      const markEnd = base + sgn * (cw ? CW.edge + CW.width + 0.5 : 0.5);
      const stop = j && sp.markings ? base + sgn * (cw ? CW.edge + CW.width + SL.setback : 1.0) : null;
      return { j, cw, cwRange, markEnd, stop, sgn };
    });
    const m0 = endInfo[0].markEnd, m1 = endInfo[1].markEnd;
    // 블록 중간 횡단보도 (간선 crossings: 보행 문주 앞 등): 중심선에서 가장 가까운 자리. 교차로 쪽 표시와 8m 넘게 떨어진 것만
    const mids = r.crossings.map((p) => project(r.pts, r.cs, p)).filter((s) => s > m0 + 8 && s < m1 - 8).sort((x, y) => x - y);
    const midGaps = mids.map((s) => { const h = CW.width / 2 + (sp.markings ? SL.setback + SL.w : 0.5); return [s - h, s + h]; });
    if (sec.median && m1 - m0 > 2) for (const [p, q] of cutOut([[m0, m1]], midGaps.map(([a, b]) => [a + SL.setback, b - SL.setback]))) if (q - p > 2) polys.push({ kind: 'median', road: r.id, pts: band(slice(r.pts, r.cs, p, q), sec.median.raised[0], sec.median.raised[1]) });
    // 세로선
    if (m1 - m0 > 1) for (const lm of lineMarks(sec)) {
      let a = m0, b = m1; const pieces = [];
      if (lm.kind === 'lane') {   // 차로가 다가가는 끝: 정지선까지, 그 앞 noChange m는 실선
        const appr = lm.group > 0 ? 1 : 0, ei = endInfo[appr];
        if (ei.stop != null) { if (appr === 1) b = ei.stop - SL.w; else a = ei.stop + SL.w; }
        const solidLen = ei.j ? LW.noChange.v : 0;
        if (appr === 1) { const cut = Math.max(a, b - solidLen); pieces.push(...dashes(a, cut, lm.dash[0], lm.dash[1]), ...(b > cut ? [[cut, b, 'solid']] : [])); }
        else { const cut = Math.min(b, a + solidLen); pieces.push(...(cut > a ? [[a, cut, 'solid']] : []), ...dashes(cut + lm.dash[1] * 0, b, lm.dash[0], lm.dash[1])); }
      } else if (lm.dash) pieces.push(...dashes(a, b, lm.dash[0], lm.dash[1]));
      else pieces.push([a, b]);
      for (const [p, q, how] of cutOut(pieces, midGaps)) if (q - p > 0.05) lines.push({ kind: how === 'solid' && lm.kind === 'lane' ? 'no-change' : lm.kind, road: r.id, color: lm.color, w: lm.w, pts: offset(slice(r.pts, r.cs, p, q), lm.off) });
    }
    // 가로 표시: 횡단보도(줄은 차도 폭에 가운데 맞춤)·정지선(그 방향 차로만, 중앙선에서 10cm 띄움)·화살표
    const zebra = (p, q, tag) => {
      const seg = slice(r.pts, r.cs, Math.min(p, q), Math.max(p, q)), width = cB - cA, pitch = CW.stripe + CW.gap, n = Math.floor((width - 0.3 + CW.gap) / pitch), x0 = (cA + cB) / 2 - (n * pitch - CW.gap) / 2;
      for (let i = 0; i < n; i++) marks.push({ kind: 'crosswalk', road: r.id, ...tag, color: 'white', pts: band(seg, x0 + i * pitch, x0 + i * pitch + CW.stripe) });
    };
    const stopBar = (dirIn, p, q, tag) => {
      const ls = sec.lanes.filter((l) => l.dir === dirIn); if (!ls.length) return false;
      const a = Math.min(...ls.map((l) => l.a)), b = Math.max(...ls.map((l) => l.b));
      const lo = sec.two && !sec.median ? (dirIn > 0 ? 0.1 : a) : a, hi = sec.two && !sec.median ? (dirIn > 0 ? b : -0.1) : b;
      marks.push({ kind: 'stop', road: r.id, ...tag, color: 'white', pts: band(slice(r.pts, r.cs, p, q), lo, hi) }); return true;
    };
    for (const s of mids) {
      zebra(s - CW.width / 2, s + CW.width / 2, { mid: true });
      if (sp.markings) { stopBar(1, s - CW.width / 2 - SL.setback - SL.w, s - CW.width / 2 - SL.setback, { mid: true }); stopBar(-1, s + CW.width / 2 + SL.setback, s + CW.width / 2 + SL.setback + SL.w, { mid: true }); }
    }
    for (const [end, ei] of endInfo.entries()) {
      if (ei.cw) zebra(ei.cwRange[0], ei.cwRange[1], { end });
      if (ei.stop == null) continue;
      const dirIn = end === 1 ? 1 : -1, ls = sec.lanes.filter((l) => l.dir === dirIn);
      if (!stopBar(dirIn, end === 1 ? ei.stop - SL.w : ei.stop, end === 1 ? ei.stop : ei.stop + SL.w, { end })) continue;
      // 화살표 (직진): 정지선 뒤 back m부터 len m
      const sTip = end === 1 ? ei.stop - SL.w - AR.back : ei.stop + SL.w + AR.back;
      for (const l of ls) {
        const sTail = sTip - dirIn * AR.len; if ((end === 1 && sTail < m0 + 2) || (end === 0 && sTail > m1 - 2)) continue;
        const c = (l.a + l.b) / 2, f = pointAt(r.pts, r.cs, (sTip + sTail) / 2), t = [f.t[0] * dirIn, f.t[1] * dirIn], n = rightN(t);
        const o = P(f.p, f.t, 0, rightN(f.t), c), h = AR.len / 2;
        const loc = [[-h, -AR.shaftHalf], [h - AR.head, -AR.shaftHalf], [h - AR.head, -AR.headHalf], [h, 0], [h - AR.head, AR.headHalf], [h - AR.head, AR.shaftHalf], [-h, AR.shaftHalf]];
        marks.push({ kind: 'arrow', road: r.id, end, lane: l.idx, color: 'white', pts: loc.map(([x, y]) => P(o, t, x, n, -y)) });
      }
    }
    // 차로 중심선 (차량 배치용): 진행 방향으로
    for (const l of sec.lanes) { const c = offset(line, (l.a + l.b) / 2); lanesOut.push({ road: r.id, dir: l.dir, idx: l.idx, width: r3(l.b - l.a), pts: l.dir > 0 ? c : c.reverse() }); }
  }

  // 4. 판정
  const checks = [];
  for (const r of roads) for (const c of checkSection(r.sec)) checks.push({ road: r.id, ...c });
  for (const r of roads) {   // 단지 안 막다른 도로 예외
    const sp = r.sec.spec; if (sp.cls !== 'complex') continue;
    const dead = r.ends.filter((e) => e && e.kind === 'dead').length;
    if (dead === 1 && r.L < ROAD_LAW.complexDeadEnd.len) {
      const i = checks.findIndex((c) => c.road === r.id && c.id === 'complex-width'), D = ROAD_LAW.complexDeadEnd;
      if (i >= 0 && checks[i].ok === false && r.sec.width >= D.v - 1e-9) checks[i] = { ...checks[i], ok: 'warn', value: `${checks[i].value} · 길이 ${r3(r.L)}m 막다른 도로 (100세대 미만이면 4m 이상 허용)`, basis: `${checks[i].basis}, ${D.basis}` };
    }
  }
  for (const r of roads) if (r.trim[0] + r.trim[1] > r.L) checks.push({ road: r.id, id: 'too-short', label: '교차로 사이 도로 길이', value: `${r3(r.L)}m < 모퉁이 ${r3(r.trim[0] + r.trim[1])}m`, ok: false, basis: '기하 (연석 반지름)', verified: true });

  const sum = (k) => r3(polys.filter((p) => k.includes(p.kind)).reduce((s, p) => s + area(p.pts), 0));
  const roadsOut = roads.map((r) => ({ id: r.id, edges: r.edges, a: r.a, b: r.b, length: r3(r.L), trim: r.trim.map(r3), spec: r.sec.spec, section: { width: r3(r.sec.width), carriage: r.sec.carriage.map(r3), outer: r.sec.outer.map(r3), lanes: r.sec.lanes.map((l) => ({ dir: l.dir, idx: l.idx, a: r3(l.a), b: r3(l.b) })) }, centerline: r.pts }));
  return { roads: roadsOut, junctions, polys, lines, marks, lanes: lanesOut, checks, issues, areas: { carriage: sum(['carriage', 'junction']), sidewalk: sum(['sidewalk', 'curb']), median: sum(['median']) } };
}

// ---------------------------------------------------------------- 현장 앵커 → 도로망
// ---------------------------------------------------------------- 수치지도 도로 (mapdata.buildRoads가 잰 값) → spec·도로망
// 차로수·일방통행·분리대는 지도 속성 그대로. 차도 폭 = 경계(edge) − 보도(walk). 차로 폭은 차도를 차로로 나눈 값(3.5m까지), 남는 폭은 양쪽 길어깨
// 중심선은 지도 선(대개 도로 가운데)이 아니라 차로 구성상 중앙선 자리로 옮김 (shift, 오른쪽 +). 양방향 홀수 차로는 정방향에 한 차로 더
// 1차로 양방통행(골목)은 양방향이 한 차로를 나눠 쓰는 길이라 노면표시 없음
export function specFromMap(m) {
  const n = Math.max(1, m.lanes | 0), cls = m.auto ? 'expressway' : n >= 6 ? 'arterial' : n >= 4 ? 'collector' : 'local';
  const one = !!m.oneway, fwd = one ? n : Math.max(1, n - (n >> 1)), bwd = one ? 0 : Math.max(1, n >> 1);
  const curbW = ROAD_LAW.curb.v.w, half = (m.width || 6) / 2, edge = m.edge || [half, half], walk = (m.walk || [0, 0]).map((w) => (w > curbW + 0.3 ? w : 0));
  const cL = edge[0] - walk[0], cR = edge[1] - walk[1], C = Math.max(2, cL + cR);
  const med = !one && m.median ? Math.max(1, medianMin(cls, 'urban')) : 0, k = fwd + bwd;
  const laneW = Math.floor(Math.min(3.5, (C - med) / k) * 20) / 20, slack = Math.max(0, C - med - k * laneW), sh = Math.round((slack / 2) * 100) / 100;
  const c0 = -cL + sh + (one ? (k * laneW) / 2 : bwd * laneW + med / 2);
  const spec = { label: '수치지도 도로', cls, area: 'urban', fwd, bwd, laneW, median: med, sidewalk: walk.map((w) => (w > 0 ? Math.round((w - curbW) * 100) / 100 : 0)), shoulder: [sh, sh], markings: n >= 2 };
  return { spec, shift: Math.round(c0 * 100) / 100 };
}
// 수치지도 도로 목록 → { nodes, edges }. 끝점이 둘 이상 닿는 곳(0.1m 안)이 교차로 노드. 교차로 노드는 지도 선 끝 그대로, 나머지 점은 shift만큼 옮김
export function fromMap(list, { tol = 0.3 } = {}) {
  if (!list || !list.length) return null;
  const K = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`, cnt = new Map();
  for (const m of list) for (const p of [m.pts[0], m.pts[m.pts.length - 1]]) cnt.set(K(p), (cnt.get(K(p)) || 0) + 1);
  const nodes = [], shared = new Map();
  const node = (p, q) => {   // p: 지도 선 끝, q: 옮긴 끝 (막다른 끝에 씀)
    const k = K(p);
    if (cnt.get(k) > 1) { if (!shared.has(k)) { shared.set(k, `m${nodes.length}`); nodes.push({ id: `m${nodes.length}`, x: p[0], y: p[1] }); } return shared.get(k); }
    nodes.push({ id: `m${nodes.length}`, x: q[0], y: q[1] }); return `m${nodes.length - 1}`;
  };
  const edges = [], rd = (p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
  list.forEach((m, i) => {
    const pts = simplify(m.pts, tol); if (pts.length < 2 || cum(pts)[pts.length - 1] < 1) return;
    const { spec, shift } = specFromMap(m), q = Math.abs(shift) > 0.02 ? offset(pts, shift) : pts;
    const a = node(pts[0], q[0]), b = node(pts[pts.length - 1], q[q.length - 1]);
    if (a === b) {   // 고리: 가운데 점에서 둘로
      if (pts.length < 3) return; const h = pts.length >> 1; nodes.push({ id: `m${nodes.length}`, x: q[h][0], y: q[h][1] }); const mid = `m${nodes.length - 1}`;
      edges.push({ id: `map${i}`, a, b: mid, via: q.slice(1, h).map(rd), spec }, { id: `map${i}~`, a: mid, b, via: q.slice(h + 1, -1).map(rd), spec });
    } else edges.push({ id: `map${i}`, a, b, via: q.slice(1, -1).map(rd), spec });
  });
  if (!edges.length) return null;
  // 교차로 사이가 모퉁이보다 짧은 도로(지도에서 넓은 교차로 안의 짧은 이음 선): 그 양 끝 교차로에 닿는 도로의 모퉁이 반지름을 줄여 감 (최소 2m)
  for (let it = 0; it < 5; it++) {
    const out = build({ nodes, edges }), short = out.issues.filter((s) => s.rule === 'road-too-short').map((s) => out.roads.find((r) => r.id === s.id)).filter(Boolean);
    const at = new Set(short.flatMap((r) => [r.a, r.b]));
    const hit = edges.filter((e) => (at.has(e.a) || at.has(e.b)) && (e.spec.cornerR ?? ROAD_LAW.cornerR.v[e.spec.cls]) > 2);
    if (!hit.length) break;
    for (const e of hit) e.spec = { ...e.spec, cornerR: Math.max(2, Math.round((e.spec.cornerR ?? ROAD_LAW.cornerR.v[e.spec.cls]) * 0.6 * 10) / 10) };
  }
  return { nodes, edges };
}

// ---------------------------------------------------------------- 단지 진입로
// 단지 출입구(대지 가장자리 점 from) → 가장 가까운 바깥 도로 중심선 위 점까지 진입로 간선. 도로는 그 점에서 둘로 나누고 노드는 minor(횡단보도·정지선 없음)
// 도로 끝에서 minEnd m 안(교차로 바로 옆)에는 붙이지 않음. 반환: 새 { nodes, edges } (못 이으면 null)
export const DRIVEWAY = { label: '단지 진입로', cls: 'complex', fwd: 1, bwd: 1, laneW: 3, sidewalk: [0, 0], markings: false, crosswalk: false, cornerR: 6 };
export function connect(net, from, { id = 'gate', spec = DRIVEWAY, maxD = 45, minEnd = 12 } = {}) {
  if (!net || !from) return null;
  const at = (nid) => { const q = net.nodes.find((n) => n.id === nid); return [q.x, q.y]; };
  let best = null;
  for (const e of net.edges) {
    const P = [at(e.a), ...(e.via || []), at(e.b)], cs = cum(P), L = cs[cs.length - 1], s = project(P, cs, from), q = pointAt(P, cs, s).p, d = Math.hypot(q[0] - from[0], q[1] - from[1]);
    if (d < maxD && (!best || d < best.d)) best = { e, P, cs, s, q, d, L };
  }
  if (!best) return null;
  // 가장 가까운 곳이 도로 끝(교차로·막다른 끝)에서 minEnd 안이면 도로를 자르지 않고 그 노드에 진입로를 한 갈래로 붙임 (짧은 토막 방지)
  const endN = best.s <= minEnd ? best.e.a : best.s >= best.L - minEnd ? best.e.b : null;
  if (endN) {
    const q = at(endN), d = Math.hypot(from[0] - q[0], from[1] - q[1]);
    if (d < 1e-6) return null;
    const so = section(resolve(best.e.spec)), sd = resolve(spec), need = Math.max(-so.outer[0], so.outer[1]) + Math.max(sd.cornerR, so.spec.cornerR) + 4;
    const u = [(from[0] - q[0]) / d, (from[1] - q[1]) / d], start = d < need ? [q[0] + u[0] * need, q[1] + u[1] * need] : from;
    const nodes = [...net.nodes, { id: `${id}:in`, x: start[0], y: start[1] }];
    return stretch({ nodes, edges: [...net.edges, { id, a: `${id}:in`, b: endN, spec }], at: q, road: best.e.id, dist: d, node: endN }, id, q, u);
  }
  const { e, P, cs, s, q } = best, J = `${id}:j`, k = cs.findIndex((c) => c > s);
  // 진입로 길이: 도로 반폭 + 모퉁이 반지름 + 4m는 되게 (모자라면 출입구 쪽으로 늘림: 단지 안 차도와 겹침)
  const so = section(resolve(e.spec)), sd = resolve(spec), need = Math.max(-so.outer[0], so.outer[1]) + Math.max(sd.cornerR, so.spec.cornerR) + 4;
  const u = best.d > 1e-6 ? [(from[0] - q[0]) / best.d, (from[1] - q[1]) / best.d] : [0, 0], start = best.d < need ? [q[0] + u[0] * need, q[1] + u[1] * need] : from;
  const nodes = [...net.nodes, { id: J, x: q[0], y: q[1], minor: true }, { id: `${id}:in`, x: start[0], y: start[1] }];
  const edges = net.edges.flatMap((x) => (x !== e ? [x] : [{ ...e, b: J, via: P.slice(1, k) }, { ...e, id: `${e.id}~${id}`, a: J, via: P.slice(k, -1) }]));
  edges.push({ id, a: `${id}:in`, b: J, spec });
  return stretch({ nodes, edges, at: q, road: e.id, dist: best.d }, id, q, u);
}
// 진입로가 교차로 모퉁이를 빼고 DRIVE_MIN m는 곧게 남도록 들어오는 끝을 늘림 (모퉁이 크기는 붙는 갈래 수·각도에 따라 달라서 만들어 보고 잼)
const DRIVE_MIN = 6;
function stretch(res, id, q, u) {
  if (!u[0] && !u[1]) return res;
  for (let k = 0; k < 4; k++) {
    const r = build(res).roads.find((x) => x.id === id); if (!r) return res;
    const free = r.length - r.trim[0] - r.trim[1]; if (free >= DRIVE_MIN) return res;
    const nd = res.nodes.find((n) => n.id === `${id}:in`), L = Math.hypot(nd.x - q[0], nd.y - q[1]) + DRIVE_MIN - free + 1;
    res = { ...res, nodes: res.nodes.map((n) => (n === nd ? { ...n, x: q[0] + u[0] * L, y: q[1] + u[1] * L } : n)) };
  }
  return res;
}

// anchors.roads: 직접 그린 도로망 { nodes, edges } (그대로 씀)
// anchors.mapRoads: 수치지도 도로 (mapdata.buildRoads). 있으면 streets[].road 대신 씀 (같은 도로를 두 번 그리지 않게)
// anchors.streets[].road: 도로변 선(대지 쪽 보도 안쪽 가장자리에서 setback m 안쪽)에 붙은 단지 밖 도로
//   { preset 또는 spec 값들, setback: 선에서 대지 쪽 보도 안쪽 가장자리까지(m, 바깥 +), extend: 선 양 끝을 곧게 늘릴 길이(m), tol: 선 단순화(m), crossings: [[x, y]] 블록 중간 횡단보도 }
//   선을 따라 대지 바깥이 오른쪽이 되게 방향을 맞춘 뒤(대지 경계 안쪽 판정), 대지 쪽 보도 바깥 끝이 선에서 setback만큼 떨어지게 중심선을 밂
const ptIn = ([x, y], pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
export function streetRoad(st, boundary, i = 0) {
  const R = typeof st.road === 'string' ? { preset: st.road } : st.road; if (!R || !st.pts || st.pts.length < 2) return null;
  let pts = simplify(st.pts, R.tol ?? 0.6);
  if (boundary && boundary.length >= 3) {   // 오른쪽이 대지 안쪽인 변이 많으면 뒤집음
    let inner = 0, outer = 0;
    for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], n = rightN(unit(sub(b, a))), m = [(a[0] + b[0]) / 2 + n[0] * 0.5, (a[1] + b[1]) / 2 + n[1] * 0.5]; if (ptIn(m, boundary)) inner += 1; else outer += 1; }
    if (inner > outer) pts = pts.reverse();
  }
  const { setback = 0, extend = 30, tol, crossings, id, ...spec } = R;
  const sec = section(resolve(spec)), d = setback - sec.outer[0];   // outer[0] < 0: 중심선에서 왼쪽(대지 쪽) 보도 바깥 끝까지
  const c = offset(pts, d), t0 = unit(sub(c[1], c[0])), t1 = unit(sub(c[c.length - 1], c[c.length - 2]));
  c[0] = [c[0][0] - t0[0] * extend, c[0][1] - t0[1] * extend]; c[c.length - 1] = [c[c.length - 1][0] + t1[0] * extend, c[c.length - 1][1] + t1[1] * extend];
  const key = id || `street${i}`;
  return { nodes: [{ id: `${key}:a`, x: c[0][0], y: c[0][1] }, { id: `${key}:b`, x: c[c.length - 1][0], y: c[c.length - 1][1] }],
    edges: [{ id: key, a: `${key}:a`, b: `${key}:b`, via: c.slice(1, -1), spec, crossings: crossings || [] }] };
}
// 두 꺾은선의 첫 교점: { p, i (a의 선분 번호), j (b의 선분 번호), sa (a 위 거리) }
function crossPoint(A, B) {
  let sa = 0;
  for (let i = 1; i < A.length; i++) {
    const p = A[i - 1], r = sub(A[i], p), La = Math.hypot(r[0], r[1]);
    for (let j = 1; j < B.length; j++) {
      const q = B[j - 1], v = sub(B[j], q), den = cross(r, v); if (Math.abs(den) < 1e-9) continue;
      const t = cross(sub(q, p), v) / den, u = cross(sub(q, p), r) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { p: [p[0] + r[0] * t, p[1] + r[1] * t], i, j, sa: sa + La * t };
    }
    sa += La;
  }
  return null;
}
export function fromAnchors(anchors, boundary) {
  if (!anchors) return null;
  const nodes = [...((anchors.roads && anchors.roads.nodes) || [])].map((n) => ({ ...n })), edges = [...((anchors.roads && anchors.roads.edges) || [])].map((e) => ({ ...e }));
  const mine = new Set(edges.map((e) => e.id));   // 직접 그린 간선 (나뉜 조각 포함): 밖 도로와 교점을 찾는 대상
  const pos = (id) => { const n = nodes.find((q) => q.id === id); return [n.x, n.y]; };
  const ptsOf = (e) => [pos(e.a), ...(e.via || []), pos(e.b)];
  // 꺾은선을 교점에서 둘로: 앞은 a→J, 뒤는 J→b (via는 교점 앞뒤로 나눔)
  const split = (e, X, J) => { const P = ptsOf(e); return [{ ...e, b: J, via: P.slice(1, X.j) }, { ...e, id: `${e.id}~${J}`, a: J, via: P.slice(X.j, -1) }]; };
  // 밖 도로 하나를 더함: 직접 그린 도로와 만나면 그 자리에 노드를 두고 둘 다 나눔 (교차로). 늘린 끝(ext m 안)에서 만나면 그 너머는 버림 (T자)
  const join = (edge, ext) => {
    let S = [edge];
    for (const e of edges.filter((q) => mine.has(q.id))) {
      for (let k = 0; k < S.length; k++) {
        const s0 = S[k], A = ptsOf(s0), X = crossPoint(A, ptsOf(e)); if (!X) continue;
        // 교점이 간선 끝 노드 자리(5cm 안)면 그 노드를 교차로로 씀: 길이 0인 조각을 만들지 않게 (예: 직접 그린 도로를 밖 도로 중심선 위 점에서 시작)
        const near = (id) => { const q = pos(id); return Math.hypot(q[0] - X.p[0], q[1] - X.p[1]) < 0.05; };
        const eEnd = near(e.a) ? e.a : near(e.b) ? e.b : null, sEnd = near(s0.a) ? s0.a : near(s0.b) ? s0.b : null;
        const J = eEnd || sEnd || `${s0.id}x${e.id}`;
        if (!eEnd && !sEnd) nodes.push({ id: J, x: X.p[0], y: X.p[1] });
        if (!eEnd) { const Y = crossPoint(ptsOf(e), A), [e1, e2] = split(e, { j: Y.i }, J); edges.splice(edges.indexOf(e), 1, e1, e2); mine.add(e2.id); }
        if (sEnd) { if (sEnd !== J) S[k] = { ...s0, a: s0.a === sEnd ? J : s0.a, b: s0.b === sEnd ? J : s0.b }; break; }
        const L = cum(A), tot = L[L.length - 1], [h1, h2] = split(s0, { j: X.i }, J);
        const keep = k === 0 && X.sa < ext ? [h2] : k === S.length - 1 && tot - X.sa < ext ? [h1] : [h1, h2];
        S.splice(k, 1, ...keep); break;
      }
    }
    edges.push(...S);
  };
  // 밖 도로(지도·도로변 선) 노드 이름이 직접 그린 도로 노드 이름과 겹치면 바꿈 (지도 노드는 m0, m1…이라 앵커에 같은 이름을 쓰면 다른 점이 한 노드가 됨)
  const unique = (net) => {
    const taken = new Set(nodes.map((q) => q.id)), ren = new Map();
    for (const q of net.nodes) if (taken.has(q.id)) { let id = `${q.id}'`; while (taken.has(id) || net.nodes.some((z) => z.id === id)) id += "'"; ren.set(q.id, id); }
    if (!ren.size) return net;
    const r = (id) => ren.get(id) || id;
    return { ...net, nodes: net.nodes.map((q) => ({ ...q, id: r(q.id) })), edges: net.edges.map((e) => ({ ...e, a: r(e.a), b: r(e.b) })) };
  };
  const mapNet0 = fromMap(anchors.mapRoads), mapNet = mapNet0 && unique(mapNet0);
  if (mapNet) {
    nodes.push(...mapNet.nodes);
    // 도로변 선에 적어 둔 블록 중간 횡단보도는 가장 가까운 지도 도로(20m 안)로 옮겨 붙임
    const at = (id) => { const q = mapNet.nodes.find((n) => n.id === id); return [q.x, q.y]; }, mp = (e) => [at(e.a), ...(e.via || []), at(e.b)];
    for (const st of anchors.streets || []) for (const c of (st && typeof st.road === 'object' && st.road.crossings) || []) {
      let best = null, bd = 20;
      for (const e of mapNet.edges) { const P = mp(e), cs = cum(P), q = pointAt(P, cs, project(P, cs, c)).p, d = Math.hypot(q[0] - c[0], q[1] - c[1]); if (d < bd) { bd = d; best = e; } }
      if (best) best.crossings = [...(best.crossings || []), c];
    }
    for (const e of mapNet.edges) join(e, 0);
  }
  else (anchors.streets || []).forEach((st, i) => {
    const n0 = st && st.road ? streetRoad(st, boundary, i) : null; if (!n0) return;
    const n = unique(n0); nodes.push(...n.nodes); join(n.edges[0], (typeof st.road === 'object' && st.road.extend) ?? 30);
  });
  const used = new Set(edges.flatMap((e) => [e.a, e.b]));
  return edges.length ? { nodes: nodes.filter((q) => used.has(q.id)), edges } : null;
}
