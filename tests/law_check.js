// tests/test_law.py가 호출: node tests/law_check.js → 실패하면 0이 아닌 종료 코드
// 법령 기준(static/law.js) 판정과 수량표(범례) 수종 짝짓기를 확인. 공개 예시 도면과 직접 만든 작은 도면만 씀
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../static/cad.js');
const L = require('../static/law.js');
const ROOT = path.join(__dirname, '..');
let n = 0;
const t = (name, fn) => { try { fn(); n += 1; } catch (e) { console.error(`FAIL ${name}`); throw e; } };

const { model } = C.load(fs.readFileSync(path.join(ROOT, 'static/sample/sample_site.dxf')));
const cur = C.applyChanges(model, []);
const item = (ev, id) => ev.items.find((i) => i.id === id);

t('의무 조경면적과 수량 기준', () => {
  const ev = L.evaluate(cur);
  const site = L.geom.polyArea(model.boundary);
  assert.equal(ev.ratio, 0.15);
  assert.ok(Math.abs(ev.duty_m2 - site * 0.15) < 0.06);
  assert.equal(ev.needTrees, Math.ceil(site * 0.15 * 0.2 - 1e-9));          // 식재지 면적이 아니라 의무 조경면적 기준
  assert.equal(ev.needShrubs, Math.ceil(site * 0.15 - 1e-9));
  assert.equal(item(ev, 'treeCount').ok, false);                              // 예시 도면: 교목 45주, 47주 필요
  assert.equal(item(ev, 'treeCount').margin, 45 - ev.needTrees);
  assert.equal(item(ev, 'evergreenTree').need.startsWith(`${Math.ceil(ev.needTrees * 0.2)}주`), true);   // 규정 수량의 20%
  assert.equal(item(ev, 'naturalGround').ok, null);                           // 자연·인공지반 구분이 없는 도면은 판정 보류
  assert.equal(item(ev, 'landscapeArea').ok, true);
  assert.equal(C.checks(cur).items.find((i) => i.key === 'treePerM2').need, `${ev.needTrees}주 이상`);   // 도면 엔진과 같은 수치
});

t('단지 설정: 대지면적·비율·용도지역', () => {
  const small = L.evaluate(cur, { siteArea: 1000 });
  assert.equal(small.duty_m2, 150); assert.equal(small.needTrees, 30); assert.equal(item(small, 'treeCount').ok, true);
  assert.equal(L.evaluate(cur, { ratio: 0.1 }).ratio, 0.1);
  assert.equal(L.evaluate(cur, { gfa: 1500 }).ratio, 0.10);                   // 연면적 1,000~2,000㎡: 10%
  assert.equal(L.evaluate(cur, { gfa: 500 }).ratio, 0.05);
  const com = L.evaluate(cur, { zone: 'com' });
  assert.equal(com.needTrees, Math.ceil(com.duty_m2 * 0.1 - 1e-9));           // 상업지역 0.1주
});

t('식재 면적은 완전 중복과 사선 교차 구역을 한 번만 계산', () => {
  const p = { cls:'planting', layer:'녹지', pts:[[0,0],[10,0],[0,10]], area:50 };
  const q = { ...p, pts:[[0,0],[10,0],[10,10]] };
  const overlapping = { ...cur, areas:[p, q, { ...p, pts:[...p.pts].reverse() }] };
  const result = L.evaluate(overlapping, { siteArea:1000, ratio:0.1 });
  assert.equal(C.checks(overlapping).planting_m2, 75);
  assert.equal(item(result, 'landscapeArea').ok, false);
  assert.equal(item(result, 'landscapeArea').margin, -25);
});

t('세대수에 따른 시설 기준', () => {
  const ev = L.evaluate(cur, { households: 699 });
  assert.match(item(ev, 'communityArea').need, /^1747\.5㎡/);                 // 세대당 2.5㎡
  assert.match(item(L.evaluate(cur, { households: 1200 }), 'communityArea').need, /^2900㎡/);   // 500 + 세대당 2
  assert.equal(item(L.evaluate(cur, { households: 80 }), 'fireZone').ok, 'na');                 // 100세대 미만
  assert.equal(item(L.evaluate(cur), 'requiredFacility').ok, null);           // 세대수 미입력: 판정 보류
  assert.equal(item(L.evaluate(cur, { households: 120 }), 'requiredFacility').ok, 'na');
});

t('가로변 조경: 20m 이상 도로', () => {
  assert.equal(item(L.evaluate(cur, { road: 15 }), 'roadside').ok, 'na');
  assert.equal(item(L.evaluate(cur, { road: 25 }), 'roadside').ok, 'na');                    // 대지 2,000㎡ 미만 (예시 도면 1,536㎡)
  assert.equal(item(L.evaluate(cur, { road: 25, siteArea: 3000 }), 'roadside').ok, null);    // 적용 대상: 가로변 배치는 도면에서 따로 확인
  assert.equal(item(L.evaluate(cur, { road: null }), 'roadside').ok, null);   // 도로 폭을 모르면 판정 보류
});

t('빼기 전후 비교', () => {
  const before = L.evaluate(cur);
  const ever = cur.objects.find((o) => o.type === 'conifer');
  const d = L.diff(before, L.evaluate(C.applyChanges(model, [{ op: 'delete', id: ever.id }])));
  const tc = d.find((q) => q.id === 'treeCount'), ec = d.find((q) => q.id === 'evergreenTree');
  assert.equal(tc.margin, item(before, 'treeCount').margin - 1);
  assert.equal(ec.margin, item(before, 'evergreenTree').margin - 1);
  assert.equal(ec.broke, item(before, 'evergreenTree').margin === 0);        // 여유 0에서 1주 빼면 미달로 바뀜
  assert.deepEqual(L.diff(before, before), []);
});

t('변경 절차: 경미·신고·허가', () => {
  const tree = model.objects.find((o) => o.cat === 'tree');
  assert.equal(L.procedure(model, [], C.TYPES).tier, 'none');
  assert.equal(L.procedure(model, [{ op: 'delete', id: tree.id }, { op: 'add', type: 'lamp', x: 1, y: 1 }], C.TYPES).tier, 'minor');   // 수목 일부 제거, 보안등 교체
  const one = L.procedure(model, [{ op: 'add', type: 'pavilion', x: 5, y: 5 }], C.TYPES);
  assert.equal(one.tier, 'report'); assert.ok(one.share > 0 && one.share <= 0.1);
  const many = Array.from({ length: 4 }, (_, i) => ({ op: 'add', type: 'community', x: 5 + i, y: 5 }));   // 8×6m 4동 = 192㎡
  assert.equal(L.procedure(model, many, C.TYPES).tier, 'permit');
  assert.equal(L.procedure(model, [{ op: 'add', type: 'manhole', x: 3, y: 3 }], C.TYPES).tier, 'minor');   // 현장 확인 장애물은 시설 변경이 아님
});

t('인정 수량과 최소 규격', () => {
  assert.equal(L.creditOf({ cat: 'tree', spec: 'H4.0xB12' }), 2);
  assert.equal(L.creditOf({ cat: 'tree', spec: 'H5.0xR20' }), 4);
  assert.equal(L.creditOf({ cat: 'tree', spec: 'H4.5xR30' }), 8);
  assert.equal(L.creditOf({ cat: 'tree', evergreen: true, spec: 'H5.0xW3.0' }), 4);
  for (const spec of ['H4.0xB12', 'H5.0xR20', 'H3.0xR8', 'H2.5xW1.2']) for (const evergreen of [false, true])
    assert.equal(L.creditOf({ cat: 'tree', evergreen, spec }), C.creditOf({ cat: 'tree', evergreen, spec }));   // 도면 엔진과 같은 표
});

// ---- 직접 만든 작은 도면: 자연·인공지반, 수량표(범례), 건물 옆 수목
const dxf = (ents) => ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...ents.flat().map(String), '0', 'ENDSEC', '0', 'EOF'].join('\n');
const ins = (l, b, x, y) => ['0', 'INSERT', '8', l, '2', b, '10', x, '20', y];
const txt = (l, s, x, y, h = 0.3) => ['0', 'TEXT', '8', l, '10', x, '20', y, '40', h, '1', s];
const rect = (l, x0, y0, x1, y1) => ['0', 'LWPOLYLINE', '8', l, '90', 4, '70', 1, '10', x0, '20', y0, '10', x1, '20', y0, '10', x1, '20', y1, '10', x0, '20', y1];
const tiny = C.load(dxf([
  rect('L-대지경계', 0, 0, 40, 30), rect('A-건물', 20, 18, 36, 28),
  rect('L-식재지-자연', 1, 1, 15, 11), rect('L-식재지-인공', 20, 1, 30, 11),
  ins('L-교목', 'TL01', 5, 5), ins('L-교목', 'TL01', 8, 5), ins('L-교목', 'TE02', 25, 5), ins('L-교목', 'TL03', 24, 17),
  ins('물량표', 'TL01', 60, 20), txt('물량표', '왕벚나무', 61, 20), txt('물량표', 'H4.0xB12', 64, 20), txt('물량표', '2', 67, 20),
  ins('물량표', 'TE02', 60, 19), txt('물량표', '전나무', 61, 19), txt('물량표', 'H2.5xW1.2', 64, 19),
  ins('물량표', 'TL03', 60, 18), txt('물량표', '느티나무', 61, 18), txt('물량표', 'H4.5xR25', 64, 18), txt('물량표', '수목 수량표', 61, 22),
])).model;

t('수량표(범례)로 블록과 수종 짝짓기', () => {
  assert.deepEqual(tiny.legend.TL01, { sp: '왕벚나무', sizes: ['H4.0xB12'] });
  const by = (b) => tiny.objects.filter((o) => o.block === b);
  assert.equal(by('TL01').length, 2);
  assert.ok(by('TL01').every((o) => o.label === '왕벚나무' && o.spec === 'H4.0xB12' && !o.evergreen));
  assert.ok(by('TE02').every((o) => o.label === '전나무' && o.type === 'conifer' && o.evergreen));
  assert.equal(by('TL03')[0].label, '느티나무');
  assert.equal(tiny.objects.length, 4);                                       // 대지 밖 물량표 기호는 객체가 아님
});

t('자연지반·인공지반, 뿌리 강한 수종, 개구부', () => {
  const ev = L.evaluate(C.applyChanges(tiny, []), { region: 'yongin' });
  const ng = item(ev, 'naturalGround');
  assert.equal(ng.value, '140㎡'); assert.equal(ng.ok, true);                 // 의무 180㎡의 10% = 18㎡
  assert.equal(item(ev, 'soilDepth').count, 1);                               // 인공지반 위 교목 1주 (전나무)
  assert.equal(item(ev, 'soilDepth').ok, null);
  assert.deepEqual(item(ev, 'rootBarrier').ids, [tiny.objects.find((o) => o.label === '느티나무').id]);   // 외벽 1m
  assert.equal(item(ev, 'rootBarrier').ok, null);
  assert.equal(item(ev, 'openingClear').ids.length, 1);
  assert.equal(item(ev, 'treeCount').value, '인정 7주 (실수량 4주)');         // 왕벚 H4·B12 2주 × 2 + 전나무 1 + 느티 H4.5·R25 2주 (4주는 수고 5m부터)
  assert.equal(item(ev, 'localSpecies').value, '1주 (전나무)');               // 용인: 시목 가정
});

// ---- 시설 이름 표기 + 인출선: 블록 없이 그린 시설을 화살 끝 자리에 세움
const leader = (l, pts) => ['0', 'LEADER', '8', l, ...pts.flatMap(([x, y]) => ['10', x, '20', y])];
t('인출선 표기로 시설 세우기', () => {
  const m = C.load(dxf([
    rect('L-대지경계', 0, 0, 40, 30), ins('L-시설물', 'BENCH01', 30, 20),
    txt('L-계획-TEXT', '파고라A', 12, 25, 0.5), leader('L-계획-DIM', [[8, 20], [11.5, 25.2]]),          // 화살 끝 (8, 20), 꼬리는 글자 앞
    txt('L-계획-TEXT', '앉음벽', 20, 6, 0.5), leader('L-계획-DIM', [[18, 9], [21.6, 6.3]]),             // 꼬리가 글자 뒤
    txt('L-계획-TEXT', '등의자', 31, 24, 0.5), leader('L-계획-DIM', [[30.5, 20.5], [30.8, 24.2]]),      // 이미 벤치 블록이 있는 자리: 더하지 않음
    txt('L-계획-TEXT', '하부:평의자', 12, 24, 0.5), leader('L-계획-DIM', [[8, 20], [11.5, 24.2]]),      // 딸린 설명: 건너뜀
    txt('L-계획-TEXT', '놀이터 예정', 5, 5, 0.5),                                                       // 인출선 없음: 건너뜀
  ])).model;
  const by = m.objects.filter((o) => o.byLabel);
  assert.equal(m.labelFacilities, 2);
  assert.deepEqual(by.map((o) => [o.type, o.label, o.x, o.y]), [['shelter', '파고라A', 8, 20], ['seatwall', '앉음벽', 18, 9]]);
  assert.ok(by.every((o) => /^F\d+$/.test(o.id) && o.origin === 'design'));
  assert.equal(m.objects.filter((o) => o.type === 'bench').length, 1);
  assert.equal(C.TYPES.seatwall.label, '앉음벽');
});

t('현장 도로: 덮은 식재지만큼 조경면적이 줄고, 변경 절차는 포장 면적(길이 × 폭)을 시설 추가로 봄', () => {
  const pa = model.areas.filter((a) => a.cls === 'planting' && a.pts && a.pts.length >= 3).sort((a, b) => b.area - a.area)[0];
  const xs = pa.pts.map((q) => q[0]), ys = pa.pts.map((q) => q[1]), cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const road = { op: 'road', kind: 'walk', pts: [[Math.min(...xs) - 5, cy], [Math.max(...xs) + 5, cy]], n: 1 };
  const before = item(L.evaluate(cur), 'landscapeArea'), after = item(L.evaluate(C.applyChanges(model, [road])), 'landscapeArea');
  const lost = C.roadPlantingLoss(C.applyChanges(model, [road])).total;
  assert.ok(lost > 0);
  assert.ok(Math.abs(parseFloat(before.value) - parseFloat(after.value) - lost) < 0.11, `${before.value} → ${after.value} (${lost}㎡)`);
  const pr = L.procedure(model, [road], C.TYPES), len = C.roadLen(road.pts);
  assert.ok(Math.abs(pr.area - Math.round(len * 3 * 10) / 10) < 0.11);
  assert.ok(pr.reasons.some((r) => r.includes('보행로')));
  assert.notEqual(pr.tier, 'minor');
});

console.log(`law ok ${n}`);
