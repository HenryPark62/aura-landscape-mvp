"""리모델링 조경 계획 생성기(static/plan.js): 가상 노후 단지 현황 → 현행 기준 계획 (node로 tests/plan_check.mjs 실행)."""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_plan():
    """동 배치 유지, 법령 판정·충돌 없음, 보행(무장애·우회율), 지하주차장 전제, 소방차 진입로, 광장·놀이터·운동시설, 식재 수량, 결정론, 계획 방향(놀이·녹지) 대안."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "plan_check.mjs")], capture_output=True, text=True,
                         encoding="utf-8", timeout=180, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "plan ok 12" in out.stdout
