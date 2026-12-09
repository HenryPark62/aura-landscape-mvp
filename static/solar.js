// 도면 +x 동, +y 북. 서울 기준일의 직달광을 수평 지면에 투영한다.
// NOAA 태양 위치 근사식 https://gml.noaa.gov/grad/solcalc/solareqns.PDF
import { KIND, buildingAnchor, buildingFloors, extraTrees, treeDimensions } from './site-layout.js';
import { receivingSurfaces } from './solar-receivers.js';
import * as Terrain from './terrain.js';

export const SEASONS = {
  spring: { date: '3월 21일', day: 80, start: 0, end: 24 },
  summer: { date: '6월 21일', day: 172, start: 10, end: 16 },
  winter: { date: '12월 21일', day: 355, start: 9, end: 15 },
};
const RAD = Math.PI / 180;
export function sunlight(day, hour) {
  const g = 2 * Math.PI / 365 * (day - 1 + (hour - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = ((hour - 12) * 15 + (127 - 9 * 15) + eq / 4) * RAD;
  const lat = 37.57 * RAD;
  return {
    east: -Math.cos(dec) * Math.sin(ha),
    north: Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(ha),
    up: Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha),
  };
}

// 다각형 안에 중심이 들어오는 칸을 채운다. 오목한 동 평면도 실제 외곽선을 따른다.
function raster(grid, pts, paint) {
  let ymin = Infinity, ymax = -Infinity;
  for (const [, y] of pts) { ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
  const { x0, y0, nx, ny, cell } = grid;
  const row = (y) => Math.ceil((y - y0) / cell - 0.5);
  for (let j = Math.max(0, row(ymin)); j < Math.min(ny, row(ymax)); j++) {
    const y = y0 + (j + 0.5) * cell, xs = [];
    for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
      const [ax, ay] = pts[a], [bx, by] = pts[b];
      if ((ay > y) !== (by > y)) xs.push(ax + (bx - ax) * (y - ay) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const end = Math.min(nx, Math.ceil((xs[k + 1] - x0) / cell - 0.5));
      for (let i = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)); i < end; i++) paint(j * nx + i);
    }
  }
}

const circle = Array.from({ length: 24 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)]);
function castShadows(grid, buildings, trees, roofs, sun, light, summer) {
  const dx = -sun.east / sun.up, dy = -sun.north / sun.up;
  const opaque = (k) => { light[k] = 0; };
  for (const { pts, h } of buildings) {
    const roof = pts.map(([x, y]) => [x + h * dx, y + h * dy]);
    raster(grid, roof, opaque);
    for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
      raster(grid, [pts[b], pts[a], roof[a], roof[b]], opaque);
    }
  }
  for (const { pts, roof } of roofs) raster(grid, pts.map(([x, y]) => [x + roof * dx, y + roof * dy]), opaque);
  // 타원체 수관(수고의 30~100%)의 평행 투영은 타원이다.
  const slope = Math.hypot(dx, dy), ux = slope ? dx / slope : 1, uy = slope ? dy / slope : 0;
  for (const { x, y, h, r, evergreen } of trees) {
    const cx = x + h * 0.65 * dx, cy = y + h * 0.65 * dy;
    const along = Math.hypot(r, h * 0.35 * slope);
    const crown = circle.map(([a, b]) => [cx + a * along * ux - b * r * uy, cy + a * along * uy + b * r * ux]);
    const transmission = summer || evergreen ? 0.03 : 0.5;
    raster(grid, crown, (k) => { light[k] *= transmission; });
  }
}

export function solarFields(model, anchors, kind, props = [], surfaces = [], types = {}) {
  const boundary = model.boundary;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of boundary) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (!(x1 > x0 && y1 > y0)) throw Error('일조를 계산할 대지 경계 면적이 없습니다.');
  const cell = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / 160));
  const nx = Math.ceil((x1 - x0) / cell), ny = Math.ceil((y1 - y0) / cell);
  const grid = { x0, y0, cell, nx, ny };
  const mask = new Uint8Array(nx * ny); // 0 대지 밖, 1 지면, 2 건물
  raster(grid, boundary, (k) => { mask[k] = 1; });
  const terrain = Terrain.build(model, anchors);
  const ground = terrain ? (x,y) => terrain.at(x,y) - terrain.base : () => 0;
  const buildings = model.areas.filter((a) => a.cls === 'building' && a.pts.length >= 3).map((a, index) => {
    raster(grid, a.pts, (k) => { if (mask[k]) mask[k] = 2; });
    const anchor = buildingAnchor(a, anchors);
    const floors = buildingFloors(a, anchor, kind);
    return { pts: a.pts, floors, h: floors * KIND[kind].fh, name: a.name || anchor?.name || `건물 ${index + 1}`,
      base: Terrain.footprintHeights(a.pts, ground).top,
      assumed: kind !== 'apt' || !(a.floors || anchor?.floors) };
  });
  const dims = treeDimensions(anchors), trees = [];
  for (const o of [...model.objects, ...extraTrees(anchors, props)]) {
    if (o.cat !== 'tree' || o.deleted) continue;
    const override = dims.treeOv(o);
    if (override?.remove && !o.anchorTree) continue;
    const evergreen = override?.as ? /소나무|해송|곰솔|적송|잣나무|전나무|주목|향나무/.test(override.as) : o.evergreen || o.type === 'conifer';
    trees.push({ id:o.id, label:o.label, x: o.x, y: o.y, r: dims.treeR(o), h: dims.treeTop(o), evergreen });
  }
  const count = mask.reduce((sum, v) => sum + (v === 1), 0);
  const roofs = surfaces.filter((o) => o.roof > 0);
  const assets = [...model.objects, ...props].filter((o) => !o.deleted && o.cat !== 'tree' && o.cat !== 'obstacle' && o.type !== 'streettree')
    .map((o) => ({...types[o.type], ...o, h:o.h ?? types[o.type]?.h})).filter((o) => Number.isFinite(o.h));
  const solids = surfaces.filter(o=>o.solid>0).map(o=>({pts:o.pts,h:o.solid,base:ground(o.x,o.y)}));
  const masses = [...buildings,...solids];
  const receivers = receivingSurfaces(buildings, trees, roofs, assets, ground, solids);
  const amenities = surfaces.filter(o=>!o.solid).map(({ id, label, pts, x, y }) => {
    const cells = [];
    raster(grid, pts, (k) => { if (mask[k] === 1) cells.push(k); });
    // 한 칸보다 좁은 벤치 등은 중앙 위치의 값으로 표시한다.
    const centerOnly = !cells.length;
    const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
    if (centerOnly && i >= 0 && i < nx && j >= 0 && j < ny && mask[j * nx + i] === 1) cells.push(j * nx + i);
    return { id, label, cells, centerOnly, means: {} };
  });
  const periods = {};
  for (const [key, season] of Object.entries(SEASONS)) {
    const hours = new Float32Array(mask.length), light = new Float32Array(mask.length);
    let daylight = 0;
    for (let t = season.start + 0.125; t < season.end; t += 0.25) {
      const sun = sunlight(season.day, t);
      if (sun.up <= 0) continue;
      receivers.accumulate(key, sun);
      light.fill(1); castShadows(grid, masses, trees, roofs, sun, light, key === 'summer');
      for (let k = 0; k < mask.length; k++) if (mask[k] === 1) hours[k] += 0.25 * light[k];
      daylight += 0.25;
    }
    let total = 0, twoHours = 0;
    receivers.summarize(key);
    for (let k = 0; k < hours.length; k++) if (mask[k] === 1) {
      total += hours[k]; if (hours[k] >= 2) twoHours++;
    }
    for (const a of amenities) a.means[key] = a.cells.length ? a.cells.reduce((sum, k) => sum + hours[k], 0) / a.cells.length : null;
    periods[key] = { hours, daylight, mean: count ? total / count : null, twoHourShare: count ? twoHours / count : null };
  }
  return { grid, mask, periods, count, buildings: buildings.length, assumed: buildings.filter((b) => b.assumed).length,
    trees: trees.length, roofs: roofs.length, receivers: receivers.data, amenities: amenities.map(({ cells, ...a }) => ({ ...a, count: cells.length })) };
}
