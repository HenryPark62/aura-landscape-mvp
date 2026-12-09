// 구획 계층: 도면 모델 → 격자 → 구획 (포장면·주차구획·차도·보도) → 규칙 배치 (볼라드·보안등)
//
// 도면에 그려지지 않은 "뻔한 것"을 규칙으로 채움. 난수 없이 결정론적: 같은 도면이면 항상 같은 결과.
// 규칙은 세세함보다 말이 안 되는 상황을 피하는 것이 우선:
//   1. 대지 안에서 건물도 녹지도 아닌 곳은 포장면 (잔디가 아님)
//   2. 주차면 앞에는 차가 드나드는 통로가 있음
//   3. 모든 주차 통로는 단지 출입구와 차도로 이어짐 (이어지지 않으면 issues에 기록)
//   4. 차도 옆에 남는 좁은 띠(1m 이하)는 차도에 붙임
//   5. 보행로가 차도와 만나는 좁은 길목(2~9m)에는 볼라드, 보행로 가장자리 녹지에는 보안등
//   7. 길목에서 차도를 건너 맞은편도 보도면 횡단보도, 지하주차장 입구 앞·단지 출입구 안쪽에는 과속방지턱
//   8. 앵커로 정한 도로변 선(streets)에는 가로수, 울타리 선(fences)에는 강관 울타리 (문주·출입구 앞은 비움)
//   9. 대지 경계 처리. 자료 우선순위: 현장 앵커(barriers·fences) → 도면 울타리·방음벽 선 → 수치지도 도로(경계 조각마다 닿는 도로: 넓은 도로는 방음벽, 나머지는 울타리)
//      → 도면 경계를 따라 울타리. 차량 출입구도 앵커 → 도면(문주·글자) → 수치지도 도로(국지도로 쪽, 교차로에서 떨어진 곳) → 통로에서 가장 가까운 가장자리
// AI는 쓰지 않음. 출입구 위치처럼 도면에서 알 수 없는 것만 opts(현장 앵커)로 받음.

export const K = { OUT: 0, HARD: 1, BUILDING: 2, PLANTING: 3, STALL: 4, ROAD: 5, VERGE: 6, BED: 7 };
export const KIND_LABEL = { [K.HARD]: '보도·광장', [K.BUILDING]: '건물', [K.PLANTING]: '녹지', [K.STALL]: '주차구획', [K.ROAD]: '차도', [K.VERGE]: '대지 밖 띠', [K.BED]: '식재 섬' };

// 규칙의 법령 근거와 기준값. ok: 조문 원문으로 확인함(2026-12-08), 아니면 '확인 필요'(표·별표를 직접 읽지 못함)
export const LAW = {
  roadWidth: { v: 7, unit: 'm', label: '단지 안 도로 폭 (보도 1.5m 포함)', basis: '주택건설기준 등에 관한 규정 제26조제1항', ok: true },
  sidewalk: { v: 1.5, unit: 'm', label: '보도 폭', basis: '주택건설기준 등에 관한 규정 제26조제1항', ok: true },
  curb: { v: 0.1, unit: 'm', label: '보도는 차도보다 10cm 이상 높이거나 화단·짧은 기둥으로 구분', basis: '주택건설기준 등에 관한 규칙 제6조제2항제2호', ok: true },
  bollardWhere: { label: '짧은 기둥: 건축물 출입구 앞·단지 출입구 부근 보도와 차도 경계 등', basis: '주택건설기준 등에 관한 규칙 제6조제3항제4호', ok: true },
  bollardGap: { v: 1.5, unit: 'm', label: '말뚝 간격 1.5m 안팎, 높이 80~100cm', basis: '교통약자의 이동편의 증진법 시행규칙 별표 1', ok: false },
  lampGap: { v: 50, unit: 'm', label: '보안등 간격 (어린이놀이터와 도로에 설치)', basis: '주택건설기준 등에 관한 규정 제33조제1항', ok: true },
  playSetback: { v: 3, unit: 'm', label: '어린이놀이터: 단지 안 도로·주차장에서 이격', basis: '주택건설기준 등에 관한 규정 제55조의2제7항', ok: true },
  aisle: { v: 6, unit: 'm', label: '직각주차 차로 너비', basis: '주차장법 시행규칙 제6조제1항제3호', ok: false },
  stall: { v: [2.5, 5.0], unit: 'm', label: '주차단위구획 일반형 (2019년 3월 전 승인 단지는 2.3×5.0)', basis: '주차장법 시행규칙 제3조제1항', ok: false },
  gateWidth: { v: 5.5, unit: 'm', label: '주차장 출입구 너비 (50대 이상, 또는 출구·입구 분리)', basis: '주차장법 시행규칙 제6조제1항제4호', ok: true },
  ramp: { v: { width2: 6.5, inner: 6, slopeCurve: 14, slopeStraight: 17, height: 2.3 }, label: '지하주차장 경사로: 곡선 2차로 폭 6.5m·내변반경 6m·경사 14%(직선 17%)·높이 2.3m', basis: '주차장법 시행규칙 제6조제1항제5호', ok: true },
  fireZone: { v: [6, 12], unit: 'm', label: '소방자동차 전용구역: 100세대 이상 아파트, 동마다 전면 또는 후면 1곳 이상 (크기 6×12m). 한 구역에서 여러 동에 접근할 수 있으면 공유 (공유로 보는 거리: 동에서 구역 가운데까지 13m, 설계 기본값)', basis: '소방기본법 시행령 제7조의12·제7조의13, 별표 2의5', ok: false },
  speedHump: { label: '지하주차장 출입구 등 과속방지턱 (높이 7.5~10cm, 너비 1m 이상)', basis: '주택건설기준 등에 관한 규칙 제6조제3항제2호', ok: true },
  crosswalk: { v: { stripe: 0.45, gap: 0.45, minWidth: 4 }, label: '횡단보도 노면표시: 줄 폭 45cm·간격 45cm 안팎, 횡단보도 폭 4m 이상', basis: '도로교통법 시행규칙 별표 6 (532 횡단보도표시)', ok: false },
  streetTreeGap: { v: 8, unit: 'm', label: '가로수 심는 간격 (도로변 보도 바깥 녹지 띠)', basis: '가로수 조성 및 관리규정 (산림청 고시)', ok: false },
  noiseBarrier: { v: { lanes: 4, width: 15 }, label: '방음벽: 차로 4개 이상이거나 경계에서 경계까지 15m 이상인 도로에 닿은 대지 경계 (소음 예측 없이 정한 설계 기본값. 나머지 경계는 울타리)', basis: '주택건설기준 등에 관한 규정 제9조 (소음방지대책: 실외소음도 65dB 미만) · 설계 기본값', ok: false },
  edgeRoad: { v: 12, unit: 'm', label: '대지 경계가 바깥 도로에 닿았다고 보는 거리 (도로 보도 바깥 끝에서, 거의 나란한 도로만)', basis: '설계 기본값', ok: false },
  gateRoad: { v: 35, unit: 'm', label: '차량 출입구 자리: 간선도로보다 국지·집산도로 쪽, 교차로 중심에서 35m 넘게 (교차로 모퉁이·대기 차로를 피함. 설계 기본값)', basis: '설계 기본값 (확인 필요: 주차장법 시행규칙 제5조 노외주차장 출입구 설치 제한 참고)', ok: false },
};

const ENTRY_TEXT = /필로티|차량\s*출입|주\s*출입|정문|진입로/;

// 작은 이진 힙 (다익스트라)
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c += 1; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

// ---------------------------------------------------------------- 시설 바닥 자리·겹침
// 겹침 처리 원칙: 규칙이 자동으로 놓는 것(볼라드·보안등·가로수·소방구역)은 도면 시설·수목·앵커 시설·먼저 놓은 규칙 시설과 겹치지 않게 놓음.
// 법령으로 꼭 있어야 하는 것(소방구역)이 겹치지 않는 자리를 못 찾으면, 현장 앵커가 도면 시설과 겹치면, 사용자가 옮기거나 더한 시설이 겹치면: 허용하고 충돌로 알림.
// 앵커·규칙 시설 크기 [가로(로컬 x), 세로]: static/models/kr/catalog.json size_m (tests/test_zones_foot.py가 맞는지 확인)
export const FOOT = {
  gate: [31.04, 6.04], guard: [4.3, 3.5], parking: [14.32, 26.14], parkwall: [16.1, 7.57], carbar: [4.04, 0.39], pedgate: [4.74, 3.82],
  kidsstation: [4.2, 2.18], cafe: [11.6, 8.8], roundplanter: [5.06, 5.06], recycle: [8.3, 4.5], vent: [2.71, 1.72], shelter: [3.9, 3.9],
  framebench: [2.39, 2.39], garden: [2.1, 1.9],
};
export const NEST = { guard: ['gate'], gate: ['guard'] };   // 함께 서는 앵커 짝: 경비실은 문주 보 아래에 들어감
export const HOLLOW = { parking: true };   // 가운데가 빈 시설 (반원 고리 경사로): 바깥 사각형 안에 수목이 있어도 겹침 아님
export const FOOT_R = { lamp: 0.3, bollard: 0.15, streettree: 0.5, bgtree: 0.5, tree: 0.5 };   // 둥근 것: 기둥·줄기 반지름 (수관은 겹쳐도 됨)
export const FOOT_LABEL = { gate: '차량 문주', guard: '경비실', parking: '지하주차장 출입구', parkwall: '지하주차장 출입구', carbar: '차량 차단기', pedgate: '보행 문주',
  kidsstation: '어린이 승하차 쉼터', cafe: '카페 파빌리온', roundplanter: '원형 화단', recycle: '분리수거장', vent: '급배기 박스', shelter: '그늘 쉼터', framebench: '평상', garden: '텃밭 상자',
  stairs: '현관 계단', firezone: '소방차 전용구역', bgtree: '빈 땅 수림', crosswalk: '횡단보도', hump: '과속방지턱', lamp: '보안등', bollard: '볼라드', streettree: '가로수' };
// 결정론적 난수 [0, 1): 자리(x, y)와 축 번호 k로 (같은 도면이면 늘 같은 결과)
const hh = (x, y, k) => { let h = Math.imul(Math.round(x * 10) ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(Math.round(y * 10) + k * 7919, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
const rectPoly = (x, y, w, d, rot) => { const c = Math.cos(rot * Math.PI / 180), s = Math.sin(rot * Math.PI / 180); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + a * w / 2 * c - b * d / 2 * s, y + a * w / 2 * s + b * d / 2 * c]); };
const circPoly = (x, y, r) => Array.from({ length: 8 }, (_, k) => [x + r * Math.cos(k * Math.PI / 4), y + r * Math.sin(k * Math.PI / 4)]);
// 객체(도면 객체·앵커·규칙 시설)의 바닥 자리: 볼록 다각형. 덤불·매설물·선 시설(울타리·방음벽)·노면표시(횡단보도·과속방지턱)는 null
export function footprint(o) {
  if (!o || o.deleted) return null;
  if (o.type === 'stairs' && o.poly) return o.poly;   // 현관 계단 (단 + 계단 칸)
  if (o.type === 'firezone') return rectPoly(o.x, o.y, o.w, o.d, o.rot || 0);
  if (o.type === 'crosswalk') return rectPoly(o.x, o.y, o.len, o.w, o.rot || 0);   // 노면표시: 로컬 x = 건너는 방향(len), 세로 = 폭(w)
  if (o.type === 'hump') return rectPoly(o.x, o.y, o.d || 1.8, o.len || 6, o.rot || 0);
  if (FOOT[o.type] && o.rule) { const [w, d] = FOOT[o.type], sc = Array.isArray(o.s) ? o.s : [o.s || 1, o.s || 1, o.s || 1]; return rectPoly(o.x, o.y, o.w || w * sc[0], o.d || d * sc[2], o.rot || 0); }   // s: 크기 배율 (수 하나 또는 [가로, 높이, 세로])   // 앵커·규칙 시설 (rule 있음). w·d를 주면 그 크기
  if (FOOT_R[o.type] && o.rule) return circPoly(o.x, o.y, FOOT_R[o.type]);
  if (o.cat === 'tree') return circPoly(o.x, o.y, FOOT_R.tree);
  if (o.cat === 'facility' && o.w && o.d) return rectPoly(o.x, o.y, o.w, o.d, o.rot || 0);
  return null;
}
// 볼록 다각형 둘이 겹치나 (분리축). 변끼리 맞닿는 것(겹침 1cm 미만)은 겹침 아님
export function overlaps(A, B) {
  if (!A || !B) return false;
  for (const Pg of [A, B]) for (let i = 0; i < Pg.length; i++) {
    const p = Pg[i], q = Pg[(i + 1) % Pg.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (q[1] - p[1]) / L, ny = (p[0] - q[0]) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of A) { const d = v[0] * nx + v[1] * ny; if (d < a0) a0 = d; if (d > a1) a1 = d; }
    for (const v of B) { const d = v[0] * nx + v[1] * ny; if (d < b0) b0 = d; if (d > b1) b1 = d; }
    if (a1 <= b0 + 0.01 || b1 <= a0 + 0.01) return false;
  }
  return true;
}
// 사용자가 옮기거나 더한 도면 객체가 앵커·규칙 시설(z.foot)과 겹치면 충돌 (허용하되 알림). 형식은 cad.js conflicts와 같음
export function clash(z, objects) {
  const out = [];
  if (!z || !z.foot) return out;
  for (const o of objects || []) {
    if (o.deleted || !(o.origin === 'field' || o.moved)) continue;
    const A = footprint(o); if (!A) continue;
    for (const f of z.foot) if (Math.abs(f.x - o.x) < f.r + 30 && Math.abs(f.y - o.y) < f.r + 30 && overlaps(A, f.poly)) {
      out.push({ sev: '충돌', kind: `${f.what} 겹침`, a: o.id, b: null, msg: `${o.id} ${o.label || ''}: ${f.what}${f.rule === 'anchor' ? '(현장 앵커)' : '(규칙 배치)'}와 겹침`, x: o.x, y: o.y, cause: 'field' });
    }
    // 현장 앵커 차로(passages road): 옮기거나 더한 객체도 다시 판정 (처음 계산한 충돌은 원래 자리 기준이라)
    for (const pg of z.roadPass || []) if (overlaps(A, pg.poly))
      out.push({ sev: '충돌', kind: '현장 차로 위의 도면 객체', a: o.id, b: null, msg: `${o.id} ${o.label || ''}: 현장에서 확인한 차로${pg.label ? `(${pg.label})` : ''} 위`, x: o.x, y: o.y, cause: 'field' });
  }
  return out;
}

// ---------------------------------------------------------------- 동 평면·바닥 높이·현관 계단 (3D 외관 site3d.js와 같이 씀)
const inPoly = ([x, y], pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
// 판상형 아파트 평면: 긴 축(ax), 앞면(평평한 긴 쪽, frontC)·뒷면(계단실이 튀어나온 쪽, backC), dF = 뒷면→앞면 방향 부호, 계단실 구간 cores [[s0, s1]] (축 방향)
// 부속동 종류: 도면 동 이름(a.name)이 없으면 외곽선 안 글자. 'shop'(단지 내 상가·근린생활) · 'office'(관리사무소·경로당·주민시설) · 'guard'(경비실, 40㎡ 미만) · null
export function annexName(model, a) {
  return a.name || (model.texts || []).filter((q) => !q.leader && q.s && /[가-힣]/.test(q.s) && !/^\d+F$/i.test(q.s) && inPoly([q.x, q.y], a.pts)).map((q) => q.s).join(' ');
}
export function annexKind(model, a) {
  if (!a || a.cls !== 'building' || !a.pts || a.pts.length < 3) return null;
  const nm = String(annexName(model, a) || ''); let ar = 0; for (let i = 0, j = a.pts.length - 1; i < a.pts.length; j = i++) ar += a.pts[j][0] * a.pts[i][1] - a.pts[i][0] * a.pts[j][1];
  if (/\d+\s*동/.test(nm) && !/상가|관리|경로|경비|커뮤니티|티하우스/.test(nm)) return null;
  if (/경비/.test(nm) || Math.abs(ar) / 2 < 40) return 'guard';
  if (/상가|점포|근린|판매/.test(nm)) return 'shop';
  if (/티하우스|카페/.test(nm)) return 'teahouse';   // 주민 카페 티하우스 (계획 생성기, 에셋 건물)
  if (/커뮤니티|주민공동/.test(nm)) return 'community';   // 새로 짓는 주민공동시설 건물 (계획 생성기)
  if (/관리|경로|노인|주민/.test(nm)) return 'office';
  return null;
}
// 단지 내 상가가 대지 경계 가까이(SHOP_EDGE m 안) 있으면, 상가가 바라보는 경계 조각은 방음벽·울타리 없이 엶 (행인이 보도에서 바로 드나듦)
//   [경계 위 가운데 x, y, 반폭]: 상가 외곽을 그 경계 변에 투영한 구간 + 1m
export const SHOP_EDGE = 15;
export function shopFronts(model) {
  const B = model.boundary || [], out = [];
  if (B.length < 3) return out;
  for (const a of model.areas || []) {
    if (annexKind(model, a) !== 'shop') continue;
    let best = null;
    for (let i = 0; i < B.length; i++) {
      const p = B[i], q = B[(i + 1) % B.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1) continue;
      const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
      const ts = a.pts.map((v) => (v[0] - p[0]) * ux + (v[1] - p[1]) * uy), ds = a.pts.map((v) => Math.abs((v[0] - p[0]) * uy - (v[1] - p[1]) * ux));
      const t0 = Math.max(0, Math.min(...ts)), t1 = Math.min(L, Math.max(...ts)), d = Math.min(...ds);
      if (t1 - t0 < 2 || d > SHOP_EDGE) continue;
      if (!best || d < best.d) best = { d, x: p[0] + ux * (t0 + t1) / 2, y: p[1] + uy * (t0 + t1) / 2, hw: (t1 - t0) / 2 + 1 };
    }
    if (best) out.push([best.x, best.y, best.hw]);
  }
  return out;
}
export function aptFrame(pts0) {
  let pts = pts0.filter((p, i, arr) => { const q = arr[(i + 1) % arr.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05; });   // 겹친 점·일직선 위의 점을 뺌
  pts = pts.filter((p, i, arr) => { const a0 = arr[(i + arr.length - 1) % arr.length], b0 = arr[(i + 1) % arr.length]; return Math.abs((p[0] - a0[0]) * (b0[1] - p[1]) - (p[1] - a0[1]) * (b0[0] - p[0])) > 0.02; });
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), bb = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const longX = bb.x1 - bb.x0 >= bb.y1 - bb.y0, ax = longX ? 0 : 1, cr = 1 - ax, lo = cr ? bb.y0 : bb.x0, hi = cr ? bb.y1 : bb.x1, s0 = ax ? bb.y0 : bb.x0, s1 = ax ? bb.y1 : bb.x1;
  const E = pts.map((A, i) => {
    const B = pts[(i + 1) % pts.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L]; let n = [d[1], -d[0]];
    if (inPoly([(A[0] + B[0]) / 2 + n[0] * 0.3, (A[1] + B[1]) / 2 + n[1] * 0.3], pts)) n = [-n[0], -n[1]];
    return { A, B, L, d, n, par: Math.abs(d[ax]) > Math.abs(d[cr]), c: (A[cr] + B[cr]) / 2 };
  });
  let fLo = 0, fHi = 0; for (const e of E) if (e.par) { if (Math.abs(e.c - lo) < 0.9) fLo += e.L; if (Math.abs(e.c - hi) < 0.9) fHi += e.L; }   // 앞면: 긴 두 쪽 가운데 더 평평한 쪽
  const frontC = fLo >= fHi ? lo : hi, backC = fLo >= fHi ? hi : lo, frontTotal = Math.max(fLo, fHi), dF = Math.sign(frontC - backC);
  const isCore = (e) => e.par && Math.abs(e.c - backC) < 1.6 && e.L >= 3 && e.L < (s1 - s0) * 0.6;   // 뒤로 튀어나온 면 (뒷면 전체가 아님)
  const iv = E.filter(isCore).map((e) => [Math.min(e.A[ax], e.B[ax]), Math.max(e.A[ax], e.B[ax])]).sort((p, q) => p[0] - q[0]), cores = [];
  for (const v of iv) { const l = cores[cores.length - 1]; if (l && v[0] - l[1] < 6) l[1] = Math.max(l[1], v[1]); else cores.push([...v]); }
  if (!cores.length) { const n = Math.max(1, Math.round((s1 - s0) / 26)); for (let k = 0; k < n; k++) { const m = s0 + ((s1 - s0) * (k + 0.5)) / n; cores.push([m - 3.6, m + 3.6]); } }   // 반듯한 판상형: 26m마다 계단실 하나
  return { pts, bb, longX, ax, cr, lo, hi, s0, s1, E, frontC, backC, dF, frontTotal, isCore, cores };
}
// 동 바닥 높이: 바닥면 꼭짓점·안쪽 5x5 표본의 땅 높이 h(x, y) 가운데 가장 높은 곳(top)에 세우고, 가장 낮은 곳(low)까지는 기단으로 메움
export function buildingBase(pts, h) {
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const hs = pts.map(([x, y]) => h(x, y));
  for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) { const x = x0 + ((x1 - x0) * i) / 4, y = y0 + ((y1 - y0) * j) / 4; if (inPoly([x, y], pts)) hs.push(h(x, y)); }
  return { top: Math.max(...hs), low: Math.min(...hs) };
}
// 현관 계단: 계단실 공동현관(캐노피 2.4m) 앞 땅이 동 바닥보다 STEP.min 넘게 낮으면 (est: 지형 자료로 추정한 단차. 실제 현관 높이와 다를 수 있어 보행 분석은 무장애 실패로 세지 않음) 캐노피 아래 현관 바닥 높이의 단 + 바깥으로 계단 (계단마다 그 자리 땅을 다시 잼)
//  난간: 계단이 rail m 넘게 내려가면 계단 양옆, 단이 rail m 넘게 높으면 단 양옆
export const BLANK = { dist: 6, area: 60, minLines: 50, tree: 7, jitter: 2, species: ['느티나무', '소나무', '이팝나무', '왕벚나무'] };   // 설계 밖 빈 땅: 도면 요소에서 6m 넘게 떨어진 60㎡ 이상 포장 추정 칸 → 녹지
export const STEP = { min: 0.12, rise: 0.15, tread: 0.32, halfW: 1.9, landHalfW: 2.3, landD: 2.4, max: 30, rail: 1.0 };
export function entrySteps(pts, h) {
  const F = aptFrame(pts), base = buildingBase(pts, h).top, out = [];
  const gAt = (sa, ca) => (F.longX ? h(sa, ca) : h(ca, sa)) - base;   // 동 바닥 기준 땅 높이 (음수 = 더 낮음)
  const XY = (sa, ca) => (F.longX ? [sa, ca] : [ca, sa]);
  for (const [c0, c1] of F.cores) {
    const m = (c0 + c1) / 2, { backC, dF } = F, cL = backC - dF * STEP.landD;
    const gEdge = Math.min(gAt(m - 1.8, backC - dF * 2.5), gAt(m, backC - dF * 2.5), gAt(m + 1.8, backC - dF * 2.5));
    if (gEdge >= -STEP.min) continue;
    const gL = Math.min(gEdge, gAt(m, backC - dF * 1.2)), steps = [];
    let top = 0, c = cL;
    for (let k = 0; k < STEP.max; k++) {
      const cn = c - dF * STEP.tread, g = Math.min(gAt(m - STEP.halfW, (c + cn) / 2), gAt(m + STEP.halfW, (c + cn) / 2));
      if (top - STEP.rise < g + STEP.rise * 0.5) break;   // 다음 단이면 땅에 닿음
      top -= STEP.rise; steps.push({ c0: c, c1: cn, top, ground: g }); c = cn;
    }
    const W = STEP.landHalfW, poly = [XY(m - W, backC), XY(m + W, backC), XY(m + W, c), XY(m - W, c)];
    out.push({ est: true, longX: F.longX, m, backC, dF, base, landing: { c0: backC, c1: cL, ground: gL, halfW: W }, steps, halfW: STEP.halfW,
      rail: -top > STEP.rail, landRail: -gL > STEP.rail, drop: -gEdge, poly, x: (poly[0][0] + poly[2][0]) / 2, y: (poly[0][1] + poly[2][1]) / 2 });
  }
  return out;
}

// 도면 객체를 바꾸지 않고 현장 동선과 현관 계단의 범위를 구한다.
export function clearanceLayout(model, anchors, height, kind = 'apt') {
  const walkPolys = [];
  for (const walk of anchors?.walks || []) {
    const pts = walk.pts || [], halfWidth = (walk.w || 4) / 2;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], length = Math.hypot(bx - ax, by - ay);
      if (length < 0.01) continue;
      const ux = (bx - ax) / length, uy = (by - ay) / length;
      const start = i > 0 ? halfWidth : 0, end = i + 2 < pts.length ? halfWidth : 0;
      const dx = -uy * halfWidth, dy = ux * halfWidth;
      const x0 = ax - ux * start, y0 = ay - uy * start, x1 = bx + ux * end, y1 = by + uy * end;
      walkPolys.push({ walk, poly: [[x0 + dx, y0 + dy], [x1 + dx, y1 + dy], [x1 - dx, y1 - dy], [x0 - dx, y0 - dy]] });
    }
  }
  const stairs = [];
  if (kind === 'apt' && (height || anchors?.oldEntries)) for (const area of model.areas) {
    if (area.cls !== 'building' || !area.pts || area.pts.length < 3 || annexKind(model, area)) continue;
    let twiceArea = 0;
    const pts = area.pts;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) twiceArea += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    if (Math.abs(twiceArea) < 300) continue;
    const entries = height ? entrySteps(pts, height) : oldEntrySteps(pts);
    for (const step of entries) stairs.push({ ...step, building: area.name || null });
  }
  return { walkPolys, stairs };
}

// 노후 예시의 캐노피 아래 3단. 렌더링과 보행 격자가 같은 위치·폭을 쓴다.
function oldEntrySteps(pts) {
  const { cores, longX, backC, dF } = aptFrame(pts);
  const halfW = 1.4;
  const xy = (a, c) => longX ? [a, c] : [c, a];
  return cores.map(([a, b]) => {
    const m = (a + b) / 2, edge = backC - dF * 1.9;
    const poly = [xy(m - halfW, backC), xy(m + halfW, backC), xy(m + halfW, edge), xy(m - halfW, edge)];
    const [x, y] = xy(m, (backC + edge) / 2);
    const steps = [[0, 1.1, 0.45], [1.1, 1.5, 0.3], [1.5, 1.9, 0.15]].map(([c0, c1, top]) =>
      ({ c0: backC - dF * c0, c1: backC - dF * c1, top, ground: 0 }));
    return { assumed: true, longX, backC, dF, m, steps, drop: 0.45, halfW, poly, x, y };
  });
}

export function clearanceProposals(layout, objects = [], stalls = []) {
  const { walkPolys, stairs } = layout, proposals = [];
  if (!walkPolys.length && !stairs.length) return proposals;
  const walkAt = (poly) => walkPolys.find(w => overlaps(poly, w.poly))?.walk;
  for (const o of objects) {
    if (o.deleted) continue;
    const poly = footprint(o);
    if (!poly) continue;
    const walk = walkAt(poly);
    const stair = !walk && o.cat === 'tree' && stairs.find(s => overlaps(poly, s.poly));
    if (!walk && !stair) continue;
    const reason = walk ? `현장 ${walk.label || '보행 동선'}과 겹침` : `현관 계단과 겹침 (지형 단차 ${stair.drop.toFixed(1)}m)`;
    proposals.push({ id: o.id, label: o.label || o.type, kind: 'object', stair: !!stair, reason, x: o.x, y: o.y });
  }
  for (const [index, stall] of stalls.entries()) {
    if (!stall.pts || stall.pts.length < 3) continue;
    const walk = walkAt(stall.pts);
    if (!walk) continue;
    const [a, , c] = stall.pts;
    proposals.push({ id: null, label: '주차면', kind: 'stall', index, reason: `현장 ${walk.label || '보행 동선'}과 겹침`, x: (a[0]+c[0])/2, y: (a[1]+c[1])/2 });
  }
  return proposals;
}

export function build(model, opts = {}) {
  // 대지 밖 띠: 경계에서 VERGE m 바깥까지 (방음벽·담장·도로변 보도처럼 경계 바깥에 서는 것을 보여 주려고). 구획 규칙은 대지 안에서만
  const VERGE = opts.verge ?? 5, cell = opts.cell || 0.5, pad = VERGE + 2;
  const [ex0, ey0, ex1, ey1] = model.ext;
  const x0 = ex0 - pad, y0 = ey0 - pad, nx = Math.ceil((ex1 - ex0 + 2 * pad) / cell), ny = Math.ceil((ey1 - ey0 + 2 * pad) / cell), N = nx * ny;
  const cls = new Uint8Array(N);
  const ix = (x) => Math.floor((x - x0) / cell), iy = (y) => Math.floor((y - y0) / cell);
  const cx = (i) => x0 + (i + 0.5) * cell, cy = (j) => y0 + (j + 0.5) * cell;
  const inGrid = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny;
  const ptIn2 = ([x, y], pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };

  // 다각형 칠하기 (칸 중심 기준 주사선). test(이전 값)이 참인 칸만
  const fill = (pts, v, test) => {
    if (!pts || pts.length < 3) return;
    let lo = Infinity, hi = -Infinity; for (const p of pts) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
    for (let j = Math.max(0, iy(lo)); j <= Math.min(ny - 1, iy(hi)); j++) {
      const y = cy(j), xs = [];
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
        const [xa, ya] = pts[a], [xb, yb] = pts[b];
        if ((ya > y) !== (yb > y)) xs.push(xa + (y - ya) * (xb - xa) / (yb - ya));
      }
      xs.sort((p, q) => p - q);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        for (let i = Math.max(0, Math.ceil((xs[q] - x0) / cell - 0.5)); i <= Math.min(nx - 1, Math.floor((xs[q + 1] - x0) / cell - 0.5)); i++) {
          const id = j * nx + i; if (!test || test(cls[id], id)) cls[id] = v;
        }
      }
    }
  };
  fill(model.boundary, K.HARD);
  if (VERGE > 0) {   // 대지 칸에서 거리 VERGE m 이내의 바깥 칸 (두 번 훑는 거리 변환)
    const dv = new Float32Array(N).fill(1e6); for (let id = 0; id < N; id++) if (cls[id]) dv[id] = 0;
    const a1 = cell, a2 = cell * Math.SQRT2;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = j * nx + i; let d = dv[id];
      if (i > 0) d = Math.min(d, dv[id - 1] + a1); if (j > 0) { d = Math.min(d, dv[id - nx] + a1); if (i > 0) d = Math.min(d, dv[id - nx - 1] + a2); if (i < nx - 1) d = Math.min(d, dv[id - nx + 1] + a2); } dv[id] = d; }
    for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const id = j * nx + i; let d = dv[id];
      if (i < nx - 1) d = Math.min(d, dv[id + 1] + a1); if (j < ny - 1) { d = Math.min(d, dv[id + nx] + a1); if (i < nx - 1) d = Math.min(d, dv[id + nx + 1] + a2); if (i > 0) d = Math.min(d, dv[id + nx - 1] + a2); } dv[id] = d; }
    for (let id = 0; id < N; id++) if (!cls[id] && dv[id] <= VERGE) cls[id] = K.VERGE;
  }
  for (const a of model.areas) if (a.cls === 'planting' || a.cls === 'shrubmass') fill(a.pts, K.PLANTING, (c) => c === K.HARD);
  // 식재 섬: 면이 아니라 외곽선만 그린 지피·화단(닫힌 선, 1~400㎡). 차도·전용구역이 지나가지 않게 (조경면적 판정에는 안 섞음: law.js는 도면 면만 씀)
  const convexHull = (pts) => {   // 단조 사슬
    const P2 = pts.map((p) => [p[0], p[1]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]), cr = (o, a3, b3) => (a3[0] - o[0]) * (b3[1] - o[1]) - (a3[1] - o[1]) * (b3[0] - o[0]);
    const lo = [], hi = [];
    for (const p of P2) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of P2.slice().reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  };
  const BED_LAYER = opts.bedLayer || /지피|화단|초화|FLOWER|GROUND.?COVER/i;
  const shut = (pts) => pts.length >= 4 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.3;
  const pArea = (pts) => { let t = 0; for (let a2 = 0, b2 = pts.length - 1; a2 < pts.length; b2 = a2++) t += pts[b2][0] * pts[a2][1] - pts[a2][0] * pts[b2][1]; return Math.abs(t) / 2; };
  for (const l of model.lines || []) if (l.pts && BED_LAYER.test(String(l.layer || '').replace(/^.*\$0\$/, '')) && (l.closed || shut(l.pts))) { const hull = convexHull(l.pts), ar = pArea(hull); if (ar >= 1 && ar <= 400) fill(hull, K.BED, (c) => c === K.HARD); }   // 외곽선이 안팎 두 줄로 이어진 경우가 있어 볼록 껍질로
  for (const a of model.areas) if (a.cls === 'building') fill(a.pts, K.BUILDING, (c) => c !== K.OUT);
  // 현장 앵커 (opts.anchors, 도면에서 알 수 없는 것): entrances 차량 출입구, passages 필로티 통로(건물 아래를 지나는 길), objects 시설, barriers 방음벽 선
  const anchors = opts.anchors || {};
  // 겹침 판정 목록. foot: 앵커·규칙 시설 바닥 자리 (사용자 편집과의 충돌 판정에도 씀), occD: 도면 객체 (수목 줄기·시설)
  const foot = [], conflicts = [];
  const clearance = opts.clearance || clearanceLayout(model, anchors, opts.height, opts.kind);
  const { walkPolys, stairs } = clearance;
  const cleared = clearanceProposals(clearance, model.objects, model.stalls);
  const occD = (model.objects || []).filter(o => !o.deleted).map((o) => { const poly = footprint(o); return poly && { poly, x: o.x, y: o.y, r: Math.max(o.w || 0, o.d || 0, 1), id: o.id, tree: o.cat === 'tree', what: `${o.id} ${o.label || ''}`.trim() }; }).filter(Boolean);
  const hitOf = (poly, list) => { const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]), mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2, R = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    for (const f of list) if (Math.abs(f.x - mx) < R + f.r && Math.abs(f.y - my) < R + f.r && overlaps(poly, f.poly)) return f; return null; };
  const hitAny = (poly) => hitOf(poly, occD) || hitOf(poly, foot);
  const addFoot = (o, poly) => { const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]); foot.push({ poly, x: o.x, y: o.y, r: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), type: o.type, rule: o.rule, what: FOOT_LABEL[o.type] || o.type }); };
  // 계단과 겹치는 수목은 정리 제안에, 나머지 시설은 충돌 목록에 남긴다.
  for (const st of stairs) {
    for (const f of occD) if (!f.tree && overlaps(st.poly, f.poly)) conflicts.push({ sev: '충돌', kind: '현관 계단을 막는 도면 객체', a: f.id, b: null, msg: `${f.what}: 현관 계단(지형 단차 ${st.drop.toFixed(1)}m)과 겹침`, x: f.x, y: f.y, r: 1, cause: 'anchor' });
    addFoot({ type: 'stairs', x: st.x, y: st.y, poly: st.poly, rule: 'entry' }, st.poly);
  }
  // 현장 앵커 차도(passages road: true)도 시설처럼: 도면 시설·수목 줄기가 그 위에 있으면 충돌로 알림 (차도는 그대로, 객체는 치우지 않음)
  for (const pg of anchors.passages || []) {
    if (!pg.road) continue; const P = pg.pts || pg; if (!P || P.length < 3) continue;
    for (const f of occD) if (overlaps(f.poly, P))   // 통로는 사각형 (볼록 다각형)
      conflicts.push({ sev: '충돌', kind: '현장 차로 위의 도면 객체', a: f.id, b: null, msg: `${f.what}: 현장에서 확인한 차로${pg.label ? `(${pg.label})` : ''} 위`, x: f.x, y: f.y, r: 1, cause: 'anchor' });
  }
  // 현장 앵커 시설: 현장에서 확인한 것이라 그대로 두되, 도면 객체나 다른 앵커 시설과 겹치면 충돌로 알림
  for (const o of anchors.objects || []) {
    const poly = footprint({ ...o, rule: 'anchor' }); if (!poly) continue;
    const what = FOOT_LABEL[o.type] || o.type, hd = hitOf(poly, HOLLOW[o.type] ? occD.filter((f) => !f.tree) : occD), ha = hitOf(poly, foot.filter((f) => !(NEST[o.type] || []).includes(f.type)));
    if (hd) conflicts.push({ sev: '충돌', kind: '현장 시설 자리의 도면 객체', a: hd.id, b: null, msg: `${hd.what}: 현장에서 확인한 ${what}와 겹침`, x: o.x, y: o.y, r: Math.max(...(FOOT[o.type] || [1])) / 2, cause: 'anchor' });
    if (ha) conflicts.push({ sev: '충돌', kind: '현장 자료끼리 겹침', dev: true, a: null, b: null, msg: `현장 자료 ${what}·${ha.what} 겹침`, x: o.x, y: o.y, r: Math.max(...(FOOT[o.type] || [1])) / 2, cause: 'anchor' });
    addFoot({ ...o, rule: 'anchor' }, poly);
  }
  // 통로 (건물·녹지를 포장면으로). road: true면 차도로 확정 (필로티 아래 차도처럼 현장에서 확인한 차로)
  const forced = new Uint8Array(N);   // 앵커가 바꾼 칸 (도면 녹지·건물 위): 3D에서 도면 녹지 판보다 위에 그림
  for (const pg of anchors.passages || []) fill(pg.pts || pg, pg.road ? K.ROAD : K.HARD, (c, id) => { const ok = c === K.BUILDING || c === K.PLANTING || (pg.road && c === K.HARD); if (ok && c === K.PLANTING) forced[id] = 1; return ok; });
  // 앵커 islands: 현장 화단·섬 (원 { c: [x, y], r } 또는 다각형). 차도·전용구역이 지나가지 않게 식재 섬으로
  for (const isl of anchors.islands || []) {
    const pts = isl.c ? Array.from({ length: 24 }, (_, i) => [isl.c[0] + Math.cos(i / 24 * 2 * Math.PI) * isl.r, isl.c[1] + Math.sin(i / 24 * 2 * Math.PI) * isl.r]) : (isl.pts || isl);
    fill(pts, K.BED, (c) => c === K.HARD || c === K.ROAD);
  }
  const keepPave = new Uint8Array(N);   // 차도로 바꾸지 않는 포장: 현장 보행 동선(walks)·앵커 포장 구역(surfaces)
  for (const w of walkPolys) fill(w.poly, K.HARD, (c, id) => { keepPave[id] = 1; if (c === K.PLANTING || c === K.BED) { forced[id] = 1; return true; } return false; });   // 동선 위 녹지 → 포장
  for (const sf of anchors.surfaces || []) if (sf.pts && sf.pts.length >= 3) fill(sf.pts, 0, (c, id) => { keepPave[id] = 1; return false; });
  // 고치기 탭에서 그린 보행로 (opts.fieldWalks: 중심선 pts·폭 w): 녹지를 포장으로 바꾸고 차도로 쓰지 않음. 꺾인 점은 팔각형으로 메움
  for (const r of opts.fieldWalks || []) {
    const h = (r.w || 3) / 2, pave = (c, id) => { keepPave[id] = 1; if (c === K.PLANTING || c === K.BED) { forced[id] = 1; return true; } return false; };
    for (let k = 1; k < r.pts.length; k++) {
      const [ax, ay] = r.pts[k - 1], [bx, by] = r.pts[k], L = Math.hypot(bx - ax, by - ay); if (L < 0.01) continue;
      const nx = -(by - ay) / L * h, ny = (bx - ax) / L * h;
      fill([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]], K.HARD, pave);
    }
    for (const [x, y] of r.pts.slice(1, -1)) fill(Array.from({ length: 8 }, (_, i) => [x + Math.cos(i * Math.PI / 4) * h, y + Math.sin(i * Math.PI / 4) * h]), K.HARD, pave);
  }
  // 도로망 (opts.roadNet = roads.js build 결과: 앵커 roads·도로변 선의 road). 대지 안 차도·교차로는 차도 칸, 보도·연석·분리대는 포장면
  // 대지 밖은 대지 밖 띠로만 둠 (단지 규칙이 바깥 도로를 단지 차도·주차 통로로 쓰지 않게). net: 도로망이 덮은 칸 (1 차도, 2 보도)
  // 3D는 net 칸을 격자 판으로 그리지 않고 roads.js 면·노면표시로 그림
  // 공공도로(단지 안 도로가 아닌 것)가 도면 대지 경계 안으로 들어와 있으면(경계가 도로까지 감싼 도면) 그 칸은 대지 밖으로 봄 → 규칙 9는 남은 단지 외곽선을 따름
  const net = new Uint8Array(N), RN = opts.roadNet || {};
  const complexRoad = new Set((RN.roads || []).filter((r) => r.spec && r.spec.cls === 'complex').map((r) => r.id));
  const complexNode = new Set((RN.junctions || []).filter((jn) => jn.roads.every((q) => complexRoad.has(q.road))).map((jn) => jn.node));
  let cutArea = 0;
  for (const p of RN.polys || []) {
    const road = p.kind === 'carriage' || p.kind === 'junction', pub = p.kind === 'junction' ? !complexNode.has(p.node) : !complexRoad.has(p.road);
    fill(p.pts, K.VERGE, (c, id) => { if (c !== K.OUT && c !== K.VERGE) return false; net[id] = road ? 1 : 2; return true; });
    fill(p.pts, pub ? K.VERGE : road ? K.ROAD : K.HARD, (c, id) => { if (c === K.OUT || c === K.VERGE || c === K.BUILDING) return false; net[id] = road ? 1 : 2; if (pub) cutArea += cell * cell; else if (c === K.PLANTING) forced[id] = 1; return true; });
  }
  // 설계 밖 빈 땅: 대지 안이지만 도면이 아무것도 그리지 않은 넓은 땅(도면 선·면 테두리·객체·주차면·앵커에서 BLANK.dist m 넘게, BLANK.area ㎡ 이상)은
  //   포장으로 추정하지 않고 녹지로 봄 (조경 도면이 설계 범위에서 뺀 가장자리 땅. 실제로는 나무가 선 녹지인 경우가 많음). 3D는 forced 녹지 칸으로 그림
  const blankGreen = [], bgTrees = [];   // bgTrees: 빈 땅 녹지 수림 (props가 생긴 뒤 넣음)
  if (model.areas.some((a) => a.cls === 'planting') && (model.lines || []).length >= BLANK.minLines) {   // 선 정보가 충분한 조경 도면에서만 ('아무것도 안 그림'을 믿을 수 있을 때)
    const feat = new Uint8Array(N), markP = (x, y) => { const i = ix(x), j = iy(y); if (inGrid(i, j)) feat[j * nx + i] = 1; };
    const segM = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / (cell / 2))); for (let t = 0; t <= n; t++) markP(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n); };
    const ring = (pts) => { if (pts && pts.length) for (let k = 0; k < pts.length; k++) segM(pts[k], pts[(k + 1) % pts.length]); };
    for (const l of model.lines || []) if (l.pts) for (let k = 1; k < l.pts.length; k++) segM(l.pts[k - 1], l.pts[k]);
    for (const a of model.areas) if (a.cls !== 'boundary') ring(a.pts);
    for (const o of model.objects || []) markP(o.x, o.y);
    for (const s of model.stalls || []) ring(s.pts);
    for (const f of foot) ring(f.poly);   // 앵커 시설·현관 계단
    for (const w of walkPolys) ring(w.poly);
    for (const pg of anchors.passages || []) ring(pg.pts || pg);
    for (const sf of anchors.surfaces || []) ring(sf.pts);
    for (const e of anchors.entrances || []) markP(e.x, e.y);
    const dist = new Float32Array(N).fill(Infinity), q = [];
    for (let id = 0; id < N; id++) if (feat[id] || keepPave[id] || (cls[id] !== K.HARD && cls[id] !== K.OUT && cls[id] !== K.VERGE)) { dist[id] = 0; q.push(id); }
    for (let h = 0; h < q.length; h++) { const u = q[h], ui = u % nx, uj = (u - ui) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi; if (dist[v] > dist[u] + cell) { dist[v] = dist[u] + cell; q.push(v); } } }
    const seen = new Uint8Array(N);
    for (let id = 0; id < N; id++) {
      if (seen[id] || cls[id] !== K.HARD || dist[id] <= BLANK.dist) continue;
      const st = [id], cells = []; seen[id] = 1;
      while (st.length) { const u = st.pop(); cells.push(u); const ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi; if (!seen[v] && cls[v] === K.HARD && dist[v] > BLANK.dist) { seen[v] = 1; st.push(v); } } }
      if (cells.length * cell * cell < BLANK.area) continue;
      // 빈 땅 덩어리를 도면 쪽으로 BLANK.dist만큼 넓혀 칠함 (가장자리 띠까지 녹지, 단 도면 선·객체 칸과 그 1m 안은 그대로)
      const grow = cells.slice(), mark = new Uint8Array(N); for (const u of cells) mark[u] = 1;
      for (let h = 0; h < grow.length; h++) { const u = grow[h], ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi;
          if (!mark[v] && cls[v] === K.HARD && !keepPave[v] && dist[v] > 1.0 && dist[v] < dist[u]) { mark[v] = 1; grow.push(v); } } }
      for (const u of grow) { cls[u] = K.PLANTING; forced[u] = 1; }
      const xs = grow.map((u) => cx(u % nx)), ys = grow.map((u) => cy((u - (u % nx)) / nx));
      blankGreen.push({ area: Math.round(grow.length * cell * cell), bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v * 10) / 10) });
      // 빈 땅 녹지에 성긴 수림: BLANK.tree m 격자 + 결정론적 흔들림(±BLANK.jitter m), 녹지 가장자리 2m 안·다른 시설 자리는 비움
      const inside = (x, y) => { for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1.4, 1.4], [-1.4, 1.4], [1.4, -1.4], [-1.4, -1.4]]) { const i = ix(x + dx), j = iy(y + dy); if (!inGrid(i, j) || !mark[j * nx + i]) return false; } return true; };
      const G = BLANK.tree, [bx0, by0, bx1, by1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      for (let gy = Math.floor(by0 / G) * G; gy <= by1; gy += G) for (let gx = Math.floor(bx0 / G) * G; gx <= bx1; gx += G) {
        const x = gx + (hh(gx, gy, 1) - 0.5) * 2 * BLANK.jitter, y = gy + (hh(gx, gy, 2) - 0.5) * 2 * BLANK.jitter; if (!inside(x, y)) continue;
        const sp = BLANK.species[Math.floor(hh(gx, gy, 3) * BLANK.species.length)], t = { type: 'bgtree', x, y, label: sp, h: 6 + hh(gx, gy, 4) * 3, r: 2 + hh(gx, gy, 5) * 1, rule: 'blank-green' }, poly = circPoly(x, y, FOOT_R.tree);
        if (hitAny(poly)) continue;
        bgTrees.push(t); addFoot(t, poly);
      }
    }
  }
  const blockedStalls = new Set(cleared.filter(p => p.kind === 'stall').map(p => p.index));
  const stalls = (model.stalls || []).map((stall, index) => ({ ...stall, blocked: blockedStalls.has(index) }));
  for (const s of stalls) fill(s.pts, K.STALL, (c) => c === K.HARD);
  // 도로도 하나의 시설: 규칙이 만드는 차도(주차 통로·출입구 경로·폭 넓힘)는 도면 시설·수목 줄기(+0.5m)를 지나가지 않음. 여유 폭(clear)에서도 장애물로 봄
  const carBlock = new Uint8Array(N);
  for (const f of occD) { const P = f.tree ? circPoly(f.x, f.y, FOOT_R.tree + 0.5) : f.poly.map(([x, y]) => { const dx = x - f.x, dy = y - f.y, L = Math.hypot(dx, dy) || 1; return [x + dx / L * 0.7, y + dy / L * 0.7]; });
    fill(P, 0, (c, id) => { if (c === K.HARD || c === K.ROAD) carBlock[id] = 1; return false; }); }
  for (const st of stairs) fill(st.poly, 0, (c, id) => { carBlock[id] = 1; return false; });   // 현관 계단 자리도 차도가 지나가지 않음
  const planted = model.areas.some((a) => a.cls === 'planting');   // 녹지 면이 없는 도면은 포장면을 추정하지 않음
  const walk = (c) => c === K.HARD || c === K.STALL || c === K.ROAD;

  // 여유 폭: 가장 가까운 건물·녹지까지 거리 (m). 대지 밖은 장애물로 보지 않음 (출입구에서 폭이 0이 되지 않게)
  const D1 = cell, D2 = cell * Math.SQRT2;
  const clearOf = (withObjects) => {   // withObjects: 도면 시설·수목 둘레(carBlock)도 장애물로
    const clear = new Float32Array(N).fill(1e6);
    for (let id = 0; id < N; id++) if (cls[id] === K.BUILDING || cls[id] === K.PLANTING || cls[id] === K.BED || (withObjects && carBlock[id])) clear[id] = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const id = j * nx + i; let d = clear[id];
    if (i > 0) d = Math.min(d, clear[id - 1] + D1);
    if (j > 0) { d = Math.min(d, clear[id - nx] + D1); if (i > 0) d = Math.min(d, clear[id - nx - 1] + D2); if (i < nx - 1) d = Math.min(d, clear[id - nx + 1] + D2); }
    clear[id] = d;
  }
  for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    const id = j * nx + i; let d = clear[id];
    if (i < nx - 1) d = Math.min(d, clear[id + 1] + D1);
    if (j < ny - 1) { d = Math.min(d, clear[id + nx] + D1); if (i < nx - 1) d = Math.min(d, clear[id + nx + 1] + D2); if (i > 0) d = Math.min(d, clear[id + nx - 1] + D2); }
    clear[id] = d;
  }
    return clear;
  };
  const clear = clearOf(true);
  let clearBase = null;   // 시설을 뺀 여유 폭 (법령상 꼭 놓아야 하는 소방구역을 겹쳐 놓을 때)

  // 규칙 9 준비: 대지 경계를 2.5m 안팎 조각으로. 조각마다 바깥쪽으로 닿는 단지 밖 도로(opts.roadNet: 수치지도·앵커 도로)를 찾아 둠
  const B0 = model.boundary || [];
  const outward = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L], m = [(a[0] + b[0]) / 2 + n[0] * 0.5, (a[1] + b[1]) / 2 + n[1] * 0.5]; return B0.length >= 3 && ptIn2(m, B0) ? [-n[0], -n[1]] : n; };
  const extRoads = ((opts.roadNet && opts.roadNet.roads) || []).filter((r) => r.spec && r.spec.cls !== 'complex' && r.section && r.section.outer && r.centerline);
  const juncs = ((opts.roadNet && opts.roadNet.junctions) || []).filter((jn) => !jn.minor && jn.deg >= 3 && jn.x != null);
  const nearOn = (pts, p) => {   // 꺾은선에서 가장 가까운 점·그 선분 방향
    let best = null;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy; if (L2 < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2)), q = [a[0] + vx * t, a[1] + vy * t], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (!best || d < best.d) { const L = Math.sqrt(L2); best = { q, d, t: [vx / L, vy / L], end: (k === 1 && t === 0) || (k === pts.length - 1 && t === 1) }; }   // end: 선 끝에 걸림 (옆으로 비껴 있음)
    }
    return best;
  };
  const faceRoad = (m, n, u) => {   // 조각 가운데 m(바깥 법선 n, 방향 u)이 닿는 도로: 바깥쪽에 있고 거의 나란하며 보도 바깥 끝까지 edgeRoad m 안
    let best = null;
    for (const r of extRoads) {
      const f = nearOn(r.centerline, m); if (!f || f.end) continue;
      if ((f.q[0] - m[0]) * n[0] + (f.q[1] - m[1]) * n[1] <= 0 || Math.abs(f.t[0] * u[0] + f.t[1] * u[1]) < 0.8) continue;
      const o = (m[0] - f.q[0]) * f.t[1] - (m[1] - f.q[1]) * f.t[0], edge = o > 0 ? r.section.outer[1] : -r.section.outer[0], gap = Math.abs(o) - edge;   // o: 도로 오른쪽(+) 거리
      if (gap < -2 || gap > LAW.edgeRoad.v) continue;
      if (!best || gap < best.gap) best = { road: r.id, gap, lanes: (r.spec.fwd || 0) + (r.spec.bwd || 0), width: r.section.width, cls: r.spec.cls, q: f.q };
    }
    if (best) best.junc = juncs.reduce((d, jn) => Math.min(d, Math.hypot(jn.x - best.q[0], jn.y - best.q[1])), Infinity);
    return best;
  };
  // 단지 외곽선: 도면 경계. 공공도로가 50㎡ 넘게 경계 안으로 들어와 있으면 대지 칸(도로 뺀 것)의 바깥 둘레를 따라 그린 선
  let BE = B0;
  if (cutArea > 50 && B0.length >= 3 && !model.boundaryGuessed) {
    const ins = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && cls[j * nx + i] !== K.OUT && cls[j * nx + i] !== K.VERGE;
    const nxt = new Map(), key = (i, j) => j * (nx + 1) + i, add = (a, b) => { if (!nxt.has(a)) nxt.set(a, []); nxt.get(a).push(b); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {   // 대지 칸의 바깥 변 (안쪽이 왼쪽: 반시계)
      if (!ins(i, j)) continue;
      if (!ins(i, j - 1)) add(key(i, j), key(i + 1, j)); if (!ins(i + 1, j)) add(key(i + 1, j), key(i + 1, j + 1));
      if (!ins(i, j + 1)) add(key(i + 1, j + 1), key(i, j + 1)); if (!ins(i - 1, j)) add(key(i, j + 1), key(i, j));
    }
    let best = [];
    for (const s0 of nxt.keys()) while ((nxt.get(s0) || []).length) { const loop = [s0]; let c = nxt.get(s0).pop(); while (c !== s0) { loop.push(c); const l = nxt.get(c); if (!l || !l.length) break; c = l.pop(); } if (loop.length > best.length) best = loop; }
    const pts = best.map((q) => [x0 + (q % (nx + 1)) * cell, y0 + Math.floor(q / (nx + 1)) * cell]);
    const dp = (P, tol) => {   // 더글러스-포이커 (열린 선)
      if (P.length < 3) return P; const a = P[0], b = P[P.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let k = 0, dm = 0;
      for (let q = 1; q < P.length - 1; q++) { const d = Math.abs((P[q][0] - a[0]) * (b[1] - a[1]) - (P[q][1] - a[1]) * (b[0] - a[0])) / L; if (d > dm) { dm = d; k = q; } }
      return dm <= tol ? [a, b] : [...dp(P.slice(0, k + 1), tol).slice(0, -1), ...dp(P.slice(k), tol)];
    };
    if (pts.length >= 8) { let far = 0; pts.forEach((p, q) => { if (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > Math.hypot(pts[far][0] - pts[0][0], pts[far][1] - pts[0][1])) far = q; });
      BE = [...dp(pts.slice(0, far + 1), cell * 1.5).slice(0, -1), ...dp([...pts.slice(far), pts[0]], cell * 1.5).slice(0, -1)]; }
  }
  const outwardE = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L], m = [(a[0] + b[0]) / 2 + n[0] * 0.5, (a[1] + b[1]) / 2 + n[1] * 0.5]; return BE.length >= 3 && ptIn2(m, BE) ? [-n[0], -n[1]] : n; };
  const rim = [];   // { k(외곽선 변 번호), p0, p1, mid, n, face, kind: 'barrier'|'fence' }
  if (BE.length >= 3 && !model.boundaryGuessed) for (let k = 0; k < BE.length; k++) {
    const a = BE[k], b = BE[(k + 1) % BE.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = outwardE(a, b), m = Math.max(1, Math.round(L / 2.5)), at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let q = 0; q < m; q++) { const p0 = at(q / m), p1 = at((q + 1) / m), mid = at((q + 0.5) / m), face = faceRoad(mid, n, u); rim.push({ k, p0, p1, mid, n, face }); }
  }
  const NB = LAW.noiseBarrier.v;
  for (const r of rim) r.kind = r.face && (r.face.lanes >= NB.lanes || r.face.width >= NB.width - 1e-9 || r.face.cls === 'expressway') ? 'barrier' : 'fence';
  const rimRoad = rim.some((r) => r.face);
  const rimAt = (x, y, R = 4) => { let b = null, bd = R * R; for (const r of rim) { const d = (r.mid[0] - x) ** 2 + (r.mid[1] - y) ** 2; if (d < bd) { bd = d; b = r; } } return b; };

  const issues = [], routes = [], props = [], entrances = [], checks = [], humpLines = [];
  props.push(...bgTrees);
  let fireReach = null, routeCells = null, lane = null;   // lane: 차로 중심선에서 거리 (전용구역이 차가 다니는 길을 막지 않게)
  if (planted && stalls.length) {
    // 규칙 2: 주차면 앞 통로. 주차면의 두 짧은 변 중 포장면이 열려 있는 쪽으로 6m
    const AISLE = opts.aisle || 6;
    for (const s of stalls) {
      if (s.blocked) continue;
      const p = s.pts, l01 = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), l12 = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
      const ends = l01 <= l12 ? [[p[0], p[1]], [p[2], p[3]]] : [[p[1], p[2]], [p[3], p[0]]];
      const mid = [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2];
      const scored = ends.map(([a, b]) => {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(m[0] - mid[0], m[1] - mid[1]) || 1, u = [(m[0] - mid[0]) / L, (m[1] - mid[1]) / L];
        let sc = 0;
        for (let t = 0.75; t <= AISLE; t += 0.75) { const i = ix(m[0] + u[0] * t), j = iy(m[1] + u[1] * t); if (!inGrid(i, j) || cls[j * nx + i] !== K.HARD && cls[j * nx + i] !== K.ROAD || carBlock[j * nx + i]) break; sc += 1; }
        return { a, b, u, sc };
      });
      const best = Math.max(scored[0].sc, scored[1].sc);
      if (best < 3) { s.blocked = true; continue; }   // 앞이 2m도 안 열림
      for (const e of scored) if (e.sc === best) fill([e.a, e.b, [e.b[0] + e.u[0] * AISLE, e.b[1] + e.u[1] * AISLE], [e.a[0] + e.u[0] * AISLE, e.a[1] + e.u[1] * AISLE]], K.ROAD, (c, id) => c === K.HARD && !carBlock[id]);
    }
    const nBlocked = stalls.filter((s) => s.blocked).length;
    if (nBlocked) issues.push({ rule: 'stall-front', n: nBlocked, msg: `앞 통로가 막힌 주차면 ${nBlocked}칸` });

    // 통로 덩어리 (이어진 ROAD 칸)
    const comp = new Int32Array(N).fill(-1), comps = [];
    for (let id = 0; id < N; id++) {
      if (cls[id] !== K.ROAD || comp[id] >= 0) continue;
      const c = comps.length, q = [id], cells = []; comp[id] = c;
      while (q.length) {
        const u = q.pop(); cells.push(u); const ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi;
          if (comp[v] < 0 && (cls[v] === K.ROAD || cls[v] === K.STALL)) { comp[v] = c; q.push(v); }
        }
      }
      comps.push(cells);
    }

    // 다익스트라: 포장면 위, 폭이 넓은 가운데를 좋아하고 이미 차도인 칸은 싸게
    const MINC = opts.minClear || 1.4;
    const dijkstra = (sources) => {
      const dist = new Float64Array(N).fill(Infinity), par = new Int32Array(N).fill(-1), h = new Heap();
      for (const s of sources) { dist[s] = 0; h.push(0, s); }
      while (h.size) {
        const u = h.pop(), du = dist[u], ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj, w] of [[1, 0, D1], [-1, 0, D1], [0, 1, D1], [0, -1, D1], [1, 1, D2], [1, -1, D2], [-1, 1, D2], [-1, -1, D2]]) {
          const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi, c = cls[v];
          if (!walk(c) || c === K.STALL || carBlock[v] || (c === K.HARD && clear[v] < MINC)) continue;   // 차는 주차면을 가로지르지 않음 (출발 칸으로만)
          const nd = du + w * (c === K.ROAD ? 0.35 : 1 + 4 / Math.max(clear[v], 0.5));
          if (nd < dist[v]) { dist[v] = nd; par[v] = u; h.push(nd, v); }
        }
      }
      return { dist, par };
    };
    const edgeCell = (id) => { const i = id % nx, j = (id - i) / nx; return i === 0 || j === 0 || i === nx - 1 || j === ny - 1 || out(cls[id - 1]) || out(cls[id + 1]) || out(cls[id - nx]) || out(cls[id + nx]); };
    function out(c) { return c === K.OUT || c === K.VERGE; }
    const snap = (x, y, maxR = 40) => {   // 가장 가까운 넓은 포장 칸
      let best = -1, bd = maxR * maxR; const ci = ix(x), cj = iy(y), R = Math.ceil(maxR / cell);
      for (let j = Math.max(0, cj - R); j <= Math.min(ny - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(nx - 1, ci + R); i++) {
        const id = j * nx + i; if (!walk(cls[id]) || clear[id] < 2.5) continue;
        const d = (cx(i) - x) ** 2 + (cy(j) - y) ** 2; if (d < bd) { bd = d; best = id; }
      }
      return best;
    };
    // 규칙 3: 출입구. 현장 앵커(opts.entrances) → 도면 글자(필로티·정문 등) → 없으면 통로에서 가장 가까운 대지 가장자리
    let srcs = (opts.entrances || anchors.entrances || []).map((e) => snap(e.x, e.y)).filter((v) => v >= 0), how = 'anchor';
    if (!srcs.length) { srcs = (model.objects || []).filter((o) => o.type === 'gate' && !o.deleted).map((o) => snap(o.x, o.y)).filter((v) => v >= 0); how = 'drawing'; }   // 도면 문주
    if (!srcs.length) { srcs = (model.texts || []).filter((t) => !t.leader && ENTRY_TEXT.test(String(t.s || ''))).map((t) => snap(t.x, t.y)).filter((v) => v >= 0); how = 'text'; }
    const fromAisle = dijkstra(comps.flat());
    const toEdge = (from, cost) => {   // 대지 가장자리까지 가장 싼 칸 (cost: 가장자리 칸마다 곱하는 값)
      let best = -1, bd = Infinity;
      for (let id = 0; id < N; id++) {
        if (!walk(cls[id]) || clear[id] < 2.5 || from.dist[id] >= bd || !edgeCell(id)) continue;
        const v = from.dist[id] * (cost ? cost(id) : 1); if (v < bd) { bd = v; best = id; }
      }
      return best;
    };
    // 수치지도 도로가 닿은 경계가 있으면: 도로가 닿은 가장자리만, 국지도로 쪽·교차로에서 떨어진 곳을 싸게
    const RANK = { local: 1, collector: 1.3, arterial: 2, expressway: Infinity };
    const gateCost = (id) => { const r = rimAt(cx(id % nx), cy((id - (id % nx)) / nx)); if (!r || !r.face) return Infinity; return (RANK[r.face.cls] ?? 1.5) * (r.face.junc < LAW.gateRoad.v ? 3 : 1); };
    if (!srcs.length && rimRoad) { const e = toEdge(fromAisle, gateCost); if (e >= 0) { srcs = [e]; how = 'map'; } }
    if (!srcs.length) { const e = toEdge(fromAisle); if (e >= 0) srcs = [e]; how = 'auto'; }
    if (!srcs.length) issues.push({ rule: 'no-entrance', msg: '차량 출입구를 찾지 못함: 주차 통로가 대지 가장자리와 이어지지 않음' });
    else {
      const tree = dijkstra(srcs), pathCells = new Set();
      const trace = (from, par) => { const line = []; for (let u = from; u >= 0; u = par[u]) { pathCells.add(u); line.push(u); } return line; };
      let lost = 0;
      comps.forEach((cells) => {
        let best = -1, bd = Infinity; for (const c of cells) if (cls[c] !== K.STALL && tree.dist[c] < bd) { bd = tree.dist[c]; best = c; }   // 경로 끝은 주차 통로(차도) 칸
        if (best < 0) { lost += cells.filter((c) => cls[c] === K.STALL).length; return; }
        routes.push(trace(best, tree.par));
      });
      // 앵커 시설의 차량 진입점(entry: 지하주차장 경사로 입구 등)까지 차도를 이음
      for (const o of anchors.objects || []) {
        if (!o.entry) continue;
        const e = snap(o.entry[0], o.entry[1], 4);   // 진입점은 입구 바로 앞: 4m 안에 포장면이 없으면 passages로 포장해야 함
        if (e < 0 || tree.dist[e] === Infinity) { issues.push({ rule: 'entry-unreachable', msg: `${o.label || o.type} 입구까지 차도를 잇지 못함` }); continue; }
        routes.push(trace(e, tree.par)); humpLines.push({ cells: routes[routes.length - 1], d: 6, rule: 'ramp-front' });
      }
      if (lost) issues.push({ rule: 'stall-unreachable', n: lost, msg: `출입구와 차도로 이어지지 않는 주차면 ${Math.round(lost * cell * cell / 11.5)}칸` });
      // 글자·앵커로 잡은 출입구가 대지 안쪽이면 가장자리까지 잇기
      let exit = -1;   // 출입구가 대지 가장자리와 만나는 칸
      if (how !== 'auto' && how !== 'map') { const out = dijkstra(srcs), e = toEdge(out, rimRoad ? (id) => { const c = gateCost(id); return Number.isFinite(c) ? c : 6; } : null); if (e >= 0 && out.dist[e] > 0) routes.push(trace(e, out.par)); exit = e; }
      for (const r of routes) if (r.length > 30) humpLines.push({ cells: r.slice().reverse(), d: 10, rule: 'entrance-inside' });   // 출입구(경로 끝) 쪽에서 안으로 10m
      for (const s of srcs) {   // edge: 출입구가 나가는 경계 조각 (at 경계 위 점, n 바깥 법선, road 닿은 바깥 도로) → 3D가 진입로를 이음
        const ex = exit >= 0 ? exit : s, x = cx(ex % nx), y = cy((ex - (ex % nx)) / nx), r = rimAt(x, y);
        let edge = null;
        if (r) { const vx = r.p1[0] - r.p0[0], vy = r.p1[1] - r.p0[1], L2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((x - r.p0[0]) * vx + (y - r.p0[1]) * vy) / L2)); edge = { at: [r.p0[0] + vx * t, r.p0[1] + vy * t], n: r.n, road: r.face ? r.face.road : null }; }
        entrances.push({ x: cx(s % nx), y: cy((s - (s % nx)) / nx), how, edge });
      }
      routeCells = [...pathCells];
      lane = new Float32Array(N).fill(Infinity); { const q = [...pathCells]; for (const c of q) lane[c] = 0;
        for (let h2 = 0; h2 < q.length; h2++) { const u = q[h2], ui = u % nx, uj = (u - ui) / nx;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi; if (lane[v] === Infinity && lane[u] + cell <= 4) { lane[v] = lane[u] + cell; q.push(v); } } } }
      // 소방차가 들어갈 수 있는 곳: 출입구에서 폭 4m 이상으로 이어진 포장면
      const mc = MINC; fireReach = (() => { const d = new Float64Array(N).fill(Infinity), q = srcs.slice(); for (const c of q) d[c] = 0;
        for (let h = 0; h < q.length; h++) { const u = q[h], ui = u % nx, uj = (u - ui) / nx;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi; if (d[v] === Infinity && walk(cls[v]) && clear[v] >= Math.max(mc, 2)) { d[v] = d[u] + 1; q.push(v); } } }
        return d; })();
      // 경로를 차도 폭(기본 6m)으로 넓힘
      const HW = (opts.roadWidth || 6) / 2, bd = new Float64Array(N).fill(Infinity), q = [...pathCells];
      for (const c of q) bd[c] = 0;
      for (let h = 0; h < q.length; h++) {
        const u = q[h], ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj, w] of [[1, 0, D1], [-1, 0, D1], [0, 1, D1], [0, -1, D1], [1, 1, D2], [1, -1, D2], [-1, 1, D2], [-1, -1, D2]]) {
          const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi;
          if (!walk(cls[v]) || carBlock[v] || bd[u] + w > HW || bd[u] + w >= bd[v]) continue;
          bd[v] = bd[u] + w; q.push(v);
        }
      }
      for (let id = 0; id < N; id++) if (bd[id] <= HW && cls[id] === K.HARD) cls[id] = K.ROAD;
    }
    // 규칙 4: 차도 옆에 남은 좁은 띠는 차도에 붙임. 도면이 차로 포장과 보도 포장을 나누지 않아 차도는 경로·통로 폭(6m)으로만 칠하므로,
    //   경로가 실제 차로보다 좁거나 꺾이는 곳에 보도 조각이 남아 차도가 끊겨 보임 → 아래 두 가지를 차도로
    //   4a 연석 띠: 차도와 녹지 연석 사이에 남은 1.5m 이하 띠 (건물 3m 안은 건물 앞 보도라 그대로)
    //   4b 갇힌 조각: 둘레의 60% 넘게가 차도·주차면이고 40㎡ 이하, 건물에 닿지 않는 보도 조각
    //   도면 시설·수목 둘레(carBlock), 현장 보행 동선·앵커 포장(keepPave)은 바꾸지 않음. 여유 폭은 시설을 뺀 값(연석까지 거리)
    const clearC = clearBase ||= clearOf(false);
    const nearBld = (id, r) => { const i0 = id % nx, j0 = (id - i0) / nx, R = Math.ceil(r / cell); for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const i = i0 + di, j = j0 + dj; if (inGrid(i, j) && cls[j * nx + i] === K.BUILDING && Math.hypot(di, dj) * cell <= r) return true; } return false; };
    const STRIP = 1.5, POCKET = 40;
    for (let pass = 0; pass < Math.ceil(STRIP / cell); pass++) {
      const add = [];
      for (let id = nx; id < N - nx; id++) if (cls[id] === K.HARD && !carBlock[id] && !keepPave[id] && clearC[id] <= STRIP && (cls[id - 1] === K.ROAD || cls[id + 1] === K.ROAD || cls[id - nx] === K.ROAD || cls[id + nx] === K.ROAD) && (clearC[id] <= 1.0 || !nearBld(id, 3))) add.push(id);
      for (const id of add) cls[id] = K.ROAD;
    }
    { const seen = new Uint8Array(N);
      for (let id = 0; id < N; id++) {
        if (cls[id] !== K.HARD || seen[id]) continue;
        const q = [id], cells = []; seen[id] = 1; let edge = 0, road = 0, bad = false;
        while (q.length) { const u = q.pop(); cells.push(u); if (carBlock[u] || keepPave[u]) bad = true; const ui = u % nx, uj = (u - ui) / nx;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) { bad = true; continue; } const v = vj * nx + vi, c = cls[v];
            if (c === K.HARD) { if (!seen[v]) { seen[v] = 1; q.push(v); } } else { edge++; if (c === K.ROAD || c === K.STALL) road++; if (c === K.BUILDING) bad = true; } } }
        if (!bad && cells.length * cell * cell <= POCKET && road >= 0.6 * edge) for (const u of cells) cls[u] = K.ROAD;
      } }

    // 규칙 5a: 보행로가 차도와 만나는 좁은 길목(2~9m)에 볼라드 1.5m 간격
    const front = new Uint8Array(N), seen = new Uint8Array(N);
    for (let id = nx; id < N - nx; id++) if (cls[id] === K.HARD && (cls[id - 1] === K.ROAD || cls[id + 1] === K.ROAD || cls[id - nx] === K.ROAD || cls[id + nx] === K.ROAD)) front[id] = 1;
    for (let id = 0; id < N; id++) {
      if (!front[id] || seen[id]) continue;
      const q = [id], g = []; seen[id] = 1;
      while (q.length) {
        const u = q.pop(); g.push(u); const ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi; if (front[v] && !seen[v]) { seen[v] = 1; q.push(v); } }
      }
      const P = g.map((u) => [cx(u % nx), cy((u - (u % nx)) / nx)]);
      // 길목의 두 끝: 서로 가장 먼 두 칸
      let a = P[0], b = P[0], far = 0;
      for (const p of P) { const d = Math.hypot(p[0] - P[0][0], p[1] - P[0][1]); if (d > far) { far = d; a = p; } }
      far = 0; for (const p of P) { const d = Math.hypot(p[0] - a[0], p[1] - a[1]); if (d > far) { far = d; b = p; } }
      if (far < 2 || far > 9) continue;                                // 너무 좁거나(틈) 길면(차도 옆 보도) 볼라드 없음
      if (g.length * cell > far * 1.8) continue;                        // 굽은 경계는 길목이 아님
      const n = Math.max(2, Math.round(far / 1.5) + 1);
      for (let k2 = 0; k2 < n; k2++) { const t = n === 1 ? 0.5 : k2 / (n - 1), bo = { type: 'bollard', x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, rule: 'mouth' }, poly = footprint(bo);
        if (hitAny(poly)) continue;   // 도면 시설·수목·앵커와 겹치는 자리는 건너뜀
        props.push(bo); addFoot(bo, poly); }
      // 규칙 7a: 길목에서 차도를 곧게 건너 4~14m 안에 맞은편 보도가 있으면 횡단보도 (폭 4~6m, 같은 횡단보도는 한 번만)
      const m0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L0 = far || 1, nv = [-(b[1] - a[1]) / L0, (b[0] - a[0]) / L0];
      for (const sg of [1, -1]) {
        const dv = [nv[0] * sg, nv[1] * sg], at = (t) => { const i = ix(m0[0] + dv[0] * t), j = iy(m0[1] + dv[1] * t); return inGrid(i, j) && !net[j * nx + i] ? cls[j * nx + i] : K.OUT; };   // 도로망 차도는 roads.js가 횡단보도를 그림
        if (at(1.0) !== K.ROAD) continue;
        let t = 1.0; while (t < 14 && at(t) === K.ROAD) t += cell / 2;
        if (t < 4 || t >= 14 || at(t + 0.5) !== K.HARD || at(t + 1.5) !== K.HARD) continue;   // 차도 폭 4m 미만은 건널목이 아님
        const c0 = [m0[0] + dv[0] * t / 2, m0[1] + dv[1] * t / 2];
        if (props.some((q) => q.type === 'crosswalk' && Math.hypot(q.x - c0[0], q.y - c0[1]) < 5)) continue;
        { const cw = { type: 'crosswalk', x: c0[0], y: c0[1], rot: Math.atan2(dv[1], dv[0]) * 180 / Math.PI, len: t, w: Math.max(LAW.crosswalk.v.minWidth, Math.min(6, far)), rule: 'crossing' }; props.push(cw); addFoot(cw, footprint(cw)); }
      }
    }
    // 규칙 7b: 과속방지턱. 앵커 시설 진입점(지하주차장 입구 등)에서 차도를 따라 6m, 단지 출입구에서 안쪽으로 10m. 서로 25m 안에는 하나만 (입구 앞이 먼저)
    humpLines.sort((p, q) => (p.rule === 'ramp-front' ? 0 : 1) - (q.rule === 'ramp-front' ? 0 : 1));
    const along = (cells, d) => { let acc = 0; for (let q = 1; q < cells.length; q++) { const u = cells[q - 1], v = cells[q], ux = cx(u % nx), uy = cy((u - (u % nx)) / nx), vx = cx(v % nx), vy = cy((v - (v % nx)) / nx), L = Math.hypot(vx - ux, vy - uy); if (acc + L >= d) { return { x: vx, y: vy, t: Math.atan2(vy - uy, vx - ux) }; } acc += L; } return null; };
    for (const r of humpLines) { const h = along(r.cells, r.d); if (h && !props.some((q) => q.type === 'hump' && Math.hypot(q.x - h.x, q.y - h.y) < 25)) { const hp = { type: 'hump', x: h.x, y: h.y, rot: h.t * 180 / Math.PI, len: opts.roadWidth || 6, d: 1.8, rule: r.rule }; props.push(hp); addFoot(hp, footprint(hp)); } }
  }

  // 소방차 전용구역을 피할 곳: 앵커 포장 구역(surfaces: 진입 광장 스탬프 포장 등)과 앵커 시설 둘레 3m
  const noFire = new Uint8Array(N);
  for (const sf of anchors.surfaces || []) if (sf.pts && sf.pts.length >= 3) {
    const xs = sf.pts.map((q) => q[0]), ys = sf.pts.map((q) => q[1]);
    for (let j = Math.max(0, iy(Math.min(...ys))); j <= Math.min(ny - 1, iy(Math.max(...ys))); j++) for (let i = Math.max(0, ix(Math.min(...xs))); i <= Math.min(nx - 1, ix(Math.max(...xs))); i++) if (ptIn2([cx(i), cy(j)], sf.pts)) noFire[j * nx + i] = 1;
  }
  for (const o of anchors.objects || []) { const r = Math.ceil(3 / cell), ci = ix(o.x), cj = iy(o.y); for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (inGrid(ci + di, cj + dj) && Math.hypot(di, dj) * cell <= 3) noFire[(cj + dj) * nx + ci + di] = 1; }
  // 규칙 6: 소방자동차 전용구역 (6×12m). 동마다 한 곳: 건물에서 2~10m, 주차면·녹지와 겹치지 않고, 소방차가 닿는 포장면
  //   1차(차도 옆): 차도에 닿고(구역 어딘가가 차도 칸 1m 안) 구역 전체가 차도에서 FW+1m 안 = 긴 변을 차도에 대고 나란히 (한쪽 끝만 차도에 닿고 보행축으로 들어간 자리는 X). 짧은 변만 차도에 닿고 보행축으로 들어가는 자리는 X
  //   여러 동 공유: 1차 구역이 이미 그 동에서 FW/2+10m 안이면 그 동은 따로 두지 않음 (시행령 제7조의13 단서: 하나의 전용구역에서 여러 동에 접근 가능한 경우)
  //   2차(차로 위): 남은 동은 단지 안 차도 위에 노면표시로 (구역 60% 넘게가 차도 칸, 1차와 같은 나란함 조건. 차로를 막는 것은 허용: 소방차가 서는 자리)
  //   3차(비상차로): 그래도 남은 동만, 출입구에서 폭 4m 넘게 이어진 포장면에. 한쪽 긴 변을 포장 가장자리(녹지·건물)에 붙이고 반대쪽에 PASS m 넘게 포장을 남기며,
  //   동과 동 사이 틈(어느 한 축으로 양쪽 GAP m 안에 건물)은 피함 (동 사이 보행축·보행 광장 한가운데를 막지 않게)
  const ROADSIDE = 1, PASS = 3, GAP = 15, ROADMAX = LAW.fireZone.v[0] + 1, roadD = new Float32Array(N).fill(Infinity);
  { const q = []; for (let id = 0; id < N; id++) if (cls[id] === K.ROAD) { roadD[id] = 0; q.push(id); }
    for (let h = 0; h < q.length; h++) { const u = q[h], ui = u % nx, uj = (u - ui) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi; if (roadD[v] === Infinity && roadD[u] + cell <= ROADMAX) { roadD[v] = roadD[u] + cell; q.push(v); } } } }
  const anyRoad = roadD.some((d) => d === 0);
  const clsAt = (x, y) => { const i = ix(x), j = iy(y); return inGrid(i, j) ? cls[j * nx + i] : K.OUT; };
  const paved = (x, y) => { const c = clsAt(x, y); return c === K.HARD || c === K.ROAD; };
  const polyArea = (pts) => { let t = 0; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) t += pts[b][0] * pts[a][1] - pts[a][0] * pts[b][1]; return Math.abs(t) / 2; };
  const buildings = model.areas.filter((a) => a.cls === 'building').map((a) => ({ ...a, area: a.area || polyArea(a.pts) }));
  const bigs = buildings.filter((b) => (b.area || 0) >= 150);   // 경비실·부속동 제외
  const haveFire = (model.objects || []).filter((o) => o.type === 'firezone' && !o.deleted).length;
  let fireCovered = 0, fireShared = 0;
  if (planted && !haveFire && opts.fireZones !== false) {   // opts.fireZones false: 규칙 배치 없이 판정만 (구축 현황: 소방차 전용구역 기준 전에 지은 단지)
    const [FW, FD] = LAW.fireZone.v, placed = [], REACH = FW / 2 + 10;
    const dSeg = (px, py, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / L)); return Math.hypot(px - a[0] - vx * t, py - a[1] - vy * t); };
    const dPoly = (px, py, pts) => { let d = Infinity; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) d = Math.min(d, dSeg(px, py, pts[a], pts[b])); return d; };
    const covered = (bd) => placed.some((q) => dPoly(q.x, q.y, bd.pts) <= REACH);
    const place = (bd, pass, force = false) => {   // force: 겹치지 않는 자리가 없을 때 법령상 필요한 구역이라 겹쳐도 놓음 (충돌로 알림)
      const bb = bd.bb || [Math.min(...bd.pts.map((q) => q[0])), Math.min(...bd.pts.map((q) => q[1])), Math.max(...bd.pts.map((q) => q[0])), Math.max(...bd.pts.map((q) => q[1]))];
      let best = null;
      for (let y = bb[1] - 14; y <= bb[3] + 14; y += 1) for (let x = bb[0] - 14; x <= bb[2] + 14; x += 1) {
        const i = ix(x), j = iy(y); if (!inGrid(i, j)) continue; const id = j * nx + i;
        if ((cls[id] !== K.HARD && cls[id] !== K.ROAD) || (force ? (clearBase ||= clearOf(false)) : clear)[id] < FW / 2) continue;
        if (fireReach && fireReach[id] === Infinity) continue;
        const db = dPoly(x, y, bd.pts); if (db < FW / 2 + 2 || db > REACH) continue;
        if (placed.some((q) => Math.hypot(q.x - x, q.y - y) < FD + 2)) continue;
        for (const rot of [0, 90, 45, 135]) {
          const a = rot * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), P = (u, v) => [x + u * ca - v * sa, y + u * sa + v * ca];
          let ok = true, touch = false, far = false, onRoad = 0, n = 0;
          for (let u = -FD / 2; u <= FD / 2 && ok; u += 1) for (let v = -FW / 2; v <= FW / 2; v += 1) {
            const [px, py] = P(u, v), qi = ix(px), qj = iy(py), c = clsAt(px, py);
            if (c !== K.HARD && c !== K.ROAD) { ok = false; break; }
            if (noFire[qj * nx + qi]) { ok = false; break; }   // 진입 광장 등 지정 포장·앵커 시설
            if (pass !== 'lane' && lane && lane[qj * nx + qi] <= 3) { ok = false; break; }   // 차로(중심선 3m 안)를 막지 않음 (2차 제외)
            n++; if (c === K.ROAD) onRoad++;
            const rd = roadD[qj * nx + qi]; if (rd <= ROADSIDE) touch = true; if (rd > ROADMAX) far = true;
          }
          if (!ok) continue;
          const poly = rectPoly(x, y, FW, FD, rot + 90), hit = hitAny(poly); if (hit && !force) continue;
          const frac = (v, f) => { let k = 0, n = 0; for (let u = -FD / 2; u <= FD / 2; u += 1) { n++; if (f(...P(u, v))) k++; } return k / n; };
          if (pass === 'road' || pass === 'lane') { if (anyRoad && (!touch || far)) continue; if (pass === 'lane' && onRoad < 0.6 * n) continue; }
          else {
            const hug = (sg) => frac(sg * (FW / 2 + 1), paved) < 0.5 && [1, 2, PASS].every((dv) => frac(-sg * (FW / 2 + dv), paved) > 0.7);
            if (!hug(1) && !hug(-1)) continue;
            // 구역 변에서 바깥으로 GAP m 안에 건물이 있나 (변을 따라 여러 줄로 쏨). 짧은 축·긴 축 어느 쪽이든 양쪽 다 건물이면 동 사이 틈
            const hit = (sg, alongU) => { for (let t = -1; t <= 1; t += 0.5) for (let r = 0.5; r <= GAP; r += 0.5) {
              const [px, py] = alongU ? P(sg * (FD / 2 + r), t * FW / 2) : P(t * FD / 2, sg * (FW / 2 + r)); if (clsAt(px, py) === K.BUILDING) return true; } return false; };
            if ((hit(1, false) && hit(-1, false)) || (hit(1, true) && hit(-1, true))) continue;
          }
          const score = Math.abs(db - (FW / 2 + 4)) + (cls[id] === K.ROAD ? 0 : 1.5);   // 건물에서 4m쯤, 차도 위를 조금 선호
          if (!best || score < best.score - 1e-9) best = { x, y, rot, score, hit, poly };
          break;
        }
      }
      if (best) {
        const fzp = { type: 'firezone', x: best.x, y: best.y, rot: best.rot + 90, w: FW, d: FD, rule: 'fire-per-building', on: pass, for: bd.name || null };
        placed.push(best); props.push(fzp); addFoot(fzp, best.poly);
        if (best.hit) conflicts.push({ sev: '충돌', kind: '소방구역 겹침', a: best.hit.id || null, b: null, msg: `${best.hit.what}: 소방차 전용구역(규칙 배치, 겹치지 않는 자리 없음)과 겹침`, x: best.x, y: best.y, r: FD / 2, cause: 'anchor' });
      }
    };
    for (const force of [false, true]) for (const pass of anyRoad ? ['road', 'lane', 'path'] : ['road']) for (const bd of bigs) if (!covered(bd)) place(bd, pass, force);
    fireCovered = bigs.filter(covered).length; fireShared = Math.max(0, fireCovered - placed.length);   // 공유: 구역보다 많은, 구역이 닿는 동 수
    if (fireCovered < bigs.length) issues.push({ rule: 'fire-zone', n: bigs.length - fireCovered, msg: `소방차 전용구역(6×12m)을 놓을 자리가 없는 동 ${bigs.length - fireCovered}곳` });
  }
  // 현장 앵커 시설: 그대로 놓음. 방음벽은 선을 따라 10m 모듈
  for (const o of anchors.objects || []) props.push({ type: o.type, x: o.x, y: o.y, rot: o.rot || 0, mirror: !!o.mirror, ...(o.s ? { s: o.s } : {}), rule: 'anchor', label: o.label || null });   // mirror: 좌우 반전 (곡선 경사로가 굽는 방향 등)
  // 규칙 7c: 필로티 차도(앵커 passages, 가운데 기둥 있는 것)가 동을 빠져나오는 양쪽 앞 2.5m에 횡단보도 (동 앞 보행 동선이 차도를 건너는 곳)
  for (const pg of anchors.passages || []) {
    if (!pg.road || pg.cols === false || !pg.pts) continue;
    const xs = pg.pts.map((q) => q[0]), ys = pg.pts.map((q) => q[1]), px0 = Math.min(...xs), px1 = Math.max(...xs), py0 = Math.min(...ys), py1 = Math.max(...ys), vert = py1 - py0 >= px1 - px0;
    for (const bd of buildings) {
      const bx = bd.pts.map((q) => q[0]), by = bd.pts.map((q) => q[1]), b0 = Math.min(...bx), b1 = Math.max(...bx), c0 = Math.min(...by), c1 = Math.max(...by);
      if (px1 < b0 || px0 > b1 || py1 < c0 || py0 > c1) continue;
      for (const sg of [1, -1]) {
        const x = vert ? (px0 + px1) / 2 : (sg > 0 ? b1 + 2.5 : b0 - 2.5), y = vert ? (sg > 0 ? c1 + 2.5 : c0 - 2.5) : (py0 + py1) / 2;
        if (vert ? (y > py1 + 3 || y < py0 - 3) : (x > px1 + 3 || x < px0 - 3)) continue;   // 통로가 그쪽으로 이어지지 않음
        const i = ix(x), j = iy(y); if (!inGrid(i, j) || !walk(cls[j * nx + i])) continue;
        props.push({ type: 'crosswalk', x, y, rot: vert ? 0 : 90, len: vert ? px1 - px0 : py1 - py0, w: 3, rule: 'piloti' });
      }
    }
  }
  // 규칙 9: 대지 경계 처리 (자료 우선순위: 앵커 → 도면 울타리·방음벽 선 → 수치지도 도로 → 도면 경계)
  // 문주: 앵커·도면에 없고 수치지도 도로가 닿은 경계로 출입구를 정했으면, 출입구 경계 안쪽 4m에 차량 문주 (정면이 도로 쪽, 폭은 경계를 따라)
  const hasGate = (anchors.objects || []).some((o) => o.type === 'gate') || (model.objects || []).some((o) => o.type === 'gate' && !o.deleted);
  const autoGate = !hasGate && rimRoad && opts.autoGate !== false ? entrances.find((e) => e.edge && e.edge.road) : null;   // opts.autoGate false: 문주 없이 (구축 단지)
  if (autoGate) { const { at, n } = autoGate.edge; props.push({ type: 'gate', x: at[0] - n[0] * 4, y: at[1] - n[1] * 4, rot: (Math.atan2(n[0], -n[1]) * 180) / Math.PI, rule: 'map-gate' }); }
  // 비울 자리 [x, y, 반폭]: 문주·보행 문주·출입구 (방음벽·울타리·가로수가 막지 않게)
  // 보행 문주 반폭: 에셋 폭 × 배율 s(앵커) / 2 + 0.33m (배율 1이면 2.7m)
  const sx = (o) => (Array.isArray(o.s) ? o.s[0] : o.s || 1);
  // 문주·쪽문은 현장 앵커와 도면 객체 둘 다 (도면에 그린 보행 쪽문도 방음벽·울타리·가로수가 막지 않게). 도면 객체에 폭(w)이 있으면 그 폭
  const gateObjects = [...(anchors.objects || []), ...(model.objects || [])].filter((o) => !o.deleted && /^(pedgate|gate)$/.test(o.type));
  const openings = [...gateObjects.map((o) => [o.x, o.y, o.type === 'gate' ? 16 : (o.w ? o.w * sx(o) : FOOT.pedgate[0] * sx(o)) / 2 + 0.33]),
    ...(anchors.entrances || []).map((e) => [e.x, e.y, 4]), ...entrances.filter((e) => e.edge).map((e) => [e.edge.at[0], e.edge.at[1], e === autoGate ? 15.5 : 4]),
    ...shopFronts(model)];   // 단지 내 상가 앞 경계: 행인이 드나들게 엶
  const layerName = (l) => String(l.layer || '').replace(/^.*\$0\$/, '');
  const WALL_LAYER = opts.wallLayer || /방음|NOISE|SOUND.?(WALL|BARR)/i, FENCE_LAYER = opts.fenceLayer || /울타리|담장|휀스|펜스|FENCE/i;
  const dwgLines = (test) => (model.lines || []).filter((l) => l.pts && l.pts.length > 1 && test(layerName(l))).map((l) => l.pts);
  let edgeSrc = null, barrierLines = [], fenceLines = []; const edgeRuns = [];
  if ((anchors.barriers || []).length || (anchors.fences || []).length) { edgeSrc = 'anchor'; barrierLines = anchors.barriers || []; fenceLines = anchors.fences || []; }
  else if (dwgLines((n) => WALL_LAYER.test(n) || FENCE_LAYER.test(n)).length) { edgeSrc = 'drawing'; barrierLines = dwgLines((n) => WALL_LAYER.test(n)); fenceLines = dwgLines((n) => !WALL_LAYER.test(n) && FENCE_LAYER.test(n)).map((pts) => ({ pts })); }
  else if (rim.length) {   // 경계 조각을 같은 종류끼리 이음 (고리 처음·끝도). 5m 안 되는 방음벽은 울타리로
    edgeSrc = rimRoad ? 'map' : 'boundary';
    const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
    for (const r of rim) { const last = edgeRuns[edgeRuns.length - 1]; if (last && last.kind === r.kind && same(last.items[last.items.length - 1].p1, r.p0)) last.items.push(r); else edgeRuns.push({ kind: r.kind, items: [r] }); }
    if (edgeRuns.length > 1 && edgeRuns[0].kind === edgeRuns[edgeRuns.length - 1].kind) { const z = edgeRuns.pop(); if (same(z.items[z.items.length - 1].p1, edgeRuns[0].items[0].p0)) edgeRuns[0].items = [...z.items, ...edgeRuns[0].items]; else edgeRuns.push(z); }
    const lineOf = (items, off) => { const out = []; items.forEach((r, q) => { if (q === 0 || r.k !== items[q - 1].k) out.push([r.p0[0] + r.n[0] * off, r.p0[1] + r.n[1] * off]); }); const z = items[items.length - 1]; out.push([z.p1[0] + z.n[0] * off, z.p1[1] + z.n[1] * off]); return out; };
    for (const run of edgeRuns) {
      run.len = run.items.reduce((t, r) => t + Math.hypot(r.p1[0] - r.p0[0], r.p1[1] - r.p0[1]), 0);
      if (run.kind === 'barrier' && run.len < 5) run.kind = 'fence';
      run.road = (run.items.find((r) => r.face) || { face: null }).face?.road ?? null;
      if (run.kind === 'barrier') barrierLines.push(lineOf(run.items, 0.6)); else fenceLines.push({ pts: lineOf(run.items, 0) });
    }
  }
  // 방음벽: 선을 따라 10m 모듈. 비울 자리가 선 위(4m 안)에 있으면 그 폭만큼 비우고 남은 구간을 모듈로 채움
  for (const line of barrierLines) {
    for (let q = 0; q + 1 < line.length; q++) {
      const a = line[q], b = line[q + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, rot = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      const cuts = openings.map(([x, y, hw]) => { const t = (x - a[0]) * ux + (y - a[1]) * uy, d = Math.abs((x - a[0]) * uy - (y - a[1]) * ux); return d < 4 && t > -hw && t < L + hw ? [Math.max(0, t - hw), Math.min(L, t + hw)] : null; }).filter(Boolean).sort((p, r) => p[0] - r[0]);
      let t0 = 0; const spans = [];
      for (const [c0, c1] of cuts) { if (c0 > t0 + 1) spans.push([t0, c0]); t0 = Math.max(t0, c1); }
      if (L > t0 + 1) spans.push([t0, L]);
      for (const [s0, s1] of spans) { const n = Math.max(1, Math.round((s1 - s0) / 10)), ml = (s1 - s0) / n;
        for (let m = 0; m < n; m++) { const t = s0 + (m + 0.5) * ml; props.push({ type: 'barrier', x: a[0] + ux * t, y: a[1] + uy * t, rot, scale: ml / 10, rule: edgeSrc }); } }
    }
  }

  // 규칙 8: 도로변 가로수(앵커 streets: 선을 따라 바깥 off m, gap m 간격)와 울타리. 문주·보행 문주·출입구 앞은 비움
  const gaps = [...(anchors.objects || []).filter((o) => /gate|pedgate|guard|parking|parkwall/.test(o.type)).map((o) => [o.x, o.y, 0]), ...openings.map(([x, y, hw]) => [x, y, hw])];
  const keepClear = (x, y, r = 5) => gaps.some(([gx, gy, gr]) => Math.hypot(gx - x, gy - y) < Math.max(r, gr)) || props.some((q) => q.type === 'crosswalk' && Math.hypot(q.x - x, q.y - y) < (q.w || 4) / 2 + 2);
  for (const st of anchors.streets || []) {
    const pts = st.pts || [], gap = st.gap || LAW.streetTreeGap.v, off = st.off ?? 4; let carry = gap / 2;
    for (let q = 0; q + 1 < pts.length; q++) {
      const a = pts[q], b = pts[q + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue; const o = outward(a, b);
      let last = null;   // carry: 이 변에서 첫 나무까지 거리 (앞 변에서 이어 받음)
      for (let t = carry; t <= L; t += gap) { const x = a[0] + (b[0] - a[0]) * t / L + o[0] * off, y = a[1] + (b[1] - a[1]) * t / L + o[1] * off; if (!keepClear(x, y)) { const so = { type: 'streettree', x, y, label: st.tree || '이팝나무', h: st.h || 5, r: st.r || 1.6, rule: 'street' }, poly = circPoly(x, y, FOOT_R.streettree); if (!hitAny(poly)) { props.push(so); addFoot(so, poly); } } last = t; }
      carry = last === null ? carry - L : gap - (L - last);
    }
  }
  for (const fc of fenceLines) {
    const pts = fc.pts || [], off = fc.off ?? 0.3;
    for (let q = 0; q + 1 < pts.length; q++) {
      const a = pts[q], b = pts[q + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) continue; const o = (edgeSrc === 'map' || edgeSrc === 'boundary' ? outwardE : outward)(a, b), n = Math.max(1, Math.round(L / 2.5));
      for (let k = 0; k < n; k++) {   // 2.5m 안팎 토막: 토막마다 한 기둥 간격 (문주 앞은 비움)
        const t0 = k / n, t1 = (k + 1) / n, p0 = [a[0] + (b[0] - a[0]) * t0 + o[0] * off, a[1] + (b[1] - a[1]) * t0 + o[1] * off], p1 = [a[0] + (b[0] - a[0]) * t1 + o[0] * off, a[1] + (b[1] - a[1]) * t1 + o[1] * off];
        if (keepClear((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 4)) continue;
        props.push({ type: 'fence', x: p0[0], y: p0[1], x1: p1[0], y1: p1[1], h: fc.h || 1.2, rule: edgeSrc === 'anchor' ? 'fence' : edgeSrc });
      }
    }
  }
  // 규칙 5b: 보안등. 포장면과 맞닿은 녹지 가장자리(0.75m 안쪽)에 20m 간격, 건물에서 3m 이상
  if (planted && !(model.objects || []).some((o) => o.type === 'lamp' && !o.deleted)) {
    const GAP = opts.lampGap || 20, B = GAP, bucket = new Map(), key = (x, y) => `${Math.floor(x / B)},${Math.floor(y / B)}`;
    const near = (x, y) => { const bx = Math.floor(x / B), by = Math.floor(y / B); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const p of bucket.get(`${bx + dx},${by + dy}`) || []) if (Math.hypot(p[0] - x, p[1] - y) < GAP) return true; return false; };
    for (let j = 2; j < ny - 2; j++) for (let i = 2; i < nx - 2; i++) {
      const id = j * nx + i; if (cls[id] !== K.PLANTING) continue;
      // 두 칸 건너에 포장면이 있고(가장자리에서 한 칸 안쪽), 바로 옆은 아직 녹지
      const side = [[2, 0], [-2, 0], [0, 2], [0, -2]].find(([di, dj]) => walk(cls[(j + dj) * nx + i + di]) && cls[(j + dj / 2) * nx + i + di / 2] === K.PLANTING);
      if (!side) continue;
      const x = cx(i), y = cy(j);
      let bldg = false; for (let dj = -6; dj <= 6 && !bldg; dj += 2) for (let di = -6; di <= 6; di += 2) if (inGrid(i + di, j + dj) && cls[(j + dj) * nx + i + di] === K.BUILDING) { bldg = true; break; }
      if (bldg || near(x, y)) continue;
      const lp = { type: 'lamp', x, y, rule: 'path-edge' }, lpoly = footprint(lp); if (hitAny(lpoly)) continue;   // 수목 줄기·시설과 겹치면 다음 칸
      const k2 = key(x, y); if (!bucket.has(k2)) bucket.set(k2, []); bucket.get(k2).push([x, y]);
      props.push({ type: 'lamp', x, y, rot: Math.atan2(-side[1], side[0]) * 180 / Math.PI, rule: 'path-edge' }); addFoot(lp, lpoly);
    }
  }

  // 법령 점검 (구획 기준). ok: true 충족, false 미달, null 해당 없음·판단 불가
  if (routeCells && routeCells.length) {
    const wide = routeCells.filter((c) => clear[c] >= LAW.roadWidth.v / 2).length;
    checks.push({ id: 'road-width', label: LAW.roadWidth.label, ok: wide / routeCells.length >= 0.9, value: `차도 경로의 ${Math.round(wide / routeCells.length * 100)}%가 폭 7m 이상`, basis: LAW.roadWidth.basis });
  }
  const lampN = props.filter((q) => q.type === 'lamp').length + (model.objects || []).filter((o) => o.type === 'lamp' && !o.deleted).length;
  if (planted) checks.push({ id: 'lamp-gap', label: LAW.lampGap.label, ok: lampN > 0, value: `보안등 ${lampN}개 (규칙 배치 간격 ${opts.lampGap || 20}m ≤ ${LAW.lampGap.v}m)`, basis: LAW.lampGap.basis });
  const plays = (model.objects || []).filter((o) => o.type === 'play' && !o.deleted);
  if (plays.length && planted) {
    let bad = 0;
    for (const o of plays) {
      const R = Math.min(o.w || 2, o.d || 2) / 2 + LAW.playSetback.v, r = Math.ceil(R / cell), ci = ix(o.x), cj = iy(o.y); let hit = false;
      for (let dj = -r; dj <= r && !hit; dj++) for (let di = -r; di <= r; di++) { const i = ci + di, j = cj + dj; if (!inGrid(i, j)) continue; const c = cls[j * nx + i]; if ((c === K.ROAD || c === K.STALL) && Math.hypot(di, dj) * cell <= R) { hit = true; break; } }
      if (hit) bad += 1;
    }
    checks.push({ id: 'play-setback', label: LAW.playSetback.label, ok: bad === 0, value: bad ? `차도·주차장에서 3m 안에 있는 놀이시설 ${bad}개` : `놀이시설 ${plays.length}개 모두 3m 이상`, basis: LAW.playSetback.basis });
  }
  if (stalls.length) {
    const w = Math.min(...stalls.map((q) => q.w || 0));
    checks.push({ id: 'stall-size', label: LAW.stall.label, ok: w >= LAW.stall.v[0] - 0.01 ? true : null, value: `주차면 ${stalls.length}칸, 너비 ${w}m`, basis: LAW.stall.basis, note: w < LAW.stall.v[0] ? '2019년 3월 전 기준(2.3m)으로 그려진 도면' : null });
  }
  const fz = props.filter((q) => q.type === 'firezone').length + haveFire, nbig = bigs.length;
  if (planted && nbig) checks.push({ id: 'fire-zone', label: LAW.fireZone.label, ok: haveFire ? fz >= nbig : fireCovered >= nbig, value: `동 ${nbig}곳 / 전용구역 ${fz}곳${haveFire ? '' : ` (규칙 배치${fireShared ? `, ${fireShared}개 동은 이웃 동과 공유` : ''})`}`, basis: LAW.fireZone.basis });

  for (const c of cleared) conflicts.push({ sev: '주의', kind: c.stair ? '계단 확보' : '동선 확보', a: c.id, b: null,
    msg: `${c.id ? `${c.id} ` : ''}${c.label}: ${c.reason} · 정리 제안`, x: c.x, y: c.y, r: 1, cause: 'anchor', clearance: true });

  const area = {}; for (let id = 0; id < N; id++) if (cls[id]) area[cls[id]] = (area[cls[id]] || 0) + cell * cell;
  const line = (cells) => cells.filter((_, q) => q % 4 === 0 || q === cells.length - 1).map((u) => [cx(u % nx), cy((u - (u % nx)) / nx)]);
  return {
    grid: { x0, y0, nx, ny, cell }, cls, planted, stalls, entrances, issues, props, checks, foot, conflicts, cleared, stairs, blankGreen,
    roadPass: (anchors.passages || []).filter((pg) => pg.road && (pg.pts || pg).length >= 3).map((pg) => ({ poly: pg.pts || pg, label: pg.label || '' })),
    fire: { placed: props.filter((q) => q.type === 'firezone').length, covered: fireCovered, buildings: bigs.length, shared: fireShared, drawn: haveFire },   // 소방구역 배치 결과 (법령 표가 씀)
    edge: { src: edgeSrc, runs: edgeRuns.map((r) => ({ kind: r.kind, len: Math.round(r.len * 10) / 10, road: r.road })),
      sides: Object.values(rim.reduce((o, r) => { const s = (o[r.k] ||= { k: r.k, a: r.p0.map((v) => Math.round(v)), len: 0, roads: {} }); s.len += Math.hypot(r.p1[0] - r.p0[0], r.p1[1] - r.p0[1]); if (r.face) s.roads[r.face.road] = Math.min(s.roads[r.face.road] ?? Infinity, Math.round(r.face.gap * 10) / 10); return o; }, {})).map((s) => ({ ...s, len: Math.round(s.len) })) },   // 경계 변마다 닿은 도로와 틈(m)   // 경계 처리: 자료 출처(anchor·drawing·map·boundary)와 구간
    routes: routes.map(line),   // 차도 중심선 (도면 좌표 m)
    area: Object.fromEntries(Object.entries(area).map(([k, v]) => [KIND_LABEL[k] || k, Math.round(v)])),
    roadNet: opts.roadNet || null, net,
    netAt: (x, y) => { const i = ix(x), j = iy(y); return inGrid(i, j) ? net[j * nx + i] : 0; },   // 도로망이 덮은 곳 (1 차도, 2 보도)
    // 격자 판으로 그릴 칸 (도로망 칸은 빼고: roads.js 면으로 그림)
    mask: (kind, onlyForced = false) => { const m = new Uint8Array(N); for (let id = 0; id < N; id++) if (cls[id] === kind && !net[id] && (!onlyForced || forced[id])) m[id] = 1; return m; },
  };
}
