// 아파트 외벽 그림 (캔버스로 그려 벽 판에 붙임). 한 장 = 한 층(3m) × 정해진 폭, 가로·세로로 되풀이
//  frontU/frontB: 앞면(거실 쪽) 한 세대 폭. 거실 큰 창 + 방 창 + 난간 + 실외기실 루버 + 갈색 세로 띠. 옆 세대는 거울상(MirroredRepeat)
//  backU/backB:  뒷면(복도·주방 쪽) 6.5m. 작은 창 + 회색 세로 띠
//  coreU/coreB:  계단실 앞면. 가운데 계단창 + 갈색 띠
//  sideU/sideB:  끝벽·꺾인 옆벽 (창 없음)
//  ground:       1층. 화강석 기둥 사이 어두운 필로티·출입구
//  shop:         1층 상가 (앵커 buildings의 shops: true인 동의 앞면). 진열창 + 간판 띠 (글자 없음)
// U = 위층(미색 도장), B = 아래 4개 층(회색 화강석). 색은 밝기·거칠기·금속성 두 장으로 그려 유리만 하늘을 비춤
// 창마다 커튼·밝기가 달라 보이게 셰이더에서 칸 번호로 난수를 뽑음 (같은 그림이 되풀이되어 보이지 않게)
import * as THREE from 'three';

const WALL = '#e6e4dd', WALL2 = '#d3d1ca', BROWN = '#6b4a41', FRAME = '#f3f3ef', GRAN = ['#85878a', '#787a7e', '#939597'], BACKB = '#70737a';
const ROUGH = 'rgb(0,217,0)', GLASS = 'rgb(0,26,105)';   // G = 거칠기, B = 금속성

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
const SPEC = { shop: ['shop', 13, 1024, 1], frontU: ['front', 13, 1024, 0], frontB: ['front', 13, 1024, 1], backU: ['back', 6.5, 512, 0], backB: ['back', 6.5, 512, 1], coreU: ['core', 8.5, 512, 0], coreB: ['core', 8.5, 512, 1], sideU: ['side', 3.3, 256, 0], sideB: ['side', 3.3, 256, 1], ground: ['ground', 6.5, 512, 1] };
// 그림마다 한 장 안의 창 칸 수 (난수 칸)
const CELLS = { shop: 2, frontU: 4, frontB: 4, backU: 2, backB: 2, coreU: 3, coreB: 3, sideU: 1, sideB: 1, ground: 1 };

// 재질 묶음. env: 반사에 쓸 환경 지도 (유리만 금속성이 있어 하늘빛을 띰)
export function materials(env) {
  const out = {};
  for (const [k, [kind, wm, wpx, base]] of Object.entries(SPEC)) {
    const s = sheet(wm, wpx, (a) => DRAW[kind](a, !!base));
    const m = new THREE.MeshStandardMaterial({ map: s.map, roughnessMap: s.orm, metalnessMap: s.orm, roughness: 1, metalness: 1, envMap: env || null, envMapIntensity: 0.75, side: THREE.DoubleSide });
    const cells = CELLS[k];
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCells = { value: cells };   // 칸 수는 유니폼: 그림 9종이 셰이더 프로그램 하나를 같이 씀 (컴파일 시간)
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uCells;`).replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_METALNESSMAP
        { float gl = texture2D( metalnessMap, vMetalnessMapUv ).b;
          vec2 cell = floor( vec2( vMapUv.x * uCells, vMapUv.y ) );
          float h1 = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), h2 = fract( h1 * 57.31 ), h3 = fract( h1 * 113.7 );
          float fx = fract( vMapUv.x * uCells ), fy = fract( vMapUv.y );
          float cur = step( 0.5, h1 ) * ( h2 < 0.5 ? step( fx, 0.3 + h3 * 0.45 ) : step( 1.0 - fy, 0.25 + h3 * 0.5 ) );   // 커튼(옆으로) 또는 블라인드(위에서)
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
