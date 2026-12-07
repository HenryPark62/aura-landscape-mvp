"""Claude 보조 기능 (쉬운 설명, 의견 정리). 실제 호출 대신 가짜 클라이언트로 형식·검증 경로를 확인."""
from types import SimpleNamespace

import pytest

from aura import assist
from aura import requirements as rq
from aura.compare import SolveRequest, compare
from aura.layout import default_site

REQ = {"shelters": {"value": 2, "priority": "필수"}, "planting_m2": {"value": 136, "priority": "선호"}}


def result():
    return {**compare(default_site(), SolveRequest.model_validate(REQ)), "request": REQ}


class FakeClient:
    def __init__(self, parsed, stop="end_turn"):
        self.calls = []
        outer = self

        class Messages:
            def parse(self, **kw):
                outer.calls.append(kw)
                return SimpleNamespace(parsed_output=parsed, stop_reason=stop)
        self.beta = SimpleNamespace(messages=Messages())


@pytest.fixture
def llm_on(monkeypatch):
    monkeypatch.setattr(rq, "_llm_disabled_reason", None)

    def use(parsed, stop="end_turn"):
        fake = FakeClient(parsed, stop)
        monkeypatch.setattr(rq, "_get_client", lambda: fake)
        return fake
    return use


def test_explain_rules():
    out = assist.explain(result(), use_llm=False)
    assert out["source"] == "rules"
    assert "그늘 쉼터 2곳" in out["plans"]["A"] and "4㎡ 적음" in out["plans"]["A"] and "산책로 한쪽" in out["plans"]["A"]
    assert "동의가 필요" in out["plans"]["B"] and "1곳 적음" in out["plans"]["B"]
    assert out["summary"].startswith("A안은 그늘 쉼터를, B안은 나무·화단을")


def test_explain_claude_ok(llm_on):
    fake = llm_on(assist.Explain(summary="그늘 쉼터 2곳을 지키면 나무·화단이 4㎡ 줄어듦", plans=[
        assist.PlanNote(key="A", text="쉼터 2곳 유지, 나무·화단 132㎡"),
        assist.PlanNote(key="B", text="나무·화단 136㎡, 쉼터 1곳으로 줄어 동의 필요")]))
    out = assist.explain(result())
    assert out["source"] == "claude" and out["plans"]["B"].startswith("나무·화단 136㎡")
    kw = fake.calls[0]
    assert kw["model"] == rq.MODEL and kw["output_format"] is assist.Explain and kw["fallbacks"] == "default"


def test_explain_rejects_invented_numbers(llm_on):
    # 엔진에 없는 수치(3%)가 섞이면 버리고 규칙 문장
    llm_on(assist.Explain(summary="식재가 3% 줄어듦", plans=[
        assist.PlanNote(key="A", text="쉼터 2곳"), assist.PlanNote(key="B", text="쉼터 1곳")]))
    out = assist.explain(result())
    assert out["source"] == "rules" and "엔진에 없는 수치(3)" in out["note"]


def test_explain_refusal_and_missing_plan(llm_on):
    llm_on(None, stop="refusal")
    assert assist.explain(result())["source"] == "rules"
    llm_on(assist.Explain(summary="비교", plans=[assist.PlanNote(key="A", text="쉼터 2곳")]))
    assert assist.explain(result())["note"] == "Claude 설명 버림: 형식 불일치"


COMMENTS = [
    {"k": "A", "comment": "그늘 쉼터 두 곳이 좋아요", "pin": 1, "spot": "S01 쉼터"},
    {"k": "more", "comment": "여기 나무가 더 있으면"},
    {"k": "B", "comment": "출입구 앞이 붐벼요", "pin": 2},
    {"k": "A", "comment": "밤에 어두워요"},
    {"k": "A", "comment": "   "},
    {"k": "A", "comment": "벤치에 앉아 쉬고 싶어요"},
]


def test_digest_rules():
    out = assist.digest(COMMENTS, use_llm=False)
    assert out["n"] == 5 and out["source"] == "rules"
    t = {x["title"]: x for x in out["themes"]}
    assert t["그늘·쉼터"]["count"] == 2 and t["그늘·쉼터"]["pins"] == [1] and t["그늘·쉼터"]["votes"] == {"A": 2}
    assert t["나무·화단"]["count"] == 1 and t["조명·안전"]["count"] == 1 and t["기타 의견"]["quotes"] == ["출입구 앞이 붐벼요"]
    assert out["themes"][0]["title"] == "그늘·쉼터"


def test_digest_claude_counts_from_source(llm_on):
    # Claude는 묶음만 정함. 없는 번호·중복 번호는 무시하고, 빠진 의견은 '기타 의견'
    llm_on(assist.Digest(themes=[
        assist.Theme(title="그늘 쉴 자리", comment_ids=[1, 6, 6, 99]),
        assist.Theme(title="보행 혼잡", comment_ids=[3, 1]),
    ]))
    out = assist.digest(COMMENTS)
    assert out["source"] == "claude"
    t = {x["title"]: x for x in out["themes"]}
    assert t["그늘 쉴 자리"]["count"] == 2 and t["그늘 쉴 자리"]["quotes"] == ["그늘 쉼터 두 곳이 좋아요", "벤치에 앉아 쉬고 싶어요"]
    assert t["보행 혼잡"]["ids"] == [3] and t["기타 의견"]["ids"] == [2, 4]
    assert sum(x["count"] for x in out["themes"]) == out["n"] == 5


def test_digest_empty_and_auth_failure(llm_on, monkeypatch):
    assert assist.digest([{"k": "A", "comment": ""}])["themes"] == []

    class AuthenticationError(Exception):
        pass

    def boom():
        raise AuthenticationError("no api_key")
    monkeypatch.setattr(rq, "_get_client", boom)
    out = assist.digest(COMMENTS)
    assert out["source"] == "rules" and rq.llm_status()["disabled_reason"]


def test_endpoints(monkeypatch):
    from fastapi.testclient import TestClient
    import server
    c = TestClient(server.app)
    r = result()
    out = c.post("/api/explain", json={"result": r, "request": REQ, "use_llm": False}).json()
    assert out["source"] == "rules" and set(out["plans"]) == {"A", "B"}
    out = c.post("/api/digest", json={"comments": COMMENTS, "use_llm": False}).json()
    assert out["n"] == 5
