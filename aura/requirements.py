"""입주민 문장 → 설계 조건.

1) Claude API(messages.parse + Pydantic)로 추출
2) 자격 증명이 없거나 호출·검증이 실패하면 규칙 기반 해석으로 같은 형식을 채움 (체험 모드)

원칙: 수치가 없으면 지어내지 않고 비워 둔 뒤 되묻는다. 근거 문구는 원문에 실제로 있는 부분만 남긴다.
"""
from __future__ import annotations

import os
import re
from typing import Literal, Optional

from pydantic import BaseModel, Field

MODEL = os.environ.get("AURA_MODEL", "claude-opus-5-5")

Category = Literal["그늘", "조명·안전", "배수·관리", "유지관리", "놀이·운동", "높낮이·지형", "보행", "연령·접근성",
                   "수목·경관", "반려동물", "기타"]


class Extracted(BaseModel):
    value: Optional[int] = Field(description="수치. 원문에 없거나 의견이 엇갈리면 null")
    priority: Literal["필수", "선호", "미정"] = Field(description="'꼭/반드시/필수' 등은 필수, '좋겠다/가능하면' 등은 선호, 값이 없으면 미정")
    evidence: str = Field(description="근거가 된 원문 일부를 그대로. 없으면 빈 문자열")


class OtherRequest(BaseModel):
    text: str = Field(description="원문 일부 그대로")
    category: Category


class Requirements(BaseModel):
    shelters: Extracted = Field(description="최소 그늘 쉼터 수 (곳)")
    planting_m2: Extracted = Field(description="최소 식재 면적 (㎡)")
    other_requests: list[OtherRequest] = Field(description="쉼터 수·식재 면적 외의 요청. 2D 배치 계산 밖이라 시공 전 검토로 넘김")
    question: Optional[str] = Field(description="값을 정하려면 꼭 물어야 할 확인 질문 한 개. 없으면 null")


SYSTEM = """You turn Korean apartment residents' requests about a small landscape area into design conditions for a layout calculator.

The site in this demo is a 16m x 12m plot with a 2m central walkway that is always kept. Facilities:
- shade shelter (그늘 쉼터, 그늘막, 정자, 퍼걸러, 쉬는 곳): 3m x 3m with 2 benches. Count in 곳.
- planting zone: 2m x 2m units. Planting area is in square meters (㎡).

Fill two numbers: the minimum number of shelters and the minimum planting area in ㎡.
Rules:
- Never invent a number. If the text gives no number ("녹지를 많이", "쉼터를 늘려"), set value null and priority "미정".
- If different speakers or sentences give different numbers for the same item, set value null and ask which one to use.
- If an area is in 평 or another unit, do not convert; set value null and ask for ㎡.
- priority "필수" only for explicit must-words (꼭, 반드시, 필수, 무조건, 없으면 안 돼). Wishes (좋겠다, 가능하면, 되도록) are "선호". A plain number with no cue is "선호".
- evidence must be copied verbatim from the resident text (a short span). Use "" when there is none.
- Anything else (shade trees, lighting, drainage, seasonal upkeep, play, height changes, elderly/child access, pets, views) goes to other_requests with verbatim text. The calculator cannot handle these; they become pre-construction review items.
- You receive the conditions already confirmed earlier. Keep them unless the new text changes them, and return the full updated set.
- Ask at most one question, in short polite Korean (해요체), only when a value is missing or contradictory and it changes the result.
"""

# ---------------------------------------------------------------- Claude

_client = None


def _initial_disabled_reason() -> Optional[str]:
    # Render 같은 배포 서버에서 키가 없으면 처음부터 규칙 해석 (매번 연결 시도로 첫 요청이 느려지지 않게)
    # 로컬에서는 ant auth login 자격 증명도 쓸 수 있으므로 그대로 시도함
    if os.environ.get("RENDER") and not (os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN")):
        return "Claude 키 없음, 규칙 해석 사용"
    return None


_llm_disabled_reason: Optional[str] = _initial_disabled_reason()


def llm_status() -> dict:
    return {"model": MODEL, "disabled_reason": _llm_disabled_reason}


def _get_client():
    global _client
    if _client is None:
        import anthropic

        _client = anthropic.Anthropic(max_retries=1, timeout=60)
    return _client


def extract_with_claude(text: str, previous: Optional[dict]) -> Requirements:
    import json

    client = _get_client()
    prev = json.dumps(previous, ensure_ascii=False) if previous else "없음"
    resp = client.beta.messages.parse(
        model=MODEL,
        max_tokens=4000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "low"},
        system=SYSTEM,
        messages=[{
            "role": "user",
            "content": f"이전에 확정된 조건: {prev}\n\n입주민 발언:\n<resident_text>\n{text}\n</resident_text>",
        }],
        output_format=Requirements,
    )
    if resp.stop_reason == "refusal" or resp.parsed_output is None:
        raise RuntimeError(f"응답을 사용할 수 없음 (stop_reason={resp.stop_reason})")
    return resp.parsed_output


# ---------------------------------------------------------------- 규칙 기반 (체험 모드)

NUM_WORDS = {
    "한": 1, "하나": 1, "두": 2, "둘": 2, "세": 3, "셋": 3, "석": 3, "네": 4, "넷": 4,
    "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9, "열": 10, "스무": 20, "스물": 20,
}
NUM = r"(\d+|하나|다섯|여섯|일곱|여덟|아홉|스무|스물|한|두|둘|세|셋|석|네|넷|열)"
SHELTER_KW = r"(쉼터|그늘막|정자|퍼걸러|파고라|휴게\s*공간|쉴\s*곳|쉬는\s*곳|벤치\s*쉼터)"
UNIT = r"\s*(곳|개소|개|군데)"
AREA = r"(\d+(?:\.\d+)?)\s*(㎡|m²|m2|제곱\s*미터|평방\s*미터)"
PYEONG = r"(\d+(?:\.\d+)?)\s*평(?![가-힣]*방)"
MUST = r"(꼭|반드시|필수|무조건|없으면\s*안|있어야|절대)"
PREFER = r"(좋겠|좋을|가능하면|되도록|웬만하면|바라|희망|원해|으면\s*해|였으면)"
VAGUE_GREEN = r"(녹지|나무|식재|숲|꽃|정원|초록|잔디)[^.,!?]{0,10}(많이|넓게|넓혀|늘려|풍성|가득|더)"
NUM_TAIL = r"(?=\s|[,.!?은는도만이가를을면고인요예쯤로와과랑씩뿐나]|$|정도|으로|밖에)"
# 쉼터 크기 요청 (쉼터는 3m×3m 한 규격이라 배치 계산 밖 → 그 밖의 요청). 식재·나무를 넓게 하자는 말은 제외
SHELTER_SIZE = (r"(쉼터|그늘막|정자|퍼걸러|파고라)(?:(?!식재|녹지|나무|숲|꽃|정원|잔디|화단)[^.,!?]){0,12}?"
                r"(크게|컸으면|크면|크기|넓게|넓었으면|넓으면|넉넉|널찍)")
VAGUE_SHELTER = r"(쉼터|그늘막|정자|쉴\s*곳|쉬는\s*곳|벤치)[^.,!?]{0,10}(많이|늘려|더|추가)"

OTHER_RULES: list[tuple[str, Category]] = [
    (r"그늘(?!\s*(쉼터|막))|햇빛|햇볕|차양|그늘진", "그늘"),
    (r"조명|가로등|밤에|야간|어두|CCTV|안전", "조명·안전"),
    (r"배수|물웅덩이|물이\s*고|청소|잡초|모기", "배수·관리"),
    (r"유지\s*관리|겨울|제설|낙엽|관리\s*(가|하기|비|주기)", "유지관리"),
    (r"놀이|아이들|운동|체육|헬스|산책\s*코스", "놀이·운동"),
    (r"높낮이|언덕|경사|단차|입체|레벨|수평", "높낮이·지형"),
    (r"휠체어|유모차|턱\s|턱이|계단|보행", "보행"),
    (r"고령|어르신|노인|노약자|어린이|유아", "연령·접근성"),
    (r"단풍|벚꽃|벚나무|계절|큰\s*나무|키\s*큰|창밖|조망|경관|꽃길", "수목·경관"),
    (r"반려|강아지|애견|펫", "반려동물"),
    (SHELTER_SIZE, "기타"),
]


def _num(tok: str) -> int:
    return int(tok) if tok.isdigit() else NUM_WORDS[tok]


def _clauses(text: str) -> list[tuple[int, int]]:
    """문장을 절 단위로 나눈 (시작, 끝) 목록."""
    bounds = [0]
    for m in re.finditer(r"[.,!?\n;]|(?<=[고며])\s", text):
        bounds.append(m.end())
    bounds.append(len(text))
    out = []
    for a, b in zip(bounds, bounds[1:]):
        if text[a:b].strip():
            out.append((a, b))
    return out


def _clause_at(text: str, pos: int) -> str:
    for a, b in _clauses(text):
        if a <= pos < b:
            return text[a:b].strip(" ,.!?\n")
    return text.strip()


def _priority(clause: str) -> str:
    if re.search(MUST, clause):
        return "필수"
    return "선호"


def _shelter_mentions(text: str) -> list[tuple[int, int]]:
    """(값, 위치) 목록"""
    found: dict[int, tuple[int, int]] = {}
    pats = [
        SHELTER_KW + r"[^.,!?\d]{0,10}?" + NUM + UNIT,
        NUM + UNIT + r"\s*(의\s*)?[^.,!?\d]{0,6}?" + SHELTER_KW,
        # "쉼터는 하나인데", "하나면", "둘이고" 처럼 숫자 말 뒤에 어미·조사가 붙는 경우까지. "둘러", "하나같이"는 제외
        SHELTER_KW + r"\s*(를|을|은|는|도|가|이)?\s*(하나|둘|셋|넷)" + NUM_TAIL,
    ]
    for p in pats:
        for m in re.finditer(p, text):
            groups = [g for g in m.groups() if g]
            tok = next((g for g in groups if g in NUM_WORDS or g.isdigit()), None)
            if tok is None:
                continue
            found.setdefault(m.start(), (_num(tok), m.start()))
    return list(found.values())


def extract_with_rules(text: str, previous: Optional[dict]) -> Requirements:
    prev = Requirements.model_validate(previous) if previous else None
    shelters = prev.shelters.model_copy() if prev else Extracted(value=None, priority="미정", evidence="")
    planting = prev.planting_m2.model_copy() if prev else Extracted(value=None, priority="미정", evidence="")
    others = list(prev.other_requests) if prev else []
    question: Optional[str] = None

    # 쉼터 수
    mentions = _shelter_mentions(text)
    values = sorted({v for v, _ in mentions})
    if len(values) == 1:
        v, pos = mentions[0]
        clause = _clause_at(text, pos)
        shelters = Extracted(value=v, priority=_priority(clause), evidence=clause)
    elif len(values) > 1:
        clause = _clause_at(text, mentions[0][1])
        shelters = Extracted(value=None, priority="미정", evidence=clause)
        question = f"쉼터 수가 의견마다 달라요 ({', '.join(f'{v}곳' for v in values)}). 어느 쪽으로 계산할까요?"
    elif re.search(VAGUE_SHELTER, text) and shelters.value is None:
        m = re.search(VAGUE_SHELTER, text)
        shelters = Extracted(value=None, priority="미정", evidence=_clause_at(text, m.start()))

    # 식재 면적
    areas = [(int(float(m.group(1))), m.start()) for m in re.finditer(AREA, text)]
    area_vals = sorted({a for a, _ in areas})
    if len(area_vals) == 1:
        v, pos = areas[0]
        clause = _clause_at(text, pos)
        planting = Extracted(value=v, priority=_priority(clause), evidence=clause)
    elif len(area_vals) > 1:
        planting = Extracted(value=None, priority="미정", evidence=_clause_at(text, areas[0][1]))
        question = question or f"식재 면적이 의견마다 달라요 ({', '.join(f'{v}㎡' for v in area_vals)}). 어느 쪽으로 계산할까요?"
    else:
        mp = re.search(PYEONG, text)
        if mp:
            planting = Extracted(value=None, priority="미정", evidence=_clause_at(text, mp.start()))
            question = question or f"{mp.group(1)}평은 약 {round(float(mp.group(1)) * 3.3058)}㎡예요. 식재 기준을 몇 ㎡로 잡을까요?"
        else:
            mv = re.search(VAGUE_GREEN, text)
            if mv and planting.value is None:
                planting = Extracted(value=None, priority="미정", evidence=_clause_at(text, mv.start()))

    # 그 밖의 요청
    seen = {(o.text, o.category) for o in others}
    for pat, cat in OTHER_RULES:
        for m in re.finditer(pat, text):
            clause = _clause_at(text, m.start())
            if re.fullmatch(r"[^가-힣]*", clause) or (clause, cat) in seen:
                continue
            # 쉼터 수·식재 면적만 말한 절은 제외
            if clause in (shelters.evidence, planting.evidence) and cat in ("그늘",):
                continue
            others.append(OtherRequest(text=clause, category=cat))
            seen.add((clause, cat))
            break

    return Requirements(shelters=shelters, planting_m2=planting, other_requests=others, question=question)


# ---------------------------------------------------------------- 부지 크기 확인

SITE_W, SITE_H = 16, 12
LENGTH = r"(\d+(?:\.\d+)?)\s*(m|미터|M)(?![²2])"
LINEAR_KW = r"(주로|산책로|트랙|코스|직선|달리|조깅|러닝|길이)"


def site_notices(text: str) -> list[str]:
    """부지에 들어갈 수 없는 길이 요청을 찾아 안내 문구로 돌려준다. 해석 방식(Claude·규칙)과 관계없이 실행."""
    out = []
    diag = (SITE_W ** 2 + SITE_H ** 2) ** 0.5
    for m in re.finditer(LENGTH, text):
        v = float(m.group(1))
        clause = _clause_at(text, m.start())
        if v > diag and re.search(LINEAR_KW, clause):
            out.append(f"{m.group(1)}m 직선은 이 부지(가로 {SITE_W}m, 대각선 약 {diag:.0f}m)에 들어가지 않음. "
                       "기존 산책로를 유지하고 쉼터·식재 조건으로 계산함.")
    if re.search(SHELTER_SIZE, text):
        out.append("쉼터 크기는 3m×3m(벤치 2개) 한 가지로 계산함. 더 큰 쉼터 요청은 시공 전 검토 항목으로 넘김.")
    return out


# ---------------------------------------------------------------- 검증과 공통 처리

LIMITS = {"shelters": (0, 30), "planting_m2": (0, 10_000)}


def _clean(req: Requirements, text: str, previous: Optional[dict]) -> Requirements:
    """수치 범위·근거 문구 검증. 원문에 없는 근거는 지우고, 범위 밖 수치는 비운다."""
    prev = previous or {}
    corpus = " ".join(
        [text]
        + [prev.get(k, {}).get("evidence", "") for k in ("shelters", "planting_m2")]
        + [o.get("text", "") for o in prev.get("other_requests", [])]
    )
    for name in ("shelters", "planting_m2"):
        e: Extracted = getattr(req, name)
        lo, hi = LIMITS[name]
        if e.value is not None and not (lo <= e.value <= hi):
            setattr(req, name, Extracted(value=None, priority="미정", evidence=e.evidence))
            e = getattr(req, name)
        if e.evidence and e.evidence not in corpus:
            e.evidence = ""
        if e.value is None:
            e.priority = "미정"
        elif e.priority == "미정":
            e.priority = "선호"
    req.other_requests = [o for o in req.other_requests if o.text and o.text in corpus]
    return req


def follow_up(req: Requirements) -> Optional[dict]:
    """빈 값이 있으면 확인 질문 하나와 빠른 답 버튼을 만든다."""
    if req.shelters.value is None:
        return {
            "field": "shelters",
            "text": req.question if req.question and "쉼터" in req.question else "그늘 쉼터는 최소 몇 곳이 필요할까요?",
            "options": [{"label": "1곳", "value": 1}, {"label": "2곳", "value": 2}, {"label": "필요 없어요", "value": 0}],
        }
    if req.planting_m2.value is None:
        return {
            "field": "planting_m2",
            "text": req.question if req.question and ("식재" in req.question or "㎡" in req.question)
            else "식재 면적의 최소 기준이 있나요? 없으면 쉼터를 놓고 남는 자리에 최대로 배치해요.",
            "options": [{"label": "120㎡ 이상", "value": 120}, {"label": "136㎡ 이상", "value": 136},
                        {"label": "최대한 넓게", "value": None}],
        }
    return None


def interpret(text: str, previous: Optional[dict] = None, use_llm: bool = True) -> dict:
    global _llm_disabled_reason
    source, note = "rules", ""
    req: Optional[Requirements] = None
    if use_llm and _llm_disabled_reason is None:
        try:
            req = extract_with_claude(text, previous)
            source = "claude"
        except Exception as exc:  # 자격 증명 없음, 네트워크, 검증 실패 → 체험 모드
            name = type(exc).__name__
            if name in ("AuthenticationError", "PermissionDeniedError") or "api_key" in str(exc).lower() \
                    or "auth" in str(exc).lower():
                _llm_disabled_reason = "Claude 키 없음, 규칙 해석 사용"
            note = f"Claude 호출 실패({name}), 규칙 해석 사용"
    if req is None:
        req = extract_with_rules(text, previous)
        note = note or (_llm_disabled_reason or "규칙 해석")
    req = _clean(req, text, previous)
    return {"requirements": req.model_dump(), "source": source, "note": note, "follow_up": follow_up(req),
            "notices": site_notices(text)}
