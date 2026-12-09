// tests/test_cad.py가 호출: node tests/mapdata_check.mjs → 실패하면 0이 아닌 종료 코드
// 수치지도 올리기(static/mapdata.js): zip·SHP·DBF·지도 DXF 읽기, 도면과 맞추기, 지형 격자, 공사 전 지도·조성 전 지적 걸러 내기, 옛 측지계 변환
// 모든 자료는 시험 안에서 만든 가상 배치 (실제 좌표 없음)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static/mapdata.js')).toString('base64'));
let n = 0; const t = async (name, fn) => { await fn(); n += 1; };
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b} (±${e})`);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// ---- 작은 SHP·DBF·zip 만들기
function shp(type, shapes) {   // shapes: 점이면 [[x,y]], 선·면이면 [[[x,y]...]] (부분 하나)
  const recs = shapes.map((s) => {
    if (type === 1) { const b = Buffer.alloc(20); b.writeInt32LE(1, 0); b.writeDoubleLE(s[0], 4); b.writeDoubleLE(s[1], 12); return b; }
    const pts = s, b = Buffer.alloc(44 + 4 + 16 * pts.length); b.writeInt32LE(type, 0); b.writeInt32LE(1, 36); b.writeInt32LE(pts.length, 40); b.writeInt32LE(0, 44);
    pts.forEach((p, i) => { b.writeDoubleLE(p[0], 48 + 16 * i); b.writeDoubleLE(p[1], 56 + 16 * i); }); return b;
  });
  const body = Buffer.concat(recs.map((r, i) => { const h = Buffer.alloc(8); h.writeInt32BE(i + 1, 0); h.writeInt32BE(r.length / 2, 4); return Buffer.concat([h, r]); }));
  const head = Buffer.alloc(100); head.writeInt32BE(9994, 0); head.writeInt32BE((100 + body.length) / 2, 24); head.writeInt32LE(1000, 28); head.writeInt32LE(type, 32);
  return new Uint8Array(Buffer.concat([head, body]));
}
// 필드 이름은 실제 수치지도처럼 cp949 바이트 (노드는 cp949로 못 바꿔서 미리 적어 둠)
const CP = { 등고수치: [181, 238, 176, 237, 188, 246, 196, 161], 층수: [195, 254, 188, 246], 수치: [188, 246, 196, 161], 구분: [177, 184, 186, 208],
  차로수: [194, 247, 183, 206, 188, 246], 도로폭: [181, 181, 183, 206, 198, 248], 일방통행: [192, 207, 185, 230, 197, 235, 199, 224], 분리대유무: [186, 208, 184, 174, 180, 235, 192, 175, 185, 171], 폭: [198, 248] };
function dbf(fields, rows) {   // fields: [[이름, 'C'|'N', 길이]]
  const hl = 32 + 32 * fields.length + 1, rl = 1 + fields.reduce((s, f) => s + f[2], 0), b = Buffer.alloc(hl + rl * rows.length + 1, 0x20);
  b[0] = 3; b.writeUInt32LE(rows.length, 4); b.writeUInt16LE(hl, 8); b.writeUInt16LE(rl, 10); b.fill(0, 12, 32);
  fields.forEach(([nm, ty, ln], i) => { const o = 32 + 32 * i; b.fill(0, o, o + 32); Buffer.from(CP[nm] || Buffer.from(nm, 'latin1')).copy(b, o); b[o + 11] = ty.charCodeAt(0); b[o + 16] = ln; });
  b[hl - 1] = 0x0d;
  rows.forEach((r, j) => { let o = hl + j * rl + 1; fields.forEach(([, ty, ln], i) => { const v = String(r[i] ?? ''); Buffer.from(ty === 'N' ? v.padStart(ln) : v.padEnd(ln), 'utf8').copy(b, o, 0, ln); o += ln; }); });
  return new Uint8Array(b);
}
function zip(entries) {   // [{ name, data, deflate }]
  const loc = [], cen = []; let off = 0;
  for (const e of entries) {
    const nm = Buffer.from(e.name, 'utf8'), raw = Buffer.from(e.data), comp = e.deflate ? zlib.deflateRawSync(raw) : raw, m = e.deflate ? 8 : 0;
    const L = Buffer.alloc(30); L.writeUInt32LE(0x04034b50, 0); L.writeUInt16LE(0x800, 6); L.writeUInt16LE(m, 8); L.writeUInt32LE(comp.length, 18); L.writeUInt32LE(raw.length, 22); L.writeUInt16LE(nm.length, 26);
    const C = Buffer.alloc(46); C.writeUInt32LE(0x02014b50, 0); C.writeUInt16LE(0x800, 8); C.writeUInt16LE(m, 10); C.writeUInt32LE(comp.length, 20); C.writeUInt32LE(raw.length, 24); C.writeUInt16LE(nm.length, 28); C.writeUInt32LE(off, 42);
    loc.push(L, nm, comp); cen.push(C, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen), E = Buffer.alloc(22); E.writeUInt32LE(0x06054b50, 0); E.writeUInt16LE(entries.length, 8); E.writeUInt16LE(entries.length, 10); E.writeUInt32LE(cd.length, 12); E.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...loc, cd, E]));
}

// ---- 가상 단지: 도면 좌표 동 5개, 대지 200×120. 지도 좌표 = 도면을 30° 돌리고 옮긴 것. 땅 높이 = 90 + 0.05·x(도면)
const blds = [rect(20, 20, 80, 35), rect(110, 20, 170, 35), rect(20, 80, 35, 110), rect(60, 70, 120, 85), rect(150, 60, 165, 100)];
const model = { ext: [0, 0, 200, 120], boundary: rect(0, 0, 200, 120), areas: blds.map((pts) => ({ cls: 'building', pts })), texts: [{ s: '+95.0', x: 100, y: 50 }] };
const X = { th: Math.PI / 6, s: 1, t: [150000, 450000] }, toMap = (p) => M.apply(X, p), hAt = (x) => 90 + 0.05 * x;
const mapBlds = blds.map((b) => b.map(toMap));
const others = Array.from({ length: 30 }, (_, i) => rect(i * 37 - 500, -300 + (i % 5) * 41, i * 37 - 470, -280 + (i % 5) * 41).map(toMap));   // 주변 다른 건물
const contours = [];   // 도면 x 일정한 선 = 등고선 (x = 0, 20, ... 200 → 90~100m)
for (let x = -40; x <= 240; x += 20) contours.push({ pts: [[x, -40], [x, 160]].map(toMap), h: hAt(x) });
const shpFiles = [
  { name: 'N3A_B0010000.shp', data: shp(5, [...mapBlds, ...others].map((r) => [...r, r[0]])) },
  { name: 'N3A_B0010000.dbf', data: dbf([['층수', 'N', 4]], [...mapBlds.map(() => [15]), ...others.map(() => [3])]) },
  { name: 'N3L_F0010000.shp', data: shp(3, contours.map((c) => c.pts)) },
  { name: 'N3L_F0010000.dbf', data: dbf([['등고수치', 'N', 8]], contours.map((c) => [c.h])) },
  { name: 'N3P_F0020000.shp', data: shp(1, [toMap([100, 60])]) },
  { name: 'N3P_F0020000.dbf', data: dbf([['수치', 'N', 8]], [[hAt(100)]]) },
  { name: 'N3L_A0010000.shp', data: shp(3, [[[0, 0], [1, 1]]]) }, { name: 'N3L_A0010000.dbf', data: dbf([['구분', 'C', 4]], [['x']]) },
].map((f) => ({ ...f, data: f.data }));
const withCpg = shpFiles;   // .cpg가 없으면 cp949로 읽음 (실제 수치지도와 같음)

await t('zip 풀기 (저장·deflate 섞임)', async () => {
  const z = zip([{ name: 'a/b.txt', data: Buffer.from('hello'), deflate: false }, { name: 'c.txt', data: Buffer.from('x'.repeat(500)), deflate: true }]);
  const out = await M.unzip(z);
  assert.deepEqual(out.map((e) => e.name), ['b.txt', 'c.txt']); assert.equal(new TextDecoder().decode(out[1].data), 'x'.repeat(500));
});
await t('SHP·DBF 읽기', () => {
  const s = M.readShp(shpFiles[2].data); assert.equal(s.length, contours.length); near(s[0][0][1][0], contours[0].pts[1][0], 1e-9);
  const { fields, recs } = M.readDbf(shpFiles[3].data); assert.deepEqual(fields, ['등고수치']); near(recs[3]['등고수치'], contours[3].h, 1e-9);
});
await t('지도 DXF 알아보기·읽기 (레이어 코드)', () => {
  const ent = (lay, body) => `0\n${body.type}\n8\n${lay}\n${body.rest}`;
  const lines = ['0', 'SECTION', '2', 'ENTITIES'];
  for (let i = 0; i < 30; i++) lines.push('0', 'POINT', '8', `A00${10000 + i}`, '10', '0', '20', '0');
  lines.push('0', 'POLYLINE', '8', 'F0017114', '66', '1', '0', 'VERTEX', '8', 'F0017114', '10', '1', '20', '2', '30', '95.0', '0', 'VERTEX', '8', 'F0017114', '10', '5', '20', '2', '30', '95.0', '0', 'SEQEND');
  lines.push('0', 'LWPOLYLINE', '8', 'B0014111', '70', '1', '10', '0', '20', '0', '10', '10', '20', '0', '10', '10', '20', '10', '10', '0', '20', '10');
  lines.push('0', 'ENDSEC', '0', 'EOF'); const txt = lines.join('\n');
  assert.ok(M.isMapDxf(txt)); assert.ok(!M.isMapDxf('0\nSECTION\n' + Array.from({ length: 30 }, () => '8\n0L-계획-plan').join('\n')));
  const r = M.readMapDxf(txt); assert.equal(r.contours.length, 1); assert.equal(r.contours[0].h, 95); assert.equal(r.buildings.length, 1); void ent;
});
await t('맞추기: 회전·이동·축척을 되찾음', () => {
  const dd = blds.map((b) => M.areaCentroid(b)), md = [...mapBlds, ...others].map((b) => M.areaCentroid(b));
  const r = M.align(dd.map((q) => q.c), dd.map((q) => q.area), md.map((q) => q.c), md.map((q) => q.area));
  assert.equal(r.pairs.length, 5); near(r.X.th, Math.PI / 6, 1e-6); near(r.X.s, 1, 1e-6); assert.ok(Math.max(...r.err) < 1e-6);
});
let tr;
await t('지형 격자: 맞은 지도의 등고선·표고점으로 (도면 좌표)', async () => {
  const { maps } = await M.ingest(withCpg);
  assert.equal(maps.length, 1); assert.equal(maps[0].buildings.length, 35); assert.equal(maps[0].contours.length, contours.length); assert.equal(maps[0].spots.length, 1);
  tr = M.buildTerrain(model, maps);
  assert.ok(tr.terrain); assert.equal(tr.report.used[0].matched, 5);
  const T = tr.terrain, at = (x, y) => T.h[Math.round((y - T.y0) / T.cell) * T.nx + Math.round((x - T.x0) / T.cell)];
  near(at(100, 60), hAt(100), 0.6); near(at(40, 60), hAt(40), 0.8); near(at(160, 60), hAt(160), 0.8);
  assert.ok(tr.report.min >= 89.5 && tr.report.max <= 100.5);
});
await t('zip 안의 SHP도 같게 읽음', async () => {
  const { maps } = await M.ingest([{ name: '수치지도.zip', data: zip(withCpg.map((f) => ({ name: f.name, data: f.data, deflate: true }))) }]);
  assert.equal(maps[0].buildings.length, 35);
});
await t('공사 전 지도(도면 동과 안 맞음)는 쓰지 않고 이유를 남김', () => {
  const old = { name: '옛 지도', buildings: others.map((pts) => ({ pts, floors: null })), contours: contours.map((c) => ({ ...c, h: c.h + 30 })), spots: [] };
  const r = M.buildTerrain(model, [old]); assert.equal(r.terrain, null); assert.match(r.report.skipped[0].reason, /지어지기 전/);
  const r2 = M.buildTerrain(model, [old, { name: '새 지도', ...M.readMapDxf('') , buildings: mapBlds.map((pts) => ({ pts, floors: 15 })), contours, spots: [] }]);
  assert.ok(r2.terrain); assert.equal(r2.report.used.length, 1); assert.equal(r2.report.skipped.length, 1);
});
await t('지적: 동을 가로지르지 않으면 도면 좌표로 씀', () => {
  const lots = [rect(0, 0, 100, 60), rect(100, 0, 200, 60), rect(0, 60, 200, 120)].map((r) => ({ pts: r.map(toMap), pnu: '1', jimok: '대' }));
  const pr = M.buildParcels(model, [{ name: '연속지적도', list: lots, bessel: false }], tr.xform);
  assert.ok(pr.parcels); assert.equal(pr.parcels.length, 3); near(pr.parcels[0].pts[2][0], 100, 1e-3); near(pr.parcels[0].pts[2][1], 60, 1e-3);
});
await t('지적: 동 절반 이상을 가로지르면 조성 전 지적으로 보고 쓰지 않음', () => {
  const lots = [];   // 10m 바둑판 → 모든 동을 가로지름
  for (let x = 0; x < 200; x += 10) for (let y = 0; y < 120; y += 10) lots.push({ pts: rect(x, y, x + 10, y + 10).map(toMap), pnu: '', jimok: '답' });
  const pr = M.buildParcels(model, [{ name: '토지특성도', list: lots, bessel: false }], tr.xform);
  assert.equal(pr.parcels, null); assert.match(pr.report.skipped[0].reason, /생기기 전/);
});
await t('지적만 있고 지도와 못 맞췄으면 쓰지 않음', () => {
  const pr = M.buildParcels(model, [{ name: 'x', list: [{ pts: rect(0, 0, 1, 1), pnu: '', jimok: '' }], bessel: false }], null);
  assert.equal(pr.parcels, null); assert.match(pr.report.skipped[0].reason, /수치지도/);
});
await t('옛 측지계 변환 (Bessel 중부원점 → GRS80 중부원점): 파이썬 구현과 같은 값', () => {
  const [x, y] = M.bessel2grs([200000, 450000]); near(x, 200062.00018882097, 0.01); near(y, 550319.6372149907, 0.01);
});
await t('도로: 지도 도로중심선을 도면 좌표로 옮기고 경계·보도 폭을 잼 (좁은 길·대지 안 선은 뺌)', async () => {
  // 대지 남쪽 y=-20을 지나는 왕복 4차로 폭 20m (도로면 y -30~-10, 보도 양쪽 3m). 대지 안 선·폭 3m 골목은 빠져야 함
  const ring = (x0, y0, x1, y1) => { const r = rect(x0, y0, x1, y1).map(toMap); return [...r, r[0]]; };
  const lines = [[[-60, -20], [100, -20]], [[100, -20], [260, -20]], [[50, 50], [150, 50]], [[-60, -60], [260, -60]]].map((l) => l.map(toMap));
  const files = [...shpFiles,
    { name: 'N3L_A0020000.shp', data: shp(3, lines) },
    { name: 'N3L_A0020000.dbf', data: dbf([['차로수', 'N', 4], ['도로폭', 'N', 8], ['일방통행', 'C', 8], ['분리대유무', 'C', 2]], [[4, 20, 'x', 'x'], [4, 20, 'x', 'x'], [2, 8, 'x', 'x'], [1, 3, 'x', 'x']]) },
    { name: 'N3A_A0010000.shp', data: shp(5, [ring(-80, -30, 280, -10)]) }, { name: 'N3A_A0010000.dbf', data: dbf([['구분', 'C', 2]], [['x']]) },
    { name: 'N3A_A0033320.shp', data: shp(5, [ring(-80, -30, 280, -27), ring(-80, -13, 280, -10)]) },
    { name: 'N3A_A0033320.dbf', data: dbf([['폭', 'N', 8]], [[3], [3]]) }];
  const { maps } = await M.ingest(files);
  assert.equal(maps[0].roads.length, 4); assert.equal(maps[0].roads[0].lanes, 4); assert.equal(maps[0].roads[0].width, 20); assert.equal(maps[0].walks.length, 2);
  const T = M.buildTerrain(model, maps), rr = M.buildRoads(model, maps, T.xforms);
  assert.ok(rr.roads); assert.equal(rr.roads.length, 1);                            // 두 조각이 한 선으로, 대지 안 선·골목은 빠짐
  const r = rr.roads[0]; near(r.pts[0][0], -60, 0.01); near(r.pts[0][1], -20, 0.01); near(r.pts[r.pts.length - 1][0], 260, 0.01);
  near(r.edge[0], 10, 0.06); near(r.edge[1], 10, 0.06); near(r.walk[0], 3, 0.06); near(r.walk[1], 3, 0.06);
  assert.match(M.summary(T.report, null, rr.report).text, /도로: 중심선 1개/);
  assert.equal(M.buildRoads(model, maps, [null]).roads, null);                     // 도면과 못 맞춘 지도는 쓰지 않음
});
await t('요약 한 줄', () => {
  const s = M.summary(tr.report, { used: [{ n: 3 }], skipped: [{ name: 'a', reason: 'b' }] });
  assert.match(s.text, /^지형: 동 5\/5 맞음/); assert.match(s.text, /지적: 필지 3개/); assert.deepEqual(s.skipped, ['a: b']);
});
console.log(`mapdata ok ${n}`);
