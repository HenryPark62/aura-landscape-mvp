"""차량 비례 측정: 옆·앞·뒤 사진에서 윤곽을 재서 cars.js CATALOG의 윗선·창 아래선·바퀴 위치를 정하는 데 씀 (결과는 저장소 밖)

입력: 저장소 밖 참고자료 폴더의 <src>_{side,front,rear}.png (배경 투명, 유리는 반투명)
  기본 위치: ../참고자료/차량사진_carsized  (환경변수 VEH_SRC로 바꿈)
출력: <id>.json (윤곽·창 아래선·미러·사진 조각 자리), <id>_front.webp·<id>_rear.webp (정면·후면 아래쪽 부품, 도장 자리는 투명), <id>_wheel.webp

방법
- 옆 사진: 타이어(어두운 원환)를 원 검출로 찾아 바퀴 면 축척 kn(px/m), 앞뒤 끝으로 차 중심면 축척 kf를 구함.
  둘의 비로 카메라 거리 D를 역산 (사진은 원근이 있음: 차 끝이 바퀴보다 멀어 작게 찍힘). 카메라 높이 Hc는 1.05m로 둠 (세단 지붕으로 맞춘 값)
- 윤곽: 옆 윤곽의 윗선·앞뒤 끝은 차 중심면 깊이로, 앞·뒤 윤곽의 폭은 높이별 깊이(아래는 앞바퀴, 위는 실내 가운데)로 미터로 바꿈
- 텍스처: 각 사진을 그대로 아틀라스에 넣고 그 사진을 찍은 카메라를 같이 적음 → 3D에서 꼭짓점을 같은 카메라로 투영해 UV를 얻음
- 도장: 문 부분 색을 기준으로 도장 화소를 찾아 밝기 비(음영)만 남김 → 3D에서 차마다 다른 색을 곱함
- 워터마크(옅은 글자 격자)는 주변 중앙값과 조금만 다른 화소를 중앙값으로 바꿔 지우고, 엠블럼·차명 글자는 상자 안을 주변 색으로 메움
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(os.environ.get("VEH_SRC", ROOT.parent / "참고자료" / "차량사진_carsized"))
OUT = Path(os.environ.get("VEH_OUT", ROOT.parent / "참고자료" / "차량_윤곽측정"))   # 측정 결과는 저장소 밖 (사진에서 나온 것이라 배포하지 않음)
HC = 1.05                     # 카메라 높이 (m)
ATW, ATH = 2048, 1024         # 아틀라스 (고화질). 낮은 단계는 절반

# id, 사진 이름, 제원(사진 차 기준: 길이·폭·높이·축간·최저지상고, 타이어 반지름·폭), 지울 상자 [보기, x0, y0, x1, y1] (원본 사진 화소; 옆 사진 상자는 사이드미러: 지우고 입체로 세움)
CARS = [
    ("KR-VEH-001_avante_cn7", "avante", dict(L=4.684, W=1.826, H=1.415, WB=2.72, clr=0.135, R=0.317, tw=0.225),
     [("front", 272, 512, 352, 555), ("rear", 266, 402, 352, 450), ("rear", 192, 468, 432, 499), ("side", 452, 345, 530, 420)]),
    ("KR-VEH-002_sonata_dn8", "sonata", dict(L=4.91, W=1.859, H=1.445, WB=2.84, clr=0.135, R=0.334, tw=0.235),
     [("front", 278, 477, 360, 515), ("rear", 268, 447, 358, 488), ("rear", 192, 493, 432, 522), ("rear", 488, 483, 532, 504), ("side", 486, 330, 570, 415)]),
    ("KR-VEH-004_seltos_sp2", "seltos", dict(L=4.384, W=1.801, H=1.61, WB=2.629, clr=0.185, R=0.334, tw=0.235),
     [("front", 268, 422, 348, 451), ("rear", 268, 355, 352, 391), ("rear", 72, 470, 148, 494), ("rear", 333, 470, 372, 492), ("side", 436, 280, 505, 385)]),
    ("KR-VEH-005_sorento_mq4", "sorento", dict(L=4.815, W=1.90, H=1.695, WB=2.815, clr=0.176, R=0.370, tw=0.245),
     [("front", 283, 402, 368, 435), ("rear", 283, 342, 378, 381), ("rear", 92, 485, 188, 508), ("rear", 523, 485, 562, 508), ("side", 455, 255, 545, 345)]),
    ("KR-VEH-007_carnival_ka4", "carnival", dict(L=5.156, W=1.994, H=1.74, WB=3.091, clr=0.173, R=0.370, tw=0.245),
     [("front", 296, 405, 380, 437), ("rear", 288, 362, 388, 403), ("rear", 82, 513, 178, 537), ("rear", 548, 514, 588, 536), ("side", 436, 255, 520, 350)]),
]


def load(name, view):
    a = np.asarray(Image.open(SRC / f"{name}_{view}.png").convert("RGBA")).astype(np.float32) / 255.0
    return a[:, :, :3], a[:, :, 3]


def fill_holes(m):
    """바깥 테두리에서 닿지 않는 빈칸(반투명 유리)을 채움 (넓이 우선 탐색 대신 줄 단위 반복 확장)"""
    out = np.zeros_like(m)
    out[0, :] = ~m[0, :]; out[-1, :] = ~m[-1, :]; out[:, 0] = ~m[:, 0]; out[:, -1] = ~m[:, -1]
    free = ~m
    while True:
        g = out.copy()
        g[1:] |= out[:-1]; g[:-1] |= out[1:]; g[:, 1:] |= out[:, :-1]; g[:, :-1] |= out[:, 1:]
        g &= free
        if (g == out).all():
            return ~out
        out = g


def lum(rgb):
    return rgb @ np.array([0.299, 0.587, 0.114], np.float32)


def shifts(img, r):
    h, w = img.shape[:2]
    p = np.pad(img, ((r, r), (r, r)) + ((0, 0),) * (img.ndim - 2), mode="edge")
    return np.stack([p[dy:dy + h, dx:dx + w] for dy in range(2 * r + 1) for dx in range(2 * r + 1)])


def median(img, r=2):
    return np.median(shifts(img, r), axis=0)


def find_tires(dark):
    """어두운 원환(타이어 옆면)과 가장 잘 맞는 원 둘 (왼쪽 절반·오른쪽 절반)"""
    h, w = dark.shape
    F = np.fft.rfft2(dark)
    yy, xx = np.mgrid[0:h, 0:w]
    yy = np.minimum(yy, h - yy); xx = np.minimum(xx, w - xx); rr = np.hypot(yy, xx)
    best = {0: None, 1: None}
    for r in range(80, 150, 2):
        ker = ((rr > 0.8 * r) & (rr < 0.98 * r)).astype(np.float32); ker /= ker.sum()
        sc = np.fft.irfft2(F * np.fft.rfft2(ker), s=(h, w)); sc[: int(h * 0.5)] = 0; sc[h - r:] = 0
        for half in (0, 1):
            m = sc[:, : w // 2] if half == 0 else sc[:, w // 2:]
            i = np.unravel_index(np.argmax(m), m.shape)
            cand = (float(m[i]), r, i[1] + (0 if half == 0 else w // 2), i[0])
            if best[half] is None or cand[0] > best[half][0]:
                best[half] = cand
    return [(b[2], b[3], b[1]) for b in (best[0], best[1])]   # (x, y, r)


def clean(rgb, paint, s, glass):
    """워터마크 지우기: 도장 음영은 5×5 중앙값과의 차가 작으면 중앙값으로, 나머지 색은 채널 차가 작으면 중앙값으로"""
    sm = median(s, 2)
    s = np.where(paint & (np.abs(s - sm) < 0.35), sm, s)
    cm = median(rgb, 2)
    small = (np.abs(rgb - cm) < 0.1).all(-1)
    rgb = np.where((small & ~paint)[..., None], cm, rgb)
    return rgb, s


def inpaint(arr, box):
    """상자 안을 가로·세로 선형 보간의 평균으로 메움 (매끈한 면 위 엠블럼·글자용)"""
    x0, y0, x1, y1 = box
    a = arr[y0:y1 + 1, x0:x1 + 1].copy()
    h, w = a.shape[:2]
    t = np.linspace(0, 1, w)[None, :] if a.ndim == 2 else np.linspace(0, 1, w)[None, :, None]
    horiz = a[:, :1] * (1 - t) + a[:, -1:] * t
    u = np.linspace(0, 1, h)[:, None] if a.ndim == 2 else np.linspace(0, 1, h)[:, None, None]
    vert = a[:1] * (1 - u) + a[-1:] * u
    arr[y0 + 1:y1, x0 + 1:x1] = ((horiz + vert) / 2)[1:-1, 1:-1]


def blur(a, r):
    """nan을 뺀 상자 흐림 (반지름 r, 두 번): 도장 음영의 큰 흐름만 남김"""
    v = np.where(np.isnan(a), 0, a); w = (~np.isnan(a)).astype(np.float32)
    for _ in range(2):
        for ax in (0, 1):
            c = np.cumsum(np.pad(v, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode="edge"), axis=ax); v = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
            c = np.cumsum(np.pad(w, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode="edge"), axis=ax); w = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
    return v / np.maximum(w, 1e-3)


def close(m, r):
    """닫기 (팽창 뒤 침식): 도장 안의 작은 구멍·워터마크 글자 자국을 메움"""
    d = shifts(m.astype(np.uint8), r).max(0) > 0
    return shifts(d.astype(np.uint8), r).min(0) > 0


def dilate_fill(rgb, valid, n=12):
    """실루엣 밖을 가장자리 색으로 채움 (밉맵·필터에서 배경이 번지지 않게)"""
    rgb = rgb.copy(); v = valid.copy()
    for _ in range(n):
        acc = np.zeros_like(rgb); cnt = np.zeros(v.shape, np.float32)
        pr = np.pad(rgb * v[..., None], ((1, 1), (1, 1), (0, 0))); pv = np.pad(v.astype(np.float32), 1); H_, W_ = v.shape
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            acc += pr[1 + dy:1 + dy + H_, 1 + dx:1 + dx + W_]; cnt += pv[1 + dy:1 + dy + H_, 1 + dx:1 + dx + W_]
        new = ~v & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][:, None]; v |= new
    return rgb


def srgb_enc(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def process(vid, src, sp, boxes):
    L, W, H, WB, R, clr = sp["L"], sp["W"], sp["H"], sp["WB"], sp["R"], sp["clr"]
    hw = W / 2
    # ---------- 옆 사진: 카메라
    rgb, al = load(src, "side")
    S = fill_holes(al > 0.5)
    lu = lum(rgb)
    (x1, y1, r1), (x2, y2, r2) = find_tires((al > 0.5) & (lu < 0.18))
    yg = (y1 + r1 + y2 + r2) / 2
    kn = (x2 - x1) / WB
    cols = np.where(S[: int(yg - 0.25 * kn)].any(0))[0]
    xf, xr = int(cols.min()), int(cols.max())
    kf = (xr - xf + 1) / L
    D = hw * kf / max(1e-6, kn - kf)
    f = kn * D
    cx = (xf + xr) / 2
    cy = yg - kn * HC
    Dc = D + hw                                     # 차 중심면까지 거리 (f / Dc = kf)
    # 윗선·아랫선 (0.02m 간격, 앞 +x). 아랫선은 땅 그림자(0.15m 아래)를 뺀 값
    dx = 0.02; xs = np.arange(-L / 2, L / 2 + 1e-6, dx)
    top, bot = [], []
    vcut = cy - (0.15 - HC) * kf
    for X in xs:
        u = int(round(cx - X * kf)); u = min(max(u, xf), xr)
        col = S[:, u]; rows = np.where(col)[0]
        vt = rows.min() if len(rows) else yg
        rb = rows[rows < vcut]; vb = rb.max() if len(rb) else vcut
        top.append(HC + (cy - vt) / kf); bot.append(max(clr, HC + (cy - vb) / kf))
    top = np.array(top)
    k = 9; tp = np.pad(top, k // 2, mode="edge"); top = np.array([np.median(tp[i:i + k]) for i in range(len(top))])   # 안테나 같은 가는 돌기 지움
    # 바퀴 축 위치 (바퀴 면 축척), 창 아래선(유리 아랫변, 옆면 깊이)
    axF = (cx - x1) / kn; axR = (cx - x2) / kn
    glass = S & (al < 0.94); glass[int(cy - (0.55 - HC) * kn):] = False   # 0.55m 아래의 반투명은 땅 그림자
    mid = slice(int(min(x1, x2) + r1), int(max(x1, x2) - r2))
    gd = glass | (S & (lu < 0.16)); gd[int(cy - (0.85 - HC) * kn):] = False; gd[: int(cy - (1.5 - HC) * kn)] = False   # 짙은 유리도 (0.85~1.5m의 아주 어두운 곳)
    gb = [np.where(gd[:, u])[0].max() for u in range(mid.start, mid.stop, 4) if gd[:, u].any()]
    beltY = float(HC + (cy - np.median(gb)) / kn) if gb else 0.95 * H * 0.65
    # ---------- 앞·뒤 사진: 높이별 반폭
    def end_view(view, ov):
        rgb2, al2 = load(src, view); S2 = fill_holes(al2 > 0.5); h2, w2 = S2.shape
        lu2 = lum(rgb2); dark = (al2 > 0.5) & (lu2 < 0.12)
        side_cols = np.r_[0: int(w2 * 0.2), int(w2 * 0.8): w2]
        ygr = np.where(dark[:, side_cols].any(1))[0].max()                # 타이어 바닥
        cols2 = np.where(S2[int(ygr * 0.55): int(ygr - 30)].any(0))[0]
        cxe = (cols2.min() + cols2.max()) / 2
        # 몸통 폭 (거울 아래 높이 0.3~0.75m 근처 줄의 90% 값) → 앞바퀴 깊이에서의 축척
        prov = (cols2.max() - cols2.min()) / W
        rows = [v for v in range(int(ygr - 0.75 * prov), int(ygr - 0.3 * prov)) if S2[v].any()]
        half = [max(abs(np.where(S2[v])[0].min() - cxe), abs(np.where(S2[v])[0].max() - cxe)) for v in rows]
        kax = np.percentile(half, 90) / hw                                # 앞바퀴 깊이에서 px/m
        De = 12.0; fe = kax * (De + ov); cye = ygr - fe * HC / (De + ov)
        dy = 0.02; ys = np.arange(0, H + 0.1, dy); out = []
        for Y in ys:
            dep = De + (ov if Y < beltY - 0.02 else L / 2 - 0.2)          # 아래는 앞바퀴, 위(유리)는 실내 가운데 깊이
            v = int(round(cye - fe * (Y - HC) / dep))
            if v < 0 or v >= h2 or not S2[v].any():
                out.append(np.nan); continue
            c = np.where(S2[v])[0]; out.append(max(cxe - c.min(), c.max() - cxe) * dep / fe)
        out = np.array(out)
        # 거울 높이 띠: 어깨(창 아래선 바로 아래)와 유리 위쪽 사이를 이어 거울을 뺌
        lo, hi = int((beltY - 0.06) / dy), int((beltY + 0.32) / dy)
        if hi < len(out) and not np.isnan(out[lo]) and not np.isnan(out[hi]):
            out[lo:hi + 1] = np.linspace(out[lo], out[hi], hi - lo + 1)
        out = np.minimum(out, hw)
        # 유리 높이 범위 (가운데 줄): 앞유리·뒷유리 분류용
        g2 = S2 & ((al2 < 0.94) | (lu2 < 0.16)); g2[int(cye - (beltY - HC) * fe / (De + ov)):] = False; gc = g2[:, int(cxe - 40): int(cxe + 40)].any(1); gr = np.where(gc)[0]
        gy = [float(HC + (cye - gr.max()) * (De + 1.2) / fe), float(HC + (cye - gr.min()) * (De + 1.2) / fe)] if len(gr) else [0, 0]
        cam = dict(f=fe, cx=cxe, cy=cye, D=De)
        return rgb2, al2, S2, out, gy, cam, ygr
    ovF = L / 2 - axF; ovR = L / 2 + axR
    fr = end_view("front", ovF); rr = end_view("rear", ovR)
    # ---------- 아틀라스: 사진 조각을 놓고 카메라를 아틀라스 화소로 옮김
    atl = np.zeros((ATH, ATW, 3), np.float32); amask = np.zeros((ATH, ATW), np.float32); orm = np.zeros((ATH, ATW, 3), np.float32); valid = np.zeros((ATH, ATW), bool)
    # 도장 기준색: 옆 사진 문 부분 (두 바퀴 사이, 창 아래선 0.12~0.35m 아래, 유리 아닌 곳)
    vb0 = int(cy - (beltY - 0.12 - HC) * kn); vb1 = int(cy - (beltY - 0.35 - HC) * kn)
    door = rgb[vb0:vb1, mid][S[vb0:vb1, mid] & ~glass[vb0:vb1, mid]]
    pref = np.median(door, 0); Lp = float(lum(pref)); chp = pref - Lp

    first0 = lambda cond, rev: next((float(xs[i]) for i in (range(len(xs) - 1, -1, -1) if rev else range(len(xs))) if cond(top[i])), 0.0)
    cabin = (first0(lambda y: y > beltY + 0.03, False) + 0.05, first0(lambda y: y > beltY + 0.03, True) - 0.05)   # 뒷유리 밑동 ~ 앞유리 밑동
    yy_, xx_ = np.mgrid[0:S.shape[0], 0:S.shape[1]]
    nopaint = dict(side=(np.hypot(xx_ - x1, yy_ - y1) < r1 * 1.05) | (np.hypot(xx_ - x2, yy_ - y2) < r2 * 1.05), front=False, rear=False)   # 바퀴는 도장 아님
    gcut = dict(side=cy - (0.55 - HC) * kn, front=fr[5]['cy'] - (0.55 - HC) * fr[5]['f'] / (fr[5]['D'] + ovF), rear=rr[5]['cy'] - (0.55 - HC) * rr[5]['f'] / (rr[5]['D'] + ovR))

    decal_src = {}

    def layer(view, rgbv, alv, Sv, crop, place, scale, boxes_v):
        x0, y0, x1_, y1_ = crop
        rgbv = rgbv.copy(); alv = alv.copy()
        g = Sv & (alv < 0.94); g[int(gcut[view]):] = False
        ga = 0.22 * alv[..., None]; comp = np.where(g[..., None], rgbv * ga + np.array([0.035, 0.045, 0.055]) * (1 - ga), rgbv)   # 유리: 어두운 실내 위에 옅게 합성 (주차된 차 유리는 어둡게 보임)
        Lv = lum(comp); ch = comp - Lv[..., None]
        # 부품만 사진에서 남기고 나머지 몸통은 도장 (음영만 남김): 유리·검은 몰딩·크롬·등화·바퀴
        cs = float(np.linalg.norm(chp)); chn = np.linalg.norm(ch, axis=-1)
        cosang = (ch @ chp) / (chn * cs + 1e-6) if cs > 0.04 else np.ones_like(Lv)
        trim = (Lv < 0.1) & (chn < 0.05)
        chrome = (Lv > max(0.82, Lp + 0.25)) & (chn < 0.05)
        colored = (chn > 0.09) & ((cosang < 0.6) if cs > 0.04 else True)          # 등화 등 도장과 다른 색
        if view == "side":   # 창 아래선 위 ~ 지붕선 6cm 아래 실내 구간: 유색 도장과 닮은 곳만 도장, 나머지는 유리
            vb = int(cy - (beltY - HC) * kn); topr = np.argmax(Sv, 0) + int(0.06 * kf); Xc = (cx - np.arange(Sv.shape[1])) / kf
            cab = ((Xc > cabin[0]) & (Xc < cabin[1]))[None, :] & (np.arange(Sv.shape[0])[:, None] < vb) & (np.arange(Sv.shape[0])[:, None] > topr[None, :])
            painty = (cs > 0.04) & (cosang > 0.8) & (chn > 0.3 * cs * Lv / max(Lp, 0.02))
            g = (g | (cab & ~painty & ~trim)) & Sv
            comp = np.where((cab & ~painty & ~trim & ~(alv < 0.94))[..., None], comp * 0.22 + np.array([0.03, 0.035, 0.045]) * 0.78, comp)
        paint = Sv & ~g & ~nopaint[view] & ~trim & ~chrome & ~colored
        if view == "side":   # 옆면은 단순하게: 유리·검은 몰딩·진한 색 등화만 사진, 나머지(크롬·반사)는 모두 도장
            paint = Sv & ~g & ~nopaint[view] & ~trim & ~(colored & (chn > 0.15))
        paint = close(paint, 2) & Sv & ~g & ~nopaint[view] & ~trim
        s = np.where(paint, Lv / max(Lp, 1e-3), 0)
        # 몸통은 단순하게: 고른 도장색에 패널 틈(주변보다 확 어두운 가는 선)만. 사진 반사·음영·워터마크는 버림
        gap = np.clip((median(Lv, 3) - Lv) / max(Lp, 0.05), 0, 1) * paint
        s = np.where(paint, 0.92 * (1 - 0.45 * np.clip(gap * 2.0 - 0.35, 0, 1)), s)
        # 유리는 사진 창 모양만 쓰고 색은 균일한 어두운 유리 (위가 조금 밝음)
        rowf = np.linspace(1.0, 0.0, Sv.shape[0])[:, None, None]
        comp = np.where(g[..., None], np.array([0.03, 0.038, 0.047]) + np.array([0.025, 0.03, 0.035]) * rowf, comp)
        comp, s = clean(comp, paint, s, g)
        for bv, bx0, by0, bx1, by1 in boxes_v:
            if bv != view:
                continue
            for arr in (comp, s):
                inpaint(arr, (bx0, by0, bx1, by1))
            pm = paint.astype(np.float32); inpaint(pm, (bx0, by0, bx1, by1)); paint = pm > 0.5
        col = np.where(paint[..., None], srgb_enc(np.clip(s, 0, 2) * 0.5)[..., None] * np.ones(3), comp)   # 도장: 음영 절반 (선형) → sRGB
        decal_src[view] = (comp.copy(), paint.copy(), Sv.copy())
        rough = np.where(paint, 0.32, np.where(g, 0.06, np.where(Lv < 0.12, 0.75, np.where((Lv > 0.72) & (np.linalg.norm(ch, axis=-1) < 0.05), 0.2, 0.45))))
        metal = np.where(paint, 0.25, np.where(g, 0.35, np.where(Lv < 0.12, 0.0, np.where((Lv > 0.72) & (np.linalg.norm(ch, axis=-1) < 0.05), 0.85, 0.1))))
        parts = [(col, 3), (paint.astype(np.float32), 0), (np.stack([paint.astype(np.float32), rough, metal], -1), 3), (Sv.astype(np.float32), 0)]
        out = []
        for arr, ch_ in parts:
            im = Image.fromarray((np.clip(arr[y0:y1_, x0:x1_], 0, 1) * 255).astype(np.uint8))
            im = im.resize((max(1, round((x1_ - x0) * scale)), max(1, round((y1_ - y0) * scale))), Image.LANCZOS)
            out.append(np.asarray(im).astype(np.float32) / 255)
        ax, ay = place; hh, ww = out[0].shape[:2]
        atl[ay:ay + hh, ax:ax + ww] = out[0]; amask[ay:ay + hh, ax:ax + ww] = out[1]; orm[ay:ay + hh, ax:ax + ww] = out[2]; valid[ay:ay + hh, ax:ax + ww] = out[3] > 0.5
        return lambda u, v: (ax + (u - x0) * scale, ay + (v - y0) * scale)

    # 옆 (0, 0)
    rows = np.where(S.any(1))[0]; sc = (max(0, xf - 4), max(0, rows.min() - 4), min(S.shape[1], xr + 5), min(S.shape[0], int(yg) + 3))
    ss = min(1.0, 1600 / (sc[2] - sc[0]), 600 / (sc[3] - sc[1]))
    mapS = layer("side", rgb, al, S, sc, (0, 0), ss, boxes)
    camS = dict(f=f * ss, cx=mapS(cx, cy)[0], cy=mapS(cx, cy)[1], D=D, hw=hw)
    # 앞·뒤 (아래 줄)
    cams = {}
    for i, (view, data) in enumerate((("front", fr), ("rear", rr))):
        rgb2, al2, S2, _, _, cam, ygr = data
        rr2 = np.where(S2.any(1))[0]; cc2 = np.where(S2.any(0))[0]
        crop = (max(0, cc2.min() - 4), max(0, rr2.min() - 4), min(S2.shape[1], cc2.max() + 5), min(S2.shape[0], ygr + 3))
        s2 = min(1.0, 412 / (crop[3] - crop[1]), 760 / (crop[2] - crop[0]))
        mp = layer(view, rgb2, al2, S2, crop, (8 + i * 780, 608), s2, boxes)
        p = mp(cam["cx"], cam["cy"]); cams[view] = dict(f=cam["f"] * s2, cx=p[0], cy=p[1], D=cam["D"])
    # 바퀴: 옆 사진 앞바퀴를 256칸에 (가운데 휠 캡 로고는 흐림)
    wr = int(r1 * 1.02); wc = rgb[y1 - wr: y1 + wr, x1 - wr: x1 + wr]; wa = al[y1 - wr: y1 + wr, x1 - wr: x1 + wr]
    wc, _ = clean(wc, np.zeros(wc.shape[:2], bool), np.zeros(wc.shape[:2]), np.zeros(wc.shape[:2], bool))
    yy, xx = np.mgrid[-wr:wr, -wr:wr]; rd = np.hypot(yy, xx)
    cap = rd < 0.2 * wr; ring = (rd >= 0.2 * wr) & (rd < 0.26 * wr); wc[cap] = wc[ring].mean(0)
    wc[rd >= wr] = 0.04
    wim = Image.fromarray((np.clip(wc, 0, 1) * 255).astype(np.uint8)).resize((256, 256), Image.LANCZOS)
    atl[0:256, 1640:1896] = np.asarray(wim).astype(np.float32) / 255; valid[0:256, 1640:1896] = True; orm[0:256, 1640:1896] = [0, 0.45, 0.5]
    # 단색 칸 (1640, 300)부터: 도장·고무·몰딩·차대·유리
    SW = {}
    for i, (name, c, m, rgh, met) in enumerate([("paint", [0.45] * 3, 1, 0.32, 0.25), ("dark", srgb_enc(np.array([0.012] * 3)), 0, 0.85, 0), ("trim", srgb_enc(np.array([0.02] * 3)), 0, 0.7, 0),
                                                 ("glass", srgb_enc(np.array([0.03, 0.04, 0.05])), 0, 0.06, 0.35), ("red", srgb_enc(np.array([0.45, 0.01, 0.01])), 0, 0.2, 0.2), ("plate", [0.94] * 3, 0, 0.5, 0)]):
        x0_, y0_ = 1640 + (i % 3) * 64, 300 + (i // 3) * 64
        atl[y0_:y0_ + 56, x0_:x0_ + 56] = c; amask[y0_:y0_ + 56, x0_:x0_ + 56] = m; orm[y0_:y0_ + 56, x0_:x0_ + 56] = [m, rgh, met]; valid[y0_:y0_ + 56, x0_:x0_ + 56] = True
        SW[name] = [x0_ + 28, y0_ + 28]
    atl = dilate_fill(atl, valid)
    r3 = lambda a: [None if np.isnan(v) else round(float(v), 3) for v in a]
    OUT.mkdir(parents=True, exist_ok=True)
    decals = {}
    topf = lambda X: float(np.interp(X, xs, top))
    for view, data, ov, ytop in (("front", fr, ovF, min(topf(L / 2 - 0.3), beltY) + 0.02), ("rear", rr, ovR, min(topf(-L / 2 + 0.25), beltY + 0.05) + 0.02)):
        comp_, paint_, Sv_ = decal_src[view]; cam = data[5]; dep = cam["D"] + 0.25          # 정면 판 깊이 (범퍼에서 0.25m 뒤)
        f_, cx_, cy_ = cam["f"], cam["cx"], cam["cy"]
        v0 = int(max(0, cy_ - f_ * (ytop - HC) / dep)); v1 = int(min(Sv_.shape[0], cy_ - f_ * (0.0 - HC) / dep))
        cols_ = np.where(Sv_[v0:v1].any(0))[0]; u0, u1 = int(cols_.min()), int(cols_.max()) + 1
        # 도장 자리를 좁게 다시 정함: 조각 맨 윗줄(보닛·트렁크 끝 바로 아래 몸통) 색과 아주 가까운 곳만 (회색 차의 그릴이 도장으로 잡히지 않게)
        cc_ = comp_[v0:v1, u0:u1]; Lc = lum(cc_); chc = cc_ - Lc[..., None]; hh_, ww_ = Lc.shape
        band = (slice(0, max(3, int(hh_ * 0.08))), slice(int(ww_ * 0.25), int(ww_ * 0.75))); sb = Sv_[v0:v1, u0:u1][band]
        Lr = float(np.median(Lc[band][sb])) if sb.any() else Lp; chr_ = np.median(chc[band][sb], 0) if sb.any() else chp
        near = (np.abs(Lc - Lr) < 0.06 + 0.12 * Lr) & (np.linalg.norm(chc - chr_, axis=-1) < 0.05)
        pz = close(near & Sv_[v0:v1, u0:u1], 1) & Sv_[v0:v1, u0:u1]
        a_ = (Sv_[v0:v1, u0:u1] & ~pz).astype(np.float32)
        rgba_ = np.concatenate([comp_[v0:v1, u0:u1], a_[..., None]], -1)
        im_ = Image.fromarray((np.clip(rgba_, 0, 1) * 255).astype(np.uint8), "RGBA")
        sc_ = min(1.0, 512 / im_.width); im_ = im_.resize((round(im_.width * sc_), round(im_.height * sc_)), Image.LANCZOS)
        im_.save(OUT / f"{vid}_{view}.webp", quality=90, method=6, exact=True)
        decals[view] = dict(z0=round((u0 - cx_) * dep / f_, 3), z1=round((u1 - cx_) * dep / f_, 3), y0=0.0, y1=round(ytop, 3))
    wim.save(OUT / f"{vid}_wheel.webp", quality=90, method=6)
    beltv = []   # 위치별 창 아래선 (실내 구간만, 옆면 깊이 축척)
    for X in xs:
        u = int(round(cx - X * kn)); ok = cabin[0] < X < cabin[1] and 0 <= u < gd.shape[1] and gd[:, max(0, u - 2): u + 3].any()
        beltv.append(HC + (cy - np.where(gd[:, max(0, u - 2): u + 3].any(1))[0].max()) / kn if ok else np.nan)
    beltv = np.array(beltv); okb = ~np.isnan(beltv) & (np.abs(beltv - beltY) < 0.1)   # 중앙값 근처만 써서 직선으로 (문손잡이·몰딩 같은 어두운 곳 제외)
    if okb.sum() > 10:
        bb_, ba_ = np.polyfit(xs[okb], beltv[okb], 1); beltv = np.where(np.isnan(beltv), np.nan, ba_ + bb_ * xs)
    hwF = fr[3]; iy = lambda y: int(round(y / 0.02))
    rb, rt_ = iy(beltY + 0.06), iy(min(H, float(np.nanmax(top))) - 0.1)
    tumble = float(np.clip((hwF[rb] - hwF[rt_]) / max(0.1, (rt_ - rb) * 0.02), 0.1, 0.6)) if rt_ < len(hwF) and not np.isnan(hwF[rb]) and not np.isnan(hwF[rt_]) else 0.3
    mirror = None
    for bv, bx0, by0, bx1, by1 in boxes:
        if bv == "side":
            mirror = dict(x=round(float((cx - (bx0 + bx1) / 2) / kn), 3), y=round(float(HC + (cy - (by0 + by1) / 2) / kn), 3), l=round(float((bx1 - bx0) / kn), 3), h=round(float((by1 - by0) / kn), 3))
    first = lambda cond, rev: next((float(xs[i]) for i in (range(len(xs) - 1, -1, -1) if rev else range(len(xs))) if cond(top[i])), 0.0)
    cowlX = first(lambda y: y > beltY + 0.03, True); wsTopX = first(lambda y: y > fr[4][1] - 0.03, True)   # 앞에서부터: 보닛 끝(앞유리 밑동), 앞유리 위 끝
    rgX = first(lambda y: y > beltY + 0.03, False); rgTopX = first(lambda y: y > rr[4][1] - 0.03, False)    # 뒤에서부터: 트렁크 끝(뒷유리 밑동), 뒷유리 위 끝
    data = dict(id=vid, src=src, L=L, W=W, H=H, WB=WB, R=R, tw=sp["tw"], clr=clr, axF=round(axF, 3), axR=round(axR, 3), beltY=round(beltY, 3),
                top=dict(x0=-L / 2, dx=dx, v=r3(top)), bot=dict(x0=-L / 2, dx=dx, v=r3(np.array(bot))),
                hwF=dict(y0=0, dy=0.02, v=r3(fr[3])), hwR=dict(y0=0, dy=0.02, v=r3(rr[3])), glassF=[round(v, 3) for v in fr[4]], glassR=[round(v, 3) for v in rr[4]], wsX=[round(wsTopX, 3), round(cowlX, 3)], rgX=[round(rgX, 3), round(rgTopX, 3)], belt=dict(x0=-L / 2, dx=dx, v=r3(beltv)), tumble=round(tumble, 3), mirror=mirror, decals=decals,
                cams=dict(side={k_: round(float(v), 3) for k_, v in camS.items()}, front={k_: round(float(v), 3) for k_, v in cams["front"].items()}, rear={k_: round(float(v), 3) for k_, v in cams["rear"].items()}),
                atlas=dict(w=ATW, h=ATH, wheel=[1768, 128, 128 / 1.02], sw=SW), photo=dict(kn=round(kn, 2), kf=round(kf, 2), D=round(D, 2)))
    (OUT / f"{vid}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return data


def main(only=None):
    if not SRC.exists():
        sys.exit(f"사진 폴더가 없음: {SRC}")
    index = []
    for vid, src, sp, boxes in CARS:
        if only and src not in only and vid not in only:
            continue
        d = process(vid, src, sp, boxes)
        print(vid, "축", d["axF"], d["axR"], "창 아래선", d["beltY"], "D", d["photo"]["D"], "앞유리", d["glassF"], "뒷유리", d["glassR"])
        index.append(vid)
    if not only:
        (OUT / "index.json").write_text(json.dumps(sorted(index)), encoding="utf-8")


if __name__ == "__main__":
    main(set(sys.argv[1:]) or None)
