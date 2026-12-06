"""시연 전 확인 기준 (MVP 개발 계획 7쪽 + 협업 제안서 9장)."""
import pytest

from aura.compare import SolveRequest, Target, compare
from aura.edit import MoveRequest, move_shelter
from aura.layout import default_site
from aura.requirements import extract_with_rules, interpret


@pytest.fixture(scope="module")
def site():
    return default_site()


def req(s=None, sp="선호", p=None, pp="선호"):
    return SolveRequest(shelters=Target(value=s, priority=sp), planting_m2=Target(value=p, priority=pp))


# ---------- 배치 엔진: 문서 수치 재현 ----------
def test_candidate_counts(site):
    assert len(site.shelter_candidates()) == 20      # 산책로 옆 쉼터 시작점 20곳
    assert len(site.shelter_combos(2)) == 156        # 쉼터 2곳 후보 156개


def test_frontier_matches_document(site):
    f = {x["shelters"]: x["planting_m2"] for x in site.frontier()}
    assert (f[0], f[1], f[2]) == (144, 136, 132)


def test_max_shelters_is_8(site):
    assert site.max_shelters() == 8                  # 20곳 요청 → 8곳만 들어감


def test_no_intrusion_or_overlap(site):
    for n in range(site.max_shelters() + 1):
        lay = site.best_layout(n)
        assert lay["walkway_intrusions"] == 0
        assert lay["entrance_intrusions"] == 0
        assert lay["overlaps"] == 0
        assert lay["outside"] == 0


# ---------- 조건 비교 ----------
def test_two_shelters_132_ok(site):
    r = compare(site, req(2, "필수", 132))
    assert r["status"] == "ok"
    assert r["plans"][0]["layout"]["planting_m2"] == 132


def test_two_shelters_136_conflict(site):
    r = compare(site, req(2, "필수", 136, "선호"))
    assert r["status"] == "conflict"
    a, b = r["plans"]
    assert a["layout"]["shelter_count"] == 2 and a["layout"]["planting_m2"] == 132
    assert b["layout"]["shelter_count"] == 1 and b["layout"]["planting_m2"] == 136
    assert a["diffs"][0]["diff"] == -4                # 식재 기준 −4㎡
    assert b["diffs"][0]["diff"] == -1                # 쉼터 −1곳
    assert a["recommended"] and not a["requires_consent"]
    assert b["requires_consent"]                      # 필수 조건 변경은 동의 필요


def test_both_must_needs_consent_both(site):
    r = compare(site, req(2, "필수", 136, "필수"))
    assert all(p["requires_consent"] for p in r["plans"])
    assert not any(p["recommended"] for p in r["plans"])


def test_planting_148_impossible(site):
    r = compare(site, req(0, "선호", 148))
    assert r["status"] == "planting_impossible" or "4㎡" in r["detail"]
    r = compare(site, req(1, "선호", 148))
    assert r["status"] == "planting_impossible"
    assert "144" in r["detail"] and "4㎡" in r["detail"]


def test_too_many_shelters(site):
    r = compare(site, req(20))
    assert r["status"] == "too_many_shelters"
    assert r["plans"][0]["layout"]["shelter_count"] == 8
    assert "12곳" in r["detail"]


def test_open_planting_maximizes(site):
    r = compare(site, req(2))
    assert r["plans"][0]["layout"]["planting_m2"] == 132


# ---------- 일부 수정 ----------
def test_move_keeps_others_and_rejects_walkway(site):
    lay = site.best_layout(2)
    left = lay["shelters"][0]
    bad = move_shelter(site, MoveRequest(layout=lay, target_id=left["id"], dx=1, dy=0))
    assert not bad["ok"] and "산책로" in bad["reason"]
    ok = move_shelter(site, MoveRequest(layout=lay, target_id=lay["shelters"][1]["id"], dx=-1, dy=0))
    if ok["ok"]:
        new = ok["layout"]
        assert new["walkway_intrusions"] == 0 and new["overlaps"] == 0
        assert new["shelters"][0] == left           # 다른 쉼터 유지


# ---------- 문장 해석 (규칙 기반, API 없이) : 한국어 12건 ----------
CASES = [
    # 명확한 수치 4
    ("쉼터 2곳, 식재 132㎡로 해 주세요.", 2, 132, None, None),
    ("두 곳의 쉼터와 120m2 식재", 2, 120, None, None),
    ("산책로는 그대로 두고 그늘 쉼터를 두 곳 만들어 주세요", 2, None, None, None),
    ("쉼터 20곳 만들어 주세요", 20, None, None, None),
    # 필수·선호 혼합 4
    ("쉼터 두 곳은 꼭 필요하고, 식재 면적도 136㎡ 이상이면 좋겠어요.", 2, 136, "필수", "선호"),
    ("식재는 반드시 136㎡ 이상이어야 하고 쉼터는 2곳 정도면 좋겠어요", 2, 136, "선호", "필수"),
    ("정자 하나는 무조건 있어야 해요. 나무는 가능하면 140제곱미터", 1, 140, "필수", "선호"),
    ("쉬는 곳 한 곳이면 충분하고 녹지는 148㎡ 꼭 확보해 주세요", 1, 148, "선호", "필수"),
    # 누락·상충 4 → 수치를 지어내지 않음
    ("녹지를 많이 늘려 주세요", None, None, None, None),
    ("저는 쉼터 1곳이면 되는데 옆집은 쉼터 2곳을 원해요", None, None, None, None),
    ("식재 40평 정도면 좋겠어요", None, None, None, None),
    ("밤에 어두워서 조명이 있었으면 하고, 높낮이가 있는 공간이면 좋겠어요", None, None, None, None),
]


@pytest.mark.parametrize("text,s,p,sp,pp", CASES)
def test_rule_parser(text, s, p, sp, pp):
    r = interpret(text, use_llm=False)["requirements"]
    assert r["shelters"]["value"] == s
    assert r["planting_m2"]["value"] == p
    if sp:
        assert r["shelters"]["priority"] == sp
    if pp:
        assert r["planting_m2"]["priority"] == pp
    for k in ("shelters", "planting_m2"):
        ev = r[k]["evidence"]
        assert ev == "" or ev in text                 # 근거 문구는 원문에 있는 것만


def test_missing_or_conflict_asks():
    for text in ("녹지를 많이 늘려 주세요", "저는 쉼터 1곳이면 되는데 옆집은 쉼터 2곳을 원해요", "식재 40평 정도면 좋겠어요"):
        out = interpret(text, use_llm=False)
        assert out["follow_up"] is not None


def test_other_requests_go_to_review():
    r = extract_with_rules("밤에 어두워서 조명이 있었으면 하고, 높낮이가 있는 공간이면 좋겠어요", None)
    cats = {o.category for o in r.other_requests}
    assert {"조명·안전", "높낮이·지형"} <= cats


def test_previous_conditions_kept():
    first = interpret("쉼터 두 곳은 꼭 필요해요", use_llm=False)["requirements"]
    second = interpret("식재는 136㎡면 좋겠어요", previous=first, use_llm=False)["requirements"]
    assert second["shelters"]["value"] == 2 and second["shelters"]["priority"] == "필수"
    assert second["planting_m2"]["value"] == 136


# ---------- 설문 실제 응답 유형 (사업화 전략 4쪽: R040, R051, R119, R125~R131) ----------
SURVEY_CASES = [
    ("여름철에 그늘이 있고 큰 나무가 있으면 좋겠어요", {"그늘", "수목·경관"}),            # R051
    ("높낮이가 있는 공간이면 좋겠어요", {"높낮이·지형"}),                                 # R119
    ("고령자와 어린이가 함께 이용할 수 있는 공간이었으면 해요", {"연령·접근성"}),          # R125
    ("반려견 산책로와 야간 조명이 필요해요", {"반려동물", "조명·안전"}),                  # R128
    ("조명 밝기가 균일했으면 좋겠어요", {"조명·안전"}),                                   # R129
    ("그늘 벤치와 반려견 활동 구역이 있었으면 해요", {"그늘", "반려동물"}),               # R130
    ("겨울철에도 유지관리가 쉬웠으면 해요", {"유지관리"}),                                # R131
]


@pytest.mark.parametrize("text,cats", SURVEY_CASES)
def test_survey_requests_go_to_review(text, cats):
    out = interpret(text, use_llm=False)
    got = {o["category"] for o in out["requirements"]["other_requests"]}
    assert cats <= got
    assert out["requirements"]["shelters"]["value"] is None      # 수치를 지어내지 않음


def test_long_track_is_infeasible_and_asks():                        # R040
    out = interpret("약 50m 직선 주로가 있으면 좋겠어요", use_llm=False)
    assert out["notices"] and "50m" in out["notices"][0]
    assert out["follow_up"] is not None


def test_short_length_has_no_notice():
    assert interpret("쉼터 사이 길이 10m 정도면 좋겠어요", use_llm=False)["notices"] == []


# 실기기 점검(#6)에서 나온 문장: 숫자 말 뒤에 어미가 붙으면 쉼터 수를 놓쳤음
@pytest.mark.parametrize("text,s,sp", [
    ("쉼터는 하나인데 좀 컸으면 좋겠어요", 1, "선호"),
    ("쉼터는 하나면 돼요", 1, "선호"),
    ("쉼터는 하나고 식재는 넓게 해 주세요", 1, "선호"),
    ("쉼터는 둘이면 좋겠어요", 2, "선호"),
    ("쉼터는 둘인데 꼭 필요해요", 2, "필수"),
    ("쉼터 셋 정도", 3, "선호"),
    ("쉼터는 하나같이 낡았어요", None, None),         # "하나같이"는 수가 아님
    ("쉼터 둘러싸게 나무 심어 주세요", None, None),   # "둘러"는 수가 아님
])
def test_number_word_with_endings(text, s, sp):
    r = interpret(text, use_llm=False)["requirements"]
    assert r["shelters"]["value"] == s
    if sp:
        assert r["shelters"]["priority"] == sp


@pytest.mark.parametrize("text,size", [
    ("쉼터는 하나인데 좀 컸으면 좋겠어요", True),
    ("쉼터를 넓게 만들어 주세요", True),
    ("쉼터 옆에 나무를 넓게 심어 주세요", False),      # 식재를 넓게 하자는 말
    ("쉼터 하나, 식재는 넓게", False),
])
def test_shelter_size_goes_to_review(text, size):
    """쉼터는 3m×3m 한 규격. 크기 요청은 버리지 않고 '그 밖의 요청'과 안내 문구로 남김."""
    out = interpret(text, use_llm=False)
    others = [o for o in out["requirements"]["other_requests"] if o["category"] == "기타"]
    assert bool(others) == size
    assert any("3m×3m" in n for n in out["notices"]) == size


def test_spread_option():
    """쉼터 2곳을 산책로 양쪽에 나누면 식재 128㎡ (한쪽 쏠림 132㎡ 대비 -4㎡)."""
    site = default_site()
    one = site.best_layout(2)
    assert one["sides"] == {"left": 2, "right": 0} and one["planting_m2"] == 132
    two = site.best_layout(2, spread=True)
    assert min(two["sides"].values()) >= 1 and two["planting_m2"] == 128
    out = compare(site, SolveRequest.model_validate(
        {"shelters": {"value": 2, "priority": "필수"}, "planting_m2": {"value": 136, "priority": "선호"}, "spread": True}))
    a = out["plans"][0]["layout"]
    assert min(a["sides"].values()) >= 1 and a["planting_m2"] == 128
    assert out["spread"] == {"on": True, "shelters": 2, "one_side": True, "one_side_m2": 132, "spread_m2": 128, "loss_m2": 4}
    assert "양쪽" in out["detail"]
    off = compare(site, SolveRequest.model_validate({"shelters": {"value": 2, "priority": "필수"}}))
    assert off["spread"]["on"] is False and off["spread"]["loss_m2"] == 4

