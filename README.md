# 같은공간 MVP (AURA · SVC Seoul AI 해커톤 과제 2)

입주민 말 → 설계 조건 → 계산으로 검증한 대안 비교 → 시공 전 검토까지 이어지는 웹앱.
PC·모바일 반응형. 화면 흐름은 관광 해커톤 우수상 '모시고' 웹앱(단계 헤더, 대화 + 조건 패널) 구성을 따름.

![배치 비교 화면](docs/compare.png)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/HenryPark62/aura-landscape-mvp)

## 실행

```bash
cd mvp
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python server.py          # http://127.0.0.1:8000
.venv\Scripts\python -m pytest -q       # 26개 테스트
```

- 발표용 바로가기: `http://127.0.0.1:8000/#demo` (예시 문장 → 비교 화면 자동 진행), `#demo-review` (검토 화면까지)
- 같은 와이파이의 휴대폰으로 보기: `set HOST=0.0.0.0` 후 실행, `http://<PC IP>:8000`

## 웹 배포 (Render 무료 플랜)

1. 위 **Deploy to Render** 버튼 → GitHub 계정으로 Render 로그인
2. `render.yaml` 설정이 자동으로 채워짐. `ANTHROPIC_API_KEY` 칸에 키 입력 (비워 두면 체험 모드)
3. Apply → 2~3분 뒤 `https://aura-same-space.onrender.com` 형태의 주소 발급

- 무료 플랜은 15분 동안 접속이 없으면 잠듦. 첫 접속 때 30~50초 대기 → 발표 직전에 한 번 열어 둘 것
- 공개 주소라 Claude 호출 상한을 둠: IP당 시간당 20회, 하루 전체 300회. 넘으면 규칙 해석으로 처리. 환경변수 `AURA_LLM_PER_IP_HOUR`, `AURA_LLM_PER_DAY`로 조정
- `main` 브랜치에 push하면 자동 재배포

### Claude 연결

자격 증명이 없으면 **체험 모드(규칙 해석)** 로 동작하고 화면 오른쪽 위에 표시됨. 배치 계산·비교·검토는 모드와 무관하게 같음.

```bash
ant auth login            # 또는 set ANTHROPIC_API_KEY=...
set AURA_MODEL=claude-opus-5-5   # 기본값. 바꿀 때만 설정
```

- `client.beta.messages.parse` + Pydantic 응답 모델, effort `low`, 서버 측 거절 대비 `fallbacks="default"`
- 호출 실패·검증 실패 시 같은 형식을 규칙 해석으로 채움

## 구조

| 파일 | 역할 |
|---|---|
| `aura/layout.py` | 배치 엔진. 쉼터 후보(산책로 옆 20곳) 전수 조합 + 식재 2m×2m 최대 배치(행 단위 DP) |
| `aura/compare.py` | 조건 비교. 충돌 시 조정안 2개, 필수 조건 변경은 동의 필요 표시 |
| `aura/edit.py` | 쉼터 1곳 이동. 나머지 유지, 겹친 식재만 재배치, 산책로 침범 시 거절 |
| `aura/requirements.py` | 문장 → 조건 (Claude / 규칙 해석), 근거 문구 원문 대조, 확인 질문 |
| `aura/review.py` | 시공 전 점검 5항목 + 그 밖의 요청을 검토 항목으로 연결 |
| `data/site.json` | 16m × 12m 가상 부지, 폭 2m 중앙 산책로, 출입구 2곳 |
| `static/` | 화면 (HTML/CSS/JS, 빌드 없음, 서체 Pretendard) |
| `render.yaml` | Render 배포 설정 |
| `tests/test_mvp.py` | 문서 수치 재현 + 한국어 입력 12건 |

## 계산 결과 (문서 수치 재현)

| 쉼터 | 0곳 | 1곳 | 2곳 | 3곳 | 4곳 | … | 8곳 (최대) |
|---|---|---|---|---|---|---|---|
| 최대 식재 | 144㎡ | 136㎡ | 132㎡ | 124㎡ | 120㎡ | … | 96㎡ |

- 쉼터 후보 20곳, 2곳 조합 156개 (개발 계획 그림 2와 일치)
- 쉼터 2곳 + 식재 136㎡ → A안 쉼터 2곳·132㎡(−4㎡) / B안 쉼터 1곳·136㎡(−1곳)
- 식재 148㎡ → 쉼터를 모두 빼도 144㎡, 4㎡ 부족
- 쉼터 20곳 → 8곳까지만 들어감
- 쉼터 2곳 안에서 S02를 아래로 1m → 바뀐 칸 8개, 식재 −4㎡ (개발 계획 6쪽 예시와 같은 값)

## 화면 흐름

1. **요청 듣기**: 대화창 + "받아 적은 조건" 패널. 원문 근거, AI 해석/직접 수정 구분, 필수·선호 전환, 빈 값은 확인 질문 + 빠른 답 버튼
2. **배치 비교**: 같은 축척 도면 2장, 쉼터·벤치·식재·산책로 침범 수치, 목표 대비 차이, 쉼터 수별 최대 식재 그래프. 필수 조건을 바꾸는 안은 동의 창을 거쳐야 고를 수 있음. 고른 안은 쉼터를 눌러 1m씩 옮기고 미리보기 후 적용
3. **시공 전 검토**: 항목별 필요 자료·담당·자료 상태. 역할(입주민/관리사무소/설계·시공)에 따라 열람·상태 변경·판단 기록 권한 구분. 선호안 선택과 시공 승인 따로 기록. 요약 내려받기(MD/JSON)·인쇄

![시공 전 검토 화면](docs/review.png)

## 시연 범위 밖 (후속)

실제 단지 도면 입력, 3D 눈높이 보기, 입주 직후·5년·10년 생장 비교, 계정 간 공동 편집, 생성 이미지
