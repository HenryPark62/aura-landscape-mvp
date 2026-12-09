"""주민 투표방: 비교 화면에서 투표방을 열면 주민이 각자 휴대폰(QR)으로 A·B안에 투표한다.

저장
- 기본: 서버 메모리 + JSON 파일(AURA_POLL_FILE, 기본 data/polls.json)
- 선택: GitHub Gist (AURA_POLL_GIST_ID + AURA_GITHUB_TOKEN). Render 무료 서버처럼 디스크가 지워지는 곳에서 투표를 보존
같은 기기(voter)는 한 표만. 다시 누르면 마지막 선택으로 바뀐다.
투표에는 도면 위 위치(pin)를 붙일 수 있다. 투표방을 연 기기는 admin 토큰으로 투표를 마감한다.
"""
from __future__ import annotations

import json
import os
import secrets
import tempfile
import threading
import time
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel, Field

VoteKey = Literal["A", "B", "more", "none"]
# 투표자 특성 (선택): 연령대·거주 층별로 선호가 다른지 보려고 받음
AgeKey = Literal["young", "family", "middle", "senior"]
FloorKey = Literal["low", "mid", "high"]
AGES = ("young", "family", "middle", "senior")
FLOORS = ("low", "mid", "high")
KEYS: tuple[str, ...] = ("A", "B", "more", "none")
MAX_POLLS = 300
MAX_VOTES = 2000
ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # 헷갈리는 글자(i, l, o, 0, 1) 제외

ROOT = Path(__file__).resolve().parent.parent


class PollPlan(BaseModel):
    key: Literal["A", "B"]
    title: str = Field(max_length=80)
    layout: dict
    note: str = Field(default="", max_length=200)  # 쉬운 설명 한 줄


class PollCreate(BaseModel):
    headline: str = Field(default="", max_length=120)
    request: str = Field(default="", max_length=300)
    summary: str = Field(default="", max_length=300)
    plans: list[PollPlan] = Field(min_length=1, max_length=2)


class Pin(BaseModel):
    """도면 위 의견 위치. 좌표는 부지 기준 m (왼쪽 위 0,0)."""
    plan: Literal["A", "B"]
    x: float = Field(ge=0, le=200)
    y: float = Field(ge=0, le=200)


class VoteIn(BaseModel):
    k: VoteKey
    voter: str = Field(min_length=6, max_length=64)
    comment: str = Field(default="", max_length=80)
    pin: Optional[Pin] = None
    age: Optional[AgeKey] = None
    floor: Optional[FloorKey] = None


class CloseIn(BaseModel):
    admin: str = Field(min_length=8, max_length=64)


class PollClosed(Exception):
    """마감된 투표방에 투표."""


class PollStorageError(Exception):
    """투표를 영구 저장소에 반영하지 못함."""


def _slim_layout(lay: dict) -> dict:
    keep = ("shelters", "tiles", "shelter_count", "bench_count", "planting_m2", "walkway_intrusions",
            "entrance_intrusions", "sides")
    out = {k: lay[k] for k in keep if k in lay}
    out["shelters"] = [{k: s[k] for k in ("id", "x", "y", "w", "h") if k in s} for s in out.get("shelters", [])][:12]
    out["tiles"] = [{k: t[k] for k in ("x", "y", "w", "h") if k in t} for t in out.get("tiles", [])][:120]
    return out


class PollStore:
    def __init__(self, path: Optional[Path] = None):
        self.path = Path(path or os.environ.get("AURA_POLL_FILE") or ROOT / "data" / "polls.json")
        self.gist_id = os.environ.get("AURA_POLL_GIST_ID", "")
        self.token = os.environ.get("AURA_GITHUB_TOKEN", "")
        self.lock = threading.Lock()
        self.polls: dict[str, dict] = {}
        self._load_error = False
        self._load()

    # ---------- 저장 ----------
    def _load(self) -> None:
        self._load_error = False
        data = None
        if self.backend == "gist":
            try:
                import httpx
                r = httpx.get(f"https://api.github.com/gists/{self.gist_id}", timeout=10,
                              headers=self._headers())
                r.raise_for_status()
                f = r.json().get("files", {}).get("polls.json")
                if f and f.get("truncated"):
                    raw = httpx.get(f["raw_url"], timeout=10, headers=self._headers())
                    raw.raise_for_status()
                    data = raw.json()
                elif f and f.get("content"):
                    data = json.loads(f["content"])
            except Exception:
                self._load_error = True
        if data is None and self.path.exists():
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self._load_error = True
        if data is not None and not isinstance(data, dict):
            self._load_error = True
        if not self._load_error or not self.polls:
            self.polls = data if isinstance(data, dict) else {}

    def _ready(self) -> None:
        if self._load_error:
            self._load()
        if self._load_error:
            raise PollStorageError("기존 투표 자료를 읽을 수 없음")

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}", "Accept": "application/vnd.github+json"}

    def _write_file(self, body: str) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        pending = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=self.path.parent, delete=False) as file:
                pending = Path(file.name)
                file.write(body)
                file.flush()
                os.fsync(file.fileno())
            pending.replace(self.path)
        finally:
            if pending is not None:
                pending.unlink(missing_ok=True)

    def _commit(self, polls: dict[str, dict]) -> None:
        body = json.dumps(polls, ensure_ascii=False)
        if self.backend == "gist":
            try:
                import httpx
                response = httpx.patch(f"https://api.github.com/gists/{self.gist_id}", timeout=15,
                                       headers=self._headers(), json={"files": {"polls.json": {"content": body}}})
                response.raise_for_status()
            except httpx.HTTPError as error:
                self._load_error = True
                raise PollStorageError("Gist에 저장하지 못함") from error
        try:
            self._write_file(body)
        except OSError as error:
            if self.backend == "file":
                raise PollStorageError("파일에 저장하지 못함") from error
        self.polls = polls

    @property
    def backend(self) -> str:
        return "gist" if self.gist_id and self.token else "file"

    # ---------- 투표방 ----------
    def create(self, req: PollCreate) -> dict:
        with self.lock:
            self._ready()
            pid = "".join(secrets.choice(ALPHABET) for _ in range(6))
            while pid in self.polls:
                pid = "".join(secrets.choice(ALPHABET) for _ in range(6))
            polls = dict(self.polls)
            polls[pid] = {
                "id": pid, "created": time.strftime("%Y-%m-%dT%H:%M:%S"),
                "headline": req.headline, "request": req.request, "summary": req.summary,
                "plans": [{"key": p.key, "title": p.title, "layout": _slim_layout(p.layout), "note": p.note} for p in req.plans],
                "votes": {},
                "admin": secrets.token_urlsafe(18),
                "closed": None,
            }
            if len(polls) > MAX_POLLS:
                for old in sorted(polls, key=lambda k: polls[k]["created"])[: len(polls) - MAX_POLLS]:
                    del polls[old]
            self._commit(polls)
            return {**self.public(pid), "admin": self.polls[pid]["admin"]}

    def vote(self, pid: str, v: VoteIn) -> Optional[dict]:
        with self.lock:
            self._ready()
            p = self.polls.get(pid)
            if not p:
                return None
            if p.get("closed"):
                raise PollClosed(pid)
            if v.voter not in p["votes"] and len(p["votes"]) >= MAX_VOTES:
                return self.public(pid)
            if v.k == "B" and not any(pl["key"] == "B" for pl in p["plans"]):
                return self.public(pid)
            rec = {"k": v.k, "comment": " ".join(v.comment.split()), "at": time.strftime("%H:%M")}
            if v.pin and any(pl["key"] == v.pin.plan for pl in p["plans"]):
                rec["pin"] = {"plan": v.pin.plan, "x": round(v.pin.x * 2) / 2, "y": round(v.pin.y * 2) / 2}
            if v.age:
                rec["age"] = v.age
            if v.floor:
                rec["floor"] = v.floor
            self._commit({**self.polls, pid: {**p, "votes": {**p["votes"], v.voter: rec}}})
            return self.public(pid, v.voter)

    def close(self, pid: str, admin: str) -> Optional[dict]:
        """마감. 없는 방이면 None, 토큰이 틀리면 PermissionError."""
        with self.lock:
            self._ready()
            p = self.polls.get(pid)
            if not p:
                return None
            if not p.get("admin") or not secrets.compare_digest(p["admin"], admin):
                raise PermissionError(pid)
            if not p.get("closed"):
                self._commit({**self.polls, pid: {**p, "closed": time.strftime("%Y-%m-%dT%H:%M:%S")}})
            return self.public(pid)

    def public(self, pid: str, voter: str = "") -> Optional[dict]:
        p = self.polls.get(pid)
        if not p:
            return None
        votes = list(p["votes"].values())
        counts = {k: sum(1 for v in votes if v["k"] == k) for k in KEYS}
        # 위치 의견은 들어온 순서로 번호를 붙임 (같은 기기가 다시 투표해도 번호 유지)
        pins, pin_no = [], {}
        for i, v in enumerate(votes):
            if v.get("pin"):
                pin_no[i] = len(pins) + 1
                pins.append({"n": pin_no[i], **v["pin"], "k": v["k"], "comment": v["comment"]})
        comments = [{"k": v["k"], "comment": v["comment"], "at": v["at"], **({"pin": pin_no[i]} if i in pin_no else {})}
                    for i, v in enumerate(votes) if v["comment"]][-20:]
        # 연령대·거주 층별 집계 (응답한 사람만)
        def group(field, keys):
            out = {}
            for g in keys:
                vs = [v for v in votes if v.get(field) == g]
                if vs:
                    out[g] = {"n": len(vs), **{k: sum(1 for v in vs if v["k"] == k) for k in KEYS}}
            return out
        groups = {"age": group("age", AGES), "floor": group("floor", FLOORS)}
        me = p["votes"].get(voter, {}) if voter else {}
        return {"id": pid, "created": p["created"], "headline": p["headline"], "request": p["request"],
                "summary": p.get("summary", ""),
                "plans": p["plans"], "counts": counts, "n": len(votes), "comments": comments,
                "pins": pins[-100:], "mine": me.get("k"), "mine_pin": me.get("pin"), "mine_age": me.get("age"), "mine_floor": me.get("floor"),
                "groups": groups, "closed": p.get("closed")}


_store: Optional[PollStore] = None
_store_lock = threading.Lock()


def store() -> PollStore:
    global _store
    if _store is None:
        with _store_lock:
            if _store is None:
                _store = PollStore()
    return _store
