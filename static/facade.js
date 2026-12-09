// 아파트 외벽 그림 (캔버스로 그려 벽 판에 붙임). 한 장 = 한 층(3m) × 정해진 폭, 가로·세로로 되풀이
//  frontU/frontB: 앞면(거실 쪽) 한 세대 폭. 거실 큰 창 + 방 창 + 난간 + 실외기실 루버 + 갈색 세로 띠. 옆 세대는 거울상(MirroredRepeat)
//  backU/backB:  뒷면(복도·주방 쪽) 6.5m. 작은 창 + 회색 세로 띠
//  coreU/coreB:  계단실 앞면. 가운데 계단창 + 갈색 띠
//  sideU/sideB:  끝벽·꺾인 옆벽 (창 없음)
//  ground:       1층. 화강석 기둥 사이 어두운 필로티·출입구
//  shop:         1층 상가 (앵커 buildings의 shops: true인 동의 앞면). 진열창 + 간판 띠 (글자 없음)
// U = 위층(미색 도장), B = 아래 4개 층(회색 화강석). 색은 밝기·거칠기·금속성 두 장으로 그려 유리만 하늘을 비춤
// 창마다 커튼·밝기가 달라 보이게 셰이더에서 칸 번호로 난수를 뽑음 (같은 그림이 되풀이되어 보이지 않게)
// style 'old' (1990년 전후 준공 단지): 베이지 도장 전체(화강석·필로티 없음), 은색 알루미늄 섀시 + 녹색 반사 유리, 콘크리트 난간벽,
//   빗물 얼룩, 1층 방범창. 실외기·교체된 흰 섀시는 그림에 넣어 두고 셰이더가 층·세대마다 결정론 난수로 보이거나 숨김
//   (둘째 장 R 채널: 1.0 = 섀시 틀, 0.4~0.8 = 실외기 자리 1~5번)
import * as THREE from 'three';

const WALL = '#e6e4dd', WALL2 = '#d3d1ca', BROWN = '#6b4a41', FRAME = '#f3f3ef', GRAN = ['#85878a', '#787a7e', '#939597'], BACKB = '#70737a';
const ROUGH = 'rgb(0,217,0)', GLASS = 'rgb(0,26,105)';   // G = 거칠기, B = 금속성
// 구축 (1990년 전후): 베이지 도장, 은색 알루미늄 섀시, 녹색 반사 유리, 실외기
const OLD = { wall: '#d3cdc0', slab: '#c6bdab', frame: '#b3b6b4', glass: ['#3d5851', '#7f9c92'], ac: '#e8e7df', pipe: '#8c877c', accent: '#b8714a', grille: '#3b3d3f' };
const FRAMECODE = 'rgb(255,190,0)';   // R = 1: 섀시 틀 (셰이더가 일부를 흰 섀시로 바꿈)
const acCode = (slot) => `rgb(${Math.round((0.3 + 0.1 * slot) * 255)},200,0)`;

function sheet(wm, wpx, draw) {
  const mk = () => { const c = document.createElement('canvas'); c.width = wpx; c.height = 256; return c; };
  const cc = mk(), oc = mk(), g = cc.getContext('2d'), o = oc.getContext('2d'), sx = wpx / wm, sy = 256 / 3;
  o.fillStyle = ROUGH; o.fillRect(0, 0, wpx, 256);
  // 치수는 m, y는 층 바닥에서 위로
  const R = (ctx, x, y, w, h) => ctx.fillRect(x * sx, (3 - y - h) * sy, w * sx, h * sy);
  const api = {
    g, o, sx, sy, wm,
    fill(color, x = 0, y = 0, w = wm, h = 3) { g.fillStyle = color; R(g, x, y, w, h); },
    shade(alpha, x, y, w, h) { g.fillStyle = `rgba(0,0,0,${alpha})`; R(g, x, y, w, h); },
    light(alpha, x, y, w, h) { g.fillStyle = `rgba(255,255,255,${alpha})`; R(g, x, y, w, h); },
    speckle(n, amp, seed = 1) { let s = seed * 9301 + 49297; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; for (let i = 0; i < n; i++) { const v = rnd() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${rnd() * amp})`; g.fillRect(rnd() * wpx, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2); } },
    granite(seed) {   // 화강석 판: 0.6m × 1.0m 판을 세 가지 회색으로, 줄눈과 잔 무늬
      let s = seed * 7919 + 13; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
      const pw = wm / Math.max(1, Math.round(wm / 0.82));
      for (let r = 0; r < 3; r++) for (let x = 0; x < wm - 1e-6; x += pw) { g.fillStyle = GRAN[rnd() < 0.55 ? 0 : rnd() < 0.5 ? 1 : 2]; R(g, x, r, pw, 1); }
      api.speckle(wpx * 9, 0.07, seed + 5);
      g.fillStyle = 'rgba(40,42,46,.5)'; for (let r = 0; r < 3; r++) R(g, 0, r, wm, 0.012); for (let x = 0; x < wm - 1e-6; x += pw) R(g, x, 0, 0.012, 3);
    },
    paint(color, seed) { api.fill(color); api.speckle(wpx * 3, 0.03, seed); api.shade(0.16, 0, 0, wm, 0.02); api.shade(0.05, 0, 1.5, wm, 0.012); },   // 도장 벽: 층 줄눈
    // 창: 흰 틀 + 유리(위가 어둡고 아래가 밝음) + 세로 살. rail: 난간 높이(m), sill: 창대
    win(x, y, w, h, panes = 2, rail = 0) {
      api.shade(0.22, x - 0.07, y - 0.06, w + 0.14, h + 0.13);                      // 벽에서 들어간 그늘
      g.fillStyle = FRAME; R(g, x - 0.05, y - 0.05, w + 0.1, h + 0.1);
      const pw = (w - 0.05 * (panes - 1)) / panes;
      for (let k = 0; k < panes; k++) {
        const px = x + k * (pw + 0.05), gr = g.createLinearGradient(0, (3 - y - h) * sy, 0, (3 - y) * sy); gr.addColorStop(0, '#3a5568'); gr.addColorStop(1, '#6e90a3');
        g.fillStyle = gr; R(g, px, y, pw, h); o.fillStyle = GLASS; R(o, px, y, pw, h);
        g.fillStyle = 'rgba(0,0,0,.28)'; R(g, px, y + h - 0.07, pw, 0.07); R(g, px, y, 0.035, h);   // 틀 그림자
      }
      if (rail) {   // 흰 난간: 손잡이 + 세로 살
        const ry = Math.max(y - 0.02, 0.05);
        for (const c of [g, o]) { c.fillStyle = c === g ? '#f6f6f3' : ROUGH; R(c, x - 0.05, ry + rail, w + 0.1, 0.05); R(c, x - 0.05, ry + 0.06, w + 0.1, 0.035); for (let bx = x; bx < x + w; bx += 0.115) R(c, bx, ry + 0.06, 0.028, rail - 0.06); }
        g.fillStyle = 'rgba(0,0,0,.12)'; R(g, x - 0.05, ry + rail - 0.03, w + 0.1, 0.03);
      }
      g.fillStyle = '#d9d8d2'; R(g, x - 0.09, y - 0.1, w + 0.18, 0.05);            // 창대
    },
    // 구축 창: 은색 알루미늄 틀 (R 채널 = 섀시 틀) + 녹색 반사 유리 + 가는 살. grille: 1층 방범창
    winOld(x, y, w, h, panes = 2, grille = false) {
      api.shade(0.2, x - 0.06, y - 0.06, w + 0.12, h + 0.12);
      g.fillStyle = OLD.frame; R(g, x - 0.05, y - 0.05, w + 0.1, h + 0.1); o.fillStyle = FRAMECODE; R(o, x - 0.05, y - 0.05, w + 0.1, h + 0.1);
      const pw = (w - 0.04 * (panes - 1)) / panes;
      for (let k = 0; k < panes; k++) {
        const px = x + k * (pw + 0.04), gr = g.createLinearGradient(0, (3 - y - h) * sy, 0, (3 - y) * sy); gr.addColorStop(0, OLD.glass[0]); gr.addColorStop(1, OLD.glass[1]);
        g.fillStyle = gr; R(g, px, y, pw, h); o.fillStyle = GLASS; R(o, px, y, pw, h);
        g.fillStyle = 'rgba(0,0,0,.25)'; R(g, px, y + h - 0.06, pw, 0.06); R(g, px, y, 0.03, h);
        g.fillStyle = 'rgba(255,255,255,.08)'; R(g, px + pw * 0.15, y + h * 0.1, pw * 0.12, h * 0.8);   // 유리 반사 줄
      }
      if (grille) { g.fillStyle = OLD.grille; o.fillStyle = ROUGH; for (let bx = x + 0.06; bx < x + w; bx += 0.12) { R(g, bx, y, 0.025, h); R(o, bx, y, 0.025, h); } for (const yy of [y + 0.05, y + h * 0.5, y + h - 0.08]) { R(g, x, yy, w, 0.03); R(o, x, yy, w, 0.03); } }
      g.fillStyle = '#cfc4ab'; R(g, x - 0.1, y - 0.11, w + 0.2, 0.06);                                     // 창대
      api.streak(x + 0.02, y - 0.1, 0.8, 0.09); api.streak(x + w - 0.12, y - 0.1, 0.6, 0.07);              // 창 모서리 아래 빗물 얼룩
    },
    streak(x, y, len, alpha) {   // 빗물 얼룩: 위에서 아래로 옅어지는 세로 줄
      const y1 = (3 - y) * sy, gr = g.createLinearGradient(0, y1, 0, y1 + len * sy); gr.addColorStop(0, `rgba(60,52,40,${alpha})`); gr.addColorStop(1, 'rgba(60,52,40,0)');
      g.fillStyle = gr; g.fillRect(x * sx, y1, 0.12 * sx, len * sy);
    },
    // 실외기 (자리 번호 slot): 흰 상자 + 팬 원 + 받침 + 그림자. 그림자까지 같은 자리 번호라 숨기면 함께 사라짐
    ac(x, y, w, h, slot) {
      o.fillStyle = acCode(slot); R(o, x - 0.04, y - 0.12, w + 0.12, h + 0.14);
      g.fillStyle = 'rgba(40,35,28,.22)'; R(g, x + 0.04, y - 0.12, w + 0.06, 0.1);                       // 아래 그림자
      g.fillStyle = OLD.ac; R(g, x, y, w, h); g.fillStyle = 'rgba(0,0,0,.14)'; R(g, x + w - 0.07, y, 0.07, h); R(g, x, y, w, 0.04);
      const cxp = (x + w * 0.38) * sx, cyp = (3 - y - h * 0.5) * sy, r = Math.min(w * 0.3, h * 0.4) * sx;
      g.fillStyle = '#7d7f80'; g.beginPath(); g.arc(cxp, cyp, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#5c5f61'; g.beginPath(); g.arc(cxp, cyp, r * 0.35, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(230,230,225,.6)'; g.lineWidth = 1; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(cxp - r, cyp + k * r * 0.35); g.lineTo(cxp + r, cyp + k * r * 0.35); g.stroke(); }
      g.fillStyle = '#6f6a60'; R(g, x + 0.05, y - 0.08, 0.04, 0.08); R(g, x + w - 0.1, y - 0.08, 0.04, 0.08);   // 받침대
    },
    // 글자: 칸 안에 가운데 맞춰 (폭을 넘으면 줄임)
    text(str, x, y, w, h, color, weight = 800) {
      const fs = h * sy * 0.78; g.font = `${weight} ${fs}px Pretendard, "Malgun Gothic", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = g.measureText(str).width, k = Math.min(1, (w * sx * 0.9) / Math.max(1, tw));
      g.save(); g.translate((x + w / 2) * sx, (3 - y - h / 2) * sy); g.scale(k, 1); g.fillStyle = color; g.fillText(str, 0, 0); g.restore();
    },
    tiles(color, tw = 0.3, th = 0.3, seed = 1) {   // 외벽 타일: 칸마다 밝기가 조금 다르고 줄눈
      let s0 = seed * 7919 + 3; const rnd = () => { s0 = (s0 * 9301 + 49297) % 233280; return s0 / 233280; };
      api.fill(color); for (let y = 0; y < 3; y += th) for (let x = 0; x < wm; x += tw) { const v = rnd(); g.fillStyle = `rgba(${v < 0.5 ? 0 : 255},${v < 0.5 ? 0 : 255},${v < 0.5 ? 0 : 255},${0.03 + rnd() * 0.04})`; R(g, x, y, tw, th); }
      g.fillStyle = 'rgba(70,60,50,.28)'; for (let y = 0; y < 3; y += th) R(g, 0, y, wm, 0.012); for (let x = 0; x < wm; x += tw) R(g, x, 0, 0.012, 3);
      api.speckle(wpx * 4, 0.04, seed + 2);
    },
    bricks(seed) {   // 적벽돌 (길이 0.21 × 높이 0.06 + 줄눈 0.01), 길이쌓기
      let s0 = seed * 7919 + 11; const rnd = () => { s0 = (s0 * 9301 + 49297) % 233280; return s0 / 233280; };
      api.fill('#b9b0a2');
      const bl = 0.22, bh = 0.07; let row = 0;
      for (let y = 0; y < 3; y += bh, row++) for (let x = -(row % 2) * bl / 2; x < wm; x += bl) {
        const t = rnd(), c = t < 0.45 ? [142, 72, 54] : t < 0.75 ? [126, 62, 48] : t < 0.92 ? [158, 88, 66] : [108, 66, 54], k = 0.9 + rnd() * 0.16;
        g.fillStyle = `rgb(${c[0] * k | 0},${c[1] * k | 0},${c[2] * k | 0})`; R(g, x + 0.006, y + 0.006, bl - 0.012, bh - 0.012);
      }
      api.speckle(wpx * 6, 0.05, seed + 3);
    },
    louver(x, y, w, h) { api.shade(0.2, x - 0.05, y - 0.05, w + 0.1, h + 0.1); g.fillStyle = '#aeb1b2'; R(g, x, y, w, h); g.fillStyle = 'rgba(0,0,0,.33)'; for (let yy = y + 0.03; yy < y + h; yy += 0.085) R(g, x, yy, w, 0.03); g.fillStyle = FRAME; R(g, x - 0.03, y, 0.03, h); R(g, x + w, y, 0.03, h); },
  };
  draw(api);
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.MirroredRepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  return { map: tex(cc, true), orm: tex(oc, false) };
}

const DRAW = {
  front(a, base) {   // 한 세대 13m: 실외기실 루버·갈색 띠 | 방 | 거실 | 방
    if (base) a.granite(3); else { a.paint(WALL, 3); a.fill(WALL2, 9.55, 0, 3.45, 3); a.shade(0.16, 9.55, 0, 3.45, 0.02); }
    a.fill(BROWN, 1.42, 0, 0.3, 3); a.shade(0.2, 1.42, 0, 0.3, 0.02);
    a.louver(0.38, 0.7, 0.95, 1.8); a.win(2.15, 0.8, 2.35, 1.6, 2, 0.95); a.win(5.25, 0.25, 3.75, 2.2, 4, 1.05); a.win(9.95, 0.8, 2.35, 1.6, 2, 0.95);
    a.fill(base ? '#5d5f63' : '#c9c7c0', 12.82, 0, 0.18, 3);                       // 세대 경계 (홈통)
  },
  back(a, base) {    // 6.5m: 주방 창 + 욕실 창, 창 줄은 회색 세로 띠
    if (base) { a.fill(BACKB); for (let y = 0.02; y < 3; y += 0.3) a.shade(0.2, 0, y, a.wm, 0.02); a.speckle(a.wm * 240, 0.03, 7); }
    else { a.paint('#dedcd6', 7); a.fill('#b7b9bb', 0.75, 0, 2.3, 3); a.shade(0.14, 0.75, 0, 2.3, 0.02); a.fill('#c8c9c9', 4.2, 0, 1.5, 3); }
    a.win(1.15, 1.0, 1.5, 1.3, 2); a.win(4.6, 1.3, 0.7, 0.95, 1);
  },
  core(a, base) {    // 계단실: 갈색 띠 + 계단창
    if (base) a.granite(11); else a.paint(WALL, 11);
    a.fill(BROWN, 0.6, 0, 1.9, 3); a.shade(0.18, 0.6, 0, 1.9, 0.02);
    a.win(3.4, 0.9, 1.7, 1.25, 2); a.win(6.3, 1.2, 0.8, 0.9, 1);
  },
  side(a, base) { if (base) a.granite(17); else { a.paint(WALL, 17); a.shade(0.07, 1.64, 0, 0.014, 3); a.shade(0.07, 0, 0, 0.014, 3); a.shade(0.05, 0, 0.02, a.wm, 0.03); } },
  shop(a) {          // 1층 상가 13m (두 칸): 화강석 기둥 사이 유리 진열창 + 위 간판 띠 (상호·글자 없음)
    a.granite(31);
    const band = [['#22305a', '#e8ecf3'], ['#f2f2ee', '#b3262d']];
    for (let k = 0; k < 2; k++) {
      const x0 = 0.35 + k * 6.5, w = 5.8;
      a.fill(band[k][0], x0, 2.35, w, 0.5); a.fill(band[k][1], x0 + 0.5, 2.48, w * 0.45, 0.24); a.shade(0.25, x0, 2.33, w, 0.03);   // 간판 띠 (색 칸만)
      a.win(x0 + 0.08, 0.12, w - 0.16, 2.05, 4);                                                                                     // 진열창
      a.fill('#2a2f33', x0 + w * 0.62, 0.12, 0.05, 2.05); a.fill('#3a3f43', x0 + w * 0.66, 0.12, 0.9, 2.05);                          // 출입문
      a.light(0.18, x0 + w * 0.66 + 0.1, 0.2, 0.7, 1.9);
    }
    a.fill('#606266', 0, 0, a.wm, 0.12);
  },
  ground(a) {        // 1층 6.5m: 화강석 기둥·보 사이 어두운 필로티
    a.granite(23);
    const gr = a.g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0f1113'); gr.addColorStop(1, '#2b2e31'); a.g.fillStyle = gr; a.g.fillRect(0.75 * a.sx, 0.45 * a.sy, 5.0 * a.sx, 2.55 * a.sy);
    a.shade(0.35, 0.75, 2.4, 5.0, 0.15);
    a.g.fillStyle = 'rgba(160,180,190,.16)'; for (const x of [1.1, 2.3, 3.5, 4.7]) a.g.fillRect(x * a.sx, 0.9 * a.sy, 0.9 * a.sx, 2.1 * a.sy);   // 안쪽 유리문 느낌
    a.fill('#606266', 0, 0, a.wm, 0.12);
  },
};
// 구축 형상 자리 (그림 한 장 기준 m): 발코니 창 [x, 폭, 살 수], 실외기 [x, 바닥에서 높이, 벽에서 거리, 보일 확률]
export const OLD_FRONT = { W: 13, balc: [[0.9, 2.8, 4], [4.6, 5.8, 6]], ac: [[2.3, 0.18, 0.62, 0.5], [6.1, 0.18, 0.62, 0.45], [8.9, 0.18, 0.62, 0.3], [11.85, 0.72, 0.3, 0.35]] };
export const OLD_BACK = { W: 6.5, ac: [[1.9, 0.5, 0.3, 0.38], [4.75, 0.95, 0.3, 0.3]] };
// 실외기 (형상): 앞면에 팬 그릴, 옆면 환기 살, 윗면 민판. 상자 면 순서 +x −x +y −y +z(앞) −z
export function acMaterials() {
  const cv = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const body = (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f1f0ea'); gr.addColorStop(1, '#d9d7cf'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3); };
  const front = cv(256, 192, (g, w, h) => {
    body(g, w, h);
    const cx = w * 0.4, cy = h * 0.5, r = h * 0.4;
    g.fillStyle = '#55595b'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#c9cbca'; g.lineWidth = 2.2; for (let k = 1; k <= 6; k++) { g.beginPath(); g.arc(cx, cy, (r * k) / 6.3, 0, Math.PI * 2); g.stroke(); }   // 동심원 그릴
    for (let k = 0; k < 8; k++) { const t = (k * Math.PI) / 4; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r); g.stroke(); }
    g.fillStyle = '#3e4244'; g.beginPath(); g.arc(cx, cy, r * 0.16, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)'; for (let y = h * 0.16; y < h * 0.86; y += 9) g.fillRect(w * 0.76, y, w * 0.17, 3.5);   // 오른쪽 환기 살
    g.fillStyle = 'rgba(70,60,45,.18)'; g.fillRect(0, h * 0.9, w, h * 0.1);   // 아래 때
  });
  const side = cv(128, 192, (g, w, h) => { body(g, w, h); g.fillStyle = 'rgba(0,0,0,.22)'; for (let y = h * 0.15; y < h * 0.85; y += 8) g.fillRect(w * 0.15, y, w * 0.7, 3); });
  const top = cv(128, 128, (g, w, h) => { body(g, w, h); g.fillStyle = 'rgba(80,70,55,.16)'; g.fillRect(0, 0, w, h); });
  const m = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.7 });
  const S = m(side), T = m(top), F = m(front);
  return { list: [S, S, T, T, F, S], textures: [front, side, top] };
}
// 쇠 난간: 한 칸(0.11m) 그림 = 세로 살 + 위·아래 가로대. 가로로 되풀이 (알파로 구멍)
export function railTexture() {
  const c = document.createElement('canvas'); c.width = 32; c.height = 128; const g = c.getContext('2d');
  g.clearRect(0, 0, 32, 128); g.fillStyle = '#e9e7e0';
  g.fillRect(0, 0, 32, 9); g.fillRect(0, 118, 32, 7); g.fillRect(0, 60, 32, 4);   // 손잡이 · 아래 가로대 · 가운데 가로대
  g.fillRect(12, 0, 6, 128);                                                       // 세로 살
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 7, 32, 2); g.fillRect(16, 9, 2, 109);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

// ---------------------------------------------------------------- 구축 부속동: 단지 내 상가 · 관리사무소(경로당) · 경비실
// 점포 칸(4m)마다 한 장 (간판 글씨가 거울상이 되지 않게 되풀이하지 않음). 업종은 흔한 이름만, 상호·로고 없음
export const SHOPS = [['슈퍼마켓', '#1f5fa8'], ['세탁소', '#2b8a5a'], ['부동산', '#b8322b'], ['미용실', '#7a3d8f'], ['약국', '#2f7d4a'], ['분식', '#d9781a'], ['철물·열쇠', '#3c4a57'], ['과일·야채', '#5a8f2e']];
export const UPPER = [['수학학원', '#c0392b'], ['피아노', '#2c4f9e'], ['태권도', '#1d6f3a'], ['영어교실', '#d35400'], ['미술학원', '#8e44ad'], ['독서실', '#34495e'], ['치과', '#16a085'], ['속셈', '#b7950b']];
const ANNEX_DRAW = {
  shopG(a, [name, col]) {   // 1층 점포 4m: 타일 기둥 + 유리 진열창(안에 진열대 그림자) + 셔터 통 + 간판 띠
    a.tiles('#cbb998', 0.3, 0.3, 41);
    a.g.fillStyle = '#5b6064'; a.fill('#5b6064', 0.35, 0.05, 3.3, 2.28);
    const gr = a.g.createLinearGradient(0, 0.7 * a.sy, 0, 3 * a.sy); gr.addColorStop(0, '#41545c'); gr.addColorStop(1, '#7d939a');
    a.g.fillStyle = gr; a.g.fillRect(0.42 * a.sx, (3 - 2.26) * a.sy, 3.16 * a.sx, 2.16 * a.sy); a.o.fillStyle = GLASS; a.o.fillRect(0.42 * a.sx, (3 - 2.26) * a.sy, 3.16 * a.sx, 2.16 * a.sy);
    let s0 = name.length * 97; const rnd = () => { s0 = (s0 * 9301 + 49297) % 233280; return s0 / 233280; };
    for (let y = 0.3; y < 1.9; y += 0.42) for (let x = 0.5; x < 2.5; x += 0.16 + rnd() * 0.1) { a.g.fillStyle = `hsla(${rnd() * 360},45%,${45 + rnd() * 25}%,.55)`; a.g.fillRect(x * a.sx, (3 - y - 0.3) * a.sy, 0.12 * a.sx, 0.3 * a.sy); }   // 진열대 물건
    a.fill('#3a3f43', 2.62, 0.1, 0.9, 2.12); a.light(0.12, 2.7, 0.2, 0.74, 1.9); a.fill('#c9ccce', 2.66, 1.0, 0.04, 0.35);   // 출입문
    for (const x of [1.45, 2.55]) a.fill('#5b6064', x, 0.1, 0.05, 2.16);
    a.fill('#8f9294', 0.35, 2.33, 3.3, 0.14); a.shade(0.25, 0.35, 2.33, 3.3, 0.02);   // 셔터 통
    a.fill(col, 0.1, 2.5, 3.8, 0.48); a.shade(0.3, 0.1, 2.48, 3.8, 0.03); a.light(0.12, 0.1, 2.9, 3.8, 0.08);
    a.text(name, 0.3, 2.53, 3.4, 0.42, '#ffffff');
    a.fill('#7e7a72', 0, 0, a.wm, 0.06);
  },
  shopU(a, [name, col]) {   // 2층 4m: 타일 + 알루미늄 창 + 유리에 붙인 글자 띠
    a.tiles('#cbb998', 0.3, 0.3, 43); a.fill('#b7a483', 0, 0, a.wm, 0.22); a.shade(0.2, 0, 0.22, a.wm, 0.02);
    a.winOld(0.4, 0.85, 3.2, 1.55, 3);
    a.fill('#f5f3ee', 0.5, 0.95, 3.0, 0.5); a.text(name, 0.55, 0.97, 2.9, 0.46, col);
    a.streak(0.45, 0.75, 0.6, 0.08); a.streak(3.4, 0.75, 0.5, 0.07);
  },
  tile(a) { a.tiles('#cbb998', 0.3, 0.3, 47); a.streak(1.0, 3, 2.2, 0.05); a.streak(2.6, 3, 1.8, 0.04); },
  brick(a) {   // 관리동 3.6m: 적벽돌 + 콘크리트 창대·인방 + 알루미늄 창
    a.bricks(51); a.fill('#c9c3b6', 0, 0, a.wm, 0.18); a.shade(0.2, 0, 0.18, a.wm, 0.02);
    a.fill('#cfc8ba', 0.55, 2.3, 2.5, 0.16); a.winOld(0.7, 0.9, 2.2, 1.35, 3); a.fill('#cfc8ba', 0.55, 0.72, 2.5, 0.1);
  },
  brickPlain(a) { a.bricks(53); a.fill('#c9c3b6', 0, 0, a.wm, 0.18); },
  brickDoor(a, label) {   // 출입구 3.6m: 유리 양개문 + 현판
    a.bricks(55); a.fill('#c9c3b6', 0, 0, a.wm, 0.18);
    a.fill('#4f5356', 0.55, 0.0, 2.5, 2.3); const gr = a.g.createLinearGradient(0, 0.7 * a.sy, 0, 3 * a.sy); gr.addColorStop(0, '#3e4f57'); gr.addColorStop(1, '#73898f');
    for (const x of [0.62, 1.84]) { a.g.fillStyle = gr; a.g.fillRect(x * a.sx, (3 - 2.22) * a.sy, 1.14 * a.sx, 2.16 * a.sy); a.o.fillStyle = GLASS; a.o.fillRect(x * a.sx, (3 - 2.22) * a.sy, 1.14 * a.sx, 2.16 * a.sy); a.fill('#c9ccce', x + (x < 1 ? 1.0 : 0.08), 1.0, 0.05, 0.4); }
    a.fill('#f4f2ec', 0.45, 2.42, 2.7, 0.46); a.shade(0.35, 0.45, 2.4, 2.7, 0.03); a.text(label, 0.5, 2.44, 2.6, 0.42, label === '경로당' ? '#7a3b1e' : '#1f3d6b');
  },
  // 동 경비실 (사진 참고: 적벽돌 + 큰 녹색 섀시 창 + 두꺼운 흰 처마). 높이 2.8m 판 한 장 = 벽 한 면
  //   gWin: 무릎 높이 벽돌 위 큰 창 (감시 창), gDoor: 녹색 철문 + 옆 작은 창, gWall: 벽돌 벽 + 작은 환기창 (실외기 다는 면)
  gWin(a) { a.bricks(63); a.fill('#9b968c', 0, 0.82, a.wm, 0.07); a.shade(0.25, 0, 0.8, a.wm, 0.02); guardWin(a, 0.18, 0.95, a.wm - 0.36, 1.45, 3); },
  gDoor(a) {
    a.bricks(65);
    a.fill('#2f5a3f', 0.35, 0.05, 0.95, 2.05); a.shade(0.3, 0.33, 0.03, 0.99, 0.04); a.fill('#3d7050', 0.42, 1.25, 0.81, 0.75);   // 녹색 철문 + 위쪽 유리
    const gr = a.g.createLinearGradient(0, (3 - 2.0) * a.sy, 0, (3 - 1.25) * a.sy); gr.addColorStop(0, '#46585c'); gr.addColorStop(1, '#7e9396'); a.g.fillStyle = gr; a.g.fillRect(0.48 * a.sx, (3 - 1.95) * a.sy, 0.69 * a.sx, 0.65 * a.sy);
    a.fill('#c9ccce', 1.15, 0.95, 0.05, 0.18);
    a.fill('#9b968c', 1.5, 0.82, a.wm - 1.7, 0.07); guardWin(a, 1.6, 0.95, a.wm - 1.85, 1.2, 2);
    a.fill('#f2efe6', 1.6, 2.28, 1.0, 0.24); a.text('경비실', 1.62, 2.29, 0.96, 0.22, '#1f3d6b');
  },
  gWall(a) { a.bricks(67); a.fill('#9b968c', 0, 0.82, a.wm, 0.07); guardWin(a, a.wm * 0.55, 1.55, 0.8, 0.6, 2); a.streak(a.wm * 0.3, 1.9, 1.2, 0.08); },
  // 커뮤니티센터 (계획 생성기가 새로 넣는 주민공동시설 건물): 흰 틀 + 통유리 커튼월 + 목재 세로 루버. 판 한 장 = 4m 칸 × 한 층
  comG(a) { comWall(a, 0.12, 2.62, false); },
  comU(a) { comWall(a, 0.5, 2.3, true); },
  comDoor(a) { comWall(a, 0.12, 2.62, false); a.fill('#3b4245', 1.0, 0.0, 2.0, 2.35); a.light(0.16, 1.08, 0.1, 0.86, 2.15); a.light(0.16, 2.06, 0.1, 0.86, 2.15); a.fill('#d8dadb', 1.96, 0.9, 0.08, 0.5);
    a.fill('#8a6242', 0.6, 2.42, 2.8, 0.36); a.text('커뮤니티센터', 0.7, 2.44, 2.6, 0.32, '#fffaf0'); },
  guard(a) {   // 경비실 3m: 아래 타일 + 큰 미닫이 창 + 작은 현판
    a.tiles('#d8d1c2', 0.2, 0.2, 61); a.fill('#e9e5da', 0, 0.9, a.wm, 2.1);
    a.winOld(0.3, 0.95, 2.4, 1.3, 2); a.fill('#f4f2ec', 0.95, 2.4, 1.1, 0.3); a.text('경비실', 1.0, 2.42, 1.0, 0.26, '#1f3d6b');
  },
};
// 커뮤니티센터 벽: 흰 도장 틀 안에 유리 (y0~y0+h), louver면 한쪽 1/3에 목재 세로 루버
function comWall(a, y0, h, louver) {
  a.fill('#f4f2ec'); a.shade(0.12, 0, 0, a.wm, 0.03); a.shade(0.1, 0, 2.94, a.wm, 0.06);
  const x0 = 0.14, w = a.wm - 0.28, n = 3, pw = (w - 0.06 * (n - 1)) / n;
  a.shade(0.2, x0 - 0.04, y0 - 0.04, w + 0.08, h + 0.08);
  for (let k = 0; k < n; k++) { const px = x0 + k * (pw + 0.06), gr = a.g.createLinearGradient(0, (3 - y0 - h) * a.sy, 0, (3 - y0) * a.sy); gr.addColorStop(0, '#4f6c7c'); gr.addColorStop(1, '#9db7c2');
    a.g.fillStyle = gr; a.g.fillRect(px * a.sx, (3 - y0 - h) * a.sy, pw * a.sx, h * a.sy); a.o.fillStyle = GLASS; a.o.fillRect(px * a.sx, (3 - y0 - h) * a.sy, pw * a.sx, h * a.sy); a.light(0.07, px + pw * 0.2, y0 + h * 0.08, pw * 0.12, h * 0.84); }
  if (louver) { for (let x = x0; x < x0 + pw - 0.02; x += 0.14) { a.fill('#9a6f48', x, y0 - 0.1, 0.07, h + 0.2); a.shade(0.18, x + 0.07, y0 - 0.1, 0.02, h + 0.2); } }
}
// 녹색 알루미늄 섀시 큰 창 (경비실): 굵은 틀 + 세로 살 + 녹색 반사 유리
function guardWin(a, x, y, w, h, n) {
  a.shade(0.25, x - 0.06, y - 0.06, w + 0.12, h + 0.12);
  a.fill('#2f5a3f', x - 0.05, y - 0.05, w + 0.1, h + 0.1);
  const pw = (w - 0.05 * (n - 1)) / n;
  for (let k = 0; k < n; k++) {
    const px = x + k * (pw + 0.05), gr = a.g.createLinearGradient(0, (3 - y - h) * a.sy, 0, (3 - y) * a.sy); gr.addColorStop(0, '#3c5753'); gr.addColorStop(1, '#8aa59c');
    a.g.fillStyle = gr; a.g.fillRect(px * a.sx, (3 - y - h) * a.sy, pw * a.sx, h * a.sy); a.o.fillStyle = GLASS; a.o.fillRect(px * a.sx, (3 - y - h) * a.sy, pw * a.sx, h * a.sy);
    a.light(0.08, px + pw * 0.15, y + h * 0.1, pw * 0.1, h * 0.8);
  }
  a.fill('#d6d2c8', x - 0.1, y - 0.12, w + 0.2, 0.07);   // 창대
}
// 부속동 재질: 키 'shopG0'…'shopG7', 'shopU0'…, 'tile', 'brick', 'brickPlain', 'door관리사무소', 'door경로당', 'guard'
export function annexMaterials(env) {
  const out = {}, mk = (wm, draw) => { const s = sheet(wm, wm >= 3.5 ? 512 : 384, draw); s.map.wrapS = s.orm.wrapS = THREE.ClampToEdgeWrapping; return new THREE.MeshStandardMaterial({ map: s.map, roughnessMap: s.orm, metalnessMap: s.orm, roughness: 1, metalness: 1, envMap: env || null, envMapIntensity: 0.7 }); };
  SHOPS.forEach((v, i) => { out['shopG' + i] = mk(4, (a) => ANNEX_DRAW.shopG(a, v)); });
  UPPER.forEach((v, i) => { out['shopU' + i] = mk(4, (a) => ANNEX_DRAW.shopU(a, v)); });
  out.tile = mk(4, ANNEX_DRAW.tile); out.brick = mk(3.6, ANNEX_DRAW.brick); out.brickPlain = mk(3.6, ANNEX_DRAW.brickPlain); out.guard = mk(3, ANNEX_DRAW.guard);
  for (const k of ['gWin', 'gDoor', 'gWall']) out[k] = mk(3.2, ANNEX_DRAW[k]);
  for (const k of ['comG', 'comU', 'comDoor']) out[k] = mk(4, ANNEX_DRAW[k]);
  for (const l of ['관리사무소', '경로당']) out['door' + l] = mk(3.6, (a) => ANNEX_DRAW.brickDoor(a, l));
  return out;
}
// 옥상 간판 (상가 이름): 흰 바탕 + 짙은 글자, 위아래 색 띠
export function roofSign(label) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#f6f4ee'; g.fillRect(0, 0, 1024, 256); g.fillStyle = '#1f4e8c'; g.fillRect(0, 0, 1024, 26); g.fillRect(0, 230, 1024, 26);
  g.fillStyle = '#1f2f4a'; g.font = '900 170px Pretendard, "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const k = Math.min(1, 940 / g.measureText(label).width); g.save(); g.translate(512, 132); g.scale(k, 1); g.fillText(label, 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// 구축 그림. base(아래 4개 층)는 같은 도장에 때가 조금 더
const DRAW_OLD = {
  wall(a, base, seed) {
    a.fill(OLD.wall); a.speckle(a.wm * 260, 0.05, seed); if (base) a.shade(0.05, 0, 0, a.wm, 3);
    a.fill(OLD.slab, 0, 0, a.wm, 0.2); a.shade(0.18, 0, 0.2, a.wm, 0.02); a.shade(0.12, 0, 0, a.wm, 0.02);   // 층 바닥 띠 (발코니 슬래브 끝)
    for (let x = 0.3; x < a.wm; x += 1.7 + (seed % 3) * 0.2) a.streak(x, 0.2, 1.4, 0.04);                     // 슬래브 아래 옅은 얼룩
  },
  // 앞면 발코니 창 자리 (13m 기준 m). site3d.js가 이 자리에 난간·실외기 형상을 세움 (OLD_FRONT)
  front(a, base) {   // 한 세대 13m: 방 발코니창 | 거실 발코니창(넓게) | 작은 방 창. 발코니 창은 바닥 가까이까지 (앞에 쇠 난간)
    DRAW_OLD.wall(a, base, 3);
    for (const [x, w, n] of OLD_FRONT.balc) { a.winOld(x, 0.38, w, 2.3, n); a.shade(0.22, x - 0.1, 2.72, w + 0.2, 0.1); }   // 위 슬래브 그늘
    a.winOld(11.2, 1.2, 1.3, 1.2, 2);
    a.fill(OLD.pipe, 12.86, 0, 0.1, 3); a.shade(0.12, 12.96, 0, 0.04, 3);                                  // 세대 경계 홈통
  },
  back(a, base) {    // 6.5m: 주방 창 + 작은 욕실 창
    DRAW_OLD.wall(a, base, 7);
    a.winOld(1.0, 1.0, 1.8, 1.2, 3); a.winOld(4.3, 1.5, 0.9, 0.8, 1);
  },
  core(a, base) {    // 계단실: 주황 갈색 세로 띠 + 층계참 창 (반 층 위)
    DRAW_OLD.wall(a, base, 11);
    a.fill(OLD.accent, 0.5, 0, 0.8, 3); a.shade(0.16, 0.5, 0, 0.8, 0.02); a.streak(0.6, 3, 2.5, 0.06);
    a.winOld(3.4, 1.55, 1.7, 1.0, 2); a.winOld(6.3, 1.2, 0.8, 0.9, 1);
  },
  side(a, base) { DRAW_OLD.wall(a, base, 17); a.shade(0.06, 1.64, 0, 0.014, 3); },
  ground(a) {        // 1층 세대 6.5m: 방범창 단 창 + 작은 창 (필로티 없음)
    DRAW_OLD.wall(a, true, 23);
    a.winOld(0.9, 0.9, 2.8, 1.6, 3, true); a.winOld(4.5, 1.3, 1.0, 1.0, 1, true);
  },
  shop(a) { DRAW.shop(a); },
};
// 실외기가 보일 확률 (자리마다): 앞면은 거실·방 아래 네 자리, 뒷면 두 자리
const AC_RATE = { frontU: 0.32, frontB: 0.32, backU: 0.3, backB: 0.3, ground: 0.4 };
const SPEC = { shop: ['shop', 13, 1024, 1], frontU: ['front', 13, 1024, 0], frontB: ['front', 13, 1024, 1], backU: ['back', 6.5, 512, 0], backB: ['back', 6.5, 512, 1], coreU: ['core', 8.5, 512, 0], coreB: ['core', 8.5, 512, 1], sideU: ['side', 3.3, 256, 0], sideB: ['side', 3.3, 256, 1], ground: ['ground', 6.5, 512, 1] };
// 그림마다 한 장 안의 창 칸 수 (난수 칸)
const CELLS = { shop: 2, frontU: 4, frontB: 4, backU: 2, backB: 2, coreU: 3, coreB: 3, sideU: 1, sideB: 1, ground: 1 };

// 재질 묶음. env: 반사에 쓸 환경 지도 (유리만 금속성이 있어 하늘빛을 띰)
export function materials(env, style = 'new') {
  const out = {}, old = style === 'old', D = old ? DRAW_OLD : DRAW, wallLin = new THREE.Color(OLD.wall);   // Color는 선형 값
  for (const [k, [kind, wm, wpx, base]] of Object.entries(SPEC)) {
    const s = sheet(wm, wpx, (a) => D[kind](a, !!base));
    const m = new THREE.MeshStandardMaterial({ map: s.map, roughnessMap: s.orm, metalnessMap: s.orm, roughness: 1, metalness: 1, envMap: env || null, envMapIntensity: 0.75, side: THREE.DoubleSide });
    const cells = CELLS[k];
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCells = { value: cells };   // 칸 수는 유니폼: 그림 9종이 셰이더 프로그램 하나를 같이 씀 (컴파일 시간)
      sh.uniforms.uOld = { value: old ? 1 : 0 }; sh.uniforms.uAC = { value: (old && AC_RATE[k]) || 0 }; sh.uniforms.uWall = { value: wallLin };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uCells; uniform float uOld; uniform float uAC; uniform vec3 uWall;
float hh3( vec3 p ) { return fract( sin( dot( p, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }`).replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_METALNESSMAP
        if ( uOld > 0.5 ) {   // 구축: 그림 한 장(세대·층)마다 도장 바램, 실외기 자리마다 보이기/숨기기, 섀시 일부는 흰 새 섀시로
          vec3 orm0 = texture2D( metalnessMap, vMetalnessMapUv ).rgb;
          vec2 sheetId = floor( vMapUv ), cellO = floor( vec2( vMapUv.x * uCells, vMapUv.y ) );
          float age = 0.94 + 0.08 * hh3( vec3( sheetId.x, 0.0, 3.1 ) ) + 0.03 * hh3( vec3( sheetId, 5.7 ) );
          if ( orm0.r > 0.33 && orm0.r < 0.86 ) {
            float slot = floor( ( orm0.r - 0.3 ) / 0.1 + 0.5 );
            if ( hh3( vec3( sheetId, slot * 1.37 ) ) > uAC ) diffuseColor.rgb = uWall * ( 0.97 + 0.03 * hh3( vec3( sheetId, 9.1 ) ) );
          }
          if ( orm0.r > 0.9 && hh3( vec3( cellO, 2.3 ) ) < 0.3 ) diffuseColor.rgb = vec3( 0.80, 0.80, 0.78 );   // 교체한 흰 섀시
          diffuseColor.rgb *= age;
        }
        { float gl = texture2D( metalnessMap, vMetalnessMapUv ).b;
          vec2 cell = floor( vec2( vMapUv.x * uCells, vMapUv.y ) );
          float h1 = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), h2 = fract( h1 * 57.31 ), h3 = fract( h1 * 113.7 );
          float fx = fract( vMapUv.x * uCells ), fy = fract( vMapUv.y );
          float cur = step( uOld > 0.5 ? 0.8 : 0.5, h1 ) * ( h2 < 0.5 ? step( fx, 0.3 + h3 * 0.45 ) : step( 1.0 - fy, 0.25 + h3 * 0.5 ) );   // 커튼(옆으로) 또는 블라인드(위에서)
          vec3 gcol = diffuseColor.rgb * ( 0.62 + 0.7 * h3 );
          vec3 ccol = vec3( 0.74, 0.72, 0.66 ) * ( 0.75 + 0.3 * h2 );
          diffuseColor.rgb = mix( diffuseColor.rgb, mix( gcol, ccol, cur * 0.8 ), step( 0.3, gl ) ); }
        #endif`);
    };
    m.customProgramCacheKey = () => 'fac';
    out[k] = m;
  }
  return out;
}
