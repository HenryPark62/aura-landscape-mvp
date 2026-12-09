// 수치지도·지적 자료 → 도면 좌표 지형 격자·지적선 (브라우저 안에서만 계산, 서버로 보내지 않음)
// 받는 것: 국토지리정보원 수치지도 Ver2.0 zip/SHP(등고선 N3L_F001, 표고점 N3P_F002, 건물 N3A_B001, 도로면 N3A_A001·도로중심선 N3L_A002·보도 N3A_A003)
//          수치지도 v1.0 DXF(레이어 코드 F001 등고선·F002 표고점·B001 건물), 지적 SHP(속성에 PNU: 연속지적도·토지특성도)
// 순서: 지도마다 건물 외곽선으로 도면과 맞춤(회전·축척·이동) → 맞은 지도의 등고선·표고점 + 도면 표고 문자로 격자 보간
//       지적은 맞은 지도와 같은 좌표계로 옮긴 뒤(옛 Bessel이면 측지계 변환) 도면 좌표로. 동을 가로지르는 필지가 많으면 단지 조성 전 지적으로 보고 쓰지 않음
//       도로: 맞은 지도의 도로중심선(차로수·도로폭·일방통행·분리대)을 도면 좌표로 옮기고, 도로면·보도 면에서 양쪽 경계·보도 폭을 잼 → roads.js fromMap
// 화면(three.js)과 상관없는 순수 계산 (tests/mapdata_check.mjs)

// ------------------------------------------------------------ 파일 읽기
const dec = (enc) => { try { return new TextDecoder(enc); } catch { return new TextDecoder('utf-8'); } };

// deflate 풀기: 브라우저 기본 기능. 노드 시험(노드 20은 deflate-raw가 없음)에서는 zlib
async function inflateRaw(raw) {
  try { return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
  catch (e) { const z = await import('node:zlib').catch(() => { throw e; }); return new Uint8Array(z.inflateRawSync(raw)); }
}
// zip: 중앙 디렉터리로 항목을 찾고 저장(0)·deflate(8)만 풂
export async function unzip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('zip 형식이 아님');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = [];
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const flag = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec(flag & 0x800 ? 'utf-8' : 'euc-kr').decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = u8.subarray(start, start + csize);
    if (name.endsWith('/')) continue;
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else continue;
    out.push({ name: name.split('/').pop(), data });
  }
  return out;
}

export function readShp(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), shapes = []; let o = 100;
  while (o + 8 <= u8.length) {
    const len = dv.getInt32(o + 4, false) * 2; o += 8; const r = o; o += len;
    if (len < 4) { shapes.push([]); continue; }
    const st = dv.getInt32(r, true);
    if (st === 1 || st === 11 || st === 21) shapes.push([[[dv.getFloat64(r + 4, true), dv.getFloat64(r + 12, true)]]]);
    else if ([3, 5, 13, 15, 23, 25].includes(st)) {
      const np = dv.getInt32(r + 36, true), nv = dv.getInt32(r + 40, true), parts = [];
      for (let i = 0; i < np; i++) parts.push(dv.getInt32(r + 44 + 4 * i, true));
      parts.push(nv); const po = r + 44 + 4 * np, ps = [];
      for (let i = 0; i < np; i++) { const a = []; for (let j = parts[i]; j < parts[i + 1]; j++) a.push([dv.getFloat64(po + 16 * j, true), dv.getFloat64(po + 16 * j + 8, true)]); ps.push(a); }
      shapes.push(ps);
    } else shapes.push([]);
  }
  return shapes;
}

export function readDbf(u8, enc = 'euc-kr') {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true), td = dec(enc), fields = [];
  for (let o = 32; u8[o] !== 0x0d && o < hl; o += 32) fields.push({ name: td.decode(u8.subarray(o, o + 11)).replace(/\0.*$/s, '').trim(), type: String.fromCharCode(u8[o + 11]), len: u8[o + 16] });
  const recs = [];
  for (let i = 0; i < n; i++) {
    let p = hl + i * rl + 1; const rec = {};
    for (const f of fields) { let v = td.decode(u8.subarray(p, p + f.len)).trim(); p += f.len; if (f.type === 'N' || f.type === 'F') v = v === '' ? null : Number(v); rec[f.name] = v; }
    recs.push(rec);
  }
  return { fields: fields.map((f) => f.name), recs };
}

// 수치지도 v1.0 DXF인지: 레이어 이름 대부분이 지형지물 코드(영문 1자 + 숫자 7자리)
const CODE = /^[A-H]\d{7}$/;
export function isMapDxf(text) {
  let n = 0, k = 0; const L = text.split(/\r?\n/);
  for (let i = 0; i + 1 < L.length && n < 4000; i += 2) if (L[i].trim() === '8') { n += 1; if (CODE.test(L[i + 1].trim())) k += 1; }
  return n >= 20 && k / n > 0.6;
}
// v1.0 DXF → 건물(B001 닫힌 선)·등고선(F001, 꼭짓점 높이)·표고점(F002)
export function readMapDxf(text) {
  const L = text.split(/\r?\n/).map((s) => s.trim()), out = { buildings: [], contours: [], spots: [] };
  let e = null, poly = null;
  const flush = () => {
    if (!e) return;
    const lay = e.g['8'] || '', t = e.t;
    if (t === 'POLYLINE') poly = { lay, z: +e.g['30'] || 0, closed: (+e.g['70'] || 0) & 1, pts: [] };
    else if (t === 'VERTEX' && poly) poly.pts.push([+e.g['10'], +e.g['20'], +(e.g['30'] || 0)]);
    else if (t === 'SEQEND' && poly) { take(poly); poly = null; }
    else if (t === 'LWPOLYLINE') take({ lay, z: +(e.g['38'] || 0), closed: (+e.g['70'] || 0) & 1, pts: e.xs.map((x, i) => [x, e.ys[i], +(e.g['38'] || 0)]) });
    else if ((t === 'INSERT' || t === 'POINT') && /^F002/.test(lay) && +e.g['30']) out.spots.push([+e.g['10'], +e.g['20'], +e.g['30']]);
  };
  const take = (q) => {
    if (/^F001/.test(q.lay) && q.pts.length > 1) { const h = q.pts[0][2] || q.z; if (h) out.contours.push({ pts: q.pts.map((p) => [p[0], p[1]]), h }); }
    else if (/^B001/.test(q.lay) && q.pts.length >= 4) out.buildings.push({ pts: q.pts.map((p) => [p[0], p[1]]), floors: null });
  };
  for (let i = 0; i + 1 < L.length; i += 2) {
    const c = L[i], v = L[i + 1];
    if (c === '0') { flush(); e = { t: v, g: {}, xs: [], ys: [] }; }
    else if (e) { if (c === '10') e.xs.push(+v); if (c === '20') e.ys.push(+v); if (!(c in e.g)) e.g[c] = v; }
  }
  flush();
  return out;
}

// 파일 묶음 [{ name, data(Uint8Array) }] → { maps: [{ name, buildings, contours, spots }], parcels: [{ name, list, bessel }] }
export async function ingest(files) {
  let all = [];
  for (const f of files) { if (/\.zip$/i.test(f.name)) all.push(...(await unzip(f.data))); else all.push(f); }
  const base = (n) => n.replace(/\.[^.]+$/, ''), ext = (n) => (n.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
  const sets = new Map();
  for (const f of all) { const b = base(f.name), x = ext(f.name); if (!sets.has(b)) sets.set(b, {}); sets.get(b)[x] = f.data; }
  const maps = [], parcels = [], shpMap = { name: '', buildings: [], contours: [], spots: [], roads: [], walks: [], roadAreas: [] };
  for (const [b, s] of sets) {
    if (s.dxf) {
      const text = dec('euc-kr').decode(s.dxf);
      if (isMapDxf(text)) maps.push({ name: b, ...readMapDxf(text) });
      continue;
    }
    if (!s.shp || !s.dbf) continue;
    const enc = s.cpg ? (/utf-?8/i.test(new TextDecoder().decode(s.cpg)) ? 'utf-8' : 'euc-kr') : 'euc-kr';
    const prj = s.prj ? new TextDecoder().decode(s.prj) : '';
    const shapes = readShp(s.shp), { fields, recs } = readDbf(s.dbf, enc);
    const fld = (re) => fields.find((n) => re.test(n));
    if (fields.includes('PNU') || fld(/^PNU$/i)) {   // 지적 (연속지적도·토지특성도)
      const pk = fld(/^PNU$/i), jk = fld(/^(JIMOK|지목|UAA|JIBUN)$/i);
      const list = shapes.map((sh, i) => ({ pts: sh[0] || [], pnu: recs[i] ? String(recs[i][pk] || '') : '', jimok: jk && recs[i] ? String(recs[i][jk] || '') : '' })).filter((q) => q.pts.length >= 3);
      const ys = list.flatMap((q) => q.pts.map((p) => p[1]));
      const bessel = /bessel/i.test(prj) || (ys.length && Math.max(...ys) < 560000 && Math.min(...ys) > 300000 && !/GRS|ITRF|5186|Korea_2000/i.test(prj));
      parcels.push({ name: b, list, bessel });
      continue;
    }
    if (/F001/.test(b) && fld(/등고/)) { const hk = fld(/등고/); shapes.forEach((sh, i) => sh.forEach((pts) => recs[i] && recs[i][hk] && shpMap.contours.push({ pts, h: recs[i][hk] }))); shpMap.name ||= b; }
    else if (/F002/.test(b) && fld(/^수치$/)) { const hk = fld(/^수치$/); shapes.forEach((sh, i) => sh[0] && recs[i] && recs[i][hk] && shpMap.spots.push([sh[0][0][0], sh[0][0][1], recs[i][hk]])); }
    else if (/B001/.test(b)) { const fk = fld(/층수/); shapes.forEach((sh, i) => sh[0] && shpMap.buildings.push({ pts: sh[0], floors: fk && recs[i] ? recs[i][fk] : null })); shpMap.name ||= b; }
    else if (/A002/.test(b) && fld(/차로/)) {   // 도로중심선: 선 방향 = 그린 순서 (일방통행 방향은 속성에 없어서 그린 방향으로 봄)
      const k = { n: fld(/차로/), w: fld(/도로폭/), one: fld(/일방/), med: fld(/분리대/), auto: fld(/자동차전용/), kind: fld(/도로구분/) }, s = (r, f) => (f && r ? String(r[f] ?? '') : '');
      shapes.forEach((sh, i) => { const r = recs[i]; sh.forEach((pts) => pts.length > 1 && shpMap.roads.push({ pts, lanes: (r && +r[k.n]) || 1, width: (r && +r[k.w]) || 0, oneway: /^일방/.test(s(r, k.one)), median: /^유/.test(s(r, k.med)), auto: /전용/.test(s(r, k.auto)), kind: s(r, k.kind) })); });
    }
    else if (/A003/.test(b) && /^N3A/.test(b)) { const wk = fld(/^폭$/); shapes.forEach((sh, i) => sh.length && shpMap.walks.push({ rings: sh, w: wk && recs[i] ? recs[i][wk] : null })); }   // 보도 면
    else if (/A001/.test(b) && /^N3A/.test(b)) shapes.forEach((sh) => sh.length && shpMap.roadAreas.push(sh));   // 도로면 (경계에서 경계까지, 보도 포함)
  }
  if (shpMap.buildings.length || shpMap.contours.length || shpMap.roads.length) maps.unshift({ ...shpMap, name: shpMap.name.replace(/^N3[ALP]_[A-Z]\d+$/, '') || '수치지도 SHP' });
  return { maps, parcels };
}

// ------------------------------------------------------------ 기하
export function areaCentroid(pts) {   // 첫 꼭짓점 기준으로 옮겨 계산 (지도 좌표가 수십만 m라 곱이 커져 생기는 반올림 오차를 줄임)
  const [ox, oy] = pts[0]; let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const x0 = pts[i][0] - ox, y0 = pts[i][1] - oy, q = pts[(i + 1) % pts.length], x1 = q[0] - ox, y1 = q[1] - oy, c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  if (Math.abs(a) < 1e-9) { const n = pts.length; return { area: 0, c: [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n] }; }
  return { area: Math.abs(a / 2), c: [cx / (3 * a) + ox, cy / (3 * a) + oy] };
}
export function inside([x, y], pts) {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; }
  return ins;
}
// 닮음 변환 (도면 → 지도): p' = s·R·p + t. R은 각도 th
export const apply = (X, [x, y]) => { const c = Math.cos(X.th), s = Math.sin(X.th); return [X.s * (c * x - s * y) + X.t[0], X.s * (s * x + c * y) + X.t[1]]; };
export const invert = (X, [x, y]) => { const c = Math.cos(X.th), s = Math.sin(X.th), u = (x - X.t[0]) / X.s, v = (y - X.t[1]) / X.s; return [c * u + s * v, -s * u + c * v]; };

// 도면 동 무게중심 dc(넓이 da) ↔ 지도 건물 mc(ma). 가장 먼 두 동 짝으로 후보 → 맞는 동이 가장 많은 것 → 최소제곱 (회전·축척·이동)
export function align(dc, da, mc, ma, tol = 6) {
  const okA = (i, k) => ma[k] / Math.max(da[i], 1) > 0.6 && ma[k] / Math.max(da[i], 1) < 1.6;
  const match = (X) => { const out = []; dc.forEach((p, i) => { const q = apply(X, p); let bk = -1, bd = Infinity; mc.forEach((m, k) => { const d = Math.hypot(m[0] - q[0], m[1] - q[1]); if (d < bd) { bd = d; bk = k; } }); if (bd < tol && okA(i, bk)) out.push([i, bk, bd]); }); return out; };
  let I = 0, J = 1, far = -1;
  for (let i = 0; i < dc.length; i++) for (let j = i + 1; j < dc.length; j++) { const d = Math.hypot(dc[j][0] - dc[i][0], dc[j][1] - dc[i][1]); if (d > far) { far = d; I = i; J = j; } }
  const vd = [dc[J][0] - dc[I][0], dc[J][1] - dc[I][1]]; let best = null;
  for (let k = 0; k < mc.length; k++) {
    if (!okA(I, k)) continue;
    for (let l = 0; l < mc.length; l++) {
      if (l === k || !okA(J, l)) continue;
      const vm = [mc[l][0] - mc[k][0], mc[l][1] - mc[k][1]];
      if (Math.abs(Math.hypot(...vm) - far) > 3) continue;
      const th = Math.atan2(vm[1], vm[0]) - Math.atan2(vd[1], vd[0]), X = { th, s: 1, t: [0, 0] }, q = apply(X, dc[I]); X.t = [mc[k][0] - q[0], mc[k][1] - q[1]];
      const m = match(X), sc = m.length * 1000 - m.reduce((s, e) => s + e[2], 0);
      if (!best || sc > best.sc) best = { sc, X };
    }
  }
  if (!best) return null;
  const m = match(best.X); if (m.length < 2) return { X: best.X, pairs: m.map(([i, k]) => [i, k]), err: [] };
  // 최소제곱 닮음 (2차원 닫힌 해)
  const src = m.map(([i]) => dc[i]), dst = m.map(([, k]) => mc[k]), n = src.length;
  const ms = [src.reduce((s, p) => s + p[0], 0) / n, src.reduce((s, p) => s + p[1], 0) / n], md = [dst.reduce((s, p) => s + p[0], 0) / n, dst.reduce((s, p) => s + p[1], 0) / n];
  let a = 0, b = 0, q2 = 0;
  for (let i = 0; i < n; i++) { const x = src[i][0] - ms[0], y = src[i][1] - ms[1], u = dst[i][0] - md[0], v = dst[i][1] - md[1]; a += x * u + y * v; b += x * v - y * u; q2 += x * x + y * y; }
  const th = Math.atan2(b, a), s = Math.hypot(a, b) / q2, X = { th, s, t: [0, 0] }, r = apply(X, ms); X.t = [md[0] - r[0], md[1] - r[1]];
  const err = m.map(([i, k]) => { const q = apply(X, dc[i]); return Math.hypot(q[0] - mc[k][0], q[1] - mc[k][1]); });
  return { X, pairs: m.map(([i, k]) => [i, k]), err };
}

// ------------------------------------------------------------ 지형 격자
const SPOT = /^\s*\+\s*(\d{1,4}\.\d{1,3})\s*$/;
// 지도 묶음 + 도면 → { terrain, xform(맞은 첫 지도), report }
export function buildTerrain(model, maps, { cell = 2, margin = 12 } = {}) {
  const blds = model.areas.filter((a) => a.cls === 'building'), report = { used: [], skipped: [] }, xforms = maps.map(() => null);   // xforms[i]: 지도 i를 도면에 맞춘 변환 (도로 옮길 때)
  if (blds.length < 2) { report.skipped.push({ name: '도면', reason: '도면 건물이 2동 미만이라 지도와 맞출 수 없음' }); return { terrain: null, xform: null, xforms, report }; }
  const dd = blds.map((a) => areaCentroid(a.pts)), dc = dd.map((q) => q.c), da = dd.map((q) => q.area);
  const P = [], W = []; let xform = null;
  const [ex0, ey0, ex1, ey1] = model.ext, x0 = ex0 - margin, y0 = ey0 - margin, nx = Math.floor((ex1 - ex0 + 2 * margin) / cell) + 1, ny = Math.floor((ey1 - ey0 + 2 * margin) / cell) + 1;
  const pad = 120, near = ([x, y]) => x > x0 - pad && x < x0 + nx * cell + pad && y > y0 - pad && y < y0 + ny * cell + pad;
  for (const [mi, mp] of maps.entries()) {
    const cand = mp.buildings.map((b) => ({ ...areaCentroid(b.pts), floors: b.floors })).filter((q) => (q.floors == null ? q.area > 200 : q.floors >= 5));
    if (cand.length < 2) { report.skipped.push({ name: mp.name, reason: '건물 외곽선이 없어 위치를 맞출 수 없음' }); continue; }
    const r = align(dc, da, cand.map((q) => q.c), cand.map((q) => q.area));
    const need = Math.max(2, Math.ceil(blds.length * 0.6));
    if (!r || r.pairs.length < need) { report.skipped.push({ name: mp.name, reason: `도면 동과 맞는 건물이 ${r ? r.pairs.length : 0}/${blds.length}동뿐 (단지가 지어지기 전 지도일 수 있음)` }); continue; }
    const X = r.X; xform = xform || X; xforms[mi] = X;
    report.used.push({ name: mp.name, matched: r.pairs.length, total: blds.length, errMin: Math.min(...r.err), errMax: Math.max(...r.err), deg: (X.th * 180) / Math.PI, scale: X.s });
    for (const c of mp.contours) {
      const q = c.pts.map((p) => invert(X, p));
      for (let i = 0; i + 1 < q.length; i++) { const [a, b] = [q[i], q[i + 1]], n = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)); for (let k = 0; k < n; k++) { const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]; if (near(p)) { P.push([p[0], p[1], c.h]); W.push(1); } } }
    }
    for (const s of mp.spots) { const p = invert(X, s); if (near(p)) { P.push([p[0], p[1], s[2]]); W.push(4); } }
  }
  const spots = (model.texts || []).filter((t) => !t.leader && SPOT.test(String(t.s || ''))).map((t) => [t.x, t.y, parseFloat(SPOT.exec(String(t.s))[1])]);
  if (!report.used.length) return { terrain: null, xform: null, xforms, report };
  for (const s of spots) { P.push(s); W.push(6); }
  if (P.length < 3) { report.skipped.push({ name: '높이', reason: '대지 근처에 등고선·표고점이 없음' }); return { terrain: null, xform, xforms, report }; }
  // 역거리 제곱 가중 (가까운 16점): 25m 칸 버킷으로 이웃만 찾음
  const B = 25, bk = new Map(), key = (i, j) => i * 100003 + j;
  P.forEach((p, i) => { const k = key(Math.floor(p[0] / B), Math.floor(p[1] / B)); if (!bk.has(k)) bk.set(k, []); bk.get(k).push(i); });
  let H = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * cell, y = y0 + j * cell, bi = Math.floor(x / B), bj = Math.floor(y / B); let cand = [];
    let R0 = 1; while (R0 < 40) { let c = 0; for (let a = -R0; a <= R0; a++) for (let b = -R0; b <= R0; b++) { const l = bk.get(key(bi + a, bj + b)); if (l) c += l.length; } if (c >= 16) break; R0 += 1; }
    const rr = R0 + 1;   // 16점이 모인 상자보다 한 칸 더 (상자 모서리 점보다 가까운 바깥 점을 놓치지 않게)
    for (let a = -rr; a <= rr; a++) for (let b = -rr; b <= rr; b++) { const l = bk.get(key(bi + a, bj + b)); if (l) cand.push(...l); }
    const ds = cand.map((k) => [Math.hypot(P[k][0] - x, P[k][1] - y) + 1, k]).sort((u, v) => u[0] - v[0]).slice(0, 16);
    let sw = 0, sh = 0; for (const [d, k] of ds) { const w = W[k] / (d * d); sw += w; sh += w * P[k][2]; }
    H[j * nx + i] = sh / sw;
  }
  for (let it = 0; it < 3; it++) {   // 이웃 평균으로 다듬기 (가장자리는 자기 값)
    const G = new Float64Array(H.length);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = (a, b) => H[Math.min(ny - 1, Math.max(0, b)) * nx + Math.min(nx - 1, Math.max(0, a))]; G[j * nx + i] = (v(i, j) + v(i - 1, j) + v(i + 1, j) + v(i, j - 1) + v(i, j + 1)) / 5; }
    H = G;
  }
  const terrain = { x0: Math.round(x0 * 1000) / 1000, y0: Math.round(y0 * 1000) / 1000, cell, nx, ny, h: Array.from(H, (v) => Math.round(v * 100) / 100) };
  const at = (x, y) => H[Math.min(ny - 1, Math.max(0, Math.round((y - y0) / cell))) * nx + Math.min(nx - 1, Math.max(0, Math.round((x - x0) / cell)))];
  report.spotCheck = spots.filter(([x, y]) => x > x0 && y > y0 && x < x0 + nx * cell && y < y0 + ny * cell).map(([x, y, h]) => [h, Math.round(at(x, y) * 10) / 10]);
  let mn = Infinity, mx = -Infinity; const Bd = model.boundary && model.boundary.length >= 3 ? model.boundary : null;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (Bd && !inside([x0 + i * cell, y0 + j * cell], Bd)) continue; const v = H[j * nx + i]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  report.min = Math.round(mn * 10) / 10; report.max = Math.round(mx * 10) / 10; report.points = P.length;
  return { terrain, xform, xforms, report };
}

// ------------------------------------------------------------ 도로 (수치지도 도로중심선 → 도면 좌표 + 잰 단면)
// 꺾은선을 사각형 안으로 자름 (선분마다 Liang–Barsky) → 이어진 조각들
function clipLine(pts, [x0, y0, x1, y1]) {
  const out = []; let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1]; let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { cur = null; continue; }
    const A = [a[0] + dx * t0, a[1] + dy * t0], B = [a[0] + dx * t1, a[1] + dy * t1];
    if (!cur || t0 > 0) { cur = [A]; out.push(cur); }
    cur.push(B); if (t1 < 1) cur = null;
  }
  return out.filter((l) => l.length >= 2);
}
// 점 o에서 방향 d로 쏜 반직선이 선분들과 만나는 거리 (가까운 순)
function rayHits(o, d, segs, maxT) {
  const out = [];
  for (const [a, b] of segs) {
    const ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex; if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den, u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (u >= 0 && u <= 1 && t > 0 && t < maxT) out.push(t);
  }
  return out.sort((p, q) => p - q);
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (v) => Math.round(v * 100) / 100, r05 = (v) => Math.round(v * 20) / 20;

// 맞은 지도의 도로중심선 → [{ pts(도면), lanes, width, oneway, median, auto, kind, edge:[왼,오], walk:[왼,오] }] (왼·오른쪽 = 선 그린 방향 기준)
//   대지 둘레 around m 안만, 폭 minWidth 미만(골목길·소로)과 대지 안 좁은 선(폭 10m 미만)은 뺌. 같은 속성으로 이어지는 조각은 한 선으로 (가지 없는 끝에서만)
//   edge: 중심선에서 도로면 경계까지(보도 포함), walk: 그 경계에 붙은 보도 폭 (지도 보도 면을 6m 간격 단면으로 잰 중앙값)
export function buildRoads(model, maps, xforms, { around = 80, minWidth = 4, step = 6 } = {}) {
  const report = { used: [], skipped: [] }, out = [];
  const [ex0, ey0, ex1, ey1] = model.ext, box = [ex0 - around, ey0 - around, ex1 + around, ey1 + around];
  const Bd = model.boundary && model.boundary.length >= 3 ? model.boundary : null;
  const nearBox = (pts, pad) => pts.some(([x, y]) => x > box[0] - pad && x < box[2] + pad && y > box[1] - pad && y < box[3] + pad);
  maps.forEach((mp, mi) => {
    if (!mp.roads || !mp.roads.length) return;
    const X = xforms && xforms[mi], name = mp.name || '수치지도';
    if (!X) { report.skipped.push({ name, reason: '도로: 도면 동과 맞추지 못한 지도라 도로 위치를 알 수 없음' }); return; }
    const tf = (pts) => pts.map((p) => invert(X, p));
    const ringSegs = (rings) => rings.flatMap((r) => r.map((p, i) => [p, r[(i + 1) % r.length]]));
    const areaSegs = ringSegs(mp.roadAreas.flatMap((rings) => rings.map(tf)).filter((r) => nearBox(r, 60)));
    const walkSegs = ringSegs(mp.walks.flatMap((w) => w.rings.map(tf)).filter((r) => nearBox(r, 60)));
    // 1. 조각: 사각형으로 자르고, 좁은 길·대지 안 선은 뺌
    const pcs = [];
    for (const r of mp.roads) {
      if (r.width && r.width < minWidth) continue;
      for (const pts of clipLine(tf(r.pts), box)) {
        if (Bd && (r.width || 0) < 10) { const ins = pts.filter((p) => inside(p, Bd)).length; if (ins > pts.length / 2) continue; }   // 대지 안 좁은 선(단지 안 길)은 뺌. 넓은 도로는 도면 경계가 감싸도 공공도로로 둠
        pcs.push({ ...r, pts });
      }
    }
    // 2. 같은 속성 조각 잇기 (끝점이 정확히 두 조각에만 닿을 때. 일방통행은 방향이 맞을 때만)
    const K = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`, ak = (c) => [c.lanes, c.width, c.oneway, c.median, c.auto].join('|');
    const ends = new Map(); pcs.forEach((c, i) => [c.pts[0], c.pts[c.pts.length - 1]].forEach((p, e) => { const k = K(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, e]); }));
    const used = new Set(), chains = [];
    pcs.forEach((c, i) => {
      if (used.has(i)) return; used.add(i); let pts = c.pts.slice(); const key = ak(c);
      for (let fwd = 1; fwd >= 0; fwd--) for (;;) {
        const L = ends.get(K(fwd ? pts[pts.length - 1] : pts[0])); if (!L || L.length !== 2) break;
        const nx = L.find(([j]) => !used.has(j)); if (!nx) break;
        const [j, e] = nx, d = pcs[j], keep = fwd ? e === 0 : e === 1; if (ak(d) !== key || (d.oneway && !keep)) break;
        used.add(j); const q = keep ? d.pts : d.pts.slice().reverse();
        pts = fwd ? pts.concat(q.slice(1)) : q.slice(0, -1).concat(pts);
      }
      chains.push({ ...c, pts });
    });
    // 3. 단면 재기: 끝 6m를 뺀 구간에서 step m마다 양쪽으로 직각 반직선
    for (const c of chains) {
      const cs = [0]; for (let i = 1; i < c.pts.length; i++) cs.push(cs[i - 1] + Math.hypot(c.pts[i][0] - c.pts[i - 1][0], c.pts[i][1] - c.pts[i - 1][1]));
      const L = cs[cs.length - 1]; if (L < 1) continue;
      const half = (c.width || 8) / 2, st = [];
      const m0 = Math.min(6, L / 3); for (let s = m0; s <= L - m0 + 1e-9; s += step) st.push(s); if (!st.length) st.push(L / 2);
      const E = [[], []], Wk = [[], []];
      for (const s of st) {
        let i = 1; while (i < cs.length - 1 && cs[i] < s) i++;
        const a = c.pts[i - 1], b = c.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = (s - cs[i - 1]) / l, o = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        [n, [-n[0], -n[1]]].forEach((d, side) => {   // side 0 = 왼쪽, 1 = 오른쪽
          const h = rayHits(o, d, areaSegs, half * 1.8 + 2).filter((t) => t > half * 0.3);
          if (!h.length) return;
          const edge = h.reduce((p, t) => (Math.abs(t - half) < Math.abs(p - half) ? t : p), h[0]); E[side].push(edge);
          const w = rayHits(o, d, walkSegs, edge + 1.5);
          if (!w.some((t) => Math.abs(t - edge) < 0.8)) { Wk[side].push(0); return; }
          const inner = w.filter((t) => t < edge - 0.8 && t > edge - 8);
          Wk[side].push(inner.length ? edge - Math.max(...inner) : 0);
        });
      }
      const edge = [0, 1].map((k) => r05(median(E[k]) ?? half)), walk = [0, 1].map((k) => { const v = Wk[k].filter((x) => x > 0); return v.length > Wk[k].length / 2 ? r05(median(v)) : 0; });
      out.push({ pts: c.pts.map(([x, y]) => [r2(x), r2(y)]), lanes: c.lanes, width: c.width, oneway: c.oneway, median: c.median, auto: c.auto, kind: c.kind, edge, walk, measured: E[0].length + E[1].length > 0 });
    }
    report.used.push({ name, n: out.length });
  });
  return { roads: out.length ? out : null, report };
}

// ------------------------------------------------------------ 옛 측지계 (Bessel 중부원점 → GRS80 중부원점, 3변수 기준점 이동)
const D2R = Math.PI / 180, BES = [6377397.155, 1 / 299.1528128], GRS = [6378137.0, 1 / 298.257222101];
const mArc = (a, e2, p) => a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
function tmFwd(lat, lon, [a, f], lat0, lon0, x0, y0) {
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2), N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2), T = Math.tan(lat) ** 2, C = ep2 * Math.cos(lat) ** 2, A = (lon - lon0) * Math.cos(lat);
  return [x0 + N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120),
    y0 + mArc(a, e2, lat) - mArc(a, e2, lat0) + N * Math.tan(lat) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720)];
}
function tmInv(x, y, [a, f], lat0, lon0, x0, y0) {
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2), M = mArc(a, e2, lat0) + (y - y0), mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256)), e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), T1 = Math.tan(p1) ** 2, C1 = ep2 * Math.cos(p1) ** 2, R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = (x - x0) / N1;
  return [p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720),
    lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1)];
}
const toEcef = (lat, lon, [a, f]) => { const e2 = f * (2 - f), N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2); return [N * Math.cos(lat) * Math.cos(lon), N * Math.cos(lat) * Math.sin(lon), N * (1 - e2) * Math.sin(lat)]; };
const fromEcef = ([X, Y, Z], [a, f]) => { const e2 = f * (2 - f), lon = Math.atan2(Y, X), p = Math.hypot(X, Y); let lat = Math.atan2(Z, p * (1 - e2)); for (let i = 0; i < 6; i++) { const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2), h = p / Math.cos(lat) - N; lat = Math.atan2(Z, p * (1 - e2 * N / (N + h))); } return [lat, lon]; };
export function bessel2grs([x, y]) {
  const [la, lo] = tmInv(x, y, BES, 38 * D2R, (127 + 10.405 / 3600) * D2R, 200000, 500000), e = toEcef(la, lo, BES);
  const [lb, lob] = fromEcef([e[0] - 115.8, e[1] + 474.99, e[2] + 674.11], GRS);
  return tmFwd(lb, lob, GRS, 38 * D2R, 127 * D2R, 200000, 600000);
}

// ------------------------------------------------------------ 지적선
// 지적 묶음 → 도면 좌표 필지 (대지 둘레 30m 안). 동을 가로지르는 필지 경계가 많으면(동의 절반 이상) 단지 조성 전 지적으로 보고 쓰지 않음
export function buildParcels(model, sets, xform, { around = 30 } = {}) {
  const report = { used: [], skipped: [] };
  if (!sets.length) return { parcels: null, report };
  if (!xform) { for (const s of sets) report.skipped.push({ name: s.name, reason: '지형 지도와 먼저 맞춰야 지적 위치를 알 수 있음 (수치지도를 함께 올려 주세요)' }); return { parcels: null, report }; }
  const [ex0, ey0, ex1, ey1] = model.ext, ok = ([x, y]) => x > ex0 - around && x < ex1 + around && y > ey0 - around && y < ey1 + around;
  const blds = model.areas.filter((a) => a.cls === 'building');
  let out = [];
  for (const s of sets) {
    const list = s.list.map((q) => ({ ...q, pts: q.pts.map((p) => invert(xform, s.bessel ? bessel2grs(p) : p)) })).filter((q) => q.pts.some(ok));
    if (!list.length) { report.skipped.push({ name: s.name, reason: '대지 근처 필지가 없음 (지도와 범위가 다름)' }); continue; }
    // 동마다: 필지 경계선 표본점 중 동 안쪽(외곽에서 1.5m 넘게 들어간 곳)에 들어간 점이 있으면 가로지름
    const inner = (p, a) => inside(p, a.pts) && Math.min(...a.pts.map((q, i) => { const r = a.pts[(i + 1) % a.pts.length], vx = r[0] - q[0], vy = r[1] - q[1], t = Math.max(0, Math.min(1, ((p[0] - q[0]) * vx + (p[1] - q[1]) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(q[0] + vx * t - p[0], q[1] + vy * t - p[1]); })) > 1.5;
    let crossed = 0;
    for (const a of blds) {
      let hit = false;
      for (const q of list) { for (let i = 0; i < q.pts.length && !hit; i++) { const u = q.pts[i], v = q.pts[(i + 1) % q.pts.length], n = Math.max(1, Math.ceil(Math.hypot(v[0] - u[0], v[1] - u[1]) / 1.5)); for (let k = 0; k <= n && !hit; k++) if (inner([u[0] + ((v[0] - u[0]) * k) / n, u[1] + ((v[1] - u[1]) * k) / n], a)) hit = true; } if (hit) break; }
      if (hit) crossed += 1;
    }
    if (blds.length && crossed >= Math.max(1, Math.ceil(blds.length / 2))) { report.skipped.push({ name: s.name, reason: `필지 경계가 동 ${crossed}/${blds.length}개를 가로지름 (단지가 생기기 전 지적으로 보임: 최신 연속지적도를 올려 주세요)` }); continue; }
    report.used.push({ name: s.name, n: list.length, bessel: s.bessel });
    out = out.concat(list.map((q) => ({ pts: q.pts.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), pnu: q.pnu, jimok: q.jimok })));
  }
  return { parcels: out.length ? out : null, report };
}

// 보고 → 한 줄 요약 (화면 요약 줄·알림)
export function summary(tr, pr, rr) {
  const parts = [];
  if (tr && tr.used.length) { const u = tr.used[0]; parts.push(`지형: 동 ${u.matched}/${u.total} 맞음 (오차 ${u.errMin.toFixed(1)}~${u.errMax.toFixed(1)}m), 해발 ${tr.min}~${tr.max}m`); }
  if (pr && pr.used.length) parts.push(`지적: 필지 ${pr.used.reduce((s, u) => s + u.n, 0)}개`);
  if (rr && rr.used.length) parts.push(`도로: 중심선 ${rr.used.reduce((s, u) => s + u.n, 0)}개`);
  const sk = [...((tr && tr.skipped) || []), ...((pr && pr.skipped) || []), ...((rr && rr.skipped) || [])].map((s) => `${s.name}: ${s.reason}`);
  return { text: parts.join(' · '), skipped: sk };
}
