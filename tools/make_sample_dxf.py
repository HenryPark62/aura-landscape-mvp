"""예시 조경 계획도 DXF 만들기 (AutoCAD R12 ASCII, 단위 mm, 한글 cp949 = ANSI_949).

가상의 아파트 단지 중앙 광장 48m × 32m. 실제 단지·실제 도면이 아님.
시연용으로 일부러 넣은 것:
- 설계 단계 충돌 1건: 교목 1주가 기존 맨홀 위 (T26 · MH-1)
- 교목 45주(상록 10) · 식재지 232㎡ → 조경기준 참고값 0.2주/㎡ = 47주보다 2주 모자람 (현장에서 2주 추가하면 충족)

  python tools/make_sample_dxf.py  →  static/sample/sample_site.dxf
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "sample" / "sample_site.dxf"

LAYERS = {
    "L-대지경계": 7, "A-건물": 8, "L-포장-보도": 9, "L-포장-탄성": 30, "L-식재지": 3, "L-관목군": 92,
    "L-교목": 3, "L-시설물": 40, "U-맨홀": 1, "L-문자": 7,
}


class Dxf:
    def __init__(self) -> None:
        self.out: list[str] = []

    def g(self, code: int, value) -> None:
        if isinstance(value, float):
            value = f"{value:.3f}"
        self.out += [f"{code:>3}", str(value)]

    def text(self) -> str:
        return "\r\n".join(self.out) + "\r\n"


def poly(d: Dxf, layer: str, pts: list[tuple[float, float]], closed: bool = True) -> None:
    d.g(0, "POLYLINE"); d.g(8, layer); d.g(66, 1); d.g(10, 0.0); d.g(20, 0.0); d.g(30, 0.0); d.g(70, 1 if closed else 0)
    for x, y in pts:
        d.g(0, "VERTEX"); d.g(8, layer); d.g(10, float(x)); d.g(20, float(y)); d.g(30, 0.0)
    d.g(0, "SEQEND"); d.g(8, layer)


def rect(d: Dxf, layer: str, x0, y0, x1, y1) -> None:
    poly(d, layer, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def circle(d: Dxf, layer: str, x, y, r) -> None:
    d.g(0, "CIRCLE"); d.g(8, layer); d.g(10, float(x)); d.g(20, float(y)); d.g(30, 0.0); d.g(40, float(r))


def line(d: Dxf, layer: str, x0, y0, x1, y1) -> None:
    d.g(0, "LINE"); d.g(8, layer); d.g(10, float(x0)); d.g(20, float(y0)); d.g(30, 0.0); d.g(11, float(x1)); d.g(21, float(y1)); d.g(31, 0.0)


def text(d: Dxf, layer: str, x, y, h, s: str) -> None:
    d.g(0, "TEXT"); d.g(8, layer); d.g(10, float(x)); d.g(20, float(y)); d.g(30, 0.0); d.g(40, float(h)); d.g(1, s)


def insert(d: Dxf, layer: str, block: str, x, y, rot: float = 0.0) -> None:
    d.g(0, "INSERT"); d.g(8, layer); d.g(2, block); d.g(10, float(x)); d.g(20, float(y)); d.g(30, 0.0)
    if rot:
        d.g(50, float(rot))


BLOCKS = {
    # 이름: 블록 안 도형 (단위 mm, 기준점 0,0)
    "TREE-느티나무": lambda d: (circle(d, "0", 0, 0, 1500), line(d, "0", -300, 0, 300, 0), line(d, "0", 0, -300, 0, 300)),
    "TREE-소나무": lambda d: (circle(d, "0", 0, 0, 1200), *[line(d, "0", 0, 0, x, y) for x, y in ((1200, 0), (-600, 1039), (-600, -1039))]),
    "FURN-벤치": lambda d: rect(d, "0", -900, -300, 900, 300),
    "FURN-파고라": lambda d: (rect(d, "0", -1500, -1500, 1500, 1500), line(d, "0", -1500, -1500, 1500, 1500), line(d, "0", -1500, 1500, 1500, -1500)),
    "FURN-보안등": lambda d: circle(d, "0", 0, 0, 200),
    "FURN-놀이시설": lambda d: rect(d, "0", -2500, -2000, 2500, 2000),
    "FURN-분수": lambda d: (circle(d, "0", 0, 0, 1500), circle(d, "0", 0, 0, 300)),
    "U-맨홀": lambda d: circle(d, "0", 0, 0, 450),
}


def build() -> str:
    d = Dxf()
    d.g(0, "SECTION"); d.g(2, "HEADER")
    d.g(9, "$ACADVER"); d.g(1, "AC1009")
    d.g(9, "$DWGCODEPAGE"); d.g(3, "ANSI_949")
    d.g(9, "$INSUNITS"); d.g(70, 4)
    d.g(9, "$EXTMIN"); d.g(10, 0.0); d.g(20, 0.0); d.g(30, 0.0)
    d.g(9, "$EXTMAX"); d.g(10, 48000.0); d.g(20, 32000.0); d.g(30, 0.0)
    d.g(0, "ENDSEC")
    d.g(0, "SECTION"); d.g(2, "TABLES")
    d.g(0, "TABLE"); d.g(2, "LTYPE"); d.g(70, 1)
    d.g(0, "LTYPE"); d.g(2, "CONTINUOUS"); d.g(70, 0); d.g(3, "Solid line"); d.g(72, 65); d.g(73, 0); d.g(40, 0.0)
    d.g(0, "ENDTAB")
    d.g(0, "TABLE"); d.g(2, "LAYER"); d.g(70, len(LAYERS) + 1)
    for name, color in {"0": 7, **LAYERS}.items():
        d.g(0, "LAYER"); d.g(2, name); d.g(70, 0); d.g(62, color); d.g(6, "CONTINUOUS")
    d.g(0, "ENDTAB")
    d.g(0, "ENDSEC")

    d.g(0, "SECTION"); d.g(2, "BLOCKS")
    for name, draw in BLOCKS.items():
        d.g(0, "BLOCK"); d.g(8, "0"); d.g(2, name); d.g(70, 0); d.g(10, 0.0); d.g(20, 0.0); d.g(30, 0.0); d.g(3, name)
        draw(d)
        d.g(0, "ENDBLK"); d.g(8, "0")
    d.g(0, "ENDSEC")

    d.g(0, "SECTION"); d.g(2, "ENTITIES")
    rect(d, "L-대지경계", 0, 0, 48000, 32000)
    # 주동 (북측)
    rect(d, "A-건물", 2000, 26000, 22000, 31500)
    rect(d, "A-건물", 26000, 26000, 46000, 31500)
    # 포장
    rect(d, "L-포장-보도", 0, 11000, 48000, 13000)          # 동서 보행로 2m
    rect(d, "L-포장-보도", 23000, 0, 25000, 24000)          # 남북 보행로 2m
    rect(d, "L-포장-보도", 20000, 8000, 28000, 16000)       # 중앙 광장
    rect(d, "L-포장-보도", 2000, 24000, 46000, 26000)       # 주동 앞 보도
    rect(d, "L-포장-탄성", 3000, 1500, 11000, 8500)         # 놀이터 탄성포장
    # 식재지
    rect(d, "L-식재지", 2000, 14500, 14000, 22500)          # 96
    rect(d, "L-식재지", 34000, 14500, 46000, 22500)         # 96
    rect(d, "L-식재지", 29000, 1500, 37000, 6500)           # 40  → 식재지 232㎡
    # 관목군 (생울타리) 폭 1.1m × 18m × 4
    for x0 in (1000, 29000):
        rect(d, "L-관목군", x0, 13300, x0 + 18000, 14400)
        rect(d, "L-관목군", x0, 9800, x0 + 18000, 10900)
    # 교목
    xs = (3200, 5600, 8000, 10400, 12800)
    for y in (15700, 18500, 21300):
        for x in xs:
            insert(d, "L-교목", "TREE-소나무" if y == 21300 else "TREE-느티나무", x, y)
    for i, y in enumerate((15700, 18500, 21300)):
        for j, x in enumerate((35200, 37600, 40600, 42400, 44800)):
            evergreen = y == 21300
            insert(d, "L-교목", "TREE-소나무" if evergreen else "TREE-느티나무", x, y)
    for y in (2800, 5200):
        for x in (30000, 32300, 34600, 36800):
            insert(d, "L-교목", "TREE-느티나무", x, y)
    for x in (3000, 9000, 15000, 18000, 33000, 39000, 45000):   # 가로수
        insert(d, "L-교목", "TREE-느티나무", x, 8800)
    # 시설물
    insert(d, "L-시설물", "FURN-파고라", 17000, 18500)
    for x, y in ((21000, 9200), (27000, 9200), (21000, 14800), (27000, 14800)):
        insert(d, "L-시설물", "FURN-벤치", x, y)
    for x, y in ((22400, 3000), (22400, 19000), (25600, 3000), (25600, 19000)):
        insert(d, "L-시설물", "FURN-보안등", x, y)
    insert(d, "L-시설물", "FURN-놀이시설", 7000, 5000)
    insert(d, "L-시설물", "FURN-분수", 24000, 12000)
    # 기존 매설물
    insert(d, "U-맨홀", "U-맨홀", 40000, 18500)
    insert(d, "U-맨홀", "U-맨홀", 26500, 21000)
    # 문자
    text(d, "L-문자", 1000, -2500, 900, "예시단지 중앙광장 조경 계획도 (시연용 가상 도면)  S=1/200  단위 mm")
    text(d, "L-문자", 9500, 27800, 800, "101동")
    text(d, "L-문자", 33500, 27800, 800, "102동")
    text(d, "L-문자", 5200, 800, 500, "어린이놀이터")
    d.g(0, "ENDSEC")
    d.g(0, "EOF")
    return d.text()


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(build().encode("cp949"))
    print(OUT.relative_to(ROOT), OUT.stat().st_size, "bytes")
