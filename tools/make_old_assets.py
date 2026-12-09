"""구축 단지(1980~90년대) 놀이시설 에셋 만들기 (KR-OLD 시리즈).

  python tools/make_old_assets.py   →  static/models/kr/KR-OLD-<번호>_<slug>.glb + catalog.json에 항목 추가·갱신

- 그 시절 단지 놀이터에 흔하던 철제 놀이기구: A형 철제 그네, 스테인리스 미끄럼틀, 철제 시소, 회전무대(뺑뺑이), 정글짐, 철봉
- 페인트칠한 강관(바랜 파랑·빨강·노랑·초록) + 녹 + 아연도금 사슬·스테인리스 판. 특정 제조사·캐릭터 모양 없음 (일반형)
- 치수는 흔한 규격을 따른 추정 (catalog.json의 inferred). 단위 m, Y축 위, 원점 바닥 중앙. 이름 KR-<분류>-<번호>_<slug>
- 형상 도구는 tools/kr_mesh.py (numpy만), 재질은 단색 값 (블록아웃 단계)
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from kr_mesh import Mesh, box, boxc, cyl, extrude, tube, write_glb

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "models" / "kr"

MATS = {   # 바랜 페인트 (채도 낮춤) + 녹 + 금속
    "p_blue": dict(color=(0.20, 0.36, 0.58), rough=0.7),
    "p_red": dict(color=(0.62, 0.17, 0.13), rough=0.7),
    "p_yellow": dict(color=(0.86, 0.66, 0.16), rough=0.7),
    "p_green": dict(color=(0.22, 0.48, 0.28), rough=0.7),
    "rust": dict(color=(0.42, 0.24, 0.13), rough=0.85),
    "galv": dict(color=(0.62, 0.63, 0.62), rough=0.45, metal=0.8),
    "stainless": dict(color=(0.78, 0.79, 0.80), rough=0.2, metal=0.95),
    "rubber": dict(color=(0.08, 0.08, 0.08), rough=0.9),
    "wood": dict(color=(0.45, 0.30, 0.18), rough=0.8),
    "concrete": dict(color=(0.58, 0.57, 0.54), rough=0.9),
    "conc_white": dict(color=(0.80, 0.78, 0.73), rough=0.85),
    "timber": dict(color=(0.36, 0.24, 0.15), rough=0.85),
    "leaf": dict(color=(0.20, 0.36, 0.14), rough=0.8),
    "leaf2": dict(color=(0.28, 0.45, 0.18), rough=0.8),
    "wisteria": dict(color=(0.55, 0.45, 0.70), rough=0.8),
    "trunk": dict(color=(0.30, 0.24, 0.18), rough=0.9),
}
R = 0.03   # 강관 반지름 (Ø60mm)


def pipe(m, mat, *pts, r=R):
    tube(m, mat, np.array(pts, float), r, 10, cap=True)


def footing(m, x, y):
    cyl(m, "concrete", x, y, -0.05, 0.12, 0.08, 12)   # 기초 콘크리트가 땅 위로 조금


def chain(m, a, b, mat="galv"):
    """사슬: 고리 대신 가는 마디 두 줄로 (멀리서 사슬처럼 보이게)"""
    a = np.array(a, float); b = np.array(b, float); n = max(2, int(np.linalg.norm(b - a) / 0.08))
    for k in range(n):
        p0 = a + (b - a) * k / n; p1 = a + (b - a) * (k + 0.8) / n
        off = np.array([0.008, 0, 0]) if k % 2 else np.array([0, 0.008, 0])
        tube(m, mat, np.array([p0 + off, p1 + off]), 0.006, 5)


# ------------------------------------------------------------ 1. A형 철제 그네 (2인)
def steel_swing(W=3.4, H=2.3, D=1.9):
    m = Mesh()
    for x in (-W / 2, W / 2):
        for y in (-D / 2, D / 2):
            pipe(m, "p_blue", (x, y, 0), (x * 0.98, 0, H)); footing(m, x, y)
        pipe(m, "p_blue", (x, -D * 0.28, 0.9), (x, D * 0.28, 0.9))   # A형 가로대
    pipe(m, "p_red", (-W / 2 - 0.08, 0, H), (W / 2 + 0.08, 0, H), r=0.045)   # 윗보
    for sx in (-W * 0.24, W * 0.24):
        for dy in (-0.2, 0.2):
            chain(m, (sx + dy * 0.1, dy, H - 0.04), (sx, dy, 0.5))
        boxc(m, "rubber", sx, 0, 0.44, 0.5, 0.18, 0.05)                 # 고무 좌석
        box(m, "rust", sx - 0.08, -0.25, H - 0.08, sx + 0.08, 0.25, H - 0.02)   # 걸이 쇠 녹
    return m


# ------------------------------------------------------------ 2. 스테인리스 미끄럼틀 (곧은 활주면 + 가파른 사다리)
def steel_slide(L=4.2, H=1.8, Wd=0.5):
    m = Mesh()
    top = -L / 2 + 0.6
    # 사다리: 페인트 강관 두 줄 + 발판 가로봉 (기울기 약 75도)
    for y in (-0.3, 0.3):
        pipe(m, "p_yellow", (-L / 2, y, 0), (top - 0.1, y, H + 0.85)); footing(m, -L / 2, y)
    for k in range(1, 7):
        z = k * H / 6.3; x = -L / 2 + (top - 0.1 + L / 2) * z / (H + 0.85)
        pipe(m, "galv", (x, -0.3, z), (x, 0.3, z), r=0.018)
    # 꼭대기 발판 + 손잡이 고리
    box(m, "galv", top - 0.25, -0.32, H - 0.03, top + 0.3, 0.32, H)
    for y in (-0.3, 0.3):
        pipe(m, "p_yellow", (top, y, H), (top + 0.25, y, H + 0.75), (top + 0.55, y, H + 0.4))
    # 활주면: 스테인리스 판 + 양옆 턱 (곧게 내려와 끝은 평평)
    x0, x1 = top + 0.3, L / 2 - 0.4
    for (xa, za, xb, zb) in ((x0, H, x1, 0.35), (x1, 0.35, L / 2, 0.3)):
        dx, dz = xb - xa, zb - za; Ls = np.hypot(dx, dz); c, s = dx / Ls, dz / Ls
        q = [(xa, za), (xb, zb), (xb - s * 0.03, zb + c * 0.03), (xa - s * 0.03, za + c * 0.03)]
        V = []
        for y in (-Wd / 2, Wd / 2):
            V += [(px, y, pz) for px, pz in q]
        V = np.array(V); F = np.array([[0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]])
        m.add("stainless", V, F)
        for y in (-Wd / 2 - 0.02, Wd / 2 - 0.02):
            V2 = np.array([(xa, y, za), (xb, y, zb), (xb, y, zb + 0.2), (xa, y, za + 0.2), (xa, y + 0.04, za), (xb, y + 0.04, zb), (xb, y + 0.04, zb + 0.2), (xa, y + 0.04, za + 0.2)])
            m.add("stainless", V2, np.array([[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [3, 2, 6], [3, 6, 7], [0, 4, 5], [0, 5, 1]]))
    # 활주면 받침 다리
    for x, z in ((x0 + (x1 - x0) * 0.45, H * 0.55), (x1, 0.35)):
        for y in (-0.22, 0.22):
            pipe(m, "p_yellow", (x, y, 0), (x, y, z - 0.02)); footing(m, x, y)
    return m


# ------------------------------------------------------------ 3. 철제 시소 (가운데 받침 + 긴 강판 보 + 손잡이 + 아래 폐타이어 완충)
def steel_seesaw(L=3.4):
    m = Mesh()
    boxc(m, "concrete", 0, 0, -0.05, 0.5, 0.35, 0.1)
    pipe(m, "p_green", (0, -0.15, 0), (0, -0.15, 0.48)); pipe(m, "p_green", (0, 0.15, 0), (0, 0.15, 0.48)); pipe(m, "p_green", (0, -0.17, 0.48), (0, 0.17, 0.48), r=0.04)
    tilt = np.radians(9)
    c, s = np.cos(tilt), np.sin(tilt)
    def P(x, z): return (x * c, 0, 0.5 + x * s + z)
    a, b = P(-L / 2, 0), P(L / 2, 0)
    V = np.array([(a[0], -0.11, a[2]), (b[0], -0.11, b[2]), (b[0], 0.11, b[2]), (a[0], 0.11, a[2])]); V2 = V + [0, 0, 0.06]
    VV = np.vstack([V, V2]); m.add("p_red", VV, np.array([[4, 5, 6], [4, 6, 7], [0, 2, 1], [0, 3, 2], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]]))
    for sg in (-1, 1):
        x = sg * (L / 2 - 0.35); px, _, pz = P(x, 0.06)
        boxc(m, "wood", px, 0, pz, 0.36, 0.26, 0.04)                                     # 나무 좌석
        hx, _, hz = P(x - sg * 0.3, 0.06)
        pipe(m, "p_yellow", (hx, -0.14, hz), (hx, -0.14, hz + 0.32), (hx, 0.14, hz + 0.32), (hx, 0.14, hz))   # 손잡이
        cyl(m, "rubber", sg * (L / 2 - 0.4), 0, 0, 0.28, 0.16, 16)                       # 폐타이어 완충
    return m


# ------------------------------------------------------------ 4. 회전무대 (뺑뺑이): 원판 + 바퀴살 손잡이
def merry_go_round(D=2.0):
    m = Mesh()
    r = D / 2
    cyl(m, "galv", 0, 0, 0, 0.14, 0.2, 16)
    cyl(m, "p_red", 0, 0, 0.2, r, 0.05, 40)
    cyl(m, "p_yellow", 0, 0, 0.25, r * 0.55, 0.012, 32)                    # 판 위 색 띠
    cyl(m, "rust", 0, 0, 0.25, 0.18, 0.015, 16)
    for k in range(6):
        a = k / 6 * 2 * np.pi; ca, sa = np.cos(a), np.sin(a)
        pipe(m, "p_blue", (ca * r * 0.92, sa * r * 0.92, 0.25), (ca * r * 0.9, sa * r * 0.9, 0.85), (ca * 0.12, sa * 0.12, 0.95))
    cyl(m, "p_blue", 0, 0, 0.85, 0.12, 0.14, 16)
    ring = [(np.cos(t) * r * 0.9, np.sin(t) * r * 0.9, 0.85) for t in np.linspace(0, 2 * np.pi, 37)]
    tube(m, "p_blue", np.array(ring), R, 10)
    return m


# ------------------------------------------------------------ 5. 정글짐 (3×3×3 칸 강관 격자)
def jungle_gym(S=2.4, n=3):
    m = Mesh()
    c = S / n; cols = ["p_red", "p_yellow", "p_blue", "p_green"]
    xs = [-S / 2 + c * i for i in range(n + 1)]; zs = [c * k for k in range(n + 1)]
    for i, x in enumerate(xs):
        for j, y in enumerate(xs):
            pipe(m, cols[(i + j) % 4], (x, y, 0), (x, y, zs[-1])); footing(m, x, y)
    for k, z in enumerate(zs[1:], 1):
        col = cols[k % 4]
        for x in xs:
            pipe(m, col, (x, xs[0], z), (x, xs[-1], z), r=0.022)
        for y in xs:
            pipe(m, col, (xs[0], y, z), (xs[-1], y, z), r=0.022)
    return m


# ------------------------------------------------------------ 6. 철봉 (높이 셋)
def chin_bars(W=2.7):
    m = Mesh()
    hs = (1.2, 1.5, 1.8); xs = np.linspace(-W / 2, W / 2, 4)
    for x, hp in zip(xs, (1.2, 1.5, 1.8, 1.8)):
        pipe(m, "p_green", (x, 0, 0), (x, 0, hp + 0.06), r=0.04); footing(m, x, 0)
    for (xa, xb), h in zip(zip(xs[:-1], xs[1:]), hs):
        pipe(m, "galv", (xa, 0, h), (xb, 0, h), r=0.018)
        box(m, "rust", xa + 0.1, -0.02, h - 0.02, xa + 0.25, 0.02, h + 0.02)
    return m


# ------------------------------------------------------------ 7. 등나무 퍼걸러 (콘크리트 기둥 + 목재 보·서까래 + 위를 덮은 등나무 덩굴, 아래 나무 벤치)
def wisteria_pergola(L=6.0, D=4.0, H=2.6):
    m = Mesh(); rng = np.random.default_rng(7)
    xs = np.linspace(-L / 2 + 0.3, L / 2 - 0.3, 3)
    for x in xs:
        for y in (-D / 2 + 0.3, D / 2 - 0.3):
            boxc(m, "conc_white", x, y, 0, 0.3, 0.3, H)
    for y in (-D / 2 + 0.3, D / 2 - 0.3):
        box(m, "timber", -L / 2 - 0.2, y - 0.1, H, L / 2 + 0.2, y + 0.1, H + 0.25)          # 보
    for x in np.arange(-L / 2, L / 2 + 0.01, 0.5):
        box(m, "timber", x - 0.04, -D / 2 - 0.25, H + 0.25, x + 0.04, D / 2 + 0.25, H + 0.4)  # 서까래
    # 등나무 줄기 (기둥 두 곳을 감고 올라감)
    for x, y in ((xs[0], -D / 2 + 0.3), (xs[-1], D / 2 - 0.3)):
        t = np.linspace(0, 1, 30); tube(m, "trunk", np.stack([x + 0.22 * np.cos(t * 12), y + 0.22 * np.sin(t * 12), t * (H + 0.35)], 1), 0.05, 6)
    # 덩굴 잎 덩어리: 지붕 위를 덮고 가장자리로 늘어짐 (작은 납작 상자를 겹쳐서) + 연보라 꽃송이 조금
    for k in range(260):
        x = rng.uniform(-L / 2 - 0.3, L / 2 + 0.3); y = rng.uniform(-D / 2 - 0.4, D / 2 + 0.4); edge = abs(y) > D / 2 - 0.1 or abs(x) > L / 2 - 0.1
        z = H + 0.42 + rng.uniform(0, 0.35) - (rng.uniform(0.1, 0.9) if edge and rng.random() < 0.5 else 0)
        s = rng.uniform(0.35, 0.7); boxc(m, "leaf" if rng.random() < 0.6 else "leaf2", x, y, z, s, s * rng.uniform(0.6, 1.0), s * 0.35)
    for k in range(40):
        x = rng.uniform(-L / 2, L / 2); y = rng.choice([-1, 1]) * rng.uniform(D / 2 - 0.2, D / 2 + 0.3)
        boxc(m, "wisteria", x, y, H + 0.0 - rng.uniform(0, 0.4), 0.12, 0.12, 0.35)
    # 아래 긴 나무 벤치 두 개 (콘크리트 다리)
    for y in (-D / 2 + 0.75, D / 2 - 0.75):
        for x in (-L / 2 + 0.8, 0, L / 2 - 0.8):
            boxc(m, "conc_white", x, y, 0, 0.12, 0.4, 0.42)
        for k in range(4):
            box(m, "wood", -L / 2 + 0.5, y - 0.2 + k * 0.1, 0.42, L / 2 - 0.5, y - 0.2 + k * 0.1 + 0.08, 0.46)
    return m


# ------------------------------------------------------------ 8. 나무 등의자 (콘크리트 다리 + 나무 살 좌판·등판)
def wood_bench(L=1.8):
    m = Mesh()
    for x in (-L / 2 + 0.2, L / 2 - 0.2):
        boxc(m, "conc_white", x, 0.05, 0, 0.1, 0.45, 0.42); boxc(m, "conc_white", x, -0.2, 0.42, 0.1, 0.08, 0.45)
    for k in range(4):
        box(m, "wood", -L / 2, -0.15 + k * 0.1, 0.42, L / 2, -0.15 + k * 0.1 + 0.08, 0.46)
    for k in range(3):
        z = 0.55 + k * 0.11; box(m, "wood", -L / 2, -0.25, z, L / 2, -0.21, z + 0.08)
    return m


# ------------------------------------------------------------ 9. 허리돌리기 (페인트 강관 기둥 + 손잡이 + 돌아가는 원판)
def waist_twister():
    m = Mesh()
    pipe(m, "p_yellow", (0, 0, 0), (0, 0, 1.25), r=0.045); footing(m, 0, 0)
    pipe(m, "p_yellow", (0, 0, 1.1), (0.35, 0, 1.15)); pipe(m, "p_yellow", (0.35, -0.25, 1.15), (0.35, 0.25, 1.15), r=0.025)
    cyl(m, "p_blue", 0.6, 0, 0.0, 0.32, 0.12, 24); cyl(m, "galv", 0.6, 0, 0.12, 0.3, 0.015, 24)
    pipe(m, "p_yellow", (0, 0, 0.06), (0.6, 0, 0.06), r=0.035)
    return m


ASSETS = [
    ("KR-OLD-001", "steel_swing", "A형 철제 그네", "놀이(구축)", steel_swing, "페인트 강관 A형 틀 + 빨간 윗보 + 아연도금 사슬 + 고무 좌석 2개", "폭 3.4m·높이 2.3m·다리 간격 1.9m, 좌석 높이 0.45m"),
    ("KR-OLD-002", "steel_slide", "스테인리스 미끄럼틀", "놀이(구축)", steel_slide, "가파른 강관 사다리 + 발판 + 곧은 스테인리스 활주면", "길이 4.2m·발판 높이 1.8m·활주면 폭 0.5m"),
    ("KR-OLD-003", "steel_seesaw", "철제 시소", "놀이(구축)", steel_seesaw, "가운데 강관 받침 + 붉은 철판 보 + 나무 좌석·손잡이 + 아래 폐타이어 완충", "길이 3.4m·받침 높이 0.5m"),
    ("KR-OLD-004", "merry_go_round", "회전무대 (뺑뺑이)", "놀이(구축)", merry_go_round, "빨간 원판 + 바퀴살 강관 손잡이 + 둥근 손잡이 고리", "지름 2.0m·판 높이 0.25m·손잡이 높이 0.85m"),
    ("KR-OLD-005", "jungle_gym", "정글짐", "놀이(구축)", jungle_gym, "3×3×3칸 강관 격자, 층마다 다른 색", "한 변 2.4m·칸 0.8m"),
    ("KR-OLD-006", "chin_bars", "철봉 (3단)", "운동(구축)", chin_bars, "높이 1.2·1.5·1.8m 철봉 세 칸", "폭 2.7m, 봉 Ø36mm"),
    ("KR-OLD-007", "wisteria_pergola", "등나무 퍼걸러", "휴게(구축)", wisteria_pergola, "흰 콘크리트 기둥 6 + 목재 보·서까래 + 지붕을 덮고 늘어진 등나무 덩굴(연보라 꽃 조금) + 아래 긴 나무 벤치 2", "6×4m·높이 2.6m, 덩굴 잎은 결정론 난수"),
    ("KR-OLD-008", "wood_bench", "나무 등의자 (콘크리트 다리)", "휴게(구축)", wood_bench, "콘크리트 다리 + 나무 살 좌판·등판", "길이 1.8m·좌판 높이 0.45m"),
    ("KR-OLD-009", "waist_twister", "허리돌리기 (구형)", "운동(구축)", waist_twister, "페인트 강관 기둥·손잡이 + 돌아가는 원판", "높이 1.25m·원판 지름 0.64m"),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / "catalog.json"
    cat = json.loads(p.read_text(encoding="utf-8")) if p.exists() else []
    cat = [c for c in cat if not c["id"].startswith("KR-OLD-")]
    for aid, slug, name, cls, fn, desc, inferred in ASSETS:
        key = f"{aid}_{slug}"
        info = write_glb(OUT / f"{key}.glb", fn(), MATS, key)
        cat.append({"id": aid, "key": key, "name": name, "category": cls, "description": desc, "inferred": inferred,
                    "size_m": info["size_m"], "triangles": info["triangles"], "how_made": "tools/make_old_assets.py 코드 모델링 (블록아웃)",
                    "reference": "1980~90년대 아파트 단지 놀이터의 일반적인 철제 놀이기구 (특정 제품 아님)", "stage": "블록아웃"})
        print(f"{key:30s} {info['triangles']:6d} tris  {info['size_m']} m  {(OUT / (key + '.glb')).stat().st_size // 1024} KB")
    cat.sort(key=lambda c: c["id"])
    p.write_text(json.dumps(cat, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
