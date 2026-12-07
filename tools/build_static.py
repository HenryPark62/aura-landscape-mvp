"""GitHub Pages(정적) 배포용 계산 데이터 생성.

Python 배치 엔진으로 쉼터 수별 최적 배치를 미리 계산해 static/engine-data.json에 쓴다.
브라우저는 이 값을 그대로 쓰고, 조건 비교·쉼터 이동·규칙 해석만 static/local.js가 처리한다.
실행: python tools/build_static.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from aura.layout import default_site
import json  # noqa: E402  (aura.sandbox는 pydantic이 필요해 Pages 빌드에서 쓰지 않음)
from aura.review import BASE_ITEMS, EXTRA_BY_CATEGORY, STATUSES  # noqa: E402

OUT = ROOT / "static" / "engine-data.json"


def build() -> dict:
    site = default_site()
    max_n = site.max_shelters()
    return {
        "site": site.public(),
        "statuses": STATUSES,
        "frontier": site.frontier(),
        "best": {str(n): site.best_layout(n) for n in range(max_n + 1)},
        "frontier_spread": site.frontier(True),
        "best_spread": {str(n): site.best_layout(n, True) for n in range(2, max_n + 1)},
        "candidates": len(site.shelter_candidates()),
        "catalog": json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8")),
        "review": {"base": BASE_ITEMS, "extra": {k: list(v) for k, v in EXTRA_BY_CATEGORY.items()}},
    }


def text() -> str:
    return json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    OUT.write_text(text(), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)} {OUT.stat().st_size:,} bytes")
