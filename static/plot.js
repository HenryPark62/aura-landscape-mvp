/* 도면과 그래프. 좌표는 모두 서버 계산값을 그대로 그린다. */
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const GEO = { C: 24, mx: 10, mt: 30, mb: 30 };

  function planSVG(layout, site, opts = {}) {
    const { C, mx, mt, mb } = GEO;
    const W = site.width, H = site.height;
    const vw = W * C + mx * 2, vh = H * C + mt + mb;
    const X = (x) => mx + x * C, Y = (y) => mt + y * C;
    const sel = opts.selectedId, changed = opts.changed || [];
    let s = `<svg class="plot${opts.pinnable ? ' pinnable' : ''}" viewBox="0 0 ${vw} ${vh}" role="img" aria-label="${esc(opts.label || '배치도')}">`;
    s += `<rect x="${X(0)}" y="${Y(0)}" width="${W * C}" height="${H * C}" style="fill:var(--plot-bg);stroke:var(--ink)" stroke-width="2"/>`;
    for (let x = 1; x < W; x++) s += `<line x1="${X(x)}" y1="${Y(0)}" x2="${X(x)}" y2="${Y(H)}" style="stroke:var(--plot-grid)"/>`;
    for (let y = 1; y < H; y++) s += `<line x1="${X(0)}" y1="${Y(y)}" x2="${X(W)}" y2="${Y(y)}" style="stroke:var(--plot-grid)"/>`;
    for (const w of site.walkways || []) {
      s += `<rect x="${X(w.x)}" y="${Y(w.y)}" width="${w.w * C}" height="${w.h * C}" style="fill:var(--walk)"/>`;
      const cx = X(w.x + w.w / 2);
      s += `<line x1="${cx}" y1="${Y(w.y) + 6}" x2="${cx}" y2="${Y(w.y + w.h) - 6}" style="stroke:var(--walk-line)" stroke-dasharray="6 6" stroke-width="2"/>`;
    }
    for (const e of site.entrances || []) {
      const cx = X(e.x + e.w / 2), top = e.y === 0;
      const yy = top ? Y(0) : Y(H);
      const tip = top ? yy + 2 : yy - 2, base = top ? yy - 12 : yy + 12;
      s += `<path d="M${cx - 9} ${base} L${cx + 9} ${base} L${cx} ${tip} Z" style="fill:var(--sun)"/>`;
      s += `<text x="${cx + 14}" y="${top ? yy - 10 : yy + 20}" font-size="12" style="fill:var(--muted)">${esc(e.label || '출입구')}</text>`;
    }
    for (const t of layout.tiles) {
      const x = X(t.x), y = Y(t.y), w = t.w * C, h = t.h * C;
      s += `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="3" style="fill:var(--tile);stroke:var(--tile-line)" stroke-width="1.6"/>`;
      s += `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${C * 0.5}" style="fill:var(--tree)" opacity=".9"/>`;
    }
    for (const sh of layout.shelters) {
      const x = X(sh.x), y = Y(sh.y), w = sh.w * C, h = sh.h * C, on = sh.id === sel;
      const attrs = opts.interactive ? `data-shelter="${esc(sh.id)}" tabindex="0" role="button" aria-label="${esc(sh.id)} 쉼터 고르기" style="cursor:pointer"` : '';
      s += `<g ${attrs}>`;
      if (on) s += `<rect x="${x - 3}" y="${y - 3}" width="${w + 6}" height="${h + 6}" rx="7" style="fill:none;stroke:var(--accent)" stroke-width="6"/>`;
      s += `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="4" style="fill:var(--shelter);stroke:${on ? 'var(--ink-bg)' : 'var(--shelter-line)'}" stroke-width="${on ? 3.5 : 2}"/>`;
      s += `<rect x="${x + 8}" y="${y + 8}" width="${w - 16}" height="${h - 16}" rx="3" fill="none" style="stroke:var(--shelter-line)" stroke-dasharray="4 4" opacity=".6"/>`;
      s += `<rect x="${x + C * 0.6}" y="${y + C * 0.45}" width="${w - C * 1.2}" height="${C * 0.32}" rx="2" style="fill:var(--bench)"/>`;
      s += `<rect x="${x + C * 0.6}" y="${y + h - C * 0.77}" width="${w - C * 1.2}" height="${C * 0.32}" rx="2" style="fill:var(--bench)"/>`;
      s += `<text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle" font-size="13" font-weight="700" style="fill:var(--ink)">${esc(sh.id)}</text>`;
      s += `</g>`;
    }
    // 직접 배치 시설
    const SHORT = { community: '커뮤니티', office: '관리동', guard: '경비실', kiosk: '카페', annex: '별채', shed: '창고', play: '놀이터', fitness: '운동', fountain: '분수', deck: '데크' };
    for (const e of layout.extras || []) {
      const x = X(e.x), y = Y(e.y), w = e.w * C, h = e.h * C, cx = x + w / 2, cy = y + h / 2;
      if (e.cat === 'building') {
        s += `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="2" style="fill:#E4E0D6;stroke:#6F6A60" stroke-width="2"/>`;
        s += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" style="fill:var(--ink)">${esc(SHORT[e.type] || e.label)}</text>`;
      } else if (e.cat === 'structure') {
        s += `<rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="3" style="fill:#F3EAD6;stroke:#9A8A6A" stroke-width="1.6" stroke-dasharray="${e.type === 'deck' ? '0' : '3 2'}"/>`;
        s += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="10" font-weight="600" style="fill:var(--ink)">${esc(SHORT[e.type] || e.label)}</text>`;
      } else if (e.type === 'conifer') {
        s += `<path d="M${cx} ${y + 3} L${x + w - 3} ${y + h - 3} L${x + 3} ${y + h - 3} Z" style="fill:#5A9C63"/>`;
      } else if (e.cat === 'tree') {
        s += `<circle cx="${cx}" cy="${cy}" r="${e.type === 'shrub' ? C * 0.28 : C * 0.42}" style="fill:${e.type === 'shrub' ? '#7CBF72' : 'var(--tree)'};stroke:var(--tile-line)" stroke-width="1"/>`;
      } else {
        s += `<path d="M${cx} ${y + 3} L${x + w - 3} ${cy} L${cx} ${y + h - 3} L${x + 3} ${cy} Z" style="fill:${e.type === 'lamp' ? '#F2D27A' : '#D0A060'};stroke:#7A5A2B" stroke-width="1"/>`;
      }
    }
    for (const c of changed) {
      s += `<rect x="${X(c.x) + 1.5}" y="${Y(c.y) + 1.5}" width="${C - 3}" height="${C - 3}" fill="none" style="stroke:var(--changed)" stroke-width="2.5"/>`;
    }
    // 주민 위치 의견: 번호 표시. mine은 굵은 테두리
    for (const p of opts.pins || []) {
      const cx = X(p.x), cy = Y(p.y), r = p.mine ? 11 : 9.5;
      s += `<g class="pin" aria-label="위치 의견 ${esc(p.n || '')}">`;
      s += `<path d="M${cx} ${cy} l-6 -10 a${r} ${r} 0 1 1 12 0 Z" style="fill:${p.mine ? 'var(--accent)' : 'var(--ink-bg)'};stroke:${p.mine ? 'var(--ink-bg)' : '#fff'}" stroke-width="${p.mine ? 2.5 : 1.5}" transform="translate(0 -4)"/>`;
      s += `<text x="${cx}" y="${cy - 17}" text-anchor="middle" font-size="11" font-weight="700" style="fill:${p.mine ? 'var(--on-accent)' : '#fff'}">${esc(p.n || '•')}</text>`;
      s += `</g>`;
    }
    s += `<text x="${X(0)}" y="${vh - 8}" font-size="12" style="fill:var(--muted)">${W}m × ${H}m · 격자 1m</text>`;
    // 축척 막대(0·2·4m)와 방위표: 조경 도면 표기
    const sx = X(W) - 4 * C, sy = vh - 14;
    s += `<g class="scalebar" style="fill:var(--ink);stroke:var(--ink)">`;
    s += `<rect x="${sx}" y="${sy}" width="${2 * C}" height="4" stroke-width="1"/><rect x="${sx + 2 * C}" y="${sy}" width="${2 * C}" height="4" style="fill:#fff" stroke-width="1"/>`;
    for (const [i, t] of [[0, '0'], [2, '2'], [4, '4m']]) s += `<text x="${sx + i * C}" y="${sy - 3}" text-anchor="${i === 4 ? 'end' : 'middle'}" font-size="10" stroke="none" style="fill:var(--muted)">${t}</text>`;
    s += `</g>`;
    const nx = X(W) - 8, ny = 6;
    s += `<g class="north" aria-hidden="true"><path d="M${nx} ${ny} L${nx + 6} ${ny + 16} L${nx} ${ny + 12} L${nx - 6} ${ny + 16} Z" style="fill:var(--ink)"/>`;
    s += `<text x="${nx - 12}" y="${ny + 14}" text-anchor="end" font-size="11" font-weight="700" style="fill:var(--ink)">N</text></g>`;
    s += `</svg>`;
    return s;
  }

  // 화면을 누른 위치 → 부지 좌표(m). 부지 밖이면 null
  function toSite(svg, clientX, clientY, site) {
    const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
    const m = svg.getScreenCTM(); if (!m) return null;
    const q = pt.matrixTransform(m.inverse());
    const x = (q.x - GEO.mx) / GEO.C, y = (q.y - GEO.mt) / GEO.C;
    if (x < 0 || y < 0 || x > site.width || y > site.height) return null;
    return { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 };
  }

  // 위치를 말로: 쉼터 / 산책로 / 출입구 근처 / 식재 구역 / 빈 곳 + 산책로 기준 방향
  function describeSpot(layout, site, x, y) {
    const inR = (r, pad = 0) => x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
    const sh = (layout.shelters || []).find((r) => inR(r));
    if (sh) return `${sh.id} 쉼터`;
    const e = (site.entrances || []).find((r) => inR(r, 1.5));
    if (e) return `${e.label || '출입구'} 근처`;
    if ((site.walkways || []).some((w) => inR(w))) return '산책로';
    const w0 = (site.walkways || [])[0];
    const side = w0 ? (x < w0.x ? '산책로 왼쪽 ' : x > w0.x + w0.w ? '산책로 오른쪽 ' : '') : '';
    const near = (layout.shelters || []).find((r) => inR(r, 1.5));
    if (near) return `${near.id} 쉼터 옆`;
    return side + ((layout.tiles || []).some((r) => inR(r)) ? '식재 구역' : '빈 곳');
  }

  const fmaxAt = (frontier, n) => (frontier.find((f) => f.shelters === n) || frontier[0]).planting_m2;

  function frontierSVG(allFrontier, req, plans) {
    const w = 560, h = 230, ml = 46, mr = 30, mt = 28, mb = 40;
    const maxAll = Math.max(...allFrontier.map((f) => f.shelters));
    const want = Math.max(3, ((req && req.shelters && req.shelters.value) || 0) + 1, ...(plans || []).map((p) => p.layout.shelter_count + 1));
    const frontier = allFrontier.filter((f) => f.shelters <= Math.min(maxAll, want));
    const ns = frontier.map((f) => f.shelters);
    const vals = frontier.map((f) => f.planting_m2);
    const P = req && req.planting_m2 && req.planting_m2.value;
    const n = req && req.shelters && req.shelters.value;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (P != null) { lo = Math.min(lo, P); hi = Math.max(hi, P); }
    lo = Math.floor((lo - 4) / 4) * 4; hi = Math.ceil((hi + 4) / 4) * 4;
    const maxN = Math.max(...ns);
    const X = (k) => ml + (k / maxN) * (w - ml - mr);
    const Y = (v) => mt + (1 - (v - lo) / (hi - lo)) * (h - mt - mb);
    let s = `<svg class="plot" viewBox="0 0 ${w} ${h}" role="img" aria-label="쉼터 수에 따른 최대 식재 면적">`;
    const step = (hi - lo) > 40 ? 16 : 8;
    for (let v = lo; v <= hi; v += step) {
      s += `<line x1="${ml}" y1="${Y(v)}" x2="${w - mr}" y2="${Y(v)}" style="stroke:var(--plot-grid)"/>`;
      s += `<text x="${ml - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" style="fill:var(--muted)">${v}</text>`;
    }
    s += `<line x1="${ml}" y1="${h - mb}" x2="${w - mr}" y2="${h - mb}" style="stroke:var(--hair-strong)"/>`;
    s += `<path d="${frontier.map((f, i) => `${i ? 'L' : 'M'}${X(f.shelters)} ${Y(f.planting_m2)}`).join(' ')}" fill="none" style="stroke:var(--hair-strong)" stroke-width="1.5"/>`;
    const planAt = {};
    for (const p of plans || []) planAt[p.layout.shelter_count] = (planAt[p.layout.shelter_count] || '') + p.key;
    for (const f of frontier) {
      const x = X(f.shelters), y = Y(f.planting_m2), mark = planAt[f.shelters];
      s += `<circle cx="${x}" cy="${y}" r="${mark ? 7 : 5}" style="fill:${mark ? 'var(--accent)' : 'var(--tile-line)'}"/>`;
      s += `<text x="${x}" y="${h - mb + 18}" text-anchor="middle" font-size="12" style="fill:var(--muted)">${f.shelters}곳</text>`;
      // 값 라벨은 점 아래, 요청 라벨은 점 위에 두어 겹치지 않게
      s +=`<text x="${x + 9}" y="${y + 18}" font-size="12" font-weight="700" style="fill:var(--accent-text)">${f.planting_m2}${mark ? ' · ' + mark + '안' : ''}</text>`;
    }
    if (P != null && n != null && n <= maxN) {
      const x = X(n), y = Y(P), yA = Y(fmaxAt(frontier, n));
      s += `<line x1="${x}" y1="${y}" x2="${x}" y2="${yA}" style="stroke:var(--warn)" stroke-dasharray="4 4" stroke-width="1.5"/>`;
      s += `<circle cx="${x}" cy="${y}" r="7" style="fill:var(--surface);stroke:var(--warn)" stroke-width="2.5"/>`;
      s += `<text x="${x}" y="${Math.min(y, yA) - 12}" text-anchor="middle" font-size="12" font-weight="700" style="fill:var(--warn)">요청 ${P}㎡</text>`;
    }
    s += `<text x="${w - mr}" y="${h - 4}" text-anchor="end" font-size="11" style="fill:var(--muted)">쉼터 수 → (세로: 최대 식재 ㎡)</text>`;
    s += `</svg>`;
    return s;
  }

  window.AuraPlot = { planSVG, frontierSVG, esc, toSite, describeSpot };
})();
