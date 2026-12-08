"""예시 단지 도면 묶음 만들기: 배경도 + 식재계획도 + 시설물계획도 (AutoCAD R12 ASCII, 단위 mm, 한글 cp949).

가상의 아파트 단지 120m × 80m. 실제 단지·실제 도면이 아님.
실무 도면처럼 나눠 그림:
- BASE.dxf: 구역계(대지), 동외곽선(층수 "15F" 표기), 포장, 녹지
- L-01 식재계획도.dxf: 배경도를 외부참조(BASE)로 끼움. 수목 블록(TL·TE + 번호, 수관 폭으로 배율),
  수종 표기 "6-느티나무"(_교목_Name)와 규격 "H4.5xR20"(_교목_Size), 관목군 외곽선(_관목_Out)과 수량 표기
- L-02 시설물계획도.dxf: 배경도 외부참조 + 파고라·벤치·놀이시설·운동기구 블록

시연용으로 일부러 넣은 것: 102동 뒤 교목 1주가 건물에서 1.2m (교목-건물 이격 주의)

  python tools/make_sample_set.py  →  static/sample/set/*.dxf
"""
from __future__ import annotations

from pathlib import Path

from make_sample_dxf import Dxf, circle, insert, line, rect, text

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "sample" / "set"
M = 1000  # m → mm


def header(d: Dxf, layers: dict[str, int], blocks: dict, xref: str | None = None) -> None:
    d.g(0, "SECTION"); d.g(2, "HEADER")
    d.g(9, "$ACADVER"); d.g(1, "AC1009")
    d.g(9, "$DWGCODEPAGE"); d.g(3, "ANSI_949")
    d.g(9, "$INSUNITS"); d.g(70, 4)
    d.g(0, "ENDSEC")
    d.g(0, "SECTION"); d.g(2, "TABLES")
    d.g(0, "TABLE"); d.g(2, "LTYPE"); d.g(70, 1)
    d.g(0, "LTYPE"); d.g(2, "CONTINUOUS"); d.g(70, 0); d.g(3, "Solid line"); d.g(72, 65); d.g(73, 0); d.g(40, 0.0)
    d.g(0, "ENDTAB")
    d.g(0, "TABLE"); d.g(2, "LAYER"); d.g(70, len(layers) + 1)
    for name, color in {"0": 7, **layers}.items():
        d.g(0, "LAYER"); d.g(2, name); d.g(70, 0); d.g(62, color); d.g(6, "CONTINUOUS")
    d.g(0, "ENDTAB")
    d.g(0, "ENDSEC")
    d.g(0, "SECTION"); d.g(2, "BLOCKS")
    if xref:   # 외부참조 블록: 플래그 4, 경로
        d.g(0, "BLOCK"); d.g(8, "0"); d.g(2, xref); d.g(70, 4); d.g(10, 0.0); d.g(20, 0.0); d.g(30, 0.0); d.g(3, xref); d.g(1, f".\\{xref}.dwg")
        d.g(0, "ENDBLK"); d.g(8, "0")
    for name, draw in blocks.items():
        d.g(0, "BLOCK"); d.g(8, "0"); d.g(2, name); d.g(70, 0); d.g(10, 0.0); d.g(20, 0.0); d.g(30, 0.0); d.g(3, name)
        draw(d)
        d.g(0, "ENDBLK"); d.g(8, "0")
    d.g(0, "ENDSEC")
    d.g(0, "SECTION"); d.g(2, "ENTITIES")
    if xref:
        insert(d, "0", xref, 0, 0)


def footer(d: Dxf) -> str:
    d.g(0, "ENDSEC"); d.g(0, "EOF")
    return d.text()


def R(d: Dxf, layer: str, x0, y0, x1, y1) -> None:
    rect(d, layer, x0 * M, y0 * M, x1 * M, y1 * M)


def base() -> str:
    d = Dxf()
    header(d, {"구역계": 7, "동외곽선": 8, "09-동명": 7, "0L-계획-PAVE10": 9, "0L-계획-녹지": 3}, {})
    R(d, "구역계", 0, 0, 120, 80)
    for name, fl, (x0, y0, x1, y1) in (("101동", 15, (10, 56, 45, 68)), ("102동", 20, (55, 56, 90, 68)), ("103동", 12, (96, 10, 110, 44))):
        R(d, "동외곽선", x0, y0, x1, y1)
        text(d, "09-동명", ((x0 + x1) / 2 - 2) * M, ((y0 + y1) / 2 + 1) * M, 1.6 * M, name)
        text(d, "09-동명", ((x0 + x1) / 2 - 1.2) * M, ((y0 + y1) / 2 - 2) * M, 1.2 * M, f"{fl}F")
    R(d, "0L-계획-PAVE10", 4, 48, 116, 53)       # 동서 단지 내 도로 5m
    R(d, "0L-계획-PAVE10", 50, 4, 54, 48)        # 남북 보행로 4m
    R(d, "0L-계획-PAVE10", 20, 15, 45, 38)       # 중앙 광장
    R(d, "0L-계획-PAVE10", 4, 53, 116, 55)       # 주동 앞 보도
    for g in ((5, 5, 18, 44), (22, 5, 48, 13), (56, 5, 92, 44), (5, 70, 116, 77), (22, 40, 48, 46)):
        R(d, "0L-계획-녹지", *g)
    return footer(d)


TREE = {   # 블록 이름 → (수종, 규격, 수관 폭 m)
    "TL000001": ("느티나무", "H4.5xR20", 5.0),
    "TL000002": ("왕벚나무", "H4.0xR15", 4.0),
    "TE000003": ("소나무", "H4.0xW2.0xR15", 3.0),
    "TL000004": ("이팝나무", "H3.5xR12", 3.0),
}


def planting() -> str:
    d = Dxf()
    blocks = {n: (lambda d: (circle(d, "0", 0, 0, 0.5), line(d, "0", -0.1, 0, 0.1, 0))) for n in TREE}
    header(d, {"_교목_Plant": 3, "_교목_Name": 7, "_교목_Size": 7, "_관목_Out": 92, "_관목_Name": 7, "_관목_Size": 7}, blocks, xref="BASE")

    def tree(blk: str, x: float, y: float) -> None:
        d.g(0, "INSERT"); d.g(8, "_교목_Plant"); d.g(2, blk); d.g(10, x * M); d.g(20, y * M); d.g(30, 0.0)
        w = TREE[blk][2] * M
        d.g(41, w); d.g(42, w); d.g(43, w)

    def label(blk: str, n: int, x: float, y: float) -> None:
        sp, size, _ = TREE[blk]
        text(d, "_교목_Name", x * M, y * M, 0.9 * M, f"{n}-{sp}")
        text(d, "_교목_Size", x * M, (y - 1.2) * M, 0.7 * M, size)

    north = [x for x in range(8, 114, 6)]
    for x in north:
        tree("TL000001", x, 73.5)
    for k in range(0, len(north), 6):
        label("TL000001", len(north[k:k + 6]), north[k] + 1, 76.2)
    for i, x in enumerate(range(60, 92, 7)):
        for y in range(9, 43, 7):
            tree("TL000002", x, y)
        label("TL000002", 5, x + 0.8, 43.2 if i % 2 else 7.2)
    for x in (9, 15):
        for y in range(8, 44, 6):
            tree("TE000003", x, y)
        label("TE000003", 6, x - 3, 45.3 if x == 9 else 3.0)
    for x in range(25, 47, 5):
        tree("TL000004", x, 9)
    label("TL000004", 5, 30, 11.6)
    tree("TL000004", 72, 69.2)   # 102동 북쪽 벽(y 68)에서 1.2m: 이격 주의
    text(d, "_교목_Name", 73.5 * M, 69.0 * M, 0.7 * M, "1-이팝나무")
    # 관목군: 외곽선 + 수량 표기
    for (x0, y0, x1, y1), name, size in (((23, 41, 47, 45), "120-산철쭉", "H0.4xW0.4"), ((57, 45.5, 91, 47.5), "60-회양목", "H0.6xW0.6")):
        R(d, "_관목_Out", x0, y0, x1, y1)
        text(d, "_관목_Name", (x0 + 1) * M, (y0 + 0.6) * M, 0.8 * M, name)
        text(d, "_관목_Size", (x0 + 1) * M, (y0 - 0.6) * M, 0.6 * M, size)
    text(d, "_교목_Name", 2 * M, -4 * M, 1.5 * M, "L-01 식재계획도 (시연용 가상 도면)  단위 mm")
    return footer(d)


def facilities() -> str:
    d = Dxf()
    blocks = {
        "파고라A": lambda d: (rect(d, "0", -2000, -2000, 2000, 2000), line(d, "0", -2000, -2000, 2000, 2000)),
        "등의자": lambda d: rect(d, "0", -900, -300, 900, 300),
        "어린이놀이시설": lambda d: rect(d, "0", -4000, -3000, 4000, 3000),
        "허리돌리기": lambda d: rect(d, "0", -900, -400, 900, 400),
        "재활용보관소": lambda d: rect(d, "0", -2000, -1500, 2000, 1500),
    }
    header(d, {"_l-계획-조경시설": 40, "_l-계획-TEXT": 7}, blocks, xref="BASE")
    insert(d, "_l-계획-조경시설", "파고라A", 40 * M, 21 * M)
    for x, y in ((23, 18), (23, 24), (35, 35.5), (41, 35.5)):
        insert(d, "_l-계획-조경시설", "등의자", x * M, y * M)
    insert(d, "_l-계획-조경시설", "어린이놀이시설", 29 * M, 29 * M)
    text(d, "_l-계획-TEXT", 25 * M, 33 * M, 0.9 * M, "어린이놀이터")
    for x in (100, 104):
        insert(d, "_l-계획-조경시설", "허리돌리기", x * M, 62 * M)
    insert(d, "_l-계획-조경시설", "재활용보관소", 112 * M, 64 * M)
    return footer(d)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, make in (("BASE", base), ("L-01 식재계획도", planting), ("L-02 시설물계획도", facilities)):
        f = OUT / f"{name}.dxf"
        f.write_bytes(make().encode("cp949"))
        print(f.relative_to(ROOT), f.stat().st_size, "bytes")
