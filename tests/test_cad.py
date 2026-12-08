"""도면 엔진(static/cad.js): 읽기·충돌·기준·추천·DXF 내보내기. node가 없으면 건너뜀."""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_cad_engine():
    out = subprocess.run([NODE, str(ROOT / "tests" / "cad_check.js")], capture_output=True, text=True,
                         encoding="utf-8", timeout=240, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "cad ok 15" in out.stdout


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_law_rules():
    """법령 기준(static/law.js): 의무 조경면적·수량·수종·변경 절차, 수량표 수종 짝짓기."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "law_check.js")], capture_output=True, text=True,
                         encoding="utf-8", timeout=240, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "law ok 9" in out.stdout


def test_main_page_is_drawing_flow():
    html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
    assert "static/field.js" in html and "static/cad.js" in html and "static/law.js" in html
    res = (ROOT / "static" / "resident.html").read_text(encoding="utf-8")
    assert 'src="app.js"' in res and 'href="../"' in res


def test_sample_drawing_served():
    from fastapi.testclient import TestClient
    import server
    c = TestClient(server.app)
    assert c.get("/").status_code == 200
    assert "field.js" in c.get("/").text
    r = c.get("/static/sample/sample_site.dxf")
    assert r.status_code == 200 and b"ANSI_949" in r.content
    assert c.get("/static/resident.html").status_code == 200
