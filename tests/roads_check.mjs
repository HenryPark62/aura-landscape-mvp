// tests/test_roads.py가 호출: node tests/roads_check.mjs → 실패하면 0이 아닌 종료 코드
// 도로 구획(static/roads.js): 횡단 구성, 중앙선·차선 규칙, 교차로, 횡단보도·정지선, 차로 중심선, 법령 판정, 결정론
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static/roads.js')).toString('base64'));
let n = 0; const t = (name, fn) => { try { fn(); n += 1; } catch (e) { console.error(`실패: ${name}`); throw e; } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const centers = (spec) => R.lineMarks(R.section(spec)).filter((m) => m.kind === 'center');

// 도로 하나: (0,0)→(100,0)
const one = (spec) => R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }], edges: [{ id: 'e', a: 'a', b: 'b', spec }] });
// 십자 교차로: 동서 왕복 4차로, 남북 왕복 2차로
const cross = (ew = 'two-2x2', ns = 'two-1x1') => R.build({
  nodes: [{ id: 'c', x: 0, y: 0 }, { id: 'w', x: -80, y: 0 }, { id: 'e', x: 80, y: 0 }, { id: 's', x: 0, y: -80 }, { id: 'n', x: 0, y: 80 }],
  edges: [{ id: 'W', a: 'w', b: 'c', spec: ew }, { id: 'E', a: 'c', b: 'e', spec: ew }, { id: 'S', a: 's', b: 'c', spec: ns }, { id: 'N', a: 'c', b: 'n', spec: ns }],
});

t('도시지역 설계속도 60km/h 차로 폭은 3.0m, 70km/h는 3.25m, 지방 60km/h는 3.25m', () => {
  assert.equal(R.resolve({ cls: 'arterial', speed: 60, fwd: 1, bwd: 1 }).laneW, 3.0);
  assert.equal(R.resolve({ cls: 'arterial', speed: 70, fwd: 1, bwd: 1 }).laneW, 3.25);
  assert.equal(R.resolve({ cls: 'arterial', speed: 60, area: 'rural', fwd: 1, bwd: 1 }).laneW, 3.25);
});
t('우측통행: 정방향 차로는 오른쪽(+), 1차로가 중앙선 옆', () => {
  const s = R.section('two-2x2'), f = s.lanes.filter((l) => l.dir > 0), b = s.lanes.filter((l) => l.dir < 0);
  assert.ok(f.every((l) => l.a >= 0) && b.every((l) => l.b <= 0));
  assert.equal(f.find((l) => l.idx === 0).a, 0); assert.equal(b.find((l) => l.idx === 0).b, 0);
});
t('왕복 2차로(차도 6m 이상)는 황색 실선 단선, 앞지르기 시거가 있으면 점선', () => {
  const c = centers('two-1x1'); assert.equal(c.length, 1); assert.equal(c[0].color, 'yellow'); assert.equal(c[0].dash, null);
  const d = centers({ preset: 'two-1x1', passing: true, sight: 300 }); assert.deepEqual(d[0].dash, [3, 3]);
  const e = centers({ preset: 'two-1x1', passing: true, sight: 100 }); assert.equal(e[0].dash, null);   // 40km/h 시거 280m 미달
});
t('편도 2차로 이상은 황색 복선, 중앙분리대가 있으면 중앙선 대신 분리대', () => {
  const c = centers('two-2x2'); assert.equal(c.length, 2); assert.ok(c.every((m) => m.dash === null));
  const s = R.section('two-3x3'); assert.ok(s.median); assert.equal(centers('two-3x3').length, 0);
});
t('차도 폭 6m 미만 양방향(단지 안 5.5m)은 중앙선 없음', () => {
  assert.equal(centers({ preset: 'complex-2', markings: true }).length, 0);
  assert.ok(R.section('complex-2').carriageWidth < 6);
});
t('일방통행은 중앙선 없이 차로 사이 백색 점선 (도시 3m/5m, 지방 5m/8m)', () => {
  const m = R.lineMarks(R.section('oneway-3'));
  assert.equal(m.filter((x) => x.kind === 'center').length, 0);
  const lanes = m.filter((x) => x.kind === 'lane'); assert.equal(lanes.length, 2); assert.ok(lanes.every((x) => x.color === 'white'));
  assert.deepEqual(lanes[0].dash, [3, 5]);
  assert.deepEqual(R.lineMarks(R.section({ preset: 'oneway-3', area: 'rural' })).find((x) => x.kind === 'lane').dash, [5, 8]);
});
t('보도가 없는 쪽만 길가장자리구역선과 길어깨', () => {
  const s = R.section({ cls: 'local', fwd: 1, bwd: 1, sidewalk: [0, 2] });
  const e = R.lineMarks(s).filter((x) => x.kind === 'edge'); assert.equal(e.length, 1); assert.ok(e[0].off < 0);
  assert.equal(s.spec.shoulder[1], 0); assert.equal(s.spec.shoulder[0], 0.75);
});
t('직선 도로 하나: 차도 면적 = 길이 × 차도 폭, 보도 양쪽', () => {
  const z = one('two-1x1'), car = z.polys.filter((p) => p.kind === 'carriage');
  assert.equal(car.length, 1); assert.ok(near(R.area(car[0].pts), 100 * 6, 1e-6));
  assert.equal(z.polys.filter((p) => p.kind === 'sidewalk').length, 2);
  assert.equal(z.junctions.length, 0); assert.equal(z.marks.length, 0);   // 막다른 끝: 횡단보도·정지선 없음
});
t('차로 중심선: 차로 수만큼, 진행 방향으로', () => {
  const z = one('two-2x2'); assert.equal(z.lanes.length, 4);
  const f = z.lanes.find((l) => l.dir > 0 && l.idx === 0), b = z.lanes.find((l) => l.dir < 0 && l.idx === 0);
  assert.ok(f.pts[0][0] < f.pts[f.pts.length - 1][0] && f.pts[0][1] < 0);   // 동쪽으로, 중심선 오른쪽(남쪽)
  assert.ok(b.pts[0][0] > b.pts[b.pts.length - 1][0] && b.pts[0][1] > 0);
});
t('같은 구성으로 이어진 간선은 한 도로, 구성이 바뀌면 나눔', () => {
  const net = (s2) => R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'm', x: 50, y: 0 }, { id: 'b', x: 100, y: 10 }], edges: [{ id: 'e1', a: 'a', b: 'm', spec: 'two-1x1' }, { id: 'e2', a: 'm', b: 'b', spec: s2 }] });
  assert.equal(net('two-1x1').roads.length, 1);
  assert.equal(net('two-2x2').roads.length, 2); assert.equal(net('two-2x2').junctions.length, 1);
  // 거꾸로 그린 간선도 뒤집어 맞춤 (일방통행 방향 유지)
  const rev = R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'm', x: 50, y: 0 }, { id: 'b', x: 100, y: 0 }], edges: [{ id: 'e1', a: 'a', b: 'm', spec: 'oneway-1' }, { id: 'e2', a: 'b', b: 'm', spec: { preset: 'oneway-1', fwd: 0, bwd: 1 } }] });
  assert.equal(rev.roads.length, 1);
});
t('십자 교차로: 교차로 면 1개, 모퉁이 4개마다 연석·보도, 도로 끝을 모퉁이만큼 자름', () => {
  const z = cross();
  assert.equal(z.junctions.length, 1); assert.equal(z.junctions[0].deg, 4);
  assert.equal(z.polys.filter((p) => p.kind === 'junction').length, 1);
  assert.equal(z.polys.filter((p) => p.kind === 'curb' && p.node === 'c').length, 4);
  for (const r of z.roads) assert.ok(r.trim.some((d) => d > 5));
  // 교차로 면은 두 도로 차도 폭으로 만든 사각형보다 넓음 (모퉁이 둥글림)
  const j = z.polys.find((p) => p.kind === 'junction'); assert.ok(R.area(j.pts) > 12 * 6);
});
t('교차로로 들어가는 쪽: 횡단보도, 다가가는 차로에만 정지선, 차로마다 화살표', () => {
  const z = cross();
  const roads = new Set(z.marks.filter((m) => m.kind === 'crosswalk').map((m) => m.road)); assert.equal(roads.size, 4);
  assert.equal(z.marks.filter((m) => m.kind === 'stop').length, 4);
  assert.equal(z.marks.filter((m) => m.kind === 'arrow' && (m.road === 'W' || m.road === 'E')).length, 4);   // 왕복 4차로: 교차로로 들어가는 2차로 × 2
  // 서쪽 도로(정방향이 교차로로 감)의 정지선은 중심선 남쪽(오른쪽)만
  const st = z.marks.find((m) => m.kind === 'stop' && m.road === 'W'); assert.ok(st.pts.every((p) => p[1] <= 1e-6));
});
t('교차로 앞 차선은 진로변경제한선(실선), 중앙선은 횡단보도 앞에서 끊김', () => {
  const z = cross();
  assert.ok(z.lines.some((l) => l.kind === 'no-change' && l.road === 'W'));
  const c = z.lines.filter((l) => l.kind === 'center' && l.road === 'W'); assert.ok(c.length);
  assert.ok(Math.max(...c.flatMap((l) => l.pts.map((p) => p[0]))) < -10);   // 교차로 중심에서 10m 넘게 떨어져 끝남
});
t('일방통행: 다가가는 끝에만 정지선', () => {
  const z = R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'c', x: 60, y: 0 }, { id: 'n', x: 60, y: 60 }, { id: 's', x: 60, y: -60 }],
    edges: [{ id: 'A', a: 'a', b: 'c', spec: 'oneway-2' }, { id: 'B', a: 's', b: 'c', spec: 'two-1x1' }, { id: 'C', a: 'c', b: 'n', spec: 'two-1x1' }] });
  assert.equal(z.marks.filter((m) => m.kind === 'stop' && m.road === 'A').length, 1);
  const back = R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'c', x: 60, y: 0 }, { id: 'n', x: 60, y: 60 }, { id: 's', x: 60, y: -60 }],
    edges: [{ id: 'A', a: 'c', b: 'a', spec: 'oneway-2' }, { id: 'B', a: 's', b: 'c', spec: 'two-1x1' }, { id: 'C', a: 'c', b: 'n', spec: 'two-1x1' }] });
  assert.equal(back.marks.filter((m) => m.kind === 'stop' && m.road === 'A').length, 0);   // 교차로에서 나가는 일방통행
});
t('단지 안 도로: 횡단보도는 양쪽 보도일 때만, 정지선·화살표 없음', () => {
  const net = (sw) => R.build({ nodes: [{ id: 'c', x: 0, y: 0 }, { id: 'w', x: -50, y: 0 }, { id: 'e', x: 50, y: 0 }, { id: 'n', x: 0, y: 50 }],
    edges: [{ id: 'W', a: 'w', b: 'c', spec: { preset: 'complex-2', sidewalk: sw } }, { id: 'E', a: 'c', b: 'e', spec: { preset: 'complex-2', sidewalk: sw } }, { id: 'N', a: 'c', b: 'n', spec: { preset: 'complex-2', sidewalk: sw } }] });
  assert.equal(net([0, 1.5]).marks.length, 0);
  const z = net([1.5, 1.5]); assert.ok(z.marks.some((m) => m.kind === 'crosswalk')); assert.ok(!z.marks.some((m) => m.kind === 'stop' || m.kind === 'arrow'));
});
t('법령 판정: 좁은 차로·보도·연석은 실패, 기본 프리셋은 통과', () => {
  for (const p of Object.keys(R.PRESETS)) {
    const bad = R.checkSection(R.section(p)).filter((c) => c.ok === false); assert.deepEqual(bad.map((c) => c.id), [], p);
  }
  const ck = (spec, id) => R.checkSection(R.section(spec)).find((c) => c.id === id).ok;
  assert.equal(ck({ cls: 'arterial', speed: 60, fwd: 2, bwd: 2, laneW: 2.9 }, 'lane-width'), false);
  assert.equal(ck({ cls: 'local', speed: 40, fwd: 1, bwd: 1, laneW: 2.8 }, 'lane-width'), 'warn');   // 도시 40km/h 이하 2.75m 예외
  assert.equal(ck({ cls: 'collector', fwd: 1, bwd: 1, sidewalk: [1.2, 2] }, 'sidewalk'), false);
  assert.equal(ck({ cls: 'local', fwd: 1, bwd: 1, sidewalk: [1.5, 2] }, 'sidewalk'), 'warn');
  assert.equal(ck({ cls: 'local', fwd: 1, bwd: 1, curbH: 0.3 }, 'curb-max'), false);
  assert.equal(ck({ preset: 'complex-2', curbH: 0.08 }, 'complex-curb'), false);
  assert.equal(ck({ preset: 'complex-2', sidewalk: [0, 1.2] }, 'complex-width'), false);
  assert.equal(ck('two-2x2', 'median'), 'warn');                         // 4차로: 교통 상황에 따라 분리대
  assert.equal(ck({ preset: 'two-3x3', median: 0.8 }, 'median'), false); // 도시 일반도로 1.0m 미만
});
t('단지 안 막다른 도로 35m 미만은 4m 예외(확인 필요)로 완화', () => {
  const z = R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 20, y: 0 }], edges: [{ id: 'e', a: 'a', b: 'b', spec: { cls: 'complex', fwd: 1, bwd: 0, laneW: 3, sidewalk: [0, 1.5] } }] });
  assert.equal(z.checks.find((c) => c.id === 'complex-width').ok, false);   // 양 끝이 다 막혀 있으면 막다른 도로 하나가 아님
  const z2 = R.build({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'c', x: 40, y: 0 }, { id: 'd', x: 80, y: 0 }, { id: 'b', x: 40, y: 20 }],
    edges: [{ id: 'M1', a: 'a', b: 'c', spec: 'complex-2' }, { id: 'M2', a: 'c', b: 'd', spec: 'complex-2' }, { id: 'D', a: 'c', b: 'b', spec: { cls: 'complex', fwd: 1, bwd: 0, laneW: 3, sidewalk: [0, 1.5] } }] });
  assert.equal(z2.checks.find((c) => c.road === 'D' && c.id === 'complex-width').ok, 'warn');
});
t('결정론: 같은 입력이면 같은 결과', () => {
  assert.equal(JSON.stringify(cross()), JSON.stringify(cross()));
});
t('기준값마다 근거 조문과 확인 여부가 있음', () => {
  for (const [k, v] of Object.entries(R.ROAD_LAW)) { assert.ok(v.basis && v.label, k); assert.equal(typeof v.ok, 'boolean', k); }
});

console.log(`roads ok ${n}`);
