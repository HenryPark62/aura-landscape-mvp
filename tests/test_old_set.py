"""가상 노후 단지 전후 도면 묶음(static/sample/old): 생성기(tools/make_old_set.py)를 다시 돌리면 저장소 파일과 같음 (결정론·최신)."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import make_old_set as G  # noqa: E402


def test_old_set_matches_generator():
    before = G.plan_before()
    after = G.plan_after(before)
    for sub, P in (("before", before), ("after", after)):
        tag = P["tag"]
        for name, make in (("BASE", G.base_dxf), (f"L-01 식재{tag}도", G.planting_dxf), (f"L-02 시설물{tag}도", G.facility_dxf)):
            f = ROOT / "static" / "sample" / "old" / sub / f"{name}.dxf"
            # Git은 Windows와 Linux에서 같은 DXF를 서로 다른 줄바꿈으로 체크아웃한다.
            checked_in = f.read_bytes().replace(b"\r\n", b"\n")
            generated = make(P).encode("cp949").replace(b"\r\n", b"\n")
            assert checked_in == generated, f"{sub}/{name}: tools/make_old_set.py로 다시 만들어야 함"


def test_old_set_story():
    before = G.plan_before()
    after = G.plan_after(before)
    assert len(before["stalls"]) == 424 and len(after["stalls"]) == 10
    assert after["kept"] + after["gone"] == len(before["trees"]) and after["gone"] < len(before["trees"]) * 0.2
