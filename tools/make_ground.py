"""한국 아파트 단지 바닥·식재 재질 만들기 (코드로 그린 텍스처, 사진 없음).

  python tools/make_ground.py      →  static/models/ground/<key>_c.webp(색), <key>_n.webp(노멀), ground.json
                                     + 휴대폰용 512px 판 <key>_c_s.webp, <key>_n_s.webp (1K 판을 줄인 것)
  python tools/make_ground.py --small   휴대폰용 판만 다시 만듦

- 모두 이음매 없이 반복되는 타일. 크기(m)는 ground.json의 tile에 있음
- 난수 시드 고정: 다시 만들어도 같은 그림
- 치수는 흔히 쓰는 규격을 따른 추정 (점토블록 200×100mm 등). 현장 사진을 받으면 색·깔기 방식을 고침
- 필요: numpy, pillow
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "models" / "ground"
N = 1024   # 픽셀
NEUTRAL = (128, 128, 128)   # 블록 색을 화면에서 입힐 때 텍스처의 블록 바탕 (중간 회색)


def rng(seed):
    return np.random.default_rng(seed)


def noise(r, n=N, scale=32, octaves=4):
    """이음매 없는 값 노이즈 (주기 n). 0~1"""
    out = np.zeros((n, n)); amp = 1.0; tot = 0.0; s = scale
    for _ in range(octaves):
        g = r.random((max(1, n // s), max(1, n // s)))
        im = Image.fromarray((g * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        # 이음매 없애기: 주기 격자를 크게 늘린 뒤 가장자리를 감싸서 평균
        a = np.asarray(im, float) / 255
        a = (a + np.roll(a, n // 2, 0) + np.roll(a, n // 2, 1) + np.roll(np.roll(a, n // 2, 0), n // 2, 1)) / 4
        out += a * amp; tot += amp; amp *= 0.5; s = max(2, s // 2)
    out /= tot
    return (out - out.min()) / max(1e-9, out.max() - out.min())


def blur_wrap(a, rad):
    """이음매를 넘어서 흐리기 (가장자리를 이어 붙인 뒤 흐리고 잘라냄)"""
    n = a.shape[0]; t = np.tile(a, (3, 3)) if a.ndim == 2 else np.tile(a, (3, 3, 1))
    im = Image.fromarray(np.clip(t, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad))
    return np.asarray(im, float)[n:2 * n, n:2 * n]


def normal_from_height(h, strength=4.0):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nz = np.ones_like(h); L = np.sqrt(gx * gx + gy * gy + nz * nz)
    nrm = np.stack([-gx / L, gy / L, nz / L], -1)
    return ((nrm * 0.5 + 0.5) * 255).astype(np.uint8)


def small(px=512):
    """휴대폰용 작은 판: 1K 판을 줄임 (첫 3D 데이터를 줄이려고. 휴대폰 화면에서는 512px로 충분)"""
    for f in sorted(OUT.glob("*_[cn].webp")):
        im = Image.open(f); im = im.resize((px, px), Image.LANCZOS)
        im.save(f.with_name(f.stem + "_s.webp"), quality=86 if f.stem.endswith("_c") else 88, method=6)


def save(key, color, height, tile, strength=4.0, rough=0.9, **meta):
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(color, 0, 255).astype(np.uint8)).save(OUT / f"{key}_c.webp", quality=88, method=6)
    Image.fromarray(normal_from_height(height, strength)).save(OUT / f"{key}_n.webp", quality=90, method=6)
    return {"tile": tile, "rough": rough, **meta}


# ------------------------------------------------------------ 블록 포장
def pavers(seed, layout, unit, palette, weights, tile, joint=0.006, bevel=0.004, sand=(150, 140, 122), vary=True):
    """layout 'herringbone'(헤링본) 또는 'running'(일자 엇갈림). unit = 블록 짧은 변(m), 긴 변은 두 배"""
    r = rng(seed); px = N / tile; u = unit * px; jw = max(1.5, joint * px); bv = max(1.5, bevel * px)
    color = np.zeros((N, N, 3)); height = np.zeros((N, N)); idmap = -np.ones((N, N), int)
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    rects = []
    if layout == "running":
        rows = int(round(N / u)); cols = int(round(N / (2 * u)))
        for j in range(rows):
            off = (j % 2) * u
            for i in range(-1, cols + 1):
                rects.append((i * 2 * u + off, j * u, 2 * u, u))
    else:   # 90도 헤링본: 가로(2u×u)·세로(u×2u) 한 쌍이 대각선으로 계단처럼 이어지고, 계단 줄은 가로 4u마다 반복
        k = int(round(N / u))
        for m in range(-2, k // 4 + 2):
            for j in range(-4, k + 4):
                bx, by = (j + 4 * m) * u, j * u
                rects.append((bx, by, 2 * u, u))
                rects.append((bx, by + u, u, 2 * u))
    cols_ = np.array(palette, float); w = np.array(weights, float) / sum(weights)
    for n_, (x, y, w_, h_) in enumerate(rects):
        c = cols_[r.choice(len(cols_), p=w)] * (r.uniform(0.9, 1.08) if vary else 1.0)   # vary=False: 블록 색은 화면(셰이더)에서 블록마다 뽑음
        # 한 타일 안에서 감싸기
        x0, y0 = x % N, y % N
        for dx in (0, -N):
            for dy in (0, -N):
                X0, Y0 = x0 + dx, y0 + dy
                if X0 > N or Y0 > N or X0 + w_ < 0 or Y0 + h_ < 0:
                    continue
                xa, xb = int(max(0, np.floor(X0))), int(min(N, np.ceil(X0 + w_)))
                ya, yb = int(max(0, np.floor(Y0))), int(min(N, np.ceil(Y0 + h_)))
                if xa >= xb or ya >= yb:
                    continue
                sx = xx[ya:yb, xa:xb]; sy = yy[ya:yb, xa:xb]
                d = np.minimum.reduce([sx - X0, X0 + w_ - sx, sy - Y0, Y0 + h_ - sy])
                inside = d > jw / 2
                hv = np.clip((d - jw / 2) / bv, 0, 1)
                sel = inside & (idmap[ya:yb, xa:xb] < 0)
                idmap[ya:yb, xa:xb][sel] = n_
                color[ya:yb, xa:xb][sel] = c
                height[ya:yb, xa:xb][sel] = hv[sel]
    joints = idmap < 0
    color[joints] = sand
    grain = noise(rng(seed + 1), scale=8, octaves=3)[..., None]
    dirt = noise(rng(seed + 2), scale=128, octaves=3)[..., None]
    color = color * (0.86 + 0.22 * grain) * (0.9 + 0.12 * dirt)
    height = height * 0.85 + grain[..., 0] * 0.15
    return color, height


# ------------------------------------------------------------ 알갱이 재질 (탄성포장, 아스팔트)
def chips(seed, base, accents, tile, size=0.004, density=0.55, dark=0.0):
    r = rng(seed); px = N / tile
    color = np.ones((N, N, 3)) * np.array(base, float); height = np.zeros((N, N))
    img = Image.new("RGB", (N, N), tuple(int(v) for v in base)); hi = Image.new("L", (N, N), 0)
    d = ImageDraw.Draw(img); dh = ImageDraw.Draw(hi)
    n = int(density * (N * N) / max(1.0, (size * px) ** 2))
    cols = [base] * 6 + accents
    for _ in range(n):
        x, y = r.random() * N, r.random() * N; s = size * px * r.uniform(0.6, 1.5)
        c = np.array(cols[r.integers(len(cols))], float) * r.uniform(0.8, 1.15)
        pts = [(x + s * np.cos(a) * r.uniform(0.6, 1.2), y + s * np.sin(a) * r.uniform(0.6, 1.2)) for a in np.linspace(0, 2 * np.pi, 6, endpoint=False)]
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                q = [(px_ + ox, py_ + oy) for px_, py_ in pts]
                d.polygon(q, fill=tuple(int(v) for v in np.clip(c, 0, 255))); dh.polygon(q, fill=int(r.uniform(120, 255)))
    color = np.asarray(img, float); height = np.asarray(hi, float) / 255
    if dark:
        color *= (1 - dark * noise(rng(seed + 3), scale=64, octaves=3))[..., None]
    return color, height


# ------------------------------------------------------------ 잎 재질 (관목 전정면, 맥문동)
def leaves(seed, greens, tile, leaf=(0.025, 0.012), density=1.8, soil=None, strap=False):
    """작은 잎을 겹쳐 그림. strap=True면 맥문동처럼 가늘고 긴 잎이 휘어짐"""
    r = rng(seed); px = N / tile
    bg = soil if soil is not None else greens[0]
    img = Image.new("RGB", (N, N), tuple(int(v * 0.45) for v in bg)); hi = Image.new("L", (N, N), 0)
    d = ImageDraw.Draw(img); dh = ImageDraw.Draw(hi)
    L, W = leaf[0] * px, leaf[1] * px
    n = int(density * N * N / max(1.0, L * W))
    for k in range(n):
        x, y = r.random() * N, r.random() * N; a = r.uniform(0, np.pi * 2); t = k / n
        shade = 0.55 + 0.6 * t * r.uniform(0.7, 1.0)   # 나중에 그린 잎(위층)이 밝음
        c = np.array(greens[r.integers(len(greens))], float) * shade
        if strap:
            Ls = L * r.uniform(0.6, 1.4); bend = r.uniform(-0.6, 0.6)
            seg = [(x + np.cos(a + bend * s) * Ls * s, y + np.sin(a + bend * s) * Ls * s) for s in np.linspace(0, 1, 7)]
            for ox in (-N, 0, N):
                for oy in (-N, 0, N):
                    q = [(px_ + ox, py_ + oy) for px_, py_ in seg]
                    d.line(q, fill=tuple(int(v) for v in np.clip(c, 0, 255)), width=max(1, int(W))); dh.line(q, fill=int(255 * shade / 1.15), width=max(1, int(W)))
        else:
            ca, sa = np.cos(a), np.sin(a); Ls = L * r.uniform(0.7, 1.3); Ws = W * r.uniform(0.7, 1.3)
            pts = [(x + ca * Ls * np.cos(q) - sa * Ws * np.sin(q), y + sa * Ls * np.cos(q) + ca * Ws * np.sin(q)) for q in np.linspace(0, 2 * np.pi, 9, endpoint=False)]
            for ox in (-N, 0, N):
                for oy in (-N, 0, N):
                    q = [(px_ + ox, py_ + oy) for px_, py_ in pts]
                    d.polygon(q, fill=tuple(int(v) for v in np.clip(c, 0, 255))); dh.polygon(q, fill=int(255 * min(1, shade / 1.15)))
    color = np.asarray(img, float); height = blur_wrap(np.asarray(hi, float), 0.8) / 255
    return color, height


def grass_block(seed, tile=1.2):
    """잔디블록: 콘크리트 격자 사이 구멍에 잔디 (지상주차장 주차면, 분리수거장 앞)"""
    r = rng(seed); px = N / tile; cell = 0.2 * px; hole = 0.13 * px
    gc, gh = leaves(seed + 1, [(70, 120, 52), (92, 140, 62), (58, 100, 44)], tile=tile, leaf=(0.05, 0.006), density=1.6, soil=(80, 70, 50), strap=True)
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    fx = (xx % cell) - cell / 2; fy = (yy % cell) - cell / 2
    d = np.maximum(np.abs(fx), np.abs(fy)) - hole / 2           # 구멍 안쪽이 음수
    conc = np.clip(d / 3, 0, 1)[..., None]
    base = np.array([168, 176, 160]) * (0.85 + 0.2 * noise(rng(seed + 2), scale=8, octaves=3)[..., None])
    color = gc * (1 - conc) + base * conc
    height = np.clip(d / 6, 0, 1) * 0.8 + gh * (1 - np.clip(d / 3, 0, 1)) * 0.3
    return color, height


def play_surface(seed, tile=6.0):
    """놀이터 탄성포장: 청록 바탕 + 노랑·연두·하늘색 원형 섬 (실제 단지 테마놀이터 바닥 참고)"""
    r = rng(seed)
    color, height = chips(seed, (22, 128, 140), [(60, 160, 170), (14, 96, 108)], tile=tile, size=0.02, density=0.5)
    img = Image.fromarray(np.clip(color, 0, 255).astype(np.uint8)); d = ImageDraw.Draw(img); px = N / tile
    for col, n, rad in (((238, 196, 52), 3, (0.7, 1.2)), ((150, 196, 60), 4, (0.5, 1.0)), ((96, 180, 210), 3, (0.4, 0.8))):
        for _ in range(n):
            x, y, rr = r.random() * N, r.random() * N, r.uniform(*rad) * px
            for ox in (-N, 0, N):
                for oy in (-N, 0, N):
                    d.ellipse([x + ox - rr, y + oy - rr * 0.8, x + ox + rr, y + oy + rr * 0.8], fill=col)
    grain = noise(rng(seed + 5), scale=6, octaves=2)[..., None]
    return np.asarray(img, float) * (0.9 + 0.15 * grain), height


def stamp_kids(seed, tile=6.0, cell=0.42):
    """진입 광장 컬러 스탬프 콘크리트: 노란 베이지 바탕에 깨진 돌 모양 줄눈(보로노이) + 파랑·빨강 큰 원 (로드뷰 08 참고)"""
    r = rng(seed); n_pts = int((tile / cell) ** 2)
    pts = r.random((n_pts, 2)) * N
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    d1 = np.full((N, N), 1e9, np.float32); d2 = np.full((N, N), 1e9, np.float32)
    for px, py in pts:   # 감싸는 거리 (이음매 없음)
        dx = np.abs(xx - px); dx = np.minimum(dx, N - dx); dy = np.abs(yy - py); dy = np.minimum(dy, N - dy)
        d = np.sqrt(dx * dx + dy * dy); m = d < d1
        d2 = np.where(m, d1, np.minimum(d2, d)); d1 = np.where(m, d, d1)
    edge = np.clip((d2 - d1) / 3.0, 0, 1)                       # 줄눈 근처 0, 돌 가운데 1
    img = Image.new("RGB", (N, N), (226, 198, 120)); dr = ImageDraw.Draw(img); px_m = N / tile
    for col, k, rad in (((92, 140, 204), 3, (0.55, 0.95)), ((208, 92, 88), 4, (0.45, 0.8))):
        for _ in range(k):
            x, y, rr = r.random() * N, r.random() * N, r.uniform(*rad) * px_m
            for ox in (-N, 0, N):
                for oy in (-N, 0, N): dr.ellipse([x + ox - rr, y + oy - rr, x + ox + rr, y + oy + rr], fill=col)
    base = np.asarray(img, float)
    tone = 0.92 + 0.12 * noise(rng(seed + 3), scale=8, octaves=3)[..., None] + 0.05 * (noise(rng(seed + 4), scale=64, octaves=2)[..., None] - 0.5)
    color = base * tone * (0.78 + 0.22 * edge[..., None])        # 줄눈은 어둡게
    height = edge * 0.6 + noise(rng(seed + 6), scale=4, octaves=2) * 0.15
    return color, height


# ------------------------------------------------------------ 구축 (1990년 전후 단지) 바닥
def old_iblock(seed, tile=1.6):
    """I형(아령꼴) 인터로킹 블록: 200×100mm 몸통 양 끝이 볼록, 허리가 오목. 바랜 적색·회색을 섞어 일자로 깔고
    30년 닳아 모서리가 둥글고, 줄눈에 흙·이끼, 군데군데 얼룩·깨진 블록"""
    r = rng(seed); px = N / tile; L, W = 0.2 * px, 0.1 * px; jw = 0.006 * px
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    rows = int(round(N / W)); cols = int(round(N / L))
    color = np.zeros((N, N, 3)); height = np.zeros((N, N)); inside_any = np.zeros((N, N), bool)
    pal = [np.array(c, float) for c in ((150, 84, 72), (138, 76, 66), (160, 100, 88), (128, 124, 118), (142, 138, 130), (116, 112, 106))]
    pw = [3, 2.5, 1.5, 2, 1.5, 1]
    pw = np.array(pw) / sum(pw)
    for j in range(rows):
        off = (j % 2) * L / 2
        for i in range(-1, cols + 1):
            cx, cy = i * L + off + L / 2, j * W + W / 2
            c = pal[r.choice(len(pal), p=pw)] * r.uniform(0.88, 1.08)
            broken = r.random() < 0.04
            for dx in (0, -N, N):
                for dy in (0, -N, N):
                    X, Y = cx + dx, cy + dy
                    if X + L < 0 or X - L > N or Y + W < 0 or Y - W > N:
                        continue
                    xa, xb = int(max(0, X - L / 2 - 2)), int(min(N, X + L / 2 + 2)); ya, yb = int(max(0, Y - W / 2 - 2)), int(min(N, Y + W / 2 + 2))
                    if xa >= xb or ya >= yb:
                        continue
                    sx = (xx[ya:yb, xa:xb] - X) / (L / 2); sy = (yy[ya:yb, xa:xb] - Y) / (W / 2)
                    # 허리 오목: 가운데 1/3에서 폭이 15% 좁아짐, 양 끝 1/4은 둥글게
                    waist = 1 - 0.15 * np.exp(-(sx / 0.35) ** 2)
                    d = np.minimum((1 - np.abs(sx)) * L / 2, (waist - np.abs(sy)) * W / 2) - jw / 2
                    ins = d > 0
                    hv = np.clip(d / (0.012 * px), 0, 1) ** 0.6
                    sel = ins & ~inside_any[ya:yb, xa:xb]
                    cc = c * (0.8 if broken else 1.0)
                    color[ya:yb, xa:xb][sel] = cc; height[ya:yb, xa:xb][sel] = hv[sel] * (0.6 if broken else 1.0); inside_any[ya:yb, xa:xb] |= sel
    joints = ~inside_any
    moss = noise(rng(seed + 3), scale=64, octaves=3)
    color[joints] = (np.array([84, 78, 64]) * (1 - moss[joints, None]) + np.array([72, 92, 52]) * moss[joints, None])   # 줄눈: 흙 + 이끼
    grain = noise(rng(seed + 1), scale=8, octaves=3)[..., None]; dirt = noise(rng(seed + 2), scale=160, octaves=4)[..., None]
    stain = (noise(rng(seed + 4), scale=96, octaves=3) > 0.72)[..., None] * 0.12
    color = color * (0.84 + 0.22 * grain) * (0.82 + 0.2 * dirt) * (1 - stain)
    return color, height * 0.85 + grain[..., 0] * 0.15


def old_square(seed, tile=2.4):
    """300×300mm 시멘트 보도블록 (사각, 바둑판). 회색이 블록마다 조금씩 다르고, 금·깨짐·얼룩·들뜸"""
    r = rng(seed); px = N / tile; u = 0.3 * px; jw = 0.008 * px
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    k = int(round(N / u)); fx = xx / u; fy = yy / u; ix = np.floor(fx).astype(int) % k; iy = np.floor(fy).astype(int) % k
    tone = r.uniform(0.86, 1.1, (k, k)); tilt = r.uniform(-1, 1, (k, k, 2))
    d = np.minimum.reduce([(fx % 1) * u, (1 - fx % 1) * u, (fy % 1) * u, (1 - fy % 1) * u]) - jw / 2
    ins = d > 0
    base = np.array([152, 150, 144], float)
    color = np.ones((N, N, 3)) * base * tone[iy, ix][..., None]
    height = np.clip(d / (0.01 * px), 0, 1) * 0.7 + 0.15 * ((fx % 1 - 0.5) * tilt[iy, ix, 0] + (fy % 1 - 0.5) * tilt[iy, ix, 1])
    img = Image.fromarray(np.clip(color, 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(img)
    hi = Image.fromarray((np.clip(height, 0, 1) * 255).astype(np.uint8)); dh = ImageDraw.Draw(hi)
    for _ in range(int(k * k * 0.18)):   # 금: 블록 안에서 꺾인 가는 선
        bx, by = r.integers(k), r.integers(k); x, y = (bx + r.uniform(0.1, 0.9)) * u, (by + r.uniform(0.1, 0.9)) * u
        pts = [(x, y)]
        for _s in range(r.integers(3, 7)):
            a = r.uniform(0, np.pi * 2); x += np.cos(a) * u * 0.18; y += np.sin(a) * u * 0.18; pts.append((x, y))
        dr.line(pts, fill=(78, 76, 72), width=2); dh.line(pts, fill=40, width=2)
    color = np.asarray(img, float); height = np.asarray(hi, float) / 255
    color[~ins] = (96, 92, 84)
    grain = noise(rng(seed + 1), scale=6, octaves=3)[..., None]; dirt = noise(rng(seed + 2), scale=128, octaves=4)[..., None]
    gum = (r.random((N, N)) > 0.9993)[..., None] * 0.35   # 껌·검은 점
    color = color * (0.86 + 0.2 * grain) * (0.8 + 0.22 * dirt) * (1 - gum)
    return color, height


def old_asphalt(seed, tile=4.0):
    """낡은 아스팔트: 바랜 회색 + 큰 얼룩 + 거북등 금"""
    r = rng(seed)
    color, height = chips(seed, (92, 92, 90), [(128, 126, 120), (70, 70, 70), (150, 146, 138)], tile=tile, size=0.004, density=0.9, dark=0.12)
    img = Image.fromarray(np.clip(color, 0, 255).astype(np.uint8)); dr = ImageDraw.Draw(img); px = N / tile
    # 땜질 자국은 타일(4m)마다 같은 자리에 되풀이되어 보여서 넣지 않음. 바랜 얼룩만 크게
    color = np.asarray(img, float) * (0.9 + 0.16 * noise(rng(seed + 7), scale=256, octaves=2)[..., None]); img = Image.fromarray(np.clip(color, 0, 255).astype(np.uint8))
    cr = noise(rng(seed + 5), scale=48, octaves=2)   # 거북등 금: 노이즈 등고선
    lines = (np.abs((cr * 9) % 1 - 0.5) < 0.025) & (noise(rng(seed + 6), scale=96, octaves=2) > 0.55)
    color = np.asarray(img, float); color[lines] *= 0.55
    height = height * 0.8; height[lines] = 0
    return color, height


def sand(seed, tile=2.0):
    """놀이터 모래·마사토: 고운 알갱이 + 발자국·쓸린 자국 같은 큰 얼룩 + 굵은 알갱이 점"""
    r = rng(seed)
    fine = noise(rng(seed + 1), scale=4, octaves=2); mid = noise(rng(seed + 2), scale=40, octaves=3); big = noise(rng(seed + 3), scale=200, octaves=2)
    base = np.array([206, 184, 146], float)
    color = base * (0.82 + 0.18 * fine[..., None]) * (0.88 + 0.16 * mid[..., None]) * (0.92 + 0.1 * big[..., None])
    grit = r.random((N, N)) > 0.985
    color[grit] *= r.uniform(0.6, 0.85)
    height = fine * 0.5 + mid * 0.5
    return color, height


def main(only=None) -> None:
    meta = {}
    p = OUT / "ground.json"
    if only and p.exists():
        meta = json.loads(p.read_text(encoding="utf-8"))
    want = (lambda k: True) if not only else (lambda k: k in only)
    # 베이지·연분홍 블록: 로드뷰로 확인한 단지 보도의 기본 (사각·직사각 섞어 일자 깔기, 회색 블록 띠는 화면에서)
    if want("block_beige"):
        # 텍스처는 중간 회색 블록(줄눈·결만), 블록 색은 화면에서 블록 자리(도면 좌표)의 해시로 팔레트에서 뽑음 → 1.6m마다 같은 무늬가 되풀이되지 않음
        c, h = pavers(3, "running", 0.1, [NEUTRAL], [1], tile=1.6, sand=(84, 80, 74), vary=False)
        meta["block_beige"] = save("block_beige", c, h, 1.6, strength=4, rough=0.88, label="콘크리트 블록 (베이지·연분홍 혼합, 일자)",
                                   blocks={"unit": 0.1, "base": NEUTRAL[0], "palette": [[206, 184, 160, 4], [218, 196, 172, 3], [196, 160, 136, 2], [184, 150, 128, 2], [226, 210, 188, 2], [150, 140, 132, 0.6]]})
    if want("grassblock"):
        c, h = grass_block(41)
        meta["grassblock"] = save("grassblock", c, h, 1.2, strength=4, rough=0.9, label="잔디블록 (주차면·분리수거장 앞)")
    if want("red_pave"):   # 단지 내 도로 보행 우선 구간 적색 포장
        c, h = chips(42, (176, 82, 74), [(196, 110, 100), (140, 60, 56), (210, 150, 140)], tile=1.2, size=0.003, density=0.9, dark=0.12)
        meta["red_pave"] = save("red_pave", c, h, 1.2, strength=1.2, rough=0.9, label="적색 컬러 포장")
    if want("turf"):   # 운동시설 인조잔디
        c, h = leaves(43, [(88, 150, 60), (100, 164, 70), (76, 136, 54)], tile=0.8, leaf=(0.03, 0.004), density=3.2, soil=(60, 100, 44), strap=True)
        meta["turf"] = save("turf", c, h, 0.8, strength=2, rough=0.8, label="인조잔디 (운동시설)")
    if want("block_dots"):   # 동 사이 보행로: 짙은 회색 블록 바탕 + 흰·베이지·주황 블록 흩뿌림 (로드뷰 참고)
        c, h = pavers(4, "running", 0.1, [NEUTRAL], [1], tile=1.6, sand=(92, 92, 92), vary=False)
        meta["block_dots"] = save("block_dots", c, h, 1.6, strength=4, rough=0.85, label="콘크리트 블록 (짙은 회색 + 흰·베이지·주황 흩뿌림)",
                                  blocks={"unit": 0.1, "base": NEUTRAL[0], "palette": [[96, 98, 100, 5], [84, 86, 88, 4], [108, 108, 108, 3], [228, 226, 220, 0.5], [214, 190, 160, 0.45], [206, 140, 96, 0.35]]})
    if want("play_teal"):
        c, h = play_surface(51)
        meta["play_teal"] = save("play_teal", c, h, 6.0, strength=1.0, rough=0.95, label="놀이터 탄성포장 (청록 + 원형 무늬)")
    if want("stamp_kids"):   # 진입 광장·어린이 승하차 구역 컬러 스탬프 포장
        c, h = stamp_kids(61)
        meta["stamp_kids"] = save("stamp_kids", c, h, 6.0, strength=3, rough=0.85, label="컬러 스탬프 콘크리트 (노란 베이지 + 파랑·빨강 원, 진입 광장)")
    if want("sand"):
        c, h = sand(74)
        meta["sand"] = save("sand", c, h, 2.0, strength=2.5, rough=0.97, label="놀이터 모래·마사토")
    if want("old_iblock"):
        c, h = old_iblock(71)
        meta["old_iblock"] = save("old_iblock", c, h, 1.6, strength=5, rough=0.92, label="구축 I형 인터로킹 블록 (바랜 적·회색, 줄눈 이끼)")
    if want("old_square"):
        c, h = old_square(72)
        meta["old_square"] = save("old_square", c, h, 2.4, strength=4, rough=0.93, label="구축 시멘트 보도블록 300각 (금·얼룩)")
    if want("old_asphalt"):
        c, h = old_asphalt(73)
        meta["old_asphalt"] = save("old_asphalt", c, h, 4.0, strength=1.5, rough=0.95, label="낡은 아스팔트 (바랜 얼룩·거북등 금)")
    if only:
        p.write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print("갱신:", ", ".join(k for k in meta if k in only)); return
    # 점토블록: 적갈색 위주 + 회갈색 섞음, 90도 헤링본 (아파트 보도·산책로)
    c, h = pavers(1, "herringbone", 0.1, [(150, 74, 52), (128, 62, 46), (168, 96, 70), (120, 100, 86), (98, 78, 66)], [4, 3, 2, 1.2, 1], tile=1.6)
    meta["clay"] = save("clay", c, h, 1.6, strength=5, rough=0.88, label="점토블록 (적갈색 혼합, 헤링본)")
    # 회색 인터로킹 일자 엇갈림 (지하주차장 상부 보도, 차량 동선)
    c, h = pavers(2, "running", 0.1, [(150, 150, 146), (132, 132, 128), (168, 166, 160), (112, 112, 110)], [3, 3, 2, 1], tile=1.6, sand=(120, 116, 108))
    meta["block_gray"] = save("block_gray", c, h, 1.6, strength=5, rough=0.9, label="콘크리트 인터로킹 블록 (회색, 일자)")
    # 화강석 경계석 띠 (포장 가장자리)
    g = noise(rng(5), scale=4, octaves=3)[..., None]; s = noise(rng(6), scale=64, octaves=2)[..., None]
    c = np.array([176, 172, 164]) * (0.82 + 0.3 * g) * (0.95 + 0.08 * s); c[rng(7).random((N, N)) > 0.985] *= 0.55
    meta["curb"] = save("curb", c, g[..., 0], 1.0, strength=2, rough=0.75, label="화강석 경계석 (버너 마감)")
    # 탄성포장 (놀이터·운동시설) 3색
    for key, base, acc, lab in [("rubber_green", (70, 128, 74), [(232, 226, 210), (40, 90, 52)], "탄성포장 녹색"),
                                ("rubber_orange", (200, 100, 56), [(240, 200, 150), (160, 70, 40)], "탄성포장 주황"),
                                ("rubber_blue", (60, 110, 170), [(220, 230, 240), (40, 80, 130)], "탄성포장 파랑")]:
        c, h = chips(hash(key) % 1000, base, acc, tile=1.0, size=0.0035, density=0.7)
        meta[key] = save(key, c, h, 1.0, strength=1.5, rough=0.95, label=lab)
    # 아스팔트 (비상차로·지상주차장)
    c, h = chips(11, (62, 62, 64), [(110, 108, 104), (40, 40, 42), (140, 136, 130)], tile=1.2, size=0.003, density=0.9, dark=0.15)
    meta["asphalt"] = save("asphalt", c, h, 1.2, strength=1.2, rough=0.92, label="아스팔트")
    # 관목 전정면 (영산홍·회양목 둥근 다듬기): 작은 잎이 빽빽함. 색은 화면에서 수종별로 곱함
    c, h = leaves(21, [(70, 120, 52), (58, 104, 44), (88, 138, 60), (48, 88, 40)], tile=0.8, leaf=(0.03, 0.014), density=2.4)
    meta["hedge"] = save("hedge", c, h, 0.8, strength=6, rough=0.85, label="관목 전정면 (잎)")
    # 맥문동·수호초 지피: 가늘고 긴 잎 + 흙
    c, h = leaves(22, [(52, 96, 50), (66, 112, 58), (44, 82, 44), (78, 122, 64)], tile=1.2, leaf=(0.14, 0.009), density=2.6, soil=(70, 66, 44), strap=True)
    meta["groundcover"] = save("groundcover", c, h, 1.2, strength=3, rough=0.9, label="맥문동 지피")
    # 바크 멀칭·흙 (수목 밑, 신규 식재지)
    c, h = chips(31, (88, 64, 44), [(120, 88, 60), (60, 44, 32), (140, 110, 80)], tile=1.0, size=0.008, density=0.6, dark=0.2)
    meta["mulch"] = save("mulch", c, h, 1.0, strength=2.5, rough=0.95, label="바크 멀칭")
    small()
    (OUT / "ground.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    tot = sum(p.stat().st_size for p in OUT.glob("*.webp"))
    print(f"{len(meta)}종 → {OUT.relative_to(ROOT)} ({tot // 1024} KB)")


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--small"]:
        small()
    else:
        main(set(sys.argv[1:]) or None)   # 키를 주면 그것만 다시 만듦: python tools/make_ground.py block_beige turf
