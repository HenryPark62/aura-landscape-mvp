"""노후 단지 전후 비교용 예시 도면 묶음 2벌 만들기 (AutoCAD R12 ASCII, 단위 mm, 한글 cp949).

가상의 노후 아파트 단지 220m × 170m (1990년 준공 가정). 실제 단지·실제 도면이 아님.
그 시절 중층 단지에서 흔한 모습을 모아 그림:
- 판상형 계단식 6개 동(12·15층), 남향 일자 3열, 동 사이 거리 약 0.85H, 계단실은 북쪽으로 튀어나옴
- 지하주차장 없이 동 사이를 지상 주차가 채움: 동 사이마다 6m 차로 두 개 + 직각주차 세 줄. 주차면 약 0.84대/세대
  (1994년 개정 전 수도권 평균 수준). 보유 차량(약 1.25대/세대)이 넘쳐 차로에 이중주차 → 3D에서 단지 설정 '보유 차량'으로
- 30년 자란 큰 나무: 경계 메타세쿼이아·양버즘나무 열식, 동 앞 느티나무·은행나무·단풍나무·목련·감나무·향나무,
  주차장 가장자리 사철나무 생울타리
- 모래 놀이터(그네·미끄럼틀·시소), 등나무 파고라 노인 쉼터, 정자, 허리돌리기, 재활용보관소, 정문 문주·경비실, 상가동·관리동

before/ (현황): 위 모습 그대로
after/  (리모델링 조경 계획): 동 배치·층수는 그대로(대수선형). 지하주차장을 새로 내고 지상 주차는 방문자 몇 면만 남김.
  옛 차로는 소방차 진입로(투수블록)로, 주차면 자리는 녹지·통합놀이터·커뮤니티 정원·텃밭·반려견 놀이터로.
  옛 수목은 새 포장·시설 자리에 걸리지 않으면 그대로 두고(보존), 빈 녹지에 새 나무를 심음

  python tools/make_old_set.py  →  static/sample/old/{before,after}/*.dxf
"""
from __future__ import annotations

import hashlib
from pathlib import Path

from make_sample_dxf import Dxf, circle, insert, line, poly, rect, text
from make_sample_set import M, R, footer, header

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "sample" / "old"
W, H = 220.0, 170.0


def hh(key: str, axis: str) -> float:
    """결정론 난수 0~1: hash(객체 id, 축 이름)."""
    return int(hashlib.md5(f"{key}:{axis}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


# ---------------------------------------------------------------- 동 (두 벌 같음)
COLS = ((18.0, 78.0), (112.0, 172.0))
ROWS = ((28.0, 40.0, 12), (80.0, 92.0, 15), (132.0, 144.0, 15))   # 남쪽 벽, 북쪽 벽, 층수
CORE_OFF = ((8.0, 14.0), (27.0, 33.0), (46.0, 52.0))              # 동 서쪽 끝에서 계단실 구간 (북쪽으로 2.5m)
CORE_D = 2.5


def dongs() -> list[dict]:
    out, n = [], 101
    for y0, y1, fl in ROWS:
        for x0, x1 in COLS:
            pts = [(x0, y0), (x1, y0), (x1, y1)]
            for a, b in reversed(CORE_OFF):   # 북쪽 벽을 동쪽에서 서쪽으로
                pts += [(x0 + b, y1), (x0 + b, y1 + CORE_D), (x0 + a, y1 + CORE_D), (x0 + a, y1)]
            pts.append((x0, y1))
            out.append({"name": f"{n}동", "fl": fl, "pts": pts, "bb": (x0, y0, x1, y1 + CORE_D), "cores": [x0 + (a + b) / 2 for a, b in CORE_OFF], "y1": y1})
            n += 1
    return out


DONGS = dongs()
# 동 경비실: 정문이 아니라 동마다 하나, 동 옆 빈 녹지(동과 동 사이)에 현관 쪽 벽과 나란히. 3.6×3.0m, 문은 동 쪽
GUARD_W, GUARD_D, GUARD_GAP = 3.0, 3.6, 0.3   # W: 동 끝에서 바깥(x) 방향, D: 동과 나란한(y) 방향


def guard_rect(d):
    x0, _, x1, _ = d["bb"]; y = d["y1"]; o = 2.4 + 2.0 + GUARD_GAP   # 화단 + 인도 + 띄움 (FLOWER·WALK는 아래에서 정함)
    if x0 < 100:   # 서쪽 열 동: 동쪽 끝 옆
        return (x1 + o, y - GUARD_D / 2, x1 + o + GUARD_W, y + GUARD_D / 2)
    return (x0 - o - GUARD_W, y - GUARD_D / 2, x0 - o, y + GUARD_D / 2)


ANNEX = (   # 부대동: 이름, 층수, 사각형
    ("상가", 2, (182.0, 8.0, 212.0, 24.0)),
    ("관리동·경로당", 2, (186.0, 64.0, 206.0, 78.0)),
) + tuple((f"{d['name']} 경비실", 1, guard_rect(d)) for d in DONGS)
OBST_BUILD = [d["bb"] for d in DONGS] + [a[2] for a in ANNEX]
# 녹지를 뺄 때는 동 몸체 + 계단실만 (계단실 사이 벽 앞은 화단)
OBST_SHAPE = [r for d in DONGS for r in [(d["bb"][0], d["bb"][1], d["bb"][2], d["y1"])] + [(d["bb"][0] + a, d["y1"], d["bb"][0] + b, d["y1"] + CORE_D) for a, b in CORE_OFF]] + [a[2] for a in ANNEX]

# 동 둘레: 네 면 모두 벽(현관 쪽은 계단실 바깥면) → 화단 → 인도 WALK m → 주차면. 화단 폭은 공동현관 캐노피 깊이 CANOPY m
#   (현관 쪽은 캐노피가 계단실에서 나온 만큼 화단이고 캐노피 아래로만 출입 계단 ENTRY_W m 폭. 남쪽 발코니 면·양 끝벽도 같은 폭으로 띄움.
#   캐노피 깊이 2.4m는 site3d.js 공동현관 캐노피와 같음)
WALK, CANOPY, ENTRY_W = 2.0, 2.4, 3.0
FLOWER = CANOPY
# 동 사이 차로 (예전 지상 주차 차로 = 계획의 소방차 진입로): 동 북쪽 벽 + 계단실 2.5 + 캐노피 2.4 + 인도 2 + 주차 5
AISLES = [(y1 + CORE_D + CANOPY + WALK + 5, y1 + CORE_D + CANOPY + WALK + 11) for _, y1, _ in ROWS]   # (51.9, 57.9), (103.9, 109.9), (155.9, 161.9)
MAIN = (88.0, 101.0)         # 현황: 정문에서 북쪽으로 가는 단지 중앙 도로 (x). 왕복 4차로(3m × 4) + 양쪽 갓길 주차 (예시 앵커 도로가 위에 차로·표시를 그림)
MAIN_AFTER = (90.0, 97.0)    # 계획: 지하주차장으로 차가 줄어 중앙 차로 7m
RING = ((4.0, 10.0), (176.0, 182.0))   # 서쪽·동쪽 연결 차로 (x)


# ---------------------------------------------------------------- 사각형 빼기
def diff(a, b):
    ax0, ay0, ax1, ay1 = a; bx0, by0, bx1, by1 = b
    if bx0 >= ax1 or bx1 <= ax0 or by0 >= ay1 or by1 <= ay0:
        return [a]
    out = []
    if bx0 > ax0: out.append((ax0, ay0, bx0, ay1))
    if bx1 < ax1: out.append((bx1, ay0, ax1, ay1))
    cx0, cx1 = max(ax0, bx0), min(ax1, bx1)
    if by0 > ay0: out.append((cx0, ay0, cx1, by0))
    if by1 < ay1: out.append((cx0, by1, cx1, ay1))
    return out


def greens(obstacles) -> list[tuple]:
    out = [(0.0, 0.0, W, H)]
    for b in obstacles:
        out = [p for a in out for p in diff(a, b)]
    out = [g for g in out if min(g[2] - g[0], g[3] - g[1]) >= 1.0]
    # 위아래로 같은 폭이면 이어 붙임 (도면 면 수를 줄임)
    out.sort(key=lambda g: (g[0], g[2], g[1]))
    merged = []
    for g in out:
        if merged and abs(merged[-1][0] - g[0]) < 1e-6 and abs(merged[-1][2] - g[2]) < 1e-6 and abs(merged[-1][3] - g[1]) < 1e-6:
            merged[-1] = (g[0], merged[-1][1], g[2], g[3])
        else:
            merged.append(g)
    return merged


def inside(p, r, m=0.0) -> bool:
    return r[0] + m <= p[0] <= r[2] - m and r[1] + m <= p[1] <= r[3] - m


def dist_rect(p, r) -> float:
    dx = max(r[0] - p[0], 0, p[0] - r[2]); dy = max(r[1] - p[1], 0, p[1] - r[3])
    return (dx * dx + dy * dy) ** 0.5


# ---------------------------------------------------------------- 수목 블록: 수종·규격마다 하나 (수관 폭 m)
TREE = {
    "TL000101": ("메타세쿼이아", "H15.0xR40", 5.0),
    "TL000102": ("양버즘나무", "H14.0xR50", 9.0),
    "TL000103": ("느티나무", "H12.0xR50", 10.0),
    "TL000104": ("은행나무", "H12.0xR35", 6.0),
    "TL000105": ("단풍나무", "H6.0xR25", 6.0),
    "TL000106": ("목련", "H6.0xR25", 5.0),
    "TL000107": ("감나무", "H6.0xR20", 5.0),
    "TE000108": ("향나무", "H5.0xW3.0", 3.5),
    # 계획 신규
    "TL000201": ("이팝나무", "H4.0xR15", 3.5),
    "TL000202": ("왕벚나무", "H4.5xR15", 4.0),
    "TE000203": ("소나무", "H5.0xW2.5xR25", 3.5),
    "TL000204": ("산수유", "H3.0xR10", 3.0),
    "TL000205": ("느티나무", "H4.5xR20", 5.0),
    "TE000206": ("잣나무", "H3.5xW1.8", 2.5),
}
# 현황: 그 시절 단지처럼 수종이 단조로움 (느티나무·은행나무 위주 + 향나무), 같은 규격으로 줄 맞춰 심음
OLD_MIX = (("TL000103", 4), ("TL000104", 4), ("TE000108", 1))
NEW_MIX = (("TL000201", 3), ("TL000202", 2), ("TE000203", 5), ("TE000206", 3), ("TL000204", 1), ("TL000205", 2))


def pick(mix, key):
    tot = sum(w for _, w in mix); u = hh(key, "sp") * tot
    for b, w in mix:
        u -= w
        if u < 0: return b
    return mix[-1][0]


def plant_rect(g, mix, spacing, tag, avoid=(), jitter=0.35, one=False):
    """녹지 사각형 하나에 격자 + 흔들림으로 나무. avoid: 이미 있는 나무 [(x, y, 수관)] (겹치지 않게)."""
    trees = []
    w, h = g[2] - g[0], g[3] - g[1]
    if min(w, h) < 3.0:
        return trees
    edge = min(g[0], g[1], W - g[2], H - g[3]) < 0.5 and min(w, h) <= 4.5
    if edge:   # 경계 띠: 열식 (남·서 메타세쿼이아, 북·동 양버즘나무)
        blk = "TL000101" if (g[1] < 0.5 and w > h) or (g[0] < 0.5 and h > w) else "TL000102"
        if tag == "new":   # 계획에서 새로 생긴 경계 띠는 새 나무 (왕벚나무 열식)
            blk = "TL000202"
        sp = {"TL000101": 5.5, "TL000102": 8.0}.get(blk, 6.0)
        L = max(w, h); n = int((L - 2) // sp)
        for k in range(n + 1):
            s = 1 + (L - 2) * (k / n if n else 0.5)
            p = (g[0] + s, (g[1] + g[3]) / 2) if w > h else ((g[0] + g[2]) / 2, g[1] + s)
            if all(dist_rect(p, b) > 4 for b in OBST_BUILD) and not any(((p[0] - ax) ** 2 + (p[1] - ay) ** 2) ** 0.5 < (TREE[blk][2] + ac) / 2 * 0.6 for ax, ay, ac in avoid):
                trees.append((p[0], p[1], blk))
        return trees
    nx_, ny_ = max(1, int(w // spacing)), max(1, int(h // spacing))
    for i in range(nx_):
        for j in range(ny_):
            key = f"{tag}:{g[0]:.1f}:{g[1]:.1f}:{i}:{j}"
            blk = pick(mix, f"{tag}:{g[0]:.1f}:{g[1]:.1f}" if one else key); cr = TREE[blk][2]   # one: 녹지 한 덩어리에 한 수종
            x = g[0] + w * (i + 0.5) / nx_ + (hh(key, "x") - 0.5) * spacing * jitter
            y = g[1] + h * (j + 0.5) / ny_ + (hh(key, "y") - 0.5) * spacing * jitter
            m = min(cr / 2, w / 2 - 0.2, h / 2 - 0.2) * 0.6
            x = min(max(x, g[0] + m), g[2] - m); y = min(max(y, g[1] + m), g[3] - m)
            if any(dist_rect((x, y), b) < cr / 2 + 1.5 for b in OBST_BUILD):
                continue
            if any(((x - ax) ** 2 + (y - ay) ** 2) ** 0.5 < (cr + ac) / 2 * 0.8 for ax, ay, ac in list(avoid) + [(tx, ty, TREE[tb][2]) for tx, ty, tb in trees]):
                continue
            trees.append((round(x, 2), round(y, 2), blk))
    return trees


# ---------------------------------------------------------------- 현황 (before)
# 현황 주차 (준공 때 그린 주차면): 1994년 11월 개정 전 수도권 시 지역 평균 세대당 0.84대 수준 (서울신문 1994.9.29 보도, 원문 연혁 확인 필요)
#   동 사이마다 차로 두 개(옛 차로 AISLES + 앞 동 쪽 EXTRA). 옛 차로는 양쪽, EXTRA는 앞 동 쪽 한 줄만 직각주차, 북쪽 끝 차로는 두 줄.
#   두 주차장 사이는 5m 녹지 띠(가로수). 동 둘레는 그 시절 단지처럼 벽 → 화단 FLOWER m → 인도 WALK m → 주차면. 보유 차량이 주차면보다 많아 생기는 이중주차는 도면이 아니라 3D 차량 배치(단지 설정 '보유 차량')로 보여 줌
GATE_PATHS = [(0.0, 74.5, 4.0, 77.5), (148.5, AISLES[2][0], 151.5, 170.0)]   # 서쪽·북쪽 보행 쪽문에서 안쪽 차로까지
EXTRA = [(a1 + 5, y0 - FLOWER - WALK - 5) for (_, a1), (y0, _, _) in zip(AISLES, ROWS[1:])]   # 앞 동 남쪽 인도 앞 주차 한 줄 + 차로: (65.5, 71.5), (117.5, 123.5)
SEGS = ((12.0, 86.0), (106.0, 174.0))


def stall_rows_before():
    """(행 사각형, 주차면 [(x, y)], 건너는 길): 직각주차 2.5×5, 계단실 앞은 한 칸 비워 건너는 길."""
    rows, stalls, cross = [], [], []

    def row(y0, y1, segs, cores=()):
        for seg in segs:
            rows.append((seg[0], y0, seg[1], y1))
            x = seg[0]
            while x + 2.5 <= seg[1] + 1e-6:
                c = x + 1.25
                if any(abs(c - q) < 1.3 for q in cores) or any(g[0] - 1.2 < c < g[2] + 1.2 and g[1] < y1 and g[3] > y0 for g in GATE_PATHS):   # 계단실 앞·쪽문 길은 건너는 칸
                    cross.append((x, y0, x + 2.5, y1))
                else:
                    stalls.append((c, (y0 + y1) / 2))
                x += 2.5

    for k, (a0, a1) in enumerate(AISLES):
        row_cores = [c for d in DONGS if d["y1"] == ROWS[k][1] for c in d["cores"]]   # 이 차로 남쪽 동의 계단실
        row(a0 - 5, a0, SEGS, row_cores)
        row(a1, a1 + 5, SEGS)
    for e0, e1 in EXTRA:
        row(e1, e1 + 5, SEGS)   # 앞 동(남쪽 면) 인도 바로 앞 한 줄
    return rows, stalls, cross




def dong_walks(d, front=True):
    """동 둘레 인도: 현관 쪽은 캐노피 끝선에서, 남쪽·양 끝은 벽에서 화단 FLOWER(= 캐노피 깊이) 띄워 한 바퀴.
    현관 쪽 벽~캐노피 끝은 화단이고 캐노피 아래 출입 계단 자리만 포장"""
    x0, y0, x1, _ = d["bb"]; yb = d["y1"] + CORE_D + CANOPY   # 캐노피 끝선
    o = FLOWER + WALK
    out = [(x0 - o, yb, x1 + o, yb + WALK)]                       # 현관 쪽 인도
    out += [(c - ENTRY_W / 2, d["y1"] + CORE_D, c + ENTRY_W / 2, yb) for c in d["cores"]]   # 캐노피 아래 출입 계단
    out += [(x0 - o, y0 - o, x0 - FLOWER, yb), (x1 + FLOWER, y0 - o, x1 + o, yb)]   # 양 끝
    if front:
        out.append((x0 - o, y0 - o, x1 + o, y0 - FLOWER))         # 남쪽 (발코니 쪽)
    return out


def bed_shrubs(d):
    """동 화단 관목: 현관 쪽은 캐노피 끝선 안쪽 1m 회양목(출입 계단 자리 빼고), 남쪽 발코니 쪽 화단은 철쭉 0.8m 띠, 양 끝벽 화단은 회양목 줄"""
    x0, y0, x1, _ = d["bb"]; yb = d["y1"] + CORE_D + CANOPY
    out, xs = [], [x0 - FLOWER] + [v for c in d["cores"] for v in (c - ENTRY_W / 2 - 0.3, c + ENTRY_W / 2 + 0.3)] + [x1 + FLOWER]
    for k in range(0, len(xs), 2):
        if xs[k + 1] - xs[k] > 1.5:
            out.append(((xs[k], yb - 1.0, xs[k + 1], yb), "회양목", "H0.6xW0.6", int((xs[k + 1] - xs[k]) * 1.0 * 9)))
    out.append(((x0 + 0.5, y0 - FLOWER + 0.2, x1 - 0.5, y0 - FLOWER + 1.0), "산철쭉", "H0.4xW0.4", int((x1 - x0 - 1) * 0.8 * 9)))
    for xa in (x0 - FLOWER + 0.2, x1 + FLOWER - 1.0):   # 양 끝벽 화단 바깥줄 회양목
        out.append(((xa, y0 - FLOWER + 0.2, xa + 0.8, yb - 0.2), "회양목", "H0.6xW0.6", int((yb - y0 + FLOWER - 0.4) * 0.8 * 9)))
    return out


def parking_bands():
    """동 사이 주차 띠 (서쪽 연결 차로 ~ 동쪽 연결 차로, 앞 동 인도 ~ 뒤 동 인도): 그 시절 단지처럼 녹지 없이 모두 아스팔트"""
    out = []
    for k, (a0, a1) in enumerate(AISLES):
        hi = ROWS[k + 1][0] - FLOWER - WALK if k + 1 < len(ROWS) else a1 + 5
        out.append((RING[0][0], a0 - 5, RING[1][1], hi))
    return out


def paving_before():
    pv = parking_bands()
    for a0, a1 in AISLES:
        pv.append((RING[0][0], a0, RING[1][1], a1))                     # 동서 차로
    for e0, e1 in EXTRA:
        pv.append((RING[0][0], e0, RING[1][1], e1))
    pv.append((RING[0][0], AISLES[0][0], RING[0][1], AISLES[2][1]))   # 서쪽 연결
    pv.append((RING[1][0], AISLES[0][0], RING[1][1], AISLES[2][1]))   # 동쪽 연결
    pv.append((MAIN[0], 0.0, MAIN[1], AISLES[0][0]))                  # 정문 → 첫 차로
    pv.append((MAIN[0], AISLES[0][1], MAIN[1], AISLES[1][0]))         # 중앙 차로
    pv.append((MAIN[0], AISLES[1][1], MAIN[1], AISLES[2][0]))
    for d in DONGS:   # 동 둘레 인도 (벽 → 화단 → 인도)
        pv += dong_walks(d)
    y0 = ROWS[0][0] - FLOWER - WALK   # 101·102동 남쪽 인도를 중앙 차로·놀이터·쉼터까지 이음
    pv.append((COLS[0][1] + FLOWER, y0, MAIN[0], y0 + WALK)); pv.append((MAIN[1], y0, COLS[1][0] - FLOWER, y0 + WALK))
    pv.append((176.0, 0.0, 216.0, 8.0))                                # 상가 앞 보도
    pv.append((182.0, 24.0, 212.0, 30.0)); pv.append((182.0, 30.0, 186.0, 49.5))   # 상가 뒤·관리동 가는 길
    pv.append((186.0, 49.5, 206.0, 64.0))                              # 관리동 앞마당
    pv += GATE_PATHS + guard_aprons()
    return pv


def guard_aprons():
    """경비실 둘레 1.2m 포장(보도 최소 폭). 경비실이 동 인도에서 0.3m 떨어져 있어 둘레 포장이 인도와 바로 이어짐"""
    out = []
    for d in DONGS:
        g = guard_rect(d)
        out.append((g[0] - 1.2, g[1] - 1.2, g[2] + 1.2, g[3] + 1.2))
    return out


PADS_BEFORE = {   # 시설 바닥 (layer, 사각형)
    "sand1": ("0L-현황-PAVE-모래", (28.0, 4.0, 50.0, 18.0)),   # 모래 놀이터: 그네·미끄럼틀·시소·회전무대·정글짐·철봉
    "sand1c": ("0L-현황-PAVE-보도블록", (37.0, 17.0, 39.0, 24.5)),
    "rest": ("0L-현황-PAVE-보도블록", (122.0, 6.0, 138.0, 18.0)),
    "rest_c": ("0L-현황-PAVE-보도블록", (129.0, 18.0, 131.0, 24.5)),
    "jeong_c": ("0L-현황-PAVE-보도블록", (57.0, 18.0, 59.0, 24.5)),
    "jeong": ("0L-현황-PAVE-보도블록", (52.0, 8.0, 64.0, 18.0)),
    "gym": ("0L-현황-PAVE-보도블록", (66.0, 9.0, 76.0, 15.0)),
    "rec1": ("0L-현황-PAVE-보도블록", (101.2, AISLES[0][1], 106.0, AISLES[0][1] + 5)),   # 재활용보관소 바닥 (차로 북쪽, 중앙 도로와 주차면 사이)
    "rec2": ("0L-현황-PAVE-보도블록", (101.2, AISLES[1][1], 106.0, AISLES[1][1] + 5)),
}
FAC_BEFORE = [
    ("그네", 33.5, 14.5), ("미끄럼틀", 44.0, 14.8), ("시소", 31.5, 7.0), ("회전놀이기구", 37.5, 8.0), ("정글짐", 42.5, 8.0), ("철봉", 47.5, 8.0),
    ("등의자", 29.5, 17.0), ("등의자", 48.5, 17.2),
    ("등나무파고라", 130, 12), ("등의자", 124.5, 8.0), ("등의자", 135.5, 16.0),
    ("정자", 58, 13), ("허리돌리기", 69, 12), ("허리돌리기", 73, 12),
    ("재활용보관소", 103.6, AISLES[0][1] + 2.5), ("재활용보관소", 103.6, AISLES[1][1] + 2.5), ("자전거보관대", 103.55, AISLES[0][0] - 2.5),
    ("보행쪽문", 1.0, 76.0), ("보행쪽문", 150.0, 169.0),   # 구축 단지는 차량 문주 없음
]


def plan_before():
    rows, stalls, cross = stall_rows_before()
    pv = paving_before()
    pads = [r for _, r in PADS_BEFORE.values()]
    obst = OBST_SHAPE + pv + rows + pads
    gs = greens(obst)
    trees = []
    for g in sorted(gs, key=lambda g: min(g[2] - g[0], g[3] - g[1]) > 4.5):   # 경계 열식 먼저, 그다음 넓은 녹지 (앞서 심은 나무와 간격)
        trees += plant_rect(g, OLD_MIX, 9.0, "old", [(x, y, TREE[b][2]) for x, y, b in trees], jitter=0.0, one=True)
    # 주차장 가장자리 사철나무 생울타리 (주차 행이 녹지와 맞닿은 쪽 1m)
    hedges = []
    for r in rows:
        for g in gs:
            if abs(g[1] - r[3]) < 1e-6 and g[0] < r[2] and g[2] > r[0]:
                hedges.append((max(g[0], r[0]), r[3], min(g[2], r[2]), r[3] + 1.0))
            if abs(g[3] - r[1]) < 1e-6 and g[0] < r[2] and g[2] > r[0]:
                hedges.append((max(g[0], r[0]), r[1] - 1.0, min(g[2], r[2]), r[1]))
    hedges = [h for h in hedges if h[2] - h[0] > 3]
    return {"pv": pv + cross, "rows": rows, "stalls": stalls, "pads": PADS_BEFORE, "greens": gs, "trees": trees, "fac": FAC_BEFORE,
            "shrubs": [(h, "사철나무", "H1.2xW0.3", int((h[2] - h[0]) * 3)) for h in hedges] + [b for d in DONGS for b in bed_shrubs(d)], "tag": "현황"}


# ---------------------------------------------------------------- 리모델링 계획 (after)
PADS_AFTER = {
    "play": ("0L-계획-PAVE-탄성", (22.0, 60.0, 50.0, 76.0)),        # 통합놀이터
    "garden": ("0L-계획-PAVE-보도블록", (120.0, 60.0, 156.0, 75.0)),  # 커뮤니티 정원 광장
    "kitchen": ("0L-계획-PAVE-보도블록", (22.0, 112.0, 46.0, 126.0)),  # 텃밭
    "dog": ("0L-계획-PAVE-마사토", (58.0, 112.0, 80.0, 126.0)),       # 반려견 놀이터
    "gym": ("0L-계획-PAVE-탄성", (120.0, 112.0, 140.0, 124.0)),       # 운동 공간
    "jeong": ("0L-계획-PAVE-보도블록", (148.0, 113.0, 160.0, 124.0)),
    "kid": ("0L-계획-PAVE-탄성", (30.0, 5.0, 46.0, 17.0)),            # 유아 놀이터 (옛 모래 놀이터 자리)
    "kidc": ("0L-계획-PAVE-보도블록", (37.0, 17.0, 39.0, 24.5)),
    "rest": ("0L-계획-PAVE-보도블록", (122.0, 6.0, 138.0, 18.0)),
    "rest_c": ("0L-계획-PAVE-보도블록", (129.0, 18.0, 131.0, 24.5)),
    "ramp": ("0L-계획-PAVE-아스콘", (97.5, 1.0, 112.0, 28.0)),        # 지하주차장 출입구 자리 (정문 바로 안, 중앙 차로 동쪽)
    "rec1": ("0L-계획-PAVE-보도블록", (98.0, AISLES[0][1], 105.0, AISLES[0][1] + 5)),   # 재활용보관소 바닥 (차로 북쪽)
    "rec2": ("0L-계획-PAVE-보도블록", (98.0, AISLES[1][1], 105.0, AISLES[1][1] + 5)),
    "visit": ("0L-계획-PAVE-아스콘", (182.0, 30.0, 212.0, 41.0)),     # 방문자 주차 (상가 뒤, 동쪽 소방차 진입로에서)
}
FAC_AFTER = [
    ("어린이놀이시설", 36, 68), ("그네", 46, 72), ("미끄럼틀", 27, 64), ("등의자", 48, 62), ("등의자", 24, 74),
    ("파고라", 138, 67.5), ("앉음벽", 126, 62), ("앉음벽", 150, 62), ("벽천", 146, 72.5), ("흔들벤치", 124, 72), ("평상", 152, 69),
    ("텃밭", 28, 119), ("텃밭", 34, 119), ("텃밭", 40, 119), ("반려견놀이터", 69, 119),
    ("허리돌리기", 124, 118), ("허리돌리기", 128, 118), ("등의자", 136, 121), ("정자", 154, 118.5),
    ("어린이놀이시설", 38, 11), ("피크닉테이블", 44, 15),
    ("파고라", 130, 12), ("흔들벤치", 125, 9), ("흔들벤치", 135, 9), ("등의자", 125, 15), ("등의자", 135, 15),
    ("지하주차장출입구", 105.0, 14.5), ("재활용보관소", 101.5, AISLES[0][1] + 2.5), ("재활용보관소", 101.5, AISLES[1][1] + 2.5), ("자전거보관대", 101.5, AISLES[0][1] + 6.0),
    ("문주", 93.5, 1.0), ("보행쪽문", 1.0, 76.0), ("보행쪽문", 150.0, 169.0),
] + [("소방차전용구역", d["bb"][0] + 20.0, (a0 + a1) / 2) for d in DONGS for (a0, a1), (_, y1, _) in zip(AISLES, ROWS) if d["y1"] == y1] + [
    ("소방차전용구역|v", 179.0, 40.0), ("소방차전용구역", 196.0, 56.0),
]


def paving_after():
    pv = []
    for a0, a1 in AISLES:   # 옛 차로 → 소방차 진입로 6m (투수블록)
        pv.append((RING[0][0], a0, RING[1][1], a1))
    pv.append((RING[0][0], AISLES[0][0], RING[0][1], AISLES[2][1]))
    pv.append((RING[1][0], AISLES[0][0], RING[1][1], AISLES[2][1]))
    pv.append((MAIN_AFTER[0], 0.0, MAIN_AFTER[1], AISLES[0][0]))
    pv.append((MAIN_AFTER[0], AISLES[0][1], MAIN_AFTER[1], AISLES[1][0]))
    pv.append((MAIN_AFTER[0], AISLES[1][1], MAIN_AFTER[1], AISLES[2][0]))
    pv.append((RING[1][0], 30.0, RING[1][1], AISLES[0][0]))   # 동쪽 진입로를 방문자 주차까지
    for d in DONGS:   # 동 둘레 화단·인도는 그대로, 현관 앞 마당: 계단실 앞을 옛 주차 한 줄 폭(5m)까지 넓힘
        pv += dong_walks(d)
        for c in d["cores"]:
            pv.append((c - 3.0, d["y1"] + CORE_D + CANOPY + WALK, c + 3.0, d["y1"] + CORE_D + CANOPY + WALK + 5))
    for _, y0, _ in ROWS:   # 동 남쪽 인도를 두 동 사이로 이음
        pv.append((COLS[0][1] + FLOWER, y0 - FLOWER - WALK, COLS[1][0] - FLOWER, y0 - FLOWER))
    for x in (46.0, 141.0):   # 남북 산책로 3m: 소방차 진입로에서 앞 동 인도까지 정원을 가로질러 이음
        for (_, a1), (y0, _, _) in zip(AISLES[:2], ROWS[1:]):
            pv.append((x, a1, x + 3, y0 - FLOWER - WALK))
    pv.append((176.0, 0.0, 216.0, 8.0))
    pv.append((182.0, 24.0, 212.0, 30.0))
    pv.append((186.0, 49.5, 206.0, 64.0))
    pv += GATE_PATHS + guard_aprons()
    return pv


def plan_after(before):
    pv = paving_after()
    pads = [r for _, r in PADS_AFTER.values()]
    obst = OBST_SHAPE + pv + pads
    gs = greens(obst)
    hard = pv + pads
    keep = [t for t in before["trees"] if not any(inside(t[:2], r, -TREE[t[2]][2] * 0.15) for r in hard) and any(inside(t[:2], g) for g in gs)]
    gone = len(before["trees"]) - len(keep)
    avoid = [(x, y, TREE[b][2]) for x, y, b in keep]
    new = []
    for g in gs:
        new += plant_rect(g, NEW_MIX, 10.0, "new", avoid + [(x, y, TREE[b][2]) for x, y, b in new])
    # 방문자 주차 10면 (상가 뒤, 남쪽 줄)
    stalls = [(187.25 + 2.5 * k, 32.5) for k in range(10)]
    ov = lambda r, q: r[0] < q[2] and r[2] > q[0] and r[1] < q[3] and r[3] > q[1]
    shrubs = [b for d in DONGS for b in bed_shrubs(d) if not any(ov(b[0], q) for q in pads)]   # 동 화단 관목은 그대로 (새 시설 바닥·지하주차장 출입구 자리만 뺌)
    DENS = {"산철쭉": 9, "영산홍": 9, "회양목": 6}
    for a0, a1 in AISLES:
        for g in gs:
            for y0, y1 in ((a1, a1 + 1.5), (a0 - 1.5, a0)):
                if not ((abs(g[1] - a1) < 1e-6 and y0 == a1) or (abs(g[3] - a0) < 1e-6 and y1 == a0)) or g[2] - g[0] < 4 or g[3] - g[1] < 3:
                    continue
                name = ("산철쭉", "영산홍", "회양목")[int(hh(f"hedge:{g[0]:.1f}:{y0:.1f}", "sp") * 3)]
                size = "H0.6xW0.6" if name == "회양목" else "H0.4xW0.5"
                shrubs.append(((g[0] + 0.5, y0, g[2] - 0.5, y1), name, size, int((g[2] - g[0] - 1) * 1.5 * DENS[name])))
    for key, (x0, y0, x1, y1), name, size, n in (
        ("p3", (52.0, 60.0, 84.0, 64.0), "수수꽃다리", "H1.5xW0.8", 60), ("p4", (106.0, 113.0, 118.0, 125.0), "조팝나무", "H1.0xW0.6", 90),
    ):
        if any(inside((x0, y0), g) and inside((x1, y1), g) for g in gs):   # 녹지 안에 다 들어갈 때만 (포장·현관 앞 마당을 덮지 않게)
            shrubs.append(((x0, y0, x1, y1), name, size, n))
    return {"pv": pv, "rows": [], "stalls": stalls, "pads": PADS_AFTER, "greens": gs, "trees": keep + new, "fac": FAC_AFTER,
            "shrubs": shrubs, "tag": "계획", "kept": len(keep), "gone": gone, "new": len(new)}


# ---------------------------------------------------------------- DXF
def base_dxf(P) -> str:
    d = Dxf()
    tag = P["tag"]
    lay = {"구역계": 7, "동외곽선": 8, "부대동": 8, "09-동명": 7, f"0L-{tag}-PAVE-아스콘": 8, f"0L-{tag}-PAVE-보도블록": 9,
           f"0L-{tag}-녹지": 3, "주차": 4, "0-도면명-TEXT": 7}
    for _, (l, _) in P["pads"].items():
        lay[l] = 30
    blocks = {"주차구획": lambda d: rect(d, "0", -1250, -2500, 1250, 2500)}
    header(d, lay, blocks)
    R(d, "구역계", 0, 0, W, H)
    for g in DONGS:
        poly(d, "동외곽선", [(x * M, y * M) for x, y in g["pts"]])
        x0, y0, x1, y1 = g["bb"]
        text(d, "09-동명", ((x0 + x1) / 2 - 2.5) * M, ((y0 + y1) / 2 + 0.5) * M, 1.8 * M, g["name"])
        text(d, "09-동명", ((x0 + x1) / 2 - 1.5) * M, ((y0 + y1) / 2 - 2.5) * M, 1.3 * M, f"{g['fl']}F")
    for name, fl, (x0, y0, x1, y1) in ANNEX:
        R(d, "부대동", x0, y0, x1, y1)
        if x1 - x0 > 5:
            text(d, "09-동명", (x0 + 1.5) * M, ((y0 + y1) / 2) * M, 1.4 * M, name)
            text(d, "09-동명", (x0 + 1.5) * M, ((y0 + y1) / 2 - 2.2) * M, 1.1 * M, f"{fl}F")
        else:   # 경비실: 작은 글자
            text(d, "09-동명", (x0 + 0.2) * M, ((y0 + y1) / 2) * M, 0.35 * M, name)
    asphalt, block = f"0L-{tag}-PAVE-아스콘", f"0L-{tag}-PAVE-보도블록"
    for r in P["pv"]:
        R(d, asphalt if (r[2] - r[0] >= 5.9 and r[3] - r[1] >= 5.9) else block, *r)
    for r in P["rows"]:
        R(d, asphalt, *r)
    for l, r in P["pads"].values():
        R(d, l, *r)
    for g in P["greens"]:
        R(d, f"0L-{tag}-녹지", *g)
    for x, y in P["stalls"]:
        insert(d, "주차", "주차구획", x * M, y * M)
    title = "가상 노후 단지 현황 배치도 (1990년 준공 가정, 시연용 가상 도면)" if tag == "현황" else "가상 노후 단지 리모델링 조경 계획 배치도 (동 배치 유지·지하주차장 신설, 시연용 가상 도면)"
    text(d, "0-도면명-TEXT", 2 * M, -6 * M, 2.0 * M, title)
    return footer(d)


def planting_dxf(P) -> str:
    d = Dxf()
    used = sorted({b for _, _, b in P["trees"]})
    blocks = {n: (lambda d: (circle(d, "0", 0, 0, 0.5), line(d, "0", -0.1, 0, 0.1, 0))) for n in used}
    header(d, {"_교목_Plant": 3, "_교목_Name": 7, "_교목_Size": 7, "_관목_Out": 92, "_관목_Name": 7, "_관목_Size": 7}, blocks, xref="BASE")
    by = {}
    for x, y, b in P["trees"]:
        w = TREE[b][2] * M
        d.g(0, "INSERT"); d.g(8, "_교목_Plant"); d.g(2, b); d.g(10, x * M); d.g(20, y * M); d.g(30, 0.0); d.g(41, w); d.g(42, w); d.g(43, w)
        by.setdefault(b, []).append((x, y))
    # 수종 표기: 블록마다 나무 몇 그루 옆에 "수량-수종"과 규격 (인출선 없이 가까운 나무로 짝지어짐)
    for b, pts in by.items():
        sp, size, cr = TREE[b]
        step = max(1, len(pts) // 4)
        for k in range(0, len(pts), step):
            x, y = pts[k]
            text(d, "_교목_Name", (x + cr / 2 * 0.3) * M, (y + 0.3) * M, 0.9 * M, f"{len(pts[k:k + step])}-{sp}")
            text(d, "_교목_Size", (x + cr / 2 * 0.3) * M, (y - 0.9) * M, 0.7 * M, size)
    for (x0, y0, x1, y1), name, size, n in P["shrubs"]:
        R(d, "_관목_Out", x0, y0, x1, y1)
        text(d, "_관목_Name", (x0 + 0.5) * M, (y0 + 0.3) * M, 0.6 * M, f"{n}-{name}")
        text(d, "_관목_Size", (x0 + 0.5) * M, (y0 - 0.5) * M, 0.5 * M, size)
    text(d, "_교목_Name", 2 * M, -9 * M, 1.5 * M, f"L-01 식재{'현황' if P['tag'] == '현황' else '계획'}도 (시연용 가상 도면)  단위 mm")
    return footer(d)


FAC_BLOCK = {   # 블록 이름 → 크기 (mm, 가로·세로). 구축 놀이기구는 KR-OLD 에셋 바닥 크기
    "그네": (3640, 2140), "미끄럼틀": (4320, 840), "시소": (3360, 560), "회전놀이기구": (2000, 2000), "정글짐": (2640, 2640), "철봉": (2940, 400), "등의자": (1800, 600), "등나무파고라": (7200, 5200),
    "정자": (4000, 4000), "허리돌리기": (1040, 640), "재활용보관소": (4000, 3000), "자전거보관대": (5000, 2000),
    "문주": (8000, 1500), "보행쪽문": (2000, 1500), "어린이놀이시설": (8000, 6000), "파고라": (5000, 4000), "앉음벽": (6000, 600),
    "벽천": (4000, 800), "흔들벤치": (1800, 900), "평상": (2400, 2400), "텃밭": (4000, 10000), "반려견놀이터": (12000, 10000),
    "피크닉테이블": (2000, 1800), "지하주차장출입구": (14300, 26100), "소방차전용구역": (12000, 6000),
}


def facility_dxf(P) -> str:
    d = Dxf()
    used = sorted({n.split("|")[0] for n, _, _ in P["fac"]})
    blocks = {n: (lambda w, h: lambda d: rect(d, "0", -w / 2, -h / 2, w / 2, h / 2))(*FAC_BLOCK[n]) for n in used}
    header(d, {"_l-계획-조경시설": 40, "_l-계획-TEXT": 7}, blocks, xref="BASE")
    for n, x, y in P["fac"]:
        n0 = n.split("|")[0]
        insert(d, "_l-계획-조경시설", n0, x * M, y * M, 90.0 if n.endswith("|v") else 0.0)
    return footer(d)


if __name__ == "__main__":
    before = plan_before()
    after = plan_after(before)
    for sub, P in (("before", before), ("after", after)):
        out = OUT / sub
        out.mkdir(parents=True, exist_ok=True)
        tag = P["tag"]
        names = {"BASE": base_dxf, f"L-01 식재{tag}도": planting_dxf, f"L-02 시설물{tag}도": facility_dxf}
        for old in out.glob("*.dxf"):
            old.unlink()
        for name, make in names.items():
            f = out / f"{name}.dxf"
            f.write_bytes(make(P).encode("cp949"))
            print(f.relative_to(ROOT), f.stat().st_size, "bytes")
    hh_ = sum(2 * 3 * fl for _, _, fl in ROWS) * 2
    print(f"세대(추정) {hh_} · 현황 주차 {len(before['stalls'])}면 ({len(before['stalls']) / hh_:.2f}대/세대) · 수목 {len(before['trees'])}주")
    print(f"계획: 지상 주차 {len(after['stalls'])}면 · 수목 보존 {after['kept']} · 제거 {after['gone']} · 신규 {after['new']}")
