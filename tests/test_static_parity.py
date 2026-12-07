"""정적 배포(static/local.js)가 Python 엔진과 같은 결과를 내는지 확인. node가 없으면 건너뜀."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from aura.compare import SolveRequest, compare
from aura.edit import MoveRequest, move_shelter
from aura.layout import default_site
from aura.requirements import interpret
from aura.review import build_items
from tests.test_mvp import CASES, SURVEY_CASES
from tools.build_static import OUT, text as engine_text

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="node 없음")


def run_js(calls):
    out = subprocess.run([NODE, str(ROOT / "tests" / "static_harness.js"), str(OUT)],
                         input=json.dumps(calls, ensure_ascii=False).encode("utf-8"),
                         capture_output=True, check=True)
    return json.loads(out.stdout.decode("utf-8"))


def norm(x):
    return json.loads(json.dumps(x, ensure_ascii=False))


def test_engine_data_is_fresh():
    assert OUT.read_text(encoding="utf-8") == engine_text(), "python tools/build_static.py 다시 실행 필요"


TEXTS = [c[0] for c in CASES] + [c[0] for c in SURVEY_CASES] + [
    "약 50m 직선 주로가 있으면 좋겠어요.",
    "반려견 산책로와 야간 조명이 필요해요. 쉼터는 한 곳이면 돼요.",
    "고령자와 어린이가 같이 쓰는 공간이고, 겨울철에도 유지관리가 쉬웠으면 해요.",
    "저는 쉼터 1곳이면 되는데 옆집은 쉼터 2곳을 원해요. 밤에 어두워서 조명도 있었으면 해요.",
    "식재는 120㎡ 아니면 136㎡ 정도",
    # 숫자 말 + 어미, 쉼터 크기 요청 (#6 실기기 점검)
    "쉼터는 하나인데 좀 컸으면 좋겠어요", "쉼터는 하나고 식재는 넓게 해 주세요", "쉼터는 둘인데 꼭 필요해요",
    "쉼터 셋 정도", "쉼터는 하나같이 낡았어요", "쉼터 둘러싸게 나무 심어 주세요", "쉼터를 넓게 만들어 주세요",
    "쉼터 옆에 나무를 넓게 심어 주세요",
]


def test_parse_matches():
    calls = [{"path": "/api/parse", "body": {"text": t, "previous": None}} for t in TEXTS]
    prev = interpret("쉼터 두 곳은 꼭 필요해요", use_llm=False)["requirements"]
    calls.append({"path": "/api/parse", "body": {"text": "식재는 136㎡면 좋겠어요", "previous": prev}})
    js = run_js(calls)
    for c, got in zip(calls, js):
        py = interpret(c["body"]["text"], previous=c["body"]["previous"], use_llm=False)
        for k in ("requirements", "follow_up", "notices"):
            assert got[k] == norm(py[k]), (c["body"]["text"], k)


SOLVES = [(s, sp, p, pp) for s in (None, 0, 1, 2, 3, 8, 9, 20) for sp in ("필수", "선호")
          for p in (None, 100, 132, 136, 140, 144, 148) for pp in ("필수", "선호")]
# 경계 조건 (#7): 식재 0㎡, 상한 바로 위, 아주 큰 값, 쉼터 7곳
SOLVES += [(s, sp, p, pp) for s, p in ((0, 0), (8, 0), (0, 145), (1, 145), (2, 1000), (7, 100), (7, 101), (8, 96))
           for sp in ("필수", "선호") for pp in ("필수", "선호")]


def test_compare_matches():
    site = default_site()
    reqs = [{"shelters": {"value": s, "priority": sp}, "planting_m2": {"value": p, "priority": pp}, "spread": spread}
            for s, sp, p, pp in SOLVES for spread in (False, True)]
    js = run_js([{"path": "/api/solve", "body": r} for r in reqs])
    for r, got in zip(reqs, js):
        assert got == norm(compare(site, SolveRequest.model_validate(r))), r


def test_move_matches():
    site = default_site()
    calls = []
    for n in (1, 2, 3, 8):
        lay = site.best_layout(n)
        for s in lay["shelters"] + [{"id": "S09"}]:          # 없는 쉼터 포함
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (0, 3), (-2, 0), (0, 0), (16, 0), (0, -12)):
                calls.append({"path": "/api/edit/move", "body": {"layout": lay, "target_id": s["id"], "dx": dx, "dy": dy}})
    js = run_js(calls)
    for c, got in zip(calls, js):
        assert got == norm(move_shelter(site, MoveRequest.model_validate(c["body"]))), (c["body"]["target_id"], c["body"]["dx"], c["body"]["dy"])


def test_review_matches():
    others = [{"text": "밤에 어두워요", "category": "조명·안전"}, {"text": "고령자", "category": "연령·접근성"},
              {"text": "겨울철", "category": "유지관리"}, {"text": "?", "category": "기타"}, {"text": "그늘", "category": "그늘"}]
    got = run_js([{"path": "/api/review", "body": {"other_requests": others}}])[0]
    assert got["items"] == norm(build_items(others))


def test_assist_rules_match():
    from aura import assist
    from tests.test_assist import COMMENTS
    site = default_site()
    reqs = [{"shelters": {"value": s, "priority": sp}, "planting_m2": {"value": pl, "priority": "선호"}}
            for s in (None, 0, 1, 2, 3) for sp in ("필수", "선호") for pl in (None, 132, 136, 148)]
    results = [compare(site, SolveRequest.model_validate(r)) for r in reqs]
    js = run_js([{"path": "/api/explain", "body": {"result": norm(r)}} for r in results])
    for r, got in zip(results, js):
        want = assist.explain_rules(r)
        assert got["summary"] == want["summary"] and got["plans"] == want["plans"]
    sets = [COMMENTS, COMMENTS[:2], [], [{"k": "none", "comment": "반려견 산책할 곳"}, {"k": "B", "comment": "어르신 쉴 곳"}]]
    js = run_js([{"path": "/api/digest", "body": {"comments": c}} for c in sets])
    for c, got in zip(sets, js):
        assert got["themes"] == assist.digest_rules(c)


def test_sandbox_matches():
    import random
    from aura.sandbox import CheckRequest, check
    site = default_site()
    rnd = random.Random(7)
    bodies = []
    for i in range(150):
        bodies.append({
            "shelters": [{"x": rnd.randint(-1, 14), "y": rnd.randint(-1, 10)} for _ in range(rnd.randint(0, 4))],
            "tiles": [{"x": rnd.randint(-1, 15), "y": rnd.randint(-1, 11)} for _ in range(rnd.randint(0, 20))],
            "request": {"shelters": {"value": rnd.choice([None, 1, 2, 3]), "priority": rnd.choice(["필수", "선호"])},
                        "planting_m2": {"value": rnd.choice([None, 120, 136]), "priority": rnd.choice(["필수", "선호"])}},
        })
    # 엔진 최적안 그대로 넣으면 문제 없음
    for n in range(0, 4):
        L = site.best_layout(n)
        bodies.append({"shelters": [{"x": s["x"], "y": s["y"]} for s in L["shelters"]],
                       "tiles": [{"x": t["x"], "y": t["y"]} for t in L["tiles"]]})
    js = run_js([{"path": "/api/layout/check", "body": b} for b in bodies])
    for b, got in zip(bodies, js):
        assert got == norm(check(site, CheckRequest.model_validate(b))), b
    for got in js[-4:]:
        assert got["ok"] and got["gap_m2"] == 0


def _random_build(rnd, i):
    from aura.sandbox import catalog
    keys = [it["key"] for it in catalog()["items"]] + ["ufo"]
    return {
        "kind": rnd.choice(["apt", "mall", "villa", "x"]),
        "shelters": [{"x": rnd.randint(-1, 14), "y": rnd.randint(-1, 10)} for _ in range(rnd.randint(0, 3))],
        "tiles": [{"x": rnd.randint(-1, 15), "y": rnd.randint(-1, 11)} for _ in range(rnd.randint(0, 12))],
        "extras": [{"type": rnd.choice(keys), "x": rnd.randint(-1, 15), "y": rnd.randint(-1, 11)} for _ in range(rnd.randint(0, 10))],
        "request": {"shelters": {"value": rnd.choice([None, 1, 2]), "priority": "필수"}, "planting_m2": {"value": 120}},
    }


def test_sandbox_extras_match():
    import random
    from aura.sandbox import CheckRequest, check
    site = default_site()
    rnd = random.Random(11)
    bodies = [_random_build(rnd, i) for i in range(200)]
    js = run_js([{"path": "/api/layout/check", "body": b} for b in bodies])
    for b, got in zip(bodies, js):
        assert got == norm(check(site, CheckRequest.model_validate(b))), b
    assert any(g["ok"] for g in js) and any(not g["ok"] for g in js)


def test_move_with_extras_matches():
    from aura.sandbox import CheckRequest, check
    site = default_site()
    L = site.best_layout(2)
    body = {"kind": "apt", "shelters": [{"x": s["x"], "y": s["y"]} for s in L["shelters"]],
            "tiles": [{"x": t["x"], "y": t["y"]} for t in L["tiles"]][:20],
            "extras": [{"type": "community", "x": 9, "y": 8}, {"type": "tree", "x": 0, "y": 11}, {"type": "sculpture", "x": 6, "y": 6}]}
    lay = check(site, CheckRequest.model_validate(body))["plan"]["layout"]
    calls = [{"path": "/api/edit/move", "body": {"layout": lay, "target_id": s["id"], "dx": dx, "dy": dy}}
             for s in lay["shelters"] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (0, 3), (2, 0))]
    js = run_js(calls)
    for c, got in zip(calls, js):
        want = norm(move_shelter(site, MoveRequest.model_validate(c["body"])))
        assert got == want, c["body"]["target_id"]
        if want["ok"]:
            assert want["layout"]["extras"] == lay["extras"]
