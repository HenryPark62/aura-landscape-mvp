// tests/test_plan.py가 호출: node tests/plan_check.mjs → 실패하면 0이 아닌 종료 코드
// 리모델링 조경 계획 생성기(static/plan.js): 가상 노후 단지 현황 → 계획. 법정 판정·보행·프로그램 규칙·결정론
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), require = createRequire(import.meta.url);
const C = require(path.join(ROOT, 'static/cad.js')), L = require(path.join(ROOT, 'static/law.js'));
const load = (f) => import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static', f)).toString('base64'));
const Z = await load('zones.js'), R = await load('roads.js'), Wk = await load('walknet.js'), Plan = await load('plan.js');
let n = 0; const t = (name, fn) => { try { fn(); n += 1; } catch (e) { console.error(`실패: ${name}`); throw e; } };

const dir = path.join(ROOT, 'static/sample/old/before');
const before = C.applyChanges(C.loadSet(fs.readdirSync(dir).filter((f) => f.endsWith('.dxf')).map((f) => ({ name: f.replace(/\.dxf$/, ''), input: fs.readFileSync(path.join(dir, f)) }))).model, []);
// 단지 밖 도로 (예시 앵커와 같음): 남쪽 왕복 4차로, 서쪽·북쪽 왕복 2차로
const W = (pts, lanes, width) => ({ pts, lanes, width, edge: [width / 2, width / 2], walk: [3, 3] });
const anchors = { mapRoads: [W([[-150, -12], [-8, -12]], 4, 20), W([[-8, -12], [380, -12]], 4, 20), W([[-8, -12], [-8, 178]], 2, 12), W([[-8, 178], [-8, 330]], 2, 12), W([[-8, 178], [380, 178]], 2, 12)] };
const rn = R.build(R.fromAnchors(anchors, before.boundary)), z0 = Z.build(before, { roadNet: rn, anchors, autoGate: false, fireZones: false });
const ents = z0.entrances.filter((e) => e.edge).map((e) => ({ at: e.edge.at, n: e.edge.n }));
const gen = () => Plan.generate(before, { Zones: Z, entrances: ents, households: 504, name: 'plan' });
const g = gen(), m = C.applyChanges(g.model, []), M = g.plan.metrics;
const bld = (mm) => mm.areas.filter((a) => a.cls === 'building');
const rectOf = (a) => { const xs = a.pts.map((p) => p[0]), ys = a.pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const gap = (r, q) => Math.max(0, Math.max(q[0] - r[2], r[0] - q[2]), Math.max(q[1] - r[3], r[1] - q[3]));
const dongs = bld(m).filter((a) => /^\d+동$/.test(a.name || '')), roles = (r) => m.areas.filter((a) => a.cls === 'paving' && a.role === r);

t('동 배치·층수는 그대로, 관리동·동 경비실은 없애고 옛 관리동 자리에 커뮤니티센터 + 티하우스', () => {
  const key = (a) => `${a.name}/${a.floors}/${JSON.stringify(a.pts)}`;
  assert.deepEqual(dongs.map(key).sort(), bld(before).filter((a) => /^\d+동$/.test(a.name || '')).map(key).sort());
  assert.equal(dongs.length, 6); assert.equal(bld(m).length, 9);   // 동 6 + 상가 + 커뮤니티센터 + 티하우스
  const com = bld(m).find((a) => a.name === '커뮤니티센터'); assert.ok(com && com.floors === 2);
  assert.equal(Z.annexKind(m, com), 'community');
  // 주민 카페 티하우스: 에셋 건물(건축물로 집계), 아치 정면이 커뮤니티센터 쪽, 둘 사이 8~18m 정원
  const tea = m.areas.find((a) => a.cls === 'building' && a.asset === 'archTeahouse');
  assert.ok(tea, '티하우스 건물'); assert.equal(Z.annexKind(m, tea), 'teahouse'); assert.equal(tea.floors, 2);
  { const g = gap(rectOf(tea), rectOf(com)); assert.ok(g >= 8 && g <= 18, `센터와 ${g}m`);
    const tc = [(tea.bb[0] + tea.bb[2]) / 2, (tea.bb[1] + tea.bb[3]) / 2], cc = [(com.bb[0] + com.bb[2]) / 2, (com.bb[1] + com.bb[3]) / 2];
    assert.ok(tea.face[0] * (cc[0] - tc[0]) + tea.face[1] * (cc[1] - tc[1]) > 0, '정면이 센터 쪽'); }
  for (const d of dongs) assert.ok(gap(rectOf(com), rectOf(d)) >= Plan.PLAN.community.v.balcony - 2.6, `${d.name}에서 ${gap(rectOf(com), rectOf(d))}m`);   // 발코니 10m (계단실 2.5m 포함한 외곽 기준)
  assert.equal(g.plan.removed.length, 7);
});
t('도면 엔진 기준·충돌: 미달 없음, 충돌 없음', () => {
  assert.deepEqual(C.checks(m).items.filter((i) => !i.ok).map((i) => i.key), []);
  assert.deepEqual(C.conflicts(m).map((c) => c.msg), []);
});
t('법령 판정: 미달 없음 (조경면적·식재면적·교목·관목·상록·소방차 전용구역·필수 주민공동시설)', () => {
  const ev = L.evaluate(m, { households: 504 }), bad = ev.items.filter((i) => i.ok === false).map((i) => `${i.id}=${i.value}`);
  assert.deepEqual(bad, []);
  for (const id of ['landscapeArea', 'treeCount', 'shrubCount', 'evergreenTree', 'fireZone', 'requiredFacility']) assert.equal(ev.items.find((i) => i.id === id).ok, true, id);
  assert.equal(M.fireZones, M.buildings);
});
const an2 = { ...anchors, ...g.plan.anchors }, rn2 = R.build(R.fromAnchors(an2, m.boundary)), z = Z.build(m, { roadNet: rn2, anchors: an2 }), w = Wk.build(z, m, { roadNet: rn2 });
t('구획·보행: 문제 없음, 공동현관 18곳 모두 무장애로 단지 밖 보도까지, 출입구 3곳(정문 + 쪽문 2), 우회율 1.6 이하', () => {
  assert.deepEqual(z.issues.map((i) => i.msg), []); assert.deepEqual(z.checks.filter((c) => !c.ok).map((c) => c.id), []);
  assert.equal(w.metrics.doors, 18); assert.equal(w.metrics.reached, 18); assert.equal(w.metrics.bf, 18);
  assert.equal(w.metrics.gates, 3); assert.ok(w.metrics.prdMax <= 1.6 + 1e-9, `우회율 ${w.metrics.prdMax}`);
  assert.deepEqual(w.issues.map((i) => i.rule), []);
});
t('지하주차장 전제: 지상은 방문자 주차만, 지하 규모는 세대당 1.2대, 직선 경사로는 정문에서 15m 넘게 들어와 지하주차장 자리에 닿음', () => {
  assert.equal(m.stalls.length, Plan.PLAN.visitor.v); assert.equal(M.parkNeed, 605); assert.ok(M.deckArea * 2 / Plan.PLAN.stallArea.v >= 600);
  const ramp = m.objects.find((o) => o.type === 'parking'); assert.ok(ramp && ramp.asset === 'kr:KR-PRK-003_straight_ramp');
  const rr = rectOf(roles('ramp')[0]); assert.ok(rr[1] - ents[0].at[1] >= Plan.PLAN.rampIn.v, `정문에서 ${rr[1] - ents[0].at[1]}m`);   // 정문(남쪽 경계)에서 경사로 들머리까지
  assert.ok(Math.abs(ramp.x - ents[0].at[0]) < 1.5 && Math.abs((rr[2] - rr[0]) - 7.5) < 0.01 && Math.abs((rr[3] - rr[1]) - 24) < 0.01);   // 정문에서 곧게, 7.5 × 24m
  const G0 = g.plan.grid; let onDeck = false; for (let y = rr[3] - 2; y < rr[3] + 5; y += 0.5) if (g.plan.deck[Math.round((y - G0.y0) / G0.cell) * G0.nx + Math.round((ramp.x - G0.x0) / G0.cell)]) onDeck = true; assert.ok(onDeck, '경사로 끝이 지하주차장 자리에 닿지 않음');
  assert.ok(fs.existsSync(path.join(ROOT, 'static/models/kr/KR-PRK-003_straight_ramp.glb')));
  assert.ok(m.stalls.every((s) => s.w === 2.5 && s.d === 5));
});
t('소방차 진입로: 동마다 현관 쪽 6m 진입로 + 전용구역 6×12m, 정문과 이어지고 막다른 끝은 고리로', () => {
  assert.equal(roles('access').length, 6); assert.ok(roles('trunk').length >= 3); assert.ok(roles('link').length >= 4);
  for (const a of roles('access')) { const r = rectOf(a); assert.ok(Math.abs(Math.min(r[2] - r[0], r[3] - r[1]) - Plan.PLAN.lane.v) < 0.51); }
  const fz = m.objects.filter((o) => o.type === 'firezone'); assert.ok(fz.every((o) => Math.max(o.w, o.d) === 12 && Math.min(o.w, o.d) === 6));
  for (const d of dongs) assert.ok(fz.some((o) => gap([o.x, o.y, o.x, o.y], rectOf(d)) < 13), `${d.name} 전용구역`);
});
t('중앙 광장 600㎡ 이상(짧은 변 14~21m), 어린이놀이터 2곳은 발코니 10m·차도 3m 이격하고 50m 넘게 떨어짐, 주민운동시설', () => {
  const pz = g.plan.yards.find((y) => y.kind === 'plaza'), r = pz.r, sh = Math.min(r[2] - r[0], r[3] - r[1]);
  assert.ok((r[2] - r[0]) * (r[3] - r[1]) >= 600 && sh >= 14 && sh <= 21);
  const plays = g.plan.yards.filter((y) => y.kind === 'play'); assert.equal(plays.length, 2);
  const c = plays.map((y) => [(y.r[0] + y.r[2]) / 2, (y.r[1] + y.r[3]) / 2]); assert.ok(Math.hypot(c[0][0] - c[1][0], c[0][1] - c[1][1]) > 50);
  for (const y of plays) { for (const d of dongs) assert.ok(gap(y.r, rectOf(d)) >= 10 - 2.6); for (const a of [...roles('road'), ...roles('stalls'), ...roles('ramp')]) assert.ok(gap(y.r, rectOf(a)) >= 3); }
  assert.ok(g.plan.yards.some((y) => y.kind === 'fitness'));
  // 휴게정원·텃밭은 다른 마당과 떨어진 띠에 (한 띠에 몰지 않음), 마당마다 에셋 키트
  const cen = (y) => [(y.r[0] + y.r[2]) / 2, (y.r[1] + y.r[3]) / 2], rest = g.plan.yards.find((y) => y.kind === 'rest'), kit = g.plan.yards.find((y) => y.kind === 'kitchen');
  assert.ok(rest && kit); for (const y of plays) assert.ok(Math.hypot(cen(rest)[0] - cen(y)[0], cen(rest)[1] - cen(y)[1]) >= 35);
  for (const k of ['netTower', 'glassTeahouse', 'mirrorPond', 'mossyRocks', 'portalPergola', 'ribbedBench', 'canopyTeahouse']) assert.ok(m.objects.some((o) => o.asset === k), k);
  assert.ok(m.objects.filter((o) => o.type === 'garden').length >= 6 && m.objects.filter((o) => o.type === 'fitness').length === 5);
  assert.equal(m.objects.filter((o) => o.type === 'play' && o.w > 5).length, 2); assert.ok(m.objects.filter((o) => o.type === 'bench').length >= 8);   // 놀이터 둘레 보호자 자리
  for (const a of m.areas.filter((q) => q.cls === 'paving')) assert.ok(a.mat, `포장 재질 없음: ${a.role}`);   // 포장 위계
  assert.ok(new Set(m.areas.filter((q) => q.cls === 'paving').map((q) => q.mat)).size >= 8);
});
t('식재: 법정 수량(대형목 가중)·상록 20%, 지하주차장 위에는 대형목·기존 수목 없음, 가로수는 줄 맞춤', () => {
  assert.ok(M.treeCredit >= M.treeNeed && M.shrubs >= M.shrubNeed && M.evergreenRatio >= 20);
  assert.equal(M.treesKept + M.treesRemoved, before.objects.filter((o) => o.cat === 'tree').length);
  const G0 = g.plan.grid, onDeck = (o) => g.plan.deck[Math.round((o.y - G0.y0) / G0.cell) * G0.nx + Math.round((o.x - G0.x0) / G0.cell)];
  const trees = m.objects.filter((o) => o.cat === 'tree');
  assert.equal(trees.filter((o) => (o.kept || o.h >= 7) && onDeck(o)).length, 0);
  const allee = trees.filter((o) => o.role === 'allee'); assert.ok(allee.length >= 40);
  assert.ok(trees.every((o) => o.spec && o.label && o.x0 === o.x));
  assert.ok(M.cpa >= 0.3 && M.cpa <= 1.0, `수관투영 ${M.cpa}`);
});
t('면적: 포장·식재·건물이 대지를 빈틈없이 나눔, 조경면적 50% 넘음', () => {
  const sum = (cl) => m.areas.filter((a) => a.cls === cl).reduce((s, a) => s + a.area, 0), bA = bld(m).reduce((s, a) => s + (a.area || (rectOf(a)[2] - rectOf(a)[0]) * (rectOf(a)[3] - rectOf(a)[1])), 0);
  assert.ok(Math.abs(sum('planting') + M.paving + bA - M.site) < M.site * 0.02, `${sum('planting')} + ${M.paving} + ${bA} ≠ ${M.site}`);
  assert.ok(M.plantingRatio > 50);
  assert.ok(m.areas.filter((a) => a.cls === 'lawn').length >= 4);   // 넓은 띠 가운데 잔디마당
});
t('결정론: 같은 입력이면 같은 계획, 기준값마다 근거', () => {
  const s = (v) => JSON.stringify({ a: v.model.areas.map((a) => [a.cls, a.pts]), o: v.model.objects.map((o) => [o.type, o.x, o.y, o.label]), m: v.plan.metrics });
  assert.equal(s(gen()), s(g));
  for (const [k, v] of Object.entries(Plan.PLAN)) { assert.ok(v.basis && v.label, k); assert.equal(typeof v.ok, 'boolean', k); }
  assert.ok(g.plan.log.length >= 8 && g.plan.log.every((l) => l.step && l.msg));
});
t('다른 대지: 비스듬한(20°) 한 동짜리 대지도 계획이 나오고, 아파트 동이 없으면 null', () => {
  const rot = ([x, y]) => { const c = Math.cos(0.35), s = Math.sin(0.35); return [x * c - y * s, x * s + y * c]; };
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(rot);
  const one = { ext: [-40, 0, 110, 120], boundary: rect(0, 0, 100, 80), texts: [], objects: [], stalls: [], lines: [], areas: [{ cls: 'boundary', pts: rect(0, 0, 100, 80) }, { cls: 'building', name: '101동', floors: 15, pts: rect(25, 34, 75, 46) }] };
  const q = Plan.generate(one, { Zones: Z, entrances: [{ at: rot([50, 0]), n: rot([0, -1]) }], households: 120 });
  assert.ok(q && Math.abs(q.plan.theta - 0.35) < 1e-6);
  assert.ok(q.model.areas.filter((a) => a.cls === 'paving').length > 5 && q.model.objects.some((o) => o.type === 'firezone') && q.model.objects.some((o) => o.cat === 'tree'));
  const B = one.boundary, inB = ([x, y]) => { let ins = false; for (let i = 0, j = B.length - 1; i < B.length; j = i++) { const [xi, yi] = B[i], [xj, yj] = B[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
  assert.ok(q.model.objects.filter((o) => o.cat === 'tree').every((o) => inB([o.x, o.y])));
  assert.equal(Plan.generate({ ...one, areas: [one.areas[0]] }, { Zones: Z }), null);
});

t('계획 방향(주민 비교 대안): 놀이 중심안은 놀이터 3곳·쉼터 2곳·현관에서 더 가깝게, 녹지·휴게 중심안은 휴게정원 2곳·교목 더 많이, 모두 법령 미달·충돌 없음', () => {
  const cen = (y) => [(y.r[0] + y.r[2]) / 2, (y.r[1] + y.r[3]) / 2], doorsW = g.plan.doors;
  const toPlay = (q) => { const ps = q.plan.yards.filter((y) => y.kind === 'play').map((y) => { const xs = y.pts.map((p) => p[0]), ys = y.pts.map((p) => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; });
    return doorsW.reduce((s, d) => s + Math.min(...ps.map((c) => Math.hypot(c[0] - d[0], c[1] - d[1]))), 0) / doorsW.length; };
  const kinds = (q, k) => q.plan.yards.filter((y) => y.kind === k).length;
  const out = {};
  for (const focus of ['play', 'green']) {
    const q = Plan.generate(before, { Zones: Z, entrances: ents, households: 504, name: 'plan', focus }), mq = C.applyChanges(q.model, []);
    assert.deepEqual(L.evaluate(mq, { households: 504 }).items.filter((i) => i.ok === false).map((i) => i.id), [], focus);
    assert.deepEqual(C.conflicts(mq).map((c) => c.kind), [], focus);
    out[focus] = q;
  }
  assert.equal(kinds(out.play, 'play'), 3); assert.equal(kinds(out.play, 'canopy'), 2);
  assert.ok(toPlay(out.play) < toPlay(g), `놀이 중심안 ${toPlay(out.play)}m, 균형안 ${toPlay(g)}m`);
  assert.equal(kinds(out.green, 'rest'), 2); assert.ok(out.green.plan.metrics.trees > M.trees + 50, `${out.green.plan.metrics.trees} vs ${M.trees}`);
  assert.equal(JSON.stringify(Plan.generate(before, { Zones: Z, entrances: ents, households: 504, name: 'plan', focus: 'balance' }).plan.metrics), JSON.stringify(M));   // balance = 기본
});
console.log(`plan ok ${n}`);
