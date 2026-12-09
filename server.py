"""AURA 같은공간 MVP 서버.

실행:  python server.py   →  http://127.0.0.1:8000
Claude 연결:  ant auth login  또는  ANTHROPIC_API_KEY 설정 (없으면 규칙 해석 체험 모드)

공개 배포용 호출 상한 (넘으면 규칙 해석으로 처리)
- AURA_LLM_PER_IP_HOUR  IP당 시간당 Claude 호출 수, 기본 20
- AURA_LLM_PER_DAY      서버 전체 하루 Claude 호출 수, 기본 300
주민 투표방 저장: AURA_POLL_FILE (기본 data/polls.json), 선택 AURA_POLL_GIST_ID + AURA_GITHUB_TOKEN
"""
from __future__ import annotations

import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from aura import assist
from aura import requirements as rq
from aura.compare import SolveRequest, compare
from aura.edit import MoveRequest, move_shelter
from aura.layout import default_site
from aura.poll import CloseIn, PollClosed, PollCreate, PollStorageError, VoteIn, store as poll_store
from aura.review import STATUSES, build_items
from aura.sandbox import CheckRequest, catalog as sandbox_catalog, check as sandbox_check

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="AURA 같은공간 MVP")
# 웹 체험판(GitHub Pages)에서 투표방 API를 부를 수 있게 허용
app.add_middleware(CORSMiddleware, allow_origins=["https://henrypark62.github.io"], allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type"])


@app.exception_handler(PollStorageError)
async def poll_storage_unavailable(_request: Request, _error: PollStorageError):
    return JSONResponse(status_code=503, content={"detail": "투표를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요."})


class ParseRequest(BaseModel):
    text: str
    previous: Optional[dict] = None
    use_llm: bool = True


class FollowUpRequest(BaseModel):
    requirements: dict


class ReviewRequest(BaseModel):
    other_requests: list[dict] = []


class ExplainRequest(BaseModel):
    result: dict
    request: Optional[dict] = None
    use_llm: bool = True


class DigestRequest(BaseModel):
    comments: list[dict] = []
    use_llm: bool = True


@app.get("/api/status")
def status():
    site = default_site()
    return {"llm": rq.llm_status(), "site": site.public(), "statuses": STATUSES, "catalog": sandbox_catalog()}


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


def _ip(request: Request) -> str:
    return request.headers.get("x-forwarded-for", request.client.host if request.client else "-").split(",")[0].strip()


# 같은 입력은 다시 호출하지 않음 (시연 때 같은 예시를 여러 번 돌려도 호출 1번)
_cache: dict[str, dict] = {}


def _cached(kind: str, key_obj, make):
    import hashlib
    import json as _json
    key = kind + hashlib.sha256(_json.dumps(key_obj, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    if key in _cache:
        return _cache[key]
    out = make()
    if out.get("source") == "claude":
        if len(_cache) > 500:
            _cache.clear()
        _cache[key] = out
    return out


@app.post("/api/explain")
def explain(req: ExplainRequest, request: Request):
    result = {**req.result, "request": req.request or {}}
    facts = assist._facts(result)
    return _cached("explain", facts, lambda: assist.explain(
        result, use_llm=req.use_llm and not rq.llm_status()["disabled_reason"] and _llm_allowed(_ip(request))))


@app.post("/api/digest")
def digest(req: DigestRequest, request: Request):
    comments = req.comments[: assist.MAX_COMMENTS]
    return _cached("digest", comments, lambda: assist.digest(
        comments, use_llm=req.use_llm and not rq.llm_status()["disabled_reason"] and _llm_allowed(_ip(request))))


@app.post("/api/parse")
def parse(req: ParseRequest, request: Request):
    ip = _ip(request)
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


@app.post("/api/layout/check")
def layout_check(req: CheckRequest):
    return sandbox_check(default_site(), req)


@app.post("/api/review")
def review(req: ReviewRequest):
    return {"items": build_items(req.other_requests), "statuses": STATUSES}


def _client_ip(request: Request) -> str:
    return request.headers.get("x-forwarded-for", request.client.host if request.client else "-").split(",")[0].strip()


_poll_calls: dict[str, deque] = defaultdict(deque)


def _poll_rate(ip: str, kind: str, limit: int) -> None:
    now, q = time.time(), _poll_calls[f"{kind}:{ip}"]
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "잠시 뒤 다시 시도해 주세요")
    q.append(now)


@app.post("/api/polls")
def poll_create(req: PollCreate, request: Request):
    _poll_rate(_client_ip(request), "create", 30)
    return poll_store().create(req)


@app.get("/api/polls/{pid}")
def poll_get(pid: str, voter: str = ""):
    out = poll_store().public(pid.lower(), voter[:64])
    if out is None:
        raise HTTPException(404, "없는 투표방")
    out["site"] = default_site().public()
    return out


@app.post("/api/polls/{pid}/vote")
def poll_vote(pid: str, v: VoteIn, request: Request):
    _poll_rate(_client_ip(request), "vote", 120)
    if v.pin:
        site = default_site()
        if not (0 <= v.pin.x <= site.W and 0 <= v.pin.y <= site.H):
            raise HTTPException(422, "도면 밖 위치")
    try:
        out = poll_store().vote(pid.lower(), v)
    except PollClosed:
        raise HTTPException(409, "마감된 투표방")
    if out is None:
        raise HTTPException(404, "없는 투표방")
    return out


@app.post("/api/polls/{pid}/close")
def poll_close(pid: str, body: CloseIn, request: Request):
    _poll_rate(_client_ip(request), "close", 60)
    try:
        out = poll_store().close(pid.lower(), body.admin)
    except PermissionError:
        raise HTTPException(403, "투표방을 연 기기에서만 마감")
    if out is None:
        raise HTTPException(404, "없는 투표방")
    return out


@app.middleware("http")
async def cache_policy(request, call_next):
    """코드·모형은 매번 새 버전인지 확인(no-cache: ETag가 같으면 304로 가볍게). 내용 해시 이름의 공유 텍스처만 오래 보관.
    캐시 지시가 없으면 브라우저가 마지막 수정 시각으로 알아서 재사용해 고친 코드가 안 보이는 일이 생김 (크롬·엣지에서 확인)."""
    resp = await call_next(request)
    path = request.url.path
    if path.startswith("/static/models/tex/"):
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path == "/" or path.startswith("/static/"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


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
