// 3D 장면과 도면 분석에서 함께 쓰는 도로 접속·건물 층수·수관 치수 (도면 단위 m)
import * as Roads from './roads.js';
import * as Zones from './zones.js';

// opts.height: 땅 높이 함수 h(x, y) m (지형이 있을 때). 구획 계층이 현관 계단(zones.stairs)을 계산하는 데 씀
// opts.autoGate: false면 도면·앵커에 없는 차량 문주를 규칙으로 세우지 않음 (구축 단지는 문주가 없음)
// opts.fireZones: false면 소방차 전용구역을 규칙으로 놓지 않고 없는 것으로 판정 (구축 현황)
export function buildLayout(model, anchors, opts = {}) {
  const net0 = Roads.fromAnchors(anchors, model.boundary);
  let roadNet = net0 ? Roads.build(net0) : null;
  const zones = Zones.build(model, { anchors, roadNet, height: opts.height || null, kind: opts.kind, autoGate: opts.autoGate, fireZones: opts.fireZones });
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
