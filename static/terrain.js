// 지형: 도면 좌표 (x, y) → 해발 높이(m). 화면(three.js)과 상관없는 순수 계산이라 노드 시험에서도 그대로 씀 (tests/terrain_check.mjs)
// 출처 우선순위
//   1) 현장 앵커 terrain 격자: 수치지형도 등고선·표고점 + 도면 표고를 도면 좌표 격자로 보간한 것 (tools/make_terrain.py)
//   2) 도면 표고 문자 ("+92.0" 꼴) 3개 이상: 역거리 가중 보간
//   3) 없음: 평지 (null)
// 장면 높이 0은 대지 평균 높이 (base). 대지 밖은 격자 가장자리 값을 그대로 이어 씀

// 격자 { x0, y0, cell, nx, ny, h[] } → 이중선형 보간. 격자 밖은 가장자리로 붙임
export function grid(t) {
  const { x0, y0, cell, nx, ny, h } = t;
  if (!(nx > 1 && ny > 1 && h && h.length >= nx * ny)) return null;
  return (x, y) => {
    const fx = Math.min(nx - 1, Math.max(0, (x - x0) / cell)), fy = Math.min(ny - 1, Math.max(0, (y - y0) / cell));
    const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(ny - 2, Math.floor(fy)), u = fx - i, v = fy - j, o = j * nx + i;
    return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + nx] * (1 - u) + h[o + nx + 1] * u) * v;
  };
}

// 점 [x, y, h] 여럿 → 역거리 제곱 가중 (점 위에서는 그 값 그대로)
export function spots(pts) {
  if (!pts || pts.length < 1) return null;
  return (x, y) => {
    let sw = 0, sh = 0;
    for (const [px, py, ph] of pts) {
      const d2 = (x - px) ** 2 + (y - py) ** 2;
      if (d2 < 1e-6) return ph;
      const w = 1 / d2; sw += w; sh += w * ph;
    }
    return sh / sw;
  };
}

// 도면 문자 중 표고 ("+92.0", "+ 88.5"). 층수("+3F")·치수와 섞이지 않게 소수점 있는 숫자만
const SPOT_RE = /^\s*\+\s*(\d{1,4}\.\d{1,3})\s*$/;
export function spotTexts(model) {
  return (model.texts || []).filter((t) => !t.leader && SPOT_RE.test(String(t.s || ''))).map((t) => [t.x, t.y, parseFloat(SPOT_RE.exec(String(t.s))[1])]);
}

function inside([x, y], pts) {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// 지형 만들기. 반환 { at(x, y) 해발 m, base 대지 평균, min, max (대지 안), src: 'anchor' | 'spots' } 또는 null(평지)
// zones.js buildingBase와 같은 계산 (3D·현관 계단은 Zones.buildingBase, 일조 분석은 이것). 한쪽을 고치면 다른 쪽도 (tests/terrain_check.mjs가 대조)
export function footprintHeights(pts, ground) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
  const heights = pts.map(([x,y]) => ground(x,y));
  for (let j=0; j<=4; j++) for (let i=0; i<=4; i++) {
    const x=x0+(x1-x0)*i/4, y=y0+(y1-y0)*j/4;
    if (inside([x,y],pts)) heights.push(ground(x,y));
  }
  return {top:Math.max(...heights), low:Math.min(...heights)};
}

export function build(model, anchors) {
  let at = null, src = '';
  if (anchors && anchors.terrain) { at = grid(anchors.terrain); src = 'anchor'; }
  if (!at) { const s = spotTexts(model); if (s.length >= 3) { at = spots(s); src = 'spots'; } }
  if (!at) return null;
  // 대지 안 고른 표본 (경계가 없으면 도면 범위)으로 평균·최저·최고
  const [ex0, ey0, ex1, ey1] = model.ext, B = model.boundary && model.boundary.length >= 3 ? model.boundary : null;
  let sum = 0, n = 0, min = Infinity, max = -Infinity;
  const N = 32;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = ex0 + ((ex1 - ex0) * i) / N, y = ey0 + ((ey1 - ey0) * j) / N;
    if (B && !inside([x, y], B)) continue;
    const h = at(x, y); sum += h; n += 1; min = Math.min(min, h); max = Math.max(max, h);
  }
  if (!n) { const h = at((ex0 + ex1) / 2, (ey0 + ey1) / 2); sum = h; n = 1; min = max = h; }
  return { at, base: sum / n, min, max, src };
}
