// 리모델링 조경 계획 생성기: 기존 도면(동 배치 고정) → 현행 기준으로 다시 짠 외부공간 도면 데이터
//   법령·고시는 하드 제약(둘 수 없는 칸), 지침·연구 근거는 점수로. 난수는 hash(이름, 축) 결정론. 언어모델 없음
//   단계: ① 법정 골격 (동 둘레 식재대·주출입구 보행로, 지하주차장 출입구·진입 도로·방문자 주차, 소방차 진입로·전용구역)
//         ② 보행 뼈대 (진입축 = 줄기 차로, 동 앞 가로, 띠를 가로지르는 샛길, 외곽 순환 산책로)
//         ③ 프로그램 (중앙 광장, 주민공동시설 건물, 어린이놀이터 2곳 분산, 주민운동시설)
//         ⑤ 식재 v0 (기존 수목 존치 → 가로수 → 마당 녹음수 → 군식 채움 → 관목 띠, 법정 수량 맞춤)
//   결과는 도면 모델과 같은 모양(areas·objects·stalls·texts)이라 3D·법령 판정·보행 분석이 그대로 읽음
//   이 파일은 다른 모듈을 import하지 않음 (테스트가 data: 주소로 불러옴). zones.js의 aptFrame·annexKind는 opts.Zones로 받음

// 기준값. ok: 원문 확인 여부, basis: 근거 (reports/ 두 보고서의 출처)
export const PLAN = {
  bed: { v: 2.4, label: '동 둘레 식재대 (공동현관 캐노피 깊이)', basis: '주택건설기준 등에 관한 규정 제9조의2·제10조 (외벽과 도로·주차장 사이 2m 이상 식재) · 캐노피 깊이에 맞춤', ok: false },
  walk: { v: 2.0, label: '주출입구 보행로 폭', basis: '서울특별시 건축물 심의기준 (주동 주출입구 보행로 2m 이상)', ok: false },
  lane: { v: 6.0, label: '소방차 진입로 (동 앞, 보행 겸용)', basis: '소방기본법 시행령 별표 2의5 전용구역 6×12m · LH 설계지침(조경) 제98조 보행+비상차량 겸용 3~6m', ok: false },
  link: { v: 4.0, label: '소방차 진입로 잇는 길', basis: 'LH 설계지침(조경) 제98조 3~6m (가정: 4m)', ok: false },
  deadEnd: { v: 35, label: '막다른 진입로 한도 (넘으면 고리로 이음)', basis: '주택건설기준 등에 관한 규정 제26조 (막다른 도로 35m 이상 회차) — 조문 대조 필요', ok: false },
  road: { v: 7.0, label: '단지 안 도로 폭 (진입 도로)', basis: '주택건설기준 등에 관한 규정 제26조제1항 (폭 7m 이상, 보도 1.5m 포함)', ok: true },
  stall: { v: [2.5, 5.0], label: '주차단위구획 일반형', basis: '주차장법 시행규칙 제3조제1항', ok: true },
  rampIn: { v: 15, label: '정문에서 지하주차장 경사로까지 (진입 대기 공간)', basis: '가정 (차 3대 대기 길이. 주차장법 시행규칙 제6조 경사로 기준과 함께 확인)', ok: false },
  visitor: { v: 10, label: '지상 방문자 주차 (나머지는 지하)', basis: '서울특별시 건축물 심의기준 (지상주차 최소화) · 가정', ok: false },
  parkPer: { v: 1.2, label: '세대당 주차대수 (지하주차장 규모 산정)', basis: '주택건설기준 등에 관한 규정 제27조 (세대당 1대 이상) · 가정 1.2대', ok: false },
  stallArea: { v: 30, label: '지하주차 1면당 바닥면적 (차로 포함)', basis: '가정', ok: false },
  edge: { v: 3.0, label: '대지 경계 완충 식재 폭', basis: '가정 (경계 수림대)', ok: false },
  plaza: { v: { min: 600, short: [14, 21], ratio: 3 }, label: '중앙 광장: 600㎡ 이상, 짧은 변 14~21m, 긴 변/짧은 변 3 이하', basis: 'LH 설계지침(조경) 중앙마당 600㎡ · Alexander Pattern 61 · Gehl', ok: false },
  play: { v: { base: 200, per: 1, n: 2, road: 3, balcony: 10, watch: 25, reach: 100 }, label: '어린이놀이터: 200㎡ + 세대당 1㎡, 2곳 분산, 도로·주차장 3m·발코니 10m 이격, 동에서 25m 안', basis: '주택건설기준 등에 관한 규정 제55조의2 · LH 설계지침(조경) 제54조 · 범죄예방 건축기준 고시', ok: false },
  community: { v: { w: 24, d: 14, floors: 2, per: 2.5, balcony: 10 }, label: '주민공동시설 건물 (단지 중앙, 세대당 2.5㎡ 총량의 실내분)', basis: '주택건설기준 등에 관한 규정 제55조의2 · 서울특별시 건축물 심의기준 (주민공동시설 단지 중앙)', ok: false },
  fitness: { v: { w: 12, d: 8 }, label: '주민운동시설 (500세대 이상)', basis: '주택건설기준 등에 관한 규정 제55조의2', ok: true },
  seat: { v: 45, label: '산책로 좌석 간격', basis: 'DfT Inclusive Mobility 50m · LH 40m', ok: false },
  allee: { v: 8, label: '가로수 간격', basis: 'LH 설계지침(조경) 제67조 (흉고 15cm 이상 8m)', ok: false },
  tree: { v: 0.2, label: '교목 수량 (주/의무 조경면적 ㎡)', basis: '조경기준 (국토교통부 고시)', ok: false },
  shrub: { v: 1.0, label: '관목 수량 (주/의무 조경면적 ㎡)', basis: '조경기준 (국토교통부 고시)', ok: false },
  evergreen: { v: 0.2, label: '상록 비율', basis: '조경기준 (국토교통부 고시)', ok: false },
  ratio: { v: 0.15, label: '조경면적 비율', basis: '서울특별시 건축 조례', ok: false },
  cpa: { v: [0.5, 1.0], label: '수관투영면적 비율 (식재지 대비)', basis: '오충현 외 2012', ok: false },
};

// 계획 방향 (주민 비교용 대안). 법령 제약·골격은 같고 프로그램 구성만 다름
//   play: 놀이터 개수, playBig: 먼저 시도할 큰 놀이마당 크기, canopy: 보호자 쉼터 수, gardens: 휴게정원·텃밭 순서, grp: 군식 격자 간격(칸, 작을수록 나무 무리가 촘촘)
export const FOCUS = {
  balance: { label: '균형안', note: '놀이·휴게·텃밭을 고르게', play: 2, playBig: [], canopy: 1, gardens: ['rest', 'kitchen'], grp: 16 },
  play: { label: '놀이 중심안', note: '놀이터 3곳, 놀이터마다 보호자 쉼터', play: 3, playBig: [], canopy: 2, gardens: ['kitchen'], grp: 16 },
  green: { label: '녹지·휴게 중심안', note: '휴게정원 2곳, 나무 무리를 더 촘촘히', play: 2, playBig: [], canopy: 1, gardens: ['rest', 'rest', 'kitchen'], grp: 12 },
};

// 수종 (도면 표기 이름은 static/models/trees/species.json의 이름과 맞춤). [이름, 규격, 수관 반지름, 수고, 상록, 대형목]
const SP = {
  zelkova: ['느티나무', 'H4.5xR20', 2.5, 4.5, false], hack: ['팽나무', 'H7.0xR35', 3.5, 7, false, true], cherry: ['왕벚나무', 'H4.0xB12', 2.2, 4, false],
  fringe: ['이팝나무', 'H4.0xR15', 1.8, 4, false], dogwood: ['산딸나무', 'H3.5xR12', 1.6, 3.5, false], cornel: ['산수유', 'H3.0xR10', 1.5, 3, false],
  maple: ['단풍나무', 'H3.5xR12', 1.7, 3.5, false], acer: ['복자기', 'H4.0xR15', 1.8, 4, false], katsura: ['계수나무', 'H4.5xR15', 2.0, 4.5, false],
  pine: ['소나무', 'H5.0xW2.5xR25', 1.8, 5, true], pineTall: ['소나무', 'H8.0xW3.5xR30', 2.4, 8, true, true], crape: ['배롱나무', 'H3.0xR10', 1.4, 3, false], strobus: ['스트로브잣나무', 'H4.0xW2.0', 1.4, 4, true], yew: ['주목', 'H2.5xW1.5', 0.9, 2.5, true], fir: ['전나무', 'H4.5xW2.0', 1.3, 4.5, true],
};

const hash = (s, axis) => { let h = 2166136261; const t = `${s}:${axis}`; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; };
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const k = this.k, v = this.v, top = v[0], key = k[0], lk = k.pop(), lv = v.pop(), n = k.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c += 1; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; } this.top = key; return top; }
}
const inPoly = ([x, y], pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
const polyArea = (pts) => { let t = 0; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) t += pts[b][0] * pts[a][1] - pts[a][0] * pts[b][1]; return Math.abs(t) / 2; };
const parseSpec = (s) => { const o = {}; for (const m of String(s || '').matchAll(/([HBRW])\s*([\d.]+)/gi)) o[m[1].toUpperCase()] = +m[2]; return o; };
// 교목 인정 주수 (조경기준 대형목 가중: cad.js creditOf와 같은 규칙)
export function creditOf(o) {
  const { H = 0, B = 0, R = 0, W = 0 } = parseSpec(o.spec);
  if (o.evergreen) return W >= 5 ? 8 : H >= 5 && W >= 3 ? 4 : H >= 4 && W >= 2 ? 2 : 1;
  return B >= 25 || R >= 30 ? 8 : H >= 5 && (B >= 18 || R >= 20) ? 4 : H >= 4 && (B >= 12 || R >= 15) ? 2 : 1;
}

// 칸 종류
export const G = { OUT: 0, FREE: 1, BLDG: 2, BED: 3, WALK: 4, LANE: 5, ROAD: 6, STALL: 7, RAMP: 8, PLAZA: 9, PLAY: 10, YARD: 11, NEWB: 12, TRAIL: 13 };
const CELL = 0.5;

// model: 도면 모델 (cad.js). opts: { Zones (zones.js 모듈), entrances: [{ at: [x, y], n: [nx, ny] }] 차량 출입구 (zones.entrances의 edge),
//   households 세대수, name: 결정론 시드 이름 }
export function generate(model, opts = {}) {
  const Z = opts.Zones, log = [], say = (step, msg, basis) => log.push({ step, msg, basis: basis || null });
  const allB = model.areas.filter((a) => a.cls === 'building' && a.pts && a.pts.length >= 3);
  const kindOf = (a) => (Z && Z.annexKind ? Z.annexKind(model, a) : null);
  const dongs0 = allB.filter((a) => !kindOf(a) && polyArea(a.pts) >= 150), shops0 = allB.filter((a) => kindOf(a) === 'shop');
  const removed = allB.filter((a) => !dongs0.includes(a) && !shops0.includes(a));
  if (!dongs0.length) return null;
  const households = opts.households || Math.round(dongs0.reduce((s, a) => s + (a.floors || 15) * Math.max(2, Math.round(polyArea(a.pts) / 130)), 0));
  const seed = opts.name || 'plan';
  // 계획 방향 (주민 비교용 대안): 같은 법령 제약 안에서 프로그램 구성만 바꿈. 기본 balance는 예전 결과와 같음
  const FOC = FOCUS[opts.focus] || FOCUS.balance;

  // ---- 작업 좌표: 동의 긴 변에 맞춘 축 (동이 비스듬한 대지도 같은 규칙으로). toL: 도면 → 작업, toW: 작업 → 도면
  let th = opts.theta;
  if (th == null) { let bl = 0; th = 0; for (const a of dongs0) for (let i = 0; i < a.pts.length; i++) { const p = a.pts[i], q = a.pts[(i + 1) % a.pts.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > bl) { bl = L; th = Math.atan2(q[1] - p[1], q[0] - p[0]); } }
    th = ((th % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); if (th > Math.PI / 4) th -= Math.PI / 2; if (Math.abs(th) < 1e-4) th = 0; }
  const cs = Math.cos(th), sn = Math.sin(th);
  const toL = ([x, y]) => [x * cs + y * sn, -x * sn + y * cs], toW = ([x, y]) => [Math.round((x * cs - y * sn) * 1000) / 1000, Math.round((x * sn + y * cs) * 1000) / 1000];
  const B = model.boundary.map(toL);
  const bx0 = Math.min(...B.map((p) => p[0])), by0 = Math.min(...B.map((p) => p[1])), bx1 = Math.max(...B.map((p) => p[0])), by1 = Math.max(...B.map((p) => p[1]));
  const gx0 = Math.floor(bx0) - 2, gy0 = Math.floor(by0) - 2, nx = Math.ceil((bx1 - gx0 + 2) / CELL), ny = Math.ceil((by1 - gy0 + 2) / CELL), N = nx * ny;
  const cls = new Uint8Array(N), deck = new Uint8Array(N);
  const ci = (x) => Math.round((x - gx0) / CELL), cj = (y) => Math.round((y - gy0) / CELL), cx = (i) => gx0 + (i + 0.5) * CELL, cy = (j) => gy0 + (j + 0.5) * CELL;
  const snap = (v) => Math.round(v / CELL) * CELL;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (inPoly([cx(i), cy(j)], B)) cls[j * nx + i] = G.FREE;
  const stampPoly = (pts, v) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); for (let j = Math.max(0, cj(Math.min(...ys)) - 1); j <= Math.min(ny - 1, cj(Math.max(...ys)) + 1); j++) for (let i = Math.max(0, ci(Math.min(...xs)) - 1); i <= Math.min(nx - 1, ci(Math.max(...xs)) + 1); i++) if (cls[j * nx + i] && inPoly([cx(i), cy(j)], pts)) cls[j * nx + i] = v; };
  // 사각형 [x0, y0, x1, y1] (작업 좌표, 0.5m 격자에 맞춤)의 칸마다
  const eachCell = (r, fn) => { const i0 = Math.max(0, ci(r[0])), i1 = Math.min(nx, ci(r[2])), j0 = Math.max(0, cj(r[1])), j1 = Math.min(ny, cj(r[3])); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) fn(j * nx + i, i, j); };
  const stamp = (r, v, only) => eachCell(r, (c) => { if (cls[c] && (!only || only(cls[c]))) cls[c] = v; });
  const allIn = (r, test) => { let ok = true; const i0 = ci(r[0]), i1 = ci(r[2]), j0 = cj(r[1]), j1 = cj(r[3]); if (i0 < 0 || j0 < 0 || i1 > nx || j1 > ny) return false; for (let j = j0; j < j1 && ok; j++) for (let i = i0; i < i1; i++) if (!test(cls[j * nx + i], j * nx + i)) { ok = false; break; } return ok; };
  // 가장 가까운 mask 칸까지 체비쇼프 거리 (칸 수)
  const cheb = (mask) => { const d = new Int16Array(N).fill(30000); for (let c = 0; c < N; c++) if (mask(cls[c], c)) d[c] = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = j * nx + i; let v = d[c]; if (!v) continue; if (i > 0) v = Math.min(v, d[c - 1] + 1); if (j > 0) { v = Math.min(v, d[c - nx] + 1); if (i > 0) v = Math.min(v, d[c - nx - 1] + 1); if (i < nx - 1) v = Math.min(v, d[c - nx + 1] + 1); } d[c] = v; }
    for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const c = j * nx + i; let v = d[c]; if (!v) continue; if (i < nx - 1) v = Math.min(v, d[c + 1] + 1); if (j < ny - 1) { v = Math.min(v, d[c + nx] + 1); if (i < nx - 1) v = Math.min(v, d[c + nx + 1] + 1); if (i > 0) v = Math.min(v, d[c + nx - 1] + 1); } d[c] = v; }
    return d; };
  const M2C = (m) => Math.round(m / CELL);
  // 표시된 칸(avail) 안에서 가장 큰 축 정렬 사각형 (막대그래프 방법). 돌려줌: { i0, i1, j0, j1, ar(칸 수) } 또는 null
  const maxRect = (avail) => { const hgt = new Int32Array(nx); let best = null;
    for (let j = 0; j < ny; j++) { for (let i = 0; i < nx; i++) hgt[i] = avail[j * nx + i] ? hgt[i] + 1 : 0;
      const st = []; for (let i = 0; i <= nx; i++) { const hh = i < nx ? hgt[i] : 0; let start = i; while (st.length && st[st.length - 1][1] >= hh) { const [s0, h0] = st.pop(), ar = h0 * (i - s0); if (!best || ar > best.ar) best = { ar, i0: s0, i1: i, j0: j - h0 + 1, j1: j + 1 }; start = s0; } st.push([start, hh]); } }
    return best; };

  // 결과 모음
  const paving = [];   // { r: [x0, y0, x1, y1], layer, role }
  const pave = (r, v, layer, role, only) => { const q = r.map(snap); if (q[2] - q[0] < CELL || q[3] - q[1] < CELL) return; stamp(q, v, only); paving.push({ r: q, layer, role }); };
  const objects = [], texts = [], stalls = [], newBuildings = [], shrubs = [];
  // 포장 위계 (실무 관행: 주동선 판석, 주동 진입 블록, 외곽 마사토, 놀이 고무칩, 정원 디딤·쇄석). 3D가 mat 키로 재질을 고름
  const MAT = { canopy: 'block_beige', road: 'ground:asphalt', ramp: 'ground:asphalt', stalls: 'ground:asphalt', trunk: 'granite', plaza: 'granite', access: 'ground:block_beige', link: 'ground:block_gray', ring: 'ground:block_dots', entry: 'ground:block_dots', apron: 'granite',
    cross: 'ground:clay', 'yard-link': 'ground:clay', 'gate-link': 'ground:clay', trail: 'ground:sand', play: 'ground:play_teal', fitness: 'ground:rubber_green', rest: 'gravel', kitchen: 'ground:sand', deck: 'woodDeck' };
  const LAY = { lane: '계획-포장-화강석판석-소방차진입로', walk: '계획-포장-보도', road: '계획-포장-아스콘-단지도로', plaza: '계획-포장-화강석판석-광장', play: '계획-포장-탄성-놀이터', trail: '계획-포장-마사토-산책로', yard: '계획-포장-보도-마당', fit: '계획-포장-탄성-운동' };

  // ================================================================ ① 법정 골격
  // 동: 그대로. 둘레에 식재대 + 주출입구 보행로, 캐노피 아래 출입 계단 자리
  const bedW = PLAN.bed.v, walkW = PLAN.walk.v, laneW = PLAN.lane.v;
  const dongs = dongs0.map((a) => { const pts = a.pts.map(toL), F = Z.aptFrame(pts), bb = F.bb; return { a, pts, F, bb, name: a.name || null, floors: a.floors || 15 }; });
  for (const d of dongs) stampPoly(d.pts, G.BLDG);
  const shops = shops0.map((a) => { const pts = a.pts.map(toL), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); stampPoly(pts, G.BLDG); return { a, pts, bb: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } }; });
  const doors = [];
  for (const d of dongs) {
    const { F, bb } = d, R = (e) => [snap(bb.x0 - e), snap(bb.y0 - e), snap(bb.x1 + e), snap(bb.y1 + e)];
    const bed = R(bedW), ring = R(bedW + walkW);
    stamp(bed, G.BED, (c) => c === G.FREE);
    for (const r of [[ring[0], ring[1], ring[2], bed[1]], [ring[0], bed[3], ring[2], ring[3]], [ring[0], bed[1], bed[0], bed[3]], [bed[2], bed[1], ring[2], bed[3]]]) pave(r, G.WALK, LAY.walk, 'ring', (c) => c === G.FREE);
    d.bed = bed; d.ring = ring;
    const XY = (sa, ca) => (F.longX ? [sa, ca] : [ca, sa]), out = -F.dF || -1;   // out: 현관 쪽 바깥 방향 (가로축 부호)
    d.doors = F.cores.map(([c0, c1]) => { const m = (c0 + c1) / 2, a = F.backC, b = F.backC + out * bedW;
      const [x0, y0] = XY(m - 1.5, Math.min(a, b)), [x1, y1] = XY(m + 1.5, Math.max(a, b));
      pave([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)], G.WALK, LAY.walk, 'entry', (c) => c === G.BED || c === G.FREE);
      const p = XY(m, F.backC + out * (bedW + walkW / 2)); return { x: p[0], y: p[1], dong: d, hh: 2 * d.floors }; });
    doors.push(...d.doors);
    // 동 앞 소방차 진입로 자리 (현관 쪽, 보행로 바로 바깥)
    const la = F.backC + out * (bedW + walkW), lb = la + out * laneW, sA = (F.longX ? ring[0] : ring[1]), sB = (F.longX ? ring[2] : ring[3]);
    const [p0, p1] = [XY(sA, Math.min(la, lb)), XY(sB, Math.max(la, lb))];
    d.lane = [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])].map(snap); d.laneAlongX = F.longX;
    d.front = { c: F.frontC, out: -out, longX: F.longX };
  }
  for (const s of shops) { const e = 3; pave([s.bb.x0 - e, s.bb.y0 - e, s.bb.x1 + e, s.bb.y1 + e], G.WALK, LAY.walk, 'apron', (c) => c === G.FREE); }
  say('골격', `동 ${dongs.length}개 그대로, 둘레 식재대 ${bedW}m와 주출입구 보행로 ${walkW}m`, PLAN.bed.basis);
  if (removed.length) say('골격', `부속동 ${removed.length}개 철거 (관리동·경로당·동 경비실 → 주민공동시설 건물로 통합)`, PLAN.community.basis);

  // 지하주차장 자리 (인공지반): 동에서 4m 넘게 떨어진 가장 큰 사각형부터 필요한 넓이만큼. 그 위는 큰 나무를 두지 않고 기존 수목도 굴착으로 없어짐
  let dOut = cheb((c) => c === G.OUT);
  const parkNeed = Math.ceil(households * PLAN.parkPer.v);
  { const dB = cheb((c) => c === G.BLDG), avail = new Uint8Array(N); for (let c = 0; c < N; c++) if (cls[c] && cls[c] !== G.BLDG && dB[c] >= M2C(4) && dOut[c] >= M2C(3)) avail[c] = 1;
    const need = (parkNeed * PLAN.stallArea.v) / 2; let got = 0; const rects = [];
    for (let k = 0; k < 4 && got < need; k++) {
      const best = maxRect(avail);
      if (!best || best.ar * CELL * CELL < 400) break;
      let { i0, i1, j0, j1 } = best; const ar = best.ar * CELL * CELL;
      if (got + ar > need * 1.15) { const keep = (need - got) / ar; if (i1 - i0 > j1 - j0) { const w = Math.ceil((i1 - i0) * keep), m = (i0 + i1) >> 1; i0 = Math.max(i0, m - (w >> 1)); i1 = Math.min(i1, i0 + w); } else { const h = Math.ceil((j1 - j0) * keep), m = (j0 + j1) >> 1; j0 = Math.max(j0, m - (h >> 1)); j1 = Math.min(j1, j0 + h); } }
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { avail[j * nx + i] = 0; deck[j * nx + i] = 1; }
      got += (i1 - i0) * (j1 - j0) * CELL * CELL; rects.push([gx0 + i0 * CELL, gy0 + j0 * CELL, gx0 + i1 * CELL, gy0 + j1 * CELL]);
    }
    generate.last = { deckRects: rects, deckArea: got };
    say('골격', `지하주차장 2개 층 약 ${Math.floor((got * 2) / PLAN.stallArea.v)}면 (필요 ${parkNeed}면 = ${households}세대 × ${PLAN.parkPer.v}대) 자리를 동 사이 가장 넓은 띠 아래에`, PLAN.parkPer.basis);
  }
  const deckRects = generate.last.deckRects, deckArea = generate.last.deckArea;

  // 차량 출입구 → 진입 도로 + 지하주차장 출입구 + 방문자 주차
  const ent0 = (opts.entrances || [])[0] || null;
  let gate = null;
  if (ent0) { const p = toL(ent0.at), n0 = [ent0.n[0] * cs + ent0.n[1] * sn, -ent0.n[0] * sn + ent0.n[1] * cs], ax = Math.abs(n0[0]) > Math.abs(n0[1]); gate = { p: p.map(snap), in: ax ? [-Math.sign(n0[0]), 0] : [0, -Math.sign(n0[1])] }; }
  else { const cxm = doors.reduce((s, d) => s + d.x, 0) / doors.length; gate = { p: [snap(cxm), snap(by0)], in: [0, 1] }; }
  const roadW = PLAN.road.v, [sw, sd] = PLAN.stall.v, RL = 27, RW = 14.5;   // 지하주차장 출입구(곡선 경사로) 자리 14.5 × 27m
  // 진입 방향 u, 오른쪽 r. 사각형 = 출입구에서 a0~a1(진입 방향), b0~b1(옆)
  const U = gate.in, Rt = [U[1], -U[0]];
  const box = (a0, a1, b0, b1) => { const xs = [gate.p[0] + U[0] * a0 + Rt[0] * b0, gate.p[0] + U[0] * a1 + Rt[0] * b1], ys = [gate.p[1] + U[1] * a0 + Rt[1] * b0, gate.p[1] + U[1] * a1 + Rt[1] * b1]; return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(snap); };
  const freeOnly = (c) => c === G.FREE;
  // 지하주차장 경사로: 정문에서 곧게 들어와 대기 공간(rampIn m)을 지난 뒤 직선으로 내려감. 끝이 지하주차장 자리에 닿는 가장 가까운 곳.
  //   직선 자리가 없으면 정문 옆 곡선 경사로(14.5 × 27m)로
  const SW = 7.5, SL = 24, nV = PLAN.visitor.v, a0 = 4;
  let ramp = null;
  const nearDeck = (r) => { let f = false; eachCell(r, (c) => { if (deck[c]) f = true; }); return f; };
  // 방문자 주차(양옆) 끝과 경사로 사이에 소방차 진입로가 빠져나갈 틈(진입로 폭 + 1.5m)을 둠
  const aMin = Math.max(PLAN.rampIn.v, a0 + Math.ceil(nV / 2) * sw + laneW + 1.5);
  for (let a = aMin; a <= 120 && !ramp; a += 1) { const r = box(a, a + SL, -SW / 2, SW / 2); if (allIn(r, freeOnly) && nearDeck(box(a + SL - 2, a + SL + 5, -SW / 2, SW / 2))) ramp = { r, a, straight: true }; }
  for (let a = aMin; a <= 60 && !ramp; a += 1) { const r = box(a, a + SL, -SW / 2, SW / 2); if (allIn(r, freeOnly)) ramp = { r, a, straight: true }; }
  if (!ramp) for (const [deep, wide] of [[RL, RW], [RW, RL]]) { for (const sg of [1, -1]) { const r = box(1.5, 1.5 + deep, sg * (roadW / 2 + 0.5), sg * (roadW / 2 + 0.5 + wide)); if (allIn(r, freeOnly)) { ramp = { r, sg, deep, straight: false }; break; } } if (ramp) break; }
  const roadLen = ramp && ramp.straight ? ramp.a : Math.max(ramp ? ramp.deep + 3 : 12, a0 + nV * sw + 1);
  pave(box(0, roadLen, -roadW / 2, roadW / 2), G.ROAD, LAY.road, 'road', (c) => c === G.FREE || c === G.WALK);
  if (ramp) {
    const r = ramp.r; stamp(r, G.RAMP); paving.push({ r, layer: LAY.road, role: 'ramp' });
    if (ramp.straight) objects.push({ type: 'parking', label: '지하주차장 출입구 (직선 경사로)', asset: 'kr:KR-PRK-003_straight_ramp', x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2, w: 7.16, d: 24.08, rot: (Math.atan2(U[1], U[0]) * 180) / Math.PI - 90, h: 3.6 });
    else { const alongX = r[2] - r[0] > r[3] - r[1]; objects.push({ type: 'parking', label: '지하주차장 출입구', x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2, w: alongX ? RL - 0.9 : RW - 0.2, d: alongX ? RW - 0.2 : RL - 0.9, rot: 0 }); }
    say('골격', ramp.straight ? `지하주차장 경사로: 정문에서 ${ramp.a}m 곧게 들어온 뒤 직선으로 내려감 (대기 공간 ${PLAN.rampIn.v}m 이상, 차는 그 안쪽으로 들어오지 않음)` : '지하주차장 출입구(곡선 경사로)를 정문 옆에', PLAN.rampIn.basis);
  }
  { // 방문자 주차: 진입 도로 양옆(직선 경사로) 또는 경사로 맞은편에 직각주차
    const sides = ramp && ramp.straight ? [1, -1] : [-(ramp ? ramp.sg : 1)], per = Math.ceil(nV / sides.length), maxA = ramp && ramp.straight ? roadLen - laneW - 1.5 : roadLen - 1;
    for (const side of sides) { let k = 0; while (k < per && stalls.length < nV && a0 + (k + 1) * sw <= maxA) { const q = box(a0 + k * sw, a0 + (k + 1) * sw, side * (roadW / 2), side * (roadW / 2 + sd)); if (!allIn(q, freeOnly)) break; stamp(q, G.STALL); stalls.push({ r: q, w: Math.abs(U[0]) ? sd : sw, d: Math.abs(U[0]) ? sw : sd }); k += 1; }
      if (k) paving.push({ r: box(a0, a0 + k * sw, side * (roadW / 2), side * (roadW / 2 + sd)), layer: LAY.road, role: 'stalls' }); }
    say('골격', `지상은 방문자 주차 ${stalls.length}면만 (정문 진입 도로 옆)`, PLAN.visitor.basis);
  }

  // ================================================================ 길 찾기 (직각 경로: 꺾임 벌점, 이미 깐 길 재사용 할인, 틈 가운데 선호)
  const STEP = 2;   // 길 찾기 격자 = 칸 2개 (1m)
  const hard = (c) => c === G.OUT || c === G.BLDG || c === G.BED || c === G.RAMP || c === G.STALL || c === G.NEWB || c === G.PLAY;
  let dHard = cheb((c) => hard(c));
  const refresh = () => { dHard = cheb((c) => hard(c)); };
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // sources: 칸 판정 (이미 있는 길), target: 칸 판정. half: 길 반폭(m), edge: 경계에서 띄울 거리(m). 돌려줌: 꺾인 점들 [[x, y], ...] 또는 null
  function route(isSrc, isTgt, half, edge, o = {}) {
    const hw = M2C(half), eg = M2C(half + edge), TURN = o.turn ?? 14, reuse = o.reuse ?? 0.3;
    const ok = (c) => dHard[c] > hw - 1 && dOut[c] >= eg;
    const W = Math.floor(nx / STEP), Hh = Math.floor(ny / STEP), idx = (a, b) => b * W + a, cell = (a, b) => (b * STEP) * nx + a * STEP;
    const cost = new Float64Array(W * Hh * 5).fill(Infinity), prev = new Int32Array(W * Hh * 5).fill(-1), hp = new Heap();
    for (let b = 0; b < Hh; b++) for (let a = 0; a < W; a++) { const c = cell(a, b); if (isSrc(cls[c], c) && (o.srcAny || ok(c))) { const s = idx(a, b) * 5 + 4; cost[s] = 0; hp.push(0, s); } }
    let end = -1;
    while (hp.size) {
      const s = hp.pop(), cu = hp.top; if (cu > cost[s]) continue;
      const n = (s / 5) | 0, dir = s % 5, a = n % W, b = (n / W) | 0, c = cell(a, b);
      if (isTgt(cls[c], c) && dir !== 4) { end = s; break; }
      for (let k = 0; k < 4; k++) {
        if (dir < 4 && (k + 2) % 4 === dir) continue;
        const a2 = a + DIRS[k][0], b2 = b + DIRS[k][1]; if (a2 < 0 || b2 < 0 || a2 >= W || b2 >= Hh) continue;
        const c2 = cell(a2, b2); if (!ok(c2) && !isTgt(cls[c2], c2)) continue;
        if (o.avoid && o.avoid(cls[c2], c2) && !isTgt(cls[c2], c2)) continue;
        const on = cls[c2] === G.LANE || cls[c2] === G.ROAD || cls[c2] === G.PLAZA || (o.walkNet && (cls[c2] === G.WALK || cls[c2] === G.TRAIL));
        const mid = 1 - Math.min(dHard[c2] - hw, 16) / 16;   // 틈 가운데일수록 0
        const band = o.band ? o.band(c2) : 0;
        const c3 = cu + (on ? reuse : 1 + (o.midW ?? 0.5) * mid + band) + (dir < 4 && dir !== k ? TURN : 0);
        const s2 = idx(a2, b2) * 5 + k; if (c3 < cost[s2]) { cost[s2] = c3; prev[s2] = s; hp.push(c3, s2); }
      }
    }
    if (end < 0) return null;
    const pts = []; let lastDir = -1;
    for (let s = end; s >= 0; s = prev[s]) { const n = (s / 5) | 0, dir = s % 5, a = n % W, b = (n / W) | 0, p = [gx0 + a * STEP * CELL + CELL / 2, gy0 + b * STEP * CELL + CELL / 2]; if (dir !== lastDir || prev[s] < 0) pts.push(p); lastDir = dir; }   // 꺾이는 점·양 끝만
    return { pts: pts.reverse(), len: cost[end] };
  }
  // 꺾은선(직각)을 폭 w 길로 깖 (끝은 반폭만큼 늘려 모서리를 채움)
  const lay = (pts, w, v, layer, role, only) => { let L = 0; for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], h = w / 2; L += Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    pave([Math.min(a[0], b[0]) - h, Math.min(a[1], b[1]) - h, Math.max(a[0], b[0]) + h, Math.max(a[1], b[1]) + h], v, layer, role, only); } return L; };
  const overLane = (c) => c === G.FREE || c === G.WALK || c === G.TRAIL;

  // 동 앞 진입로를 깔고, 정문 진입 도로에서 가까운 것부터 줄기 차로로 이음
  const lanes = [];
  for (const d of dongs) { pave(d.lane, G.LANE, LAY.lane, 'access', (c) => c === G.FREE || c === G.WALK); lanes.push(d); }
  const laneCenter = (d) => [(d.lane[0] + d.lane[2]) / 2, (d.lane[1] + d.lane[3]) / 2];
  const net = new Uint8Array(N);   // 정문과 이어진 차로 칸
  const flood = () => { net.fill(0); const q = []; for (let c = 0; c < N; c++) if (cls[c] === G.ROAD) { net[c] = 1; q.push(c); }
    for (let h = 0; h < q.length; h++) { const u = q[h], i = u % nx, j = (u - i) / nx; for (const [di, dj] of DIRS) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= ny) continue; const v = b * nx + a; if (!net[v] && (cls[v] === G.LANE || cls[v] === G.ROAD || cls[v] === G.PLAZA)) { net[v] = 1; q.push(v); } } } };
  refresh(); flood();
  const inRect = (r) => (c0, c) => { const i = c % nx, j = (c - i) / nx, x = cx(i), y = cy(j); return x > r[0] && x < r[2] && y > r[1] && y < r[3]; };
  const order = lanes.slice().sort((p, q) => { const a = laneCenter(p), b = laneCenter(q); return Math.hypot(a[0] - gate.p[0], a[1] - gate.p[1]) - Math.hypot(b[0] - gate.p[0], b[1] - gate.p[1]); });
  let trunkLen = 0; const trunkSegs = [];
  for (const d of order) {
    const tg = inRect(d.lane), any = (() => { let f = false; eachCell(d.lane, (c) => { if (net[c]) f = true; }); return f; })();
    if (any) continue;
    const r = route((c0, c) => net[c] === 1, tg, laneW / 2, PLAN.edge.v, { srcAny: true });
    if (!r) { say('골격', `${d.name || '동'}: 소방차 진입로를 정문과 잇지 못함`, null); continue; }
    trunkLen += lay(r.pts, laneW, G.LANE, LAY.lane, 'trunk', overLane); trunkSegs.push(r.pts); refresh(); flood();
  }
  // 막다른 끝이 한도를 넘으면 이웃 끝과 이어 고리로 (좁은 폭)
  const linkW = PLAN.link.v; let links = 0;
  const tips = () => { const out = []; for (const d of lanes) { const along = d.laneAlongX, ends = along ? [[d.lane[0] + 1, (d.lane[1] + d.lane[3]) / 2], [d.lane[2] - 1, (d.lane[1] + d.lane[3]) / 2]] : [[(d.lane[0] + d.lane[2]) / 2, d.lane[1] + 1], [(d.lane[0] + d.lane[2]) / 2, d.lane[3] - 1]];
    for (const e of ends) { const o2 = along ? [Math.sign(e[0] - laneCenter(d)[0]) * 2.5, 0] : [0, Math.sign(e[1] - laneCenter(d)[1]) * 2.5], c = cj(e[1] + o2[1]) * nx + ci(e[0] + o2[0]); if (cls[c] !== G.LANE && cls[c] !== G.ROAD && cls[c] !== G.PLAZA) out.push({ p: e, d }); } } return out; };
  const netDist = (from) => { const dist = new Float32Array(N).fill(Infinity), q = [cj(from[1]) * nx + ci(from[0])]; dist[q[0]] = 0; for (let h = 0; h < q.length; h++) { const u = q[h], i = u % nx, j = (u - i) / nx; for (const [di, dj] of DIRS) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= ny) continue; const v = b * nx + a; if (dist[v] === Infinity && net[v]) { dist[v] = dist[u] + CELL; q.push(v); } } } return dist; };
  for (let guard = 0; guard < 12; guard++) {
    const T = tips(); let done = true;
    for (const t of T) {
      const dist = netDist(t.p), far = (c0, c) => net[c] === 1 && dist[c] > PLAN.deadEnd.v * 2;
      // 끝에서 가장 가까운 교차점까지 거리
      let dead = 0; { let u = cj(t.p[1]) * nx + ci(t.p[0]); const along = t.d.laneAlongX; dead = along ? t.d.lane[2] - t.d.lane[0] : t.d.lane[3] - t.d.lane[1];
        for (const seg of trunkSegs) for (const p of seg) if (inRect([t.d.lane[0] - 0.1, t.d.lane[1] - 0.1, t.d.lane[2] + 0.1, t.d.lane[3] + 0.1])(0, cj(p[1]) * nx + ci(p[0]))) dead = Math.min(dead, Math.abs(along ? p[0] - t.p[0] : p[1] - t.p[1])); void u; }
      if (dead <= PLAN.deadEnd.v) continue;
      const src = (c0, c) => { const i = c % nx, j = (c - i) / nx; return Math.abs(cx(i) - t.p[0]) < 1.6 && Math.abs(cy(j) - t.p[1]) < 1.6; };
      const r = route(src, far, linkW / 2, PLAN.edge.v, { srcAny: true, reuse: 1, avoid: (c0, c) => net[c] === 1 && !src(c0, c) });
      if (!r || r.len > dist.reduce((m, v) => (v !== Infinity && v > m ? v : m), 0) * 1.2 + 60) continue;
      lay(r.pts, linkW, G.LANE, LAY.lane, 'link', overLane); links += 1; refresh(); flood(); done = false; break;
    }
    if (done) break;
  }
  say('골격', `소방차 진입로: 동 앞 ${laneW}m (보행 겸용), 정문에서 줄기 차로 ${Math.round(trunkLen)}m로 이음${links ? `, 막다른 끝 ${links}곳은 ${linkW}m 길로 고리` : ''}`, PLAN.lane.basis);
  // 소방차 전용구역: 동마다 진입로 위 동 가운데
  for (const d of dongs) { const c = laneCenter(d); objects.push({ type: 'firezone', label: '소방차전용구역', x: c[0], y: c[1], w: d.laneAlongX ? 12 : 6, d: d.laneAlongX ? 6 : 12, rot: 0, forDong: d.name }); }


  // ================================================================ ③ 프로그램 (뼈대 길이 마당을 피해 가도록 먼저 자리를 잡음)
  const dDong = cheb((c) => c === G.BLDG), dCar = cheb((c) => c === G.ROAD || c === G.STALL || c === G.RAMP), dLane = cheb((c) => c === G.LANE);
  const doorC = [doors.reduce((s, d) => s + d.x * d.hh, 0) / doors.reduce((s, d) => s + d.hh, 0), doors.reduce((s, d) => s + d.y * d.hh, 0) / doors.reduce((s, d) => s + d.hh, 0)];
  const meanDoor = (x, y, list = doors) => list.reduce((s, d) => s + Math.hypot(d.x - x, d.y - y) * d.hh, 0) / list.reduce((s, d) => s + d.hh, 0);
  // w×d 사각형 자리 찾기: okCell(칸 종류, 칸 번호)가 모두 참이고 score가 가장 큰 곳 (1m 간격)
  const place = (w, d, okCell, score) => { let best = null; const wi = M2C(w), dj = M2C(d);
    const bad = new Int32Array((nx + 1) * (ny + 1)); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) bad[(j + 1) * (nx + 1) + i + 1] = (okCell(cls[j * nx + i], j * nx + i) ? 0 : 1) + bad[j * (nx + 1) + i + 1] + bad[(j + 1) * (nx + 1) + i] - bad[j * (nx + 1) + i];
    for (let j = 0; j + dj <= ny; j += 2) for (let i = 0; i + wi <= nx; i += 2) { if (bad[(j + dj) * (nx + 1) + i + wi] - bad[j * (nx + 1) + i + wi] - bad[(j + dj) * (nx + 1) + i] + bad[j * (nx + 1) + i]) continue;
      const r = [gx0 + i * CELL, gy0 + j * CELL, gx0 + (i + wi) * CELL, gy0 + (j + dj) * CELL], s = score(r, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2); if (s > -Infinity && (!best || s > best.s + 1e-9)) best = { r, s }; }
    return best; };
  const yards = [], laneUnder = new Uint8Array(N), plazaTrees = []; let cGarden = null;
  // 중앙 광장: 줄기 차로에 걸치고(소방차가 지나가는 광장), 현관들의 가운데에 가깝게
  { const P = PLAN.plaza.v; let got = null;
    for (const [w, d] of [[30, 20], [20, 30], [26, 24], [24, 26], [24, 20], [20, 24], [20, 16]]) {
      const b = place(w, d, (c, k) => (c === G.FREE || c === G.LANE || c === G.WALK) && dDong[k] >= M2C(bedW + walkW), (r, x, y) => { let onTrunk = 0, lane = 0, n = 0; eachCell(r, (c) => { n++; if (cls[c] === G.LANE) { lane++; if (net[c]) onTrunk = 1; } }); return onTrunk && lane / n < 0.45 ? -meanDoor(x, y) - 0.3 * Math.hypot(x - doorC[0], y - doorC[1]) : -Infinity; });
      if (b && w * d >= P.min * 0.9) { got = b; break; } if (b && !got) got = b;
    }
    if (got) { eachCell(got.r, (c) => { if (cls[c] === G.LANE) laneUnder[c] = 1; }); stamp(got.r, G.PLAZA, (c) => c === G.FREE || c === G.LANE || c === G.WALK); yards.push({ kind: 'plaza', r: got.r, label: '중앙광장' }); refresh(); flood();
      say('프로그램', `중앙 광장 ${Math.round((got.r[2] - got.r[0]) * (got.r[3] - got.r[1]))}㎡ (${got.r[2] - got.r[0]}×${got.r[3] - got.r[1]}m)을 줄기 차로와 현관 가운데에`, PLAN.plaza.basis); } }
  const plaza = yards.find((y) => y.kind === 'plaza') || null;
  const gapTo = (r, q) => Math.max(0, Math.max(q[0] - r[2], r[0] - q[2]), Math.max(q[1] - r[3], r[1] - q[3]));
  // 주민공동시설 건물: 발코니에서 10m 넘게. 옛 관리동·경로당 자리가 있으면 그 자리에 다시 (진입·설비가 이미 닿아 있고, 동 사이 좁은 띠를 쓰지 않음)
  //   없으면 광장에 붙여서 현관 가운데에 가깝게
  const oldSites = removed.filter((a) => kindOf(a) === 'office').map((a) => { const q = a.pts.map(toL), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; });
  { const Cm = PLAN.community.v, ap = 1.5; let got = null;
    const sc = oldSites.length ? (r, x, y) => -2 * Math.min(...oldSites.map((o) => Math.hypot(o[0] - x, o[1] - y))) - 0.05 * meanDoor(x, y)
      : (r, x, y) => -meanDoor(x, y) - (plaza ? 1.5 * Math.min(40, gapTo(r, plaza.r)) : 0);
    for (const [w, d] of [[Cm.w, Cm.d], [Cm.d, Cm.w], [20, 12], [12, 20]]) {
      const b = place(w + 2 * ap, d + 2 * ap, (c, k) => c === G.FREE && dDong[k] >= M2C(Cm.balcony) && dOut[k] >= M2C(3), sc);
      if (b) { got = { r: [b.r[0] + ap, b.r[1] + ap, b.r[2] - ap, b.r[3] - ap], ap: b.r }; break; }
    }
    if (got) { pave(got.ap, G.WALK, LAY.yard, 'apron', (c) => c === G.FREE); stamp(got.r, G.NEWB);
      const fl = Cm.floors, ar = (got.r[2] - got.r[0]) * (got.r[3] - got.r[1]) * fl;
      newBuildings.push({ r: got.r, name: '커뮤니티센터', floors: fl }); yards.push({ kind: 'community', r: got.r, label: '커뮤니티센터' });
      const need = households * Cm.per;
      say('프로그램', `주민공동시설 건물 ${Math.round(ar)}㎡ (${fl}층: 경로당·어린이집·작은도서관·다함께돌봄센터)을 ${oldSites.length ? '옛 관리동 자리' : plaza ? '광장 옆' : '단지 가운데'}에. 총량 ${Math.round(need)}㎡ 가운데 실내분`, PLAN.community.basis); refresh(); } }
  const comm = yards.find((y) => y.kind === 'community') || null;
  // 어린이놀이터 2곳: 현관을 두 무리로 나눠 무리마다 가까운 곳. 도로·주차장 3m, 발코니 10m, 동에서 25m 안 (저층 창에서 보임)
  { const Pl = PLAN.play.v, total = Pl.base + Pl.per * households, n = FOC.play;
    // 무리: 가장 먼 두 현관에서 시작해 가까운 쪽으로 (3회 반복)
    let cen = (() => { let bp = null; for (const a of doors) for (const b of doors) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (!bp || d > bp.d) bp = { d, a, b }; } return [[bp.a.x, bp.a.y], [bp.b.x, bp.b.y]]; })();
    while (cen.length < n) { const far = doors.reduce((a, d) => { const m = Math.min(...cen.map((c) => Math.hypot(d.x - c[0], d.y - c[1]))); return !a || m > a.m ? { m, d } : a; }, null); cen.push([far.d.x, far.d.y]); }   // 놀이터가 셋 이상이면 무리도 그만큼 (남은 현관 가운데 가장 먼 곳에서 시작)
    let grp = [];
    for (let it = 0; it < 4; it++) { grp = cen.map(() => []); for (const d of doors) { let bi = 0; for (let q = 1; q < cen.length; q++) if (Math.hypot(d.x - cen[q][0], d.y - cen[q][1]) < Math.hypot(d.x - cen[bi][0], d.y - cen[bi][1])) bi = q; grp[bi].push(d); } cen = grp.map((g, k) => (g.length ? [g.reduce((s, d) => s + d.x, 0) / g.length, g.reduce((s, d) => s + d.y, 0) / g.length] : cen[k])); }
    const placed = [];
    for (let k = 0; k < n; k++) {
      const g = grp[k % grp.length].length ? grp[k % grp.length] : doors; let got = null;
      for (const [w, d] of [...FOC.playBig, [20, 14], [14, 20], [18, 12], [12, 18], [14, 10], [10, 14]]) {
        const b = place(w, d, (c, q) => c === G.FREE && dDong[q] >= M2C(Pl.balcony) && dCar[q] >= M2C(Pl.road) && dLane[q] >= M2C(2.5) && dOut[q] >= M2C(Pl.road),
          (r, x, y) => (dDong[cj(y) * nx + ci(x)] <= M2C(Pl.watch + 6) && placed.every((p) => Math.hypot(p[0] - x, p[1] - y) > 50) ? -meanDoor(x, y, g) - (deck[cj(y) * nx + ci(x)] ? 0 : 2) : -Infinity));
        if (b) { got = b; break; }
      }
      if (!got) continue;
      pave(got.r, G.PLAY, LAY.play, 'play', (c) => c === G.FREE); placed.push([(got.r[0] + got.r[2]) / 2, (got.r[1] + got.r[3]) / 2]); yards.push({ kind: 'play', r: got.r, label: `어린이놀이터 ${k + 1}`, doors: g.length });
    }
    refresh();
    const padA = yards.filter((y) => y.kind === 'play').reduce((s, y) => s + (y.r[2] - y.r[0]) * (y.r[3] - y.r[1]), 0);
    say('프로그램', `어린이놀이터 ${placed.length}곳 (놀이 바닥 ${Math.round(padA)}㎡, 둘레 녹지·보호자 자리 포함 목표 ${Math.round(total)}㎡)을 현관 무리마다 가깝게`, PLAN.play.basis); }
  // 주민운동시설: 발코니 10m, 커뮤니티센터·광장 가까이
  { const Ft = PLAN.fitness.v, anchor = comm ? comm.r : plaza ? plaza.r : null;
    const b = place(Ft.w, Ft.d, (c, q) => c === G.FREE && dDong[q] >= M2C(10), (r, x, y) => (anchor ? -gapTo(r, anchor) : 0) - 0.2 * meanDoor(x, y)) || place(Ft.d, Ft.w, (c, q) => c === G.FREE && dDong[q] >= M2C(10), (r, x, y) => (anchor ? -gapTo(r, anchor) : 0) - 0.2 * meanDoor(x, y));
    if (b) { pave(b.r, G.YARD, LAY.fit, 'fitness', (c) => c === G.FREE); yards.push({ kind: 'fitness', r: b.r, label: '주민운동시설' }); say('프로그램', '주민운동시설을 커뮤니티센터 가까이, 발코니에서 10m 넘게', PLAN.fitness.basis); refresh(); } }

  // 커뮤니티 정원: 커뮤니티센터 앞 잔디 정원을 사이에 두고 아치 회랑 2층 티하우스(HD-FAC-007, 16×8m, 주민 카페). 건축물이라 건축면적·동 이격 검사를 받음
  //   센터와 8~16m 떨어져 마주 보게 (가운데가 정원), 발코니에서 12m, 대지 경계 3m
  if (comm) { const T = { w: 16, d: 8 }, ap = 1.5; /* 사례 추정 12×6m를 4/3배: 24×14m 커뮤니티센터와 정원을 사이에 두고 마주 보는 짝 건물로 읽히게 */ let got = null; const cc = [(comm.r[0] + comm.r[2]) / 2, (comm.r[1] + comm.r[3]) / 2];
    for (const [w, d] of [[T.w, T.d], [T.d, T.w]]) { const b = place(w + 2 * ap, d + 2 * ap, (c, k) => c === G.FREE && dDong[k] >= M2C(12) && dOut[k] >= M2C(3), (r) => { const g = gapTo(r, comm.r); return g < 8 || g > 18 ? -Infinity : -Math.abs(g - 11); }); if (b) { got = { r: [b.r[0] + ap, b.r[1] + ap, b.r[2] - ap, b.r[3] - ap], ap: b.r }; break; } }
    if (got) { pave(got.ap, G.WALK, LAY.yard, 'apron', (c) => c === G.FREE); stamp(got.r, G.NEWB);
      const tc = [(got.r[0] + got.r[2]) / 2, (got.r[1] + got.r[3]) / 2], longX = got.r[2] - got.r[0] >= got.r[3] - got.r[1];
      const face = longX ? [0, Math.sign(cc[1] - tc[1]) || 1] : [Math.sign(cc[0] - tc[0]) || 1, 0];   // 아치 정면은 커뮤니티센터(정원) 쪽
      newBuildings.push({ r: got.r, name: '커뮤니티 티하우스', floors: 2, asset: 'archTeahouse', face });
      // 두 건물 사이 잔디 정원 (나무 무리를 넣지 않고 정자목 한 그루 + 곡선 벤치)
      const t = got.r, c = comm.r, sepY = Math.max(c[1] - t[3], t[1] - c[3]) >= Math.max(c[0] - t[2], t[0] - c[2]);
      cGarden = sepY ? [Math.max(c[0], t[0]), (t[3] < c[1] ? t[3] : c[3]) + ap, Math.min(c[2], t[2]), (t[3] < c[1] ? c[1] : t[1]) - ap]
        : [(t[2] < c[0] ? t[2] : c[2]) + ap, Math.max(c[1], t[1]), (t[2] < c[0] ? c[0] : t[0]) - ap, Math.min(c[3], t[3])];
      if (cGarden[2] - cGarden[0] < 4 || cGarden[3] - cGarden[1] < 4) cGarden = null;
      say('프로그램', `커뮤니티센터 앞 정원 건너편에 주민 카페 티하우스 2층 ${T.w * T.d * 2}㎡ (건축물, 아치 정면이 정원 쪽)`, '실무 관행: 커뮤니티 정원 · 서울 주거만족도 휴게 .278'); refresh(); } }
  // 보호자 쉼터 마당: 곡선 캐노피 티하우스(HD-FAC-006, 14×5m). 놀이마당 옆에서 아이를 지켜보며 쉬는 자리
  //   놀이 중심안은 놀이마당마다 하나씩 (가까운 놀이마당부터)
  for (let k = 0; k < FOC.canopy; k++) { const plays = yards.filter((y) => y.kind === 'play' && !y.watched); let got = null, by = null;
    if (plays.length) for (const [w, d] of [[17, 8], [8, 17], [16, 7], [7, 16]]) { const b = place(w, d, (c, q) => c === G.FREE && dDong[q] >= M2C(8) && dOut[q] >= M2C(4), (r) => -Math.min(...plays.map((p) => gapTo(r, p.r)))); if (b && Math.min(...plays.map((p) => gapTo(b.r, p.r))) <= 25) { got = b; by = plays.reduce((a, p) => (gapTo(b.r, p.r) < gapTo(b.r, a.r) ? p : a)); break; } }
    if (!got) break;
    by.watched = true; pave(got.r, G.YARD, LAY.yard, 'canopy', (c) => c === G.FREE); yards.push({ kind: 'canopy', r: got.r, label: '보호자쉼터' }); refresh(); say('프로그램', '놀이마당 옆 25m 안에 보호자 쉼터(곡선 캐노피)', '실무 관행: 놀이터 보호자 시선 확보 · CPTED 자연감시'); }
  // 휴게정원·텃밭: 이미 놓은 마당들과 멀리 떨어진 빈 띠에 (프로그램이 한 띠에 몰리지 않게). 발코니에서 8m 넘게
  { const cen = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], spread = (x, y) => Math.min(40, ...yards.map((q) => { const c = cen(q.r); return Math.hypot(c[0] - x, c[1] - y); }));
    const GARDEN = { rest: ['rest', '휴게정원', [[16, 10], [10, 16], [12, 8], [8, 12]], '서울 주거만족도 경로계수: 녹지 .358 · 휴게 .278'], kitchen: ['kitchen', '텃밭', [[14, 8], [8, 14], [10, 6]], '서울특별시 건축 조례 (공동 텃밭 면적의 1/2을 조경시설 면적에 산입)'] };
    for (const [kind, label, sizes, basis] of FOC.gardens.map((k) => GARDEN[k])) {
      let got = null;
      for (const [w, d] of sizes) { const b = place(w, d, (c, q) => c === G.FREE && dDong[q] >= M2C(8) && dOut[q] >= M2C(6), (r, x, y) => spread(x, y) - 0.25 * meanDoor(x, y)); if (b) { got = b; break; } }
      if (got) { pave(got.r, G.YARD, LAY.yard, kind, (c) => c === G.FREE); yards.push({ kind, r: got.r, label }); say('프로그램', `${label}을 다른 마당과 떨어진 띠에 (프로그램을 한곳에 몰지 않음)`, basis); refresh(); } } }

  // ================================================================ ② 보행 뼈대
  const isNet = (c) => c === G.LANE || c === G.ROAD || c === G.PLAZA || c === G.WALK || c === G.TRAIL || c === G.YARD;
  const walkOver = (c) => c === G.FREE;
  // 마당(놀이터·운동·커뮤니티)과 보행 쪽문을 가장 가까운 길로
  const connect = (r, role) => { const src = (c0, c) => { const i = c % nx, j = (c - i) / nx, x = cx(i), y = cy(j); return x > r[0] - 1.6 && x < r[2] + 1.6 && y > r[1] - 1.6 && y < r[3] + 1.6 && !(x > r[0] && x < r[2] && y > r[1] && y < r[3]); };
    const rt = route(src, (c, k) => isNet(c) && !(cx(k % nx) > r[0] - 2 && cx(k % nx) < r[2] + 2 && cy((k / nx) | 0) > r[1] - 2 && cy((k / nx) | 0) < r[3] + 2), walkW / 2, 0, { srcAny: true, turn: 8, reuse: 1 });
    if (rt && rt.len < 120) { lay(rt.pts, walkW, G.WALK, LAY.walk, role, walkOver); refresh(); return true; } return false; };
  for (const y of yards) if (y.kind === 'play' || y.kind === 'fitness' || y.kind === 'rest' || y.kind === 'kitchen' || y.kind === 'canopy') { connect(y.r, 'yard-link'); }
  for (const nb of newBuildings) if (nb.asset) connect([nb.r[0] - 2, nb.r[1] - 2, nb.r[2] + 2, nb.r[3] + 2], 'yard-link');
  if (comm) { const a = yards.find((y) => y.kind === 'community'); connect([a.r[0] - 2, a.r[1] - 2, a.r[2] + 2, a.r[3] + 2], 'yard-link'); }
  // 동 앞면(발코니 쪽) 보행로에서 맞은편 길까지 샛길: 동 사이 띠를 가로지름
  let cross = 0;
  for (const d of dongs) { const f = d.front, mid = f.longX ? [(d.ring[0] + d.ring[2]) / 2, f.out > 0 ? d.ring[3] - walkW / 2 : d.ring[1] + walkW / 2] : [f.out > 0 ? d.ring[2] - walkW / 2 : d.ring[0] + walkW / 2, (d.ring[1] + d.ring[3]) / 2];
    const src = (c0, c) => { const i = c % nx, j = (c - i) / nx; return Math.abs(cx(i) - mid[0]) < 0.8 && Math.abs(cy(j) - mid[1]) < 0.8; }, own = [d.ring[0] - 1, d.ring[1] - 1, d.ring[2] + 1, d.ring[3] + 1];
    const rt = route(src, (c, k) => (c === G.LANE || c === G.PLAZA || c === G.TRAIL || c === G.ROAD) || (c === G.WALK && !inRect(own)(0, k)), walkW / 2, 0, { srcAny: true, turn: 10, reuse: 1 });
    if (rt && rt.len < 60 && rt.len > 3) { lay(rt.pts, walkW, G.WALK, LAY.walk, 'cross', walkOver); cross += 1; refresh(); } }
  // 보행 쪽문(도면 객체)에서 가장 가까운 길로
  const pedGates = (model.objects || []).filter((o) => !o.deleted && o.type === 'pedgate').map((o) => toL([o.x, o.y]));
  for (const o of (model.objects || []).filter((q) => !q.deleted && q.type === 'pedgate')) { const p = toL([o.x, o.y]); objects.push({ type: 'pedgate', label: o.label || '보행쪽문', x: p[0], y: p[1], w: o.w, d: o.d, rot: (o.rot || 0) - (th * 180) / Math.PI }); }
  for (const p of pedGates) { const src = (c0, c) => { const i = c % nx, j = (c - i) / nx; return c0 !== G.OUT && Math.abs(cx(i) - p[0]) < 2.6 && Math.abs(cy(j) - p[1]) < 2.6; };
    const rt = route(src, (c) => isNet(c), walkW / 2, 0, { srcAny: true, turn: 6, reuse: 1 });
    if (rt) { const g0 = [snap(p[0]) + CELL / 2, snap(p[1]) + CELL / 2], s0 = rt.pts[0];   // 쪽문 자리(경계)에서 경로 시작점까지 ㄱ자로 잇고, 쪽문 앞은 3m 마당
      lay([g0, [g0[0], s0[1]], ...rt.pts], walkW, G.WALK, LAY.walk, 'gate-link', (c) => c === G.FREE); pave([g0[0] - 1.5, g0[1] - 1.5, g0[0] + 1.5, g0[1] + 1.5], G.WALK, LAY.walk, 'gate-link', (c) => c === G.FREE); } }
  refresh();
  // 외곽 순환 산책로: 경계 안쪽 띠를 따라 한 바퀴 (네 모퉁이를 차례로 이음). 이미 있는 길은 같이 씀
  { const D = PLAN.edge.v + 2.5, band = (c) => { const m = dOut[c] * CELL; return Math.abs(m - D) < 1.5 ? -0.55 : Math.min(3, Math.abs(m - D) * 0.25); };
    const okc = (c) => !hard(cls[c]) && dHard[c] > M2C(1) && dOut[c] >= M2C(D - 1);
    const corner = (tx, ty) => { let b = -1, bd = Infinity; for (let j = 0; j < ny; j += STEP) for (let i = 0; i < nx; i += STEP) { const c = j * nx + i; if (!okc(c) || Math.abs(dOut[c] * CELL - D) > 1.5) continue; const d = Math.hypot(cx(i) - tx, cy(j) - ty); if (d < bd) { bd = d; b = c; } } return b; };
    const cs4 = [corner(bx0, by0), corner(bx1, by0), corner(bx1, by1), corner(bx0, by1)].filter((c) => c >= 0); let L = 0;
    for (let k = 0; k < cs4.length; k++) { const a = cs4[k], b = cs4[(k + 1) % cs4.length];
      const rt = route((c0, c) => c === a, (c0, c) => c === b, walkW / 2, 0, { srcAny: true, turn: 6, reuse: 0.95, walkNet: true, band, midW: 0 }); if (rt) L += lay(rt.pts, walkW, G.TRAIL, LAY.trail, 'trail', walkOver); }
    refresh();
    if (L) say('보행', `외곽 순환 산책로 ${Math.round(L)}m (마사토 ${walkW}m)`, '권순정 외 2017 (개선 뒤 가장 잘 만들었다고 꼽은 곳: 순환 산책로)'); }
  say('보행', `동 앞면 보행로에서 맞은편 길까지 샛길 ${cross}곳, 마당·쪽문은 가장 가까운 길로`, 'Gehl 희망선 · 우회율 1.5 이하 목표');

  // ================================================================ 시설 (마당 키트 v0)
  // 에셋을 고른 시설: asset = glb.js 키 (없으면 종류 기본 모형). 크기는 에셋 실제 크기
  const put = (type, label, x, y, w, d, o = {}) => objects.push({ type, label, x, y, w, d, rot: 0, ...o });
  const benchAt = (x, y, rot) => put('bench', '등의자', x, y, 1.8, 0.6, { rot });
  let playN = 0;
  for (const y of yards) {
    const [x0, y0, x1, y1] = y.r, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, w = x1 - x0, d = y1 - y0, along = w >= d;
    const L = (t, u) => (along ? [x0 + w * t, y0 + d * u] : [x0 + w * u, y0 + d * t]);   // 긴 쪽 t, 짧은 쪽 u (0~1)
    if (y.kind === 'play') {
      playN += 1;
      if (playN % 2 === 1) {   // 그물 놀이탑 마당: 큰 그물 조합놀이대 + 놀이 조형 + 차양 돛 아래 보호자 자리
        put('play', '그물조합놀이대', ...L(0.3, 0.5), 6, 6, { asset: 'netTower', h: 9.5 });
        put('play', '놀이조형', ...L(0.66, 0.32), along ? 4 : 2, along ? 2 : 4, { asset: 'ribbedPlay', h: 2.6 });
        put('canopy', '차양돛', ...L(0.86, 0.68), 4.4, 4.4, { h: 3.6 });
      } else {                 // 놀이탑 마당: 조합놀이대 + 배 놀이대 + 흔들놀이 + 그늘쉼터
        put('play', '조합놀이대', ...L(0.3, 0.5), along ? 9.8 : 5.3, along ? 5.3 : 9.8);
        put('play', '배놀이대', ...L(0.68, 0.3), along ? 3.4 : 2.1, along ? 2.1 : 3.4);
        put('play', '흔들놀이', ...L(0.62, 0.72), 0.9, 0.6); put('play', '흔들놀이', ...L(0.72, 0.72), 0.9, 0.6);
        put('shelter', '그늘쉼터', ...L(0.89, 0.5), 3.9, 3.9);
      }
      for (const t of [0.2, 0.5]) { const a = L(t, 0), b = L(t, 1); benchAt(a[0] + (along ? 0 : 0.6), a[1] + (along ? 0.6 : 0), along ? 0 : 90); benchAt(b[0] - (along ? 0 : 0.6), b[1] - (along ? 0.6 : 0), along ? 180 : 270); }   // 둘레 보호자 자리 (놀이를 향함)
      texts.push({ x: mx - 3, y: y0 + 1.2, h: 0.9, s: '어린이놀이터' });
    } else if (y.kind === 'fitness') {
      ['허리돌리기', '파도타기', '역기올리기', '달리기운동', '어깨유연성운동'].forEach((nm, k) => put('fitness', nm, ...L((k + 0.5) / 5, 0.5), 1.2, 1.9));
      texts.push({ x: mx - 3, y: y0 + 0.8, h: 0.9, s: '주민운동시설' });
    } else if (y.kind === 'canopy') {
      put('canopy', '곡선캐노피쉼터', ...L(0.5, 0.5), along ? 14 : 5, along ? 5 : 14, { asset: 'canopyTeahouse', h: 3.2 });
    } else if (y.kind === 'rest') {   // 휴게정원: 쇄석 마당에 문형 파고라 + 유리 다실 + 자연석 무리 + 등의자
      put('shelter', '문형파고라', ...L(0.14, 0.5), along ? 3.6 : 4.8, along ? 4.8 : 3.6, { asset: 'portalPergola', h: 3.2 });
      put('pavilion', '유리다실', ...L(0.42, 0.5), 4, 4, { asset: 'glassTeahouse', h: 4.4 });
      put('rock', '자연석무리', ...L(0.74, 0.36), along ? 5.5 : 3, along ? 3 : 5.5, { asset: 'mossyRocks', h: 2 });
      benchAt(...L(0.62, 0.86), along ? 180 : 270); benchAt(...L(0.85, 0.86), along ? 180 : 270);
      texts.push({ x: mx - 2, y: y0 + 0.8, h: 0.9, s: '휴게정원' });
    } else if (y.kind === 'kitchen') {   // 텃밭: 철판 텃밭 상자를 줄지어 + 평상
      const n = Math.max(2, Math.floor(((along ? w : d) - 4) / 2.8));
      for (let k = 0; k < n; k++) for (const u of [0.28, 0.72]) put('garden', '텃밭상자', ...L((k + 0.5) * 2.8 / (along ? w : d) + 0.04, u), along ? 2.1 : 1.9, along ? 1.9 : 2.1);
      put('framebench', '평상', ...L(0.9, 0.5), 2.4, 2.4);
      texts.push({ x: mx - 1, y: y0 + 0.6, h: 0.9, s: '텃밭' });
    } else if (y.kind === 'community') {
      texts.push({ x: x0 + 1, y: my + 1.5, h: 1.1, s: '커뮤니티센터' }, { x: x0 + 1, y: my, h: 0.8, s: '경로당 · 어린이집' }, { x: x0 + 1, y: my - 1.2, h: 0.8, s: '작은도서관 · 다함께돌봄센터' }, { x: x0 + 1, y: my - 2.4, h: 0.8, s: `${PLAN.community.v.floors}F` });
    } else if (y.kind === 'plaza') {
      // 광장: 소방차가 지나는 자리(차로였던 칸)는 비우고, 남은 가장 큰 칸에 반사 수조 + 앉음벽, 둘째 칸에 파빌리온, 나머지 가장자리에 2×2m 식재대 녹음수 (그늘 50% 목표)
      const av = new Uint8Array(N); eachCell(y.r, (c) => { if (cls[c] === G.PLAZA && !laneUnder[c]) av[c] = 1; });
      const take = () => { const b = maxRect(av); if (!b || b.ar * CELL * CELL < 30) return null; for (let j = b.j0; j < b.j1; j++) for (let i = b.i0; i < b.i1; i++) av[j * nx + i] = 0; return [gx0 + b.i0 * CELL, gy0 + b.j0 * CELL, gx0 + b.i1 * CELL, gy0 + b.j1 * CELL]; };
      const pit = (x, yy) => { const r = [snap(x) - 1, snap(yy) - 1, snap(x) + 1, snap(yy) + 1]; if (!allIn(r, (c, k) => c === G.PLAZA && !laneUnder[k])) return; stamp(r, G.FREE); plazaTrees.push([snap(x), snap(yy)]); };
      const q1 = take(), q2 = take();
      if (q1) { const [a0x, a0y, a1x, a1y] = q1, lw = a1x - a0x, ld = a1y - a0y, al = lw >= ld, long = al ? lw : ld, short = al ? ld : lw, cxq = (a0x + a1x) / 2, cyq = (a0y + a1y) / 2;
        if (long >= 10 && short >= 7) { const pl = Math.min(12, long - 4), off = short >= 10 ? -short * 0.14 : short >= 8 ? -(short / 2 - 2.6) : 0;
          put('pond', '반사수조', al ? cxq : cxq + off, al ? cyq + off : cyq, al ? pl : 3.6, al ? 3.6 : pl, { asset: 'mirrorPond', h: 0.4 });
          if (short >= 10) for (const t of [-0.25, 0.25]) put('seatwall', '앉음벽', al ? cxq + pl * t : cxq + off + 3.4, al ? cyq + off + 3.4 : cyq + pl * t, al ? 3 : 0.5, al ? 0.5 : 3);
          if (short >= 8) for (let t = 2.5; t <= long - 2.5; t += 5) pit(al ? a0x + t : a1x - 2.5, al ? a1y - 2.5 : a0y + t); }
        else if (short >= 5) for (let t = 2.5; t <= long - 2.5; t += 5) pit(al ? a0x + t : cxq, al ? cyq : a0y + t); }
      if (q2) { const [a0x, a0y, a1x, a1y] = q2, lw = a1x - a0x, ld = a1y - a0y, cxq = (a0x + a1x) / 2, cyq = (a0y + a1y) / 2;
        if (Math.min(lw, ld) >= 6 && Math.max(lw, ld) >= 15) { put('canopy', '곡선캐노피쉼터', cxq, cyq, lw >= ld ? 14 : 5, lw >= ld ? 5 : 14, { asset: 'canopyTeahouse', h: 3.2 }); }
        else if (Math.min(lw, ld) >= 6 && Math.max(lw, ld) >= 7) { put('pavilion', '파빌리온', cxq, cyq, lw >= ld ? 4 : 3, lw >= ld ? 3 : 4, { asset: 'slatPavilion', h: 3.6 });
          if (Math.min(lw, ld) >= 10) for (const [px, py] of [[a0x + 2.5, a0y + 2.5], [a1x - 2.5, a0y + 2.5], [a0x + 2.5, a1y - 2.5], [a1x - 2.5, a1y - 2.5]]) pit(px, py); }
        else if (Math.min(lw, ld) >= 5) for (let t = 2.5; t <= Math.max(lw, ld) - 2.5; t += 5) pit(lw >= ld ? a0x + t : cxq, lw >= ld ? cyq : a0y + t); }
      texts.push({ x: mx - 2, y: my, h: 1.2, s: '중앙광장' });
    }
  }
  if (shops.length || comm) objects.push({ type: 'firezone', label: '소방차전용구역', x: 0, y: 0, w: 12, d: 6, rot: 0, pending: true });
  // 남는 전용구역(상가·커뮤니티센터)은 가장 가까운 차로 위에
  { const extra = [...shops.map((s) => [(s.bb.x0 + s.bb.x1) / 2, (s.bb.y0 + s.bb.y1) / 2]), ...(comm ? [[(comm.r[0] + comm.r[2]) / 2, (comm.r[1] + comm.r[3]) / 2]] : [])]; objects.splice(objects.findIndex((o) => o.pending), 1);
    for (const p of extra) { let b = null, bd = Infinity; for (let j = 0; j < ny; j += 2) for (let i = 0; i < nx; i += 2) { const c = j * nx + i; if (cls[c] !== G.LANE || (plaza && gapTo([cx(i) - 6, cy(j) - 6, cx(i) + 6, cy(j) + 6], plaza.r) < 2)) continue; const d = Math.hypot(cx(i) - p[0], cy(j) - p[1]);   // 광장 바로 옆에는 표시하지 않음
      if (d < bd && !objects.some((o) => o.type === 'firezone' && Math.hypot(o.x - cx(i), o.y - cy(j)) < 14)) { for (const [hw2, hd2] of [[6, 3], [3, 6]]) { let okk = true; eachCell([cx(i) - hw2, cy(j) - hd2, cx(i) + hw2, cy(j) + hd2], (q) => { if (cls[q] !== G.LANE) okk = false; }); /* 광장 바닥에는 표시하지 않음 */ if (okk) { bd = d; b = [cx(i), cy(j), hw2 * 2, hd2 * 2]; break; } } } }
      if (b) objects.push({ type: 'firezone', label: '소방차전용구역', x: snap(b[0]), y: snap(b[1]), w: b[2], d: b[3], rot: 0 }); } }

  // ================================================================ ⑤ 식재 v0
  const trees = [], treeCell = (x, y) => cj(y) * nx + ci(x), plantable = (c) => cls[c] === G.FREE || cls[c] === G.BED, shrubMask = new Uint8Array(N);
  const areaOf = (r) => (r[2] - r[0]) * (r[3] - r[1]);
  const dPave = cheb((c) => c !== G.FREE && c !== G.BED && c !== G.OUT), dBld = cheb((c) => c === G.BLDG || c === G.NEWB);
  const clearOf = (x, y, r) => trees.every((t) => Math.hypot(t.x - x, t.y - y) >= (t.r + r) * 0.75);
  const addTree = (key, x, y, role, o = {}) => { const s = SP[key], c = treeCell(x, y); if (c < 0 || c >= N || !plantable(c)) return false; if (s[5] && deck[c]) return false; if (dBld[c] < M2C(Math.max(2, s[2] * 0.8)) || dPave[c] < 2 || dOut[c] * CELL < Math.max(1, s[2] * 0.6) || !clearOf(x, y, s[2])) return false;
    trees.push({ type: s[4] ? 'conifer' : 'tree', label: s[0], spec: s[1], r: s[2], h: s[3], evergreen: !!s[4], x, y, role, isNew: true, ...o }); return true; };
  // 기존 수목: 새 식재지 위에 있고 지하주차장 굴착 자리가 아니면 그대로
  let kept = 0, lost = 0, lostDeck = 0;
  for (const o of model.objects || []) { if (o.deleted || o.cat !== 'tree') continue; const p = toL([o.x, o.y]), c = treeCell(p[0], p[1]);
    if (c >= 0 && c < N && plantable(c) && !deck[c] && dPave[c] >= 2 && dBld[c] >= M2C(2)) { trees.push({ type: o.type, label: o.label, spec: o.spec, r: o.r || 2, h: o.h || 6, evergreen: !!o.evergreen, x: p[0], y: p[1], role: 'keep', isNew: false }); kept += 1; }
    else { lost += 1; if (c >= 0 && c < N && deck[c]) lostDeck += 1; } }
  // 가로수: 줄기 차로·동 앞 진입로 양옆, 일정 간격으로 줄 맞춤
  const alleeGap = PLAN.allee.v;
  for (const p of paving) { if (p.role !== 'trunk' && p.role !== 'access' && p.role !== 'link') continue; const [x0, y0, x1, y1] = p.r, alongX = x1 - x0 >= y1 - y0, L = alongX ? x1 - x0 : y1 - y0, n = Math.floor(L / alleeGap);
    for (let k = 0; k <= n; k++) for (const sg of [-1, 1]) { const s = (alongX ? x0 : y0) + (L - n * alleeGap) / 2 + k * alleeGap, off = sg * 1.5; const x = alongX ? s : (sg < 0 ? x0 : x1) + off, y = alongX ? (sg < 0 ? y0 : y1) + off : s; addTree(p.role === 'trunk' ? 'zelkova' : 'fringe', x, y, 'allee'); } }
  for (const [x, y] of plazaTrees) addTree('zelkova', x, y, 'plaza');   // 광장 식재대
  // 커뮤니티 정원: 잔디 한가운데 정자목(느티나무) 한 그루, 그 그늘 옆에 곡선 리브 벤치 (소규모 정원 템플릿: 정자목 약 1주)
  if (cGarden) { const [x0, y0, x1, y1] = cGarden, alongX = x1 - x0 >= y1 - y0, gx = (x0 + x1) / 2, gy = (y0 + y1) / 2, off = Math.min(4, ((alongX ? x1 - x0 : y1 - y0) / 2) - 3);
    addTree('zelkova', alongX ? gx - off : gx, alongX ? gy : gy - off, 'garden');
    objects.push({ type: 'bench', label: '곡선벤치', x: alongX ? gx + off * 0.6 : gx, y: alongX ? gy : gy + off * 0.6, w: alongX ? 7 : 2.4, d: alongX ? 2.4 : 7, rot: 0, asset: 'ribbedBench', h: 0.45 }); }
  // 정문 진입부: 진입 도로 양옆에 큰 소나무 (단지의 얼굴, 자연지반)
  for (const sg of [-1, 1]) for (const a of [3, 9, 15]) { const b = box(a, a, sg * (roadW / 2 + sd + 2.5), sg * (roadW / 2 + sd + 2.5)); addTree('pineTall', b[0], b[1], 'gate') || addTree('pine', b[0], b[1], 'gate'); }
  // 산책로 안쪽에 벚나무 줄 (걷는 경험)
  for (const p of paving) { if (p.role !== 'trail') continue; const [x0, y0, x1, y1] = p.r, alongX = x1 - x0 >= y1 - y0, L = alongX ? x1 - x0 : y1 - y0; if (L < 12) continue;
    const inSg = alongX ? ((y0 + y1) / 2 < (by0 + by1) / 2 ? 1 : -1) : ((x0 + x1) / 2 < (bx0 + bx1) / 2 ? 1 : -1);
    for (let t = 5; t < L - 3; t += 9) { const x = alongX ? x0 + t : (inSg > 0 ? x1 + 1.8 : x0 - 1.8), y = alongX ? (inSg > 0 ? y1 + 1.8 : y0 - 1.8) : y0 + t; addTree('cherry', x, y, 'trail'); } }
  // 마당 녹음수: 광장 네 모퉁이 바깥과 놀이터 남·서쪽 (여름 그늘)
  for (const y of yards) { const [x0, y0, x1, y1] = y.r;
    if (y.kind === 'plaza') for (const [x, yy] of [[x0 - 2, y0 - 2], [x1 + 2, y0 - 2], [x0 - 2, y1 + 2], [x1 + 2, y1 + 2], [(x0 + x1) / 2, y1 + 2.5], [(x0 + x1) / 2, y0 - 2.5]]) addTree('hack', x, yy, 'plaza') || addTree('zelkova', x, yy, 'plaza');
    if (y.kind === 'play' || y.kind === 'fitness') for (let x = x0 + 2; x < x1; x += 6) { addTree('zelkova', x, y0 - 2, 'shade'); addTree('cherry', x, y1 + 2, 'shade'); }
    if (y.kind === 'rest') for (const [x, yy, sp] of [[x0 - 1.8, y0 - 1.8, 'crape'], [x1 + 1.8, y0 - 1.8, 'maple'], [x0 - 1.8, y1 + 1.8, 'dogwood'], [x1 + 1.8, y1 + 1.8, 'crape'], [(x0 + x1) / 2, y1 + 2.2, 'pine']]) addTree(sp, x, yy, 'garden'); }
  // 경계 수림: 경계 안쪽에 상록(스트로브잣·전나무) 엇갈려 두 줄
  for (let j = 2; j < ny; j += 2) for (let i = 2; i < nx; i += 2) { const c = j * nx + i, m = dOut[c] * CELL; if (!plantable(c)) continue;
    if (Math.abs(m - 1.5) < 0.26 && hash(`${seed}:edge:${i}:${j}`, 'p') < 0.2) addTree(hash(`${seed}:edge:${i}:${j}`, 's') < 0.6 ? 'strobus' : 'fir', cx(i), cy(j), 'edge'); }
  // 군식: 식재지 가장자리(길·마당에서 2~7m)에 3·5·7주 무리 (꽃나무·단풍 + 상록), 넓은 띠 가운데(7m 넘게 떨어진 곳)는 잔디마당으로 비워 둠
  //   무리 가운데는 8m 격자 + 결정론 난수, 무리 안은 부등변으로 흩음 (자연형 배식)
  const GROUP = [['cherry', 'cherry', 'cherry', 'maple', 'maple'], ['dogwood', 'dogwood', 'dogwood', 'cornel', 'cornel'], ['pine', 'pine', 'pine'], ['acer', 'acer', 'acer', 'katsura', 'katsura'], ['fringe', 'fringe', 'fringe', 'yew', 'yew'], ['pine', 'pine', 'pine', 'yew', 'yew', 'maple', 'maple']];
  const inGarden = (c) => { if (!cGarden) return false; const x = cx(c % nx), y = cy((c / nx) | 0); return x > cGarden[0] && x < cGarden[2] && y > cGarden[1] && y < cGarden[3]; };
  const LAWN = M2C(7), isLawn = (c) => cls[c] === G.FREE && (dPave[c] > LAWN && dOut[c] > M2C(8) || inGarden(c));
  for (let j = 8; j < ny; j += FOC.grp) for (let i = 8; i < nx; i += FOC.grp) { const key = `${seed}:grp:${i}:${j}`, x = cx(i) + (hash(key, 'x') - 0.5) * 6, y = cy(j) + (hash(key, 'y') - 0.5) * 6, c = treeCell(x, y);
    if (c < 0 || c >= N || cls[c] !== G.FREE || dPave[c] < M2C(2) || isLawn(c) || hash(key, 'p') < 0.12) continue;
    const g = GROUP[Math.floor(hash(key, 'g') * GROUP.length)], a0 = hash(key, 'a') * Math.PI * 2;
    g.forEach((sp, k) => { const a = a0 + k * 2.4, rr = k === 0 ? 0 : 1.6 + SP[sp][2] * (0.9 + 0.5 * hash(key + k, 'r')), tx = x + Math.cos(a) * rr, ty = y + Math.sin(a) * rr, tc = treeCell(tx, ty); if (tc >= 0 && tc < N && !isLawn(tc)) addTree(sp, tx, ty, 'group'); }); }
  // 관목 띠: 동 식재대 바깥줄, 진입로 옆
  { const dEdge = cheb((c) => c !== G.BED && c !== G.BLDG);   // 식재대 바깥 1m (출입 계단 자리는 포장이라 빠짐)
    for (const r of rectsOf0((c0, c) => c0 === G.BED && dEdge[c] <= M2C(1))) shrubs.push({ r, sp: '회양목', per: 9 }); }
  // 관목 띠 (계절감): 진입로·줄기 차로 옆, 샛길 옆, 마당 둘레. bloom: 3D에서 꽃·단풍 색으로 (계획안 표현)
  //   띠 사각형 가운데 심을 수 있는 칸만 남김 (길·마당과 겹치는 조각은 빠짐)
  const band = (r, sp, bloom = true, per = 9) => { const q = r.map(snap); if (q[2] - q[0] < 0.5 || q[3] - q[1] < 0.5) return; const m = new Uint8Array(N); eachCell(q, (c) => { if (cls[c] === G.FREE && !shrubMask[c]) m[c] = 1; });
    for (const rr of rectsOf0((c0, c) => m[c] === 1)) { if (areaOf(rr) < 2) continue; eachCell(rr, (c) => { shrubMask[c] = 1; }); shrubs.push({ r: rr, sp, per, bloom }); } };
  const sides = (r, t, gap = 0) => [[r[0], r[1] - gap - t, r[2], r[1] - gap], [r[0], r[3] + gap, r[2], r[3] + gap + t], [r[0] - gap - t, r[1], r[0] - gap, r[3]], [r[2] + gap, r[1], r[2] + gap + t, r[3]]];
  for (const y of yards) { const sp = { play: '영산홍', fitness: '화살나무', rest: '수국', kitchen: '회양목', plaza: '산철쭉', community: '황매화' }[y.kind]; if (!sp) continue; for (const r of sides(y.r, 2.0, y.kind === 'community' ? 1.5 : 0)) band(r, sp, sp !== '회양목'); }   // 폭 2m: 둥근 관목 군식으로 보임
  for (const p of paving) { const [x0, y0, x1, y1] = p.r, alongX = x1 - x0 >= y1 - y0;
    const sp = p.role === 'access' ? ['사철나무', '사철나무'] : p.role === 'trunk' ? ['회양목', '회양목'] : null; if (!sp) continue;   // 길 옆은 다듬은 생울타리 (초록)
    const t = 1.0;
    band(alongX ? [x0, y0 - t, x1, y0] : [x0 - t, y0, x0, y1], sp[0], false); band(alongX ? [x0, y1, x1, y1 + t] : [x1, y0, x1 + t, y1], sp[1], false); }
  // 그라스(수크령·억새) 무리: 휴게정원 둘레와 산책로 모퉁이에 (가을 이삭). 개별 관목 객체
  const grasses = [];
  const grassAt = (x, y, key) => { for (let k = 0; k < 5; k++) { const gx = x + (hash(key + k, 'x') - 0.5) * 2.4, gy = y + (hash(key + k, 'y') - 0.5) * 2.4, c = treeCell(gx, gy); if (c >= 0 && c < N && cls[c] === G.FREE && !shrubMask[c] && dPave[c] >= 4) grasses.push([gx, gy, hash(key + k, 's') < 0.5 ? '수크령' : '억새']); } };
  for (const y of yards) if (y.kind === 'rest' || y.kind === 'plaza') for (const [x, yy] of [[y.r[0] - 2.5, y.r[1] - 2.5], [y.r[2] + 2.5, y.r[1] - 2.5], [y.r[0] - 2.5, y.r[3] + 2.5], [y.r[2] + 2.5, y.r[3] + 2.5]]) grassAt(x, yy, `${seed}:gr:${y.kind}:${Math.round(x)}:${Math.round(yy)}`);
  { let k = 0; for (const p of paving) { if (p.role !== 'trail') continue; const [x0, y0, x1, y1] = p.r; for (const [x, yy] of [[x0, y0], [x1, y1]]) { k += 1; if (k % 2) grassAt(x + (x < (bx0 + bx1) / 2 ? 2.5 : -2.5), yy + (yy < (by0 + by1) / 2 ? 2.5 : -2.5), `${seed}:gr:trail:${k}`); } } }

  // ================================================================ 도면 모델로 (식재지 = 남은 빈 칸·식재대)
  const rectsOf = rectsOf0;
  function rectsOf0(test) { const out = [], open = new Map();
    for (let j = 0; j < ny; j++) { const runs = []; let i = 0; while (i < nx) { if (!test(cls[j * nx + i], j * nx + i)) { i++; continue; } let k = i; while (k < nx && test(cls[j * nx + k], j * nx + k)) k++; runs.push([i, k]); i = k; }
      const next = new Map(); for (const [a, b] of runs) { const key = `${a}:${b}`, r = open.get(key); if (r) { r[3] = j + 1; next.set(key, r); } else { const q = [a, j, b, j + 1]; out.push(q); next.set(key, q); } } open.clear(); for (const [k2, v] of next) open.set(k2, v); }
    return out.map(([a, j0, b, j1]) => [gx0 + a * CELL, gy0 + j0 * CELL, gx0 + b * CELL, gy0 + j1 * CELL]); }
  const poly = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(toW);
  const mk = (cl, r, layer, extra = {}) => { const pts = poly(r), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return { cls: cl, layer, pts, area: Math.round(areaOf(r) * 100) / 100, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], src: 0, plan: true, ...extra }; };
  const areas = [];
  for (const a of model.areas) if (a.cls === 'boundary' || dongs0.includes(a) || shops0.includes(a)) areas.push(a);
  for (const nb of newBuildings) areas.push(mk('building', nb.r, '계획-주민공동시설', { name: nb.name, floors: nb.floors, ...(nb.asset ? { asset: nb.asset, face: toW(nb.face).map((v, k) => v - toW([0, 0])[k]) } : {}) }));
  for (const p of paving) areas.push(mk('paving', p.r, p.layer, { role: p.role, mat: MAT[p.role] || null }));
  for (const r of rectsOf((c) => c === G.PLAZA)) areas.push(mk('paving', r, LAY.plaza, { role: 'plaza', mat: MAT.plaza }));   // 광장: 수목 식재대(구멍)를 뺀 조각들
  const greens = rectsOf((c) => c === G.FREE || c === G.BED).filter((r) => Math.min(r[2] - r[0], r[3] - r[1]) >= 1);
  for (const r of greens) areas.push(mk('planting', r, '계획-녹지'));
  // 광장 바닥 무늬: 긴 쪽을 가로지르는 짙은 블록 띠 1m를 5m마다 + 테두리 0.5m (식재대는 빼고). 포장 면 위에 겹쳐 그리는 표시 면
  if (plaza) { const [x0, y0, x1, y1] = plaza.r, al = x1 - x0 >= y1 - y0, stripe = (c) => { const i = c % nx, j = (c - i) / nx, x = cx(i), y = cy(j), t = al ? x - x0 : y - y0;
      return (t % 5 >= 2 && t % 5 < 3) || x - x0 < 0.5 || x1 - x < 0.5 || y - y0 < 0.5 || y1 - y < 0.5; };
    for (const r of rectsOf((c0, c) => c0 === G.PLAZA && stripe(c))) areas.push(mk('pattern', r, '계획-포장-무늬', { mat: 'ground:block_dots' })); }
  // 잔디마당 (넓은 띠 가운데): 같은 식재지 위에 겹쳐 그리는 표시 면 (조경면적은 식재지로 한 번만 셈)
  const lawns = rectsOf((c0, c) => isLawn(c)).filter((r) => Math.min(r[2] - r[0], r[3] - r[1]) >= 3);
  for (const r of lawns) areas.push(mk('lawn', r, '계획-잔디마당'));
  let shrubN = 0;
  for (const s of shrubs) { let r = s.r.map(snap); if (s.clip) { let all = true; eachCell(r, (c) => { if (!plantable(c)) all = false; }); if (!all) continue; } if (areaOf(r) < 2) continue;
    const n = Math.round(areaOf(r) * s.per); shrubN += n; areas.push(mk('shrubmass', r, '_관목_Out', { count: n, species: [s.sp], ...(s.bloom ? { bloom: true } : {}) })); }
  let nT = 0, nF = 0;
  const outObjs = [];
  for (const t of trees) { const [x, y] = toW([t.x, t.y]); nT += 1; outObjs.push({ id: `T${String(nT).padStart(3, '0')}`, type: t.type, cat: 'tree', label: t.label, r: t.r, w: 3, d: 3, h: t.h, rot: 0, evergreen: t.evergreen, origin: 'design', x, y, x0: x, y0: y, layer: '_교목_Plant', src: 0, spec: t.spec, role: t.role, kept: !t.isNew }); }
  for (const [gx, gy, sp] of grasses) { const [x, y] = toW([gx, gy]); nF += 1; outObjs.push({ id: `S${String(nF).padStart(3, '0')}`, type: 'shrub', cat: 'shrub', label: sp, r: 0.6, w: 1.2, d: 1.2, h: 1.2, rot: 0, evergreen: false, origin: 'design', x, y, x0: x, y0: y, layer: '_관목_Plant', src: 0 }); }
  const deg = (th * 180) / Math.PI;
  for (const o of objects) { const [x, y] = toW([o.x, o.y]); nF += 1; outObjs.push({ id: `F${String(nF).padStart(3, '0')}`, type: o.type, cat: 'facility', label: o.label, ...(o.asset ? { asset: o.asset } : {}), w: o.w, d: o.d, h: o.h || 1, rot: (o.rot || 0) + deg, evergreen: false, origin: 'design', x, y, x0: x, y0: y, layer: '계획-시설', src: 0 }); }
  const outTexts = [...(model.texts || []).filter((t) => !t.leader && dongs0.some((a) => inPoly([t.x, t.y], a.pts)) || shops0.some((a) => inPoly([t.x, t.y], a.pts))), ...texts.map((t) => { const [x, y] = toW([t.x, t.y]); return { ...t, x, y, layer: '계획-문자' }; })];
  const outStalls = stalls.map((s) => ({ pts: poly(s.r), w: s.w, d: s.d, layer: '주차', src: 0 }));
  const out = { ...model, areas, lines: [], objects: outObjs, texts: outTexts, stalls: outStalls, generated: true };

  // ---- 지표
  const site = polyArea(model.boundary), duty = site * PLAN.ratio.v, plantA = greens.reduce((s, r) => s + areaOf(r), 0);
  const credit = trees.reduce((s, t) => s + creditOf(t), 0), ever = trees.filter((t) => t.evergreen).length;
  const cpa = trees.reduce((s, t) => s + Math.PI * t.r * t.r, 0) / Math.max(1, plantA);
  const paveA = (() => { let n = 0; for (let c = 0; c < N; c++) if (cls[c] > G.BED && cls[c] !== G.NEWB) n++; return n * CELL * CELL; })();
  const metrics = {
    site: Math.round(site), households, planting: Math.round(plantA), plantingRatio: Math.round((plantA / site) * 1000) / 10, paving: Math.round(paveA),
    trees: trees.length, treesKept: kept, treesNew: trees.length - kept, treesRemoved: lost, treesRemovedByDeck: lostDeck, treeCredit: credit, treeNeed: Math.ceil(duty * PLAN.tree.v), evergreenRatio: Math.round((ever / Math.max(1, trees.length)) * 1000) / 10,
    shrubs: shrubN, shrubNeed: Math.ceil(duty * PLAN.shrub.v), cpa: Math.round(cpa * 100) / 100,
    stalls: stalls.length, parkNeed, deckArea: Math.round(deckArea), fireZones: objects.filter((o) => o.type === 'firezone').length, buildings: dongs.length + shops.length + newBuildings.filter((nb) => !nb.asset).length,   // 소방차 전용구역이 필요한 건물 (티하우스 같은 2층 소형 부속 건물 제외)
    playPads: yards.filter((y) => y.kind === 'play').length, plaza: plaza ? Math.round(areaOf(plaza.r)) : 0,
  };
  return { model: out, plan: { anchors: { entrances: [{ x: toW(gate.p)[0] + toW([U[0], U[1]])[0] * 0.5, y: toW(gate.p)[1] + toW([U[0], U[1]])[1] * 0.5 }] }, lawns: lawns.map((r) => poly(r)), theta: th, grid: { x0: gx0, y0: gy0, nx, ny, cell: CELL }, cls, deck, deckRects: deckRects.map((r) => poly(r)), yards: yards.map((y) => ({ ...y, pts: poly(y.r) })), doors: doors.map((d) => toW([d.x, d.y])), removed: removed.map((a) => a.name || null), metrics, log } };
}
