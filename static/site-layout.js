// 3D 장면과 도면 분석에서 함께 쓰는 도로 접속·건물 층수·수관 치수 (도면 단위 m)
import * as Roads from './roads.js';
import * as Zones from './zones.js';

// opts.height: 땅 높이 함수 h(x, y) m (지형이 있을 때). 구획 계층이 현관 계단(zones.stairs)을 계산하는 데 씀
// opts.autoGate: false면 도면·앵커에 없는 차량 문주를 규칙으로 세우지 않음 (구축 단지는 문주가 없음)
// opts.fireZones: false면 소방차 전용구역을 규칙으로 놓지 않고 없는 것으로 판정 (구축 현황)
// 현장 도로 종류별 도로망 구성 (cad.js ROAD_KINDS와 같은 값. 이 모듈은 Worker에서도 쓰여 cad.js를 부르지 않음)
export const FIELD_ROAD_SPEC = {
  car: { cls: 'complex', fwd: 1, bwd: 1, laneW: 3, sidewalk: [0, 0], markings: true },
  fire: { cls: 'complex', fwd: 1, bwd: 0, laneW: 4, sidewalk: [0, 0] },
};
// 고치기 탭에서 그린 도로(model.roads, origin 'field')의 차로를 앵커 도로망(anchors.roads)에 간선으로 더함.
//   끝점이 기존 노드 1m 안이면 그 노드, 기존 간선 중심선 (도로 폭/2 + 1m) 안이면 그 간선을 나눠 교차로를 만듦.
//   단지 밖 도로(수치지도·도로변 선)와는 roads.fromAnchors가 교점에서 이음 (끝점을 0.5m 늘려 중심선을 넘게 함)
export function withFieldRoads(anchors, model) {
  const list = (model.roads || []).filter((r) => !r.deleted && FIELD_ROAD_SPEC[r.kind] && r.pts && r.pts.length >= 2);
  if (!list.length) return anchors;
  const base = (anchors && anchors.roads) || {}, nodes = (base.nodes || []).map((n) => ({ ...n })), edges = (base.edges || []).map((e) => ({ ...e }));
  const pos = (id) => { const n = nodes.find((q) => q.id === id); return [n.x, n.y]; };
  const ptsOf = (e) => [pos(e.a), ...(e.via || []), pos(e.b)];
  const attach = (p, tag, reach) => {
    const near = nodes.find((n) => Math.hypot(n.x - p[0], n.y - p[1]) < 1); if (near) return { id: near.id };
    let best = null;
    for (const e of edges) {
      const P = ptsOf(e);
      for (let k = 1; k < P.length; k++) {
        const [ax, ay] = P[k - 1], [bx, by] = P[k], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((p[0] - ax) * vx + (p[1] - ay) * vy) / L2));
        const q = [ax + vx * t, ay + vy * t], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < reach && (!best || d < best.d)) best = { e, k, q, d };
      }
    }
    const id = tag;
    if (!best) { nodes.push({ id, x: p[0], y: p[1] }); return { id, free: true }; }
    nodes.push({ id, x: best.q[0], y: best.q[1] });
    const P = ptsOf(best.e), e = best.e;
    edges.splice(edges.indexOf(e), 1, { ...e, b: id, via: P.slice(1, best.k) }, { ...e, id: `${e.id}~${id}`, a: id, via: P.slice(best.k, -1) });
    return { id };
  };
  for (const r of list) {
    const P = r.pts.map(([x, y]) => [x, y]), ext = (a, b) => { const dx = a[0] - b[0], dy = a[1] - b[1], L = Math.hypot(dx, dy) || 1; return [a[0] + dx / L * 0.5, a[1] + dy / L * 0.5]; };
    const reach = (r.w || 6) / 2 + 1;
    const ja = attach(P[0], `${r.id}a`, reach), jb = attach(P[P.length - 1], `${r.id}b`, reach), a = ja.id, b = jb.id;
    // 기존 도로에 붙지 않은 끝은 0.5m 늘림 (밖 도로 중심선 위에서 끝나도 교점이 생기게)
    const grow = (j, p, q) => { if (!j.free) return; const n = nodes.find((z) => z.id === j.id), e = ext(p, q); n.x = e[0]; n.y = e[1]; };
    grow(ja, P[0], P[1]); grow(jb, P[P.length - 1], P[P.length - 2]);
    edges.push({ id: r.id, a, b, via: P.slice(1, -1), spec: { ...FIELD_ROAD_SPEC[r.kind] }, field: true });
  }
  return { ...(anchors || {}), roads: { ...base, nodes, edges } };
}

export function buildLayout(model, anchors, opts = {}) {
  const net0 = Roads.fromAnchors(withFieldRoads(anchors, model), model.boundary);
  let roadNet = net0 ? Roads.build(net0) : null;
  const fieldWalks = (model.roads || []).filter((r) => !r.deleted && r.kind === 'walk' && r.pts && r.pts.length >= 2);
  const zones = Zones.build(model, { anchors, roadNet, height: opts.height || null, kind: opts.kind, autoGate: opts.autoGate, fireZones: opts.fireZones, fieldWalks });
  // 단지 진입로: 출입구가 바깥 도로(수치지도·앵커 도로)에 닿은 경계로 나가면 그 도로까지 잇고 다시 만듦. 직접 그린 도로(앵커 roads)가 이미 12m 안에 닿아 있으면 그대로
  if (net0) {
    let n = net0;
    zones.entrances.forEach((e, k) => {
      if (!e.edge || !e.edge.road) return;
      // 직접 그린 도로(앵커 roads)가 출입구에서 12m 안을 지나가면(끝 노드든 중간이든) 따로 잇지 않음
      const at = e.edge.at, node = (id) => n.nodes.find((z) => z.id === id), dSeg = (p, q) => { const vx = q[0] - p[0], vy = q[1] - p[1], t = Math.max(0, Math.min(1, ((at[0] - p[0]) * vx + (at[1] - p[1]) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(at[0] - p[0] - vx * t, at[1] - p[1] - vy * t); };
      const drawn = n.edges.some((ed) => { if (/^(map|street|gate)/.test(String(ed.id))) return false; const A = node(ed.a), B = node(ed.b); if (!A || !B) return false;
        const P = [[A.x, A.y], ...(ed.via || []), [B.x, B.y]]; for (let i = 1; i < P.length; i++) if (dSeg(P[i - 1], P[i]) < 12) return true; return false; });
      if (drawn) return;
      const c = Roads.connect(n, [at[0] - e.edge.n[0], at[1] - e.edge.n[1]], { id: `gate${k}` }); if (c) n = c;
    });
    if (n !== net0) roadNet = Roads.build(n);
  }
  return { roadNet, zones };
}

export const KIND = { apt: { floors: 15, fh: 3 }, mall: { floors: 2, fh: 4 }, villa: { floors: 2, fh: 3 } };
export function buildingAnchor(a, anchors) {
  const bAnch = anchors?.buildings || [];
  const xs = a.pts.map((q) => q[0]), ys = a.pts.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return bAnch.find((q) => q.near && q.near[0] > x0 && q.near[0] < x1 && q.near[1] > y0 && q.near[1] < y1) || null;
}

export function buildingInfo(model, a, anchors, kind) {
  const anchor = buildingAnchor(a, anchors);
  const annex = kind === 'apt' ? Zones.annexKind(model, a) : null;
  const explicit = kind === 'apt' && (a.floors || anchor?.floors);
  const floors = explicit || (annex === 'guard' ? 1 : annex ? 2 : KIND[kind].floors);
  const name = a.name || anchor?.name || (annex ? Zones.annexName(model, a) || (annex === 'guard' ? '경비실' : annex === 'shop' ? '상가' : '관리동') : '');
  return { anchor, annex, floors, name, assumed: !explicit };
}

const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
export function treeDimensions(anchors) {
  const treeTop0 = (o) => o.type === 'conifer' ? (o.h && o.spec ? o.h : 4.4) : (o.h && o.spec ? o.h : 2.4 + (o.r || 1.5) * 1.6);
  // 현장 앵커 trees: 도면 규격(심을 때 크기)과 다른 실제 나무 크기 (예: 정문 뒤 대형 이식 소나무 10~12.5m). 영역 안·이름이 맞는 나무에 결정론적으로
  const treeAnch = (anchors?.trees || []).map((t) => ({ ...t, r2: (t.radius || 6) ** 2 }));
  const treeOv = (o) => { if (o._ov) return o._ov; for (const t of treeAnch) if (t.near && (o.x - t.near[0]) ** 2 + (o.y - t.near[1]) ** 2 <= t.r2 && (!t.label || (o.label || '').includes(t.label))) return t; return null; };
  const lerpH = (v, a, f) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * f : v ?? a);
  const treeTop = (o) => { const t = treeOv(o); return t && t.h ? lerpH(t.h, 0, hash(o.x * 3.1, o.y * 1.7)) : treeTop0(o); };
  const treeR = (o) => { const t = treeOv(o); return t && t.r ? lerpH(t.r, 0, hash(o.y * 2.3, o.x * 0.7)) : (o.r || 1.5); };
  return { treeOv, treeTop, treeR };
}

export function extraTrees(anchors, props) {
  return (anchors?.addTrees || []).map((t, i) => ({ id: `AT${i + 1}`, cat: 'tree', type: /소나무|잣|전나무|주목|향나무/.test(t.label || '') ? 'conifer' : 'tree', label: t.label || '', x: t.x, y: t.y, h: t.h, r: t.r, spec: '현장', anchorTree: true }))
      .concat(props.filter((q) => q.type === 'streettree').map((t, i) => ({ id: `ST${i + 1}`, cat: 'tree', type: 'tree', label: t.label, x: t.x, y: t.y, h: t.h, r: t.r, spec: '현장', anchorTree: true, stake: true })))
      .concat(props.filter((q) => q.type === 'bgtree').map((t, i) => ({ id: `BG${i + 1}`, cat: 'tree', type: /소나무/.test(t.label) ? 'conifer' : 'tree', label: t.label, x: t.x, y: t.y, h: t.h, r: t.r, spec: '현장', anchorTree: true })));   // 설계 밖 빈 땅 녹지의 성긴 수림 (zones.blankGreen)   // 규칙 8 가로수 (삼발이 지주)
}
