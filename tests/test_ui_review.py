"""시공 전 검토 화면 (#7): 역할 권한과 보고서 MD.

웹 체험판을 headless Chrome으로 열어(#demo-review) 실제 화면에서 확인함. Chrome이나 node가 없으면 건너뜀.
Chrome 경로를 직접 줄 때: set CHROME=...
임시 프로필 위치를 바꿀 때: set CHROME_PROFILE_DIR=C:/temp/aura (기본은 OS 임시 폴더)
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from aura.review import BASE_ITEMS
from tools.build_static import OUT

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


def find_chrome():
    cands = [os.environ.get("CHROME")]
    cands += [shutil.which(n) for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome")]
    cands += [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
              r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
              "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    return next((c for c in cands if c and Path(c).exists()), None)


CHROME = find_chrome()
pytestmark = [
    pytest.mark.skipif(NODE is None, reason="node 없음"),
    pytest.mark.skipif(CHROME is None, reason="Chrome 없음"),
    pytest.mark.skipif(not OUT.exists(), reason="python tools/build_static.py 먼저 실행"),
]


def run_ui(*args):
    major = int(subprocess.run([NODE, "--version"], capture_output=True, text=True).stdout.strip().lstrip("v").split(".")[0])
    flags = ["--no-warnings", "--experimental-websocket"] if major < 22 else []   # Node 22부터 WebSocket 기본 제공
    out = subprocess.run([NODE, *flags, str(ROOT / "tests" / "ui_review.mjs"), CHROME, *args],
                         capture_output=True, timeout=240)
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    return json.loads(out.stdout.decode("utf-8"))


@pytest.fixture(scope="module")
def ui():
    return run_ui()


def test_field_review():
    result = run_ui("--field")
    assert result["differentSeasons"] and result["editAndUndo"]
    assert "추정 공동현관 3곳" in result["initial"] and "평균 그늘 비율" in result["initial"]
    assert "## 보행·일조 분석" in result["report"] and "12월 21일" in result["report"]
    assert "경사 미확인" in result["report"] and "실내 채광은 실내 평면과 유리 정보" in result["report"]
    assert "놀이·휴게시설의 여름 그늘" in result["report"]
    assert "아파트 유형에서 계산" in result["villa"]
    assert result["handoff"] == {"exported": True, "scoped": True, "oldSets": True}


ITEMS = len(BASE_ITEMS)


def test_resident_can_only_read(ui):
    r = ui["roles"]["resident"]
    assert r["items"] == ITEMS
    assert r["statusEnabled"] == 0 and r["judgeEnabled"] == 0 and not r["approveEnabled"]


def test_landscape_lead_changes_status(ui):
    assert "자료 상태: 지하 구조와 쉼터 기초 → 자료 요청 중" in ui["afterStatus"]["log"]
    assert "조경 설계·시공 담당" in ui["statusLogWho"]


def test_pro_judges_and_approves_after_all_items(ui):
    r = ui["roles"]["pro"]
    assert r["statusEnabled"] == ITEMS and r["judgeEnabled"] == ITEMS
    assert not r["approveEnabled"]                                   # 판단 0개
    assert ui["approveByJudged"] == [False] * (ITEMS - 1) + [True]   # 마지막 항목을 적어야 승인 가능
    a = ui["afterApprove"]
    assert a["approveText"] == "시공 승인 기록됨" and not a["approveEnabled"]   # 두 번 기록되지 않음
    assert a["log"][-1] == "시공 승인 기록"


def test_role_switch_relocks(ui):
    r = ui["residentAfter"]
    assert r["statusEnabled"] == 0 and r["judgeEnabled"] == 0


def test_report_sections(ui):
    md = ui["md"]
    heads = [line for line in md.splitlines() if line.startswith("## ")]
    assert heads == ["## 1. 요구 수집 및 AI 분석", "## 2. 정량 배치 비교", "## 3. 주민 의견 수렴",
                     "## 4. 시공 전 점검", "## 제외 범위"]
    assert ui["mdName"] == "같은공간_납품보고서_A-v1.md"


def test_report_content(ui):
    md = ui["md"]
    # 1. 원문과 조건표
    assert "> 쉼터 두 곳은 꼭 필요하고, 식재 면적도 136㎡ 이상이면 좋겠어요." in md
    assert "| 그늘 쉼터 | 2곳 이상 | 필수 |" in md and "| 식재 면적 | 136㎡ 이상 | 선호 |" in md
    # 2. 엔진 수치
    assert "| 식재 면적 | 132㎡ | 136㎡ |" in md
    assert "| 산책로 침범 | 0건 | 0건 |" in md
    assert "- 선택: A안 v1 · 쉼터 2곳 · 벤치 4개 · 식재 132㎡" in md
    # 3. 같은 A·B 도면이라 사전 설문 136명 함께 표시
    assert "사전 설문 (136명)" in md and "| A안 선호 | 0 (—) | 75 (55.1%) |" in md
    assert "법정 의결이 아님" in md
    # 4. 점검 5항목 + 화면에서 바꾼 상태·판단·승인
    for it in BASE_ITEMS:
        assert f"| {it['title']} | {it['docs']} | {it['owner']} |" in md
    assert "| 지하 구조와 쉼터 기초 |" in md and "| 자료 요청 중 | 도면 대조 완료 4 |" in md
    assert "· 조경 설계·시공 담당 · 자료 상태: 지하 구조와 쉼터 기초 → 자료 요청 중" in md
    assert "· 조경 설계·시공 담당 · 시공 승인 기록" in md and "- 시공 승인: 조경 설계·시공 담당 ·" in md
    # 제외 범위
    assert "선호안 선택은 시공 승인이 아님" in md
    assert "실제 단지 적용 시 도면·실측 자료로 다시 계산" in md
