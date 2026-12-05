"""AURA 같은공간 MVP 서버.

실행:  python server.py   →  http://127.0.0.1:8000
Claude 연결:  ant auth login  또는  ANTHROPIC_API_KEY 설정 (없으면 규칙 해석 체험 모드)

공개 배포용 호출 상한 (넘으면 규칙 해석으로 처리)
- AURA_LLM_PER_IP_HOUR  IP당 시간당 Claude 호출 수, 기본 20
- AURA_LLM_PER_DAY      서버 전체 하루 Claude 호출 수, 기본 300
"""
from __future__ import annotations

import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from aura import requirements as rq
from aura.compare import SolveRequest, compare
from aura.edit import MoveRequest, move_shelter
from aura.layout import default_site
from aura.review import STATUSES, build_items

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="AURA 같은공간 MVP")


class ParseRequest(BaseModel):
    text: str
    previous: Optional[dict] = None
    use_llm: bool = True


class FollowUpRequest(BaseModel):
    requirements: dict


class ReviewRequest(BaseModel):
    other_requests: list[dict] = []


@app.get("/api/status")
def status():
    site = default_site()
    return {"llm": rq.llm_status(), "site": site.public(), "statuses": STATUSES}


PER_IP_HOUR = int(os.environ.get("AURA_LLM_PER_IP_HOUR", "20"))
PER_DAY = int(os.environ.get("AURA_LLM_PER_DAY", "300"))
_ip_calls: dict[str, deque] = defaultdict(deque)
_day = {"date": "", "n": 0}


def _llm_allowed(ip: str) -> bool:
    now = time.time()
    today = time.strftime("%Y-%m-%d")
    if _day["date"] != today:
        _day.update(date=today, n=0)
    q = _ip_calls[ip]
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= PER_IP_HOUR or _day["n"] >= PER_DAY:
        return False
    q.append(now)
    _day["n"] += 1
    return True


@app.post("/api/parse")
def parse(req: ParseRequest, request: Request):
    ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "-").split(",")[0].strip()
    use_llm = req.use_llm and not rq.llm_status()["disabled_reason"] and _llm_allowed(ip)
    out = rq.interpret(req.text.strip()[:2000], req.previous, use_llm=use_llm)
    if req.use_llm and not use_llm and out.get("source") != "claude" and not out.get("note"):
        out["note"] = "Claude 호출 상한 도달, 규칙 해석으로 처리"
    return out


@app.post("/api/followup")
def followup(req: FollowUpRequest):
    r = rq.Requirements.model_validate(req.requirements)
    return {"follow_up": rq.follow_up(r)}


@app.post("/api/solve")
def solve(req: SolveRequest):
    return compare(default_site(), req)


@app.post("/api/edit/move")
def edit_move(req: MoveRequest):
    return move_shelter(default_site(), req)


@app.post("/api/review")
def review(req: ReviewRequest):
    return {"items": build_items(req.other_requests), "statuses": STATUSES}


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


@app.get("/sw.js")
def service_worker():
    # 서비스 워커는 사이트 맨 위 경로에 있어야 전체 페이지를 담당함
    return FileResponse(ROOT / "static" / "sw.js", media_type="text/javascript", headers={"Cache-Control": "no-cache"})


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8000")))
