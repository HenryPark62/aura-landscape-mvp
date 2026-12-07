"""직접 배치: 주민이 칸 단위로 놓은 배치를 검사하고 수치를 낸다.

- 단지 종류(아파트 단지·상가 단지·별장)를 고른 뒤 건물·나무·구조물·단지 조형물을 놓음 (data/catalog.json)
- 쉼터와 식재 구역(2m×2m)은 배치 엔진과 같은 항목이라 따로 둠: 식재 면적·쉼터 수는 엔진 기준으로만 셈
- 규칙은 배치 엔진과 같음: 부지 안, 산책로·출입구 금지, 겹침 금지, 쉼터와 출입이 필요한 시설은 산책로에 붙어야 함
- 수치(쉼터·벤치·식재 면적)는 layout.metrics, 요청 대비 차이는 compare._plan으로 계산
브라우저 쪽 같은 규칙: static/sandbox.js (tests/test_static_parity.py로 비교)
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field

from .compare import SolveRequest, _plan, _shortfall_is_must
from .layout import Rect, Site

CATALOG_PATH = Path(__file__).resolve().parent.parent / "data" / "catalog.json"


@lru_cache(maxsize=1)
def catalog() -> dict:
    return json.loads(CATALOG_PATH.read_text(encoding="utf-8"))


class Spot(BaseModel):
    x: int = Field(ge=-20, le=40)
    y: int = Field(ge=-20, le=40)


class Extra(Spot):
    type: str = Field(max_length=20)


class CheckRequest(BaseModel):
    kind: str = Field(default="apt", max_length=10)
    shelters: list[Spot] = Field(default_factory=list, max_length=20)
    tiles: list[Spot] = Field(default_factory=list, max_length=60)
    extras: list[Extra] = Field(default_factory=list, max_length=120)
    request: SolveRequest = SolveRequest()


def _items(site: Site, req: CheckRequest) -> tuple[list[dict], list[dict], list[dict]]:
    # 엔진(make_layout)과 같은 순서·번호: 쉼터 (x, y) 순 S01…, 식재 구역 (y, x) 순 P01…
    sh = sorted({(s.x, s.y) for s in req.shelters})
    tl = sorted({(t.y, t.x) for t in req.tiles})
    shelters = [Rect(x, y, site.sw, site.sh).as_dict(id=f"S{i + 1:02d}", benches=site.benches_per_shelter)
                for i, (x, y) in enumerate(sh)]
    tiles = [Rect(x, y, site.pw, site.ph).as_dict(id=f"P{i + 1:02d}") for i, (y, x) in enumerate(tl)]
    # 그 밖의 항목: 목록 순서 → (y, x) 순, 번호는 항목마다
    extras: list[dict] = []
    for it in catalog()["items"]:
        spots = sorted({(e.y, e.x) for e in req.extras if e.type == it["key"]})
        for i, (y, x) in enumerate(spots):
            extras.append({"x": x, "y": y, "w": it["w"], "h": it["h"], "id": f"{it['prefix']}{i + 1:02d}",
                           "type": it["key"], "label": it["label"], "cat": it["cat"]})
    return shelters, tiles, extras


def problems(site: Site, kind: str, shelters: list[dict], tiles: list[dict], extras: list[dict],
             unknown: list[str]) -> list[str]:
    out: list[str] = [f"{t}: 없는 항목" for t in unknown]
    items = {it["key"]: it for it in catalog()["items"]}
    seen: dict[tuple[int, int], str] = {}
    groups = [("쉼터", shelters), ("식재 구역", tiles), (None, extras)]
    for kind_label, group in groups:
        for it in group:
            r = Rect(it["x"], it["y"], it["w"], it["h"])
            name = f"{it['id']} {kind_label or it['label']}"
            spec = items.get(it.get("type", ""))
            if spec and kind not in spec["kinds"]:
                out.append(f"{name}: 이 단지 종류에서 쓰지 않는 항목")
            if not site.in_site(r):
                out.append(f"{name}: 부지 밖")
                continue
            if r.cells() & site.walk_cells:
                out.append(f"{name}: 산책로 침범")
            elif r.cells() & site.entrance_cells:
                out.append(f"{name}: 출입구 막힘")
            hit = sorted({seen[c] for c in r.cells() if c in seen})
            if hit:
                out.append(f"{name}: {', '.join(hit)}와 겹침")
            for c in r.cells():
                seen.setdefault(c, it["id"])
            need_walk = kind_label == "쉼터" or bool(spec and spec["walk"])
            if need_walk and not site.touches_walkway(r):
                out.append(f"{name}: 산책로에 붙어 있지 않음 (출입 동선 없음)")
    return out


def summary(tiles: list[dict], extras: list[dict]) -> dict:
    counts: dict[str, int] = {}
    for e in extras:
        counts[e["type"]] = counts.get(e["type"], 0) + 1
    return {
        "extra_counts": counts,
        "built_m2": sum(e["w"] * e["h"] for e in extras if e["cat"] == "building"),
        "trees_total": len(tiles) + sum(1 for e in extras if e["type"] in ("tree", "conifer")),
    }


def check(site: Site, req: CheckRequest) -> dict:
    kinds = {k["key"]: k["label"] for k in catalog()["kinds"]}
    kind = req.kind if req.kind in kinds else "apt"
    known = {it["key"] for it in catalog()["items"]}
    unknown = sorted({e.type for e in req.extras if e.type not in known})
    shelters, tiles, extras = _items(site, req)
    layout = {"site_id": site.data.get("id"), "shelters": shelters, "tiles": tiles,
              **site.metrics(shelters, tiles), "kind": kind, "kind_label": kinds[kind], "extras": extras,
              **summary(tiles, extras)}
    plan = _plan("C", "직접 배치안", layout, req.request, kind="custom")
    musts = _shortfall_is_must(plan, req.request)
    if musts:
        plan["requires_consent"] = True
        plan["consent_reason"] = " · ".join(musts)
    front = {f["shelters"]: f["planting_m2"] for f in site.frontier()}
    best = front.get(len(shelters))
    probs = problems(site, kind, shelters, tiles, extras, unknown)
    return {
        "ok": not probs,
        "problems": probs,
        "plan": plan,
        "engine_best_m2": best,
        "gap_m2": None if best is None else layout["planting_m2"] - best,
    }
