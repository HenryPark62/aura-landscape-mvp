/* 정적 배포(GitHub Pages)용 계산. 서버가 없을 때 /api/* 대신 쓴다.
   - 쉼터 수별 최적 배치: Python 엔진이 미리 계산한 engine-data.json 사용
   - 조건 비교(aura/compare.py), 쉼터 이동(aura/edit.py), 규칙 해석(aura/requirements.py), 점검표(aura/review.py)를 옮김
   - Claude 해석은 쓰지 않음 (키를 브라우저에 둘 수 없음)
   Python과 같은 결과인지는 tests/test_static_parity.py로 확인 */
(function (root) {
  let D = null;
  const key = (x, y) => `${x},${y}`;
  const rectCells = (r) => { const o = []; for (let i = 0; i < r.w; i++) for (let j = 0; j < r.h; j++) o.push(key(r.x + i, r.y + j)); return o; };
  const hits = (cells, set) => cells.some((c) => set.has(c));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  let WALK, DOOR, FIXED;

  function init(data) {
    D = data;
    const s = D.site;
    WALK = new Set((s.walkways || []).flatMap(rectCells));
    DOOR = new Set((s.entrances || []).flatMap(rectCells));
    FIXED = new Set([...WALK, ...DOOR]);
  }

  // ------------------------------------------------------------ 지표 (layout.metrics)
  function inSite(r) { return r.x >= 0 && r.y >= 0 && r.x + r.w <= D.site.width && r.y + r.h <= D.site.height; }
  function metrics(shelters, tiles) {
    const rects = [...shelters, ...tiles];
    const seen = new Set();
    let overlaps = 0;
    for (const r of rects) { const c = rectCells(r); if (hits(c, seen)) overlaps++; c.forEach((x) => seen.add(x)); }
    const bps = D.site.shelter.benches ?? 2;
    return {
      shelter_count: shelters.length,
      bench_count: shelters.length * bps,
      tile_count: tiles.length,
      planting_m2: tiles.length * D.site.planting.w * D.site.planting.h,
      walkway_intrusions: rects.filter((r) => hits(rectCells(r), WALK)).length,
      entrance_intrusions: rects.filter((r) => hits(rectCells(r), DOOR)).length,
      overlaps,
      outside: rects.filter((r) => !inSite(r)).length,
      sides: sides(shelters),
    };
  }
  function sides(shelters) {
    const mid = D.site.width / 2, left = shelters.filter((r) => r.x + D.site.shelter.w / 2 < mid).length;
    return { left, right: shelters.length - left };
  }
  function spreadInfo(n, on) {
    const one = D.best[String(n)], two = D.best_spread[String(n)];
    if (n < 2 || !one || !two) return null;
    return { on, shelters: n, one_side: Math.min(one.sides.left, one.sides.right) === 0,
      one_side_m2: one.planting_m2, spread_m2: two.planting_m2, loss_m2: one.planting_m2 - two.planting_m2 };
  }

  // ------------------------------------------------------------ 조건 비교 (compare.py)
  function plan(k, title, layout, req, kind) {
    const sGoal = req.shelters.value, pGoal = req.planting_m2.value, diffs = [];
    if (sGoal != null && layout.shelter_count !== sGoal) {
      diffs.push({ item: '쉼터', goal: sGoal, result: layout.shelter_count, diff: layout.shelter_count - sGoal, unit: '곳' });
    }
    if (pGoal != null && layout.planting_m2 < pGoal) {
      diffs.push({ item: '식재', goal: pGoal, result: layout.planting_m2, diff: layout.planting_m2 - pGoal, unit: '㎡' });
    }
    return { key: k, title, kind, layout: clone(layout), diffs, meets_all: !diffs.length, requires_consent: false, consent_reason: '', recommended: false };
  }
  function shortfallMust(p, req) {
    const out = [];
    for (const d of p.diffs) {
      if (d.item === '쉼터' && d.diff < 0 && req.shelters.priority === '필수') out.push(`필수 조건 변경: 쉼터 ${d.goal}곳 → ${d.result}곳`);
      if (d.item === '식재' && d.diff < 0 && req.planting_m2.priority === '필수') out.push(`필수 조건 변경: 식재 ${d.goal}㎡ → ${d.result}㎡`);
    }
    return out;
  }
  function compare(body) {
    const T = (t) => ({ value: t && t.value != null ? t.value : null, priority: (t && t.priority) || '선호' });
    const spread = !!body.spread;
    const req = { shelters: T(body.shelters), planting_m2: T(body.planting_m2), spread };
    const front = spread ? D.frontier_spread : D.frontier;
    const fmax = {}; for (const f of front) fmax[f.shelters] = f.planting_m2;
    const maxN = Math.max(...front.map((f) => f.shelters));
    const best = (n) => (spread && n >= 2 ? D.best_spread : D.best)[String(n)];
    const n = req.shelters.value || 0, P = req.planting_m2.value;
    const plans = [];
    let status = 'ok', headline = '', detail = '';
    if (n > maxN) {
      status = 'too_many_shelters';
      plans.push(plan('A', `최대 배치안 · 쉼터 ${maxN}곳`, best(maxN), req, 'max_shelters'));
      headline = `쉼터는 최대 ${maxN}곳까지 배치 가능`;
      detail = `요청 ${n}곳 중 ${n - maxN}곳은 자리 부족. 산책로 옆 후보 ${D.candidates}곳 전수 확인.`;
      if (maxN >= 1) plans.push(plan('B', `녹지 확보안 · 쉼터 ${maxN - 1}곳`, best(maxN - 1), req, 'compare'));
    } else if (P == null || fmax[n] >= P) {
      const lay = best(n);
      plans.push(plan('A', `요청안 · 쉼터 ${n}곳`, lay, req, 'request'));
      plans[0].recommended = true;
      if (P == null) {
        headline = `쉼터 ${n}곳 배치 시 식재 최대 ${lay.planting_m2}㎡`;
        detail = '식재 최소 기준 없음. 쉼터를 놓고 남는 자리에 식재 최대 배치.';
      } else {
        headline = '요청 조건 모두 충족';
        detail = `쉼터 ${n}곳일 때 식재 최대 ${lay.planting_m2}㎡. 기준 ${P}㎡ 대비 여유 ${lay.planting_m2 - P}㎡.`;
      }
      const alt = n >= 1 ? n - 1 : (n + 1 <= maxN ? n + 1 : null);
      if (alt != null) plans.push(plan('B', `${alt < n ? '녹지 중심안' : '쉼터 추가안'} · 쉼터 ${alt}곳`, best(alt), req, 'compare'));
    } else {
      status = 'conflict';
      const layA = best(n), short = P - layA.planting_m2;
      plans.push(plan('A', `쉼터 유지안 · 쉼터 ${n}곳`, layA, req, 'keep_shelters'));
      let k = null; for (let i = 0; i < n; i++) if (fmax[i] >= P) k = i;
      if (k == null) {
        status = 'planting_impossible';
        // 쉼터 0곳 요청이면 A안이 곧 식재 최대안. 같은 배치를 두 번 내지 않음
        if (n === 0) plans[0] = plan('A', '식재 최대안 · 쉼터 0곳', best(0), req, 'max_planting');
        else plans.push(plan('B', '식재 최대안 · 쉼터 0곳', best(0), req, 'max_planting'));
        headline = `식재 ${P}㎡는 이 대상지에 배치 불가`;
        detail = `쉼터를 모두 빼도 식재 최대 ${fmax[0]}㎡. ${P - fmax[0]}㎡ 부족.`;
      } else {
        plans.push(plan('B', `식재 확보안 · 쉼터 ${k}곳`, best(k), req, 'keep_planting'));
        headline = `쉼터 ${n}곳과 식재 ${P}㎡는 동시 충족 불가`;
        detail = `쉼터 ${n}곳이면 식재 최대 ${layA.planting_m2}㎡ (${short}㎡ 부족). 식재 ${P}㎡를 지키면 쉼터 ${k}곳.`;
      }
    }
    for (const p of plans) { const m = shortfallMust(p, req); if (m.length) { p.requires_consent = true; p.consent_reason = m.join(' / '); } }
    if (status === 'conflict') {
      const [a, b] = plans;
      if (!a.requires_consent && b.requires_consent) a.recommended = true;
      else if (a.requires_consent && !b.requires_consent) b.recommended = true;
      else if (a.requires_consent && b.requires_consent) detail += ' 두 조건 모두 필수 → 어느 안이든 조건 변경 동의 후 적용.';
    }
    if (spread && n >= 2) detail += ' 쉼터는 산책로 양쪽에 나눠 배치.';
    return { status, headline, detail, request: req, plans, frontier: clone(front), spread: spreadInfo(Math.min(n, maxN), spread), site: { candidates: D.candidates, max_shelters: maxN } };
  }

  // ------------------------------------------------------------ 쉼터 이동 (edit.py)
  function cellMap(shelters, tiles) {
    const m = new Map();
    for (const t of tiles) for (const c of rectCells(t)) m.set(c, 'planting');
    for (const s of shelters) for (const c of rectCells(s)) m.set(c, 'shelter');
    return m;
  }
  function move(body) {
    const W = D.site.width, H = D.site.height, pw = D.site.planting.w, ph = D.site.planting.h;
    const L = body.layout, dx = body.dx | 0, dy = body.dy | 0;
    const shelters = L.shelters.map((s) => ({ ...s })), tiles = L.tiles.map((t) => ({ ...t }));
    const target = shelters.find((s) => s.id === body.target_id);
    if (!target) return { ok: false, reason: `${body.target_id} 쉼터 없음. 도면에서 쉼터 선택 필요.` };
    const nw = { x: target.x + dx, y: target.y + dy, w: target.w, h: target.h };
    const nc = rectCells(nw), ncs = new Set(nc);
    if (!inSite(nw)) return { ok: false, reason: '대상지 밖 → 이동 불가, 기존 안 유지.' };
    if (hits(nc, WALK)) return { ok: false, reason: '산책로 침범 → 이동 불가, 기존 안 유지.' };
    if (hits(nc, DOOR)) return { ok: false, reason: '출입구 막힘 → 이동 불가, 기존 안 유지.' };
    const others = shelters.filter((s) => s.id !== body.target_id);
    for (const o of others) if (hits(rectCells(o), ncs)) return { ok: false, reason: `${o.id} 쉼터와 겹침 → 이동 불가, 기존 안 유지.` };
    const extras = (L.extras || []).map((e) => ({ ...e }));
    for (const e of extras) if (hits(rectCells(e), ncs)) return { ok: false, reason: `${e.id} ${e.label || '시설'}와 겹침 → 이동 불가, 기존 안 유지.` };

    const before = cellMap(shelters, tiles);
    const removed = tiles.filter((t) => hits(rectCells(t), ncs));
    const kept = tiles.filter((t) => !removed.includes(t));
    const occupied = new Set([...FIXED, ...nc]);
    for (const o of others) rectCells(o).forEach((c) => occupied.add(c));
    for (const t of kept) rectCells(t).forEach((c) => occupied.add(c));
    for (const e of extras) rectCells(e).forEach((c) => occupied.add(c));
    const replaced = [];
    for (const r of removed) {
      let bestSpot = null;
      for (let x = 0; x <= W - pw; x++) {
        for (let y = 0; y <= H - ph; y++) {
          const cand = { x, y, w: pw, h: ph };
          if (hits(rectCells(cand), occupied)) continue;
          const k = [Math.abs(x - r.x) + Math.abs(y - r.y), y, x];
          if (!bestSpot || k[0] < bestSpot.k[0] || (k[0] === bestSpot.k[0] && (k[1] < bestSpot.k[1] || (k[1] === bestSpot.k[1] && k[2] < bestSpot.k[2])))) bestSpot = { k, cand };
        }
      }
      if (!bestSpot) continue;
      rectCells(bestSpot.cand).forEach((c) => occupied.add(c));
      replaced.push({ ...bestSpot.cand, id: r.id });
    }
    const newShelter = { ...target, x: nw.x, y: nw.y };
    const newShelters = shelters.map((s) => (s.id === body.target_id ? newShelter : s));
    const newTiles = [...kept, ...replaced].sort((a, b) => a.y - b.y || a.x - b.x);
    const after = cellMap(newShelters, newTiles);
    const changed = [...new Set([...before.keys(), ...after.keys()])]
      .filter((c) => before.get(c) !== after.get(c))
      .map((c) => c.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const layout = { site_id: L.site_id ?? null, shelters: newShelters, tiles: newTiles, ...metrics(newShelters, newTiles) };
    for (const k of ['kind', 'kind_label', 'extra_counts', 'built_m2']) if (k in L) layout[k] = L[k];
    if ('extras' in L) {
      layout.extras = extras;
      layout.trees_total = newTiles.length + extras.filter((e) => e.type === 'tree' || e.type === 'conifer').length;
    }
    const delta = layout.planting_m2 - L.planting_m2;
    const note = delta < 0 ? `겹친 식재 구역 ${removed.length - replaced.length}개 재배치 자리 없음 → 식재 ${-delta}㎡ 감소.`
      : removed.length ? `겹친 식재 구역 ${removed.length}개 근처로 재배치 → 식재 면적 유지.` : '겹치는 식재 구역 없음 → 식재 면적 유지.';
    return {
      ok: true, layout,
      moved: { id: body.target_id, from: { x: target.x, y: target.y }, to: { x: nw.x, y: nw.y } },
      removed_tiles: removed.map((t) => t.id), replaced_tiles: replaced.map((t) => t.id), kept_tiles: kept.length,
      changed_cells: changed.map(([x, y]) => ({ x, y })), planting_delta: delta, note,
    };
  }

  // ------------------------------------------------------------ 규칙 해석 (requirements.py)
  const NUM_WORDS = { 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 석: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20, 스물: 20 };
  const NUM = '(\\d+|하나|다섯|여섯|일곱|여덟|아홉|스무|스물|한|두|둘|세|셋|석|네|넷|열)';
  const SHELTER_KW = '(쉼터|그늘막|정자|퍼걸러|파고라|휴게\\s*공간|쉴\\s*곳|쉬는\\s*곳|벤치\\s*쉼터)';
  const UNIT = '\\s*(곳|개소|개|군데)';
  const AREA = /(\d+(?:\.\d+)?)\s*(㎡|m²|m2|제곱\s*미터|평방\s*미터)/g;
  const PYEONG = /(\d+(?:\.\d+)?)\s*평(?![가-힣]*방)/;
  const MUST = /(꼭|반드시|필수|무조건|없으면\s*안|있어야|절대)/;
  const VAGUE_GREEN = /(녹지|나무|식재|숲|꽃|정원|초록|잔디)[^.,!?]{0,10}(많이|넓게|넓혀|늘려|풍성|가득|더)/;
  const NUM_TAIL = '(?=\\s|[,.!?은는도만이가를을면고인요예쯤로와과랑씩뿐나]|$|정도|으로|밖에)';
  const SHELTER_SIZE = '(쉼터|그늘막|정자|퍼걸러|파고라)(?:(?!식재|녹지|나무|숲|꽃|정원|잔디|화단)[^.,!?]){0,12}?(크게|컸으면|크면|크기|넓게|넓었으면|넓으면|넉넉|널찍)';
  const VAGUE_SHELTER = /(쉼터|그늘막|정자|쉴\s*곳|쉬는\s*곳|벤치)[^.,!?]{0,10}(많이|늘려|더|추가)/;
  const OTHER_RULES = [
    ['그늘(?!\\s*(쉼터|막))|햇빛|햇볕|차양|그늘진', '그늘'],
    ['조명|가로등|밤에|야간|어두|CCTV|안전', '조명·안전'],
    ['배수|물웅덩이|물이\\s*고|청소|잡초|모기', '배수·관리'],
    ['유지\\s*관리|겨울|제설|낙엽|관리\\s*(가|하기|비|주기)', '유지관리'],
    ['놀이|아이들|운동|체육|헬스|산책\\s*코스', '놀이·운동'],
    ['높낮이|언덕|경사|단차|입체|레벨|수평', '높낮이·지형'],
    ['휠체어|유모차|턱\\s|턱이|계단|보행', '보행'],
    ['고령|어르신|노인|노약자|어린이|유아', '연령·접근성'],
    ['단풍|벚꽃|벚나무|계절|큰\\s*나무|키\\s*큰|창밖|조망|경관|꽃길', '수목·경관'],
    ['반려|강아지|애견|펫', '반려동물'],
    [SHELTER_SIZE, '기타'],
  ];
  const SITE_W = 16, SITE_H = 12;
  const LENGTH = /(\d+(?:\.\d+)?)\s*(m|미터|M)(?![²2])/g;
  const LINEAR_KW = /(주로|산책로|트랙|코스|직선|달리|조깅|러닝|길이)/;
  const LIMITS = { shelters: [0, 30], planting_m2: [0, 10000] };

  const toNum = (t) => (/^\d+$/.test(t) ? parseInt(t, 10) : NUM_WORDS[t]);
  const strip = (s) => s.replace(/^[ ,.!?\n]+|[ ,.!?\n]+$/g, '');
  function clauses(text) {
    const b = [0];
    for (const m of text.matchAll(/[.,!?\n;]|(?<=[고며])\s/g)) b.push(m.index + m[0].length);
    b.push(text.length);
    const out = [];
    for (let i = 0; i + 1 < b.length; i++) if (text.slice(b[i], b[i + 1]).trim()) out.push([b[i], b[i + 1]]);
    return out;
  }
  function clauseAt(text, pos) {
    for (const [a, b] of clauses(text)) if (a <= pos && pos < b) return strip(text.slice(a, b));
    return text.trim();
  }
  const priority = (c) => (MUST.test(c) ? '필수' : '선호');
  function shelterMentions(text) {
    const found = new Map();
    const pats = [
      SHELTER_KW + '[^.,!?\\d]{0,10}?' + NUM + UNIT,
      NUM + UNIT + '\\s*(의\\s*)?[^.,!?\\d]{0,6}?' + SHELTER_KW,
      SHELTER_KW + '\\s*(를|을|은|는|도|가|이)?\\s*(하나|둘|셋|넷)' + NUM_TAIL,
    ];
    for (const p of pats) {
      for (const m of text.matchAll(new RegExp(p, 'g'))) {
        const tok = m.slice(1).filter(Boolean).find((g) => g in NUM_WORDS || /^\d+$/.test(g));
        if (tok == null) continue;
        if (!found.has(m.index)) found.set(m.index, [toNum(tok), m.index]);
      }
    }
    return [...found.values()];
  }
  const E = (value, prio, evidence) => ({ value, priority: prio, evidence });

  function extractWithRules(text, prev) {
    let shelters = prev ? { ...prev.shelters } : E(null, '미정', '');
    let planting = prev ? { ...prev.planting_m2 } : E(null, '미정', '');
    const others = prev ? (prev.other_requests || []).map((o) => ({ text: o.text, category: o.category })) : [];
    let question = null;

    const mentions = shelterMentions(text);
    const values = [...new Set(mentions.map((m) => m[0]))].sort((a, b) => a - b);
    if (values.length === 1) {
      const [v, pos] = mentions[0]; const c = clauseAt(text, pos);
      shelters = E(v, priority(c), c);
    } else if (values.length > 1) {
      shelters = E(null, '미정', clauseAt(text, mentions[0][1]));
      question = `쉼터 수가 의견마다 달라요 (${values.map((v) => `${v}곳`).join(', ')}). 어느 쪽으로 계산할까요?`;
    } else if (VAGUE_SHELTER.test(text) && shelters.value == null) {
      shelters = E(null, '미정', clauseAt(text, text.search(VAGUE_SHELTER)));
    }

    const areas = [...text.matchAll(AREA)].map((m) => [Math.trunc(parseFloat(m[1])), m.index]);
    const areaVals = [...new Set(areas.map((a) => a[0]))].sort((a, b) => a - b);
    if (areaVals.length === 1) {
      const [v, pos] = areas[0]; const c = clauseAt(text, pos);
      planting = E(v, priority(c), c);
    } else if (areaVals.length > 1) {
      planting = E(null, '미정', clauseAt(text, areas[0][1]));
      question = question || `식재 면적이 의견마다 달라요 (${areaVals.map((v) => `${v}㎡`).join(', ')}). 어느 쪽으로 계산할까요?`;
    } else {
      const mp = text.match(PYEONG);
      if (mp) {
        planting = E(null, '미정', clauseAt(text, mp.index));
        question = question || `${mp[1]}평은 약 ${Math.round(parseFloat(mp[1]) * 3.3058)}㎡예요. 식재 기준을 몇 ㎡로 잡을까요?`;
      } else if (VAGUE_GREEN.test(text) && planting.value == null) {
        planting = E(null, '미정', clauseAt(text, text.search(VAGUE_GREEN)));
      }
    }

    const seen = new Set(others.map((o) => `${o.text}\u0000${o.category}`));
    for (const [pat, cat] of OTHER_RULES) {
      for (const m of text.matchAll(new RegExp(pat, 'g'))) {
        const c = clauseAt(text, m.index);
        if (/^[^가-힣]*$/.test(c) || seen.has(`${c}\u0000${cat}`)) continue;
        if ((c === shelters.evidence || c === planting.evidence) && cat === '그늘') continue;
        others.push({ text: c, category: cat });
        seen.add(`${c}\u0000${cat}`);
        break;
      }
    }
    return { shelters, planting_m2: planting, other_requests: others, question };
  }

  function clean(req, text, prev) {
    const p = prev || {};
    const corpus = [text, ...['shelters', 'planting_m2'].map((k) => (p[k] && p[k].evidence) || ''),
      ...(p.other_requests || []).map((o) => o.text || '')].join(' ');
    for (const name of ['shelters', 'planting_m2']) {
      let e = req[name];
      const [lo, hi] = LIMITS[name];
      if (e.value != null && !(e.value >= lo && e.value <= hi)) { e = req[name] = E(null, '미정', e.evidence); }
      if (e.evidence && !corpus.includes(e.evidence)) e.evidence = '';
      if (e.value == null) e.priority = '미정';
      else if (e.priority === '미정') e.priority = '선호';
    }
    req.other_requests = req.other_requests.filter((o) => o.text && corpus.includes(o.text));
    return req;
  }

  function followUp(req) {
    if (req.shelters.value == null) {
      return { field: 'shelters', text: req.question && req.question.includes('쉼터') ? req.question : '그늘 쉼터는 최소 몇 곳이 필요할까요?',
        options: [{ label: '1곳', value: 1 }, { label: '2곳', value: 2 }, { label: '필요 없어요', value: 0 }] };
    }
    if (req.planting_m2.value == null) {
      return { field: 'planting_m2',
        text: req.question && (req.question.includes('식재') || req.question.includes('㎡')) ? req.question
          : '식재 면적의 최소 기준이 있나요? 없으면 쉼터를 놓고 남는 자리에 최대로 배치해요.',
        options: [{ label: '120㎡ 이상', value: 120 }, { label: '136㎡ 이상', value: 136 }, { label: '최대한 넓게', value: null }] };
    }
    return null;
  }

  function siteNotices(text) {
    const out = [], diag = Math.hypot(SITE_W, SITE_H);
    for (const m of text.matchAll(LENGTH)) {
      if (parseFloat(m[1]) > diag && LINEAR_KW.test(clauseAt(text, m.index))) {
        out.push(`${m[1]}m 직선은 이 부지(가로 ${SITE_W}m, 대각선 약 ${Math.round(diag)}m)에 들어가지 않음. 기존 산책로를 유지하고 쉼터·식재 조건으로 계산함.`);
      }
    }
    if (new RegExp(SHELTER_SIZE).test(text)) out.push('쉼터 크기는 3m×3m(벤치 2개) 한 가지로 계산함. 더 큰 쉼터 요청은 시공 전 검토 항목으로 넘김.');
    return out;
  }

  function parse(body) {
    const text = String(body.text || '').trim().slice(0, 2000);
    const prev = body.previous || null;
    const req = clean(extractWithRules(text, prev), text, prev);
    return { requirements: req, source: 'rules', note: '웹 체험판: 규칙 해석', follow_up: followUp(req), notices: siteNotices(text) };
  }

  // ------------------------------------------------------------ 점검표 (review.py)
  function review(body) {
    const items = D.review.base.map((it) => ({ ...it, status: D.statuses[0], notes: [], judgement: '' }));
    const extra = [];
    for (const o of body.other_requests || []) {
      const [target, note] = D.review.extra[o.category] || D.review.extra['기타'];
      const line = `${note} — 원문: “${o.text || ''}”`;
      const hit = items.find((it) => it.title === target);
      if (hit) hit.notes.push(line);
      else {
        const i = note.indexOf(':');
        extra.push({ id: `extra${extra.length + 1}`, title: note.split(':')[0], docs: '요청 원문 · 관련 도면',
          check: i >= 0 ? note.slice(i + 1).trim() : note, owner: '담당 지정 필요', status: D.statuses[0],
          notes: [`원문: “${o.text || ''}”`], judgement: '' });
      }
    }
    return { items: [...items, ...extra], statuses: D.statuses };
  }

  // ---------------------------------------------------------------- 쉬운 설명·의견 정리 (aura/assist.py 규칙판과 같음)
  function facts(result) {
    return (result.plans || []).slice(0, 2).map((p) => {
      const L = p.layout;
      return {
        key: p.key, shelters: L.shelter_count, benches: L.bench_count, planting_m2: L.planting_m2,
        shortfalls: (p.diffs || []).filter((d) => d.diff < 0).map((d) => ({ item: d.item, short_by: Math.abs(d.diff), unit: d.unit })),
        must_change: p.consent_reason || '',
        left: (L.sides || {}).left, right: (L.sides || {}).right,
      };
    });
  }
  function explain(body) {
    const ps = facts(body.result || {});
    const plans = {};
    for (const p of ps) {
      const parts = [`그늘 쉼터 ${p.shelters}곳·벤치 ${p.benches}개, 나무·화단 ${p.planting_m2}㎡`];
      for (const s of p.shortfalls) parts.push(`${s.item === '쉼터' ? '쉼터' : '나무·화단'}가 요청보다 ${s.short_by}${s.unit} 적음`);
      if (!p.shortfalls.length) parts.push('요청 조건을 모두 지킴');
      if (p.shelters >= 2 && (p.left === 0 || p.right === 0)) parts.push('쉼터가 산책로 한쪽에 모임');
      if (p.must_change) parts.push('필수 조건이 바뀌어 주민 동의가 필요함');
      plans[p.key] = parts.join('. ');
    }
    let summary;
    if (ps.length === 2) {
      const [a, b] = ps;
      if (a.shelters !== b.shelters && a.planting_m2 !== b.planting_m2) {
        const [shade, green] = a.shelters > b.shelters ? [a, b] : [b, a];
        summary = `${shade.key}안은 그늘 쉼터를, ${green.key}안은 나무·화단을 더 확보함. 둘 중 무엇을 우선할지 고르는 문제`;
      } else summary = `${a.key}안과 ${b.key}안의 차이는 도면과 수치로 비교`;
    } else summary = '요청 조건으로 계산한 배치안 1개';
    return { summary, plans, source: 'rules', note: '웹 체험판: 규칙 문장' };
  }
  const DIGEST_RULES = [['쉼터|그늘|햇빛|햇볕|앉|벤치|쉬', '그늘·쉼터'], ['나무|화단|식재|녹지|숲|꽃|초록|잔디', '나무·화단']]
    .concat(OTHER_RULES.filter(([, c]) => c !== '그늘' && c !== '기타'));
  function digest(body) {
    const items = [];
    (body.comments || []).slice(0, 200).forEach((c, i) => {
      const t = String(c.comment || '').split(/\s+/).filter(Boolean).join(' ').slice(0, 80);
      if (t) items.push({ id: i + 1, k: c.k || '', comment: t, pin: c.pin || null });
    });
    if (!items.length) return { themes: [], n: 0, source: 'rules', note: '' };
    const groups = new Map();
    for (const c of items) {
      const hit = DIGEST_RULES.find(([pat]) => new RegExp(pat).test(c.comment));
      const cat = hit ? hit[1] : '기타 의견';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(c);
    }
    const themes = [...groups.entries()].map(([title, cs]) => {
      const votes = {};
      for (const k of ['A', 'B', 'more', 'none']) { const n = cs.filter((c) => c.k === k).length; if (n) votes[k] = n; }
      return { title, count: cs.length, votes, pins: cs.filter((c) => c.pin).map((c) => c.pin), quotes: cs.slice(0, 3).map((c) => c.comment), ids: cs.map((c) => c.id) };
    });
    themes.sort((x, y) => y.count - x.count);
    return { themes, n: items.length, source: 'rules', note: '웹 체험판: 규칙 분류' };
  }

  function handle(path, body) {
    const p = path.replace(/^\/+/, '');
    if (p === 'api/status') return { llm: { model: null, disabled_reason: '웹 체험판: 규칙 해석' }, site: D.site, statuses: D.statuses, catalog: D.catalog, static: true };
    if (p === 'api/parse') return parse(body);
    if (p === 'api/solve') return compare(body);
    if (p === 'api/edit/move') return move(body);
    if (p === 'api/review') return review(body);
    if (p === 'api/explain') return explain(body);
    if (p === 'api/digest') return digest(body);
    if (p === 'api/layout/check') {
      const SB = typeof module !== 'undefined' && module.exports ? require('./sandbox.js') : root.AuraSandbox;
      return SB.check(D.site, D.frontier, body, D.catalog);
    }
    throw new Error(`${path} 없음`);
  }

  const api = { init, handle, ready: () => !!D };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AuraLocal = api;
})(typeof window !== 'undefined' ? window : globalThis);
