"""직접 배치 검사 (aura/sandbox.py)."""
from fastapi.testclient import TestClient

from aura.layout import default_site
from aura.sandbox import CheckRequest, check

SITE = default_site()
REQ = {"shelters": {"value": 2, "priority": "필수"}, "planting_m2": {"value": 136, "priority": "선호"}}


def run(shelters, tiles, req=REQ):
    return check(SITE, CheckRequest.model_validate({"shelters": shelters, "tiles": tiles, "request": req}))


def test_engine_layout_passes_and_matches_best():
    L = SITE.best_layout(2)
    out = run([{"x": s["x"], "y": s["y"]} for s in L["shelters"]], [{"x": t["x"], "y": t["y"]} for t in L["tiles"]])
    assert out["ok"] and out["engine_best_m2"] == 132 and out["gap_m2"] == 0
    assert out["plan"]["layout"]["shelters"] == L["shelters"] and out["plan"]["layout"]["tiles"] == L["tiles"]


def test_rules():
    out = run([{"x": 0, "y": 0}, {"x": 7, "y": 3}], [{"x": 0, "y": 9}, {"x": 1, "y": 9}, {"x": 15, "y": 0}, {"x": 6, "y": 0}])
    assert not out["ok"]
    assert out["problems"] == [
        "S01 쉼터: 산책로에 붙어 있지 않음 (출입 동선 없음)",
        "S02 쉼터: 산책로 침범",
        "P01 식재 구역: 산책로 침범",
        "P02 식재 구역: 부지 밖",
        "P04 식재 구역: P03와 겹침",
    ]


def test_consent_when_must_shrinks():
    out = run([{"x": 4, "y": 0}], [])
    assert out["plan"]["requires_consent"] and "쉼터 2곳 → 1곳" in out["plan"]["consent_reason"]
    assert out["gap_m2"] == -136


def test_endpoint():
    import server
    r = TestClient(server.app).post("/api/layout/check", json={"shelters": [{"x": 4, "y": 0}], "tiles": [], "request": REQ}).json()
    assert r["ok"] and r["plan"]["key"] == "C"
