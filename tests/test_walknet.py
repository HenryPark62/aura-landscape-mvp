"""보행 네트워크(static/walknet.js): 공동현관 → 단지 밖 보도, 울타리·녹지 막힘, 무장애(폭·기울기·현관 계단), 우회율, 둘레 우회거리 (node로 tests/walknet_check.mjs 실행)."""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_walknet():
    """공동현관 자리, 보행 출입구, 칸 종류, 방음벽 막힘, 우회율, 무장애 폭·기울기·계단, 닫힌 마당, 둘레 우회거리, 결정론."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "walknet_check.mjs")], capture_output=True, text=True,
                         encoding="utf-8", timeout=120, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "walknet ok 18" in out.stdout


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_site_review():
    subprocess.run([NODE, "--experimental-default-type=module", str(ROOT / "tests" / "site_review_check.mjs")],
                   cwd=ROOT, check=True, timeout=120)
