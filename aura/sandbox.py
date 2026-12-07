"""직접 배치: 주민이 쉼터와 식재 구역을 칸 단위로 놓은 배치를 검사하고 수치를 낸다.

- 규칙은 배치 엔진과 같음: 부지 안, 산책로·출입구 금지, 겹침 금지, 쉼터는 산책로에 붙어야 함
- 수치(쉼터·벤치·식재 면적)는 layout.metrics, 요청 대비 차이는 compare._plan으로 계산
- 같은 쉼터 수에서 엔진이 찾은 최대 식재 면적과 비교 (frontier)
브라우저 쪽 같은 규칙: static/sandbox.js (tests/test_static_parity.py로 비교)
"""
from __future__ import annotations

from pydantic import BaseModel, Field

from .compare import SolveRequest, _plan, _shortfall_is_must
from .layout import Rect, Site


class Spot(BaseModel):
    x: int = Field(ge=-20, le=40)
    y: int = Field(ge=-20, le=40)


class CheckRequest(BaseModel):
    shelters: list[Spot] = Field(default_factory=list, max_length=20)
    tiles: list[Spot] = Field(default_factory=list, max_length=60)
    request: SolveRequest = SolveRequest()


def _items(site: Site, req: CheckRequest) -> tuple[list[dict], list[dict]]:
    # 엔진(make_layout)과 같은 순서·번호: 쉼터 (x, y) 순 S01…, 식재 구역 (y, x) 순 P01…
    sh = sorted({(s.x, s.y) for s in req.shelters})
    tl = sorted({(t.y, t.x) for t in req.tiles})
    shelters = [Rect(x, y, site.sw, site.sh).as_dict(id=f"S{i + 1:02d}", benches=site.benches_per_shelter)
                for i, (x, y) in enumerate(sh)]
    tiles = [Rect(x, y, site.pw, site.ph).as_dict(id=f"P{i + 1:02d}") for i, (y, x) in enumerate(tl)]
    return shelters, tiles


def problems(site: Site, shelters: list[dict], tiles: list[dict]) -> list[str]:
    out: list[str] = []
    seen: dict[tuple[int, int], str] = {}
    for kind, items in (("쉼터", shelters), ("식재 구역", tiles)):
        for it in items:
            r = Rect(it["x"], it["y"], it["w"], it["h"])
            name = f"{it['id']} {kind}"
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
            if kind == "쉼터" and not site.touches_walkway(r):
                out.append(f"{name}: 산책로에 붙어 있지 않음 (출입 동선 없음)")
    return out


def check(site: Site, req: CheckRequest) -> dict:
    shelters, tiles = _items(site, req)
    layout = {"site_id": site.data.get("id"), "shelters": shelters, "tiles": tiles, **site.metrics(shelters, tiles)}
    plan = _plan("C", "직접 배치안", layout, req.request, kind="custom")
    musts = _shortfall_is_must(plan, req.request)
    if musts:
        plan["requires_consent"] = True
        plan["consent_reason"] = " · ".join(musts)
    front = {f["shelters"]: f["planting_m2"] for f in site.frontier()}
    best = front.get(len(shelters))
    probs = problems(site, shelters, tiles)
    return {
        "ok": not probs,
        "problems": probs,
        "plan": plan,
        "engine_best_m2": best,
        "gap_m2": None if best is None else layout["planting_m2"] - best,
    }
