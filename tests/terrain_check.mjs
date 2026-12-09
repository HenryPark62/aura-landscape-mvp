// tests/test_cad.py가 호출: node tests/terrain_check.mjs → 실패하면 0이 아닌 종료 코드
// 지형(static/terrain.js): 격자 보간, 가장자리 붙임, 표고 문자 읽기, 출처 우선순위, 대지 평균 높이
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = await import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'static/terrain.js')).toString('base64'));
let n = 0; const t = (name, fn) => { fn(); n += 1; };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// 2×2 격자: 동쪽으로 1m당 +1 (x 0→10, h 90→100), 북쪽은 그대로
const g = { x0: 0, y0: 0, cell: 10, nx: 2, ny: 2, h: [90, 100, 90, 100] };
t('격자 꼭짓점은 그 값', () => { const f = T.grid(g); near(f(0, 0), 90); near(f(10, 10), 100); });
t('격자 사이는 이중선형', () => { const f = T.grid(g); near(f(2.5, 7), 92.5); near(f(5, 5), 95); });
t('격자 밖은 가장자리 값', () => { const f = T.grid(g); near(f(-50, 3), 90); near(f(80, -20), 100); });
t('격자가 모자라면 쓰지 않음', () => assert.equal(T.grid({ x0: 0, y0: 0, cell: 1, nx: 2, ny: 2, h: [1, 2] }), null));

t('표고 문자만 읽음 (+92.0 꼴)', () => {
  const s = T.spotTexts({ texts: [{ s: '+92.0', x: 1, y: 2 }, { s: '+ 88.5', x: 3, y: 4 }, { s: '+3F', x: 0, y: 0 }, { s: '24F', x: 0, y: 0 }, { s: '101동', x: 0, y: 0 }, { s: '92', x: 0, y: 0 }, { leader: true, s: '+90.0', x: 0, y: 0 }] });
  assert.deepEqual(s, [[1, 2, 92], [3, 4, 88.5]]);
});
t('표고점 보간: 점 위는 그 값, 사이는 두 값 사이', () => {
  const f = T.spots([[0, 0, 90], [10, 0, 100]]); near(f(0, 0), 90); near(f(10, 0), 100); near(f(5, 0), 95);
  const v = f(3, 1); assert.ok(v > 90 && v < 100);
});

const model = (texts = []) => ({ ext: [0, 0, 10, 10], boundary: rect(0, 0, 10, 10), texts });
t('앵커 격자가 있으면 그것 (표고 문자보다 먼저)', () => {
  const r = T.build(model([{ s: '+50.0', x: 1, y: 1 }, { s: '+50.0', x: 2, y: 2 }, { s: '+50.0', x: 3, y: 3 }]), { terrain: g });
  assert.equal(r.src, 'anchor'); near(r.at(10, 0), 100);
});
t('앵커가 없으면 표고 문자 3개 이상으로', () => {
  const r = T.build(model([{ s: '+50.0', x: 1, y: 1 }, { s: '+52.0', x: 9, y: 1 }, { s: '+51.0', x: 5, y: 9 }]), null);
  assert.equal(r.src, 'spots'); near(r.at(1, 1), 50);
});
t('자료가 없거나 표고 문자가 3개 미만이면 평지(null)', () => {
  assert.equal(T.build(model(), null), null);
  assert.equal(T.build(model([{ s: '+50.0', x: 1, y: 1 }, { s: '+52.0', x: 9, y: 1 }]), {}), null);
});
t('기준 높이 = 대지 안 평균, 최저·최고는 대지 안', () => {
  const r = T.build(model(), { terrain: g });
  near(r.base, 95, 0.5); assert.ok(r.min >= 90 && r.min < 91); assert.ok(r.max <= 100 && r.max > 99);
});
t('대지 경계 밖은 평균에 넣지 않음', () => {
  const m = { ext: [0, 0, 10, 10], boundary: rect(0, 0, 5, 10), texts: [] };   // 서쪽 절반만 대지
  const r = T.build(m, { terrain: g }); assert.ok(r.base < 93 && r.max <= 95 + 1e-9);
});

t('동 바닥 높이: terrain.footprintHeights와 zones.buildingBase가 같음 (일조 분석과 3D·현관 계단이 같은 바닥)', () => {
  const Zb = fs.readFileSync(path.join(ROOT, 'static/zones.js'));
  return import('data:text/javascript;base64,' + Zb.toString('base64')).then((Zm) => {
    const pts = [[0, 0], [40, 0], [40, 12], [25, 12], [25, 16], [0, 16]], g = (x, y) => Math.sin(x * 0.13) * 2 + y * 0.07;
    assert.deepEqual(T.footprintHeights(pts, g), Zm.buildingBase(pts, g));
  });
});
await new Promise((r) => setTimeout(r, 0));
console.log(`terrain ok ${n}`);
