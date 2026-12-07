"""선택한 배치안의 일부 수정: 쉼터 하나를 옮기고 나머지는 유지한다.

- 출입구·산책로와 다른 쉼터는 고정
- 옮긴 쉼터와 겹치는 식재 구역만 빼고, 빈자리 중 가까운 곳에 다시 놓는다
- 다시 놓을 자리가 없으면 줄어든 면적을 그대로 보여 준다
- 산책로·출입구 침범, 부지 밖, 다른 쉼터와 겹침이면 수정을 거절하고 기존 안 유지
"""
from __future__ import annotations

from pydantic import BaseModel, Field

from .layout import Cell, Rect, Site


class MoveRequest(BaseModel):
    layout: dict
    target_id: str
    dx: int = Field(ge=-16, le=16)
    dy: int = Field(ge=-12, le=12)


def _rect(d: dict) -> Rect:
    return Rect(d["x"], d["y"], d["w"], d["h"])


def _cell_map(shelters: list[dict], tiles: list[dict]) -> dict[Cell, str]:
    m: dict[Cell, str] = {}
    for t in tiles:
        for c in _rect(t).cells():
            m[c] = "planting"
    for s in shelters:
        for c in _rect(s).cells():
            m[c] = "shelter"
    return m


def move_shelter(site: Site, req: MoveRequest) -> dict:
    shelters = [dict(s) for s in req.layout["shelters"]]
    tiles = [dict(t) for t in req.layout["tiles"]]
    target = next((s for s in shelters if s["id"] == req.target_id), None)
    if target is None:
        return {"ok": False, "reason": f"{req.target_id} 쉼터 없음. 도면에서 쉼터 선택 필요."}

    new = Rect(target["x"] + req.dx, target["y"] + req.dy, target["w"], target["h"])
    if not site.in_site(new):
        return {"ok": False, "reason": "대상지 밖 → 이동 불가, 기존 안 유지."}
    if new.cells() & site.walk_cells:
        return {"ok": False, "reason": "산책로 침범 → 이동 불가, 기존 안 유지."}
    if new.cells() & site.entrance_cells:
        return {"ok": False, "reason": "출입구 막힘 → 이동 불가, 기존 안 유지."}
    others = [s for s in shelters if s["id"] != req.target_id]
    for o in others:
        if new.cells() & _rect(o).cells():
            return {"ok": False, "reason": f"{o['id']} 쉼터와 겹침 → 이동 불가, 기존 안 유지."}
    extras = [dict(e) for e in req.layout.get("extras") or []]
    for e in extras:
        if new.cells() & _rect(e).cells():
            return {"ok": False, "reason": f"{e['id']} {e.get('label', '시설')}와 겹침 → 이동 불가, 기존 안 유지."}

    before = _cell_map(shelters, tiles)
    removed = [t for t in tiles if _rect(t).cells() & new.cells()]
    kept = [t for t in tiles if t not in removed]

    occupied = set(site.fixed) | set(new.cells())
    for o in others:
        occupied |= _rect(o).cells()
    for t in kept:
        occupied |= _rect(t).cells()
    for e in extras:
        occupied |= _rect(e).cells()

    # 빠진 구역 근처부터 다시 놓기
    replaced: list[dict] = []
    for r in removed:
        cx, cy = r["x"], r["y"]
        spots = []
        for x in range(site.W - site.pw + 1):
            for y in range(site.H - site.ph + 1):
                cand = Rect(x, y, site.pw, site.ph)
                if cand.cells() & occupied:
                    continue
                spots.append((abs(x - cx) + abs(y - cy), y, x, cand))
        if not spots:
            continue
        _, _, _, best = min(spots)
        occupied |= best.cells()
        replaced.append(best.as_dict(id=r["id"]))

    new_shelter = {**target, "x": new.x, "y": new.y}
    new_shelters = [new_shelter if s["id"] == req.target_id else s for s in shelters]
    new_tiles = sorted(kept + replaced, key=lambda t: (t["y"], t["x"]))
    after = _cell_map(new_shelters, new_tiles)

    changed = sorted(c for c in set(before) | set(after) if before.get(c) != after.get(c))
    layout = {
        "site_id": req.layout.get("site_id"),
        "shelters": new_shelters,
        "tiles": new_tiles,
        **site.metrics(new_shelters, new_tiles),
    }
    # 직접 배치안: 단지 종류와 그 밖의 시설은 그대로 (교목 수는 식재 구역 수가 바뀔 수 있어 다시 셈)
    for k in ("kind", "kind_label", "extra_counts", "built_m2"):
        if k in req.layout:
            layout[k] = req.layout[k]
    if "extras" in req.layout:
        layout["extras"] = extras
        layout["trees_total"] = len(new_tiles) + sum(1 for e in extras if e.get("type") in ("tree", "conifer"))
    delta = layout["planting_m2"] - req.layout["planting_m2"]
    if delta < 0:
        note = f"겹친 식재 구역 {len(removed) - len(replaced)}개 재배치 자리 없음 → 식재 {-delta}㎡ 감소."
    elif removed:
        note = f"겹친 식재 구역 {len(removed)}개 근처로 재배치 → 식재 면적 유지."
    else:
        note = "겹치는 식재 구역 없음 → 식재 면적 유지."
    return {
        "ok": True,
        "layout": layout,
        "moved": {"id": req.target_id, "from": {"x": target["x"], "y": target["y"]}, "to": {"x": new.x, "y": new.y}},
        "removed_tiles": [t["id"] for t in removed],
        "replaced_tiles": [t["id"] for t in replaced],
        "kept_tiles": len(kept),
        "changed_cells": [{"x": x, "y": y} for (x, y) in changed],
        "planting_delta": delta,
        "note": note,
    }
