"""도로 구획(static/roads.js): 횡단 구성·노면표시 규칙·교차로·법령 판정 (node로 tests/roads_check.mjs 실행)."""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_roads():
    """중앙선(단선·복선·없음), 차선 점선 규격, 길가장자리구역선, 교차로 모퉁이, 횡단보도·정지선·화살표, 차로 중심선, 법령 판정, 결정론."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "roads_check.mjs")], capture_output=True, text=True,
                         encoding="utf-8", timeout=120, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "roads ok 26" in out.stdout
