// 구획 계층: 도면 모델 → 격자 → 구획 (포장면·주차구획·차도·보도) → 규칙 배치 (볼라드·보안등)
//
// 도면에 그려지지 않은 "뻔한 것"을 규칙으로 채움. 난수 없이 결정론적: 같은 도면이면 항상 같은 결과.
// 규칙은 세세함보다 말이 안 되는 상황을 피하는 것이 우선:
//   1. 대지 안에서 건물도 녹지도 아닌 곳은 포장면 (잔디가 아님)
//   2. 주차면 앞에는 차가 드나드는 통로가 있음
//   3. 모든 주차 통로는 단지 출입구와 차도로 이어짐 (이어지지 않으면 issues에 기록)
//   4. 차도 옆에 남는 좁은 띠(1m 이하)는 차도에 붙임
//   5. 보행로가 차도와 만나는 좁은 길목(2~9m)에는 볼라드, 보행로 가장자리 녹지에는 보안등
// AI는 쓰지 않음. 출입구 위치처럼 도면에서 알 수 없는 것만 opts(현장 앵커)로 받음.

export const K = { OUT: 0, HARD: 1, BUILDING: 2, PLANTING: 3, STALL: 4, ROAD: 5 };
export const KIND_LABEL = { [K.HARD]: '보도·광장', [K.BUILDING]: '건물', [K.PLANTING]: '녹지', [K.STALL]: '주차구획', [K.ROAD]: '차도' };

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

export function build(model, opts = {}) {
  const cell = opts.cell || 0.5, pad = 2;
  const [ex0, ey0, ex1, ey1] = model.ext;
  const x0 = ex0 - pad, y0 = ey0 - pad, nx = Math.ceil((ex1 - ex0 + 2 * pad) / cell), ny = Math.ceil((ey1 - ey0 + 2 * pad) / cell), N = nx * ny;
  const cls = new Uint8Array(N);
  const ix = (x) => Math.floor((x - x0) / cell), iy = (y) => Math.floor((y - y0) / cell);
  const cx = (i) => x0 + (i + 0.5) * cell, cy = (j) => y0 + (j + 0.5) * cell;
  const inGrid = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny;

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
          const id = j * nx + i; if (!test || test(cls[id])) cls[id] = v;
        }
      }
    }
  };
  fill(model.boundary, K.HARD);
  for (const a of model.areas) if (a.cls === 'planting' || a.cls === 'shrubmass') fill(a.pts, K.PLANTING, (c) => c === K.HARD);
  for (const a of model.areas) if (a.cls === 'building') fill(a.pts, K.BUILDING, (c) => c !== K.OUT);
  const stalls = model.stalls || [];
  for (const s of stalls) fill(s.pts, K.STALL, (c) => c === K.HARD);
  const planted = model.areas.some((a) => a.cls === 'planting');   // 녹지 면이 없는 도면은 포장면을 추정하지 않음
  const walk = (c) => c === K.HARD || c === K.STALL || c === K.ROAD;

  // 여유 폭: 가장 가까운 건물·녹지까지 거리 (m). 대지 밖은 장애물로 보지 않음 (출입구에서 폭이 0이 되지 않게)
  const clear = new Float32Array(N).fill(1e6);
  for (let id = 0; id < N; id++) if (cls[id] === K.BUILDING || cls[id] === K.PLANTING) clear[id] = 0;
  const D1 = cell, D2 = cell * Math.SQRT2;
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

  const issues = [], routes = [], props = [], entrances = [];
  if (planted && stalls.length) {
    // 규칙 2: 주차면 앞 통로. 주차면의 두 짧은 변 중 포장면이 열려 있는 쪽으로 6m
    const AISLE = opts.aisle || 6;
    for (const s of stalls) {
      const p = s.pts, l01 = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), l12 = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
      const ends = l01 <= l12 ? [[p[0], p[1]], [p[2], p[3]]] : [[p[1], p[2]], [p[3], p[0]]];
      const mid = [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2];
      const scored = ends.map(([a, b]) => {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(m[0] - mid[0], m[1] - mid[1]) || 1, u = [(m[0] - mid[0]) / L, (m[1] - mid[1]) / L];
        let sc = 0;
        for (let t = 0.75; t <= AISLE; t += 0.75) { const i = ix(m[0] + u[0] * t), j = iy(m[1] + u[1] * t); if (!inGrid(i, j) || cls[j * nx + i] !== K.HARD && cls[j * nx + i] !== K.ROAD) break; sc += 1; }
        return { a, b, u, sc };
      });
      const best = Math.max(scored[0].sc, scored[1].sc);
      if (best < 3) { s.blocked = true; continue; }   // 앞이 2m도 안 열림
      for (const e of scored) if (e.sc === best) fill([e.a, e.b, [e.b[0] + e.u[0] * AISLE, e.b[1] + e.u[1] * AISLE], [e.a[0] + e.u[0] * AISLE, e.a[1] + e.u[1] * AISLE]], K.ROAD, (c) => c === K.HARD);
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
          if (!walk(c) || (c === K.HARD && clear[v] < MINC)) continue;
          const nd = du + w * (c === K.ROAD ? 0.35 : c === K.STALL ? 3 : 1 + 4 / Math.max(clear[v], 0.5));
          if (nd < dist[v]) { dist[v] = nd; par[v] = u; h.push(nd, v); }
        }
      }
      return { dist, par };
    };
    const edgeCell = (id) => { const i = id % nx, j = (id - i) / nx; return i === 0 || j === 0 || i === nx - 1 || j === ny - 1 || cls[id - 1] === K.OUT || cls[id + 1] === K.OUT || cls[id - nx] === K.OUT || cls[id + nx] === K.OUT; };
    const snap = (x, y, maxR = 40) => {   // 가장 가까운 넓은 포장 칸
      let best = -1, bd = maxR * maxR; const ci = ix(x), cj = iy(y), R = Math.ceil(maxR / cell);
      for (let j = Math.max(0, cj - R); j <= Math.min(ny - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(nx - 1, ci + R); i++) {
        const id = j * nx + i; if (!walk(cls[id]) || clear[id] < 2.5) continue;
        const d = (cx(i) - x) ** 2 + (cy(j) - y) ** 2; if (d < bd) { bd = d; best = id; }
      }
      return best;
    };
    // 규칙 3: 출입구. 현장 앵커(opts.entrances) → 도면 글자(필로티·정문 등) → 없으면 통로에서 가장 가까운 대지 가장자리
    let srcs = (opts.entrances || []).map((e) => snap(e.x, e.y)).filter((v) => v >= 0), how = 'anchor';
    if (!srcs.length) { srcs = (model.texts || []).filter((t) => !t.leader && ENTRY_TEXT.test(String(t.s || ''))).map((t) => snap(t.x, t.y)).filter((v) => v >= 0); how = 'text'; }
    const fromAisle = dijkstra(comps.flat());
    const toEdge = (from) => {   // 대지 가장자리까지 가장 싼 칸
      let best = -1, bd = Infinity;
      for (let id = 0; id < N; id++) if (walk(cls[id]) && clear[id] >= 2.5 && edgeCell(id) && from.dist[id] < bd) { bd = from.dist[id]; best = id; }
      return best;
    };
    if (!srcs.length) { const e = toEdge(fromAisle); if (e >= 0) srcs = [e]; how = 'auto'; }
    if (!srcs.length) issues.push({ rule: 'no-entrance', msg: '차량 출입구를 찾지 못함: 주차 통로가 대지 가장자리와 이어지지 않음' });
    else {
      const tree = dijkstra(srcs), pathCells = new Set();
      const trace = (from, par) => { const line = []; for (let u = from; u >= 0; u = par[u]) { pathCells.add(u); line.push(u); } return line; };
      let lost = 0;
      comps.forEach((cells) => {
        let best = -1, bd = Infinity; for (const c of cells) if (tree.dist[c] < bd) { bd = tree.dist[c]; best = c; }
        if (best < 0) { lost += cells.filter((c) => cls[c] === K.STALL).length; return; }
        routes.push(trace(best, tree.par));
      });
      if (lost) issues.push({ rule: 'stall-unreachable', n: lost, msg: `출입구와 차도로 이어지지 않는 주차면 ${Math.round(lost * cell * cell / 11.5)}칸` });
      // 글자·앵커로 잡은 출입구가 대지 안쪽이면 가장자리까지 잇기
      if (how !== 'auto') { const out = dijkstra(srcs), e = toEdge(out); if (e >= 0 && out.dist[e] > 0) routes.push(trace(e, out.par)); }
      for (const s of srcs) entrances.push({ x: cx(s % nx), y: cy((s - (s % nx)) / nx), how });
      // 경로를 차도 폭(기본 6m)으로 넓힘
      const HW = (opts.roadWidth || 6) / 2, bd = new Float64Array(N).fill(Infinity), q = [...pathCells];
      for (const c of q) bd[c] = 0;
      for (let h = 0; h < q.length; h++) {
        const u = q[h], ui = u % nx, uj = (u - ui) / nx;
        for (const [di, dj, w] of [[1, 0, D1], [-1, 0, D1], [0, 1, D1], [0, -1, D1], [1, 1, D2], [1, -1, D2], [-1, 1, D2], [-1, -1, D2]]) {
          const vi = ui + di, vj = uj + dj; if (!inGrid(vi, vj)) continue; const v = vj * nx + vi;
          if (!walk(cls[v]) || bd[u] + w > HW || bd[u] + w >= bd[v]) continue;
          bd[v] = bd[u] + w; q.push(v);
        }
      }
      for (let id = 0; id < N; id++) if (bd[id] <= HW && cls[id] === K.HARD) cls[id] = K.ROAD;
    }
    // 규칙 4: 차도 옆에 남은 좁은 띠(여유 1m 이하)는 차도에 붙임
    for (let pass = 0; pass < 3; pass++) {
      const add = [];
      for (let id = nx; id < N - nx; id++) if (cls[id] === K.HARD && clear[id] <= 1.0 && (cls[id - 1] === K.ROAD || cls[id + 1] === K.ROAD || cls[id - nx] === K.ROAD || cls[id + nx] === K.ROAD)) add.push(id);
      for (const id of add) cls[id] = K.ROAD;
    }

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
      for (let k2 = 0; k2 < n; k2++) { const t = n === 1 ? 0.5 : k2 / (n - 1); props.push({ type: 'bollard', x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, rule: 'mouth' }); }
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
      const k2 = key(x, y); if (!bucket.has(k2)) bucket.set(k2, []); bucket.get(k2).push([x, y]);
      props.push({ type: 'lamp', x, y, rot: Math.atan2(-side[1], side[0]) * 180 / Math.PI, rule: 'path-edge' });
    }
  }

  const area = {}; for (let id = 0; id < N; id++) if (cls[id]) area[cls[id]] = (area[cls[id]] || 0) + cell * cell;
  const line = (cells) => cells.filter((_, q) => q % 4 === 0 || q === cells.length - 1).map((u) => [cx(u % nx), cy((u - (u % nx)) / nx)]);
  return {
    grid: { x0, y0, nx, ny, cell }, cls, planted, stalls, entrances, issues, props,
    routes: routes.map(line),   // 차도 중심선 (도면 좌표 m)
    area: Object.fromEntries(Object.entries(area).map(([k, v]) => [KIND_LABEL[k] || k, Math.round(v)])),
    mask: (kind) => { const m = new Uint8Array(N); for (let id = 0; id < N; id++) if (cls[id] === kind) m[id] = 1; return m; },
  };
}
