/* 직접 배치 규칙. aura/sandbox.py와 같은 검사·수치 (tests/test_static_parity.py로 비교)
   - 부지 안, 산책로·출입구 금지, 겹침 금지, 쉼터는 산책로에 붙어야 함
   - 화면에서는 놓기 전 미리보기(canPlace)와 수치 막대에 씀 */
(function (root) {
  const key = (x, y) => `${x},${y}`;
  const cells = (r) => { const o = []; for (let i = 0; i < r.w; i++) for (let j = 0; j < r.h; j++) o.push(key(r.x + i, r.y + j)); return o; };

  function ctx(site) {
    const walk = new Set((site.walkways || []).flatMap(cells));
    const door = new Set((site.entrances || []).flatMap(cells));
    const inSite = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= site.width && r.y + r.h <= site.height;
    const touchesWalk = (r) => cells(r).some((c) => {
      const [x, y] = c.split(',').map(Number);
      return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => walk.has(key(x + dx, y + dy)));
    });
    return { walk, door, inSite, touchesWalk, sw: site.shelter.w, sh: site.shelter.h, pw: site.planting.w, ph: site.planting.h };
  }

  function items(site, body) {
    const S = ctx(site);
    const uniq = (arr, f) => [...new Map((arr || []).map((p) => [f(p), p])).values()];
    const sh = uniq(body.shelters, (p) => key(p.x, p.y)).sort((a, b) => a.x - b.x || a.y - b.y);
    const tl = uniq(body.tiles, (p) => key(p.x, p.y)).sort((a, b) => a.y - b.y || a.x - b.x);
    const pad = (i) => String(i + 1).padStart(2, '0');
    return {
      shelters: sh.map((p, i) => ({ x: p.x, y: p.y, w: S.sw, h: S.sh, id: `S${pad(i)}`, benches: site.shelter.benches ?? 2 })),
      tiles: tl.map((p, i) => ({ x: p.x, y: p.y, w: S.pw, h: S.ph, id: `P${pad(i)}` })),
    };
  }

  function problems(site, shelters, tiles) {
    const S = ctx(site), out = [], seen = new Map();
    for (const [kind, list] of [['쉼터', shelters], ['식재 구역', tiles]]) {
      for (const it of list) {
        const name = `${it.id} ${kind}`, cs = cells(it);
        if (!S.inSite(it)) { out.push(`${name}: 부지 밖`); continue; }
        if (cs.some((c) => S.walk.has(c))) out.push(`${name}: 산책로 침범`);
        else if (cs.some((c) => S.door.has(c))) out.push(`${name}: 출입구 막힘`);
        const hit = [...new Set(cs.filter((c) => seen.has(c)).map((c) => seen.get(c)))].sort();
        if (hit.length) out.push(`${name}: ${hit.join(', ')}와 겹침`);
        cs.forEach((c) => { if (!seen.has(c)) seen.set(c, it.id); });
        if (kind === '쉼터' && !S.touchesWalk(it)) out.push(`${name}: 산책로에 붙어 있지 않음 (출입 동선 없음)`);
      }
    }
    return out;
  }

  function metrics(site, shelters, tiles) {
    const S = ctx(site), rects = [...shelters, ...tiles], seen = new Set();
    let overlaps = 0;
    for (const r of rects) { const c = cells(r); if (c.some((x) => seen.has(x))) overlaps++; c.forEach((x) => seen.add(x)); }
    const mid = site.width / 2, left = shelters.filter((r) => r.x + S.sw / 2 < mid).length;
    return {
      shelter_count: shelters.length,
      bench_count: shelters.length * (site.shelter.benches ?? 2),
      tile_count: tiles.length,
      planting_m2: tiles.length * S.pw * S.ph,
      walkway_intrusions: rects.filter((r) => cells(r).some((c) => S.walk.has(c))).length,
      entrance_intrusions: rects.filter((r) => cells(r).some((c) => S.door.has(c))).length,
      overlaps,
      outside: rects.filter((r) => !S.inSite(r)).length,
      sides: { left, right: shelters.length - left },
    };
  }

  // body: {shelters:[{x,y}], tiles:[{x,y}], request:{shelters:{value,priority}, planting_m2:{value,priority}}}
  function check(site, frontier, body) {
    const T = (t) => ({ value: t && t.value != null ? t.value : null, priority: (t && t.priority) || '선호' });
    const req = { shelters: T(body.request && body.request.shelters), planting_m2: T(body.request && body.request.planting_m2) };
    const { shelters, tiles } = items(site, body);
    const layout = { site_id: site.id ?? null, shelters, tiles, ...metrics(site, shelters, tiles) };
    const diffs = [];
    if (req.shelters.value != null && layout.shelter_count !== req.shelters.value) {
      diffs.push({ item: '쉼터', goal: req.shelters.value, result: layout.shelter_count, diff: layout.shelter_count - req.shelters.value, unit: '곳' });
    }
    if (req.planting_m2.value != null && layout.planting_m2 < req.planting_m2.value) {
      diffs.push({ item: '식재', goal: req.planting_m2.value, result: layout.planting_m2, diff: layout.planting_m2 - req.planting_m2.value, unit: '㎡' });
    }
    const musts = [];
    for (const d of diffs) {
      if (d.item === '쉼터' && d.diff < 0 && req.shelters.priority === '필수') musts.push(`필수 조건 변경: 쉼터 ${d.goal}곳 → ${d.result}곳`);
      if (d.item === '식재' && d.diff < 0 && req.planting_m2.priority === '필수') musts.push(`필수 조건 변경: 식재 ${d.goal}㎡ → ${d.result}㎡`);
    }
    const plan = { key: 'C', title: '직접 배치안', kind: 'custom', layout, diffs, meets_all: !diffs.length,
      requires_consent: musts.length > 0, consent_reason: musts.join(' · '), recommended: false };
    const f = (frontier || []).find((x) => x.shelters === shelters.length);
    const best = f ? f.planting_m2 : null;
    const probs = problems(site, shelters, tiles);
    return { ok: !probs.length, problems: probs, plan, engine_best_m2: best, gap_m2: best == null ? null : layout.planting_m2 - best };
  }

  // 놓기 전 확인: kind 'shelter' | 'tile', (x, y)는 왼쪽 위 칸
  function canPlace(site, state, kind, x, y) {
    const S = ctx(site);
    const r = kind === 'shelter' ? { x, y, w: S.sw, h: S.sh } : { x, y, w: S.pw, h: S.ph };
    if (!S.inSite(r)) return { ok: false, rect: r, reason: '부지 밖' };
    const cs = cells(r);
    if (cs.some((c) => S.walk.has(c))) return { ok: false, rect: r, reason: '산책로에는 놓을 수 없음' };
    if (cs.some((c) => S.door.has(c))) return { ok: false, rect: r, reason: '출입구를 막음' };
    const used = new Set([
      ...state.shelters.flatMap((p) => cells({ x: p.x, y: p.y, w: S.sw, h: S.sh })),
      ...state.tiles.flatMap((p) => cells({ x: p.x, y: p.y, w: S.pw, h: S.ph })),
    ]);
    if (cs.some((c) => used.has(c))) return { ok: false, rect: r, reason: '다른 쉼터·식재 구역과 겹침' };
    if (kind === 'shelter' && !S.touchesWalk(r)) return { ok: false, rect: r, reason: '쉼터는 산책로에 붙여야 함' };
    return { ok: true, rect: r, reason: '' };
  }

  // (x, y) 칸을 덮는 항목 찾기 (지우기용)
  function itemAt(site, state, x, y) {
    const S = ctx(site);
    const inR = (p, w, h) => x >= p.x && x < p.x + w && y >= p.y && y < p.y + h;
    const s = state.shelters.findIndex((p) => inR(p, S.sw, S.sh));
    if (s >= 0) return { kind: 'shelter', i: s };
    const t = state.tiles.findIndex((p) => inR(p, S.pw, S.ph));
    if (t >= 0) return { kind: 'tile', i: t };
    return null;
  }

  const api = { check, canPlace, itemAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AuraSandbox = api;
})(typeof window !== 'undefined' ? window : globalThis);
