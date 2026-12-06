"""쉼터 양쪽 분산 옵션 (#9).

분산 = 산책로(부지 가운데) 왼쪽·오른쪽 쉼터 수 차이 1곳 이하.
기준 부지(16x12) 수치: 쉼터 2곳 132㎡ → 분산 128㎡, 6곳 108㎡ → 분산 104㎡. 나머지 쉼터 수는 손실 없음.
"""
import pytest

from aura.compare import SolveRequest, compare
from aura.layout import default_site

SITE = default_site()
FREE = {0: 144, 1: 136, 2: 132, 3: 124, 4: 120, 5: 112, 6: 108, 7: 100, 8: 96}
SPREAD = {0: 144, 1: 136, 2: 128, 3: 124, 4: 120, 5: 112, 6: 104, 7: 100, 8: 96}


def solve(**body) -> dict:
    return compare(SITE, SolveRequest.model_validate(body))


def test_frontier_numbers():
    assert {f["shelters"]: f["planting_m2"] for f in SITE.frontier()} == FREE
    assert {f["shelters"]: f["planting_m2"] for f in SITE.frontier(spread=True)} == SPREAD


@pytest.mark.parametrize("n", range(9))
def test_spread_layout_is_balanced_and_valid(n):
    lay = SITE.best_layout(n, spread=True)
    left, right = SITE.side_counts(lay["shelters"])
    assert abs(left - right) <= 1
    assert lay["planting_m2"] == SPREAD[n]
    assert lay["overlaps"] == lay["walkway_intrusions"] == lay["entrance_intrusions"] == lay["outside"] == 0


def test_cache_keeps_spread_and_free_apart():
    # best_layout 캐시가 분산/비분산 결과를 섞지 않는지
    assert SITE.best_layout(2)["planting_m2"] == 132
    assert SITE.best_layout(2, spread=True)["planting_m2"] == 128
    assert SITE.best_layout(2)["planting_m2"] == 132


def test_two_shelters_preferred_spread_one_each_side():
    r = solve(shelters={"value": 2}, spread={"value": True})
    a = r["plans"][0]
    assert SITE.side_counts(a["layout"]["shelters"]) == (1, 1)
    assert a["layout"]["planting_m2"] == 128
    assert a["spread"] == {"priority": "선호", "met": True, "left": 1, "right": 1, "loss_m2": 4,
                           "spread_m2": 128, "note": a["spread"]["note"]}
    assert "식재 4㎡ 적음" in r["detail"]
    assert a["meets_all"] and a["recommended"]


def test_preferred_spread_yields_to_planting_target():
    # 선호: 분산하면 128㎡라 기준 130㎡를 못 지킴 → 한쪽 배치 유지, 분산 시 수치는 같이 보여줌
    r = solve(shelters={"value": 2}, planting_m2={"value": 130}, spread={"value": True})
    a = r["plans"][0]
    assert r["status"] == "ok"
    assert a["layout"]["planting_m2"] == 132
    assert not a["spread"]["met"] and a["spread"]["spread_m2"] == 128
    assert not a["meets_all"] and not a["requires_consent"]
    assert "양쪽 분산은 제외" in r["headline"]
    assert "분산하면 식재 128㎡" in r["detail"]


def test_required_spread_turns_into_conflict():
    # 필수 분산 + 식재 130㎡ 필수 → 쉼터 2곳은 128㎡라 충돌, 식재 확보안은 쉼터 1곳
    r = solve(shelters={"value": 2, "priority": "필수"}, planting_m2={"value": 130, "priority": "필수"},
              spread={"value": True, "priority": "필수"})
    assert r["status"] == "conflict"
    a, b = r["plans"]
    assert a["layout"]["planting_m2"] == 128 and a["spread"]["met"]
    assert b["layout"]["shelter_count"] == 1
    assert a["requires_consent"] and b["requires_consent"]


@pytest.mark.parametrize("n", [0, 1])
def test_spread_not_applicable_below_two(n):
    r = solve(shelters={"value": n}, spread={"value": True, "priority": "필수"})
    assert r["plans"][0]["spread"]["met"]
    assert "해당 없음" in r["detail"]


@pytest.mark.parametrize("n", [None, 0, 1, 2, 3, 6, 8, 9])
@pytest.mark.parametrize("p", [None, 128, 130, 144])
@pytest.mark.parametrize("dv", [False, None])
def test_spread_off_keeps_previous_result(n, p, dv):
    # 분산을 켜지 않으면 계획·문구·수치가 spread 키 없는 요청과 똑같아야 함
    base = {"shelters": {"value": n}, "planting_m2": {"value": p}}
    old = solve(**base)
    new = solve(**base, spread={"value": dv, "priority": "필수"})
    for k in ("status", "headline", "detail", "plans", "frontier", "site"):
        assert new[k] == old[k]
    assert all("spread" not in plan for plan in new["plans"])


@pytest.mark.parametrize("n", range(10))
@pytest.mark.parametrize("p", [None, 100, 128, 130, 144])
def test_required_spread_every_plan_balanced(n, p):
    r = solve(shelters={"value": n}, planting_m2={"value": p}, spread={"value": True, "priority": "필수"})
    for plan in r["plans"]:
        assert plan["spread"]["met"]
        assert SITE.is_spread(plan["layout"]["shelters"])
