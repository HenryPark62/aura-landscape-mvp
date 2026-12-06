"""경계 조건 (#7): 발표 질의응답에서 나올 만한 극단 입력에서도 계산과 안내가 맞는지 고정."""
import pytest

from aura.compare import SolveRequest, Target, compare
from aura.edit import MoveRequest, move_shelter
from aura.layout import default_site
from aura.review import BASE_ITEMS, STATUSES, build_items

PRIS = ("필수", "선호")


@pytest.fixture(scope="module")
def site():
    return default_site()


def req(s=None, sp="선호", p=None, pp="선호"):
    return SolveRequest(shelters=Target(value=s, priority=sp), planting_m2=Target(value=p, priority=pp))


def counts(plan):
    return plan["layout"]["shelter_count"], plan["layout"]["planting_m2"]


# ---------- 모든 결과에 공통으로 성립해야 하는 것 ----------
ALL = [(s, sp, p, pp) for s in (None, 0, 1, 2, 7, 8, 9, 20) for sp in PRIS
       for p in (None, 0, 96, 132, 136, 144, 145, 148, 1000) for pp in PRIS]


@pytest.mark.parametrize("s,sp,p,pp", ALL)
def test_invariants(site, s, sp, p, pp):
    r = compare(site, req(s, sp, p, pp))
    plans = r["plans"]
    assert 1 <= len(plans) <= 2
    assert [x["key"] for x in plans] == ["A", "B"][: len(plans)]
    assert len({counts(x) for x in plans}) == len(plans), "같은 배치가 두 번 나옴"
    assert sum(x["recommended"] for x in plans) <= 1
    for x in plans:
        lay = x["layout"]
        assert lay["walkway_intrusions"] == lay["entrance_intrusions"] == lay["overlaps"] == lay["outside"] == 0
        assert 0 <= lay["shelter_count"] <= 8 and 0 <= lay["planting_m2"] <= 144
        assert lay["bench_count"] == 2 * lay["shelter_count"]
        assert x["meets_all"] == (not x["diffs"])
        assert not (x["recommended"] and x["requires_consent"]), "동의가 필요한 안을 추천함"
        # 필수 조건을 못 지키는 안은 반드시 동의 필요, 그 사유도 남김
        short_must = any(d["diff"] < 0 and (sp if d["item"] == "쉼터" else pp) == "필수" for d in x["diffs"])
        assert x["requires_consent"] == short_must
        assert bool(x["consent_reason"]) == short_must


# ---------- 쉼터 수 0 / 8 / 9곳 이상 ----------
@pytest.mark.parametrize("sp", PRIS)
def test_zero_shelters(site, sp):
    r = compare(site, req(0, sp))
    assert r["status"] == "ok"
    a, b = r["plans"]
    assert counts(a) == (0, 144) and a["recommended"]
    assert counts(b) == (1, 136) and b["kind"] == "compare"
    assert not b["requires_consent"]                       # 쉼터를 늘리는 쪽은 필수 조건을 깨지 않음


def test_eight_shelters_is_the_limit(site):
    r = compare(site, req(8, "필수"))
    assert r["status"] == "ok"
    a, b = r["plans"]
    assert counts(a) == (8, 96) and a["recommended"]
    assert counts(b) == (7, 100) and b["requires_consent"]   # 필수 8곳 → 7곳은 동의 필요
    assert compare(site, req(8, "선호"))["plans"][1]["requires_consent"] is False


@pytest.mark.parametrize("n", (9, 10, 20))
@pytest.mark.parametrize("sp", PRIS)
def test_too_many_shelters(site, n, sp):
    r = compare(site, req(n, sp))
    assert r["status"] == "too_many_shelters"
    assert r["headline"] == "쉼터는 최대 8곳까지 배치 가능"
    assert f"요청 {n}곳 중 {n - 8}곳은 자리 부족" in r["detail"]
    a, b = r["plans"]
    assert counts(a) == (8, 96) and counts(b) == (7, 100)
    assert a["diffs"][0]["diff"] == 8 - n
    assert a["requires_consent"] == (sp == "필수")
    assert not any(x["recommended"] for x in r["plans"])     # 요청을 못 지키니 추천 없음


# ---------- 식재 0 / 144 / 148㎡, 필수·선호 각각 ----------
@pytest.mark.parametrize("pp", PRIS)
def test_planting_zero_is_always_met(site, pp):
    for n in range(9):
        r = compare(site, req(n, "필수", 0, pp))
        assert r["status"] == "ok" and r["plans"][0]["meets_all"]


@pytest.mark.parametrize("pp", PRIS)
def test_planting_144_only_without_shelters(site, pp):
    r = compare(site, req(0, "선호", 144, pp))
    assert r["status"] == "ok" and counts(r["plans"][0]) == (0, 144)
    assert "여유 0㎡" in r["detail"]
    r = compare(site, req(1, "필수", 144, pp))
    assert r["status"] == "conflict"
    a, b = r["plans"]
    assert counts(a) == (1, 136) and counts(b) == (0, 144)
    assert a["requires_consent"] == (pp == "필수")
    assert b["requires_consent"]                              # 필수 쉼터 1곳 → 0곳
    assert a["recommended"] == (pp == "선호")


@pytest.mark.parametrize("pp", PRIS)
def test_planting_148_without_shelters_single_plan(site, pp):
    """쉼터 0곳 + 상한 초과: 같은 0곳 배치를 A·B 두 장으로 내지 않음."""
    r = compare(site, req(0, "선호", 148, pp))
    assert r["status"] == "planting_impossible"
    assert r["headline"] == "식재 148㎡는 이 대상지에 배치 불가"
    assert r["detail"] == "쉼터를 모두 빼도 식재 최대 144㎡. 4㎡ 부족."
    (a,) = r["plans"]
    assert counts(a) == (0, 144) and a["kind"] == "max_planting"
    assert a["diffs"] == [{"item": "식재", "goal": 148, "result": 144, "diff": -4, "unit": "㎡"}]
    assert a["requires_consent"] == (pp == "필수")


@pytest.mark.parametrize("sp", PRIS)
@pytest.mark.parametrize("pp", PRIS)
def test_planting_148_with_shelters(site, sp, pp):
    r = compare(site, req(2, sp, 148, pp))
    assert r["status"] == "planting_impossible"
    a, b = r["plans"]
    assert counts(a) == (2, 132) and counts(b) == (0, 144)
    assert a["diffs"][-1]["diff"] == -16 and b["diffs"][-1]["diff"] == -4
    assert a["requires_consent"] == (pp == "필수")
    assert b["requires_consent"] == (sp == "필수" or pp == "필수")


def test_huge_planting_message(site):
    r = compare(site, req(1, "선호", 1000, "필수"))
    assert r["status"] == "planting_impossible" and "856㎡ 부족" in r["detail"]


# ---------- 쉼터 이동 ----------
def move(site, lay, tid, dx, dy):
    return move_shelter(site, MoveRequest(layout=lay, target_id=tid, dx=dx, dy=dy))


@pytest.mark.parametrize("n,tid,dx,dy", [
    (2, "S01", 0, -1), (2, "S01", -5, 0), (2, "S01", -16, 0),   # S01 (4,0): 위·왼쪽 밖
    (8, "S08", 0, 1), (8, "S08", 0, 12), (8, "S08", 16, 0),     # S08 (9,9): 아래·오른쪽 밖
])
def test_move_outside_rejected(site, n, tid, dx, dy):
    lay = site.best_layout(n)
    out = move(site, lay, tid, dx, dy)
    assert not out["ok"] and out["reason"] == "대상지 밖 → 이동 불가, 기존 안 유지."
    assert set(out) == {"ok", "reason"}                    # 결과 배치를 돌려주지 않음


@pytest.mark.parametrize("tid,dx", [("S01", 1), ("S01", 3), ("S03", -1), ("S03", -3)])
def test_move_into_walkway_rejected(site, tid, dx):
    lay = site.best_layout(3)                              # S01 (4,0) 왼쪽 열 / S03 (9,3) 오른쪽 열
    out = move(site, lay, tid, dx, 0)
    assert not out["ok"] and out["reason"] == "산책로 침범 → 이동 불가, 기존 안 유지."


@pytest.mark.parametrize("tid,dy,other", [("S02", -1, "S01"), ("S02", -3, "S01"), ("S01", 1, "S02"), ("S01", 3, "S02")])
def test_move_onto_other_shelter_rejected(site, tid, dy, other):
    lay = site.best_layout(2)                              # S01 (4,0) / S02 (4,3)
    out = move(site, lay, tid, 0, dy)
    assert not out["ok"] and out["reason"] == f"{other} 쉼터와 겹침 → 이동 불가, 기존 안 유지."


def test_move_unknown_shelter(site):
    out = move(site, site.best_layout(2), "S09", 0, 1)
    assert not out["ok"] and "S09 쉼터 없음" in out["reason"]


def test_move_entrance_blocked_cannot_be_reached_without_walkway(site):
    """출입구 4칸은 모두 산책로 칸 위에 있어서, 출입구를 막는 이동은 산책로 침범으로 먼저 거절됨."""
    assert site.entrance_cells <= site.walk_cells


def test_move_zero_is_no_change(site):
    lay = site.best_layout(2)
    out = move(site, lay, "S01", 0, 0)
    assert out["ok"] and out["changed_cells"] == [] and out["planting_delta"] == 0


def test_move_in_full_layout_loses_planting(site):
    """쉼터 8곳 꽉 찬 배치: 바깥으로 1m 옮기면 겹친 식재 2구역을 다시 놓을 자리가 없음."""
    lay = site.best_layout(8)
    for s in lay["shelters"]:
        dx = -1 if s["x"] < 8 else 1
        out = move(site, lay, s["id"], dx, 0)
        assert out["ok"] and out["planting_delta"] == -8
        new = out["layout"]
        assert new["shelter_count"] == 8 and new["planting_m2"] == 88
        assert new["walkway_intrusions"] == new["overlaps"] == new["outside"] == 0
        assert [o for o in new["shelters"] if o["id"] != s["id"]] == [o for o in lay["shelters"] if o["id"] != s["id"]]


@pytest.mark.parametrize("dx,dy", [(17, 0), (0, 13), (-17, 0), (0, -13)])
def test_move_request_bounds(dx, dy):
    with pytest.raises(ValueError):
        MoveRequest(layout={}, target_id="S01", dx=dx, dy=dy)


# ---------- 점검표 ----------
def test_review_base_items():
    items = build_items([])
    assert [i["title"] for i in items] == ["보행과 출입", "배수와 관수", "식재 기반", "지하 구조와 쉼터 기초", "공용부 변경"]
    assert all(i["status"] == STATUSES[0] and i["judgement"] == "" and i["notes"] == [] for i in items)
    assert len(BASE_ITEMS) == 5 and len(STATUSES) == 3


def test_review_unknown_category_becomes_extra_item():
    items = build_items([{"text": "분수대", "category": "없는 분류"}, {"text": "조명"}])
    extra = items[5:]
    assert [i["title"] for i in extra] == ["기타 요청", "기타 요청"]     # category 누락·미등록은 기타로
    assert all(i["owner"] == "담당 지정 필요" for i in extra)
    assert extra[0]["notes"] == ["원문: “분수대”"]
