// 보행 네트워크: 구획 격자(zones.js) + 단지 밖 도로 보도·횡단보도(roads.js) → 걸을 수 있는 칸 그래프
//
// 도달거리·좌석 간격·우회율·무장애 동선 같은 기능 규칙이 모두 이 위에서 계산된다 (조사 보고서 "착수 순서" 1번).
// - 칸: 구획 격자와 같은 크기(기본 0.5m)·같은 원점. 단지 밖으로 margin m 더 넓혀 둘레 보도까지 넣음
// - 칸 종류 C: 포장면, 단지 차도(같이 걸음), 주차면, 단지 밖 보도, 횡단보도, 대지 밖 띠. 건물·녹지·식재 섬·공공 차도는 못 지나감
// - 울타리·방음벽(zones props)은 선을 따라 막음 → 문주·출입구 틈으로만 드나듦
// - 이동: 16방향(가로세로·대각·나이트) 한 칸 그래프. 지나가는 칸이 모두 걸을 수 있어야 함(모서리 자르기 없음). 직선과의 길이 오차 3% 안팎
// - 무장애(bf): 폭 1.2m 이상·계단 제외·땅 기울기 1/18 이하. 1/12 완화 후보는 별도로 계산.
// 난수 없음: 같은 입력이면 같은 결과. 법령·기준값은 WALK에 두고 tests/walknet_check.mjs로 고정

// 구획 칸 종류 (zones.js K와 같음: tests/walknet_check.mjs가 확인). 테스트가 모듈을 data: URL로 불러 상대 경로 import를 쓰지 않음
export const ZK = { OUT: 0, HARD: 1, BUILDING: 2, PLANTING: 3, STALL: 4, ROAD: 5, VERGE: 6, BED: 7 };
const K = ZK;

// 기준값. ok: 원문으로 확인함, assumed: 근거 없는 설계 기본값 (조사 보고서 "단지 외부공간 실무 지침과 주민 선호" 설정표)
export const WALK = {
  bfWidth: { v: 1.2, unit: 'm', label: '무장애 접근로 유효폭', basis: '장애인·노인·임산부 등의 편의증진 보장에 관한 법률 시행규칙 별표 1 (2023.12.11)', ok: true },
  bfSlope: { v: 1 / 18, label: '무장애 접근로 기울기 원칙', basis: '편의증진법 시행규칙 별표 1', ok: true },
  bfSlopeRelaxed: { v: 1 / 12, label: '지형상 곤란할 때 적용할 수 있는 접근로 기울기', basis: '편의증진법 시행규칙 별표 1', ok: true },
  prd: { v: [1.2, 1.5, 1.6], label: '보행 경로 직접성(경로거리 ÷ 직선거리): 1.2~1.5 권장, 1.6 넘으면 우회적', basis: 'Dill 2003 (연구 지표, 법적 기준 아님)', ok: true },
  detour: { v: [70, 100], unit: 'm', label: '단지 때문에 늘어난 둘레 보행 우회거리: 70m 넘으면 공공보행통로 검토, 100m 넘으면 설치', basis: '장재일, 공공보행통로 계획기준 (초록만 확인)', ok: false },
  doorSnap: { v: 6, unit: 'm', label: '공동현관 앞 보행로를 찾는 거리 (넘으면 현관 앞에 길이 없음)', basis: '설계 기본값', ok: false, assumed: true },
  cost: { v: { road: 1.15, stall: 1.3, verge: 1.2 }, label: '걸음 비용 배율: 단지 차도·주차면·대지 밖 띠 (포장면·보도 1)', basis: '설계 기본값', ok: false, assumed: true },
};

// 칸 종류
export const C = { NO: 0, PAVE: 1, ROAD: 2, STALL: 3, WALK: 4, CROSS: 5, VERGE: 6 };
export const C_LABEL = { 1: '포장면', 2: '단지 차도', 3: '주차면', 4: '단지 밖 보도', 5: '횡단보도', 6: '대지 밖 띠' };
const PUBLIC = (c) => c === C.WALK || c === C.CROSS;

// 16방향 이동: [dx, dy, 지나가는 칸들]
const MOVES = (() => {
  const out = [];
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) out.push([dx, dy, []]);
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) out.push([dx, dy, [[dx, 0], [0, dy]]]);
  for (const [dx, dy] of [[2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]]) {
    const sx = Math.sign(dx), sy = Math.sign(dy);
    out.push([dx, dy, Math.abs(dx) === 2 ? [[sx, 0], [sx, sy]] : [[0, sy], [sx, sy]]]);
  }
  return out;
})();

// 최소 힙 (값 중복 허용, 꺼낼 때 낡은 값은 버림)
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], key = k[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c += 1; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    this.top = key; return top;
  }
}

const ptIn = ([x, y], pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
const hull = (pts) => {   // 단조 사슬 볼록 껍질
  const P = pts.map((p) => [p[0], p[1]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.slice().reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
};

// 공동현관을 추정할 아파트 동: 바닥 60㎡ 이상(경비실 같은 작은 건물 제외)이고 상가·관리동·경로당·경비실이 아님 (도면 동 이름이나 외곽선 안 글자로, zones.js annexKind와 같은 단서)
function isDong(a, texts = isDong.texts || []) {
  let ar = 0; for (let i = 0, j = a.pts.length - 1; i < a.pts.length; j = i++) ar += a.pts[j][0] * a.pts[i][1] - a.pts[i][0] * a.pts[j][1];
  if (Math.abs(ar) / 2 < 60) return false;
  const nm = a.name || texts.filter((q) => !q.leader && q.s && ptIn([q.x, q.y], a.pts)).map((q) => q.s).join(' ');
  return !/상가|점포|근린|판매|관리|경로|노인|주민|경비|커뮤니티|티하우스|카페/.test(nm);
}
// 아파트 동 평면 틀 (zones.js aptFrame과 같은 규칙, 그쪽이 있으면 opts.frame으로 받아 씀): 긴 두 면 중 더 평평한 쪽이 앞면,
// 계단실은 뒷면으로 튀어나옴. 계단실(뒤로 튀어나온 면 묶음)이 안 보이면 26m마다 하나로 봄
export function frameOf(pts0) {
  let pts = pts0.filter((p, i, arr) => { const q = arr[(i + 1) % arr.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05; });
  pts = pts.filter((p, i, arr) => { const a0 = arr[(i + arr.length - 1) % arr.length], b0 = arr[(i + 1) % arr.length]; return Math.abs((p[0] - a0[0]) * (b0[1] - p[1]) - (p[1] - a0[1]) * (b0[0] - p[0])) > 0.02; });
  if (pts.length < 3) return null;
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), bb = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const longX = bb.x1 - bb.x0 >= bb.y1 - bb.y0, ax = longX ? 0 : 1, cr = 1 - ax, lo = cr ? bb.y0 : bb.x0, hi = cr ? bb.y1 : bb.x1, s0 = ax ? bb.y0 : bb.x0, s1 = ax ? bb.y1 : bb.x1;
  const E = pts.map((A, i) => { const B = pts[(i + 1) % pts.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L]; return { A, B, L, par: Math.abs(d[ax]) > Math.abs(d[cr]), c: (A[cr] + B[cr]) / 2 }; });
  let fLo = 0, fHi = 0; for (const e of E) if (e.par) { if (Math.abs(e.c - lo) < 0.9) fLo += e.L; if (Math.abs(e.c - hi) < 0.9) fHi += e.L; }
  const frontC = fLo >= fHi ? lo : hi, backC = fLo >= fHi ? hi : lo, dF = Math.sign(frontC - backC);
  const isCore = (e) => e.par && Math.abs(e.c - backC) < 1.6 && e.L >= 3 && e.L < (s1 - s0) * 0.6;
  const iv = E.filter(isCore).map((e) => [Math.min(e.A[ax], e.B[ax]), Math.max(e.A[ax], e.B[ax])]).sort((p, q) => p[0] - q[0]), cores = [];
  for (const v of iv) { const l = cores[cores.length - 1]; if (l && v[0] - l[1] < 6) l[1] = Math.max(l[1], v[1]); else cores.push([...v]); }
  if (!cores.length) { const n = Math.max(1, Math.round((s1 - s0) / 26)); for (let k = 0; k < n; k++) { const m = s0 + ((s1 - s0) * (k + 0.5)) / n; cores.push([m - 3.6, m + 3.6]); } }
  return { longX, backC, frontC, dF, cores };
}
// 공동현관 자리: 계단실마다 가운데, 뒷면 바깥 1m (현관 캐노피 아래). 세대 수는 계단실마다 층당 2세대(추정)
export function doorsOf(a, floors = 15, frame = frameOf) {
  if (!a.pts || a.pts.length < 3) return [];
  const F = frame(a.pts); if (!F) return [];
  const dF = F.dF || 1, out = F.backC - dF * 1.0;
  return F.cores.map(([c0, c1]) => { const m = (c0 + c1) / 2; return { x: F.longX ? m : out, y: F.longX ? out : m, n: F.longX ? [0, -dF] : [-dF, 0], households: 2 * floors }; });
}

// zones: Zones.build 결과, model: 도면 모델, opts:
//   roadNet: Roads.build 결과(단지 밖 도로 보도·횡단보도), height(x, y): 해발 m (terrain.js at), margin: 둘레로 넓힐 거리 m(기본 30)
//   doors: [{x, y, households?}] 공동현관을 직접 줄 때, floors: 층수 기본값(동마다 a.floors 우선), kind: 'apt'(기본)만 공동현관 추정
//   slopeRef: 지형이 착공 전 수치지형이라 기울기는 참고 (무장애는 폭·계단 기준, metrics.bfSlope에 경사 반영 결과)
//   frame: 동 평면 틀 함수 (Zones.aptFrame, 없으면 frameOf). zones.stairs(현관 계단)가 있으면 그 자리는 무장애가 아님
export function build(zones, model, opts = {}) {
  const G = zones.grid, cell = G.cell, mc = Math.round((opts.margin ?? 30) / cell);
  const x0 = G.x0 - mc * cell, y0 = G.y0 - mc * cell, nx = G.nx + 2 * mc, ny = G.ny + 2 * mc, N = nx * ny;
  const ix = (x) => Math.floor((x - x0) / cell), iy = (y) => Math.floor((y - y0) / cell);
  const cx = (i) => x0 + (i + 0.5) * cell, cy = (j) => y0 + (j + 0.5) * cell;
  const idOf = (x, y) => { const i = ix(x), j = iy(y); return i >= 0 && j >= 0 && i < nx && j < ny ? j * nx + i : -1; };
  const xy = (id) => [cx(id % nx), cy((id / nx) | 0)];
  const W = new Uint8Array(N);
  const fill = (pts, test, A = W) => {   // 칸 중심 기준 주사선. test(id) 반환값이 0이 아니면 그 값으로
    if (!pts || pts.length < 3) return;
    let lo = Infinity, hi = -Infinity; for (const p of pts) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
    for (let j = Math.max(0, iy(lo)); j <= Math.min(ny - 1, iy(hi)); j++) {
      const y = cy(j), xs = [];
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) { const [xa, ya] = pts[a], [xb, yb] = pts[b]; if ((ya > y) !== (yb > y)) xs.push(xa + ((y - ya) * (xb - xa)) / (yb - ya)); }
      xs.sort((p, q) => p - q);
      for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil((xs[q] - x0) / cell - 0.5)); i <= Math.min(nx - 1, Math.floor((xs[q + 1] - x0) / cell - 0.5)); i++) { const id = j * nx + i, v = test(id); if (v >= 0) A[id] = v; }
    }
  };

  // 1. 단지 밖 도로 (roads.js 면): 공공 차도는 막고(횡단보도만 열림), 보도·연석은 걷고, 단지 차도(진입로)는 같이 걸음
  const RN = opts.roadNet || zones.roadNet || null, ROADC = 9;
  if (RN) {
    const cplx = new Set((RN.roads || []).filter((r) => r.spec && r.spec.cls === 'complex').map((r) => r.id));
    const cNode = new Set((RN.junctions || []).filter((jn) => jn.roads.every((q) => cplx.has(q.road))).map((jn) => jn.node));
    for (const p of RN.polys || []) {
      const car = p.kind === 'carriage' || p.kind === 'junction', mine = p.kind === 'junction' ? cNode.has(p.node) : cplx.has(p.road);
      if (car) fill(p.pts, () => (mine ? C.ROAD : ROADC));
      else if (p.kind === 'sidewalk' || p.kind === 'curb') fill(p.pts, (id) => (W[id] === ROADC ? -1 : C.WALK));
    }
    // 횡단보도: 차례로 놓인 줄무늬(가운데 사이 1.5m 안)를 한 묶음으로 → 볼록 껍질
    const groups = []; let last = null;
    for (const m of RN.marks || []) {
      if (m.kind !== 'crosswalk') continue;
      const c = m.pts.reduce((s, p) => [s[0] + p[0] / m.pts.length, s[1] + p[1] / m.pts.length], [0, 0]);
      if (last && last.road === m.road && Math.hypot(c[0] - last.c[0], c[1] - last.c[1]) < 1.5) { last.pts.push(...m.pts); last.c = c; }
      else { last = { road: m.road, c, pts: [...m.pts] }; groups.push(last); }
    }
    for (const g of groups) fill(hull(g.pts), (id) => (W[id] === ROADC || W[id] === C.WALK || W[id] === 0 ? C.CROSS : -1));
    for (let id = 0; id < N; id++) if (W[id] === ROADC) W[id] = 0;
  }
  // 2. 구획 격자: 대지 안은 구획 종류를 그대로, 대지 밖 띠는 도로가 없으면 걸을 수 있는 띠
  const inSite = new Uint8Array(N);
  for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) {
    const zid = j * G.nx + i, c = zones.cls[zid], id = (j + mc) * nx + (i + mc);
    if (c === K.OUT) continue;
    if (c === K.VERGE) { if (!W[id] && !(zones.net && zones.net[zid])) W[id] = C.VERGE; continue; }
    inSite[id] = 1;
    W[id] = c === K.HARD ? C.PAVE : c === K.ROAD ? C.ROAD : c === K.STALL ? C.STALL : C.NO;
  }
  // 3. 울타리·방음벽: 선 위 칸을 막음 (선이 지나는 칸을 촘촘히 표본). 양 끝을 0.7m씩 늘려 이음매를 메움
  //    (방음벽은 경계 바깥 0.6m, 울타리는 경계 위에 서서 모서리에 틈이 생김. 출입구 틈은 그만큼 좁아짐)
  const block = (a0, b0) => {
    const L0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1, ux = (b0[0] - a0[0]) / L0, uy = (b0[1] - a0[1]) / L0, a = [a0[0] - ux * 0.7, a0[1] - uy * 0.7], b = [b0[0] + ux * 0.7, b0[1] + uy * 0.7];
    const n = Math.max(1, Math.ceil((L0 + 1.4) / (cell / 3))); for (let k = 0; k <= n; k++) { const id = idOf(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n); if (id >= 0) W[id] = 0; }
  };
  let fenced = 0;
  for (const p of zones.props || []) {
    if (p.type === 'fence') { block([p.x, p.y], [p.x1, p.y1]); fenced += 1; }
    else if (p.type === 'barrier') { const h = 5 * (p.scale || 1), t = ((p.rot || 0) * Math.PI) / 180, u = [Math.cos(t), Math.sin(t)]; block([p.x - u[0] * h, p.y - u[1] * h], [p.x + u[0] * h, p.y + u[1] * h]); fenced += 1; }
  }

  // 4. 유효폭: 못 지나가는 칸 중심까지 거리(두 번 훑는 거리 변환) × 2 − 한 칸
  const dt = new Float32Array(N).fill(1e6);
  for (let id = 0; id < N; id++) if (!W[id]) dt[id] = 0;
  const D1 = cell, D2 = cell * Math.SQRT2;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = j * nx + i; let d = dt[id]; if (!d) continue;
    if (i > 0) d = Math.min(d, dt[id - 1] + D1); if (j > 0) { d = Math.min(d, dt[id - nx] + D1); if (i > 0) d = Math.min(d, dt[id - nx - 1] + D2); if (i < nx - 1) d = Math.min(d, dt[id - nx + 1] + D2); } dt[id] = d; }
  for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const id = j * nx + i; let d = dt[id]; if (!d) continue;
    if (i < nx - 1) d = Math.min(d, dt[id + 1] + D1); if (j < ny - 1) { d = Math.min(d, dt[id + nx] + D1); if (i < nx - 1) d = Math.min(d, dt[id + nx + 1] + D2); if (i > 0) d = Math.min(d, dt[id + nx - 1] + D2); } dt[id] = d; }
  const width = new Float32Array(N); for (let id = 0; id < N; id++) width[id] = W[id] ? Math.max(0, 2 * dt[id] - cell) : 0;
  // 5. 높이 (지형이 있으면 칸 중심마다)
  // 기울기: 칸마다 땅 기울기 크기(가로·세로 중앙차분). 비스듬히 걸어 경사를 줄이는 길은 옆 기울기가 커서 무장애가 아니므로 칸 기준으로 판정
  const H = typeof opts.height === 'function' ? new Float32Array(N) : null, slope = H ? new Float32Array(N) : null;
  if (H) {
    for (let id = 0; id < N; id++) if (W[id]) { const [x, y] = xy(id); H[id] = opts.height(x, y); }
    const hAt = (x, y) => opts.height(x, y);
    for (let id = 0; id < N; id++) if (W[id]) { const [x, y] = xy(id); slope[id] = Math.hypot(hAt(x + cell, y) - hAt(x - cell, y), hAt(x, y + cell) - hAt(x, y - cell)) / (2 * cell); }
  }

  // 현관 계단·단 (zones.stairs): 지형 단차를 계단으로 내려가는 자리라 무장애 경로가 지나가지 못함 (경사로가 따로 없으면)
  const steps = new Uint8Array(N), stairs = zones.stairs || [];
  for (const st of stairs) if (st.poly && !st.est) fill(st.poly, () => 1, steps);   // est(지형 추정 단차) 계단은 무장애를 막지 않고 현관별로 '현장 확인'으로 알림
  // 지형 추정 계단 자리와 둘레 EST_PAD m: 계단을 만든 같은 수치지형 오차가 현관 앞 경사로도 나타나므로 기울기 판정에서 뺌
  const EST_PAD = 3, estZone = new Uint8Array(N);
  for (const st of stairs) if (st.poly && st.est) {
    const xs = st.poly.map((q) => q[0]), ys = st.poly.map((q) => q[1]), x0p = Math.min(...xs) - EST_PAD, x1p = Math.max(...xs) + EST_PAD, y0p = Math.min(...ys) - EST_PAD, y1p = Math.max(...ys) + EST_PAD;
    fill([[x0p, y0p], [x1p, y0p], [x1p, y1p], [x0p, y1p]], () => 1, estZone);
  }

  const MULT = [0, 1, WALK.cost.v.road, WALK.cost.v.stall, 1, 1, WALK.cost.v.verge];
  const bfW = WALK.bfWidth.v - 1e-6;
  // 이동마다 칸 번호 차이·거리·지나가는 칸 번호 차이 (안쪽 반복에서 배열·함수 호출을 줄임)
  const MV = MOVES.map(([dx, dy, via]) => ({ dx, dy, off: dy * nx + dx, L: cell * Math.hypot(dx, dy), via: via.map(([a, b]) => b * nx + a) }));
  // 다익스트라. sources: 칸 번호 배열, o: { bf 무장애, pub 단지 밖 보도·횡단보도만, prev 경로 기록, target 칸 하나에 닿으면 멈춤, label 시작 칸 기록 }
  function run(sources, o = {}) {
    const bfS = (o.maxSlope ?? WALK.bfSlope.v) + 1e-8;   // Float32 경사 표본의 반올림 오차
    const okf = o.pub ? (c) => PUBLIC(W[c]) : o.bf ? (c) => W[c] && !steps[c] && width[c] >= bfW && (!slope || o.noSlope || slope[c] <= bfS || estZone[c]) : (c) => W[c] > 0;
    const ok = new Uint8Array(N); for (let c = 0; c < N; c++) if (okf(c)) ok[c] = 1;
    const cost = new Float64Array(N).fill(Infinity), len = new Float32Array(N).fill(Infinity), prev = o.prev ? new Int32Array(N).fill(-1) : null, lab = o.label ? new Int32Array(N).fill(-1) : null;
    const hp = new Heap();
    for (const s of sources) if (s >= 0 && ok[s] && cost[s] > 0) { cost[s] = 0; len[s] = 0; if (lab) lab[s] = s; hp.push(0, s); }
    while (hp.size) {
      const u = hp.pop(), cu = hp.top; if (cu > cost[u]) continue;
      if (u === o.target) break;
      const ui = u % nx, uj = (u - ui) / nx, mu = MULT[W[u]];
      for (let k = 0; k < MV.length; k++) {
        const m = MV[k], vi = ui + m.dx, vj = uj + m.dy; if (vi < 0 || vj < 0 || vi >= nx || vj >= ny) continue;
        const v = u + m.off; if (!ok[v]) continue;
        const via = m.via; if (via.length && (!ok[u + via[0]] || !ok[u + via[1]])) continue;
        const c2 = cu + m.L * (mu + MULT[W[v]]) / 2;
        if (c2 < cost[v]) { cost[v] = c2; len[v] = len[u] + m.L; if (prev) prev[v] = u; if (lab) lab[v] = lab[u]; hp.push(c2, v); }
      }
    }
    return { cost, len, prev, label: lab };
  }
  // 점에서 가장 가까운 걸을 수 있는 칸 (r m 안, 없으면 -1)
  const snap = (x, y, r = 2, test = (c) => W[c] > 0) => {
    const i0 = ix(x), j0 = iy(y), R = Math.ceil(r / cell); let best = -1, bd = Infinity;
    for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue; const id = j * nx + i; if (!test(id)) continue;
      const d = Math.hypot(cx(i) - x, cy(j) - y); if (d <= r && d < bd) { bd = d; best = id; }
    }
    return best;
  };

  // 6. 단지 밖 보행망에서 닿는 칸 (울타리 바깥): 대지 칸과 맞닿은 곳이 보행 출입구
  const reachOut = new Uint8Array(N), q = [];
  for (let id = 0; id < N; id++) if (PUBLIC(W[id])) { reachOut[id] = 1; q.push(id); }
  for (let h = 0; h < q.length; h++) { const u = q[h], ui = u % nx, uj = (u - ui) / nx; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + dx, vj = uj + dy; if (vi < 0 || vj < 0 || vi >= nx || vj >= ny) continue; const v = vj * nx + vi; if (!reachOut[v] && W[v] && !inSite[v]) { reachOut[v] = 1; q.push(v); } } }
  const contact = new Uint8Array(N);
  for (let id = 0; id < N; id++) if (inSite[id] && W[id]) { const i = id % nx, j = (id - i) / nx; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = i + dx, vj = j + dy; if (vi >= 0 && vj >= 0 && vi < nx && vj < ny && reachOut[vj * nx + vi]) { contact[id] = 1; break; } } }
  const gates = [], seen = new Uint8Array(N);
  for (let id = 0; id < N; id++) {
    if (!contact[id] || seen[id]) continue;
    const cells = [id]; seen[id] = 1;
    for (let h = 0; h < cells.length; h++) { const u = cells[h], ui = u % nx, uj = (u - ui) / nx; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const vi = ui + di, vj = uj + dj; if (vi < 0 || vj < 0 || vi >= nx || vj >= ny) continue; const v = vj * nx + vi; if (contact[v] && !seen[v]) { seen[v] = 1; cells.push(v); } } }
    let sx = 0, sy = 0; for (const c of cells) { const [x, y] = xy(c); sx += x; sy += y; }
    const mx = sx / cells.length, my = sy / cells.length; let best = cells[0], bd = Infinity; for (const c of cells) { const [x, y] = xy(c); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = c; } }
    let ext = 0; for (const c of cells) { const [x, y] = xy(c); ext = Math.max(ext, Math.hypot(x - mx, y - my)); }
    const [gx, gy] = xy(best), car = (zones.entrances || []).some((e) => e.edge && Math.hypot(e.edge.at[0] - gx, e.edge.at[1] - gy) < Math.max(8, ext + 2));
    gates.push({ id: gates.length, x: gx, y: gy, cell: best, cells, width: Math.round((2 * ext + cell) * 10) / 10, kind: car ? 'car' : 'ped' });
  }

  // 7. 공동현관
  const issues = [];
  let doors = [];
  if (opts.doors) doors = opts.doors.map((d) => ({ x: d.x, y: d.y, households: d.households ?? null, b: d.b ?? null }));
  else if ((opts.kind || 'apt') === 'apt') (isDong.texts = model.texts || [], model.areas).forEach((a, b) => { if (a.cls === 'building' && isDong(a)) for (const d of doorsOf(a, a.floors || opts.floors || 15, opts.frame || frameOf)) doors.push({ ...d, b }); });
  doors = doors.map((d, k) => ({ id: k, ...d, cell: snap(d.x, d.y, WALK.doorSnap.v, (c) => inSite[c] && W[c] > 0) }));
  // 문 앞 현관 계단: 같은 동 계단실 가운데(m)·뒷면(backC)이 문과 3m 안
  for (const d of doors) {
    const st = stairs.find((q) => Math.hypot((q.longX ? q.m : q.backC) - d.x, (q.longX ? q.backC : q.m) - d.y) < 3);
    if (st) d.step = { drop: Math.round(st.drop * 100) / 100, steps: (st.steps || []).length, ramp: Math.round((st.drop / WALK.bfSlopeRelaxed.v) * 10) / 10, ...(st.est ? { est: true } : {}) };
  }
  for (const d of doors) if (d.cell < 0) issues.push({ rule: 'door-no-path', door: d.id, x: d.x, y: d.y, msg: `공동현관 앞 ${WALK.doorSnap.v}m 안에 보행로가 없음 (녹지·차도만)` });

  // 8. 지표: 단지 밖 보행망까지 거리(일반·무장애), 공동현관 → 가장 가까운 보행 출입구 우회율
  const pubSrc = []; for (let id = 0; id < N; id++) if (PUBLIC(W[id])) pubSrc.push(id);
  // opts.slopeRef: 지형이 시공 높이가 아니라 착공 전 수치지형이면 기울기는 참고 → 무장애는 폭·계단 기준, 경사 반영 결과(1/18)는 bfSlope로 따로
  const out = run(pubSrc, { prev: opts.paths }), outBf = run(pubSrc, { bf: true, prev: opts.paths, noSlope: !!opts.slopeRef });
  const outBfS = opts.slopeRef && slope ? run(pubSrc, { bf: true }) : null;
  const needsRelaxed = slope && !opts.slopeRef && doors.some((d) => Number.isFinite(out.len[d.cell]) && !Number.isFinite(outBf.len[d.cell]));
  const relaxed = needsRelaxed ? run(pubSrc, { bf: true, maxSlope: WALK.bfSlopeRelaxed.v }) : null;
  function streetPath(cell, field) {
    if (!Number.isFinite(field.len[cell])) return [];
    const points = [];
    for (let id = cell; id >= 0; id = field.prev[id]) points.push(xy(id));
    return points;
  }
  // 거리 필드는 한 출입구씩 쓰고 버린다. 현관마다 가장 싼 도착 칸만 있으면 된다.
  const bestGate = new Map();
  for (const gate of gates) {
    const field = run(gate.cells, { label: true });
    for (const door of doors) {
      if (door.cell < 0) continue;
      const cost = field.cost[door.cell], previous = bestGate.get(door);
      if (Number.isFinite(cost) && (!previous || cost < previous.cost)) {
        bestGate.set(door, { gate: gate.id, cell: field.label[door.cell], len: field.len[door.cell], cost });
      }
    }
  }
  const [p0, p1, p2] = WALK.prd.v;
  for (const d of doors) {
    if (d.cell < 0) { d.reach = false; d.bf = false; continue; }
    d.toStreet = out.len[d.cell]; d.reach = Number.isFinite(d.toStreet); d.bf = Number.isFinite(outBf.len[d.cell]);
    if (outBfS) d.bfSlope = Number.isFinite(outBfS.len[d.cell]);
    d.bfRelaxed = !d.bf && Number.isFinite(relaxed?.len[d.cell]);
    if (d.reach) d.toStreet = Math.round(d.toStreet * 10) / 10;
    if (opts.paths) {
      d.path = streetPath(d.cell, out);
      d.bfPath = streetPath(d.cell, outBf);
      d.bfDistance = d.bf ? Math.round(outBf.len[d.cell] * 10) / 10 : null;
    }
    const best = bestGate.get(d);
    if (best) {
      d.gate = best.gate; d.gateAt = xy(best.cell); d.toGate = Math.round(best.len * 10) / 10;
      const [x, y] = xy(d.cell), line = Math.hypot(d.gateAt[0] - x, d.gateAt[1] - y);
      d.prd = line > 10 ? Math.round(best.len / line * 100) / 100 : null;
    }
    if (d.step && d.step.est) issues.push({ rule: 'door-steps-est', door: d.id, x: d.x, y: d.y, drop: d.step.drop, msg: `공동현관 앞 지형 추정 단차 ${d.step.drop}m: 수치지형으로 추정한 높이차라 무장애 판정에서 뺌 (현장 확인)` });
    if (!d.reach && d.cell >= 0) issues.push({ rule: 'door-closed', door: d.id, x: d.x, y: d.y, msg: '공동현관에서 단지 밖 보도까지 걸어 나갈 길이 없음 (울타리·녹지로 막힘)' });
    else if (d.bfRelaxed) issues.push({ rule: 'door-bf-relaxed', door: d.id, x: d.x, y: d.y, msg: '1/12 완화 조건에서만 경로가 이어집니다. 지형상 1/18 이하로 설치하기 곤란한 경우에 적용할 수 있습니다.' });
    else if (!d.bf && d.step && !d.step.est) issues.push({ rule: 'door-steps', door: d.id, x: d.x, y: d.y, drop: d.step.drop, ramp: d.step.ramp, msg: `공동현관 앞 단차 ${d.step.drop}m${d.step.steps ? ` (계단 ${d.step.steps}단)` : ' (턱)'}. 참고 수평거리 약 ${d.step.ramp}m (기울기 1/12 가정).` });
    else if (!d.bf) issues.push({ rule: 'door-not-bf', door: d.id, x: d.x, y: d.y, msg: `단지 밖 보도까지 연결되는 경로가 없습니다 (유효폭 ${WALK.bfWidth.v}m 이상 · 계단 제외${slope && !opts.slopeRef ? ' · 기울기 1/18 이하' : ''}).` });
    if (d.prd && d.prd > p2) issues.push({ rule: 'door-detour', door: d.id, x: d.x, y: d.y, prd: d.prd, msg: `공동현관 → 보행 출입구 우회율 ${d.prd} (${p2} 넘으면 우회적, 권장 ${p0}~${p1})` });
  }
  const reached = doors.filter((d) => d.reach), prds = doors.map((d) => d.prd).filter((v) => v);
  const metrics = {
    publicCells: pubSrc.length, doors: doors.length, reached: reached.length, bf: doors.filter((d) => d.bf).length,
    bfRelaxed: doors.filter((d) => d.bfRelaxed).length,
    prdMean: prds.length ? Math.round((prds.reduce((s, v) => s + v, 0) / prds.length) * 100) / 100 : null, prdMax: prds.length ? Math.max(...prds) : null,
    toStreetMax: reached.length ? Math.max(...reached.map((d) => d.toStreet)) : null, gates: gates.length, fenced, stepped: doors.filter((d) => d.step).length,
    ...(outBfS ? { bfSlope: doors.filter((d) => d.bfSlope).length, slopeRef: true } : {}),
  };
  const checks = [
    { id: 'walk-door', label: '공동현관에서 단지 밖 보도까지 보행로', ok: doors.length > 0 && reached.length === doors.length, value: `${reached.length}/${doors.length}곳`, basis: '보행 네트워크' },
    { id: 'walk-bf', label: `접근로 경로 검토 (유효폭 ${WALK.bfWidth.v}m 이상${!slope ? '·경사 미확인' : opts.slopeRef ? '·경사는 착공 전 지형이라 참고' : '·기울기 1/18 이하'})`,
      ok: doors.length === 0 || metrics.bf < doors.length ? false : slope ? true : null,
      value: `${metrics.bf}/${doors.length}곳${metrics.bfRelaxed ? ` · 1/12 완화 후보 ${metrics.bfRelaxed}곳` : ''}${outBfS ? ` (수치지형 경사 1/18 반영 시 ${metrics.bfSlope}곳)` : ''}`, basis: WALK.bfWidth.basis },
    { id: 'walk-prd', label: '공동현관 → 보행 출입구 우회율', ok: metrics.prdMax == null || metrics.prdMax <= p2, value: metrics.prdMean == null ? '—' : `평균 ${metrics.prdMean} · 최대 ${metrics.prdMax}`, basis: WALK.prd.basis },
  ];

  // 두 점 사이 경로 (도면 좌표 꺾은선). 못 가면 null
  function route(a, b, o = {}) {
    const s = snap(a[0], a[1], o.r ?? 3), t = snap(b[0], b[1], o.r ?? 3); if (s < 0 || t < 0) return null;
    const r = run([s], { ...o, prev: true, target: t }); if (!Number.isFinite(r.cost[t])) return null;
    const pts = []; for (let u = t; u >= 0; u = r.prev[u]) pts.push(xy(u));
    return { pts: pts.reverse(), len: Math.round(r.len[t] * 100) / 100, cost: r.cost[t] };
  }
  // 거리 필드: 점들에서 모든 칸까지 (o.bf 무장애, o.pub 단지 밖만)
  const field = (points, o = {}) => run(points.map(([x, y]) => snap(x, y, o.r ?? 3)), o);

  // 단지 둘레 우회거리 Δd: 대지 경계를 따라 spacing m마다 바깥 보도 점을 잡고, 직선이 대지를 가로지르는 짝마다
  // 단지 밖 보도·횡단보도로만 걸은 거리 − 직선거리. open: 단지 안 길로 지나가게 하면 얼마인지(공공보행통로 후보)
  function detour(o = {}) {
    const B = model.boundary && model.boundary.length >= 3 ? model.boundary : null; if (!B) return null;
    let per = 0; for (let k = 0; k < B.length; k++) { const a = B[k], b = B[(k + 1) % B.length]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    const sp = o.spacing ?? Math.max(30, per / 16), pts = [];
    let acc = 0, next = sp / 2;
    for (let k = 0; k < B.length; k++) {
      const a = B[k], b = B[(k + 1) % B.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (next <= acc + L) { const t = (next - acc) / L, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], c = snap(p[0], p[1], o.reach ?? 25, (id) => PUBLIC(W[id])); if (c >= 0 && !pts.some((q) => q.cell === c)) pts.push({ cell: c, at: xy(c) }); next += sp; }
      acc += L;
    }
    // 출발점마다 경계 표본점까지의 거리만 보관한다.
    const distances = (p, opts) => {
      const { len } = run([p.cell], opts);
      return pts.map((dest) => len[dest.cell]);
    };
    const pairs = [], runs = pts.map((p) => distances(p, { pub: true })), opens = o.open ? pts.map((p) => distances(p)) : null;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const A = pts[i].at, Bp = pts[j].at, line = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]);
      if (line < 40) continue;
      let cross = 0; for (let k = 1; k < 10; k++) if (ptIn([A[0] + ((Bp[0] - A[0]) * k) / 10, A[1] + ((Bp[1] - A[1]) * k) / 10], B)) cross += 1;
      if (cross < 5) continue;   // 직선 절반 넘게 대지 위를 지나는 짝만
      const L = runs[i][j], Lo = opens ? opens[i][j] : null;
      pairs.push({ a: A, b: Bp, line: Math.round(line), net: Number.isFinite(L) ? Math.round(L) : null, delta: Number.isFinite(L) ? Math.round(L - line) : null, open: Lo != null && Number.isFinite(Lo) ? Math.round(Lo) : null });
    }
    const ok = pairs.filter((p) => p.delta != null), worst = ok.reduce((m, p) => (!m || p.delta > m.delta ? p : m), null);
    const [rv, inst] = WALK.detour.v;
    return { points: pts.map((p) => p.at), pairs, worst, level: !worst ? null : worst.delta >= inst ? 'install' : worst.delta >= rv ? 'review' : 'ok', unlinked: pairs.length - ok.length };
  }

  return {
    grid: { x0, y0, nx, ny, cell, margin: mc * cell }, walk: W, width, height: H, slope, inSite, steps,
    doors, gates, issues, checks, metrics,
    at: idOf, xy, field, route, detour,
  };
}
