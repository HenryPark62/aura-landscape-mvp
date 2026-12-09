"""한국 신축 아파트 단지 시설 에셋 (KR 시리즈) 만들기.

  python tools/make_kr_assets.py         →  static/models/kr/<ID>_<slug>.glb, catalog.json

- 실제 신축 단지(로드뷰·단지 사진, 내부 참고 자료)에서 본 일반 시설 형태를 따라 코드로 만든다
- 특정 캐릭터 테마·작가 조형물·브랜드 로고는 만들지 않는다 (일반형으로 대체)
- 치수는 사진 판독과 흔한 규격을 따른 추정. 추정한 부분은 catalog.json의 inferred에 적음
- 단위 m, Y축 위, 원점 바닥 중앙. 이름 규칙은 조경 에셋 v3와 같음 (KR-<분류>-<번호>_<slug>)
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from kr_mesh import Mesh, bent, box, boxc, circle, cyl, extrude, rrect, tube, write_glb

ROOT = Path(__file__).resolve().parent.parent
# 조경 에셋 v3 파이프라인으로 다시 만든 에셋 (저장소 밖 assets/kr_v1/scripts/kr.py). 여기 코드는 그 블록아웃 단계
# 2026-12-08: 모든 KR 에셋을 v3 파이프라인(assets/kr_v1, Blender)으로 다시 만듦. 이 스크립트는 처음 블록아웃 기록용 (v3 항목은 건너뜀)
V3 = {"KR-PLY-001", "KR-WAT-001", "KR-FAC-001", "KR-LGT-001", "KR-FAC-005"}
OUT = ROOT / "static" / "models" / "kr"

MATS = {
    "granite": dict(color=(0.60, 0.59, 0.56), rough=0.55),
    "granite_dark": dict(color=(0.30, 0.30, 0.31), rough=0.5),
    "white": dict(color=(0.93, 0.93, 0.91), rough=0.35, metal=0.1),
    "glass": dict(color=(0.55, 0.66, 0.70), alpha=0.28, rough=0.05, metal=0.3),
    "water": dict(color=(0.10, 0.22, 0.26), alpha=0.88, rough=0.02, metal=0.35),
    "waterfall": dict(color=(0.78, 0.88, 0.92), alpha=0.55, rough=0.05),
    "deck": dict(color=(0.52, 0.31, 0.19), rough=0.65),
    "wood": dict(color=(0.60, 0.38, 0.22), rough=0.6),
    "steel": dict(color=(0.80, 0.80, 0.82), rough=0.25, metal=0.9),
    "dark_metal": dict(color=(0.17, 0.18, 0.19), rough=0.45, metal=0.6),
    "teal": dict(color=(0.08, 0.50, 0.58), rough=0.45),
    "navy": dict(color=(0.10, 0.20, 0.42), rough=0.45),
    "red": dict(color=(0.78, 0.14, 0.12), rough=0.45),
    "yellow": dict(color=(0.96, 0.76, 0.12), rough=0.45),
    "orange": dict(color=(0.92, 0.45, 0.12), rough=0.45),
    "asphalt": dict(color=(0.20, 0.20, 0.21), rough=0.9),
    "tunnel": dict(color=(0.03, 0.03, 0.035), rough=1.0),
    "kr_hole": dict(color=(0, 0, 0), rough=1.0),
    "lime": dict(color=(0.50, 0.76, 0.16), rough=0.4, metal=0.3),
    "beige": dict(color=(0.86, 0.82, 0.74), rough=0.6),
    "solar": dict(color=(0.08, 0.12, 0.22), rough=0.15, metal=0.6),
    "soil": dict(color=(0.36, 0.27, 0.19), rough=1.0),
    "plant": dict(color=(0.28, 0.48, 0.22), rough=0.8),
    "lamp": dict(color=(0.95, 0.70, 0.40), rough=0.4, emissive=(0.9, 0.55, 0.25)),
    "black": dict(color=(0.05, 0.05, 0.05), rough=0.5),
    "lamp_pole": dict(color=(0.16, 0.19, 0.26), rough=0.45, metal=0.5),
    "lamp_led": dict(color=(1.0, 0.97, 0.9), rough=0.3, emissive=(1.0, 0.95, 0.85)),
    "panel": dict(color=(0.22, 0.22, 0.24), alpha=0.75, rough=0.2, metal=0.3),
}


# ------------------------------------------------------------ 1. 반사 수조 + 낙수벽
def reflecting_pool(L=20.0, W=4.0):
    m = Mesh(); rim = 0.4; step = 0.3
    # 화강석 테두리 2단 (바깥 낮은 단 + 안쪽 높은 단)
    for (a, h) in ((rim + step, 0.12), (rim, 0.32)):
        box(m, "granite", -L / 2 - a, -W / 2 - a, 0, L / 2 + a, -W / 2, h)
        box(m, "granite", -L / 2 - a, W / 2, 0, L / 2 + a, W / 2 + a, h)
        box(m, "granite", -L / 2 - a, -W / 2, 0, -L / 2, W / 2, h)
    box(m, "granite_dark", -L / 2, -W / 2, 0, L / 2, W / 2, 0.05)                     # 바닥
    box(m, "water", -L / 2, -W / 2, 0.05, L / 2, W / 2, 0.28)                          # 물
    # 낙수벽: 끝에 화강석 벽, 앞면에 얇은 물막
    box(m, "granite", L / 2, -W / 2 - rim - step, 0, L / 2 + 0.7, W / 2 + rim + step, 1.25)
    box(m, "granite_dark", L / 2 - 0.02, -W / 2 + 0.1, 0.3, L / 2, W / 2 - 0.1, 1.15)
    box(m, "waterfall", L / 2 - 0.06, -W / 2 + 0.15, 0.28, L / 2 - 0.03, W / 2 - 0.15, 1.15)
    return m


# ------------------------------------------------------------ 2. 카페 파빌리온 (흰 평지붕 + 통유리 + 데크)
def cafe_pavilion(W=9.0, D=5.0, H=3.1):
    m = Mesh()
    box(m, "deck", -W / 2 - 1.2, -D / 2 - 1.5, 0, W / 2 + 1.2, D / 2 + 0.5, 0.18)        # 데크 (앞쪽이 넓음)
    box(m, "white", -W / 2 - 0.5, -D / 2 - 0.5, H - 0.3, W / 2 + 0.5, D / 2 + 0.5, H)  # 지붕판
    posts = [(-W / 2, -D / 2), (W / 2, -D / 2), (W / 2, D / 2), (-W / 2, D / 2), (-W / 6, -D / 2), (W / 6, -D / 2), (-W / 6, D / 2), (W / 6, D / 2)]
    for x, y in posts:
        boxc(m, "white", x, y, 0.18, 0.14, 0.14, H - 0.48)
    # 유리벽 (사방). 뒤쪽 한 칸은 불투명 벽(주방)
    for y in (-D / 2, D / 2):
        box(m, "glass", -W / 2, y - 0.02, 0.18, W / 2, y + 0.02, H - 0.3)
    box(m, "glass", -W / 2 - 0.02, -D / 2, 0.18, -W / 2 + 0.02, D / 2, H - 0.3)
    box(m, "white", W / 2 - 0.1, -D / 2, 0.18, W / 2, D / 2, H - 0.3)
    for x in np.linspace(-W / 2, W / 2, 7)[1:-1]:                                      # 유리 칸 나눔 프레임
        for y in (-D / 2, D / 2):
            boxc(m, "dark_metal", x, y, 0.18, 0.05, 0.06, H - 0.48)
    # 안쪽: 바 테이블 + 원형 테이블·의자 + 펜던트 조명
    box(m, "steel", W / 2 - 1.0, -D / 2 + 0.6, 0.18, W / 2 - 0.4, D / 2 - 0.6, 1.25)
    box(m, "white", W / 2 - 1.1, -D / 2 + 0.5, 1.25, W / 2 - 0.3, D / 2 - 0.5, 1.3)
    for i, (x, y) in enumerate([(-3, -0.8), (-1, 0.9), (1, -0.8), (-3, 1.2), (1, 1.2)]):
        cyl(m, "deck", x, y, 0.92, 0.38, 0.04); cyl(m, "dark_metal", x, y, 0.18, 0.04, 0.74, 8)
        for dx in (-0.55, 0.55):
            boxc(m, "white", x + dx, y, 0.62, 0.4, 0.4, 0.04); boxc(m, "white", x + dx * 1.35, y, 0.62, 0.04, 0.4, 0.45)
            for cx in (-0.17, 0.17):
                for cy in (-0.17, 0.17):
                    boxc(m, "white", x + dx + cx, y + cy, 0.18, 0.03, 0.03, 0.44)
    for x in (-3, -1, 1):
        cyl(m, "dark_metal", x, 0, H - 1.0, 0.01, 0.7, 6, cap=False)
        cyl(m, "lamp", x, 0, H - 1.25, 0.18, 0.28, 16, r1=0.03)
    # 바깥 데크 테이블 2조 + 파라솔 1
    for x in (-3.5, -1.0):
        cyl(m, "wood", x, -D / 2 - 0.9, 0.85, 0.35, 0.04); cyl(m, "dark_metal", x, -D / 2 - 0.9, 0.18, 0.04, 0.67, 8)
    cyl(m, "dark_metal", 2.5, -D / 2 - 0.9, 0.18, 0.025, 2.2, 8)
    cyl(m, "red", 2.5, -D / 2 - 0.9, 2.15, 1.3, 0.35, 24, r1=0.05)
    return m


# ------------------------------------------------------------ 3. 평지붕 그늘 쉼터 (놀이터 옆)
def flat_shelter(S=3.6, H=2.7):
    m = Mesh(); p = 0.18
    for x in (-S / 2 + p / 2, S / 2 - p / 2):
        for y in (-S / 2 + p / 2, S / 2 - p / 2):
            boxc(m, "beige", x, y, 0, p, p, H)
    box(m, "white", -S / 2 - 0.15, -S / 2 - 0.15, H, S / 2 + 0.15, S / 2 + 0.15, H + 0.28)   # 지붕 테
    box(m, "solar", -S / 2 + 0.25, -S / 2 + 0.25, H + 0.2, S / 2 - 0.25, S / 2 - 0.25, H + 0.3)  # 지붕 위 패널
    box(m, "granite", -S / 2, -S / 2, 0, S / 2, S / 2, 0.08)
    # 안쪽 ㄱ자 벤치 (목재 좌판)
    box(m, "wood", -S / 2 + 0.25, S / 2 - 0.75, 0.42, S / 2 - 0.25, S / 2 - 0.3, 0.47)
    box(m, "wood", -S / 2 + 0.25, -S / 2 + 0.3, 0.42, -S / 2 + 0.7, S / 2 - 0.75, 0.47)
    for x, y in ((-1.2, S / 2 - 0.52), (1.2, S / 2 - 0.52), (-S / 2 + 0.47, -1.0), (-S / 2 + 0.47, 0.6)):
        boxc(m, "dark_metal", x, y, 0.08, 0.06, 0.3, 0.34)
    return m


# ------------------------------------------------------------ 4. 놀이탑 세트 (일반형: 망루 탑 + 튜브 미끄럼틀 + 터널 + 작은 탑)
def play_tower():
    m = Mesh()
    # 큰 탑: 세로 줄무늬 원통 + 원판 지붕
    cyl(m, "navy", 0, 0, 0, 0.95, 3.4, 32)
    for k in range(16):
        a = k / 16 * 2 * np.pi
        boxc(m, "teal" if k % 2 else "orange", 0.97 * np.cos(a), 0.97 * np.sin(a), 0.2, 0.08, 0.08, 3.0)
    cyl(m, "teal", 0, 0, 3.4, 1.35, 0.25, 40); cyl(m, "navy", 0, 0, 3.65, 1.25, 0.35, 40); cyl(m, "teal", 0, 0, 4.0, 1.25, 0.08, 40, r1=0.2)
    # 튜브 미끄럼틀: 탑 2.6m 높이에서 돌아 내려옴 (은색)
    t = np.linspace(0, 1, 48); ang = -0.5 + t * 1.3; rad = 1.25 + t * 3.4
    path = np.stack([rad * np.cos(ang), rad * np.sin(ang), 0.35 + 2.3 * (1 - t) ** 1.4], 1)   # 탑 옆에서 바깥으로 휘며 내려옴
    tube(m, "steel", path, 0.38, 24)
    # 터널: 탑에서 작은 탑으로 (청록 원통, 지면 위 1m)
    tube(m, "teal", np.array([[-0.9, 0, 1.2], [-2.0, 0, 1.15], [-3.6, 0, 1.1]]), 0.55, 24)
    for x in (-1.6, -2.4, -3.2):
        cyl(m, "dark_metal", x, -0.4, 0, 0.05, 0.6, 8); cyl(m, "dark_metal", x, 0.4, 0, 0.05, 0.6, 8)
    # 작은 탑: 사각 + 빨간 박공 지붕
    boxc(m, "yellow", -4.5, 0, 0, 1.4, 1.4, 1.1); box(m, "red", -5.3, -0.8, 1.1, -3.7, 0.8, 1.25)
    for x in (-5.15, -3.85):
        for y in (-0.65, 0.65):
            cyl(m, "dark_metal", x, y, 1.25, 0.05, 1.4, 8)
    extrude(m, "red", [[-5.4, -0.9], [-3.6, -0.9], [-3.6, 0.9], [-5.4, 0.9]], 2.65, 0.12)
    # 사다리 (탑 뒤쪽)
    for y in (-0.35, 0.35):
        tube(m, "dark_metal", np.array([[0.9, y, 0], [1.6, y, 0], [1.0, y, 2.6]]) * [1, 1, 1], 0.04, 8)
    for z in np.linspace(0.4, 2.4, 6):
        x = 1.6 - (z / 2.6) * 0.6
        tube(m, "yellow", np.array([[x, -0.35, z], [x, 0.35, z]]), 0.035, 8)
    return m


# ------------------------------------------------------------ 5. 배 모양 놀이대
def boat_play(L=3.2, W=1.5):
    m = Mesh()
    hull = [[-L / 2, -W / 2], [L / 4, -W / 2], [L / 2, 0], [L / 4, W / 2], [-L / 2, W / 2]]
    extrude(m, "red", hull, 0, 0.7)
    extrude(m, "wood", [[x * 0.92, y * 0.85] for x, y in hull], 0.7, 0.04, side=False)
    boxc(m, "teal", -0.6, 0, 0.74, 1.0, 1.0, 0.9); extrude(m, "navy", rrect(1.2, 1.2, 0.2), 1.64, 0.12)
    cyl(m, "dark_metal", 0.6, 0, 0.74, 0.05, 1.6, 8); cyl(m, "yellow", 0.6, 0, 2.3, 0.18, 0.06, 16)
    box(m, "dark_metal", -L / 2 - 0.1, -W / 2 - 0.1, 0, L / 2, W / 2 + 0.1, 0.1)
    return m


# ------------------------------------------------------------ 6. 스프링 흔들놀이 (일반형 동물 없이 둥근 좌석)
def spring_rider(color="yellow"):
    m = Mesh()
    cyl(m, "dark_metal", 0, 0, 0, 0.28, 0.06, 20)
    a = np.linspace(0, 8 * np.pi, 160); tube(m, "dark_metal", np.stack([0.12 * np.cos(a), 0.12 * np.sin(a), 0.06 + a / (8 * np.pi) * 0.38], 1), 0.025, 8)
    cyl(m, color, 0, 0, 0.44, 0.22, 0.12, 20, r1=0.3); boxc(m, color, 0, 0, 0.56, 0.75, 0.32, 0.12)
    boxc(m, color, 0.32, 0, 0.56, 0.14, 0.3, 0.45); tube(m, "dark_metal", np.array([[0.35, -0.22, 0.92], [0.35, 0.22, 0.92]]), 0.025, 8, cap=True)
    return m


# ------------------------------------------------------------ 7. 강관 프레임 평상
def frame_bench(S=2.2, H=2.4):
    m = Mesh(); r = 0.035
    for x in (-S / 2, S / 2):
        for y in (-S / 2, S / 2):
            tube(m, "white", np.array([[x, y, 0], [x, y, H]]), r, 12)
    for p, q in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
        tube(m, "white", np.array([[p[0] * S / 2, p[1] * S / 2, H], [q[0] * S / 2, q[1] * S / 2, H]]), r, 12)
        tube(m, "white", np.array([[p[0] * S / 2, p[1] * S / 2, 0.38], [q[0] * S / 2, q[1] * S / 2, 0.38]]), r, 12)
    box(m, "wood", -S / 2, -S / 2, 0.4, S / 2, S / 2, 0.46)
    return m


# ------------------------------------------------------------ 8. 철판 텃밭 상자
def planter_box(W=3.0, D=1.2, H=0.5, t=0.012):
    m = Mesh()
    box(m, "dark_metal", -W / 2, -D / 2, 0, W / 2, -D / 2 + t, H); box(m, "dark_metal", -W / 2, D / 2 - t, 0, W / 2, D / 2, H)
    box(m, "dark_metal", -W / 2, -D / 2, 0, -W / 2 + t, D / 2, H); box(m, "dark_metal", W / 2 - t, -D / 2, 0, W / 2, D / 2, H)
    box(m, "soil", -W / 2 + t, -D / 2 + t, 0, W / 2 - t, D / 2 - t, H - 0.08)
    rng = np.random.default_rng(3)
    for _ in range(14):
        x, y = rng.uniform(-W / 2 + 0.2, W / 2 - 0.2), rng.uniform(-D / 2 + 0.2, D / 2 - 0.2)
        cyl(m, "plant", x, y, H - 0.08, rng.uniform(0.08, 0.14), rng.uniform(0.1, 0.25), 8, r1=0.02)
    return m


# ------------------------------------------------------------ 9. 보안등 (짙은 남색·회색 원형 기둥 + 굽은 목 + 타원형 납작 LED 머리)
def security_lamp(H=5.0):
    m = Mesh()
    cyl(m, "lamp_pole", 0, 0, 0, 0.16, 0.35, 24, r1=0.07)                     # 원뿔형 밑동
    cyl(m, "lamp_pole", 0, 0, 0.35, 0.065, H - 0.95, 20, r1=0.055)
    neck = bent([[0, 0, H - 0.6], [0, 0, H - 0.25], [0.35, 0, H - 0.05], [0.55, 0, H - 0.05]], 0.25, 8)
    tube(m, "lamp_pole", neck, 0.05, 12)
    head = np.array([[0.4 + 0.55 * np.cos(a) * 0.5, 0.28 * np.sin(a)] for a in np.linspace(0, 2 * np.pi, 28, endpoint=False)]) + [0.25, 0]
    extrude(m, "lamp_pole", head, H - 0.12, 0.1, bottom=False)
    extrude(m, "lamp_led", head * [0.92, 0.8] + [0.04, 0], H - 0.125, 0.006, side=False, top=False, bottom=True)
    return m


# ------------------------------------------------------------ 10. 분리수거장 (짙은 회색 금속 박스 + 평지붕 처마 + 반투명 위판 + 아래 루버)
def recycle_house(W=6.0, D=2.6, H=2.6):
    m = Mesh(); t = 0.08
    box(m, "granite", -W / 2 - 0.1, -D / 2 - 0.1, 0, W / 2 + 0.1, D / 2 + 0.1, 0.3)                       # 화강석 기단
    box(m, "dark_metal", -W / 2 - 0.45, -D / 2 - 0.45, H, W / 2 + 0.45, D / 2 + 0.45, H + 0.18)           # 평지붕 처마
    for x in np.linspace(-W / 2, W / 2, 5):
        for y in (-D / 2, D / 2):
            boxc(m, "dark_metal", x, y, 0.3, 0.1, 0.1, H - 0.3)
    for y, sgn in ((-D / 2, -1), (D / 2, 1)):                                                             # 긴 면: 위 반투명, 아래 루버
        box(m, "panel", -W / 2, y - t / 2, 1.35, W / 2, y + t / 2, H - 0.05)
        for z in np.arange(0.45, 1.3, 0.12):
            box(m, "dark_metal", -W / 2, y - 0.04 + sgn * 0.02, z, W / 2, y + 0.04 + sgn * 0.02, z + 0.05)
    for x in (-W / 2, W / 2):                                                                             # 짧은 면
        box(m, "panel", x - t / 2, -D / 2, 1.35, x + t / 2, D / 2, H - 0.05)
        box(m, "dark_metal", x - t / 2, -D / 2, 0.3, x + t / 2, D / 2, 1.35)
    box(m, "dark_metal", -0.6, -D / 2 - 0.06, 0.3, 0.6, -D / 2 - 0.02, 2.1)                              # 출입구 문틀
    box(m, "black", -0.5, -D / 2 - 0.07, 0.3, 0.5, -D / 2 - 0.05, 2.0)
    box(m, "white", -1.2, -D / 2 - 0.07, 2.15, 1.2, -D / 2 - 0.05, 2.4)                                   # 이름판 자리 (글자 없음)
    return m


# ------------------------------------------------------------ 11. 지하 급배기 박스 (화강석 박스 + 화강석 상판 + 수평 루버)
def vent_box(W=2.6, D=1.3, H=1.2):
    m = Mesh()
    box(m, "granite", -W / 2, -D / 2, 0, W / 2, D / 2, H - 0.12)
    box(m, "granite", -W / 2 - 0.08, -D / 2 - 0.08, H - 0.12, W / 2 + 0.08, D / 2 + 0.08, H)
    for x0, x1 in ((-W / 2 + 0.15, -0.05), (0.05, W / 2 - 0.15)):
        box(m, "black", x0, -D / 2 - 0.02, 0.15, x1, -D / 2 + 0.01, H - 0.25)
        for z in np.arange(0.2, H - 0.3, 0.07):
            box(m, "dark_metal", x0, -D / 2 - 0.05, z, x1, -D / 2 - 0.01, z + 0.025)
    return m


# ------------------------------------------------------------ 12·13. 볼라드 (검정 강관 + 흰 반사띠 / 원형 화강석)
def bollard_steel():
    m = Mesh(); cyl(m, "black", 0, 0, 0, 0.06, 0.9, 20); cyl(m, "white", 0, 0, 0.72, 0.062, 0.05, 20, cap=False); cyl(m, "black", 0, 0, 0.9, 0.062, 0.03, 20, r1=0.04)
    return m


def bollard_stone():
    m = Mesh(); cyl(m, "granite", 0, 0, 0, 0.2, 0.55, 28); cyl(m, "granite", 0, 0, 0.55, 0.2, 0.06, 28, r1=0.16)
    return m


# ------------------------------------------------------------ 지하주차장 직선 경사로 (정문에서 곧게 들어가 내려감)
#   들어가는 쪽 = −y 끝(지면), 내려가는 쪽 = +y 끝(지하 drop m, 문틀·터널 입구). 두 차로(안쪽 폭 6.5m) + 양옆 옹벽·난간벽 + 아래 절반 유리 캐노피 + 높이 제한봉
#   재질 kr_hole 판은 앱에서 지면을 뚫는 데만 씀 (보이지 않음)
def straight_ramp(W=7.1, L=24.0, drop=3.3, wall=0.3, cap=1.1):
    m = Mesh(); h = W / 2; iw = h - wall; y0, y1, yf = -L / 2, L / 2, L / 2 - 2.5
    quad = lambda mat, a, b, c, d: m.add(mat, np.array([a, b, c, d], float), np.array([[0, 1, 2], [0, 2, 3]]))   # noqa: E731
    quad("kr_hole", (-iw, y0, 0.03), (iw, y0, 0.03), (iw, y1, 0.03), (-iw, y1, 0.03))
    quad("asphalt", (-iw, y0, 0.0), (iw, y0, 0.0), (iw, yf, -drop), (-iw, yf, -drop))                  # 경사면
    quad("asphalt", (-iw, yf, -drop), (iw, yf, -drop), (iw, y1, -drop), (-iw, y1, -drop))            # 아래 평평한 구간
    zs = lambda y: -drop * min(1.0, (y - y0) / (yf - y0))                                             # noqa: E731
    for x0, x1, mat in ((-0.12, -0.04, "yellow"), (0.04, 0.12, "yellow"), (-iw + 0.15, -iw + 0.27, "white"), (iw - 0.27, iw - 0.15, "white")):   # 중앙선(복선)·가장자리선
        quad(mat, (x0, y0 + 0.5, zs(y0 + 0.5) + 0.02), (x1, y0 + 0.5, zs(y0 + 0.5) + 0.02), (x1, yf, -drop + 0.02), (x0, yf, -drop + 0.02))
    for sg in (-1, 1):                                                                                # 옹벽 + 지면 위 난간벽
        xa, xb = sorted((sg * iw, sg * h)); box(m, "granite", xa, y0, -drop - 0.2, xb, y1, cap)
        box(m, "granite_dark", xa - 0.03, y0, cap, xb + 0.03, y1, cap + 0.08)                         # 두겁석
        box(m, "yellow", xa, y0 - 0.02, 0.0, xb, y0 + 0.25, cap)                                      # 들머리 보호대
    box(m, "granite", -h, y1 - wall, -drop + 2.5, h, y1, cap)                                         # 아래 끝 벽 (입구 위)
    quad("tunnel", (-iw, y1 - wall - 0.01, -drop), (iw, y1 - wall - 0.01, -drop), (iw, y1 - wall - 0.01, -drop + 2.5), (-iw, y1 - wall - 0.01, -drop + 2.5))
    box(m, "yellow", -iw, y1 - wall - 0.06, -drop + 2.3, iw, y1 - wall, -drop + 2.5)                  # 입구 위 높이 표시 띠
    # 캐노피: 아래쪽 2/3. 벽 위 기둥 + 가로보 + 얕은 박공 유리
    ca = y0 + L / 3; top = 3.0; ridge = 3.55
    for y in np.arange(ca, y1 + 0.01, (y1 - ca) / 5):
        for sg in (-1, 1):
            boxc(m, "dark_metal", sg * (h - wall / 2), y, cap, 0.12, 0.12, top - cap)
        tube(m, "dark_metal", np.array([[-h + wall / 2, y, top], [0, y, ridge], [h - wall / 2, y, top]]), 0.05, 8)
    for sg in (-1, 1):
        quad("glass", (sg * (h - wall / 2), ca, top + 0.05), (0, ca, ridge + 0.05), (0, y1, ridge + 0.05), (sg * (h - wall / 2), y1, top + 0.05))
        tube(m, "dark_metal", np.array([[sg * (h - wall / 2), ca, top], [sg * (h - wall / 2), y1, top]]), 0.05, 8)
    tube(m, "dark_metal", np.array([[0, ca, ridge], [0, y1, ridge]]), 0.05, 8)
    # 높이 제한봉 (들머리 안쪽 3m)
    yb = y0 + 3.0
    for sg in (-1, 1):
        boxc(m, "dark_metal", sg * (h - wall / 2), yb, cap, 0.14, 0.14, 2.75 - cap)
    tube(m, "yellow", np.array([[-h + wall / 2, yb, 2.6], [h - wall / 2, yb, 2.6]]), 0.07, 10, cap=True)
    for x in np.linspace(-iw + 0.6, iw - 0.6, 5):
        tube(m, "dark_metal", np.array([[x - 0.25, yb, 2.6], [x + 0.25, yb, 2.6]]), 0.075, 10)
    return m


ASSETS = [
    ("KR-PRK-003", "straight_ramp", "지하주차장 출입구 (직선 경사로)", "출입", straight_ramp, {},
     "정문에서 곧게 들어가 내려가는 두 차로 경사로. 화강석 옹벽·난간벽 + 아래쪽 유리 캐노피 + 높이 제한봉 + 터널 입구. 앱에서는 경사로 자리의 지면을 뚫어 속이 보임",
     "폭 7.1m(안쪽 6.5m)·길이 24m·깊이 3.3m(경사 약 15%), 캐노피·제한봉 높이"),
    ("KR-WAT-001", "reflecting_pool", "반사 수조 + 낙수벽", "수경시설", reflecting_pool, {"L": 20, "W": 4},
     "중앙 마당 긴 반사 수조. 화강석 2단 테두리, 끝에 화강석 낙수벽과 물막", "수조 길이·폭(사진에서 약 4×20m로 판독), 테두리 단 높이, 낙수벽 높이 1.25m"),
    ("KR-FAC-001", "cafe_pavilion", "카페 파빌리온", "휴게", cafe_pavilion, {"W": 9, "D": 5},
     "흰 평지붕 + 사방 통유리 + 목재 데크, 안에 원형 테이블·바 테이블·펜던트 조명", "평면 9×5m, 높이 3.1m, 기둥 간격, 내부 가구 배치"),
    ("KR-FAC-002", "flat_shelter", "평지붕 그늘 쉼터", "휴게", flat_shelter, {"S": 3.6},
     "놀이터 옆 사각 쉼터. 베이지 기둥 + 흰 지붕 테 + 지붕 위 패널, ㄱ자 목재 벤치", "3.6m 정사각, 높이 2.7m, 지붕 패널 종류"),
    ("KR-PLY-001", "play_tower", "놀이탑 세트 (일반형)", "놀이", play_tower, {},
     "원통 망루 탑 + 은색 튜브 미끄럼틀 + 청록 터널 + 작은 탑. 캐릭터 장식 없는 일반형", "탑 높이 4m, 미끄럼틀 경로, 터널 길이, 색 배합"),
    ("KR-PLY-002", "boat_play", "배 모양 놀이대", "놀이", boat_play, {},
     "빨간 선체 + 청록 선실 + 돛대", "길이 3.2m, 높이"),
    ("KR-PLY-003", "spring_rider", "스프링 흔들놀이", "놀이", spring_rider, {},
     "둥근 좌석 + 손잡이 + 코일 스프링. 동물·캐릭터 모양 없음", "치수 전부"),
    ("KR-FAC-003", "frame_bench", "강관 프레임 평상", "휴게", frame_bench, {},
     "흰 강관 사각 프레임 + 목재 평상", "2.2m 정사각, 프레임 높이 2.4m, 평상 높이 0.46m"),
    ("KR-FAC-004", "planter_box", "철판 텃밭 상자", "정원", planter_box, {},
     "짙은 회색 철판 상자 + 흙 + 작은 식물", "3×1.2×0.5m"),
    ("KR-LGT-001", "security_lamp", "보안등", "조명", security_lamp, {},
     "짙은 남색·회색 원형 기둥 + 원뿔형 밑동 + 굽은 목 + 타원형 납작 LED 머리", "높이 5m, 머리 크기"),
    ("KR-FAC-005", "recycle_house", "분리수거장", "편의", recycle_house, {},
     "짙은 회색 금속 박스, 평지붕 처마, 위 반투명 패널 + 아래 수평 루버, 화강석 기단. 이름판 자리만 (글자 없음)", "6×2.6×2.6m, 패널 높이"),
    ("KR-FAC-006", "vent_box", "지하 급배기 박스", "구조물", vent_box, {},
     "화강석 박스 + 화강석 상판 + 앞면 수평 루버 두 칸", "2.6×1.3×1.2m"),
    ("KR-FAC-007", "bollard_steel", "볼라드 (검정 강관)", "편의", bollard_steel, {},
     "검정 강관 + 흰 반사띠", "지름 12cm, 높이 0.9m"),
    ("KR-FAC-008", "bollard_stone", "볼라드 (원형 화강석)", "편의", bollard_stone, {},
     "원형 화강석 기둥, 위가 살짝 둥긂", "지름 40cm, 높이 0.6m"),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    cat = []
    old = {c["key"]: c for c in json.loads((OUT / "catalog.json").read_text(encoding="utf-8"))} if (OUT / "catalog.json").exists() else {}
    for aid, slug, name, cls, fn, kw, desc, inferred in ASSETS:
        key = f"{aid}_{slug}"
        if str(old.get(key, {}).get("stage", "")).startswith("v3"):   # v3 파이프라인(Blender)으로 다시 만든 것은 덮어쓰지 않음 (형상은 static/models/lod)
            cat.append(old[key]); continue
        info = write_glb(OUT / f"{key}.glb", fn(**kw), MATS, key)
        cat.append({"id": aid, "key": key, "name": name, "category": cls, "description": desc, "inferred": inferred,
                    "size_m": info["size_m"], "triangles": info["triangles"], "how_made": "tools/make_kr_assets.py 코드 모델링",
                    "reference": "실제 신축 단지 로드뷰·단지 사진 (내부 참고, 저장소 밖)"})
        print(f"{key:34s} {info['triangles']:6d} tris  {info['size_m']} m  {(OUT / (key + '.glb')).stat().st_size // 1024} KB")
    done = {c["key"] for c in cat}
    cat += [c for k, c in old.items() if k not in done]   # 이 스크립트에 없는 v3 에셋(출입·외곽 등)은 그대로 둠
    cat.sort(key=lambda c: c["id"])
    (OUT / "catalog.json").write_text(json.dumps(cat, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
