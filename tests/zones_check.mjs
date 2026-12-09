// tests/test_cad.py가 호출: node tests/zones_check.mjs → 실패하면 0이 아닌 종료 코드
// 구획 계층(static/zones.js) 규칙: 포장면 추정, 주차 통로, 출입구까지 차도 연결, 길목 볼라드, 보안등, 결정론
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// 브라우저용 ES 모듈(.js)이라 소스를 그대로 불러옴
const Z = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static/zones.js')).toString('base64'));
let n = 0; const t = (name, fn) => { fn(); n += 1; };
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const stall = (x, y) => ({ pts: rect(x, y, x + 2.3, y + 5), w: 2.3, d: 5 });
// 100×60m 대지: 가운데 동, 위아래 녹지 띠, 남쪽에 주차면 8칸(뒤는 녹지), 서쪽 가장자리로 열린 포장면
const site = (extra = {}) => ({
  ext: [0, 0, 100, 60], boundary: rect(0, 0, 100, 60), texts: [], objects: [],
  areas: [
    { cls: 'building', pts: rect(30, 25, 70, 37) },
    { cls: 'planting', pts: rect(0, 50, 100, 60) },          // 북쪽 녹지
    { cls: 'planting', pts: rect(20, 0, 100, 4) },           // 주차면 뒤 녹지
    { cls: 'planting', pts: rect(96, 4, 100, 50) },          // 동쪽 녹지
  ],
  stalls: Array.from({ length: 8 }, (_, i) => stall(40 + i * 2.3, 4)),
  ...extra,
});
const at = (z, x, y) => z.cls[Math.floor((y - z.grid.y0) / z.grid.cell) * z.grid.nx + Math.floor((x - z.grid.x0) / z.grid.cell)];

const z = Z.build(site());
t('건물도 녹지도 아닌 곳은 포장면', () => {
  assert.equal(at(z, 10, 30), Z.K.HARD);
  assert.equal(at(z, 50, 30), Z.K.BUILDING);
  assert.equal(at(z, 50, 55), Z.K.PLANTING);
  assert.equal(at(z, -1, -1), Z.K.VERGE);
});
t('주차면과 그 앞 통로', () => {
  assert.equal(at(z, 45, 6), Z.K.STALL);
  assert.equal(at(z, 45, 11), Z.K.ROAD);      // 주차면 앞(북쪽) 6m 통로
  assert.equal(at(z, 45, 2), Z.K.PLANTING);   // 뒤는 녹지 그대로
  assert.ok(Math.abs(z.area['주차구획'] - 8 * 11.5) < 6);
});
t('모든 주차 통로가 대지 가장자리(출입구)와 차도로 이어짐', () => {
  assert.equal(z.issues.length, 0);
  assert.equal(z.entrances.length, 1);
  assert.equal(z.entrances[0].how, 'auto');
  assert.ok(z.routes.length >= 1);
  // 통로에서 출입구까지 ROAD 칸만 밟고 갈 수 있음
  const { nx, ny, x0, y0, cell } = z.grid, id = (x, y) => Math.floor((y - y0) / cell) * nx + Math.floor((x - x0) / cell);
  const seen = new Uint8Array(nx * ny), q = [id(45, 11)]; seen[q[0]] = 1;
  while (q.length) { const u = q.pop(); for (const d of [1, -1, nx, -nx, nx + 1, nx - 1, -nx + 1, -nx - 1]) { const v = u + d; if (v >= 0 && v < nx * ny && !seen[v] && (z.cls[v] === Z.K.ROAD || z.cls[v] === Z.K.STALL)) { seen[v] = 1; q.push(v); } } }
  assert.ok(seen[id(z.entrances[0].x, z.entrances[0].y)]);
});
t('도면 글자(정문·필로티)로 출입구를 잡음', () => {
  const z2 = Z.build(site({ texts: [{ s: '정문', x: 3, y: 30 }] }));
  assert.equal(z2.entrances[0].how, 'text');
  assert.ok(Math.hypot(z2.entrances[0].x - 3, z2.entrances[0].y - 30) < 6);
  const z3 = Z.build(site(), { entrances: [{ x: 80, y: 45 }] });
  assert.equal(z3.entrances[0].how, 'anchor');
});
t('막힌 주차면·끊긴 주차장은 issues에 남김', () => {
  const s = site();
  s.areas.push({ cls: 'planting', pts: rect(38, 9.5, 60, 12) });   // 주차면 바로 앞을 녹지로 막음
  const zb = Z.build(s);
  assert.ok(zb.issues.some((q) => q.rule === 'stall-front'));
});
t('길목 볼라드와 보안등', () => {
  // 차도 옆으로 폭 4m 보행 길목 하나: 동(30~70) 서쪽 벽과 녹지 사이
  const s = site(); s.areas.push({ cls: 'planting', pts: rect(0, 16, 26, 50) });
  const zb = Z.build(s, { entrances: [{ x: 2, y: 10 }] });
  const lamps = zb.props.filter((p) => p.type === 'lamp'), bol = zb.props.filter((p) => p.type === 'bollard');
  assert.ok(lamps.length >= 4);
  for (let i = 0; i < lamps.length; i++) for (let j = i + 1; j < lamps.length; j++) assert.ok(Math.hypot(lamps[i].x - lamps[j].x, lamps[i].y - lamps[j].y) >= 20 - 1e-6);
  for (const p of lamps) assert.equal(at(zb, p.x, p.y), Z.K.PLANTING);       // 보안등은 녹지 가장자리에
  for (const p of bol) assert.notEqual(at(zb, p.x, p.y), Z.K.PLANTING);      // 볼라드는 포장면 위에
  for (const p of bol) assert.notEqual(at(zb, p.x, p.y), Z.K.BUILDING);
  // 도면에 보안등이 이미 있으면 규칙으로 더하지 않음
  const s2 = site({ objects: [{ type: 'lamp', x: 10, y: 10 }] });
  assert.equal(Z.build(s2).props.filter((p) => p.type === 'lamp').length, 0);
});
t('결정론: 같은 도면이면 같은 결과', () => {
  const a = Z.build(site()), b = Z.build(site());
  assert.deepEqual(Array.from(a.cls), Array.from(b.cls));
  assert.deepEqual(a.props, b.props);
});
t('녹지 면이 없는 도면은 포장면을 추정하지 않음', () => {
  const s = site(); s.areas = s.areas.filter((a) => a.cls !== 'planting');
  const zn = Z.build(s);
  assert.equal(zn.planted, false);
  assert.equal(zn.props.filter((p) => p.rule !== 'boundary').length, 0);   // 경계 울타리(규칙 9)만
  assert.equal(zn.area['차도'] || 0, 0);
});
t('소방차 전용구역: 동마다 한 곳, 포장면 위, 건물에서 떨어짐', () => {
  const fz = z.props.filter((p) => p.type === 'firezone');
  assert.equal(fz.length, 1);
  assert.deepEqual([fz[0].w, fz[0].d], Z.LAW.fireZone.v);
  assert.ok([Z.K.HARD, Z.K.ROAD].includes(at(z, fz[0].x, fz[0].y)));
  assert.ok(z.checks.find((c) => c.id === 'fire-zone').ok);
  // 차로(출입구→주차 통로 중심선 3m 안)를 막지 않음
  for (const r of z.routes) for (const [x, y] of r) assert.ok(Math.hypot(x - fz[0].x, y - fz[0].y) > 3 + 0.1, '전용구역이 차로 위');
  // 차도 옆이 먼저: 구역이 차도에 붙음
  assert.equal(fz[0].on, 'road');
  const nearRoad = (zz, f) => { let m = Infinity; for (let j = 0; j < zz.grid.ny; j++) for (let i = 0; i < zz.grid.nx; i++) if (zz.cls[j * zz.grid.nx + i] === Z.K.ROAD) m = Math.min(m, Math.hypot(zz.grid.x0 + (i + 0.5) * zz.grid.cell - f.x, zz.grid.y0 + (j + 0.5) * zz.grid.cell - f.y)); return m; };
  assert.ok(nearRoad(z, fz[0]) <= Z.LAW.fireZone.v[0] / 2 + 1.5, '전용구역이 차도에서 떨어짐');
  // 차도 옆 자리가 없으면 비상차로(넓은 포장)의 가장자리에
  const ped = Z.build(site({ areas: [...site().areas, { cls: 'planting', pts: rect(20, 14, 96, 24) }] }));
  const pz = ped.props.filter((p) => p.type === 'firezone');
  assert.equal(pz.length, 1); assert.equal(pz[0].on, 'path');
  // 동 사이 틈(양쪽이 건물인 보행축)에는 놓지 않음: 두 동 사이 10m 포장 통로가 남쪽 보행 포장 띠로 이어지고, 차도(주차 통로)는 동쪽 끝에만
  const gap = Z.build(site({ stalls: Array.from({ length: 6 }, (_, i) => stall(82 + i * 2.3, 4)), areas: [
    { cls: 'building', pts: rect(20, 25, 45, 37) }, { cls: 'building', pts: rect(55, 25, 80, 37) },
    { cls: 'planting', pts: rect(0, 50, 100, 60) }, { cls: 'planting', pts: rect(0, 0, 82, 4) }, { cls: 'planting', pts: rect(96, 4, 100, 50) },
    { cls: 'planting', pts: rect(0, 14, 45, 24) }, { cls: 'planting', pts: rect(55, 14, 82, 24) }, { cls: 'planting', pts: rect(0, 24, 20, 50) }, { cls: 'planting', pts: rect(80, 24, 96, 50) },
    { cls: 'planting', pts: rect(20, 37, 45, 50) }, { cls: 'planting', pts: rect(55, 37, 80, 50) }] }));
  const inGapBand = (f) => { const t = (f.rot - 90) * Math.PI / 180; for (let u = -f.d / 2; u <= f.d / 2; u += 1) for (let v = -f.w / 2; v <= f.w / 2; v += 1) { const x = f.x + u * Math.cos(t) - v * Math.sin(t), y = f.y + u * Math.sin(t) + v * Math.cos(t); if (x > 45 && x < 55 && y > 25 && y < 37) return true; } return false; };
  for (const f of gap.props.filter((p) => p.type === 'firezone')) assert.ok(!inGapBand(f), `동 사이 통로에 놓임 (${f.x}, ${f.y})`);
  // 도면에 전용구역이 이미 있으면 더하지 않음
  assert.equal(Z.build(site({ objects: [{ type: 'firezone', x: 20, y: 30 }] })).props.filter((p) => p.type === 'firezone').length, 0);
});
t('겹침: 규칙 배치는 도면 시설·수목·앵커와 겹치지 않음', () => {
  // 보안등이 서던 자리에 도면 시설을 두면 그 자리는 비고, 남은 규칙 시설은 어느 도면 객체와도 겹치지 않음
  const bo = z.props.find((p) => p.type === 'lamp');
  const s2 = site({ objects: [{ id: 'F1', type: 'bench', cat: 'facility', label: '등의자', x: bo.x, y: bo.y, w: 1.8, d: 0.6, rot: 0 }, { id: 'T1', type: 'tree', cat: 'tree', label: '느티나무', x: 10, y: 30, r: 2 }] });
  const z2 = Z.build(s2);
  for (const p of z2.props) { const A = Z.footprint(p); if (!A) continue; for (const o of s2.objects) assert.ok(!Z.overlaps(A, Z.footprint(o)), `${p.type}(${p.x},${p.y})가 ${o.id}와 겹침`); }
  assert.ok(!z2.props.some((p) => p.type === 'lamp' && p.x === bo.x && p.y === bo.y));
  assert.equal(z2.conflicts.length, 0);
  // 맞닿기만 한 것은 겹침 아님
  assert.equal(Z.overlaps([[0, 0], [1, 0], [1, 1], [0, 1]], [[1, 0], [2, 0], [2, 1], [1, 1]]), false);
});
t('겹침: 현장 앵커가 도면 객체와 겹치면 그대로 두고 충돌로 알림 (경비실은 문주 아래 허용)', () => {
  const s3 = site({ objects: [{ id: 'T9', type: 'tree', cat: 'tree', label: '느티나무', x: 10, y: 40, r: 2 }] });
  const z3 = Z.build(s3, { anchors: { objects: [{ type: 'guard', x: 10, y: 40 }, { type: 'gate', x: 10, y: 20, rot: 90 }, { type: 'guard', x: 10, y: 22 }] } });
  assert.equal(z3.props.filter((p) => p.rule === 'anchor' && p.type === 'guard').length, 2);
  const c = z3.conflicts.filter((q) => q.cause === 'anchor');
  assert.equal(c.length, 1); assert.equal(c[0].a, 'T9'); assert.equal(c[0].sev, '충돌');
  assert.deepEqual(z.fire, { placed: 1, covered: 1, buildings: 1, shared: 0, drawn: 0 });   // 소방구역 배치 결과 요약
});
t('겹침: 사용자가 옮기거나 더한 객체가 규칙 시설과 겹치면 허용하되 충돌', () => {
  const fz = z.props.find((p) => p.type === 'firezone');
  const objs = [{ id: 'N1', type: 'bench', cat: 'facility', label: '등의자', x: fz.x, y: fz.y, w: 1.8, d: 0.6, origin: 'field' },
    { id: 'F7', type: 'bench', cat: 'facility', label: '등의자', x: fz.x, y: fz.y, w: 1.8, d: 0.6 }];   // 도면 그대로인 것은 대상 아님
  const c = Z.clash(z, objs);
  assert.equal(c.length, 1); assert.equal(c[0].a, 'N1'); assert.equal(c[0].cause, 'field'); assert.match(c[0].msg, /소방차 전용구역/);
});
t('겹침: 겹치지 않는 자리가 없으면 소방구역(법령)은 겹쳐 놓고 충돌로 알림', () => {
  const big = (id, x, y, w, d) => ({ id, type: 'deck', cat: 'facility', label: '데크', x, y, w, d, rot: 0 });
  const s4 = site({ objects: [big('D1', 58, 16, 76, 16), big('D2', 14.5, 31, 29, 36), big('D3', 83, 31, 24, 36), big('D4', 50, 43.5, 40, 13)] });
  const z4 = Z.build(s4), f4 = z4.props.filter((p) => p.type === 'firezone');
  assert.equal(f4.length, 1);
  assert.ok(z4.conflicts.some((q) => q.kind === '소방구역 겹침' && /^D\d$/.test(q.a)));
});
t('현장 보행 동선(walks): 주차면과 수목이 남고 정리 제안에 표시됨', () => {
  const s5 = site({ objects: [{ id: 'T5', type: 'tree', cat: 'tree', label: '청단풍', x: 45, y: 2, r: 1.5 }] });
  const z5 = Z.build(s5, { anchors: { walks: [{ pts: [[45, 0.5], [45, 9]], w: 3, label: '남쪽 동선' }] } });
  assert.equal(z5.stalls.length, s5.stalls.length);
  assert.equal(z5.cleared.filter(c => c.kind === 'stall').length, 2);
  assert.deepEqual(z5.cleared.filter((c) => c.kind === 'object').map((c) => c.id), ['T5']);
  assert.equal(at(z5, 45, 2), Z.K.HARD);                                     // 녹지였던 동선 칸은 포장
  assert.equal(z5.conflicts.filter((c) => c.kind === '동선 확보').length, 3);
  assert.ok(z5.conflicts.every((c) => c.kind !== '동선 확보' || c.sev === '주의'));
  const layout = Z.clearanceLayout(s5, { walks: [{ pts: [[45, 0.5], [45, 9]], w: 3 }] });
  assert.equal(Z.clearanceProposals(layout, [{ ...s5.objects[0], deleted: true }]).length, 0);
  assert.equal(Z.clearanceProposals(layout, [{ ...s5.objects[0], x: 51 }]).length, 0);
});
t('도로도 시설: 자동 차도(주차 통로)는 도면 수목·시설을 지나가지 않음', () => {
  const tr = { id: 'T6', type: 'tree', cat: 'tree', label: '느티나무', x: 45, y: 12, r: 2 };
  const z6 = Z.build(site({ objects: [tr] }));
  for (const y of [11.6, 12, 12.4]) for (const x of [44.6, 45, 45.4]) assert.notEqual(at(z6, x, y), Z.K.ROAD, `나무 줄기 둘레(${x},${y})가 차도`);
  assert.equal(at(z, 45, 12), Z.K.ROAD);   // 나무가 없으면 그 자리는 통로
  // 현장 앵커 차도 위 도면 객체는 그대로 두고 충돌로 알림
  const z7 = Z.build(site({ objects: [tr] }), { anchors: { passages: [{ pts: rect(40, 10, 50, 16), road: true, label: '앵커 차로' }] } });
  assert.ok(z7.conflicts.some((c) => c.kind === '현장 차로 위의 도면 객체' && c.a === 'T6' && c.sev === '충돌'));
});
t('차도 중심선(경로)은 주차면을 가로지르지 않음', () => {
  // 주차면 두 줄 사이를 지나야 더 짧은 배치: 아래 줄(y 4~9)과 위 줄(y 17~22), 출입구는 오른쪽 끝
  const two = site({ stalls: [...Array.from({ length: 8 }, (_, i) => stall(40 + i * 2.3, 4)), ...Array.from({ length: 8 }, (_, i) => stall(40 + i * 2.3, 17))] });
  for (const zz of [z, Z.build(two)]) for (const r of zz.routes) for (const [x, y] of r) assert.notEqual(at(zz, x, y), Z.K.STALL, `경로가 주차면 위 (${x}, ${y})`);
});
t('현관 계단: 현관 앞 땅이 낮으면 단·계단·난간, 자리는 규칙 시설·차도가 피하고 도면 객체와 겹치면 충돌', () => {
  // 동(y 25~37) 북쪽(뒷면, 계단실 쪽)으로 땅이 1m에 0.3m씩 낮아짐 (계단 기울기 0.15/0.32보다 완만)
  const h = (x, y) => (y <= 37 ? 0 : -(y - 37) * 0.3);
  const F = Z.aptFrame(rect(30, 25, 70, 37));
  assert.equal(F.backC, 37); assert.equal(F.cores.length, 2);   // 반듯한 판상형: 26m마다 계단실
  assert.deepEqual(Z.buildingBase(rect(30, 25, 70, 37), h), { top: 0, low: 0 });
  const s8 = site({ objects: [{ id: 'T8', type: 'tree', cat: 'tree', label: '이팝나무', x: 40, y: 40.5, r: 2 }] });
  const z8 = Z.build(s8, { height: h });
  assert.equal(z8.stairs.length, 2);
  for (const st of z8.stairs) {
    assert.ok(st.steps.length >= 5 && st.rail);
    const last = st.steps[st.steps.length - 1]; assert.ok(last.top > last.ground && last.top - last.ground < 2 * Z.STEP.rise, `${last.top} ${last.ground}`);   // 마지막 단이 땅 가까이
    for (let k = 1; k < st.steps.length; k++) assert.ok(Math.abs(st.steps[k - 1].top - st.steps[k].top - Z.STEP.rise) < 1e-9);
  }
  assert.ok(z8.cleared.some((c) => c.id === 'T8') && z8.conflicts.some((c) => c.kind === '계단 확보' && c.a === 'T8' && c.sev === '주의'));   // 계단 자리 수목은 정리 제안
  const s9 = site({ objects: [{ id: 'F8', type: 'recycle', cat: 'facility', label: '분리수거장', x: 40, y: 40.5, w: 3, d: 2, rot: 0 }] });
  assert.ok(Z.build(s9, { height: h }).conflicts.some((c) => c.kind === '현관 계단을 막는 도면 객체' && c.a === 'F8' && c.sev === '충돌'));   // 시설은 그대로 두고 충돌
  for (const p of z8.props) { const A = Z.footprint(p); if (A && p.type !== 'stairs') for (const st of z8.stairs) assert.ok(!Z.overlaps(A, st.poly), `${p.type}가 계단 위`); }
  for (const st of z8.stairs) assert.ok(z8.foot.some((f) => f.type === 'stairs' && Z.overlaps(f.poly, st.poly)));
  assert.equal(Z.build(s8).stairs.length, 0);   // 땅 높이가 없으면(지형 없음) 계단 없음
});
t('설계 밖 빈 땅: 선 정보가 있는 도면에서 도면 요소와 멀리 떨어진 넓은 빈 땅은 녹지 (가장자리 띠 포함)', () => {
  // 서쪽(x 0~30)은 아무것도 안 그린 땅, 나머지는 촘촘한 포장 무늬 선 (동쪽 절반)
  const lines = Array.from({ length: 60 }, (_, k) => ({ layer: '0L-계획-PAVE15', pts: [[34 + k, 5], [34 + k, 24]] }));
  const zb = Z.build(site({ lines }));
  assert.equal(at(zb, 10, 30), Z.K.PLANTING);
  assert.ok(zb.blankGreen.length >= 1 && zb.blankGreen[0].area >= Z.BLANK.area);
  assert.equal(at(zb, 50, 20), Z.K.HARD);              // 선 사이 포장은 그대로
  const bt = zb.props.filter((p) => p.type === 'bgtree');   // 빈 땅 녹지의 성긴 수림: 녹지 안, 결정론적
  assert.ok(bt.length >= 3 && bt.every((p) => at(zb, p.x, p.y) === Z.K.PLANTING));
  assert.deepEqual(Z.build(site({ lines })).props.filter((p) => p.type === 'bgtree'), bt);
  assert.equal(at(z, 10, 30), Z.K.HARD);               // 선 정보가 없는 도면은 추정하지 않음
  assert.equal(z.blankGreen.length, 0);
});
t('끊긴 차도 잇기: 연석까지 1.5m 이하 띠와 차도에 갇힌 작은 조각은 차도 (건물 앞 보도는 그대로)', () => {
  // 주차 통로(y 9~15) 바로 위 1.4m 띠: 녹지 연석이면 차도, 건물 앞이면 보도
  const sp = Z.build(site({ areas: [...site().areas, { cls: 'planting', pts: rect(36, 16.4, 62, 20) }] }));
  assert.equal(at(sp, 45, 15.25), Z.K.ROAD);
  assert.equal(at(z, 45, 15.25), Z.K.HARD);   // 띠가 넓으면(연석 없음) 그대로
  const sb = Z.build(site({ areas: [...site().areas, { cls: 'building', pts: rect(36, 16.4, 62, 20) }] }));
  assert.equal(at(sb, 45, 15.25), Z.K.HARD);
  // 사방이 차도로 둘러싸인 8x4m 조각 → 차도. 조각 안에 도면 시설이 있으면 그대로
  const ring = { passages: [[5, 20, 17, 22], [5, 26, 17, 28], [5, 22, 7, 26], [15, 22, 17, 26]].map(([a, b, c, d]) => ({ pts: rect(a, b, c, d), road: true })) };
  assert.equal(at(Z.build(site(), { anchors: ring }), 11, 24), Z.K.ROAD);
  assert.equal(at(Z.build(site({ objects: [{ id: 'F9', type: 'recycle', cat: 'facility', label: '분리수거장', x: 11, y: 24, w: 3, d: 2, rot: 0 }] }), { anchors: ring }), 11, 24), Z.K.HARD);
});
t('법령 점검: 근거가 붙고, 놀이터가 차도 3m 안이면 미달', () => {
  for (const c of z.checks) assert.ok(c.basis && c.label);
  assert.ok(z.checks.find((c) => c.id === 'lamp-gap').ok);
  const near = Z.build(site({ objects: [{ type: 'play', x: 45, y: 16.5, w: 4, d: 4 }] }));   // 통로(4~15m) 바로 옆
  assert.equal(near.checks.find((c) => c.id === 'play-setback').ok, false);
  const far = Z.build(site({ objects: [{ type: 'play', x: 15, y: 42, w: 4, d: 4 }] }));
  assert.equal(far.checks.find((c) => c.id === 'play-setback').ok, true);
  assert.equal(z.checks.find((c) => c.id === 'stall-size').ok, null);   // 2.3m: 옛 기준 도면
  for (const v of Object.values(Z.LAW)) assert.ok(v.basis && typeof v.ok === 'boolean');
});
t('현장 앵커: 시설·방음벽·필로티 통로', () => {
  const za = Z.build(site(), { anchors: { objects: [{ type: 'gate', x: 5, y: 30, rot: 90 }], barriers: [[[0, 59], [50, 59]]], passages: [rect(45, 25, 55, 37)] } });
  assert.equal(za.props.filter((p) => p.type === 'gate' && p.rule === 'anchor').length, 1);
  assert.equal(za.props.filter((p) => p.type === 'barrier').length, 5);     // 50m ÷ 10m 모듈
  assert.equal(at(za, 50, 30), Z.K.HARD);                                     // 건물 아래 통로는 포장면
  assert.equal(at(za, 35, 30), Z.K.BUILDING);
  const zr = Z.build(site(), { anchors: { passages: [{ pts: rect(45, 25, 51, 37), road: true }] } });
  assert.equal(at(zr, 48, 30), Z.K.ROAD);                                   // road: true 통로는 차도
});
t('대지 밖 5m 띠', () => {
  assert.equal(at(z, -3, 30), Z.K.VERGE);
  assert.equal(at(z, -6.5, 30), Z.K.OUT);
  assert.equal(at(z, 50, 63), Z.K.VERGE);
  assert.equal(at(Z.build(site(), { verge: 0 }), -3, 30), Z.K.OUT);
  for (const p of z.props) if (p.type !== 'barrier' && p.type !== 'fence') assert.notEqual(at(z, p.x, p.y), Z.K.VERGE);   // 규칙 배치는 대지 안에만 (경계 방음벽·울타리 빼고)
});
t('앵커 시설 입구(entry)까지 차도를 이음 (녹지는 passages로 포장)', () => {
  const anchors = { objects: [{ type: 'parking', x: 60, y: 55, entry: [60, 49] }], passages: [rect(56, 46, 64, 52)] };
  const ze = Z.build(site(), { anchors });
  assert.equal(ze.issues.length, 0);
  assert.equal(at(ze, 60, 49), Z.K.ROAD);
  const zf = Z.build(site(), { anchors: { objects: [{ type: 'parking', x: 60, y: 55, entry: [60, 57] }] } });   // 녹지 한가운데: 못 이음
  assert.ok(zf.issues.some((q) => q.rule === 'entry-unreachable'));
});
t('식재 섬: 닫힌 지피 외곽선은 차도가 피함', () => {
  const zb = Z.build(site({ lines: [{ layer: '_지피_Out', closed: true, pts: rect(8, 26, 14, 34) }] }));
  assert.equal(at(zb, 11, 30), Z.K.BED);
  assert.equal(at(Z.build(site({ lines: [{ layer: '_지피_Out', closed: false, pts: [[8, 26], [14, 26], [14, 34]] }] })), 11, 30), Z.K.HARD);   // 열린 선은 아님
});
// ---- 규칙 7·8과 방음벽 틈 (앵커로 받는 선·통로)
{
  const A = { passages: [{ pts: rect(48, 24, 54, 38), road: true }], objects: [{ type: 'pedgate', x: 50, y: -1 }],
    barriers: [[[0, -2], [100, -2]]], streets: [{ pts: [[0, 0], [100, 0]], gap: 8, off: 3 }], fences: [{ pts: [[100, 0], [100, 60]] }] };
  const za = Z.build(site(), { anchors: A }), of = (ty) => za.props.filter((q) => q.type === ty);
  t('필로티 차도가 동을 빠져나오는 양쪽 앞에 횡단보도', () => {
    const cw = of('crosswalk').filter((q) => q.rule === 'piloti');
    assert.equal(cw.length, 2); assert.ok(cw.every((q) => Math.abs(q.x - 51) < 0.01 && q.rot === 0 && Math.abs(q.len - 6) < 0.01));
    assert.deepEqual(cw.map((q) => q.y).sort((p, q) => p - q), [22.5, 39.5]);
  });
  t('방음벽은 보행 문주 앞을 비우고 나머지를 10m 안팎 모듈로 채움', () => {
    const bs = of('barrier'); assert.ok(bs.length >= 8);
    for (const q of bs) { const half = 5 * q.scale; assert.ok(q.x + half <= 47.3 + 1e-6 || q.x - half >= 52.7 - 1e-6, `문주 앞을 막음: ${q.x}`); assert.ok(q.scale > 0.6 && q.scale < 1.4); }
    const e = za.entrances[0].edge.at, cover = bs.reduce((s, q) => s + 10 * q.scale, 0); assert.ok(Math.abs(cover - (100 - 5.4 - 8)) < 0.01);   // 보행 문주 5.4m·차량 출입구 8m 비움
    for (const q of bs) { const half = 5 * q.scale; assert.ok(q.x + half <= e[0] - 4 + 1e-6 || q.x - half >= e[0] + 4 - 1e-6, `출입구를 막음: ${q.x}`); }
  });
  t('도면 객체로 그린 보행 쪽문도 방음벽·울타리를 비움 (앵커가 아니어도)', () => {
  const zd = Z.build(site({ objects: [{ id: 'G1', type: 'pedgate', cat: 'facility', label: '보행 쪽문', x: 50, y: -1, w: 3, d: 1, rot: 0 }] }), { anchors: { barriers: [[[0, -2], [100, -2]]], fences: [{ pts: [[100, 0], [100, 60]] }] } });
  for (const q of zd.props.filter((p) => p.type === 'barrier')) { const half = 5 * q.scale; assert.ok(q.x + half <= 50 - 1.5 - 0.33 + 1e-6 || q.x - half >= 50 + 1.5 + 0.33 - 1e-6, `쪽문 앞을 막음: ${q.x}`); }
});
t('가로수는 경계 바깥에 정한 간격으로, 문주 앞 5m는 비움', () => {
    const ts = of('streettree'); assert.ok(ts.length >= 10 && ts.length <= 13);
    assert.ok(ts.every((q) => Math.abs(q.y + 3) < 1e-6 && Math.hypot(q.x - 50, q.y + 1) >= 5));
  });
  t('울타리는 2.5m 안팎 토막으로 경계 바깥에', () => {
    const fs2 = of('fence'); assert.equal(fs2.length, 24);
    assert.ok(fs2.every((q) => Math.abs(q.x - 100.3) < 1e-6 && Math.abs(Math.hypot(q.x1 - q.x, q.y1 - q.y) - 2.5) < 1e-6));
  });
  t('앵커·도면·지도 자료가 없으면 도면 경계를 따라 울타리만 (가로수·방음벽 없음, 출입구 앞은 비움)', () => {
    const z0 = Z.build(site()); assert.equal(z0.edge.src, 'boundary');
    assert.equal(z0.props.filter((q) => ['streettree', 'barrier'].includes(q.type)).length, 0);
    const fc = z0.props.filter((q) => q.type === 'fence'); assert.ok(fc.length > 100 && fc.every((q) => q.rule === 'boundary'));
    const e = z0.entrances[0]; assert.ok(e.edge); assert.ok(fc.every((q) => Math.hypot((q.x + q.x1) / 2 - e.edge.at[0], (q.y + q.y1) / 2 - e.edge.at[1]) >= 4));
    assert.equal(Z.build(site({ boundaryGuessed: true })).props.filter((q) => q.type === 'fence').length, 0);   // 경계 레이어가 없으면 만들지 않음
  });
  t('도면에 울타리·방음벽 레이어가 있으면 그 선을 따름', () => {
    const zd = Z.build(site({ lines: [{ layer: 'L-휀스', pts: [[0, 60], [100, 60]] }, { layer: 'L-방음벽', pts: [[0, 0], [100, 0]] }] }));
    assert.equal(zd.edge.src, 'drawing');
    const fc = zd.props.filter((q) => q.type === 'fence'), br = zd.props.filter((q) => q.type === 'barrier');
    assert.ok(fc.length >= 30 && fc.every((q) => Math.abs(q.y - 60.3) < 1e-6)); assert.ok(br.length >= 8 && br.every((q) => Math.abs(q.y) < 1e-6));
  });
}
// 도로망 (roads.js 결과를 opts.roadNet으로): 대지 밖 도로는 대지 밖 띠, 대지 안으로 들어온 도로는 차도 칸. 격자 판에서는 빼고 그림
{
  const R = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static/roads.js')).toString('base64'));
  const s0 = site();
  const net = R.fromAnchors({ streets: [{ pts: [[0, 0], [100, 0]], road: { preset: 'two-1x1', setback: 0, extend: 10 } }],
    roads: { nodes: [{ id: 'p', x: 10, y: 30 }, { id: 'q', x: 10, y: -40 }], edges: [{ id: 'in', a: 'p', b: 'q', spec: 'complex-2' }] } }, s0.boundary);
  const rn = R.build(net), z = Z.build(s0, { roadNet: rn });
  const id = (x, y) => Math.floor((y - z.grid.y0) / z.grid.cell) * z.grid.nx + Math.floor((x - z.grid.x0) / z.grid.cell);
  t('도로망: 대지 밖은 대지 밖 띠(차도로 쓰지 않음), 대지 안으로 들어온 도로는 차도 칸', () => {
    assert.equal(at(z, 60, -1), Z.K.VERGE); assert.equal(z.netAt(60, -1), 2); assert.equal(at(z, 60, -4), Z.K.VERGE); assert.equal(z.netAt(60, -4), 1);   // 경계 밖 보도·차도
    assert.equal(at(z, 10, 20), Z.K.ROAD); assert.equal(z.netAt(10, 20), 1);
    assert.equal(z.mask(Z.K.ROAD)[id(10, 20)], 0); assert.equal(z.mask(Z.K.VERGE)[id(60, -1)], 0);   // 격자 판에서는 뺌
    assert.equal(z.netAt(50, 30), 0); assert.equal(z.roadNet, rn);
  });
}
// 수치지도 도로 → 경계 처리·출입구·문주 (규칙 9)
{
  const R = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static/roads.js')).toString('base64'));
  // 남쪽 y=-14 왕복 4차로 폭 24m(보도 바깥 끝 y=-2), 서쪽 x=-9 왕복 2차로 폭 12m(바깥 끝 x=-3). 두 도로는 (-9,-14)에서 T자
  const W = (pts, lanes, width) => ({ pts, lanes, width, edge: [width / 2, width / 2], walk: [3, 3] });
  const mapRoads = [W([[-150, -14], [-9, -14]], 4, 24), W([[-9, -14], [250, -14]], 4, 24), W([[-9, -14], [-9, 160]], 2, 12)];
  const net = R.fromMap(mapRoads), rn = R.build(net), s0 = site(), zm = Z.build(s0, { roadNet: rn });
  const westId = rn.roads.find((r) => r.spec.fwd + r.spec.bwd === 2).id;
  t('지도 도로: 넓은 도로에 닿은 경계는 방음벽, 좁은 도로·도로 없는 쪽은 울타리', () => {
    assert.equal(zm.edge.src, 'map');
    const br = zm.props.filter((q) => q.type === 'barrier'), fc = zm.props.filter((q) => q.type === 'fence');
    assert.ok(br.length >= 8 && br.every((q) => Math.abs(q.y + 0.6) < 1e-6 && q.rule === 'map'));   // 남쪽 경계 바깥 0.6m
    assert.ok(fc.some((q) => q.x < 0) && fc.some((q) => q.y > 60) && fc.some((q) => q.x > 100)); assert.ok(!fc.some((q) => q.y < 0 && q.y1 < 0));
    assert.deepEqual(zm.edge.runs.filter((r) => r.kind === 'barrier').map((r) => r.road), [rn.roads.find((r) => r.spec.fwd + r.spec.bwd === 4 && r.centerline.some((p) => p[0] > 50)).id]);
  });
  t('단지 내 상가가 큰길 경계 가까이 있으면 그 앞은 방음벽 없이 엶 (행인 출입), 나머지 경계는 그대로 방음벽', () => {
    const shop = { cls: 'building', pts: rect(55, 6, 85, 16), floors: 2 }, s1 = site({ areas: [...site().areas, shop], texts: [{ s: '상가', x: 70, y: 11, h: 1.4 }] });
    assert.equal(Z.annexKind(s1, shop), 'shop'); assert.equal(Z.annexKind(s1, s1.areas[0]), null);
    assert.deepEqual(Z.shopFronts(s1).map((q) => q.map((v) => Math.round(v * 10) / 10)), [[70, 0, 16]]);
    const zs = Z.build(s1, { roadNet: rn }), br = zs.props.filter((q) => q.type === 'barrier');
    assert.ok(br.length >= 4, `방음벽이 다 없어짐: ${br.length}`);
    for (const q of br) { const half = 5 * q.scale; assert.ok(q.x + half <= 54 + 1e-6 || q.x - half >= 86 - 1e-6, `상가 앞을 막음: ${q.x}`); }
    assert.ok(!zs.props.some((q) => q.type === 'fence' && q.y < 0.5 && q.y1 < 0.5 && Math.min(q.x, q.x1) < 86 && Math.max(q.x, q.x1) > 54), '상가 앞 울타리');
    const far = { cls: 'building', pts: rect(10, 40, 25, 48) }, s2 = site({ areas: [...site().areas, far], texts: [{ s: '상가', x: 17, y: 44 }] });
    assert.equal(Z.shopFronts(s2).length, 1); assert.equal(Z.shopFronts(site({ areas: [...site().areas, { cls: 'building', pts: rect(40, 20, 60, 30) }], texts: [{ s: '상가', x: 50, y: 25 }] })).length, 0);   // 경계에서 15m 넘게 떨어진 상가는 그대로
  });
  t('구축 현황(autoGate·fireZones false): 규칙 문주·소방차 전용구역을 놓지 않고, 전용구역 판정은 미달', () => {
    const zo = Z.build(s0, { roadNet: rn, autoGate: false, fireZones: false });
    assert.equal(zo.props.filter((q) => q.type === 'gate' || q.type === 'firezone').length, 0);
    const fz = zo.checks.find((c) => c.id === 'fire-zone'); assert.ok(fz && fz.ok === false, JSON.stringify(fz));
    assert.ok(zm.props.some((q) => q.type === 'gate'));   // 기본값은 그대로 문주
  });
  t('지도 도로: 출입구는 국지도로 쪽·교차로에서 25m 넘게, 경계 안쪽 4m에 차량 문주 (정면이 도로 쪽)', () => {
    const e = zm.entrances[0]; assert.equal(e.how, 'map'); assert.equal(e.edge.road, westId);
    assert.ok(Math.hypot(e.edge.at[0] + 9, e.edge.at[1] + 14) > Z.LAW.gateRoad.v);
    const g = zm.props.filter((q) => q.type === 'gate'); assert.equal(g.length, 1); assert.equal(g[0].rule, 'map-gate');
    assert.ok(Math.abs(g[0].x - 4) < 1e-6 && Math.abs(((g[0].rot % 360) + 360) % 360 - 270) < 1e-6);   // 서쪽 경계(x=0) 안 4m, 정면 서쪽
    assert.ok(zm.props.filter((q) => q.type === 'fence').every((q) => Math.hypot((q.x + q.x1) / 2 - e.edge.at[0], (q.y + q.y1) / 2 - e.edge.at[1]) >= 15.5));   // 문주 폭만큼 비움
    // 앵커 문주가 있으면 규칙 문주를 더하지 않음
    assert.equal(Z.build(s0, { roadNet: rn, anchors: { objects: [{ type: 'gate', x: 50, y: 58 }] } }).props.filter((q) => q.type === 'gate' && q.rule === 'map-gate').length, 0);
  });
  t('도면 경계 안으로 들어온 공공 도로는 대지 밖으로 보고, 실제 대지 가장자리(도로 쪽 보도 끝)에 방음벽', () => {
    // 동쪽 x=92 왕복 2차로 폭 16m: 보도 바깥 끝 x=84 (도면 경계 x=100 안쪽 16m가 도로)
    const ml = [W([[-150, -14], [92, -14]], 4, 24), W([[92, -14], [250, -14]], 4, 24), W([[92, -14], [92, 160]], 2, 16)];
    const r2 = R.build(R.fromMap(ml)), ze = Z.build(site(), { roadNet: r2 }), eastId = r2.roads.find((r) => r.spec.fwd + r.spec.bwd === 2).id;
    assert.equal(at(ze, 92, 30), Z.K.VERGE); assert.equal(at(ze, 98, 30), Z.K.VERGE); assert.notEqual(at(ze, 80, 30), Z.K.VERGE);   // 도로·보도는 대지 밖 띠
    const side = ze.edge.sides.find((s) => s.roads[eastId] !== undefined); assert.ok(side && Math.abs(side.roads[eastId]) < 1.5, JSON.stringify(ze.edge.sides));   // 실제 가장자리가 도로에 붙음
    const br = ze.props.filter((q) => q.type === 'barrier');
    assert.ok(br.some((q) => Math.abs(q.x - 84.6) < 1 && q.y > 10 && q.y < 50), '동쪽 방음벽이 x≈84.6에');
    assert.ok(!ze.props.some((q) => (q.type === 'barrier' || q.type === 'fence') && q.x > 90 && q.y > 5 && q.y < 55), '도로 위(도면 경계 쪽)에 경계 시설 없음');
  });
  t('진입로: 출입구에서 도로까지 잇고, 붙는 곳은 횡단보도·정지선 없는 교차로', () => {
    const e = zm.entrances[0], c = R.connect(net, [e.edge.at[0] - e.edge.n[0], e.edge.at[1] - e.edge.n[1]]);
    assert.ok(c); assert.equal(c.road, net.edges.find((q) => q.spec.fwd + q.spec.bwd === 2).id);
    const out = R.build(c), j = out.junctions.find((q) => q.minor);
    assert.ok(j && j.deg === 3); assert.equal(out.issues.length, 0, JSON.stringify(out.issues));
    const ends = new Set(j.roads.map((q) => `${q.road}:${q.end}`)); assert.ok(!out.marks.some((m) => ends.has(`${m.road}:${m.end}`)));   // 진입로가 붙는 곳: 횡단보도·정지선·화살표 없음
    assert.equal(R.connect(net, [500, 500]), null);   // 멀면 잇지 않음
  });
}
console.log('zones ok', n);
