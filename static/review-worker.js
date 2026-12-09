import { buildLayout, buildingInfo } from './site-layout.js';
import * as Zones from './zones.js';
import * as Terrain from './terrain.js';
import * as Walk from './walknet.js';
import { solarFields } from './solar.js';

export function reviewWalking(model, anchors, kind, { zones, roadNet }) {
  if (kind !== 'apt') return { note: '공동현관 보행 경로는 아파트 유형에서 계산합니다.' };
  if (model.boundaryGuessed) return { note: '대지 경계를 지정하면 공동현관에서 단지 밖까지의 경로를 계산할 수 있습니다.' };
  const positions = model.areas.flatMap((a, b) => {
    if (a.cls !== 'building') return [];
    const { annex, floors, name } = buildingInfo(model, a, anchors, kind);
    return annex ? [] : Walk.doorsOf(a, floors, Zones.aptFrame).map(d => ({ ...d, b, building: name }));
  });
  positions.forEach((door, id) => { door.id = id; });
  const doors = positions.length;
  if (!doors) return { note: '공동현관을 추정할 건물 평면이 없습니다.' };
  if (!roadNet) return { doors: positions, note: `추정 공동현관 ${doors}곳. 단지 밖 보도 자료가 없습니다. 주변 도로가 있는 수치지도와 현장 출입구 위치를 추가해 주세요.` };
  const terrain = Terrain.build(model, anchors);
  // 앵커 지형에 ref: true(수치지도로 만든 착공 전 지형)면 기울기는 참고. 시공 높이 지형·도면 표고(spots)는 그대로 판정
  const slopeRef = terrain?.src === 'anchor' && !!anchors?.terrain?.ref;
  const net = Walk.build(zones, model, { roadNet, height: terrain?.at, doors: positions, paths: true, slopeRef });
  if (!net.metrics.publicCells) return { doors: positions, note: '도면 주변에 보도·횡단보도 칸이 없습니다. 주변 보도의 위치를 확인해 주세요.' };
  const hasEntrance = zones.entrances.some((e) => ['anchor', 'drawing', 'text'].includes(e.how))
    || !!anchors?.entrances?.length
    || [...(anchors?.objects || []), ...model.objects].some((o) => !o.deleted && /^(pedgate|gate)$/.test(o.type));
  if (!net.gates.length && !hasEntrance) return { doors: positions, note: `추정 공동현관 ${doors}곳. 단지 경계에서 보행 출입구를 식별하지 못했습니다. 출입구 위치를 확인해 주세요.` };
  const detour = net.detour();
  return { metrics: net.metrics, hasTerrain: !!terrain, estimatedGate: !hasEntrance, example: anchors?.exampleWalk === true,
    detour: detour?.worst?.delta ?? null, unlinked: detour?.unlinked ?? 0,
    doors: net.doors.map((d) => ({ id: d.id, building: positions[d.id].building, x: d.x, y: d.y,
      reach: d.reach, bf: d.bf, bfRelaxed: !!d.bfRelaxed, path: d.path || [], bfPath: d.bfPath || [], distance: d.reach ? d.toStreet : null,
      bfDistance: d.bfDistance ?? null, prd: d.prd ?? null })),
    issues: net.issues };
}

// 각 분석은 독립적으로 반환해서 한쪽 자료가 부족해도 다른 쪽 결과를 쓸 수 있다.
export function analyzeSite({ model, anchors, kind, surfaces, types }) {
  const [x0, y0, x1, y1] = model.ext;
  // 보행 격자(0.5m)와 단지 밖 여유 37m. 큰 도시 전체 도면에서 단말 메모리를 소진하지 않게 한다.
  const cells = Math.ceil((x1 - x0 + 74) * 2) * Math.ceil((y1 - y0 + 74) * 2);
  let layout, walk;
  try {
    if (cells > 1200000) walk = { note: '보행 분석 범위가 큽니다. 대지와 인접 도로로 도면 범위를 좁혀 주세요.' };
    else { const ter = Terrain.build(model, anchors); layout = buildLayout(model, anchors, { height: ter?.at, kind }); walk = reviewWalking(model, anchors, kind, layout); }   // 땅 높이: 현관 계단 (3D와 같은 계단)
  } catch (e) { walk = { note: `보행 자료를 확인해 주세요. ${e.message}` }; }
  try {
    return { walk, solar: solarFields(model, anchors, kind, layout?.zones.props || [], surfaces, types) };
  } catch (e) { return { walk, solarError: e.message }; }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    const result = analyzeSite(data), s = result.solar;
    const buffers = s ? [s.mask.buffer, ...Object.values(s.periods).map((p) => p.hours.buffer), ...Object.values(s.receivers.periods).map((p) => p.buffer)] : [];
    self.postMessage(result, buffers);
  };
}
