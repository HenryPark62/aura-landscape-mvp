/* 같은공간 · 2D 도면 그리기 (SVG). 단위 m, 도면 y는 위쪽이 +
 * mode: 'design' 원 설계 | 'revised' 수정 도면 (변경 표시) | 'asbuilt' 준공 (최종 위치만)
 */
(function (root) {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const FILL = { boundary: 'none', building: '#E7E6E1', paving: '#EEF0EC', planting: '#E3F2DC', shrubmass: '#BFE0B4', facility: '#F3E7D3' };
  const STROKE = { boundary: '#2F3A33', building: '#8E918B', paving: '#C2C8C0', planting: '#8CC47F', shrubmass: '#5EA457', facility: '#B08A55' };

  function planSvg(m, opts = {}) {
    const mode = opts.mode || 'revised';
    const conf = opts.conflicts || [];
    const sel = opts.selected || null;
    const [x0, y0, x1, y1] = m.ext;
    const pad = Math.max(2, (x1 - x0) * 0.04);
    const W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2 + 3;
    const X = (x) => x - x0 + pad, Y = (y) => y1 - y + pad;   // y 뒤집기
    const pts = (ps) => ps.map(([x, y]) => `${X(x).toFixed(2)},${Y(y).toFixed(2)}`).join(' ');
    const sw = Math.max(W, H) / 900;  // 선 굵기 기준 (화면 900px 기준 1px)
    let s = `<svg class="cadplot" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(opts.title || '조경 도면')}">`;
    s += `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`;
    const order = ['planting', 'paving', 'shrubmass', 'building', 'facility', 'boundary'];
    for (const cls of order) {
      for (const a of m.areas.filter((q) => q.cls === cls)) {
        const tan = /탄성/.test(a.layer);
        s += `<polygon points="${pts(a.pts)}" fill="${tan ? '#F4DCCD' : FILL[cls]}" stroke="${tan ? '#D9A88C' : STROKE[cls]}" stroke-width="${(cls === 'boundary' ? 2.2 : 1) * sw}"${cls === 'boundary' ? ` stroke-dasharray="${8 * sw} ${3 * sw} ${2 * sw} ${3 * sw}"` : ''}/>`;
      }
    }
    for (const l of m.lines) s += `<polyline points="${pts(l.pts)}${l.closed ? ' ' + pts([l.pts[0]]) : ''}" fill="none" stroke="#B9BDB7" stroke-width="${0.8 * sw}"/>`;
    const objs = m.objects;
    // 원래 자리 (수정 도면)
    if (mode === 'revised') {
      for (const o of objs) {
        if (!(o.moved || o.deleted)) continue;
        const rr = o.r || Math.max(o.w, o.d) / 2;
        s += `<circle cx="${X(o.x0)}" cy="${Y(o.y0)}" r="${rr}" fill="none" stroke="#9AA19B" stroke-width="${1 * sw}" stroke-dasharray="${3 * sw} ${2 * sw}"/>`;
        if (o.moved && !o.deleted) s += `<line x1="${X(o.x0)}" y1="${Y(o.y0)}" x2="${X(o.x)}" y2="${Y(o.y)}" stroke="#C14828" stroke-width="${1.4 * sw}" marker-end="url(#arr)"/>`;
      }
    }
    for (const o of objs) {
      if (o.deleted && mode !== 'design') continue;
      const x = mode === 'design' ? o.x0 : o.x, y = mode === 'design' ? o.y0 : o.y;
      if (mode === 'design' && o.origin === 'field') continue;
      const hot = conf.some((c) => c.a === o.id || c.b === o.id);
      const ring = hot ? ` stroke="#C14828" stroke-width="${2 * sw}"` : '';
      if (o.cat === 'tree') {
        s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${o.r}" fill="${o.evergreen ? '#7FB98A' : '#A9DCA4'}" fill-opacity=".85"${ring || ` stroke="${o.evergreen ? '#3F7A4A' : '#62AE60'}" stroke-width="${0.8 * sw}"`}/>`;
        s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${0.12}" fill="#5B4632"/>`;
      } else if (o.cat === 'shrub') {
        s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${o.r}" fill="#7CBF72"${ring}/>`;
      } else if (o.cat === 'obstacle') {
        if (o.pts) s += `<polyline points="${pts(o.pts)}" fill="none" stroke="#B0306A" stroke-width="${2.4 * sw}" stroke-dasharray="${6 * sw} ${3 * sw}"/>`;
        else {
          s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${o.r}" fill="#FFFFFF" stroke="#B0306A" stroke-width="${1.6 * sw}"/>`;
          s += `<line x1="${X(x) - o.r * 0.7}" y1="${Y(y)}" x2="${X(x) + o.r * 0.7}" y2="${Y(y)}" stroke="#B0306A" stroke-width="${1 * sw}"/>`;
        }
      } else {
        const ox = { ...o, x, y };
        const cs = root.AuraCad.geom.corners(ox);
        // 구조물 묶음별 색: 놀이·운동 노랑, 수경 하늘, 정원 연두, 편의 회색, 그 밖 베이지
        const T = (root.AuraCad.TYPES[o.type] || {}), wet = ['fountain', 'waterwall', 'pond'].includes(o.type);
        const fill = wet ? '#CFE8F0' : T.grp === '놀이·운동' ? '#F6E3B4' : T.grp === '수경·정원' ? '#E3EBC9' : T.grp === '편의' ? '#E6E6E2' : '#F3E7D3';
        const st = hot ? ` style="stroke:#C14828;stroke-width:${2 * sw}"` : '';
        if (o.type === 'pond') s += `<ellipse cx="${X(x)}" cy="${Y(y)}" rx="${o.w / 2}" ry="${o.d / 2}" fill="${fill}" stroke="#5E9DB5" stroke-width="${1 * sw}"${st}/>`;
        else s += `<polygon points="${pts(cs)}" fill="${fill}" stroke="${wet ? '#5E9DB5' : '#9A6A3A'}" stroke-width="${1 * sw}"${st}/>`;
      }
      const tagOn = mode === 'revised' && o.rev && o.rev.length;
      if (tagOn) {
        const rr = (o.r || Math.max(o.w, o.d) / 2) + 0.5;
        s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${rr}" fill="none" stroke="#C14828" stroke-width="${1.6 * sw}"/>`;
        s += `<text x="${X(x) + rr * 0.8}" y="${Y(y) - rr * 0.8}" font-size="${1.0}" font-weight="700" fill="#C14828">${o.rev.map((n) => `R${n}`).join(',')}</text>`;
      }
      if (sel === o.id) {
        const rr = (o.r || Math.max(o.w, o.d) / 2) + 0.35;
        s += `<circle cx="${X(x)}" cy="${Y(y)}" r="${rr}" fill="none" stroke="#2E7D3A" stroke-width="${2.6 * sw}"/>`;
      }
      if (opts.labels !== false && (o.cat === 'facility' || o.cat === 'obstacle' || sel === o.id || hot)) {
        s += `<text x="${X(x)}" y="${Y(y) + (o.r || o.d / 2) + 0.9}" font-size="0.75" text-anchor="middle" fill="#3B463E">${esc(o.id)}</text>`;
      }
    }
    // 충돌 표시
    for (const c of conf) {
      const o = objs.find((q) => q.id === c.a);
      if (!o || (mode === 'design')) continue;
      s += `<circle cx="${X(o.x)}" cy="${Y(o.y)}" r="${(o.r || Math.max(o.w, o.d) / 2) + 0.9}" fill="none" stroke="#C14828" stroke-width="${1.2 * sw}" stroke-dasharray="${2 * sw} ${2 * sw}"/>`;
    }
    for (const t of m.texts) {
      if (t.y < y0 - 0.1) continue;   // 도면 밖 표제는 생략
      s += `<text x="${X(t.x)}" y="${Y(t.y)}" font-size="${Math.max(0.6, Math.min(t.h, 1.2))}" fill="#5B6660">${esc(t.s)}</text>`;
    }
    // 축척 막대·방위
    const bx = pad, by = H - 1.2, bar = (x1 - x0) > 60 ? 20 : 10;
    s += `<g font-size="0.8" fill="#3B463E"><rect x="${bx}" y="${by - 0.35}" width="${bar / 2}" height="0.35" fill="#3B463E"/><rect x="${bx + bar / 2}" y="${by - 0.35}" width="${bar / 2}" height="0.35" fill="#fff" stroke="#3B463E" stroke-width="${0.6 * sw}"/>`;
    s += `<text x="${bx}" y="${by + 0.9}">0</text><text x="${bx + bar / 2}" y="${by + 0.9}" text-anchor="middle">${bar / 2}</text><text x="${bx + bar}" y="${by + 0.9}" text-anchor="middle">${bar}m</text></g>`;
    const nx = W - pad, ny = pad + 0.5;
    s += `<g fill="#3B463E"><path d="M${nx} ${ny} l0.6 1.8 l-0.6 -0.5 l-0.6 0.5z"/><text x="${nx}" y="${ny + 2.9}" font-size="0.9" text-anchor="middle">N</text></g>`;
    s += `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#C14828"/></marker></defs>`;
    return s + '</svg>';
  }

  // 화면 좌표 → 도면 좌표 (SVG 클릭용)
  function svgToPlan(m, svg, clientX, clientY) {
    const [x0, , x1, y1] = m.ext, pad = Math.max(2, (x1 - x0) * 0.04);
    const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x + x0 - pad, y: y1 + pad - p.y };
  }

  root.AuraPlot = { planSvg, svgToPlan };
})(typeof self !== 'undefined' ? self : this);
