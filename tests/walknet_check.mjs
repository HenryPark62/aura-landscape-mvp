// tests/test_walknet.py가 호출: node tests/walknet_check.mjs → 실패하면 0이 아닌 종료 코드
// 보행 네트워크(static/walknet.js): 공동현관 자리, 단지 밖 보도까지 연결, 울타리·녹지로 막힘, 무장애(폭·기울기), 우회율, 둘레 우회거리, 결정론
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static', f)).toString('base64'));
const Z = await load('zones.js'), R = await load('roads.js'), Wk = await load('walknet.js');
let n = 0; const t = (name, fn) => { try { fn(); n += 1; } catch (e) { console.error(`실패: ${name}`); throw e; } };
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const stall = (x, y) => ({ pts: rect(x, y, x + 2.3, y + 5), w: 2.3, d: 5 });
// zones_check와 같은 100×60m 대지: 가운데 판상동(30~70 × 25~37), 북쪽·남쪽·동쪽 녹지, 남쪽 주차면
const site = (extra = {}) => ({
  ext: [0, 0, 100, 60], boundary: rect(0, 0, 100, 60), texts: [], objects: [],
  areas: [
    { cls: 'building', pts: rect(30, 25, 70, 37) },
    { cls: 'planting', pts: rect(0, 50, 100, 60) },
    { cls: 'planting', pts: rect(20, 0, 100, 4) },
    { cls: 'planting', pts: rect(96, 4, 100, 50) },
    ...(extra.more || []),
  ],
  stalls: Array.from({ length: 8 }, (_, i) => stall(40 + i * 2.3, 4)),
  ...extra,
});
// 남쪽 y=-14 왕복 4차로 폭 24m(보도 3m), 서쪽 x=-9 왕복 2차로 폭 12m. 두 도로는 (-9,-14)에서 T자 (zones_check 지도 도로와 같음)
const Wd = (pts, lanes, width) => ({ pts, lanes, width, edge: [width / 2, width / 2], walk: [3, 3] });
const rn = R.build(R.fromMap([Wd([[-150, -14], [-9, -14]], 4, 24), Wd([[-9, -14], [250, -14]], 4, 24), Wd([[-9, -14], [-9, 160]], 2, 12)]));
const ENT = { entrances: [{ x: 0.5, y: 30 }] };   // 차량 출입구를 서쪽 경계 (0, 30)에 고정
const make = (m, o = {}) => { const z = Z.build(m, { roadNet: rn, anchors: o.anchors || ENT }); return Wk.build(z, m, { roadNet: rn, ...o.walk }); };

t('구획 칸 종류 번호가 zones.js와 같음', () => assert.deepEqual(Wk.ZK, Z.K));

t('공동현관: 반듯한 판상동은 26m마다 계단실, 앞면 반대쪽 바깥 1m', () => {
  const d = Wk.doorsOf({ pts: rect(30, 25, 70, 37) });
  assert.deepEqual(d.map((q) => [q.x, q.y]), [[40, 38], [60, 38]]);
  assert.deepEqual(d[0].n, [0, 1]); assert.equal(d[0].households, 30);   // 15층 × 계단실당 2세대
});
t('공동현관: 뒤로 튀어나온 계단실마다 가운데', () => {
  const pts = [[0, 0], [40, 0], [40, 12], [32, 12], [32, 14.5], [26, 14.5], [26, 12], [14, 12], [14, 14.5], [8, 14.5], [8, 12], [0, 12]];
  assert.deepEqual(Wk.doorsOf({ pts }).map((q) => [q.x, q.y]), [[11, 15.5], [29, 15.5]]);
});

const w = make(site());
t('공동현관 두 곳 모두 단지 밖 보도까지 이어지고, 보행 출입구는 차량 출입구 틈 하나', () => {
  assert.equal(w.doors.length, 2); assert.ok(w.doors.every((d) => d.reach && d.bf), JSON.stringify(w.doors));
  assert.equal(w.gates.length, 1); assert.equal(w.gates[0].kind, 'car'); assert.ok(Math.abs(w.gates[0].x) < 1.5 && Math.abs(w.gates[0].y - 30) < 5, JSON.stringify(w.gates[0]));
  assert.equal(w.issues.length, 0, JSON.stringify(w.issues));
  assert.equal(w.checks.find((c) => c.id === 'walk-bf').ok, null);
  assert.equal(w.metrics.bfRelaxed, 0);
  assert.ok(w.checks.filter(c => c.id !== 'walk-bf').every((c) => c.ok), JSON.stringify(w.checks));
});
t('칸 종류: 건물·녹지·공공 차도는 못 지나가고, 단지 밖 보도·대지 안 포장면은 걸음', () => {
  const c = (x, y) => w.walk[w.at(x, y)];
  assert.equal(c(50, 30), Wk.C.NO); assert.equal(c(50, 55), Wk.C.NO); assert.equal(c(50, -14), Wk.C.NO);
  assert.equal(c(10, 30), Wk.C.PAVE); assert.equal(c(45, 6), Wk.C.STALL); assert.equal(c(50, -3.5), Wk.C.WALK);
});
t('남쪽 방음벽은 막음: 남쪽 보도 바로 옆 대지에서도 서쪽 출입구로 돌아 나감', () => {
  const d = w.field([[10, 1]]).len, out = w.at(10, -3.5);
  assert.ok(d[out] > 40, `방음벽을 뚫음: ${d[out]}`);   // 바로 건너면 4.5m, 서쪽 출입구로 돌면 약 50m
});
t('우회율: 공동현관 → 출입구 경로거리 ÷ 직선거리, 경로는 route()와 같음', () => {
  const d = w.doors[0], [gx, gy] = d.gateAt, r = w.route([d.x, d.y], [gx, gy]);
  assert.ok(r && Math.abs(r.len - d.toGate) < 1.5, `${r && r.len} vs ${d.toGate}`);
  const [cx0, cy0] = w.xy(d.cell); assert.ok(Math.abs(d.prd - d.toGate / Math.hypot(gx - cx0, gy - cy0)) < 0.01);   // 직선은 현관 앞 칸에서
  assert.ok(d.prd >= 1 && d.prd < 1.3, `${d.prd}`);
});
t('16방향 이동: 트인 포장면에서 경로 길이가 직선의 3% 안', () => {
  const r = w.route([5, 10], [25, 45]), line = Math.hypot(20, 35);
  assert.ok(r.len >= line - 0.5 && r.len <= line * 1.03, `${r.len} / ${line}`);
});
t('녹지 벽이 길을 막아 크게 돌면 우회율 1.6 넘음 → door-detour', () => {
  // 서쪽 출입구(x=0, y 15~45) 앞을 남북으로 막고 남쪽 끝만 열림. 벽 바로 동쪽 현관은 직선 15m인데 남쪽 끝을 돌아 약 40m
  const v = make(site({ more: [{ cls: 'planting', pts: rect(10, 5, 12, 50) }] }), { walk: { doors: [{ x: 15, y: 30 }] } });
  const d = v.doors[0];
  assert.ok(d.reach && d.prd > 1.6, JSON.stringify(d));
  assert.ok(v.issues.some((i) => i.rule === 'door-detour' && i.door === d.id));
  assert.equal(v.checks.find((c) => c.id === 'walk-prd').ok, false);
});
// 녹지로 둘러싼 마당 (77~93 × 12~28), 서쪽 벽에 틈. 공동현관을 마당 가운데로 직접 줌
const yard = (gap) => [
  { cls: 'planting', pts: rect(75, 10, 95, 12) }, { cls: 'planting', pts: rect(75, 28, 95, 30) }, { cls: 'planting', pts: rect(93, 10, 95, 30) },
  ...(gap ? [{ cls: 'planting', pts: rect(75, 10, 77, 20 - gap / 2) }, { cls: 'planting', pts: rect(75, 20 + gap / 2, 77, 30) }] : [{ cls: 'planting', pts: rect(75, 10, 77, 30) }]),
];
const inYard = (gap) => make(site({ more: yard(gap) }), { walk: { doors: [{ x: 85, y: 20 }] } }).doors[0];
t('녹지로 막힌 마당의 공동현관은 단지 밖으로 못 나감 → door-closed', () => {
  const v = make(site({ more: yard(0) }), { walk: { doors: [{ x: 85, y: 20 }] } });
  assert.equal(v.doors[0].reach, false); assert.ok(v.issues.some((i) => i.rule === 'door-closed'));
});
t('무장애 폭: 1m 틈은 걸어 나가지만 무장애는 아님, 2m 틈은 무장애', () => {
  const a = inYard(1), b = inYard(2);
  assert.ok(a.reach && !a.bf, JSON.stringify(a)); assert.ok(b.reach && b.bf, JSON.stringify(b));
});
t('무장애 기울기: 1/18 경로와 1/12까지의 완화 후보를 분리', () => {
  const withSlope = (s) => make(site(), { walk: { height: (x) => Math.min(8, Math.max(0, x - 10)) * s, paths: true } });
  const steep = withSlope(1 / 8);
  assert.ok(steep.doors.every((d) => d.reach && !d.bf && !d.bfRelaxed));
  assert.ok(steep.issues.some((i) => i.rule === 'door-not-bf'));
  for (const slope of [1 / 15, 1 / 12]) {
    const candidate = withSlope(slope);
    assert.ok(candidate.doors.every((d) => d.reach && !d.bf && d.bfRelaxed && d.bfPath.length === 0));
    assert.equal(candidate.metrics.bfRelaxed, 2);
    assert.equal(candidate.checks.find(c => c.id === 'walk-bf').ok, false);
    assert.ok(candidate.issues.some((i) => i.rule === 'door-bf-relaxed'));
  }
  const standard = withSlope(1 / 18);
  assert.equal(standard.metrics.bf, 2);
  assert.equal(standard.metrics.bfRelaxed, 0);
  assert.ok(standard.doors.every((d) => d.bfPath.length > 1));
});
t('착공 전 수치지형(slopeRef)이면 기울기는 참고: 무장애는 폭·계단 기준, 경사 반영 결과는 bfSlope로 따로', () => {
  const ramp = (x) => (x < 10 ? 0 : x > 18 ? 1 : (x - 10) / 8);
  const v = make(site(), { walk: { height: ramp, slopeRef: true } });
  assert.ok(v.doors.every((d) => d.reach && d.bf && d.bfSlope === false));
  assert.equal(v.metrics.bf, v.doors.length); assert.equal(v.metrics.bfSlope, 0); assert.equal(v.metrics.slopeRef, true);
  assert.match(v.checks.find((c) => c.id === 'walk-bf').value, /수치지형 경사 1\/18 반영 시 0곳/);
});
t('공동현관 앞 6m 안에 보행로가 없으면 door-no-path', () => {
  const v = make(site({ more: [{ cls: 'planting', pts: rect(30, 37, 70, 50) }] }));   // 동 뒷면을 녹지로 채움
  assert.equal(v.issues.filter((i) => i.rule === 'door-no-path').length, 2);
});

// 둘레 우회거리: 사방이 도로인 블록. 긴 대지(200×60)는 반대편 보도까지 크게 돌고, 짧은 대지(60×40)는 덜 돎
const ring = (X, Y) => {
  const c = [[-14, -14], [X + 14, -14], [X + 14, Y + 14], [-14, Y + 14]], L = (a, b) => Wd([a, b], 2, 12);
  return R.build(R.fromMap([L(c[0], c[1]), L(c[1], c[2]), L(c[2], c[3]), L(c[3], c[0])]));
};
const block = (X, Y) => {
  const m = { ext: [0, 0, X, Y], boundary: rect(0, 0, X, Y), texts: [], objects: [], areas: [{ cls: 'planting', pts: rect(0, 0, X, Y) }], stalls: [] };
  const r = ring(X, Y), z = Z.build(m, { roadNet: r }); return Wk.build(z, m, { roadNet: r });
};
t('둘레 우회거리: 200m 블록은 100m 넘게 돌아 공공보행통로 설치 대상, 60m 블록은 70m 안', () => {
  const a = block(200, 60).detour(), b = block(60, 40).detour();
  assert.equal(a.level, 'install'); assert.ok(a.worst.delta > 150 && a.worst.delta < 260, JSON.stringify(a.worst));
  assert.equal(b.level, 'ok', JSON.stringify(b.worst)); assert.equal(a.unlinked, 0);
});
// 현관 계단 (zones.js entrySteps와 같은 모양): 계단실 가운데 m, 뒷면 backC에서 바깥(−dF)으로 단 2.4m + 계단 단마다 0.32m
const stairAt = (m, backC, dF, n, drop) => { const c1 = backC - dF * (2.4 + n * 0.32), W = 2.3, poly = [[m - W, backC], [m + W, backC], [m + W, c1], [m - W, c1]];
  return { longX: true, m, backC, dF, drop, poly, x: m, y: (backC + c1) / 2, landing: { c0: backC, c1: backC - dF * 2.4, halfW: W }, steps: Array.from({ length: n }, (_, k) => ({ top: -0.15 * (k + 1) })) }; };
t('현관 계단: 계단 자리는 무장애 경로가 못 지나가고, 문마다 단차·필요한 경사로 길이를 알림', () => {
  const m = site(), z = Z.build(m, { roadNet: rn, anchors: ENT });
  z.stairs = [stairAt(40, 37, -1, 3, 0.55)];
  const v = Wk.build(z, m, { roadNet: rn }), [d0, d1] = v.doors;
  assert.ok(d0.reach && !d0.bf, JSON.stringify(d0)); assert.ok(d1.reach && d1.bf);
  assert.deepEqual(d0.step, { drop: 0.55, steps: 3, ramp: 6.6 });
  assert.equal(v.metrics.stepped, 1);
  const is = v.issues.filter((i) => i.door === 0); assert.equal(is.length, 1); assert.equal(is[0].rule, 'door-steps'); assert.ok(/6\.6m \(기울기 1\/12 가정\)/.test(is[0].msg), is[0].msg);
  assert.equal(v.checks.find((c) => c.id === 'walk-bf').ok, false);
  assert.ok(v.steps[v.at(40, 40)] && !v.steps[v.at(60, 40)]);
  z.stairs = [{ ...stairAt(60, 37, -1, 0, 0.18) }];   // 단만 있는 턱
  const t2 = Wk.build(z, m, { roadNet: rn }); assert.ok(t2.doors[1].reach && !t2.doors[1].bf); assert.ok(/\(턱\)/.test(t2.issues[0].msg), t2.issues[0].msg);
});
t('지형 추정 계단(est): 무장애를 막지 않고 현관별로 현장 확인 알림 (수치지형 오차로 생긴 단차)', () => {
  const m = site(), z = Z.build(m, { roadNet: rn, anchors: ENT });
  z.stairs = [{ ...stairAt(40, 37, -1, 3, 0.55), est: true }];
  const v = Wk.build(z, m, { roadNet: rn }), [d0] = v.doors;
  assert.ok(d0.reach && d0.bf, JSON.stringify(d0));
  assert.deepEqual(d0.step, { drop: 0.55, steps: 3, ramp: 6.6, est: true });
  assert.ok(!v.steps[v.at(40, 40)]);
  const is = v.issues.filter((i) => i.door === 0); assert.deepEqual(is.map((i) => i.rule), ['door-steps-est']); assert.ok(/현장 확인/.test(is[0].msg));
});
t('동 평면 틀은 바꿔 끼울 수 있고, zones.js에 aptFrame이 있으면 같은 결과', () => {
  const pts = [[0, 0], [40, 0], [40, 12], [32, 12], [32, 14.5], [26, 14.5], [26, 12], [14, 12], [14, 14.5], [8, 14.5], [8, 12], [0, 12]];
  const one = () => ({ longX: true, backC: 12, dF: -1, cores: [[18, 22]] });
  assert.deepEqual(Wk.doorsOf({ pts }, 10, one).map((q) => [q.x, q.y, q.households]), [[20, 13, 20]]);
  if (Z.aptFrame) for (const P of [pts, rect(30, 25, 70, 37), rect(0, 0, 12, 50), pts.map(([x, y]) => [y, -x])]) {
    const a = Wk.frameOf(P), b = Z.aptFrame(P); assert.deepEqual([a.longX, a.backC, a.frontC, a.dF, a.cores], [b.longX, b.backC, b.frontC, b.dF, b.cores]);
  }
});
t('공동현관은 아파트 동에서만: 상가·경비실·작은 부속동은 빼고 추정', () => {
  const m = site({ more: [{ cls: 'building', pts: rect(75, 40, 95, 48) }, { cls: 'building', pts: rect(5, 40, 8.6, 43) }], texts: [{ s: '상가', x: 85, y: 44 }, { s: '101동 경비실', x: 6, y: 41 }] });
  const v = Wk.build(Z.build(m, { roadNet: rn, anchors: ENT }), m, { roadNet: rn });
  assert.equal(v.doors.length, 2); assert.ok(v.doors.every((d) => d.b === 0), JSON.stringify(v.doors.map((d) => d.b)));
});
t('결정론: 같은 입력이면 같은 결과', () => {
  const s = (v) => JSON.stringify({ d: v.doors, g: v.gates.map(({ cells, ...q }) => q), m: v.metrics, i: v.issues });
  assert.equal(s(make(site())), s(make(site())));
});
t('기준값마다 근거와 확인 여부가 있음', () => {
  for (const [k, v] of Object.entries(Wk.WALK)) { assert.ok(v.basis && v.label, k); assert.equal(typeof v.ok, 'boolean', k); }
});

console.log(`walknet ok ${n}`);
