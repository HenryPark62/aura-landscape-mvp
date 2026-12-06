"""요청 해석 정확도 측정 (#8).

tests/data/parse_gold.csv(정답표)의 문장을 해석기에 넣고 정답과 비교한다.
사업화 전략의 실증 지표 'AI 요구 추출 90% 이상'을 재는 용도.

실행
  python tools/eval_parse.py              # 규칙 해석 (키 없이)
  python tools/eval_parse.py --llm        # Claude 해석 (ANTHROPIC_API_KEY 필요, #3)
  python tools/eval_parse.py --out docs/parse_eval.md   # 결과를 파일로도 저장

정답표 칸 (빈칸 = 값 없음)
  쉼터 / 식재_㎡      : 정답 수치. 수치가 없거나 되물어야 하는 문장이면 빈칸
  쉼터_중요도 / 식재_중요도 : 필수 또는 선호. 수치가 빈칸이면 같이 빈칸
  그 밖의 요청        : 분류 이름을 / 로 구분 (예: 반려동물/조명·안전). 없으면 빈칸
"""
from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path
from typing import get_args

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from aura.requirements import Category, interpret  # noqa: E402

GOLD = ROOT / "tests" / "data" / "parse_gold.csv"
CATEGORIES = set(get_args(Category))
COLUMNS = ["id", "출처", "문장", "쉼터", "쉼터_중요도", "식재_㎡", "식재_중요도", "그 밖의 요청", "메모"]
FIELDS = (("shelters", "쉼터", "쉼터_중요도", "곳"), ("planting_m2", "식재", "식재_중요도", "㎡"))


def load(path: Path = GOLD) -> list[dict]:
    """정답표를 읽어 비교하기 쉬운 형태로 바꾼다. 칸이 잘못되면 ValueError."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != COLUMNS:
            raise ValueError(f"정답표 칸이 다름: {reader.fieldnames} (필요: {COLUMNS})")
        rows = []
        for r in reader:
            gold = {"id": r["id"].strip(), "source": r["출처"].strip(), "text": r["문장"].strip(), "memo": r["메모"].strip()}
            for key, label, pcol, _ in FIELDS:
                col = "쉼터" if key == "shelters" else "식재_㎡"
                v, p = r[col].strip(), r[pcol].strip()
                if v and not v.isdigit():
                    raise ValueError(f"{gold['id']}: {label} 값은 0 이상의 정수 ({v!r})")
                if bool(v) != bool(p) or (p and p not in ("필수", "선호")):
                    raise ValueError(f"{gold['id']}: {label} 값이 있으면 중요도는 필수/선호, 없으면 빈칸")
                gold[key] = int(v) if v else None
                gold[key + "_priority"] = p or None
            cats = {c.strip() for c in r["그 밖의 요청"].split("/") if c.strip()}
            if cats - CATEGORIES:
                raise ValueError(f"{gold['id']}: 없는 분류 {sorted(cats - CATEGORIES)} (가능: {sorted(CATEGORIES)})")
            gold["categories"] = cats
            if not gold["text"]:
                raise ValueError(f"{gold['id']}: 문장이 빈칸")
            rows.append(gold)
    ids = [g["id"] for g in rows]
    if len(ids) != len(set(ids)):
        raise ValueError("id 중복")
    return rows


def evaluate(rows: list[dict], use_llm: bool = False) -> dict:
    """항목별 일치 수와 틀린 문장 목록."""
    score = {"쉼터 수": [0, 0], "식재 면적": [0, 0], "필수·선호": [0, 0], "그 밖의 요청 분류": [0, 0], "문장 전체": [0, 0]}
    cat_tp = cat_fn = cat_fp = 0
    wrong, sources = [], set()
    for g in rows:
        out = interpret(g["text"], use_llm=use_llm)
        sources.add(out["source"])
        req = out["requirements"]
        problems = []
        for key, label, _, unit in FIELDS:
            got_v, got_p = req[key]["value"], req[key]["priority"]
            name = "쉼터 수" if key == "shelters" else "식재 면적"
            score[name][1] += 1
            if got_v == g[key]:
                score[name][0] += 1
                if g[key] is not None:                       # 수치가 맞았을 때만 중요도 비교
                    score["필수·선호"][1] += 1
                    if got_p == g[key + "_priority"]:
                        score["필수·선호"][0] += 1
                    else:
                        problems.append(f"{label} 중요도: 정답 {g[key + '_priority']} / 결과 {got_p}")
            else:
                fmt = lambda v: "없음" if v is None else f"{v}{unit}"  # noqa: E731
                problems.append(f"{label}: 정답 {fmt(g[key])} / 결과 {fmt(got_v)}")
        got_c = {o["category"] for o in req["other_requests"]}
        score["그 밖의 요청 분류"][1] += 1
        cat_tp += len(got_c & g["categories"])
        cat_fn += len(g["categories"] - got_c)
        cat_fp += len(got_c - g["categories"])
        if got_c == g["categories"]:
            score["그 밖의 요청 분류"][0] += 1
        else:
            if g["categories"] - got_c:
                problems.append(f"분류 놓침: {'/'.join(sorted(g['categories'] - got_c))}")
            if got_c - g["categories"]:
                problems.append(f"분류 잘못 추가: {'/'.join(sorted(got_c - g['categories']))}")
        score["문장 전체"][1] += 1
        if not problems:
            score["문장 전체"][0] += 1
        else:
            wrong.append({"id": g["id"], "source": g["source"], "text": g["text"], "problems": problems, "memo": g["memo"]})
    return {
        "n": len(rows), "sources": sorted(sources), "score": score, "wrong": wrong,
        "categories": {"맞춤": cat_tp, "놓침": cat_fn, "잘못 추가": cat_fp},
    }


def pct(a: int, b: int) -> str:
    return f"{a / b * 100:.1f}%" if b else "—"


def report(res: dict) -> str:
    c = res["categories"]
    recall = pct(c["맞춤"], c["맞춤"] + c["놓침"])
    precision = pct(c["맞춤"], c["맞춤"] + c["잘못 추가"])
    lines = [
        f"# 요청 해석 정확도 ({res['n']}문장, 해석: {', '.join(res['sources'])})", "",
        "| 항목 | 일치 | 일치율 |", "|---|---|---|",
        *[f"| {k} | {a} / {b} | {pct(a, b)} |" for k, (a, b) in res["score"].items()],
        "", f"- 필수·선호는 수치가 맞은 경우만 셈",
        f"- 분류 단위: 찾아야 할 분류 중 찾은 비율 {recall}, 찾은 분류 중 맞은 비율 {precision}", "",
        f"## 틀린 문장 {len(res['wrong'])}건", "",
    ]
    if not res["wrong"]:
        lines.append("없음")
    for w in res["wrong"]:
        lines.append(f"- **{w['id']}** ({w['source']}) “{w['text']}”")
        lines += [f"  - {p}" for p in w["problems"]]
        if w["memo"]:
            lines.append(f"  - 메모: {w['memo']}")
    return "\n".join(lines) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description="요청 해석 정확도 측정")
    ap.add_argument("--llm", action="store_true", help="Claude 해석으로 측정 (키 필요)")
    ap.add_argument("--out", type=Path, help="결과 Markdown 저장 경로")
    args = ap.parse_args()
    text = report(evaluate(load(), use_llm=args.llm))
    sys.stdout.reconfigure(encoding="utf-8")
    print(text)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
