"""차량 에셋 목록(static/cars.js CATALOG)의 이름 규칙과 제원을 고정한다."""
import re
from pathlib import Path

SRC = (Path(__file__).resolve().parents[1] / "static" / "cars.js").read_text(encoding="utf-8")
ROWS = re.findall(
    r"\{ id: '([^']+)', maker: '([^']+)', model: '([^']+)', cls: '([^']+)', share: ([\d.]+), L: ([\d.]+), W: ([\d.]+), H: ([\d.]+), WB: ([\d.]+),\s*"
    r"axF: (-?[\d.]+), axR: (-?[\d.]+),", SRC)


def test_catalog_names_follow_asset_rule():
    assert len(ROWS) >= 8
    ids = [r[0] for r in ROWS]
    assert len(set(ids)) == len(ids)
    for i, vid in enumerate(ids, start=1):
        assert re.fullmatch(r"KR-VEH-%03d_[a-z0-9_]+" % i, vid), vid   # 번호는 1부터 차례로


def test_shares_sum_to_one():
    assert abs(sum(float(r[4]) for r in ROWS) - 1.0) < 1e-9


def test_dimensions_are_consistent():
    for vid, _, _, _, _, L, W, H, WB, axF, axR in ROWS:
        L, W, H, WB, axF, axR = map(float, (L, W, H, WB, axF, axR))
        assert 3.0 < L < 5.5 and 1.4 < W < 2.1 and 1.3 < H < 2.1, vid
        assert abs((axF - axR) - WB) < 0.011, vid          # 앞뒤 축 사이 = 축간거리
        assert -L / 2 < axR < axF < L / 2, vid


def test_no_brand_marks_in_drawing_code():
    # 엠블럼·차명 글자를 그리지 않는다 (fillText·strokeText 없음)
    assert "fillText" not in SRC and "strokeText" not in SRC
