<div align="center">

<img src="static/icons/icon-192.png" width="72" alt="같은공간 아이콘">

# 같은공간

**아파트 주민이 말로 적은 조경 요청 → 설계 조건 → 계산으로 검증한 배치안 비교 → 시공 전 검토**

SVC Seoul AI 해커톤 × 현대건설 · 과제 2 · 팀 AURA

[**웹 체험판 열기**](https://henrypark62.github.io/aura-landscape-mvp/) &nbsp;·&nbsp;
[서버판 (Claude 연결)](https://aura-same-space.onrender.com) &nbsp;·&nbsp;
[로드맵](https://github.com/HenryPark62/aura-landscape-mvp/issues/14) &nbsp;·&nbsp;
[이슈](https://github.com/HenryPark62/aura-landscape-mvp/issues)

[![테스트](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/test.yml/badge.svg)](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/test.yml)
[![GitHub Pages](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/pages.yml/badge.svg)](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/pages.yml)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-r170-000000?logo=threedotjs&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-설치·오프라인-5A0FC8?logo=pwa&logoColor=white)

</div>

<table>
<tr>
<td align="center" width="25%"><img src="docs/screens/m-listen.png" width="200" alt="휴대폰 요청 화면"><br><sub>① 말로 요청</sub></td>
<td align="center" width="25%"><img src="docs/screens/m-table.png" width="200" alt="휴대폰 수치표"><br><sub>② 두 안 비교</sub></td>
<td align="center" width="25%"><img src="docs/screens/m-vote.png" width="200" alt="휴대폰 투표 화면"><br><sub>③ 주민 투표</sub></td>
<td align="center" width="25%"><img src="docs/screens/m-build.png" width="200" alt="휴대폰 직접 배치 화면"><br><sub>④ 3D에서 직접 배치</sub></td>
</tr>
</table>

<p align="center"><b>휴대폰 웹앱으로 설계함.</b> 주소를 열고 홈 화면에 추가하면 앱처럼 열림 (PC 화면도 지원)</p>

<details>
<summary>PC 화면</summary>

![PC 배치 비교 화면](docs/screens/02-compare.png)

</details>

## 목차

- [바로 열기](#바로-열기)
- [화면별 기능](#화면별-기능)
- [동작 방식](#동작-방식)
- [계산 결과](#계산-결과)
- [팀 AURA](#팀-aura)
- [로드맵과 이슈](#로드맵과-이슈)
- [개발 환경](#개발-환경)
- [사업화 전략과 연결](#사업화-전략과-연결)

## 바로 열기

| 주소 | 용도 |
|---|---|
| [henrypark62.github.io/aura-landscape-mvp](https://henrypark62.github.io/aura-landscape-mvp/) | 웹 체험판. 브라우저 안에서 계산, 대기 없음 |
| […/#demo](https://henrypark62.github.io/aura-landscape-mvp/#demo) | 발표용. 예시 문장부터 비교 화면까지 자동 진행 |
| […/#tour](https://henrypark62.github.io/aura-landscape-mvp/#tour) | 시연 영상용. 요청부터 시공 승인까지 자막과 함께 자동 진행 (약 57초, 시연용 투표 3건 전송) |
| [aura-same-space.onrender.com](https://aura-same-space.onrender.com) | 서버판. 키를 넣으면 Claude가 문장을 정리함. 15분 이상 접속이 없으면 첫 접속에 30~50초 대기 |

**휴대폰에 설치**
- iPhone: Safari로 주소 열기 → 공유 → 홈 화면에 추가
- Android: Chrome으로 주소 열기 → 메뉴 → 홈 화면에 추가
- 주소창 없이 앱처럼 열리고, 한 번 연 뒤에는 오프라인에서도 열림

## 화면별 기능

### 1. 요청 듣기

<table>
<tr>
<td align="center" width="33%"><img src="docs/screens/m-start.png" width="240" alt="첫 화면"><br><sub>첫 화면 · 예시 문장</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-listen.png" width="240" alt="요청 정리"><br><sub>요청 → 조건 정리</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-conditions.png" width="240" alt="정리된 조건"><br><sub>필수·선호 직접 수정</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

![요청 듣기](docs/screens/01-listen.png)

</details>

- 평소 말로 적은 요청을 **쉼터 수**와 **식재 면적**으로 정리
- 조건마다 **필수 / 선호** 구분과 원문 근거 문구 표시
- 값이 비었거나 의견이 엇갈리면 되묻고, 빠른 답 버튼 제공
- 오른쪽 조건 칸에서 값, 필수·선호를 직접 수정 가능
- 조명, 배수, 반려동물, 유지관리처럼 배치 계산 밖의 요청은 시공 전 검토 항목으로 넘김
- 부지보다 긴 요청(예: 50m 직선 주로)은 들어가지 않는다고 안내한 뒤 대체 조건을 물음
- 예시 문장 카드: 기본 예시 + 설문에서 많이 나온 요청
- 첫 화면에 대상지 정보(16m × 12m, 산책로·출입구 고정, 쉼터 후보 20곳)와 빈 부지 도면

### 2. 배치 비교

<table>
<tr>
<td align="center" width="33%"><img src="docs/screens/m-compare.png" width="240" alt="비교 첫 화면"><br><sub>충족 불가 안내 · 쉬운 설명</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-table.png" width="240" alt="수치표"><br><sub>요청 / A안 / B안 수치표</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-plan.png" width="240" alt="배치 도면"><br><sub>축척 막대·방위표가 있는 도면</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

![배치 비교](docs/screens/02-compare.png)

</details>

- 조건을 동시에 만족할 수 없으면 제목에 그 결과를 바로 적음. 예: "쉼터 2곳과 식재 136㎡는 동시 충족 불가"
- **요청 / A안 / B안 수치표**: 그늘 쉼터, 식재 면적, 벤치, 교목, 산책로 침범, 필수 조건. 요청보다 모자란 값은 빨간색 (A안 식재 132㎡, B안 쉼터 1곳)
- 휴대폰에서도 표에 두 안이 나란히 있어 도면 전환 없이 수치 비교
- 같은 축척 도면 2장(A안·B안). 도면마다 축척 막대(0·2·4m)와 방위표
- **쉬운 설명**: 제목 아래 한 줄과 안마다 한 줄로 두 안의 차이를 풀어 씀. 엔진 계산값에 없는 숫자는 쓰지 않음
- 필수 조건을 바꾸는 안은 동의 창을 거쳐야 선택 가능
- **쉼터를 산책로 양쪽에 나누기**: 식재를 최대로 하면 쉼터 2곳이 산책로 한쪽에 모임. 체크하면 양쪽에 1곳 이상씩 나눠 다시 계산하고 식재 차이를 표시 (132㎡ → 128㎡, −4㎡)
- "계산 근거 보기"를 펼치면 쉼터 수별 최대 식재 그래프

**주민 선호 집계 · 휴대폰 투표**

<table>
<tr>
<td align="center" width="50%"><img src="docs/screens/m-vote.png" width="260" alt="휴대폰 투표 화면"><br><sub>QR로 연 투표 화면</sub></td>
<td align="center" width="50%"><img src="docs/screens/m-votes.png" width="260" alt="집계와 의견 정리"><br><sub>집계 · 사전 설문 비교 · 의견 정리</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

![투표방 QR과 집계](docs/screens/03-votes.png)

</details>

- **휴대폰 투표 열기** → 투표방(6자리)과 QR 표시. 주민이 각자 휴대폰으로 찍으면 투표 화면이 열림
- 휴대폰 투표 화면: A·B 도면과 수치, 4개 선택지, 한 줄 의견. 한 기기에 한 표, 다시 누르면 바뀜
- **도면 위 위치 의견**: 휴대폰에서 도면을 누르면 위치가 표시되고 투표와 함께 전송. 비교 화면 도면에 번호로 표시하고, 보고서에 위치(예: "S01 쉼터", "남측 출입구 근처")와 좌표를 표로 남김
- **투표 마감**: 투표방을 연 기기에서만 마감 가능. 마감 뒤에는 투표를 받지 않고 최종 결과와 시작·마감 시각을 보고서에 기록
- 비교 화면 집계는 6초마다 갱신
- 투표방을 열지 않으면 이 기기에서 바로 집계 (회의 자리 대리 입력용)
- A안 / B안 / 추가 정보 필요 / 둘 다 비선호 + 한 줄 의견
- 같은 A·B 도면이면 사전 설문 136명 결과를 옆에 표시 (A 75 · B 24 · 추가 정보 32 · 비선호 5)
- 법정 의결이 아님을 함께 표시
- **의견 정리**: 한 줄 의견을 주제별(그늘·쉼터, 나무·화단, 조명·안전 등)로 묶어 의견 수, 위치 번호, 대표 의견 표시. 투표방은 마감 뒤에 정리

**선택한 안 수정**

<table>
<tr>
<td align="center" width="100%"><img src="docs/screens/m-edit.png" width="260" alt="쉼터 이동"><br><sub>S02 1m 이동 미리보기</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

![쉼터 이동](docs/screens/04-edit.png)

</details>

- 쉼터를 눌러 화살표로 1m씩 이동
- 바뀌는 칸(빨간 테두리)과 식재 변화를 먼저 보여 준 뒤 적용
- 나머지 쉼터와 산책로는 그대로 두고, 겹친 식재 구역만 다시 배치
- 산책로를 침범하는 이동은 거절
- 적용할 때마다 v1 → v2로 버전 기록

### 직접 배치 (C안)

<table>
<tr>
<td align="center" width="33%"><img src="docs/screens/m-build.png" width="240" alt="직접 배치 화면"><br><sub>3D 부지에 쉼터·식재 놓기</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-build-warn.png" width="240" alt="규칙 위반 안내"><br><sub>놓을 수 없는 자리는 이유 표시</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-build-table.png" width="240" alt="C안 수치표"><br><sub>C안으로 비교에 추가</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

![직접 배치](docs/screens/08-build.png)

</details>

- 비교 화면의 **직접 배치** → 3D 부지에서 A안 배치로 시작 (A안·B안 불러오기, 비우기 가능)
- 도구: 쉼터 3×3 / 식재 2×2 / 빼기. 휴대폰은 칸을 누르면 놓임, PC는 마우스를 올리면 놓일 자리가 초록·빨강으로 미리 보임
- 위쪽 수치 막대가 놓을 때마다 바로 바뀜: 쉼터, 식재 면적, 벤치, 교목, 요청 대비 부족분, 같은 쉼터 수에서 엔진이 찾은 최대 식재와의 차이
- 규칙은 배치 엔진과 같음: 산책로·출입구·부지 밖·겹침 금지, 쉼터는 산책로에 붙어야 함
- **이 배치로 정하기** → 서버 엔진이 다시 검사한 뒤 C안으로 수치표와 안 카드에 추가. 이후 쉼터 이동, 시공 전 검토, 보고서는 A·B안과 같은 흐름
- 필수 조건이 줄어드는 배치는 기존처럼 변경 동의를 거쳐야 선택 가능
- 직접 배치 화면에서는 칸이 가리지 않도록 나무를 낮게 그리고 1m 격자를 표시

### 3D 보기

<table>
<tr>
<td align="center" width="50%"><img src="docs/screens/m-3d.png" width="260" alt="3D 비스듬히"><br><sub>비스듬히</sub></td>
<td align="center" width="50%"><img src="docs/screens/m-3d-eye.png" width="260" alt="3D 눈높이"><br><sub>눈높이 1.6m</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

| 비스듬히 | 눈높이 |
|---|---|
| ![3D 비스듬히](docs/screens/05-3d.png) | ![3D 눈높이](docs/screens/06-3d-eye.png) |

</details>

- 안 카드, 수정 패널, 검토 요약의 "3D" 버튼
- 계산된 배치를 실제 치수로 세운 모형
  - 쉼터 3m × 3m · 높이 2.6m 퍼걸러, 벤치 1.8m
  - 식재 구역 2m × 2m, 나무 높이 4m (식재 시점)
- 시점: 비스듬히 / 위에서 / 눈높이 (남측 출입구, 사람 눈높이 1.6m)
- 한 손가락 회전, 두 손가락 확대. 휴대폰에서는 전체 화면
- 수정 중인 안은 옮긴 위치와 바뀐 칸까지 반영
- 단순화한 모형이라 수관 폭과 생장 후 모습은 반영하지 않음 ([#5](https://github.com/HenryPark62/aura-landscape-mvp/issues/5), [#13](https://github.com/HenryPark62/aura-landscape-mvp/issues/13))

### 3. 시공 전 검토

<table>
<tr>
<td align="center" width="33%"><img src="docs/screens/m-review.png" width="240" alt="점검표"><br><sub>점검 5항목 · 담당자 판단</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-summary.png" width="240" alt="검토 요약"><br><sub>검토 요약 · 3D</sub></td>
<td align="center" width="33%"><img src="docs/screens/m-digest.png" width="240" alt="의견 정리와 수량"><br><sub>주민 의견 정리 · 수량 요약</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

![시공 전 검토](docs/screens/07-review.png)

</details>

- 점검 5항목: 보행과 출입, 배수와 관수, 식재 기반, 지하 구조와 쉼터 기초, 공용부 변경
- 1단계에서 넘어온 요청(조명, 반려동물 등)은 항목으로 추가
- 항목마다 필요 자료, 확인 내용, 담당, 자료 상태, 담당자 판단
- 보는 사람에 따라 권한이 다름

  | 보는 사람 | 열람 | 자료 상태 변경 | 판단 기록 | 시공 승인 |
  |---|:-:|:-:|:-:|:-:|
  | 입주민 | ✓ | | | |
  | 관리사무소 | ✓ | ✓ | | |
  | 설계·시공 | ✓ | ✓ | ✓ | ✓ |

- 선호안 선택과 시공 승인은 따로 기록
- **주민 의견 정리**: 투표 의견 주제별 묶음을 검토 요약과 보고서에 포함
- **수량 요약**: 쉼터·벤치·식재 구역·교목·식재 면적·산책로를 규격과 함께 표로 정리. 단가·공사비는 시공사 견적 범위라 넣지 않음
- 납품 보고서 내려받기 (MD · JSON · 인쇄)
  - ① 요구 수집·분석 ② 정량 배치 비교 ③ 주민 의견 수렴 ④ 시공 전 점검 ⑤ 제외 범위
- 전문 설계, 현장 안전 판정, 법적 시공 승인을 대신하지 않음

## 동작 방식

```mermaid
flowchart LR
  A[주민 문장] --> B{조건 정리}
  B -->|서버판 + 키| C[Claude<br>구조화 출력]
  B -->|그 외| D[규칙 해석]
  C --> E[조건표<br>필수·선호·근거]
  D --> E
  E --> F[사용자 확인·수정]
  F --> G[배치 엔진<br>전수 조합 + 식재 최대 배치]
  G --> H[A·B안 비교]
  H --> I[쉼터 이동 · 3D]
  I --> J[시공 전 검토 · 보고서]
```

- **수치는 배치 엔진만 계산함.** 언어 모델은 문장을 조건표로 옮기는 일만 하고, 결과는 원문 근거와 대조함
- Claude가 맡는 일 3가지 (`aura/requirements.py`, `aura/assist.py`). 키가 없거나 호출이 실패하면 같은 형식의 규칙 결과로 바뀜
  - 요청 정리: 입주민 문장 → 쉼터 수·식재 면적·필수/선호·원문 근거
  - 쉬운 설명: 비교 결과를 입주민용 문장으로. 엔진 결과에 없는 숫자가 나오면 버리고 규칙 문장 사용
  - 의견 정리: 투표 한 줄 의견을 주제별로 묶음. Claude는 묶음만 정하고, 의견 수·대표 의견은 원문에서 셈
- 배치 엔진: 산책로 옆 쉼터 후보 20곳 전수 조합 + 2m × 2m 식재 구역 최대 배치 (행 단위 동적 계획법)
- 웹 체험판은 서버가 없음
  - 쉼터 수별 최적 배치는 미리 계산(`tools/build_static.py` → `static/engine-data.json`)
  - 나머지 계산은 브라우저(`static/local.js`)가 함
  - Python 엔진과 결과가 같은지 테스트로 확인
- 서버판 Claude 호출 상한: IP당 시간 20회, 하루 300회. 넘으면 규칙 해석

- 휴대폰 투표방은 서버에 모아야 해서 웹 체험판도 투표방 API만 서버판을 씀
  - 저장: 서버 파일. Render 무료 서버는 잠들면 파일이 지워짐 → 보존이 필요하면 `AURA_POLL_GIST_ID` + `AURA_GITHUB_TOKEN`(Gist 쓰기 권한)으로 GitHub Gist에 저장

| 구분 | 웹 체험판 (GitHub Pages) | 서버판 (Render) |
|---|---|---|
| 계산 | 브라우저 | Python 서버 |
| 요청 정리·쉬운 설명·의견 정리 | 규칙 | Claude (키 있을 때) / 규칙 |
| 첫 접속 | 바로 열림 | 잠들어 있으면 30~50초 |
| 배포 | `main` push → Actions | `main` push → Render 자동 |

## 계산 결과

개발 계획 문서의 수치를 그대로 재현함 (테스트로 고정).

| 쉼터 | 0곳 | 1곳 | 2곳 | 3곳 | 4곳 | … | 8곳 (최대) |
|---|---|---|---|---|---|---|---|
| 최대 식재 | 144㎡ | 136㎡ | 132㎡ | 124㎡ | 120㎡ | … | 96㎡ |

- 쉼터 후보 20곳, 2곳 조합 156개
- 쉼터 2곳 + 식재 136㎡ → A안 쉼터 2곳·132㎡(−4㎡) / B안 쉼터 1곳·136㎡(−1곳)
- 식재 148㎡ → 쉼터를 모두 빼도 144㎡, 4㎡ 부족
- 쉼터 20곳 → 8곳까지만 들어감
- 쉼터 2곳 안에서 S02를 아래로 1m → 바뀐 칸 8개, 식재 −4㎡

## 팀 AURA

| 팀 | 이름 | 맡은 일 |
|---|---|---|
| 시장·기획 | 마란신 | 전체 일정·팀원 간 소통, 서비스 기획·사업화 방향, 비즈니스 모델 검토, 설문·인터뷰·현장 조사 진행과 자료 취합 |
| 시장·기획 | 최정은 | 시장·사용자 조사, 현장 조사, 조사 결과 정리, PPT 제작·발표 자료 보완 |
| 기술 | 박우진 | MVP 전체 개발, 주요 기능 통합 |
| 기술 | 천재원 | 세부 기능 개발, 테스트 |
| 기술 | 장현준 | 기능 개발 참여, 최종 발표·기술 질의응답 준비 |

## 로드맵과 이슈

전체 일정과 담당은 고정 이슈 **[#14 로드맵](https://github.com/HenryPark62/aura-landscape-mvp/issues/14)**.

| 마일스톤 | 기한 | 박우진 | 천재원 | 장현준 |
|---|---|---|---|---|
| [M1 · 제출](https://github.com/HenryPark62/aura-landscape-mvp/milestone/1) | 12-10 03:00 | [#1](https://github.com/HenryPark62/aura-landscape-mvp/issues/1) v1.0 릴리스<br>[#2](https://github.com/HenryPark62/aura-landscape-mvp/issues/2) 시연 영상 | [#6](https://github.com/HenryPark62/aura-landscape-mvp/issues/6) 실기기 점검<br>[#7](https://github.com/HenryPark62/aura-landscape-mvp/issues/7) 경계 조건 테스트 | [#10](https://github.com/HenryPark62/aura-landscape-mvp/issues/10) 시스템 구조도 |
| [M2 · 본선 발표](https://github.com/HenryPark62/aura-landscape-mvp/milestone/2) | 12-11 | [#3](https://github.com/HenryPark62/aura-landscape-mvp/issues/3) Claude 연결 | [#8](https://github.com/HenryPark62/aura-landscape-mvp/issues/8) 해석 정답표<br>~~[#9](https://github.com/HenryPark62/aura-landscape-mvp/issues/9) 쉼터 분산 옵션~~ 완료 | [#11](https://github.com/HenryPark62/aura-landscape-mvp/issues/11) 기술 질의응답<br>[#12](https://github.com/HenryPark62/aura-landscape-mvp/issues/12) 시연 리허설 |
| [M3 · 해커톤 이후](https://github.com/HenryPark62/aura-landscape-mvp/milestone/3) | – | [#4](https://github.com/HenryPark62/aura-landscape-mvp/issues/4) 실제 도면 입력<br>[#5](https://github.com/HenryPark62/aura-landscape-mvp/issues/5) 생장 비교 | | [#13](https://github.com/HenryPark62/aura-landscape-mvp/issues/13) 시간대별 그늘 |

작업 방식(브랜치, PR, 라벨)은 [CONTRIBUTING.md](CONTRIBUTING.md).

## 개발 환경

```bash
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python server.py          # http://127.0.0.1:8000
.venv\Scripts\python -m pytest -q       # 약 380개, 10초 이내 (node가 있으면 브라우저 계산 일치, node·Chrome이 있으면 검토 화면 테스트 포함)
```

- 같은 와이파이의 휴대폰으로 보기: `set HOST=0.0.0.0` 후 실행 → `http://<PC IP>:8000`
- `aura/`의 계산을 바꾸면 `python tools/build_static.py`로 브라우저용 데이터를 다시 만듦 (배포 때는 Actions가 자동 실행)
- 요청 해석 정확도: `python tools/eval_parse.py` → 정답표(`tests/data/parse_gold.csv`) 기준 항목별 일치율과 틀린 문장 목록. `--llm`이면 Claude 해석으로 측정

<details>
<summary><b>Claude 연결</b></summary>

키가 없으면 규칙 해석으로 동작함. 배치 계산, 비교, 검토는 같음.

```bash
ant auth login                    # 또는 set ANTHROPIC_API_KEY=...
set AURA_MODEL=claude-opus-5-5    # 기본값. 바꿀 때만
```

- `client.beta.messages.parse` + Pydantic 응답 모델
- 호출·검증이 실패하면 같은 형식을 규칙 해석으로 채움
- 서버판: Render → `aura-same-space` → Environment에 `ANTHROPIC_API_KEY` 추가 → 자동 재배포
- 상한 조정: `AURA_LLM_PER_IP_HOUR`, `AURA_LLM_PER_DAY`

</details>

<details>
<summary><b>배포</b></summary>

- **웹 체험판**: `main`에 push하면 `.github/workflows/pages.yml`이 데이터를 만들고 GitHub Pages로 배포
- **서버판**: `render.yaml` 기준. `main`에 push하면 Render가 자동 재배포
  - 새로 만들 때: [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/HenryPark62/aura-landscape-mvp)
  - 무료 플랜은 15분 동안 접속이 없으면 잠듦 → 발표 30분 전에 한 번 열어 둘 것

</details>

<details>
<summary><b>시연 영상 녹화</b></summary>

`#tour`를 headless Chrome으로 재생해 1080p MP4로 만듦. Chrome, Node 22 이상 필요.

```bat
.venv\Scripts\python -m pip install imageio-ffmpeg
node tools\record_tour.mjs https://henrypark62.github.io/aura-landscape-mvp/ frames 1440 810 1.3334
<ffmpeg> -f concat -safe 0 -i frames\list.txt -vf "fps=30,scale=1920:1080,format=yuv420p" -c:v libx264 -crf 20 tour.mp4
```

- 마지막에 ffmpeg로 실제 파일 길이를 확인 (제출 기준 60초 미만)
- 자막은 `static/tour.js`에서 수정

</details>

<details>
<summary><b>파일 구조</b></summary>

| 파일 | 역할 |
|---|---|
| `aura/layout.py` | 배치 엔진. 쉼터 후보 전수 조합 + 식재 최대 배치 |
| `aura/compare.py` | 조건 비교. 충돌 시 조정안 2개, 필수 조건 변경은 동의 필요 표시 |
| `aura/edit.py` | 쉼터 1곳 이동. 겹친 식재만 다시 배치, 산책로 침범 거절 |
| `aura/requirements.py` | 문장 → 조건 (Claude / 규칙 해석), 원문 대조, 확인 질문 |
| `aura/review.py` | 시공 전 점검 5항목 + 넘어온 요청 연결 |
| `aura/poll.py` | 휴대폰 투표방 저장 (파일 / GitHub Gist) |
| `data/site.json` | 16m × 12m 가상 부지, 폭 2m 중앙 산책로, 출입구 2곳 |
| `aura/sandbox.py` · `static/sandbox.js` | 직접 배치 검사와 수치 (같은 규칙, 결과 비교 테스트) |
| `aura/assist.py` | 배치안 쉬운 설명, 주민 의견 정리 (Claude / 규칙) |
| `server.py` | FastAPI 서버, Claude 호출 상한, 투표방 API |
| `static/app.js` · `style.css` | 화면 (빌드 없음, 서체 Pretendard) |
| `static/view3d.js` | 3D 보기 (Three.js) |
| `static/vote.html` · `vote.js` · `qr.js` | 휴대폰 투표 화면, QR |
| `static/local.js` | 웹 체험판용 브라우저 계산 |
| `static/sw.js` · `manifest.webmanifest` | 설치·오프라인 |
| `static/tour.js` · `tools/record_tour.mjs` | 시연 영상 자동 진행·녹화 |
| `tools/build_static.py` | 웹 체험판용 배치 데이터 생성 |
| `tools/eval_parse.py` · `tests/data/parse_gold.csv` | 요청 해석 정답표와 정확도 측정 |
| `tests/` | 문서 수치 재현, 한국어 입력, 설문 유형, 양쪽 분산, 투표방 API, 브라우저 계산 일치 |
| `.github/workflows/` | 테스트, GitHub Pages 배포 |

</details>

## 사업화 전략과 연결

유료 상품 = 단지 내 개선 구역 1곳의 조경 의사결정 지원 패키지. 입주민은 무료로 참여하고, 발주 고객(관리주체·입주자대표회의, 조합·건설사)이 산출물 비용을 냄.

| 유료 상품 범위 | MVP 화면 | 산출물 |
|---|---|---|
| 요구 수집·분석 | 1. 요청 듣기 | 원문, 조건표(근거·출처), 사용자 확인 이력 |
| 정량 배치 비교 | 2. 배치 비교 | 같은 축척 대안 2개와 수치표 |
| 주민 의견 수렴 | 2. 주민 선호 집계 · 휴대폰 투표 | QR 투표방, 선호 집계, 한 줄 의견, 도면 위치 의견, 마감 기록 |
| 시공 전 점검 | 3. 시공 전 검토 | 점검 항목, 담당, 자료 상태, 수량 요약, 보고서 |
| 제외 범위 | 보고서 마지막 절 | 실측, 정식 설계도, 구조 검토, 공사, 승인 |

- 실증 지표 "입력 제약 검증 테스트 케이스 일치율 100%"는 `pytest`로 확인
- "요구 추출 90% 이상"은 정답표([#8](https://github.com/HenryPark62/aura-landscape-mvp/issues/8))로 측정 예정

**범위 밖 (후속)**: 실제 단지 도면 입력, 생장 비교, 시간대별 그늘, 계정 간 공동 편집

유사 서비스(참여형 지도 설문, 생성형 배치 도구, 온라인 조경 설계, 아파트 전자투표)와 비교한 내용은 [docs/유사서비스_분석.md](docs/유사서비스_분석.md)에 정리함.
