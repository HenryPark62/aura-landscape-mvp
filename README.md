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
.venv\Scripts\python -m pytest -q       # 40개 테스트
```

- 발표용 바로가기: `http://127.0.0.1:8000/#demo` (예시 문장 → 비교 화면 자동 진행), `#demo-review` (검토 화면까지)
- 시연 영상용 자동 진행: 주소 끝에 `#tour` (요청 → 비교 → 주민 선호 → 쉼터 이동 → 시공 전 검토, 약 57초, 자막·커서 표시)
- 같은 와이파이의 휴대폰으로 보기: `set HOST=0.0.0.0` 후 실행, `http://<PC IP>:8000`

## 휴대폰에 설치 · 3D 보기

- 웹앱(PWA): 휴대폰 브라우저에서 주소를 연 뒤 '홈 화면에 추가'(iPhone Safari 공유 메뉴, Android Chrome 메뉴). 주소창 없이 앱처럼 열림
- 한 번 연 뒤에는 오프라인에서도 화면이 열림 (`static/sw.js`가 앱 파일을 캐시, 사이트 맨 위 `/sw.js`로 배포)
- 3D 보기: 안 카드·수정 패널·검토 요약의 '3D' 버튼. 시점은 비스듬히 / 위에서 / 눈높이(남측 출입구 1.6m)
  - 치수: 쉼터 3m×3m·높이 2.6m, 벤치 1.8m, 식재 구역 2m×2m, 교목 H4.0×R15(식재 시점). 단순화한 모형
  - Three.js r170을 jsDelivr에서 불러옴 (`static/view3d.js`, 첫 3D 열 때만 내려받음)

## 웹 체험판 (GitHub Pages)

**https://henrypark62.github.io/aura-landscape-mvp/** (발표용: 주소 끝에 `#demo`)

- 서버 없이 브라우저 안에서 계산. 대기 시간 없음
- 쉼터 수별 최적 배치는 Python 엔진으로 미리 계산(`tools/build_static.py` → `static/engine-data.json`), 조건 비교·쉼터 이동·규칙 해석·점검표는 `static/local.js`
- Claude 해석은 없음(키를 브라우저에 둘 수 없음). 규칙 해석만 사용
- `main`에 push하면 `.github/workflows/pages.yml`이 데이터를 다시 만들고 자동 배포
- Python과 같은 결과인지 `tests/test_static_parity.py`로 확인 (문장 해석, 조건 224가지, 쉼터 이동, 점검표)

## 시연 영상 녹화

`#tour`를 headless Chrome으로 재생해 1080p MP4로 만듦. Chrome, Node 22 이상 필요.

```bat
.venv\Scripts\python -m pip install imageio-ffmpeg
.venv\Scripts\python -m http.server 8010 --directory <Pages와 같은 구조의 _site>
node tools\record_tour.mjs http://127.0.0.1:8010/ frames 1440 810 1.3334
<ffmpeg> -f concat -safe 0 -i frames\list.txt -vf "fps=30,scale=1920:1080,format=yuv420p" -c:v libx264 -crf 20 tour.mp4
```

- 배포된 주소를 그대로 녹화해도 됨: `node tools\record_tour.mjs https://henrypark62.github.io/aura-landscape-mvp/ frames 1440 810 1.3334`
- 라이트 모드로 녹화. 다크 모드는 `set SCHEME=dark`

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
| `static/local.js`, `tools/build_static.py` | GitHub Pages용 브라우저 계산과 미리 계산한 배치 데이터 |
| `.github/workflows/pages.yml` | GitHub Pages 자동 배포 |
| `tests/test_mvp.py` | 문서 수치 재현 + 한국어 입력 12건 + 설문 서술형 응답 유형 8건 |
| `tests/test_static_parity.py` | 브라우저 계산과 Python 엔진 결과 일치 확인 (node 필요) |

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

1. **요청 듣기**: 대화창 + "정리된 조건" 패널. 원문 근거, AI 해석/직접 수정 구분, 필수·선호 전환, 빈 값은 확인 질문 + 빠른 답 버튼
   - 설문 서술형 응답 유형 처리: 부지보다 긴 직선 주로(R040)는 불가 안내 후 대체 조건 질문, 반려견·야간 조명·고령자·겨울철 유지관리(R125~R131)는 시공 전 검토 항목으로 이관
   - 해석 출처와 사용자 확인 시점을 확인 이력으로 기록
2. **배치 비교**: 같은 축척 도면 2장, 쉼터·벤치·식재·산책로 침범 수치, 목표 대비 차이, 쉼터 수별 최대 식재 그래프. 필수 조건을 바꾸는 안은 동의 창을 거쳐야 고를 수 있음. 고른 안은 쉼터를 눌러 1m씩 옮기고 미리보기 후 적용
   - **주민 선호 집계**: A안/B안/추가 정보 필요/둘 다 비선호 + 한 줄 의견. 같은 A·B 도면이면 사전 설문 136명 결과(A 75 · B 24 · 추가 정보 32 · 비선호 5)를 옆에 표시. 법정 의결 아님
3. **시공 전 검토**: 항목별 필요 자료·담당·자료 상태. 역할(입주민/관리사무소/설계·시공)에 따라 열람·상태 변경·판단 기록 권한 구분. 선호안 선택과 시공 승인 따로 기록
   - **납품 보고서(MD)**: 요구 수집·AI 분석 / 정량 배치 비교 / 주민 의견 수렴 / 시공 전 점검 / 제외 범위. JSON·인쇄 지원

![시공 전 검토 화면](docs/review.png)

## 사업화 전략과 연결

`AURA_사업화전략_비즈니스모델_136건` 기준. 유료 상품 = 단지 내 개선 구역 1곳의 조경 의사결정 지원 패키지. 입주민은 무료 참여, 발주 고객(관리주체·입주자대표회의, 조합·건설사)이 산출물 비용 지불.

| 유료 상품 범위 | MVP 화면 | 산출물 |
|---|---|---|
| 요구 수집 및 AI 분석 | 1. 요청 듣기 | 원문, 조건표(근거·출처), 사용자 확인 이력 |
| 정량 배치 비교 | 2. 배치 비교 | 같은 축척 대안 2개와 수치표 |
| 주민 의견 수렴 | 2. 주민 선호 집계 | 선호도 집계, 한 줄 의견 |
| 시공 전 점검 | 3. 시공 전 검토 | 5개 점검 항목, 담당자, 자료 상태, 보고서 |
| 제외 범위 | 보고서 마지막 절 | 실측·정식 설계도·구조 검토·공사·승인·복잡한 3D |

실증 지표 중 "입력 제약 검증 테스트 케이스 일치율 100%"는 `pytest`로 확인함. "AI 요구 추출 90% 이상"은 수작업 정답표가 생기면 같은 방식으로 측정 가능.

## 시연 범위 밖 (후속)

실제 단지 도면 입력, 3D 눈높이 보기, 입주 직후·5년·10년 생장 비교, 계정 간 공동 편집, 생성 이미지
