"""해석 정답표 (#8): 정답표 형식 검사와 측정 스크립트 동작 확인.

정확도 자체는 여기서 기준을 걸지 않음 (문장을 늘리는 중이라). 수치는 python tools/eval_parse.py로 확인.
"""
from pathlib import Path

import pytest

from tools.eval_parse import COLUMNS, GOLD, evaluate, load, report


def test_gold_file_is_valid():
    rows = load()
    assert len(rows) >= 20
    for g in rows:
        for key in ("shelters", "planting_m2"):
            assert (g[key] is None) == (g[key + "_priority"] is None)


def test_gold_has_no_personal_info():
    # 공개 레포라 응답자 연락처·이메일이 들어가면 안 됨
    import re
    text = GOLD.read_text(encoding="utf-8-sig")
    assert not re.search(r"01[016789]-?\d{3,4}-?\d{4}|@[\w.-]+\.\w+", text)


@pytest.mark.parametrize("bad,msg", [
    (["G001", "예시", "쉼터 두 곳", "2", "", "", "", "", ""], "중요도"),
    (["G001", "예시", "쉼터 두 곳", "두", "선호", "", "", "", ""], "정수"),
    (["G001", "예시", "조명", "", "", "", "", "조명", ""], "없는 분류"),
    (["G001", "예시", "", "", "", "", "", "", ""], "빈칸"),
])
def test_load_rejects_bad_rows(tmp_path: Path, bad, msg):
    p = tmp_path / "gold.csv"
    p.write_text(",".join(COLUMNS) + "\n" + ",".join(bad) + "\n", encoding="utf-8-sig")
    with pytest.raises(ValueError, match=msg):
        load(p)


def test_evaluate_counts_and_report():
    rows = load()
    res = evaluate(rows, use_llm=False)
    assert res["n"] == len(rows) and res["sources"] == ["rules"]
    for a, b in res["score"].values():
        assert 0 <= a <= b
    assert res["score"]["문장 전체"] == [len(rows) - len(res["wrong"]), len(rows)]
    md = report(res)
    assert "| 문장 전체 |" in md and f"틀린 문장 {len(res['wrong'])}건" in md
