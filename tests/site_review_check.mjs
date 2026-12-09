import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { solarFields, sunlight } from '../static/solar.js';
import { analyzeSite } from '../static/review-worker.js';
import { buildLayout } from '../static/site-layout.js';
import { K as ZK } from '../static/zones.js';
const cad = createRequire(import.meta.url)('../static/cad.js');
const rect = (x, y, X, Y) => [[x, y], [X, y], [X, Y], [x, Y]];
const base = { boundary: rect(0, 0, 48, 48), ext: [0, 0, 48, 48], objects: [], areas: [], texts: [] };
const at = (x, y) => y * 48 + x;
const fields = (model, anchors = null, kind = 'apt') => solarFields(model, anchors, kind, [], cad.reviewSurfaces(model));
const light = fields(base);
// 겨울 남향·북향, 맞은편 동이 가리는 저층과 열린 고층, 옥상·시설 상단을 같은 좌표계에서 비교.
const northWing = { cls:'building', name:'101동', floors:10, pts:rect(12,28,32,38) };
const southWing = { cls:'building', name:'102동', floors:6, pts:rect(4,10,40,18) };
const facadeModel = { ...base, areas:[northWing,southWing], objects:[
  {id:'bench',cat:'facility',x:22,y:21,h:0.5},{id:'high',cat:'facility',x:22,y:21,h:32}] };
const rec = fields(facadeModel).receivers;
const block = rec.buildings[0].summary.winter;
assert.equal(block.floors[9][0], 0);
assert.equal(block.floors[9][4], 6);
assert.ok(block.floors[0][4] < block.floors[9][4]);
assert.equal(block.roof, 6);
assert.ok(rec.periods.winter[rec.tops[0].probe] < rec.periods.winter[rec.tops[1].probe]);
const reverse = fields({...facadeModel,areas:[{...northWing,pts:[...northWing.pts].reverse()},southWing]}).receivers;
assert.deepEqual(reverse.buildings[0].summary.winter, block);
const open = fields({...facadeModel, areas:[northWing]}).receivers.buildings[0].summary.winter;
assert.equal(open.floors[0][4], 6);
assert.equal(light.count, 48 * 48);
assert.equal(light.periods.summer.mean, 6);
assert.equal(light.periods.winter.mean, 6);
assert.equal(light.periods.spring.twoHourShare, 1);
for (const [day, altitude] of [[80, 52.4], [172, 75.9], [355, 29]]) {
  const noon = sunlight(day, 12.55);
  assert.ok(Math.abs(Math.asin(noon.up) * 180 / Math.PI - altitude) < 1);
  assert.ok(noon.north < 0 && sunlight(day, 9).east > 0 && sunlight(day, 15).east < 0);
}
const bld = { cls: 'building', pts: rect(16, 17, 32, 25), floors: 5 };
const built = { ...base, areas: [bld] };
const s = fields(built);
assert.equal(s.count, light.count - 16 * 8);
assert.equal(s.mask[at(24, 20)], 2);
assert.equal(s.periods.winter.hours[at(24, 15)], 6);
assert.ok(s.periods.winter.hours[at(24, 26)] < 1);
const noFloors = { ...base, areas: [{ ...bld, floors: null }] };
assert.equal(fields(noFloors).assumed, 1);
assert.deepEqual(fields(noFloors, { buildings: [{ near: [22, 20], floors: 5 }] }).periods.winter.hours, s.periods.winter.hours);
assert.ok(fields(built, null, 'villa').periods.winter.mean > s.periods.winter.mean);
const tree = { id: 'T01', cat: 'tree', type: 'tree', x: 27, y: 17, x0: 27, y0: 17, h: 6, r: 5, spec: 'H6' };
const planted = { ...base, objects: [tree] };
const treeFields = fields(planted);
const ever = fields({ ...base, objects: [{ ...tree, type: 'conifer', evergreen: true }] });
assert.ok(ever.periods.winter.mean < treeFields.periods.winter.mean && treeFields.periods.winter.mean < 6);
assert.deepEqual(ever.periods.summer.hours, treeFields.periods.summer.hours);
assert.equal(fields(planted, { trees: [{ near: [27, 17], remove: true }] }).trees, 1);
assert.equal(fields(base, { addTrees: [{ label: '소나무', x: 20, y: 20, h: 8, r: 3 }] }).trees, 1);
const moved = fields(cad.applyChanges(planted, [{ op: 'move', id: 'T01', x: 10, y: 17 }]));
assert.ok(moved.periods.summer.hours[at(27, 17)] > treeFields.periods.summer.hours[at(27, 17)]);
assert.deepEqual(fields(cad.applyChanges(planted, [{ op: 'delete', id: 'T01' }])).periods.summer.hours, light.periods.summer.hours);
const double = fields({ ...base, objects: [tree, { ...tree, id: 'T02' }] });
assert.ok(double.periods.summer.hours.every((v, i) => v <= treeFields.periods.summer.hours[i]));
const bench = { id: 'F01', label: '벤치', type: 'bench', x: 24.1, y: 24.1, w: 1, d: 0.2 };
const roof = { id: 'F02', label: '파고라', type: 'shelter', x: 24, y: 24, w: 10, d: 8, h: 2.5, rot: 30 };
const covered = fields({ ...base, objects: [bench, roof] });
assert.equal(covered.roofs, 1);
assert.equal(covered.amenities[0].centerOnly, true);
assert.ok(covered.amenities[0].means.summer < 0.5);
assert.ok(covered.amenities[1].count > 70 && covered.amenities[1].count < 90);
assert.equal(fields({ ...base, objects: [bench, { ...roof, deleted: true }] }).amenities[0].means.summer, 6);
const concave = { ...base, boundary: [[0, 0], [4, 0], [4, 4], [2, 4], [2, 1], [0, 1]] };
assert.equal(fields(concave).count, 10);
assert.equal(fields({ ...base, areas: [{ ...bld, pts: base.boundary }] }).periods.summer.mean, null);
const road = { pts: [[-6, -50], [-6, 90]], width: 8, lanes: 2, edge: [4, 4], walk: [3, 3] };
const accessSite = { ...built, areas: [bld, { cls: 'planting', pts: rect(1, 1, 46, 4) }] };
const routed = analyzeSite({ model: accessSite, kind: 'apt', anchors: { mapRoads: [road], objects: [{ type: 'pedgate', x: 0, y: 26 }] } });
assert.ok(routed.walk.metrics?.reached > 0, JSON.stringify(routed.walk));
assert.equal(routed.walk.hasTerrain, false);
const pedgate = { id: 'F03', type: 'pedgate', x: 0, y: 26 };
const drawingGate = (o) => analyzeSite({ model: { ...accessSite, objects: [o] }, kind: 'apt', anchors: { mapRoads: [road] } }).walk;
assert.equal(drawingGate(pedgate).metrics.reached, routed.walk.metrics.reached);
assert.match(drawingGate({ ...pedgate, deleted: true }).note, /출입구/);
assert.ok(routed.walk.doors.every((d) => d.distance > 0));
for (const door of routed.walk.doors) {
  assert.equal(door.path.length > 0, door.reach);
  assert.equal(door.bfPath.length > 0, door.bf);
  if (door.bf) {
    const accessibleLength = door.bfPath.slice(1).reduce((sum, point, i) =>
      sum + Math.hypot(point[0] - door.bfPath[i][0], point[1] - door.bfPath[i][1]), 0);
    assert.ok(Math.abs(accessibleLength - door.bfDistance) < 0.06);
  }
  const length = door.path.slice(1).reduce((n, [x,y], i) => n + Math.hypot(x-door.path[i][0], y-door.path[i][1]), 0);
  assert.ok(Math.abs(length - door.distance) < 0.06);
  assert.ok(door.path.at(-1)[0] < 0, '경로 끝은 서쪽 대지 밖 보도');
}
const set = ['BASE', 'L-01 식재계획도', 'L-02 시설물계획도'].map((name) => ({
  name, input: fs.readFileSync(new URL('../static/sample/set/' + name + '.dxf', import.meta.url)),
}));
const { model } = cad.loadSet(set);
const sample = analyzeSite({ model, anchors: null, kind: 'apt', surfaces: cad.reviewSurfaces(model) });
assert.match(sample.walk.note, /공동현관 3곳.*보도 자료/);
assert.ok(sample.solar.count > 0 && sample.solar.trees > 0 && sample.solar.buildings > 0);

const older = cad.loadSet(['BASE', 'L-01 식재현황도', 'L-02 시설물현황도'].map(name => ({
  name, input: fs.readFileSync(new URL('../static/sample/old/before/' + name + '.dxf', import.meta.url)),
}))).model;
const roadAt = (pts, width, lanes) => ({ pts, width, lanes, edge: [width / 2, width / 2], walk: [3, 3] });
const oldAnchors = { oldEntries: true, exampleWalk: true, mapRoads: [
  roadAt([[-150, -12], [-8, -12]], 20, 4), roadAt([[-8, -12], [380, -12]], 20, 4), roadAt([[-8, -12], [-8, 330]], 12, 2),
] };
const oldReview = analyzeSite({ model: older, anchors: oldAnchors, kind: 'apt', surfaces: cad.reviewSurfaces(older) });
assert.deepEqual([oldReview.walk.metrics.doors, oldReview.walk.metrics.stepped, oldReview.walk.metrics.bf], [18, 18, 0]);
// 부속동 층수: 상가·관리동 2층, 경비실(단지 경비실·동 경비실) 1층
const annexFloors = (re) => oldReview.solar.receivers.buildings.filter(b => re.test(b.name)).map(b => b.floors);
assert.deepEqual([annexFloors(/^상가$/), annexFloors(/^관리동·경로당$/)], [[2], [2]]);
assert.ok(annexFloors(/경비실$/).length >= 1 && annexFloors(/경비실$/).every(f => f === 1));

// 고치기 탭 현장 도로: 차로는 도로망 간선(단지 밖 도로와 교차로), 보행로는 녹지를 포장으로. 덮인 주차면은 구획에서 빠짐
{
  const R = (x, y, X, Y) => [[x, y], [X, y], [X, Y], [x, Y]];
  const site = { ext: [0, 0, 100, 60], boundary: R(0, 0, 100, 60), texts: [], objects: [], lines: [],
    areas: [{ cls: 'building', pts: R(30, 25, 70, 37) }, { cls: 'planting', pts: R(0, 44, 100, 60) }],
    stalls: Array.from({ length: 6 }, (_, i) => ({ pts: R(10 + i * 2.5, 8, 12.3 + i * 2.5, 13), w: 2.3, d: 5 })) };
  const anchors = { mapRoads: [{ pts: [[-20, -6], [120, -6]], width: 8, lanes: 2, edge: [4, 4], walk: [3, 3] }] };
  const ch = [{ op: 'road', kind: 'car', pts: [[15, 30], [15, -6]], n: 1 }, { op: 'road', kind: 'walk', pts: [[50, 40], [50, 56]], n: 2 }];
  const cur = cad.applyChanges(site, ch), { roadNet, zones } = buildLayout(cur, anchors);
  assert.ok(roadNet.roads.some((r) => r.edges.some((e) => String(e).startsWith('D01'))), '현장 차로가 도로망에');
  assert.ok(roadNet.junctions.some((j) => j.deg >= 3), '단지 밖 도로와 교차로');
  const cell = (x, y) => zones.cls[Math.floor((y - zones.grid.y0) / zones.grid.cell) * zones.grid.nx + Math.floor((x - zones.grid.x0) / zones.grid.cell)];
  assert.equal(cell(15, 20), ZK.ROAD);
  assert.equal(cell(50, 50), ZK.HARD, '보행로가 녹지를 포장으로');
  assert.equal(cell(60, 50), ZK.PLANTING);
  assert.equal(zones.stalls.length, cur.stalls.length); assert.ok(cur.stalls.length < site.stalls.length, '차로가 덮은 주차면');
  const plain = buildLayout(cad.applyChanges(site, []), anchors);
  assert.equal(plain.zones.cls[Math.floor((50 - plain.zones.grid.y0) / plain.zones.grid.cell) * plain.zones.grid.nx + Math.floor((50 - plain.zones.grid.x0) / plain.zones.grid.cell)], ZK.PLANTING);
}

console.log(JSON.stringify({ site: '예시 도면 3장', buildings: sample.solar.buildings, trees: sample.solar.trees,
  cells: sample.solar.count, roofs: sample.solar.roofs, amenities: sample.solar.amenities.length, summerShade: 1 - sample.solar.periods.summer.mean / 6, walking: sample.walk.note }));
