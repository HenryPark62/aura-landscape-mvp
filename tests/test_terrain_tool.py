"""지형 처리 도구(tools/make_terrain.py): 도면 ↔ 지도 맞추기가 회전·축척·이동을 되찾는지 (가상 배치로)"""
import math
import sys
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")   # 지형 도구는 numpy가 필요 (서버 실행에는 필요 없음)

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import make_terrain as mt  # noqa: E402


def test_align_recovers_transform():
    rng = np.random.default_rng(3)
    dc = rng.uniform(0, 200, (8, 2)); da = rng.uniform(250, 700, 8)       # 도면 동 무게중심·넓이
    th, s, t = math.radians(33.0), 1.002, np.array([150000.0, 450000.0])
    R = np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]])
    mc = (dc @ R.T) * s + t + rng.normal(0, 0.5, (8, 2))                  # 지도: 같은 동 + 측량 오차
    other = rng.uniform(-500, 500, (300, 2)) + t; mc = np.vstack([mc, other])  # 주변 다른 건물
    ma = np.concatenate([da * rng.uniform(0.9, 1.1, 8), rng.uniform(100, 900, 300)])
    R2, s2, t2, pairs = mt.align(dc, da, mc, ma)
    assert len(pairs) == 8
    assert abs(math.degrees(math.atan2(R2[1, 0], R2[0, 0])) - 33.0) < 0.5
    assert abs(s2 - 1.002) < 0.01
    assert np.abs((dc @ R2.T) * s2 + t2 - mc[:8]).max() < 2.0


def test_spot_text_pattern():
    assert mt.SPOT.match("+92.0") and mt.SPOT.match("+ 88.5")
    assert not mt.SPOT.match("+3F") and not mt.SPOT.match("92.0") and not mt.SPOT.match("101동")
