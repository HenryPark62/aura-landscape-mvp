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
    assert "cad ok 27" in out.stdout


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_law_rules():
    """법령 기준(static/law.js): 의무 조경면적·수량·수종·변경 절차, 수량표 수종 짝짓기."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "law_check.js")], capture_output=True, text=True,
                         encoding="utf-8", timeout=240, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "law ok 12" in out.stdout


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_zone_rules():
    """구획 계층(static/zones.js): 포장면 추정, 주차 통로, 출입구까지 차도 연결, 길목 볼라드·보안등, 결정론."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "zones_check.mjs")], capture_output=True, text=True,
                         encoding="utf-8", timeout=240, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "zones ok 38" in out.stdout


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_terrain():
    """지형(static/terrain.js): 격자 보간, 가장자리 붙임, 표고 문자 읽기, 출처 우선순위, 대지 평균 높이."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "terrain_check.mjs")], capture_output=True, text=True,
                         encoding="utf-8", timeout=120, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "terrain ok 12" in out.stdout


@pytest.mark.skipif(NODE is None, reason="node 없음")
def test_map_upload():
    """수치지도 올리기(static/mapdata.js): zip·SHP·지도 DXF 읽기, 도면과 맞추기, 지형 격자, 공사 전 지도·조성 전 지적 걸러 내기."""
    out = subprocess.run([NODE, str(ROOT / "tests" / "mapdata_check.mjs")], capture_output=True, text=True,
                         encoding="utf-8", timeout=120, stdin=subprocess.DEVNULL)
    assert out.returncode == 0, out.stderr[-3000:]
    assert "mapdata ok 13" in out.stdout


def test_tree_species_files():
    """수종별 수목 형상(static/models/trees): 목록의 파일·빌릴 재질이 실제로 있고, 도면 이름이 겹치지 않음."""
    import json
    import re
    d = ROOT / "static" / "models" / "trees"
    sp = json.loads((d / "species.json").read_text(encoding="utf-8"))
    base = set(re.findall(r"(\w+): 'HD-TRE", (ROOT / "static" / "glb.js").read_text(encoding="utf-8")))
    assert len(sp) >= 15 and {"pine", "hackberry", "metasequoia", "multistem"} <= base
    names = [n for e in sp.values() for n in e["names"]]
    assert len(names) == len(set(names))
    for key, e in sp.items():
        assert (d / f"{e['file']}.glb").stat().st_size > 10_000, key
        assert e["bark"] in base and e["card"] in base and len(e["tint"]) == 3 and e["h"] > 1 and e["w"] > 1, key


def test_lod_files():
    """품질 단계(static/models/lod): 단계 3개가 다 있고, 가리키는 버퍼·공유 텍스처 파일이 실제로 있음."""
    import json
    d = ROOT / "static" / "models"
    index = json.loads((d / "lod" / "index.json").read_text(encoding="utf-8"))
    assert len(index) >= 10
    for key, e in index.items():
        assert len(e["levels"]) == 3, key
        tris = [lv["tris"] for lv in e["levels"]]
        assert tris[0] >= tris[1] >= tris[2] > 0, key
        for i in range(3):
            g = json.loads((d / "lod" / key / f"lod{i}.gltf").read_text(encoding="utf-8"))
            for b in g.get("buffers", []):
                if "uri" not in b:   # meshopt 압축의 대체 버퍼는 파일이 없음
                    continue
                assert (d / "lod" / key / b["uri"]).exists(), (key, b["uri"])
            for im in g.get("images", []):
                assert im["uri"].startswith("../../tex/") and (d / "tex" / im["uri"][10:]).exists(), (key, im["uri"])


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
