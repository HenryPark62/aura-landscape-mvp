"""수종별 수목 형상 만들기 (조경 에셋 v3의 수목 제작 방식: 가지 골격 + 잎 카드).

  python tools/make_trees.py            →  static/models/trees/<key>.glb, species.json

- 형상만 만든다 (줄기·가지 메시 'bark', 잎 카드 메시 'card'). 텍스처는 넣지 않고, 화면에서
  static/models/hdec의 수목 4종(소나무·팽나무·메타세쿼이아·다간형 교목) 재질을 빌려 색만 입힌다 (static/glb.js)
- 단위 m, Y축 위, 원점은 줄기 밑동. 난수는 수종마다 고정 시드라 다시 만들어도 같은 모양
- 수종의 일반 수형을 따른 추정 형상이다 (실측 아님). 크기는 화면에서 도면의 수고·수관폭에 맞춘다
- 필요: numpy. 만든 뒤 용량 줄이기(선택):
    npx @gltf-transform/cli meshopt in.glb out.glb
"""
from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "models" / "trees"
UP = np.array([0, 0, 1.0])
GOLD = 2.39996   # 황금각: 가지를 줄기 둘레에 고르게 돌려 붙임


# ------------------------------------------------------------ 도형 (작업 좌표는 Z축 위, 내보낼 때 Y축 위로)
def norm(v):
    return v / max(1e-9, np.linalg.norm(v))


def frames(path):
    t = np.gradient(path, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]
    n = np.zeros_like(t); b = np.zeros_like(t)
    ref = UP if abs(t[0][2]) < 0.9 else np.array([1.0, 0, 0])
    n[0] = norm(np.cross(ref, t[0])); b[0] = np.cross(t[0], n[0])
    for i in range(1, len(path)):
        v = n[i - 1] - t[i] * np.dot(n[i - 1], t[i]); m = np.linalg.norm(v)
        n[i] = v / m if m > 1e-8 else n[i - 1]; b[i] = np.cross(t[i], n[i])
    return t, n, b


def tube(path, radii, sides):
    """줄기·가지: 둘레 이음매를 겹친 관. UV는 둘레 0~1, 길이 방향 m"""
    path = np.asarray(path, float); n = len(path)
    radii = np.full(n, radii, float) if np.isscalar(radii) else np.asarray(radii, float)
    _, N, B = frames(path)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    ang = np.linspace(0, 2 * np.pi, sides + 1)
    ring = np.cos(ang)[None, :, None] * N[:, None, :] + np.sin(ang)[None, :, None] * B[:, None, :]
    V = (path[:, None, :] + radii[:, None, None] * ring).reshape(-1, 3)
    NO = ring.reshape(-1, 3)
    UV = np.stack([np.tile(np.linspace(0, max(1, round(2 * np.pi * radii[0] / 0.8)), sides + 1), n), np.repeat(d, sides + 1)], 1)
    F = []
    for i in range(n - 1):
        for k in range(sides):
            a = i * (sides + 1) + k; c = a + sides + 1
            F += [[a, a + 1, c + 1], [a, c + 1, c]]
    return V, np.array(F), UV, NO


class Soup:
    def __init__(self):
        self.V, self.F, self.UV, self.N, self.n = [], [], [], [], 0

    def add(self, V, F, UV, N):
        self.V.append(V); self.F.append(np.asarray(F) + self.n); self.UV.append(UV); self.N.append(N); self.n += len(V)

    def get(self):
        return np.vstack(self.V), np.vstack(self.F), np.vstack(self.UV), np.vstack(self.N)


def limb(rng, p0, d0, L, nseg, curl=0.0, wander=0.08, flat=None):
    pts = [np.asarray(p0, float)]; d = norm(np.asarray(d0, float))
    for _ in range(nseg):
        d = d + UP * curl / nseg + rng.normal(size=3) * wander
        if flat is not None:
            d[2] *= flat
        d = norm(d); pts.append(pts[-1] + d * L / nseg)
    return np.array(pts)


def along(pts, f):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; x = f * d[-1]
    i = min(len(pts) - 2, max(0, np.searchsorted(d, x, side="right") - 1))
    t = (x - d[i]) / max(1e-9, d[i + 1] - d[i]); dr = pts[i + 1] - pts[i]
    return pts[i] + dr * t, norm(dr), d[-1]


def child_dir(rng, pdir, ang_deg, az):
    a = np.cross(pdir, UP); a = norm(a) if np.linalg.norm(a) > 1e-6 else np.array([1.0, 0, 0]); b = np.cross(pdir, a)
    side = np.cos(az) * a + np.sin(az) * b; t = np.radians(ang_deg)
    return np.cos(t) * pdir + np.sin(t) * side


class Tree:
    def __init__(self, seed):
        self.rng = np.random.default_rng(seed); self.bark = Soup(); self.cards = Soup(); self.tips = []

    def tube(self, pts, r0, r1, sides):
        self.bark.add(*tube(pts, np.linspace(r0, r1, len(pts)), sides))

    def grow(self, pts, r0, r1, level, spec):
        sides = [9, 6, 5, 4, 4][min(level, 4)]
        if r0 > 0.012:
            self.tube(pts, r0, r1, sides)
        if level >= len(spec):
            for f in (0.5, 1.0):
                p, d, _ = along(pts, f); self.tips.append((p, d))
            return
        sp = spec[level]; n = sp["n"]; L = along(pts, 1)[2]; st = sp.get("start", 0.3)
        for j in range(n):
            f = st + (1 - st) * (j + self.rng.random() * 0.8) / n
            p, d, _ = along(pts, f); cd = child_dir(self.rng, d, self.rng.uniform(*sp["ang"]), j * GOLD + self.rng.random())
            cl = L * self.rng.uniform(*sp["len"]) * (1.15 - 0.5 * f); rr = (r0 + (r1 - r0) * f) * sp.get("rk", 0.62)
            cp = limb(self.rng, p, cd, cl, sp.get("seg", 4), sp.get("curl", 0.3), sp.get("wander", 0.1), sp.get("flat"))
            self.grow(cp, rr, rr * 0.35, level + 1, spec)
        p, d, _ = along(pts, 1.0); self.tips.append((p, d))

    def card(self, p, d, size, rect=(0, 0, 1, 1), cross=True, aspect=1.0, roll=None):
        """잎 카드: p에서 d 방향으로 size만큼 뻗는 사각형. cross면 직각으로 한 장 더"""
        d = norm(np.asarray(d, float)); a = norm(np.cross(d, UP if abs(d[2]) < 0.95 else np.array([1.0, 0, 0])))
        r = self.rng.random() * np.pi if roll is None else roll; b = np.cross(d, a); u = np.cos(r) * a + np.sin(r) * b
        for uu in ([u, np.cross(d, u)] if cross else [u]):
            c = p - d * size * 0.06; w = size * aspect; x0, y0, x1, y1 = rect
            V = np.array([c - uu * w / 2, c + uu * w / 2, c + uu * w / 2 + d * size, c - uu * w / 2 + d * size])
            self.cards.add(V, [[0, 1, 2], [0, 2, 3]], np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), np.zeros((4, 3)))

    def leaf(self, spread=0.3, lift=0.25, size=(0.7, 1.0), extra=0.75):
        """가지 끝마다 잎 카드 두 다발"""
        rng = self.rng
        for p, d in self.tips:
            self.card(p, d + UP * lift + rng.normal(size=3) * spread, rng.uniform(*size))
            self.card(p + rng.normal(size=3) * 0.2 * size[1], d + rng.normal(size=3) * 0.5, rng.uniform(*size) * extra)
            self.card(p - d * size[0] * 0.45 + rng.normal(size=3) * 0.25 * size[1], d * 0.4 + rng.normal(size=3) * 0.7, rng.uniform(*size) * extra)   # 안쪽을 채우는 다발

    def done(self):
        bV, bF, bUV, bN = self.bark.get(); cV, cF, cUV, _ = self.cards.get()
        # 잎 법선은 수관 중심에서 바깥쪽 + 위쪽: 카드가 서로 다른 방향을 봐도 덩어리처럼 빛을 받음
        ctr = np.array([cV[:, 0].mean(), cV[:, 1].mean(), cV[:, 2].min() + (cV[:, 2].max() - cV[:, 2].min()) * 0.35])
        cN = cV - ctr; cN /= np.maximum(1e-9, np.linalg.norm(cN, axis=1))[:, None]; cN = cN * 0.75 + UP * 0.25
        cN /= np.linalg.norm(cN, axis=1)[:, None]
        return {"bark": (bV, bF, bUV, bN), "card": (cV, cF, cUV, cN)}


# ------------------------------------------------------------ 수형
def conifer(seed, H=8.0, R=1.9, whorls=15, per=5, power=0.85, low=0.12, el=(-12, 38), card=(1.0, 1.5), flat=True, trunk=0.02):
    """원뿔형 침엽수: 곧은 줄기에 층층이 돌려난 가지, 가지 양쪽에 잎 다발"""
    T = Tree(seed); rng = T.rng
    T.tube(np.array([(0.015 * np.sin(z), 0.015 * np.cos(z * 1.3), z) for z in np.linspace(0, H, 12)]), H * trunk, 0.02, 9)
    T.tube(np.array([(0, 0, -0.02), (0, 0, H * 0.04)]), H * trunk * 1.5, H * trunk, 9)
    k = 0
    for w, z in enumerate(np.linspace(H * low, H * 0.96, whorls)):
        f = (z - H * low) / (H * (0.96 - low)); L = R * (1 - f) ** power + R * 0.08
        for j in range(per if f < 0.85 else 3):
            az = k * GOLD + rng.normal() * 0.15; k += 1; e = np.radians(el[0] + (el[1] - el[0]) * f + rng.normal() * 5)
            d = np.array([np.cos(az) * np.cos(e), np.sin(az) * np.cos(e), np.sin(e)]); zz = z + rng.normal() * H * 0.008
            bp = limb(rng, (0, 0, zz), d, L, 4, 0.18, 0.04); T.tube(bp, 0.02 * (1 - f) + 0.008, 0.004, 4)
            n = max(3, int(L / (card[1] * 0.3)))
            for i in range(n):
                p, dd, _ = along(bp, 0.25 + 0.75 * i / max(1, n - 1)); side = norm(np.cross(dd, UP)); sgn = 1 if i % 2 else -1
                size = rng.uniform(*card) * (1.05 - 0.5 * f) * (0.55 + 0.45 * L / R)
                T.card(p, dd * 0.75 + side * sgn * 0.7 + UP * rng.uniform(-0.1, 0.25), size, cross=not flat, roll=rng.uniform(-0.45, 0.45) if flat else None)
            T.card(bp[-1], along(bp, 1)[1] + UP * 0.15, rng.uniform(*card) * (1.0 - 0.45 * f) * 0.9)
    for q in range(3):
        T.card(np.array([0, 0, H * 0.9]), UP + rng.normal(size=3) * 0.12, card[0] * 0.7, roll=q * 1.05)
    return T.done()


def column(seed, H=3.0, R=0.6, n=60, card=(0.5, 0.75)):
    """원주형 상록수 (선주목): 위로 선 짧은 가지가 빽빽함"""
    T = Tree(seed); rng = T.rng
    T.tube(np.array([(0, 0, 0), (0.01, 0, H * 0.5), (0, 0.01, H * 0.95)]), H * 0.022, 0.012, 7)
    for i, z in enumerate(np.linspace(H * 0.08, H * 0.9, n)):
        f = (z - H * 0.08) / (H * 0.82); az = i * GOLD; rr = R * (0.55 + 0.45 * np.sin(np.pi * min(1, f * 1.25 + 0.08)) ** 0.7) * (1 - 0.55 * max(0, f - 0.55) / 0.45)
        e = np.radians(rng.uniform(48, 70)); d = np.array([np.cos(az) * np.cos(e), np.sin(az) * np.cos(e), np.sin(e)])
        bp = limb(rng, (0, 0, z), d, rr / np.cos(e) * 0.8, 3, 0.25, 0.04); T.tube(bp, 0.012, 0.004, 4)
        for g in (0.55, 1.0):
            p, dd, _ = along(bp, g); T.card(p, dd + UP * 0.5 + rng.normal(size=3) * 0.2, rng.uniform(*card))
    T.card(np.array([0, 0, H * 0.82]), UP, card[1] * 0.9)
    return T.done()


def broad(seed, H=9.0, W=8.0, trunk_h=0.28, limbs=5, tilt=0.75, curl=0.9, r0=0.035, levels=2, card=(1.0, 1.5), flat=None):
    """넓게 퍼지는 활엽수: 짧은 줄기에서 굵은 가지가 벌어져 둥근 수관"""
    T = Tree(seed); rng = T.rng; th = H * trunk_h; tr = H * r0
    T.tube(np.array([(0, 0, 0), (0.02, 0, th * 0.5), (0, 0.02, th * 1.05)]), tr, tr * 0.8, 10)
    T.tube(np.array([(0, 0, -0.02), (0, 0, th * 0.12)]), tr * 1.5, tr, 10)
    spec = [dict(n=4, ang=(30, 52), len=(0.5, 0.66), start=0.3, curl=0.4, seg=4), dict(n=3, ang=(30, 55), len=(0.5, 0.7), start=0.25, curl=0.25, seg=3, flat=flat),
            dict(n=3, ang=(30, 55), len=(0.5, 0.7), start=0.2, curl=0.2, seg=3)][:levels]
    L = np.hypot(W * 0.36, (H - th) * 0.62)
    for k in range(limbs):
        az = k * 2 * np.pi / limbs + rng.normal() * 0.2
        T.grow(limb(rng, (0, 0, th), np.array([np.cos(az) * tilt, np.sin(az) * tilt, 1.0]), L * rng.uniform(0.9, 1.1), 6, curl, 0.06, flat), tr * 0.58, tr * 0.14, 0, spec)
    T.leaf(size=card)
    return T.done()


def oval(seed, H=8.0, W=5.0, clear=0.25, n=11, ang=(42, 62), r0=0.03, card=(0.9, 1.3), top=1.0):
    """가운데 줄기가 선 타원형 활엽수: 줄기를 따라 비스듬히 올라가는 가지"""
    T = Tree(seed); rng = T.rng; tr = H * r0
    lead = np.array([(0.03 * np.sin(z * 0.8), 0.03 * np.cos(z * 0.6), z) for z in np.linspace(0, H * 0.86, 10)])
    T.tube(lead, tr, tr * 0.15, 10); T.tube(np.array([(0, 0, -0.02), (0, 0, H * 0.035)]), tr * 1.45, tr, 10)
    spec = [dict(n=4, ang=(30, 55), len=(0.5, 0.7), start=0.25, curl=0.3, seg=3)]
    for i in range(n):
        f = i / (n - 1); z = H * (clear + (0.82 - clear) * f); az = i * GOLD + rng.normal() * 0.2
        L = W * 0.5 * (0.55 + 0.45 * np.sin(np.pi * (0.12 + 0.8 * f))) * (top if f > 0.7 else 1.0)
        p, d, _ = along(lead, z / (H * 0.86))
        T.grow(limb(rng, p, child_dir(rng, d, rng.uniform(*ang), az), L * rng.uniform(0.9, 1.1), 5, 0.45, 0.06), tr * (0.42 - 0.2 * f), tr * 0.08, 0, spec)
    T.tips.append((lead[-1], UP))
    T.leaf(size=card)
    return T.done()


def multistem(seed, H=5.0, W=4.5, stems=5, lean=0.28, r0=0.065, flat=None, card=(0.7, 1.0), n0=4, curl=0.25, start=0.4):
    """밑동에서 여러 줄기가 갈라지는 작은 교목"""
    T = Tree(seed); rng = T.rng
    spec = [dict(n=n0, ang=(30, 52), len=(0.36, 0.52), start=start, curl=0.4, seg=4, rk=0.55, flat=flat), dict(n=3, ang=(30, 55), len=(0.5, 0.7), start=0.2, curl=0.2, seg=3, flat=flat)]
    k = lean * W / 4.5
    for i in range(stems):
        az = i * 2 * np.pi / stems + rng.normal() * 0.25
        T.grow(limb(rng, (0.1 * np.cos(az), 0.1 * np.sin(az), 0), np.array([np.cos(az) * k, np.sin(az) * k, 1.0]), H * rng.uniform(0.84, 0.98), 8, curl, 0.035), r0, r0 * 0.3, 0, spec)
    T.leaf(size=card, lift=0.15 if flat else 0.25)
    return T.done()


def tallpine(seed, H=11.0, W=5.2, clear=0.55, lean=0.07, n=8):
    """키 큰 소나무 (군식 적송): 휘며 비스듬히 오른 긴 줄기, 아래 절반은 가지 없이 맨 줄기.
    수관은 층층이 뜬 납작한 잎 판(구름 모양): 거의 수평인 가지 끝마다 넓고 얇은 판, 층 사이는 비어 하늘이 보임"""
    T = Tree(seed); rng = T.rng; tr = H * 0.021
    ph = rng.uniform(0, 6.28)
    trunk = np.array([(lean * H * t + 0.18 * np.sin(t * 5.0 + ph), 0.22 * np.sin(t * 3.7 + ph * 0.5), t * H * 0.96) for t in np.linspace(0, 1, 16)])
    T.tube(trunk, tr, tr * 0.18, 10)
    T.tube(np.array([(0, 0, -0.02), (0, 0, H * 0.03)]), tr * 1.4, tr, 10)
    pads = []                                                # (가운데, 반지름)
    for i in range(n):
        f = i / (n - 1); z = H * (clear + (0.9 - clear) * f); az = i * GOLD + rng.normal() * 0.3
        L = W * 0.5 * (1.0 - 0.5 * f) * rng.uniform(0.8, 1.1)
        p, d, _ = along(trunk, z / (H * 0.96))
        e = np.radians(rng.uniform(4, 16)); dd = np.array([np.cos(az) * np.cos(e), np.sin(az) * np.cos(e), np.sin(e)])
        pts = limb(rng, p, dd, L, 5, 0.25, 0.04, 0.5)
        T.grow(pts, tr * (0.5 - 0.25 * f), tr * 0.1, 0, [])
        R = (0.85 + 0.75 * (1 - f)) * rng.uniform(0.85, 1.1)
        pads.append((pts[-1] + UP * 0.12, R))
        if L > 2.2:                                          # 긴 아래 가지는 중간에 작은 판 하나 더
            pads.append((along(pts, 0.5)[0] + UP * 0.15, R * 0.6))
    pads.append((trunk[-1] + UP * 0.05, 1.35))               # 꼭대기 판
    for c, R in pads:
        for q in range(int(14 + 16 * R)):
            ang = rng.uniform(0, 2 * np.pi); rr = R * np.sqrt(rng.random()) * 0.5
            o = c + np.array([np.cos(ang) * rr, np.sin(ang) * rr, rng.normal() * 0.07])
            a2 = ang + rng.normal() * 0.5; dh = norm(np.array([np.cos(a2), np.sin(a2), rng.uniform(-0.06, 0.1)]))
            sz = R * rng.uniform(0.55, 0.8)
            T.card(o - dh * sz * 0.35, dh, sz, cross=False, roll=0.0, aspect=0.9)              # 윗면: 수평 판
            if q % 2 == 0:                                                                       # 옆 두께: 낮은 세로 판
                T.card(o - dh * sz * 0.35 - UP * 0.12, dh, sz * 0.9, cross=False, roll=np.pi / 2, aspect=0.5)
        for q in range(3):                                   # 가운데가 살짝 봉긋하게
            dh = norm(np.r_[rng.normal(size=2), 0.0])
            T.card(c + UP * 0.08 - dh * R * 0.25, norm(dh + UP * 0.35), R * 0.55, cross=False, roll=0.0, aspect=0.9)
    return T.done()


# ------------------------------------------------------------ 수종 목록
# bark·card: 재질을 빌릴 기존 수목 (pine 소나무, hackberry 팽나무, metasequoia 메타세쿼이아, multistem 다간형 교목)
# tint: 잎 색 (기존 잎 텍스처에 곱함). names: 도면 수종 이름에 이 글자가 들어 있으면 이 형상
SPECIES = [
    dict(key="fir", names=["전나무", "구상나무", "가문비", "독일가문비"], evergreen=True, bark="metasequoia", card="pine", tint=[0.62, 0.8, 0.66],
         make=lambda: conifer(11, H=8.0, R=1.75, whorls=19, per=6, power=0.95, el=(-10, 34), card=(0.7, 1.0))),
    dict(key="strobus", names=["스트로브잣나무", "잣나무", "섬잣나무", "백송"], evergreen=True, bark="metasequoia", card="pine", tint=[0.8, 0.98, 0.92],
         make=lambda: conifer(12, H=8.0, R=2.3, whorls=13, per=6, power=0.75, el=(-2, 42), card=(0.95, 1.35), flat=False)),
    dict(key="yew", names=["선주목", "주목", "측백", "향나무", "에메랄드"], evergreen=True, bark="pine", card="pine", tint=[0.5, 0.68, 0.5],
         make=lambda: column(13, H=3.0, R=0.62)),
    dict(key="pagoda", names=["회화나무", "물푸레", "튤립나무", "대왕참나무", "참나무"], bark="hackberry", card="multistem", tint=[0.88, 1.0, 0.72],
         make=lambda: broad(21, H=9.0, W=8.0, trunk_h=0.3, limbs=5, tilt=0.6, curl=1.0, card=(1.1, 1.6))),
    dict(key="cherry", names=["왕벚나무", "벚나무", "산벚"], bark="hackberry", card="hackberry", tint=[0.86, 0.96, 0.7],
         make=lambda: broad(22, H=6.5, W=9.0, trunk_h=0.24, limbs=6, tilt=1.15, curl=0.55, card=(1.0, 1.5))),
    dict(key="horsechestnut", names=["칠엽수", "마로니에", "목련"], bark="hackberry", card="hackberry", tint=[0.68, 0.85, 0.58],
         make=lambda: oval(23, H=9.0, W=6.2, clear=0.24, n=12, card=(1.2, 1.7))),
    dict(key="fringe", names=["이팝나무", "때죽나무", "쪽동백"], bark="hackberry", card="multistem", tint=[0.92, 1.0, 0.84],
         make=lambda: oval(24, H=7.0, W=5.6, clear=0.28, n=10, ang=(48, 68), card=(0.95, 1.35))),
    dict(key="katsura", names=["계수나무", "자작나무", "은행나무"], bark="multistem", card="multistem", tint=[0.84, 1.0, 0.66],
         make=lambda: oval(25, H=8.0, W=4.4, clear=0.2, n=12, ang=(36, 52), card=(0.8, 1.15), top=0.8)),
    dict(key="acer", names=["복자기", "중국단풍", "신나무"], bark="hackberry", card="multistem", tint=[0.8, 0.95, 0.6],
         make=lambda: oval(26, H=6.5, W=4.6, clear=0.26, n=9, card=(0.85, 1.2))),
    dict(key="quince", names=["모과나무", "감나무", "대추나무"], bark="multistem", card="hackberry", tint=[0.8, 0.94, 0.62],
         make=lambda: oval(27, H=5.5, W=3.8, clear=0.3, n=8, ang=(38, 58), card=(0.8, 1.1))),
    dict(key="maple", names=["청단풍", "단풍나무", "당단풍"], bark="multistem", card="multistem", tint=[0.86, 1.06, 0.58],
         make=lambda: multistem(31, H=4.8, W=5.0, stems=4, lean=0.36, flat=0.6, card=(0.75, 1.05), n0=4)),
    dict(key="maple_red", file="maple", names=["홍단풍", "적단풍", "노무라단풍"], bark="multistem", card="multistem", tint=[2.4, 0.2, 0.3]),
    dict(key="dogwood", names=["산딸나무", "층층나무", "꽃산딸"], bark="multistem", card="hackberry", tint=[0.82, 0.98, 0.66],
         make=lambda: multistem(32, H=5.2, W=4.6, stems=3, lean=0.3, flat=0.6, card=(0.8, 1.1), n0=5, start=0.35)),
    dict(key="cornel", names=["산수유", "생강나무"], bark="multistem", card="hackberry", tint=[0.84, 0.96, 0.6],
         make=lambda: multistem(33, H=4.2, W=4.2, stems=6, lean=0.42, card=(0.65, 0.95))),
    dict(key="plum", names=["매화나무", "매실나무", "자두나무"], bark="hackberry", card="multistem", tint=[0.86, 0.98, 0.66],
         make=lambda: broad(34, H=4.2, W=4.4, trunk_h=0.22, limbs=5, tilt=0.95, curl=0.7, r0=0.03, card=(0.6, 0.9))),
    dict(key="apricot", names=["살구나무", "복숭아", "앵두", "꽃사과", "아그배"], bark="hackberry", card="hackberry", tint=[0.8, 0.95, 0.62],
         make=lambda: broad(35, H=5.2, W=4.8, trunk_h=0.3, limbs=5, tilt=0.7, curl=0.9, r0=0.03, card=(0.7, 1.0))),
    # 키 큰 소나무: 도면 이름(소나무)으로는 고르지 않음. 표시 높이가 8m 넘는 소나무(현장 앵커로 키를 지정한 대형 이식목 등)에 씀 (site3d glbKey)
    dict(key="pine_tall", names=["키큰소나무"], evergreen=True, bark="pine", card="pine", tint=[0.78, 0.9, 0.72],
         make=lambda: tallpine(41, H=11.0, W=5.4)),
    dict(key="crape", names=["배롱나무", "목백일홍"], bark="multistem", card="multistem", tint=[0.84, 0.98, 0.64],
         make=lambda: multistem(36, H=4.2, W=3.6, stems=4, lean=0.3, card=(0.6, 0.85), n0=3, curl=0.5)),
]


# ------------------------------------------------------------ GLB 쓰기 (glTF 2.0, 텍스처 없음)
def write_glb(path: Path, parts: dict) -> dict:
    buf = bytearray(); views, accs, meshes, nodes = [], [], [], []

    def put(arr, target=None):
        while len(buf) % 4:
            buf.append(0)
        views.append({"buffer": 0, "byteOffset": len(buf), "byteLength": arr.nbytes, **({"target": target} if target else {})})
        buf.extend(arr.tobytes()); return len(views) - 1

    def acc(arr, typ, comp, target=None, minmax=False):
        a = {"bufferView": put(arr, target), "componentType": comp, "count": len(arr), "type": typ}
        if minmax:
            a["min"] = arr.min(0).tolist(); a["max"] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1

    yup = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1).astype(np.float32)   # noqa: E731  Z축 위 → Y축 위
    tris = 0; lo = np.full(3, np.inf); hi = np.full(3, -np.inf)
    for mi, (name, (V, F, UV, N)) in enumerate(parts.items()):
        P = yup(V); lo = np.minimum(lo, P.min(0)); hi = np.maximum(hi, P.max(0)); tris += len(F)
        uv = np.stack([UV[:, 0], 1 - UV[:, 1]], 1).astype(np.float32)             # glTF는 그림 위쪽이 v=0
        idx = F.astype(np.uint32 if len(V) > 65535 else np.uint16).reshape(-1)
        prim = {"attributes": {"POSITION": acc(P, "VEC3", 5126, 34962, True), "NORMAL": acc(yup(N), "VEC3", 5126, 34962), "TEXCOORD_0": acc(uv, "VEC2", 5126, 34962)},
                "indices": acc(idx, "SCALAR", 5125 if idx.dtype == np.uint32 else 5123, 34963), "material": mi}
        meshes.append({"name": name, "primitives": [prim]}); nodes.append({"name": name, "mesh": mi})
    mats = [{"name": "bark", "pbrMetallicRoughness": {"baseColorFactor": [0.42, 0.33, 0.26, 1], "metallicFactor": 0, "roughnessFactor": 0.9}, "doubleSided": True},
            {"name": "card", "pbrMetallicRoughness": {"baseColorFactor": [0.45, 0.62, 0.35, 1], "metallicFactor": 0, "roughnessFactor": 0.8}, "doubleSided": True}]
    while len(buf) % 4:
        buf.append(0)
    gltf = {"asset": {"version": "2.0", "generator": "aura tools/make_trees.py"}, "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes,
            "meshes": meshes, "materials": mats, "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": len(buf)}]}
    js = json.dumps(gltf, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(buf)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(buf), b"BIN\0") + bytes(buf))
    return {"triangles": tris, "h": round(float(hi[1] - lo[1]), 2), "w": round(float(max(hi[0] - lo[0], hi[2] - lo[2])), 2)}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    out = {}
    for sp in SPECIES:
        e = {"file": sp.get("file", sp["key"]), "names": sp["names"], "evergreen": bool(sp.get("evergreen")), "bark": sp["bark"], "card": sp["card"], "tint": sp["tint"]}
        if "make" in sp:
            e.update(write_glb(OUT / f"{sp['key']}.glb", sp["make"]()))
            print(f"{sp['key']:14s} {e['triangles']:6d} tris  {e['h']:5.2f} x {e['w']:5.2f} m  {(OUT / (sp['key'] + '.glb')).stat().st_size // 1024} KB  ({sp['names'][0]})")
        out[sp["key"]] = e
    for e in out.values():                                   # 형상을 같이 쓰는 수종(홍단풍)은 크기도 같이
        if "triangles" not in e:
            e.update({k: out[e["file"]][k] for k in ("triangles", "h", "w")})
    (OUT / "species.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(out)}종 → {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
