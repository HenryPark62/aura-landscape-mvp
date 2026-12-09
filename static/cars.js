// 주차된 차 에셋. 이름은 KR-VEH-<번호>_<차종 slug>, 목록은 CATALOG (기준 차종의 공개 제원: 길이·폭·높이·축간거리)
// 비례(윗선·창 아래선·바퀴·앞뒤 유리 위치)는 옆 사진 윤곽을 재서 단순화한 값 (tools/make_vehicles.py, 사진·측정 결과는 저장소 밖)
// 만드는 법 (게임에서 흔히 쓰는 방식):
//  - 윤곽만 폴리곤: 옆모습 윗선(top)·허리선(belt)·아랫선(bot)과 평면 폭 곡선을 따라 단면 고리를 이어 붙임(로프트). 바퀴집은 실제로 파냄
//  - 세부는 이미지: 차종마다 한 장(아틀라스)에 옆·앞·뒤·위 모습과 휠을 그려 면 방향대로 붙임 (그릴, 등화, 창, 필러, 문선, 손잡이, 몰딩)
//  - 차 한 대 = 메시 하나 + 재질 하나. 차체 색은 인스턴스 색이고, 이미지의 알파가 0인 곳이 차체 색으로 칠해짐
// 이미지는 사진을 내려받지 않고 기준 차종의 디자인 특징을 직접 그림 (엠블럼·차명·번호판 글자 없음). 좌표는 차 중심 기준 m, +x 앞, +y 위, z 좌우
import * as THREE from 'three';

// 옆모습 꺾은선 [x, y]는 뒤 → 앞. axF·axR: 앞뒤 축, R·tw: 타이어 반지름·폭, nose·tail: 평면 모서리 [길이, 끝 폭 비율]
// cowl~wsTop: 앞유리, rgBot~rgTop: 뒷유리, sg: 옆유리 [뒤, 앞], bp: B필러, fz·rz: 앞·뒤 모습 이미지를 쓰는 구간 길이
export const CATALOG = [
  { id: 'KR-VEH-001_avante_cn7', maker: '현대', model: '아반떼 (CN7)', cls: '준중형 세단', share: 0.16, L: 4.684, W: 1.826, H: 1.415, WB: 2.72,
    axF: 1.442, axR: -1.278, R: 0.317, tw: 0.225, tumble: 0.44, clad: 0.26,
    top: [[-2.342, 0.8], [-2.3, 0.98], [-2.2, 1.02], [-1.92, 1.08], [-1.05, 1.37], [-0.1, 1.41], [0.42, 1.33], [1.08, 0.99], [1.64, 0.9], [2.0, 0.81], [2.26, 0.7], [2.342, 0.56]],
    belt: [[-2.342, 1.02], [-1.0, 0.94], [1.08, 0.91], [2.342, 0.88]], bot: [[-2.342, 0.42], [-2.2, 0.26], [-1.85, 0.18], [1.9, 0.17], [2.2, 0.2], [2.342, 0.3]],
    nose: [0.7, 0.68], tail: [0.55, 0.78], cowl: 1.08, wsTop: 0.12, rgTop: -1.05, rgBot: -1.92, sg: [-1.7, 0.95], bp: -0.2,
    front: { grille: { y0: 0.24, y1: 0.6, a: 0.62, b: 0.8, style: 'jewel' }, lamp: { z0: 0.5, z1: 0.84, y0: 0.6, y1: 0.665, slant: 0.05, wrap: 0.42 }, plateY: 0.38 },   // 전폭 파라메트릭 그릴, 가는 화살촉 등
    rear: { lamp: { z0: 0.5, z1: 0.84, y0: 0.79, y1: 0.95, wrap: 0.36, h: true }, bar: { y0: 0.865, y1: 0.88, z: 0.5 }, plateY: 0.47, black: 0.36, seam: 0.8 },   // H자 후미등
    side: { chrome: false, pillars: [], line: 0.17, handle: 'body', crease: 'z' }, roof: { sunroof: null, rails: false }, wheel: { n: 5, style: 'twin', dark: true } },
  { id: 'KR-VEH-002_sonata_dn8', maker: '현대', model: '쏘나타 디 엣지 (DN8)', cls: '중형 세단', share: 0.14, L: 4.91, W: 1.859, H: 1.445, WB: 2.84,
    axF: 1.534, axR: -1.306, R: 0.334, tw: 0.235, tumble: 0.42, clad: 0.27,
    top: [[-2.455, 0.72], [-2.4, 1.0], [-2.3, 1.05], [-2.1, 1.075], [-1.85, 1.15], [-1.4, 1.31], [-1.05, 1.4], [-0.5, 1.455], [-0.15, 1.455], [0.3, 1.4], [0.59, 1.3], [1.05, 1.065], [1.7, 0.985], [2.09, 0.885], [2.35, 0.75], [2.455, 0.62]],
    belt: [[-2.455, 1.06], [-1.0, 1.02], [1.05, 0.98], [2.455, 0.92]], bot: [[-2.455, 0.42], [-2.3, 0.26], [-1.95, 0.19], [1.95, 0.18], [2.3, 0.2], [2.455, 0.3]],
    nose: [0.7, 0.7], tail: [0.6, 0.78], cowl: 1.05, wsTop: 0.3, rgTop: -1.05, rgBot: -1.9, sg: [-1.75, 0.95], bp: -0.15,
    front: { grille: { y0: 0.2, y1: 0.5, a: 0.72, b: 0.82, style: 'slat' }, lamp: { z0: 0.6, z1: 0.84, y0: 0.5, y1: 0.6, slant: 0, wrap: 0.22, dark: true, stack: true }, bar: { y0: 0.7, y1: 0.716, z: 0.86 }, plateY: 0.34 },   // 전폭 수평 등 + 범퍼 속 전조등 + 큰 아래 그릴
    rear: { lamp: null, bar: { y0: 0.9, y1: 0.925, z: 0.78, wrap: 0.3, h: true }, plateY: 0.5, black: 0.38, seam: 0.74 },   // 전폭 H자 후미등
    side: { chrome: true, pillars: [], line: 0.16, handle: 'body' }, roof: { sunroof: [0.75, 0.4], rails: false }, wheel: { n: 5, style: 'twin', dark: false } },
  { id: 'KR-VEH-003_grandeur_gn7', maker: '현대', model: '그랜저 (GN7)', cls: '준대형 세단', share: 0.12, L: 5.035, W: 1.88, H: 1.46, WB: 2.895,
    axF: 1.5625, axR: -1.3325, R: 0.345, tw: 0.245, tumble: 0.4, clad: 0.27,
    top: [[-2.5175, 0.84], [-2.5, 1.0], [-2.38, 1.06], [-2.0, 1.08], [-1.15, 1.42], [-0.3, 1.46], [0.26, 1.42], [1.1, 0.98], [2.0, 0.88], [2.46, 0.83], [2.5175, 0.74]],
    belt: [[-2.5175, 1.03], [-1.0, 1.01], [1.1, 0.96], [2.5175, 0.93]], bot: [[-2.5175, 0.42], [-2.36, 0.26], [-2.0, 0.19], [2.0, 0.18], [2.38, 0.2], [2.5175, 0.3]],
    nose: [0.55, 0.76], tail: [0.55, 0.8], cowl: 1.1, wsTop: 0.26, rgTop: -1.15, rgBot: -2.0, sg: [-1.78, 0.9], bp: -0.14,
    front: { grille: { y0: 0.24, y1: 0.64, a: 0.66, b: 0.7, style: 'jewel' }, lamp: { z0: 0.72, z1: 0.86, y0: 0.44, y1: 0.63, slant: 0, wrap: 0.14, stack: true, dark: true }, bar: { y0: 0.68, y1: 0.694, z: 0.9 }, plateY: 0.4 },   // 전폭 수평 등 + 큰 파라메트릭 그릴
    rear: { lamp: null, bar: { y0: 0.96, y1: 0.975, z: 0.92, wrap: 0.28, ends: true }, plateY: 0.52, black: 0.38, seam: 0.9, chrome: 0.4 },   // 아주 가는 전폭 후미등
    side: { chrome: true, pillars: [[-1.3, 0.11, 'paint']], line: 0.15, handle: 'flush' }, roof: { sunroof: [0.95, 0.42], rails: false }, wheel: { n: 10, style: 'multi', dark: false } },
  { id: 'KR-VEH-004_seltos_sp2', maker: '기아', model: '셀토스 (SP2)', cls: '소형 SUV', share: 0.14, L: 4.384, W: 1.801, H: 1.61, WB: 2.629,
    axF: 1.335, axR: -1.294, R: 0.334, tw: 0.225, tumble: 0.3, clad: 0.46,
    top: [[-2.192, 0.95], [-2.15, 1.1], [-2.03, 1.21], [-1.83, 1.42], [-1.65, 1.58], [-1.41, 1.64], [-0.45, 1.664], [-0.13, 1.65], [0.25, 1.56], [0.53, 1.43], [0.99, 1.156], [1.65, 1.062], [1.97, 0.99], [2.12, 0.88], [2.192, 0.72]],
    belt: [[-2.192, 1.17], [-1.0, 1.15], [0.99, 1.13], [2.192, 1.05]], bot: [[-2.192, 0.5], [-2.05, 0.34], [-1.8, 0.24], [1.8, 0.23], [2.05, 0.28], [2.192, 0.42]],
    nose: [0.48, 0.78], tail: [0.42, 0.82], cowl: 0.99, wsTop: 0.25, rgTop: -1.75, rgBot: -2.05, sg: [-1.95, 0.9], bp: -0.1, hatch: true,
    front: { grille: { y0: 0.64, y1: 0.84, a: 0.6, b: 0.66, style: 'tiger' }, lamp: { z0: 0.66, z1: 0.84, y0: 0.72, y1: 0.8, slant: 0, wrap: 0.28 }, vdrl: { z: 0.86, y0: 0.5, y1: 0.84 }, intake: { y0: 0.38, y1: 0.56, a: 0.48, b: 0.56 }, skid: { y0: 0.33, y1: 0.39, a: 0.5 }, plateY: 0.48 },   // 전폭 타이거 그릴 + 세로 주간주행등
    rear: { glass: true, lamp: { z0: 0.56, z1: 0.86, y0: 0.98, y1: 1.1, wrap: 0.26 }, bar: { y0: 1.05, y1: 1.065, z: 0.56 }, plateY: 0.78, black: 0.56, seam: 0.94, skid: 0.44 },
    side: { chrome: false, pillars: [[-1.42, 0.1, 'black']], line: 0.14, handle: 'body', arch: true }, roof: { sunroof: null, rails: true }, wheel: { n: 5, style: 'wide', dark: true } },
  { id: 'KR-VEH-005_sorento_mq4', maker: '기아', model: '쏘렌토 (MQ4)', cls: '중형 SUV', share: 0.15, L: 4.815, W: 1.9, H: 1.695, WB: 2.815,
    axF: 1.496, axR: -1.319, R: 0.37, tw: 0.245, tumble: 0.3, clad: 0.47,
    top: [[-2.4075, 0.95], [-2.36, 1.2], [-2.25, 1.3], [-2.1, 1.45], [-1.95, 1.66], [-1.6, 1.735], [-0.79, 1.765], [-0.09, 1.752], [0.25, 1.716], [0.69, 1.517], [1.17, 1.234], [1.91, 1.15], [2.15, 1.09], [2.33, 0.98], [2.4075, 0.8]],
    belt: [[-2.4075, 1.22], [-1.0, 1.2], [1.17, 1.19], [2.4075, 1.1]], bot: [[-2.4075, 0.5], [-2.25, 0.33], [-1.95, 0.23], [1.95, 0.22], [2.25, 0.26], [2.4075, 0.42]],
    nose: [0.5, 0.78], tail: [0.45, 0.82], cowl: 1.17, wsTop: 0.25, rgTop: -1.98, rgBot: -2.25, sg: [-2.15, 1.0], bp: -0.2, hatch: true,
    front: { grille: { y0: 0.62, y1: 0.9, a: 0.56, b: 0.62, style: 'tiger' }, lamp: { z0: 0.64, z1: 0.86, y0: 0.76, y1: 0.88, slant: 0, wrap: 0.26 }, vdrl: { z: 0.88, y0: 0.56, y1: 0.9, t: true }, intake: { y0: 0.38, y1: 0.56, a: 0.6, b: 0.7 }, skid: { y0: 0.33, y1: 0.39, a: 0.55 }, plateY: 0.48 },   // 큰 타이거 그릴 + T자 세로 주간주행등
    rear: { glass: true, lamp: { z0: 0.62, z1: 0.88, y0: 0.9, y1: 1.16, wrap: 0.14, twin: true }, plateY: 0.8, black: 0.58, seam: 0.86, skid: 0.46 },
    side: { chrome: true, pillars: [[-1.5, 0.1, 'black']], line: 0.14, handle: 'body', arch: true }, roof: { sunroof: [0.9, 0.42], rails: true }, wheel: { n: 5, style: 'wide', dark: false } },
  { id: 'KR-VEH-006_ray', maker: '기아', model: '레이', cls: '박스형 경차', share: 0.1, L: 3.595, W: 1.595, H: 1.7, WB: 2.52,
    axF: 1.2, axR: -1.32, R: 0.285, tw: 0.175, tumble: 0.13, clad: 0.3,
    top: [[-1.7975, 0.78], [-1.79, 1.02], [-1.75, 1.08], [-1.68, 1.62], [-1.4, 1.685], [0.1, 1.7], [0.66, 1.62], [1.16, 1.03], [1.5, 0.98], [1.76, 0.92], [1.7975, 0.8]],
    belt: [[-1.7975, 1.04], [1.16, 1.0], [1.7975, 0.98]], bot: [[-1.7975, 0.4], [-1.7, 0.26], [-1.55, 0.18], [1.5, 0.17], [1.7, 0.21], [1.7975, 0.3]],
    nose: [0.36, 0.8], tail: [0.3, 0.86], cowl: 1.16, wsTop: 0.66, rgTop: -1.68, rgBot: -1.75, sg: [-1.62, 1.04], bp: -0.02, hatch: true,
    front: { grille: { y0: 0.76, y1: 0.84, a: 0.4, b: 0.4, style: 'garnish' }, lamp: { z0: 0.4, z1: 0.72, y0: 0.72, y1: 0.86, slant: 0, wrap: 0.22 }, intake: { y0: 0.34, y1: 0.52, a: 0.46, b: 0.5 }, fog: { z: 0.6, y0: 0.38, y1: 0.5 }, plateY: 0.62 },
    rear: { glass: true, lamp: { z0: 0.62, z1: 0.76, y0: 0.72, y1: 1.12, wrap: 0.12 }, bar: { y0: 1.0, y1: 1.05, z: 0.62, dark: true }, plateY: 0.82, black: 0.44, seam: 0.7 },
    side: { chrome: false, pillars: [[-1.02, 0.09, 'black']], line: 0.2, handle: 'body', blackA: true }, roof: { sunroof: null, rails: false }, wheel: { n: 8, style: 'cover', dark: false } },
  { id: 'KR-VEH-007_carnival_ka4', maker: '기아', model: '카니발 (KA4)', cls: '대형 승합', share: 0.12, L: 5.156, W: 1.994, H: 1.74, WB: 3.091,
    axF: 1.659, axR: -1.432, R: 0.37, tw: 0.245, tumble: 0.22, clad: 0.36,
    top: [[-2.578, 0.95], [-2.53, 1.23], [-2.4, 1.4], [-2.3, 1.68], [-1.95, 1.76], [-1.48, 1.815], [-0.28, 1.821], [0.16, 1.8], [0.6, 1.69], [1.02, 1.5], [1.48, 1.225], [2.1, 1.134], [2.42, 1.033], [2.578, 0.8]],
    belt: [[-2.578, 1.17], [-1.0, 1.15], [1.48, 1.14], [2.578, 1.07]], bot: [[-2.578, 0.48], [-2.42, 0.31], [-2.1, 0.2], [2.1, 0.19], [2.42, 0.23], [2.578, 0.34]],
    nose: [0.5, 0.8], tail: [0.4, 0.86], cowl: 1.48, wsTop: 0.45, rgTop: -2.3, rgBot: -2.5, sg: [-2.36, 1.2], bp: 0.1, hatch: true,
    front: { grille: { y0: 0.4, y1: 0.92, a: 0.66, b: 0.72, style: 'step', chrome: true }, lamp: { z0: 0.74, z1: 0.9, y0: 0.66, y1: 0.92, slant: 0, wrap: 0.22, stack: true }, vdrl: { z: 0.93, y0: 0.62, y1: 0.92 }, skid: { y0: 0.3, y1: 0.35, a: 0.6, chrome: true }, plateY: 0.48 },   // 큰 계단식 그릴 + 세로 등
    rear: { glass: true, lamp: { z0: 0.66, z1: 0.92, y0: 1.0, y1: 1.12, wrap: 0.22 }, bar: { y0: 1.05, y1: 1.065, z: 0.66 }, plateY: 0.8, black: 0.5, seam: 0.94, chrome: 0.5 },
    side: { chrome: true, pillars: [[-1.25, 0.16, 'fin']], line: 0.14, handle: 'body', slide: true }, roof: { sunroof: [0.8, 0.45], rails: true }, wheel: { n: 5, style: 'wide', dark: true } },
  { id: 'KR-VEH-008_porter2', maker: '현대', model: '포터 II (초장축 슈퍼캡)', cls: '1톤 트럭', share: 0.07, L: 5.155, W: 1.74, H: 1.97, WB: 2.64,
    axF: 1.4, axR: -1.24, R: 0.33, tw: 0.2, tumble: 0.16, clad: 0.5, cab: true, x0: 0.53, fz: 0.56,
    top: [[0.53, 1.2], [0.54, 1.92], [0.9, 1.965], [1.9, 1.94], [2.1, 1.9], [2.49, 1.2], [2.56, 1.12], [2.5775, 0.72]],
    belt: [[0.53, 1.2], [2.5775, 1.18]], bot: [[0.53, 0.5], [0.7, 0.42], [2.32, 0.4], [2.52, 0.44], [2.5775, 0.56]],
    nose: [0.22, 0.86], tail: [0.05, 0.98], cowl: 2.48, wsTop: 2.1, rgTop: 0, rgBot: 0, sg: [0.66, 2.32], bp: 1.0,
    front: { grille: { y0: 0.9, y1: 0.98, a: 0.42, b: 0.42, style: 'slot' }, lamp: { z0: 0.5, z1: 0.84, y0: 0.84, y1: 1.02, slant: 0, wrap: 0.12, amber: true }, intake: { y0: 0.62, y1: 0.74, a: 0.5, b: 0.5 }, fog: { z: 0.7, y0: 0.63, y1: 0.72 }, plateY: 0.68, bumper: 0.78 },
    rear: { cabBack: true }, side: { chrome: false, pillars: [], line: 0.2, handle: 'body' }, roof: { sunroof: null, rails: false }, wheel: { n: 6, style: 'steel', dark: false } },
];
export const TYPES = CATALOG;
// 차 색 [색, 비율]: 흰색·회색·검정이 대부분
export const PAINT = [[0xcfcfcb, 0.33], [0xa9adb2, 0.14], [0x5d6269, 0.12], [0x17181b, 0.2], [0x23324f, 0.07], [0xd9d4c6, 0.05], [0x6e1b21, 0.04], [0x3d4a40, 0.03], [0x8a8f86, 0.02]];

const chaikin = (pts, n) => { for (let k = 0; k < n; k++) { const o = [pts[0]]; for (let i = 0; i + 1 < pts.length; i++) { const [ax, ay] = pts[i], [bx, by] = pts[i + 1]; o.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]); } o.push(pts[pts.length - 1]); pts = o; } return pts; };
const curve = (pts, n = 2) => { const c = chaikin(pts, n); return (x) => { if (x <= c[0][0]) return c[0][1]; for (let i = 1; i < c.length; i++) if (x <= c[i][0]) { const [ax, ay] = c[i - 1], [bx, by] = c[i]; return bx - ax < 1e-9 ? by : ay + ((by - ay) * (x - ax)) / (bx - ax); } return c[c.length - 1][1]; }; };

// ---------- 아틀라스 배치 (1024 기준 화소). 옆 190px/m, 앞·뒤 190px/m, 위는 길이 190·폭 124px/m
const AT = 1024, PXM = 190;
const PJ = {
  side: (t, x, y) => [(x + t.L / 2) * PXM + 4, 380 - y * PXM],
  front: (t, z, y) => [200 + z * PXM, 764 - y * PXM],
  rear: (t, z, y) => [600 + z * PXM, 764 - y * PXM],
  top: (t, x, z) => [(x + t.L / 2) * PXM + 4, 896 + z * 124],
};
const SW = { paint: 0, dark: 1, trim: 2, deck: 3, red: 4, plate: 5, chassis: 6, glass: 7 };   // 단색 칸
// 지금 만드는 차의 아틀라스 배치 (그린 아틀라스가 기본, 사진 아틀라스는 buildPhoto가 잠시 바꿈)
const AX0 = { w: AT, h: AT, wheel: [912, 496, 104], sw: (i) => [804 + (i % 4) * 54 + 27, 612 + Math.floor(i / 4) * 38 + 19] };
let AX = AX0;
const swPx = (i) => AX.sw(i);
const uvOf = ([px, py]) => [px / AX.w, 1 - py / AX.h];

// ---------- 차체 형상
const NP = 15;   // 반쪽 단면 점 수 (아래 가운데 → 옆 → 지붕 가운데)
function shape(t) {
  const x0 = t.x0 ?? -t.L / 2, x1 = t.L / 2, hw = t.W / 2, top = curve(t.top), belt = curve(t.belt, 1), bot0 = curve(t.bot), ra = t.R + 0.065;
  const arches = [t.axF, t.cab ? null : t.axR].filter((v) => v !== null);
  const inArch = (x) => arches.find((a) => Math.abs(x - a) < ra - 1e-6);
  const archY = (x) => { const a = inArch(x); return a === undefined ? -1 : t.R + Math.sqrt(Math.max(0, ra * ra - (x - a) * (x - a))); };
  const halfW = (x) => {
    let f = 1 - 0.018 * ((x - (x0 + x1) / 2) / ((x1 - x0) / 2)) ** 2;
    const [nd, nf] = t.nose, [td, tf] = t.tail, e = 2.5;
    if (x > x1 - nd) { const u = Math.min(1, (x - (x1 - nd)) / nd); f *= 1 - (1 - nf) * (1 - (1 - u ** e) ** (1 / e)); }
    if (x < x0 + td) { const u = Math.min(1, (x0 + td - x) / td); f *= 1 - (1 - tf) * (1 - (1 - u ** e) ** (1 / e)); }
    return hw * f;
  };
  // 단면 치수: yb 바닥, ys 어깨(유리 아래), yt 윗선, gt 옆유리 위 끝, w 반폭, wr 지붕 반폭
  const sec = (x) => {
    const yb = bot0(x), yt = top(x), w = halfW(x), ys = Math.max(yb + 0.12, Math.min(belt(x), yt - 0.05)), g = Math.max(0.02, yt - ys), ch = Math.min(t.clad - 0.17, (ys - yb) * 0.3);
    const c = Math.min(0.035, g * 0.3), rr = Math.min(0.075, g * 0.42), wr = Math.max(0.2, w - 0.028 - t.tumble * g);
    return { yb, yt, ys, w, g, ch, c, rr, wr, gt: yt - c - rr, roofW: wr - rr * 1.3 };
  };
  const doors = t.cab ? [1.0, 2.32] : [t.axF - ra - 0.14, t.bp, t.axR + ra + 0.06];
  return { x0, x1, hw, top, belt, bot0, ra, arches, inArch, archY, halfW, sec, doors, fz: t.fz ?? t.nose[0] + 0.05, rz: t.hatch ? t.rgTop - x0 + 0.06 : t.tail[0] + 0.05 };
}

class Mesh {
  constructor() { this.p = []; this.n = []; this.u = []; }
  tri(a, b, c, na, nb, nc, ua, ub, uc) { this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc); this.u.push(...ua, ...ub, ...uc); }
  geo(geom, sw) {   // 기성 도형(상자·원통·구)을 단색 칸에 붙여 더함
    const s = geom.index ? geom.toNonIndexed() : geom, P = s.attributes.position.array, N = s.attributes.normal.array, uv = uvOf(swPx(sw));
    for (let i = 0; i < P.length; i++) { this.p.push(P[i]); this.n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) this.u.push(uv[0], uv[1]);
    if (s !== geom) s.dispose(); geom.dispose();
  }
  box(cx, cy, cz, sx, sy, sz, sw) { const b = new THREE.BoxGeometry(sx, sy, sz); b.translate(cx, cy, cz); this.geo(b, sw); }
  build() { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); b.computeBoundingSphere(); return b; }
}

function loft(t, S, out, fine) {
  const { x0, x1, ra, arches, inArch, archY, sec } = S;
  const BEV = [0, 0, 0, 0.006, 0.022, 0.03, 0.036, 0.04];   // 바퀴집 테두리: 아래 점들을 선 위로 조금씩 띄워 접힌 모서리를 만듦
  // 단면 자리: 꼭 지나야 하는 자리 + 일정 간격 + 앞뒤 끝·바퀴집은 촘촘히
  const xs = new Set([x0, x1, t.cowl, t.wsTop, t.rgTop, t.rgBot, t.sg[0], t.sg[1], x1 - S.fz, x0 + S.rz].filter((x) => x >= x0 && x <= x1));
  const far = fine === 'far';
  for (const d of far ? [0.03, 0.12, 0.3] : [0.012, 0.03, 0.06, 0.1, 0.16, 0.24, 0.34, 0.46, 0.6]) { if (d < t.nose[0] + 0.1) xs.add(x1 - d); if (d < t.tail[0] + 0.1) xs.add(x0 + d); }
  for (const a of arches) { const n = far ? 4 : fine ? 10 : 6; for (let k = 0; k <= n; k++) xs.add(a + ra * Math.cos((k * Math.PI) / n)); xs.add(a - ra - 0.006); xs.add(a + ra + 0.006); }
  let st = [...xs].filter((x) => x >= x0 - 1e-9 && x <= x1 + 1e-9).sort((a, b) => a - b); const ds = far ? 0.6 : fine ? 0.17 : 0.3, full = [];
  for (let i = 0; i < st.length; i++) { if (i && st[i] - st[i - 1] < 0.004) continue; if (full.length) { const a = full[full.length - 1], n = Math.ceil((st[i] - a) / ds); for (let k = 1; k < n; k++) full.push(a + ((st[i] - a) * k) / n); } full.push(st[i]); }
  st = full;
  const ring = (x) => {
    const { yb, yt, ys, w, g, ch, c, rr, wr } = sec(x), ya = archY(x), hs = ys - yb, bu = 0.014, s = 0.028;
    const h = [[0, yb], [w * 0.6, yb], [w - 0.07, yb], [w - 0.016, yb + 0.03], [w, yb + ch], [w + bu, yb + hs * 0.5], [w + bu * 0.7, yb + hs * 0.76], [w - 0.004, ys - Math.min(0.03, hs * 0.1)], [w - s, ys],
      [w - s - t.tumble * (g - rr - c) * 0.5, ys + (g - rr - c) * 0.5], [wr + rr * 0.35, yt - c - rr], [wr - rr * 0.3, yt - c - rr * 0.3], [wr - rr * 1.3, yt - c], [wr * 0.5, yt - c * 0.3], [0, yt]];
    if (ya > 0) for (let j = 0; j < BEV.length; j++) h[j][1] = Math.max(h[j][1], ya + BEV[j]);
    const r = h.map(([z, y]) => [x, y, z]); for (let j = NP - 2; j >= 1; j--) r.push([x, h[j][1], -h[j][0]]);
    return r;
  };
  const R = st.map(ring), M = R[0].length, NS = st.length;
  // 매끈한 법선: 면 법선을 꼭짓점에 모음
  const nor = R.map((r) => r.map(() => [0, 0, 0])), v = new THREE.Vector3(), a3 = new THREE.Vector3(), b3 = new THREE.Vector3();
  const fn = (A, B, C) => { a3.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]); b3.set(C[0] - A[0], C[1] - A[1], C[2] - A[2]); v.crossVectors(a3, b3); return [v.x, v.y, v.z]; };
  const FN = [];
  for (let i = 0; i + 1 < NS; i++) { FN.push([]); for (let j = 0; j < M; j++) {
    const j2 = (j + 1) % M, n1 = fn(R[i][j], R[i + 1][j], R[i + 1][j2]), n2 = fn(R[i][j], R[i + 1][j2], R[i][j2]), f = [n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]], l = Math.hypot(f[0], f[1], f[2]) || 1;
    FN[i].push([f[0] / l, f[1] / l, f[2] / l]);
    for (const [ii, jj] of [[i, j], [i + 1, j], [i + 1, j2], [i, j2]]) for (let q = 0; q < 3; q++) nor[ii][jj][q] += f[q];
  } }
  for (const r of nor) for (const n of r) { const l = Math.hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
  // 면마다 어느 모습 이미지를 쓸지: 구간 번호(0 바닥 … 13 지붕 가운데)와 면 방향으로 정함
  const segOf = (j) => (j < NP - 1 ? j : M - 1 - j), dark = uvOf(swPx(SW.dark));
  const view = (i, j) => {
    const s = segOf(j), xm = (st[i] + st[i + 1]) / 2, n = FN[i][j], inF = xm > x1 - S.fz, inR = xm < x0 + S.rz, xdom = Math.abs(n[0]) > Math.abs(n[2]);
    if (s <= 1) return null;
    if (s <= 7 && xdom && arches.some((a) => Math.abs(Math.abs(xm - a) - ra) < 0.012)) return null;   // 바퀴집 다리 안쪽은 어둡게
    if (s >= 8 && n[1] > 0.6) return 'top';
    if (s >= 8 && Math.abs(n[0]) > Math.abs(n[1]) && xdom) return inF && n[0] > 0 ? 'front' : inR && n[0] < 0 ? 'rear' : 'top';
    if (xdom) return inF && n[0] > 0 ? 'front' : inR && n[0] < 0 ? 'rear' : 'side';
    return s >= 12 ? 'top' : 'side';
  };
  const uvp = (vw, p) => (vw === 'side' ? uvOf(PJ.side(t, p[0], p[1])) : vw === 'top' ? uvOf(PJ.top(t, p[0], p[2])) : uvOf(PJ[vw](t, p[2], p[1])));
  for (let i = 0; i + 1 < NS; i++) for (let j = 0; j < M; j++) {
    const j2 = (j + 1) % M, vw = view(i, j), A = R[i][j], B = R[i + 1][j], C = R[i + 1][j2], D = R[i][j2];
    const ua = vw ? uvp(vw, A) : dark, ub = vw ? uvp(vw, B) : dark, uc = vw ? uvp(vw, C) : dark, ud = vw ? uvp(vw, D) : dark;
    out.tri(A, B, C, nor[i][j], nor[i + 1][j], nor[i + 1][j2], ua, ub, uc); out.tri(A, C, D, nor[i][j], nor[i + 1][j2], nor[i][j2], ua, uc, ud);
  }
  // 앞뒤 마구리: 앞·뒤 모습 이미지
  const cap = (r, front) => { const ys = r.map((p) => p[1]), cy = (Math.min(...ys) + Math.max(...ys)) / 2, ce = [r[0][0], cy, 0], n = [front ? 1 : -1, 0, 0], vw = front ? 'front' : 'rear', uc = uvp(vw, ce);
    for (let j = 0; j < M; j++) { const A = r[j], B = r[(j + 1) % M]; if (front) out.tri(ce, B, A, n, n, n, uc, uvp(vw, B), uvp(vw, A)); else out.tri(ce, A, B, n, n, n, uc, uvp(vw, A), uvp(vw, B)); } };
  cap(R[NS - 1], true); cap(R[0], false);
}

// 바퀴: 바깥 면은 휠 그림, 둘레는 고무. n각 원통
function wheel(out, x, z, R, tw, side, n) {
  const zo = z + side * (tw / 2 - 0.012), zi = z - side * tw / 2, [cx, cy, pr] = AX.wheel, rub = uvOf(swPx(SW.dark)), nf = [0, 0, side], rf = R - 0.022;
  const P = (k, r, zz) => { const a = (k * 2 * Math.PI) / n; return [x + r * Math.cos(a), R + r * Math.sin(a), zz]; };
  const U = (k, r) => { const a = (k * 2 * Math.PI) / n; return uvOf([cx + (r / R) * pr * Math.cos(a) * side, cy - (r / R) * pr * Math.sin(a)]); };
  const c = [x, R, zo - side * 0.018], uc = uvOf([cx, cy]);
  for (let k = 0; k < n; k++) {
    const k2 = k + 1, a = P(k, rf, zo), b = P(k2, rf, zo), ar = P(k, R, zo - side * 0.022), br = P(k2, R, zo - side * 0.022), ai = P(k, R, zi), bi = P(k2, R, zi);
    const na = [Math.cos((k * 2 * Math.PI) / n), Math.sin((k * 2 * Math.PI) / n), 0], nb = [Math.cos((k2 * 2 * Math.PI) / n), Math.sin((k2 * 2 * Math.PI) / n), 0];
    const T = (p, q, r2, n1, n2, n3, u1, u2, u3) => (side > 0 ? out.tri(p, q, r2, n1, n2, n3, u1, u2, u3) : out.tri(p, r2, q, n1, n3, n2, u1, u3, u2));
    T(c, a, b, nf, nf, nf, uc, U(k, rf), U(k2, rf));                                        // 휠 면
    T(a, ar, br, nf, na, nb, U(k, rf), rub, rub); T(a, br, b, nf, nb, nf, U(k, rf), rub, U(k2, rf));   // 어깨
    T(ar, ai, bi, na, na, nb, rub, rub, rub); T(ar, bi, br, na, nb, nb, rub, rub, rub);            // 둘레
    T([x, R, zi], bi, ai, [0, 0, -side], [0, 0, -side], [0, 0, -side], rub, rub, rub);            // 안쪽 면
  }
}
// 바퀴집 안쪽 (어두운 덩어리): 반대쪽이 비쳐 보이지 않게
function well(out, x, R, ra, half, yb) {
  const s = new THREE.Shape(); s.moveTo(-ra + 0.015, yb - R); s.lineTo(-ra + 0.015, 0); s.absarc(0, 0, ra - 0.015, Math.PI, 0, true); s.lineTo(ra - 0.015, yb - R); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: half * 2, bevelEnabled: false, curveSegments: 5 }); g.translate(x, R, -half); out.geo(g, SW.dark);
}
// 1톤 트럭 화물칸: 차대, 바닥, 문짝 3면(차체 색), 앞 보호틀, 뒤 복륜, 후미등
function truckBed(out, t, n) {
  const xr = -t.L / 2, xf = t.x0 - 0.2, len = xf - xr, cx = (xf + xr) / 2, hw = 0.815, deck = 0.84, gh = 0.38;
  for (const sg of [1, -1]) out.box(cx + 0.3, 0.6, sg * 0.36, len + 0.5, 0.2, 0.08, SW.chassis);
  for (let k = 0; k < 4; k++) out.box(xr + 0.3 + (k * (len - 0.5)) / 3, 0.72, 0, 0.07, 0.07, hw * 2 - 0.1, SW.chassis);
  out.box(cx, deck - 0.03, 0, len, 0.06, hw * 2, SW.deck);
  for (const sg of [1, -1]) { out.box(cx, deck + gh / 2, sg * (hw - 0.018), len, gh, 0.036, SW.paint); for (const fx of [0.2, 0.5, 0.8]) out.box(xr + len * fx, deck + gh / 2, sg * (hw + 0.006), 0.05, gh + 0.03, 0.016, SW.trim); }
  out.box(xr + 0.018, deck + gh / 2, 0, 0.036, gh, hw * 2, SW.paint); out.box(xf - 0.018, deck + gh / 2 + 0.05, 0, 0.036, gh + 0.1, hw * 2, SW.paint);
  for (const sg of [1, -1]) out.box(xf - 0.03, deck + 0.55, sg * (hw - 0.05), 0.05, 1.1, 0.05, SW.chassis);
  for (const yy of [1.1, 0.75]) out.box(xf - 0.03, deck + yy, 0, 0.05, 0.05, hw * 2 - 0.05, SW.chassis);
  const Rr = 0.295;
  well(out, t.axR, Rr, Rr + 0.03, 0.3, 0.3);
  for (const sg of [1, -1]) { wheel(out, t.axR, sg * (hw - 0.13), Rr, 0.17, sg, n); wheel(out, t.axR, sg * (hw - 0.33), Rr, 0.17, sg, Math.max(8, n - 4));
    out.box(t.axR, 2 * Rr + 0.07, sg * (hw - 0.22), 0.8, 0.025, 0.42, SW.trim); out.box(xr - 0.01, 0.62, sg * (hw - 0.2), 0.03, 0.1, 0.26, SW.red); }
  out.box(xr + 0.02, 0.5, 0, 0.05, 0.1, hw * 2 - 0.1, SW.trim); out.box(xr - 0.012, 0.62, 0, 0.008, 0.11, 0.44, SW.plate);
  out.box(cx + 0.4, 0.52, 0.55, 0.7, 0.26, 0.3, SW.chassis);
}

// 차 한 종류의 형상 (메시 하나). fine: 촘촘하게 (고화질)
// fine: true 가까이(고화질), false 낮은 화질, 'far' 먼 차용 거친 형상 (같은 아틀라스를 그대로 씀)
export function build(t, fine = true) {
  const S = shape(t), out = new Mesh(), n = fine === 'far' ? 8 : fine ? 18 : 12;
  loft(t, S, out, fine);
  // 옆 거울 (차체 색)
  const mx = t.cab ? t.sg[1] + 0.02 : t.sg[1] - 0.14, my = S.sec(mx).ys + 0.075;
  for (const sg of [1, -1]) { const m = new THREE.SphereGeometry(0.5, 7, 5); m.scale(0.1, 0.12, 0.19); m.translate(mx, my, sg * (S.halfW(mx) + 0.08)); out.geo(m, SW.paint); out.box(mx - 0.042, my, sg * (S.halfW(mx) + 0.08), 0.02, 0.08, 0.14, SW.glass); }
  // 바퀴와 바퀴집
  const zw = (x) => S.halfW(x) - t.tw / 2 - 0.018;
  for (const ax of S.arches) { well(out, ax, t.R, S.ra, zw(ax) - t.tw / 2 - 0.03, S.bot0(ax) + 0.02); for (const sg of [1, -1]) wheel(out, ax, sg * zw(ax), t.R, t.tw, sg, n); }
  if (t.cab) truckBed(out, t, n);
  return { geometry: out.build(), S };
}

// ---------- 아틀라스 그리기: 색(알파 0 = 차체 색)과 거칠기·금속성 두 장을 같은 모양으로 그림
const MT = { paint: [0.3, 0.3], trim: [0.72, 0], rubber: [0.88, 0], glass: [0.035, 0.1], chrome: [0.2, 0.9], lamp: [0.12, 0.3], gloss: [0.1, 0.15], plate: [0.5, 0] };
const orm = (m) => `rgb(0,${Math.round(MT[m][0] * 255)},${Math.round(MT[m][1] * 255)})`;
class Pen {
  constructor(size) {
    const mk = (s) => { const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); g.scale(s / AT, s / AT); return [c, g]; };
    [this.cc, this.g] = mk(size); [this.oc, this.o] = mk(size / 2);
    this.o.fillStyle = orm('paint'); this.o.fillRect(0, 0, AT, AT);
  }
  path(pts, close = true) { for (const c of [this.g, this.o]) { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath(); } return this; }
  circle(x, y, r) { for (const c of [this.g, this.o]) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); } return this; }
  rrect(x, y, w, h, r) { for (const c of [this.g, this.o]) { c.beginPath(); c.roundRect(x, y, w, h, r); } return this; }
  fill(style, m, alpha = 1) { this.g.globalAlpha = alpha; this.g.fillStyle = style; this.g.fill(); this.g.globalAlpha = 1; if (m) { this.o.fillStyle = orm(m); this.o.fill(); } return this; }
  stroke(style, w, m, alpha = 1) { this.g.globalAlpha = alpha; this.g.strokeStyle = style; this.g.lineWidth = w; this.g.lineJoin = 'round'; this.g.stroke(); this.g.globalAlpha = 1; if (m) { this.o.strokeStyle = orm(m); this.o.lineWidth = w; this.o.stroke(); } return this; }
  erase() { this.g.globalCompositeOperation = 'destination-out'; this.g.fill(); this.g.globalCompositeOperation = 'source-over'; this.o.fillStyle = orm('paint'); this.o.fill(); return this; }   // 차체 색으로 되돌림
  grad(x0, y0, x1, y1, stops) { const gr = this.g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, c]) => gr.addColorStop(p, c)); return gr; }
  clip(fn) { this.g.save(); this.g.clip(); fn(); this.g.restore(); return this; }
}
const GLASS = [[0, '#4f6676'], [0.45, '#22303b'], [1, '#10171d']], BLACK = '#0b0c0e', TRIM = '#17181a', CHROME = '#c3c8cc', LAMP = '#dfe7ec', RED = '#b3121a';

function paintAtlas(t, S, size) {
  const P = new Pen(size), { x0, x1, sec, halfW } = S, f = t.front, r = t.rear, sd = t.side;
  const Sx = (x, y) => PJ.side(t, x, y), F = (z, y) => PJ.front(t, z, y), Rv = (z, y) => PJ.rear(t, z, y), T = (x, z) => PJ.top(t, x, z), m2 = PXM;
  const range = (a, b, step) => { const o = []; for (let x = a; x < b - 1e-6; x += step) o.push(x); o.push(b); return o; };
  const glassFill = (pts) => { const ys = pts.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), xs = pts.map((p) => p[0]), xa = Math.min(...xs), xb = Math.max(...xs);
    P.path(pts).fill(P.grad(0, y0, 0, y1, GLASS), 'glass').clip(() => { P.g.fillStyle = 'rgba(255,255,255,.09)'; P.g.beginPath(); const w = (xb - xa) * 0.16; P.g.moveTo(xa + (xb - xa) * 0.3, y0); P.g.lineTo(xa + (xb - xa) * 0.3 + w, y0); P.g.lineTo(xa + (xb - xa) * 0.12 + w, y1); P.g.lineTo(xa + (xb - xa) * 0.12, y1); P.g.fill(); });
    P.path(pts).stroke(BLACK, 2.4, 'gloss'); };
  const sym = (fn) => { fn(1); fn(-1); };

  // ===== 옆모습
  const xsAll = range(x0, x1, 0.04);
  // 아래 검은 몰딩 (SUV는 높게), 바퀴집 테두리
  P.path([...xsAll.map((x) => { const s = sec(x); return Sx(x, s.yb + s.ch); }), Sx(x1, 0), Sx(x0, 0)]).fill(TRIM, 'trim');
  if (sd.arch) for (const a of S.arches) P.circle(...Sx(a, t.R), (S.ra + 0.075) * m2).fill(TRIM, 'trim');
  // 옆유리: 허리선 위 ~ 지붕선 아래. 앞은 A필러(앞유리 기울기), 뒤는 C필러 모양을 따라 좁아짐
  const A = 0.11, Cp = t.hatch || t.cab ? 0 : 0.13, gx = range(t.sg[0], t.sg[1], 0.03).filter((x) => { const tp = Math.min(sec(x).gt, sec(Math.min(x1, x + A)).gt, sec(Math.max(x0, x - Cp)).gt); return tp - sec(x).ys > 0.05; });
  if (gx.length > 2) {
    const topOf = (x) => Math.min(sec(x).gt, sec(Math.min(x1, x + A)).gt, sec(Math.max(x0, x - Cp)).gt) - 0.012, dlo = [...gx.map((x) => Sx(x, sec(x).ys + 0.014)), ...gx.slice().reverse().map((x) => Sx(x, topOf(x)))];
    glassFill(dlo);
    const pil = (x, w, kind) => { const a = Sx(x - w / 2, sec(x).ys + 0.012), b = Sx(x + w / 2, sec(x).gt + 0.02); P.path([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]); if (kind === 'paint') P.erase(); else P.fill(kind === 'fin' ? '#8f959a' : BLACK, kind === 'fin' ? 'chrome' : 'gloss');
      if (kind === 'fin') for (let k = 0; k < 7; k++) { const yy = a[1] + ((b[1] - a[1]) * (k + 0.5)) / 7; P.path([[a[0] + 2, yy], [b[0] - 2, yy - 5]], false).stroke('#d7dbde', 1.4, null); } };
    P.g.save(); P.path(dlo); P.g.clip(); P.o.save(); P.o.clip();
    pil(t.bp, 0.1, 'black'); for (const [px, pw, kind] of sd.pillars) pil(px, pw, kind);
    if (sd.blackA) pil(gx[gx.length - 1] - 0.02, 0.1, 'black');
    P.g.restore(); P.o.restore();
    if (sd.chrome) P.path(gx.map((x) => Sx(x, sec(x).ys + 0.008)), false).stroke(CHROME, 2.6, 'chrome');
  }
  // 문 틈, 손잡이, 어깨선, 주유구
  for (const d of S.doors) { const s = sec(d); P.path([Sx(d, s.yb + s.ch + 0.01), Sx(d, s.ys)], false).stroke('#000', 1.7, null, 0.62); }
  for (const hx of t.cab ? [1.14] : [t.bp + 0.14, S.doors[2] + 0.14]) { const [px, py] = Sx(hx, sec(hx).ys - 0.105);
    if (sd.handle === 'flush') P.rrect(px - 4, py - 3, 38, 6, 2).stroke('#000', 1.1, null, 0.5);
    else { P.rrect(px - 3, py - 2, 36, 8, 3.5).fill('#000', null, 0.3); P.rrect(px - 3, py - 4, 36, 6, 3).fill(sd.handle === 'chrome' ? CHROME : '#fff', sd.handle === 'chrome' ? 'chrome' : null, sd.handle === 'chrome' ? 1 : 0.1); } }
  { const xa = x0 + 0.5, xb = x1 - 0.55; P.path(range(xa, xb, 0.1).map((x) => Sx(x, sec(x).ys - sd.line + 0.03 * ((x - xa) / (xb - xa)))), false).stroke('#000', 2.2, null, 0.16);
    P.path(range(xa, xb, 0.1).map((x) => Sx(x, sec(x).ys - sd.line - 0.012 + 0.03 * ((x - xa) / (xb - xa)))), false).stroke('#fff', 1.6, null, 0.1); }
  if (sd.crease === 'z') { const d0 = S.doors[0], d2 = S.doors[2], ya = S.archY(t.axR + S.ra * 0.3) + 0.06;
    P.path([Sx(d0 + 0.1, sec(d0).yb + sec(d0).ch + 0.1), Sx(t.bp + 0.4, sec(t.bp).ys - 0.2), Sx(d2 - 0.25, sec(d2).ys - 0.08)], false).stroke('#000', 2.2, null, 0.2);
    P.path([Sx(d0 + 0.1, sec(d0).yb + sec(d0).ch + 0.085), Sx(t.bp + 0.4, sec(t.bp).ys - 0.215), Sx(d2 - 0.25, sec(d2).ys - 0.095)], false).stroke('#fff', 1.6, null, 0.14);
    P.path([Sx(t.axR + S.ra * 0.9, ya), Sx(d2 + 0.05, sec(d2).ys - 0.12), Sx(x0 + 0.35, sec(x0 + 0.35).ys - 0.06)], false).stroke('#000', 2, null, 0.18); }
  if (sd.slide) P.path([Sx(t.bp - 1.25, sec(t.bp).ys - 0.035), Sx(t.sg[0] + 0.1, sec(t.sg[0]).ys - 0.035)], false).stroke('#000', 2.2, null, 0.55);
  if (!t.cab) { const [px, py] = Sx(t.axR - 0.1, sec(t.axR).ys - 0.16); P.rrect(px - 13, py - 13, 26, 26, 6).stroke('#000', 1.1, null, 0.35); }
  // 등화가 옆으로 감기는 부분 (앞·뒤 모습과 같은 높이)
  const wrapLamp = (L, front, col) => { if (!L || !L.wrap) return; const xe = front ? x1 : x0, sg = front ? -1 : 1, y0 = L.y0, y1 = L.y1;
    P.path([Sx(xe, y0), Sx(xe, y1), Sx(xe + sg * L.wrap * 0.55, y1), Sx(xe + sg * L.wrap, y1 - (y1 - y0) * 0.25), Sx(xe + sg * L.wrap * 0.7, y0)]).fill(col, 'lamp').stroke(BLACK, 1.6, null, 0.7); };
  wrapLamp(f.lamp, true, f.lamp && f.lamp.dark ? '#15181b' : LAMP); if (f.lamp && f.lamp.amber) P.path([Sx(x1 - f.lamp.wrap, f.lamp.y0), Sx(x1 - f.lamp.wrap, f.lamp.y1), Sx(x1 - f.lamp.wrap * 0.45, f.lamp.y1), Sx(x1 - f.lamp.wrap * 0.45, f.lamp.y0)]).fill('#e58a1f', 'lamp');
  if (f.bar) P.path([Sx(x1, f.bar.y0), Sx(x1, f.bar.y1), Sx(x1 - 0.34, f.bar.y1 + 0.004), Sx(x1 - 0.34, f.bar.y0 + 0.012)]).fill('#f4f7f9', 'lamp');
  if (f.vdrl) P.path([Sx(x1 - 0.02, f.vdrl.y0), Sx(x1 - 0.02, f.vdrl.y1), Sx(x1 - 0.07, f.vdrl.y1), Sx(x1 - 0.07, f.vdrl.y0)]).fill('#f4f7f9', 'lamp');
  if (r.lamp) wrapLamp(r.lamp, false, RED); if (r.bar && r.bar.wrap) wrapLamp({ ...r.bar, wrap: r.bar.wrap }, false, RED);
  if (t.cab) {   // 트럭: 승강 발판, 운전석 뒤 작은 창 구분
    P.path([Sx(1.02, 0.42), Sx(1.02, 0.5), Sx(1.75, 0.5), Sx(1.75, 0.42)]).fill(TRIM, 'trim');
  }

  // ===== 앞모습
  const capT = sec(x1).yt, capB = sec(x1).yb, fw = halfW(x1);
  { const c = sec(t.cowl), w = sec(t.wsTop), yb = c.yt + 0.015, yt2 = w.yt - 0.05; glassFill([F(-c.roofW - 0.02, yb), F(c.roofW + 0.02, yb), F(w.roofW, yt2), F(-w.roofW, yt2)]);
    P.path([F(-c.roofW - 0.04, yb - 0.035), F(c.roofW + 0.04, yb - 0.035), F(c.roofW + 0.02, yb + 0.01), F(-c.roofW - 0.02, yb + 0.01)]).fill(BLACK, 'trim'); }
  if (f.bumper) P.path([F(-t.W / 2, 0), F(t.W / 2, 0), F(t.W / 2, f.bumper), F(-t.W / 2, f.bumper)]).fill(TRIM, 'trim');
  if (f.intake) { const k = f.intake; P.path([F(-k.a, k.y0), F(k.a, k.y0), F(k.b, k.y1), F(-k.b, k.y1)]).fill(BLACK, 'trim'); for (let i = 1; i < 4; i++) { const yy = k.y0 + ((k.y1 - k.y0) * i) / 4; P.path([F(-k.a, yy), F(k.a, yy)], false).stroke('#2c2f33', 1.6, null); } }
  if (f.skid) { const k = f.skid; P.path([F(-k.a, k.y0), F(k.a, k.y0), F(k.a + 0.06, k.y1), F(-k.a - 0.06, k.y1)]).fill(k.chrome ? CHROME : '#8e9499', 'chrome'); }
  if (f.grille) { const k = f.grille, st = k.style, top = [F(-k.b, k.y1), F(k.b, k.y1)], bot = [F(k.a, k.y0), F(-k.a, k.y0)], [gx0, gy1] = F(-Math.max(k.a, k.b), k.y1), [gx1, gy0] = F(Math.max(k.a, k.b), k.y0);
    const outline = st === 'tiger' ? [F(-k.b, k.y1), F(-0.07, k.y1), F(0, k.y1 - 0.025), F(0.07, k.y1), F(k.b, k.y1), F(k.a, k.y0), F(0.07, k.y0), F(0, k.y0 + 0.025), F(-0.07, k.y0), F(-k.a, k.y0)] : [...top, ...bot];
    P.path(outline).fill(st === 'garnish' ? '#1b1d20' : '#0a0b0c', st === 'garnish' ? 'gloss' : 'trim');
    P.g.save(); P.path(outline); P.g.clip();
    if (st === 'mesh') { P.g.fillStyle = 'rgba(190,198,204,.5)'; const d = 11; for (let yy = gy1 + 4, row = 0; yy < gy0; yy += d * 0.62, row++) for (let xx = gx0 + (row % 2 ? d / 2 : 0); xx < gx1; xx += d) { P.g.beginPath(); P.g.moveTo(xx, yy - 2.2); P.g.lineTo(xx + 3.2, yy); P.g.lineTo(xx, yy + 2.2); P.g.lineTo(xx - 3.2, yy); P.g.fill(); } }
    else if (st === 'slat') { P.g.strokeStyle = '#3a3e43'; P.g.lineWidth = 2; for (let yy = gy1 + 6; yy < gy0; yy += 7.5) { P.g.beginPath(); P.g.moveTo(gx0, yy); P.g.lineTo(gx1, yy); P.g.stroke(); } }
    else if (st === 'tiger') { P.g.strokeStyle = '#34383c'; P.g.lineWidth = 1.5; for (let xx = gx0; xx < gx1; xx += 7) { P.g.beginPath(); P.g.moveTo(xx, gy1); P.g.lineTo(xx + 5, gy0); P.g.stroke(); } }
    else if (st === 'jewel') { const d = 15; for (let yy = gy1 + 3, row = 0; yy < gy0 + 6; yy += d * 0.5, row++) for (let xx = gx0 + (row % 2 ? d / 2 : 0); xx < gx1 + d; xx += d) {
        P.g.beginPath(); P.g.moveTo(xx, yy - 3.6); P.g.lineTo(xx + 5.6, yy); P.g.lineTo(xx, yy + 3.6); P.g.lineTo(xx - 5.6, yy); P.g.closePath(); P.g.fillStyle = 'rgba(205,212,218,.62)'; P.g.fill();
        P.g.beginPath(); P.g.moveTo(xx, yy - 3.6); P.g.lineTo(xx + 5.6, yy); P.g.lineTo(xx, yy); P.g.closePath(); P.g.fillStyle = 'rgba(255,255,255,.4)'; P.g.fill(); } }
    else if (st === 'step') { P.g.strokeStyle = '#6c7277'; P.g.lineWidth = 2.2; for (let yy = gy1 + 7, row = 0; yy < gy0; yy += 9, row++) { P.g.beginPath(); for (let xx = gx0, k = 0; xx < gx1; xx += 12, k++) { P.g.moveTo(xx, yy + (k % 2) * 3); P.g.lineTo(xx + 12, yy + (k % 2) * 3); P.g.lineTo(xx + 12, yy + ((k + 1) % 2) * 3); } P.g.stroke(); } }
    else if (st === 'slot') { P.g.strokeStyle = '#5a5f64'; P.g.lineWidth = 2.5; P.g.beginPath(); P.g.moveTo(gx0, (gy0 + gy1) / 2); P.g.lineTo(gx1, (gy0 + gy1) / 2); P.g.stroke(); }
    P.g.restore();
    if (k.chrome || st === 'tiger') P.path(outline).stroke(st === 'tiger' ? '#6d7378' : CHROME, 2.2, 'chrome'); else if (st === 'jewel') P.path(outline).stroke('#2a2d31', 2, null); }
  if (f.vent) sym((s) => P.path([F(s * f.vent.z, f.vent.y0), F(s * (f.vent.z + 0.16), f.vent.y0 + 0.02), F(s * (f.vent.z + 0.13), f.vent.y1), F(s * (f.vent.z + 0.02), f.vent.y1 - 0.06)]).fill(BLACK, 'trim'));
  if (f.fog) sym((s) => { const k = f.fog; P.path([F(s * k.z, k.y0), F(s * (k.z + 0.12), k.y0), F(s * (k.z + 0.12), k.y1), F(s * k.z, k.y1)]).fill('#0d0e10', 'gloss'); P.path([F(s * (k.z + 0.03), k.y0 + 0.03), F(s * (k.z + 0.09), k.y0 + 0.03), F(s * (k.z + 0.09), k.y1 - 0.03), F(s * (k.z + 0.03), k.y1 - 0.03)]).fill('#e9edf0', 'lamp'); });
  if (f.lamp) sym((s) => { const k = f.lamp, out2 = [F(s * k.z0, k.y0 - k.slant), F(s * k.z1, k.y0), F(s * (k.z1 + 0.12), k.y0 + 0.01), F(s * (k.z1 + 0.12), k.y1), F(s * k.z0, k.y1 - k.slant * 0.4)];
    P.path(out2).fill(k.dark ? '#15181b' : '#23272b', 'lamp');
    const n = k.stack ? 3 : 2; for (let i = 0; i < n; i++) { const u0 = (i + 0.14) / n, u1 = (i + 0.86) / n;
      if (k.stack) P.path([F(s * (k.z0 + 0.03), k.y0 + (k.y1 - k.y0) * u0), F(s * (k.z1 - 0.01), k.y0 + (k.y1 - k.y0) * u0), F(s * (k.z1 - 0.01), k.y0 + (k.y1 - k.y0) * u1), F(s * (k.z0 + 0.03), k.y0 + (k.y1 - k.y0) * u1)]).fill(k.dark ? '#59626a' : LAMP, 'lamp');
      else P.path([F(s * (k.z0 + (k.z1 - k.z0) * u0), k.y0 + 0.018), F(s * (k.z0 + (k.z1 - k.z0) * u1), k.y0 + 0.018), F(s * (k.z0 + (k.z1 - k.z0) * u1), k.y1 - 0.022), F(s * (k.z0 + (k.z1 - k.z0) * u0), k.y1 - 0.022)]).fill(k.dark ? '#59626a' : LAMP, 'lamp'); }
    if (!k.dark) P.path([F(s * k.z0, k.y1 - k.slant * 0.4 - 0.004), F(s * (k.z1 + 0.12), k.y1 - 0.004)], false).stroke('#f6f9fb', 2.2, 'lamp');   // 주간주행등
    if (k.amber) P.path([F(s * (k.z1 + 0.02), k.y0), F(s * (k.z1 + 0.12), k.y0 + 0.01), F(s * (k.z1 + 0.12), k.y1), F(s * (k.z1 + 0.02), k.y1)]).fill('#e58a1f', 'lamp');
    P.path(out2).stroke(BLACK, 1.6, null, 0.8); });
  if (f.vdrl) sym((s) => { const k = f.vdrl; P.path([F(s * (k.z - 0.025), k.y0), F(s * k.z, k.y0), F(s * k.z, k.y1), F(s * (k.z - 0.025), k.y1)]).fill('#f6f9fb', 'lamp');
    if (k.t) P.path([F(s * (k.z - 0.16), k.y1 - 0.025), F(s * k.z, k.y1 - 0.025), F(s * k.z, k.y1), F(s * (k.z - 0.16), k.y1)]).fill('#f6f9fb', 'lamp'); });
  if (f.bar) P.path([F(-f.bar.z - 0.1, f.bar.y0 - 0.012), F(f.bar.z + 0.1, f.bar.y0 - 0.012), F(f.bar.z + 0.1, f.bar.y1 + 0.008), F(-f.bar.z - 0.1, f.bar.y1 + 0.008)]).fill('#16181b', 'gloss');   // 가로 등 둘레 검은 띠
  if (f.bar) P.path([F(-f.bar.z, f.bar.y0), F(f.bar.z, f.bar.y0), F(f.bar.z + 0.1, f.bar.y0 + 0.012), F(f.bar.z + 0.1, f.bar.y1 + 0.004), F(f.bar.z, f.bar.y1), F(-f.bar.z, f.bar.y1), F(-f.bar.z - 0.1, f.bar.y1 + 0.004), F(-f.bar.z - 0.1, f.bar.y0 + 0.012)]).fill('#f4f7f9', 'lamp');
  { const s0 = sec(x1 - 0.3); P.path([F(-t.W / 2, 0), F(t.W / 2, 0), F(t.W / 2, s0.yb + s0.ch * 0.8), F(-t.W / 2, s0.yb + s0.ch * 0.8)]).fill(TRIM, 'trim'); }
  { const [px, py] = F(0, f.plateY); P.rrect(px - 50, py - 11, 100, 22, 2.5).fill('#f3f3ee', 'plate').stroke('#30343a', 1.3, null); }

  // ===== 뒷모습
  if (r.cabBack) { const s = sec(x0 + 0.05); P.path([Rv(-0.42, 1.45), Rv(0.42, 1.45), Rv(0.42, 1.78), Rv(-0.42, 1.78)]).fill(P.grad(0, Rv(0, 1.78)[1], 0, Rv(0, 1.45)[1], GLASS), 'glass').stroke(BLACK, 2.2, 'gloss'); void s; }
  else {
    if (r.glass) { const b = sec(t.rgBot), u = sec(t.rgTop), yb = b.yt + 0.03, yt2 = u.yt - 0.07; glassFill([Rv(-b.w + 0.13, yb), Rv(b.w - 0.13, yb), Rv(u.roofW + 0.02, yt2), Rv(-u.roofW - 0.02, yt2)]); P.path([Rv(-0.02, yb), Rv(0.3, yb + 0.03)], false).stroke(BLACK, 2.2, null); }
    { const s0 = sec(x0 + 0.3); P.path([Rv(-t.W / 2, 0), Rv(t.W / 2, 0), Rv(t.W / 2, Math.max(r.black, s0.yb + s0.ch * 0.8)), Rv(-t.W / 2, Math.max(r.black, s0.yb + s0.ch * 0.8))]).fill(TRIM, 'trim'); }
    if (r.skid) P.path([Rv(-0.5, r.skid - 0.06), Rv(0.5, r.skid - 0.06), Rv(0.56, r.skid), Rv(-0.56, r.skid)]).fill('#8e9499', 'chrome');
    if (r.chrome) P.path([Rv(-0.7, r.chrome), Rv(0.7, r.chrome)], false).stroke(CHROME, 2.4, 'chrome');
    sym((s) => { P.path([Rv(s * 0.6, r.black - 0.05), Rv(s * 0.8, r.black - 0.05), Rv(s * 0.8, r.black - 0.02), Rv(s * 0.6, r.black - 0.02)]).fill('#8d1016', 'lamp'); });
    if (r.seam) { P.path([Rv(-halfW(x0) + 0.04, r.seam), Rv(halfW(x0) - 0.04, r.seam)], false).stroke('#000', 1.6, null, 0.5); sym((s) => P.path([Rv(s * (halfW(x0) - 0.05), r.seam), Rv(s * (halfW(x0) - 0.02), sec(x0 + 0.2).ys)], false).stroke('#000', 1.4, null, 0.4)); }
    if (r.bar) { const k = r.bar; P.path([Rv(-k.z - 0.02, k.y0), Rv(k.z + 0.02, k.y0), Rv(k.z + 0.02, k.y1), Rv(-k.z - 0.02, k.y1)]).fill(k.dark ? '#141619' : RED, k.dark ? 'gloss' : 'lamp'); if (!k.dark) P.path([Rv(-k.z, (k.y0 + k.y1) / 2), Rv(k.z, (k.y0 + k.y1) / 2)], false).stroke('#ff5a4d', 1.6, null, 0.9);
      if (k.h) sym((s) => { P.path([Rv(s * (k.z - 0.04), k.y0 - 0.1), Rv(s * (k.z + 0.04), k.y0 - 0.1), Rv(s * (k.z + 0.04), k.y1 + 0.03), Rv(s * (k.z - 0.04), k.y1 + 0.03)]).fill(RED, 'lamp'); P.path([Rv(s * k.z, k.y0 - 0.08), Rv(s * k.z, k.y1 + 0.01)], false).stroke('#ff5a4d', 2, null, 0.9); });
      if (k.ends) sym((s) => P.path([Rv(s * (k.z - 0.12), k.y0 - 0.012), Rv(s * (k.z + 0.02), k.y0 - 0.012), Rv(s * (k.z + 0.02), k.y1 + 0.012), Rv(s * (k.z - 0.12), k.y1 + 0.012)]).fill(RED, 'lamp')); }
    if (r.lamp) sym((s) => { const k = r.lamp;
      if (k.h) { P.path([Rv(s * k.z0, k.y0), Rv(s * (k.z1 + 0.04), k.y0), Rv(s * (k.z1 + 0.04), k.y1), Rv(s * k.z0, k.y1)]).fill('#3a0d10', 'gloss').stroke(BLACK, 1.4, null, 0.7);
        for (const [a, b] of [[k.z0 + 0.02, k.z0 + 0.07], [k.z1 - 0.05, k.z1]]) P.path([Rv(s * a, k.y0 + 0.015), Rv(s * b, k.y0 + 0.015), Rv(s * b, k.y1 - 0.015), Rv(s * a, k.y1 - 0.015)]).fill('#ff4a3d', 'lamp');
        P.path([Rv(s * k.z0, (k.y0 + k.y1) / 2 - 0.014), Rv(s * k.z1, (k.y0 + k.y1) / 2 - 0.014), Rv(s * k.z1, (k.y0 + k.y1) / 2 + 0.014), Rv(s * k.z0, (k.y0 + k.y1) / 2 + 0.014)]).fill('#ff4a3d', 'lamp'); return; }
      if (k.twin) { for (const [a, b] of [[k.z0, k.z0 + (k.z1 - k.z0) * 0.42], [k.z0 + (k.z1 - k.z0) * 0.58, k.z1]]) { P.path([Rv(s * a, k.y0), Rv(s * b, k.y0), Rv(s * b, k.y1), Rv(s * a, k.y1)]).fill(RED, 'lamp').stroke(BLACK, 1.4, null, 0.7); P.path([Rv(s * (a + b) / 2, k.y0 + 0.02), Rv(s * (a + b) / 2, k.y1 - 0.02)], false).stroke('#ff5a4d', 2, null, 0.9); } }
      else { const o2 = [Rv(s * k.z0, k.y0), Rv(s * (k.z1 + 0.1), k.y0), Rv(s * (k.z1 + 0.1), k.y1), Rv(s * k.z0, k.y1)]; P.path(o2).fill(RED, 'lamp'); P.path([Rv(s * (k.z0 + 0.03), k.y1 - 0.025), Rv(s * (k.z1 + 0.06), k.y1 - 0.025)], false).stroke('#ff5a4d', 2.2, null, 0.9);
        P.path([Rv(s * (k.z0 + 0.04), k.y0 + 0.012), Rv(s * (k.z0 + 0.16), k.y0 + 0.012), Rv(s * (k.z0 + 0.16), k.y0 + 0.04), Rv(s * (k.z0 + 0.04), k.y0 + 0.04)]).fill('#e8ecef', 'lamp', 0.85); P.path(o2).stroke(BLACK, 1.4, null, 0.7); } });
    { const [px, py] = Rv(0, r.plateY); P.rrect(px - 56, py - 15, 112, 30, 4).fill('#000', null, 0.32); P.rrect(px - 50, py - 11, 100, 22, 2.5).fill('#f3f3ee', 'plate').stroke('#30343a', 1.3, null); }
  }

  // ===== 윗모습: 앞유리(와이퍼), 뒷유리, 선루프, 지붕 레일, 보닛 선
  { const xw = range(t.wsTop, t.cowl, 0.06); glassFill([...xw.map((x) => T(x, sec(x).roofW + (x > t.cowl - 0.1 ? 0.02 : 0))), ...xw.slice().reverse().map((x) => T(x, -sec(x).roofW - (x > t.cowl - 0.1 ? 0.02 : 0)))]);
    const c = sec(t.cowl); P.path([T(t.cowl - 0.02, -c.roofW - 0.03), T(t.cowl - 0.02, c.roofW + 0.03), T(t.cowl + 0.07, c.roofW + 0.03), T(t.cowl + 0.07, -c.roofW - 0.03)]).fill(BLACK, 'trim');
    for (const z of [-0.1, 0.42]) P.path([T(t.cowl - 0.01, z), T(t.cowl - 0.05, z - 0.5)], false).stroke('#060708', 2, null); }
  if (t.rgTop !== t.rgBot) { const xr = range(t.rgBot + 0.03, t.rgTop, 0.06); glassFill([...xr.map((x) => T(x, sec(x).roofW)), ...xr.slice().reverse().map((x) => T(x, -sec(x).roofW))]); }
  if (t.roof.sunroof) { const [len, w] = t.roof.sunroof, a = T(t.wsTop - 0.14 - len, -w), b = T(t.wsTop - 0.14, w); P.rrect(a[0], a[1], b[0] - a[0], b[1] - a[1], 7).fill(P.grad(a[0], 0, b[0], 0, [[0, '#10161b'], [1, '#2c3a45']]), 'glass').stroke(BLACK, 2, 'gloss'); }
  if (t.roof.rails) sym((s) => P.path(range(t.rgTop + 0.2, t.wsTop - 0.15, 0.15).map((x) => T(x, s * (sec(x).roofW - 0.05))), false).stroke('#16171a', 5, 'trim'));
  if (!t.cab) { sym((s) => P.path([T(t.cowl + 0.08, s * (sec(t.cowl).w - 0.16)), T(x1 - 0.2, s * (halfW(x1 - 0.2) - 0.2))], false).stroke('#000', 1.6, null, 0.16)); P.path(range(-1, 1, 0.1).map((k) => T(x1 - 0.14 - 0.05 * (1 - k * k), k * (fw + 0.04))), false).stroke('#000', 1.4, null, 0.3);
    if (!t.hatch) P.path(range(-1, 1, 0.1).map((k) => T(t.rgBot - 0.06, k * (sec(t.rgBot).w - 0.12))), false).stroke('#000', 1.4, null, 0.3);
    const [ax2, ay2] = T(t.rgTop + 0.3, 0); P.g.beginPath(); P.g.ellipse(ax2, ay2, 10, 3, 0, 0, Math.PI * 2); P.g.fillStyle = '#0c0d0e'; P.g.fill(); }
  void capT; void capB;

  // ===== 휠: 타이어 + 림 + 살
  { const [cx, cy, pr] = AX.wheel, w = t.wheel, rimR = pr * (1 - 0.105 / t.R);
    P.path([[cx - 112, cy - 112], [cx + 112, cy - 112], [cx + 112, cy + 112], [cx - 112, cy + 112]]).fill('#0a0a0b', 'rubber'); P.circle(cx, cy, pr + 2).fill('#0e0e0f', 'rubber'); P.circle(cx, cy, pr * 0.93).stroke('#1c1c1e', 2, null); P.circle(cx, cy, rimR + 3).stroke('#060607', 3, null);
    P.circle(cx, cy, rimR).fill(w.style === 'steel' ? '#b9bdc0' : '#0d0e10', w.style === 'steel' ? 'chrome' : 'gloss');
    const metal = P.g.createRadialGradient(cx - rimR * 0.3, cy - rimR * 0.35, rimR * 0.1, cx, cy, rimR); metal.addColorStop(0, w.dark ? '#8e9499' : '#eef1f3'); metal.addColorStop(1, w.dark ? '#33373b' : '#9aa0a5');
    const spoke = (a0, a1, r0, r1, wd) => { const c0 = (a0 + a1) / 2, p = (a, rr) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; P.path([p(c0 - wd * 1.6, r0), p(c0 + wd * 1.6, r0), p(a1, r1), p(a0, r1)]).fill(metal, 'chrome'); };
    if (w.style === 'steel') { for (let k = 0; k < w.n; k++) { const a = (k * 2 * Math.PI) / w.n; P.circle(cx + rimR * 0.62 * Math.cos(a), cy + rimR * 0.62 * Math.sin(a), rimR * 0.13).fill('#101113', 'trim'); } }
    else if (w.style === 'cover') { P.circle(cx, cy, rimR - 2).fill(metal, 'chrome'); for (let k = 0; k < w.n; k++) { const a = (k * 2 * Math.PI) / w.n; P.path([[cx + rimR * 0.3 * Math.cos(a - 0.12), cy + rimR * 0.3 * Math.sin(a - 0.12)], [cx + rimR * 0.86 * Math.cos(a - 0.2), cy + rimR * 0.86 * Math.sin(a - 0.2)], [cx + rimR * 0.86 * Math.cos(a + 0.2), cy + rimR * 0.86 * Math.sin(a + 0.2)], [cx + rimR * 0.3 * Math.cos(a + 0.12), cy + rimR * 0.3 * Math.sin(a + 0.12)]]).fill('#17181a', 'trim'); } }
    else for (let k = 0; k < w.n; k++) { const a = (k * 2 * Math.PI) / w.n, wd = w.style === 'wide' ? 0.2 : w.style === 'multi' ? 0.07 : 0.1;
      if (w.style === 'twin') { spoke(a - wd * 1.9, a - wd * 0.4, rimR * 0.18, rimR * 0.97, wd * 0.5); spoke(a + wd * 0.4, a + wd * 1.9, rimR * 0.18, rimR * 0.97, wd * 0.5); } else spoke(a - wd, a + wd, rimR * 0.18, rimR * 0.97, wd); }
    P.circle(cx, cy, rimR).stroke(w.dark ? '#5b6166' : '#d3d7da', 3.2, 'chrome'); P.circle(cx, cy, rimR * 0.2).fill(w.dark ? '#4a4f54' : '#c9cdd0', 'chrome'); P.circle(cx, cy, rimR * 0.2).stroke('#000', 1, null, 0.5); }

  // ===== 단색 칸
  const swatch = (i, col, m) => { const [px, py] = swPx(i); P.path([[px - 26, py - 18], [px + 26, py - 18], [px + 26, py + 18], [px - 26, py + 18]]); if (col) P.fill(col, m); };
  swatch(SW.dark, '#0a0a0b', 'rubber'); swatch(SW.trim, TRIM, 'trim'); swatch(SW.deck, '#4b4f52', 'trim'); swatch(SW.red, RED, 'lamp'); swatch(SW.plate, '#f3f3ee', 'plate'); swatch(SW.chassis, '#18191b', 'trim'); swatch(SW.glass, '#141a20', 'glass');

  const tex = (c, srgb) => { const x = new THREE.CanvasTexture(c); if (srgb) { x.colorSpace = THREE.SRGBColorSpace; x.premultiplyAlpha = true; } x.anisotropy = 8; return x; };
  return { map: tex(P.cc, true), orm: tex(P.oc, false) };
}

// 차 한 종류: 형상 + 아틀라스 + 재질. hq: 촘촘한 형상·1024 아틀라스, env: 반사에 쓸 환경 지도
export function make(t, { hq = true, env = null, onLoad = null } = {}) {
  const { geometry, S } = build(t, hq), { map, orm: ormTex } = paintAtlas(t, S, hq ? 1024 : 512); void onLoad;
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, map, roughnessMap: ormTex, metalnessMap: ormTex, roughness: 1, metalness: 1, envMap: env, envMapIntensity: 1.1 });
  // 이미지 알파가 0인 곳은 차체 색(인스턴스 색), 1인 곳은 이미지 색. 알파는 미리 곱해 둠 (가장자리 번짐 방지)
  material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '').replace('#include <color_fragment>', `#include <color_fragment>
    #ifdef USE_MAP
    { vec4 vt = texture2D( map, vMapUv ); diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - vt.a ) + vt.rgb; }
    #endif`); };
  material.customProgramCacheKey = () => 'veh';
  const farGeometry = build(t, 'far').geometry;   // 먼 차: 같은 재질·아틀라스, 단면만 성김 (판과 달리 어느 각도에서도 방향이 맞음)
  return { geometry, farGeometry, material, textures: [map, ormTex], triangles: geometry.attributes.position.count / 3, farTriangles: farGeometry.attributes.position.count / 3 };
}
