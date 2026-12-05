"""시공 전 점검표. 자료 상태와 전문 검토 결과는 따로 기록한다.

자료 상태: 현장 확인 필요 / 자료 요청 중 / 자료 확보·검토 예정
(자료 확보가 곧 검토 완료는 아님. 담당자 판단은 별도 필드)
"""
from __future__ import annotations

STATUSES = ["현장 확인 필요", "자료 요청 중", "자료 확보·검토 예정"]

BASE_ITEMS = [
    {"id": "walk", "title": "보행과 출입", "docs": "현황 평면도 · 현장 실측",
     "check": "유효폭, 경사, 단차 확인", "owner": "관리사무소 · 조경 설계 담당"},
    {"id": "drain", "title": "배수와 관수", "docs": "표고 · 배수 · 급수 도면",
     "check": "물 고임과 급수 여건 확인", "owner": "토목 · 조경 담당"},
    {"id": "soil", "title": "식재 기반", "docs": "식재 단면도 · 수종표",
     "check": "지반, 토심, 일조와 수종 확인", "owner": "조경 담당"},
    {"id": "structure", "title": "지하 구조와 쉼터 기초", "docs": "준공 구조 · 설비도 · 기초 상세도",
     "check": "매설관, 추가 하중, 방수층 영향 확인", "owner": "구조 · 설비 · 조경 담당"},
    {"id": "common", "title": "공용부 변경", "docs": "승인 도면 · 공사 범위",
     "check": "변경 절차의 확인 필요 사항 정리", "owner": "관리주체 · 관련 담당 기관"},
]

EXTRA_BY_CATEGORY = {
    "그늘": ("식재 기반", "그늘 요청: 수종·식재 위치와 일조 검토"),
    "수목·경관": ("식재 기반", "수종·경관 요청: 수종표와 입주 직후 규격 확인"),
    "조명·안전": (None, "조명·안전 요청: 전기 설비 도면과 조도 기준 확인 (조명 담당)"),
    "배수·관리": ("배수와 관수", "배수·관리 요청: 물 고임 위치와 관리 주기 확인"),
    "놀이·운동": ("공용부 변경", "놀이·운동 시설 요청: 안전 기준과 공용부 변경 절차 확인"),
    "유지관리": (None, "유지관리 요청: 계절별 관리 항목·주기와 관리 주체 확인 (관리사무소)"),
    "연령·접근성": ("보행과 출입", "고령자·어린이 이용 요청: 단차, 손잡이, 쉼터 접근 동선 확인"),
    "높낮이·지형": (None, "높낮이 요청: 2D 배치 계산 범위 밖. 성토 하중·방수층을 구조·토목 담당이 검토"),
    "보행": ("보행과 출입", "보행 요청: 휠체어·유모차 통행 폭과 단차 확인"),
    "반려동물": ("공용부 변경", "반려동물 요청: 공용부 이용 규약 확인"),
    "기타": (None, "기타 요청: 담당 지정 필요"),
}


def build_items(other_requests: list[dict]) -> list[dict]:
    items = [{**it, "status": STATUSES[0], "notes": [], "judgement": ""} for it in BASE_ITEMS]
    extra = []
    for o in other_requests:
        target, note = EXTRA_BY_CATEGORY.get(o.get("category", "기타"), EXTRA_BY_CATEGORY["기타"])
        line = f"{note} — 원문: “{o.get('text', '')}”"
        hit = next((it for it in items if it["title"] == target), None)
        if hit:
            hit["notes"].append(line)
        else:
            extra.append({
                "id": f"extra{len(extra) + 1}",
                "title": note.split(":")[0],
                "docs": "요청 원문 · 관련 도면",
                "check": note.split(":", 1)[1].strip() if ":" in note else note,
                "owner": "담당 지정 필요",
                "status": STATUSES[0],
                "notes": [f"원문: “{o.get('text', '')}”"],
                "judgement": "",
            })
    return items + extra
