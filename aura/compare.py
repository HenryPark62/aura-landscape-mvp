"""조건 비교: 확정된 조건(최소 쉼터 수, 최소 식재 면적, 필수/선호)으로 두 안을 만든다.

원칙
- 필수 조건을 바꾸는 안은 requires_consent=True. 화면에서 사용자가 명시적으로 동의해야 적용.
- 원래 목표는 지우지 않고 목표 대비 차이를 같이 남긴다.
- 문구의 수치는 모두 엔진 계산값으로 채운다.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from .layout import Site

Priority = Literal["필수", "선호"]


class Target(BaseModel):
    value: Optional[int] = Field(default=None, ge=0)
    priority: Priority = "선호"


class SpreadTarget(BaseModel):
    """산책로 양쪽에 쉼터를 나눠 놓을지 (양쪽 차이 1곳 이하). value가 True일 때만 적용."""
    value: Optional[bool] = None
    priority: Priority = "선호"


class SolveRequest(BaseModel):
    shelters: Target = Target()
    planting_m2: Target = Target()
    spread: SpreadTarget = SpreadTarget()


def _plan(key: str, title: str, layout: dict, req: SolveRequest, *, kind: str) -> dict:
    s_goal, p_goal = req.shelters.value, req.planting_m2.value
    diffs = []
    if s_goal is not None and layout["shelter_count"] != s_goal:
        d = layout["shelter_count"] - s_goal
        diffs.append({"item": "쉼터", "goal": s_goal, "result": layout["shelter_count"], "diff": d, "unit": "곳"})
    if p_goal is not None and layout["planting_m2"] < p_goal:
        diffs.append({"item": "식재", "goal": p_goal, "result": layout["planting_m2"],
                      "diff": layout["planting_m2"] - p_goal, "unit": "㎡"})
    return {
        "key": key,
        "title": title,
        "kind": kind,
        "layout": layout,
        "diffs": diffs,
        "meets_all": not diffs,
        "requires_consent": False,
        "consent_reason": "",
        "recommended": False,
    }


def _shortfall_is_must(plan: dict, req: SolveRequest) -> list[str]:
    musts = []
    for d in plan["diffs"]:
        if d["item"] == "쉼터" and d["diff"] < 0 and req.shelters.priority == "필수":
            musts.append(f"필수 조건 변경: 쉼터 {d['goal']}곳 → {d['result']}곳")
        if d["item"] == "식재" and d["diff"] < 0 and req.planting_m2.priority == "필수":
            musts.append(f"필수 조건 변경: 식재 {d['goal']}㎡ → {d['result']}㎡")
    return musts


def _spread_note(site: Site, layout: dict, req: SolveRequest, free: dict, spread_f: dict) -> dict:
    """양쪽 분산 요청에 대한 안별 결과. 손실 면적은 같은 쉼터 수의 한쪽 허용 최대 식재와 비교."""
    k = layout["shelter_count"]
    left, right = site.side_counts(layout["shelters"])
    met = site.is_spread(layout["shelters"])
    loss = free[k] - layout["planting_m2"]
    if k <= 1:
        note = f"쉼터 {k}곳이라 양쪽 분산은 해당 없음."
    elif met:
        note = (f"양쪽 분산({req.spread.priority}) 적용: 왼쪽 {left}곳·오른쪽 {right}곳, "
                + (f"한쪽 배치보다 식재 {loss}㎡ 적음." if loss else "식재 손실 없음."))
    else:
        note = (f"식재 기준 {req.planting_m2.value}㎡ 때문에 양쪽 분산 안 함 (왼쪽 {left}곳·오른쪽 {right}곳). "
                f"분산하면 식재 {spread_f[k]}㎡.")
    return {"priority": req.spread.priority, "met": met, "left": left, "right": right,
            "loss_m2": loss if met else 0, "spread_m2": spread_f[k], "note": note}


def compare(site: Site, req: SolveRequest) -> dict:
    frontier = site.frontier()
    free = {f["shelters"]: f["planting_m2"] for f in frontier}
    n = req.shelters.value or 0
    P = req.planting_m2.value

    # 양쪽 분산: 필수면 모든 안을 분산 배치로만 계산.
    # 선호면 분산해도 식재 기준을 지킬 때만 분산하고, 아니면 한쪽 배치 + 분산 시 식재를 함께 표시
    want = req.spread.value is True
    must_spread = want and req.spread.priority == "필수"
    spread_f = {f["shelters"]: f["planting_m2"] for f in site.frontier(spread=True)} if want else {}
    fmax = spread_f if must_spread else free
    max_n = max(fmax)

    def best(k: int) -> dict:
        if not want:
            return site.best_layout(k)
        lay = site.best_layout(k, spread=True)
        if must_spread or P is None or lay["planting_m2"] >= P:
            return lay
        return site.best_layout(k)

    plans: list[dict] = []
    status = "ok"
    headline, detail = "", ""

    if n > max_n:
        status = "too_many_shelters"
        lay = best(max_n)
        plans.append(_plan("A", f"최대 배치안 · 쉼터 {max_n}곳", lay, req, kind="max_shelters"))
        headline = f"쉼터는 최대 {max_n}곳까지 배치 가능"
        detail = f"요청 {n}곳 중 {n - max_n}곳은 자리 부족. 산책로 옆 후보 {len(site.shelter_candidates())}곳 전수 확인."
        if max_n >= 1:
            lay_b = best(max_n - 1)
            plans.append(_plan("B", f"녹지 확보안 · 쉼터 {max_n - 1}곳", lay_b, req, kind="compare"))
    elif P is None or fmax[n] >= P:
        lay = best(n)
        plans.append(_plan("A", f"요청안 · 쉼터 {n}곳", lay, req, kind="request"))
        plans[0]["recommended"] = True
        if P is None:
            headline = f"쉼터 {n}곳 배치 시 식재 최대 {lay['planting_m2']}㎡"
            detail = "식재 최소 기준 없음. 쉼터를 놓고 남는 자리에 식재 최대 배치."
        else:
            headline = "요청 조건 모두 충족"
            detail = f"쉼터 {n}곳일 때 식재 최대 {lay['planting_m2']}㎡. 기준 {P}㎡ 대비 여유 {lay['planting_m2'] - P}㎡."
        # 비교용 두 번째 안: 쉼터 하나 줄이거나 늘린 안
        alt_n = n - 1 if n >= 1 else (n + 1 if n + 1 <= max_n else None)
        if alt_n is not None:
            lay_b = best(alt_n)
            label = "녹지 중심안" if alt_n < n else "쉼터 추가안"
            plans.append(_plan("B", f"{label} · 쉼터 {alt_n}곳", lay_b, req, kind="compare"))
    else:
        status = "conflict"
        lay_a = best(n)
        short = P - lay_a["planting_m2"]
        plans.append(_plan("A", f"쉼터 유지안 · 쉼터 {n}곳", lay_a, req, kind="keep_shelters"))
        k = max((k for k in range(n) if fmax[k] >= P), default=None)
        if k is None:
            status = "planting_impossible"
            lay_b = best(0)
            if n == 0:
                # 쉼터 0곳 요청이면 A안이 곧 식재 최대안. 같은 배치를 두 번 내지 않음
                plans[0] = _plan("A", "식재 최대안 · 쉼터 0곳", lay_b, req, kind="max_planting")
            else:
                plans.append(_plan("B", "식재 최대안 · 쉼터 0곳", lay_b, req, kind="max_planting"))
            headline = f"식재 {P}㎡는 이 대상지에 배치 불가"
            detail = f"쉼터를 모두 빼도 식재 최대 {fmax[0]}㎡. {P - fmax[0]}㎡ 부족."
        else:
            lay_b = best(k)
            plans.append(_plan("B", f"식재 확보안 · 쉼터 {k}곳", lay_b, req, kind="keep_planting"))
            headline = f"쉼터 {n}곳과 식재 {P}㎡는 동시 충족 불가"
            detail = (f"쉼터 {n}곳이면 식재 최대 {lay_a['planting_m2']}㎡ ({short}㎡ 부족). "
                      f"식재 {P}㎡를 지키면 쉼터 {k}곳.")

    for p in plans:
        musts = _shortfall_is_must(p, req)
        if musts:
            p["requires_consent"] = True
            p["consent_reason"] = " / ".join(musts)
        if want:
            p["spread"] = _spread_note(site, p["layout"], req, free, spread_f)
            if not p["spread"]["met"]:
                p["meets_all"] = False

    if want and plans:
        detail += " " + plans[0]["spread"]["note"]
        if status == "ok" and P is not None and not plans[0]["spread"]["met"]:
            headline = "쉼터·식재 조건 충족 (양쪽 분산은 제외)"

    if status == "conflict":
        a, b = plans
        if not a["requires_consent"] and b["requires_consent"]:
            a["recommended"] = True
        elif a["requires_consent"] and not b["requires_consent"]:
            b["recommended"] = True
        elif a["requires_consent"] and b["requires_consent"]:
            detail += " 두 조건 모두 필수 → 어느 안이든 조건 변경 동의 후 적용."

    return {
        "status": status,
        "headline": headline,
        "detail": detail,
        "request": req.model_dump(),
        "plans": plans,
        "frontier": frontier,
        "site": {"candidates": len(site.shelter_candidates()), "max_shelters": max_n},
    }
