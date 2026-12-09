<div align="center">

<img src="static/icons/icon-192.png" width="72" alt="같은공간 아이콘">

# 같은공간

**AI 기반 공동주택 조경 설계·개선 의사결정 지원 플랫폼**

조경 도면(DWG·DXF)을 3D로 세워 보고, 입주민 요구와 설계 대안을 비교해, 고친 내용을 수정 도면·준공도면으로 돌려보냄

SVC Seoul AI 해커톤 × 현대건설 · 과제 2 AI 기반 조경 설계·현장 연계 · 팀 AURA

[**웹 체험판 열기**](https://henrypark62.github.io/aura-landscape-mvp/) &nbsp;·&nbsp;
[예시 단지 도면 묶음으로 시작](https://henrypark62.github.io/aura-landscape-mvp/#set) &nbsp;·&nbsp;
[로드맵](https://github.com/HenryPark62/aura-landscape-mvp/issues/14) &nbsp;·&nbsp;
[이슈](https://github.com/HenryPark62/aura-landscape-mvp/issues)

[![테스트](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/test.yml/badge.svg)](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/test.yml)
[![GitHub Pages](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/pages.yml/badge.svg)](https://github.com/HenryPark62/aura-landscape-mvp/actions/workflows/pages.yml)
![DWG·DXF](https://img.shields.io/badge/DWG·DXF-R12~R2018-4A6B52)
![Three.js](https://img.shields.io/badge/Three.js-r170-000000?logo=threedotjs&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-설치·오프라인-5A0FC8?logo=pwa&logoColor=white)

</div>

<table>
<tr>
<td align="center" width="25%"><img src="docs/screens/fm-1-load.png" width="200" alt="휴대폰 도면 인식 화면"><br><sub>① 도면 올리기</sub></td>
<td align="center" width="25%"><img src="docs/screens/fm-2-3d.png" width="200" alt="휴대폰 3D 화면"><br><sub>② 3D에서 보기</sub></td>
<td align="center" width="25%"><img src="docs/screens/fm-2-sel2.png" width="200" alt="휴대폰 선택 카드 화면"><br><sub>③ 현장에서 고치기</sub></td>
<td align="center" width="25%"><img src="docs/screens/fm-3-out.png" width="200" alt="휴대폰 도면 받기 화면"><br><sub>④ 수정 도면 받기</sub></td>
</tr>
</table>

<p align="center">현장 휴대폰·태블릿에서 열고 홈 화면에 추가하면 앱처럼 열림 (PC 화면도 지원)</p>

## 목차

- [과제 요구 기능과 구현](#과제-요구-기능과-구현)
- [언제 쓰나](#언제-쓰나)
- [서비스 방향](#서비스-방향)
- [바로 열기](#바로-열기)
- [화면별 기능](#화면별-기능)
- [동작 방식](#동작-방식)
- [주민 의견 수렴](#주민-의견-수렴)
- [팀 AURA](#팀-aura)
- [로드맵과 이슈](#로드맵과-이슈)
- [개발 환경](#개발-환경)

## 과제 요구 기능과 구현

**사용자**

| 구분 | 누구 | 하는 일 |
|---|---|---|
| 핵심 사용자 | 조경 설계·시공 담당 | 도면 올리기, 대안 비교, 현장 변경·충돌 해결, 변경 승인, 수정 도면·준공도면 내려받기 |
| 의사결정 참여 | 입주자대표회의·관리주체 | 3D로 완성 모습 확인, 연령대·층·생활 방식 옵션 선택, 주민 투표 열기, 배치 변경 요청 |
| 최종 수혜 | 입주민 | 휴대폰 투표로 선호안·의견·위치 남기기 (연령대·사는 층 선택 문항) |
| 잠재 유료 고객 | 건설사, 조경 설계·시공 업체 | 기업 구독형 SaaS 또는 프로젝트 단위 라이선스 |

| 요구 기능 | 구현 | 위치 |
|---|---|---|
| 2D 조경 도면 → 현장에서 확인하는 3D | DWG·DXF를 여러 장 한 번에 올리면 외부참조(배경도)를 같은 자리에 합치고, 레이어·블록 이름으로 대지·건물·포장·식재지·수목·시설물·매설물을 나눠 실제 치수로 3D 모형을 세움. 수종·규격 표기와 동 층수도 읽음 | 1단계 → 2단계 |
| 현장에서 나무·시설물 위치 변경 | 3D에서 누르고 0.5m씩 옮기기, 누른 자리로 옮기기, 추가·빼기. 변경마다 사유·작성자 기록 | 2단계 고치기 |
| 현장 변경을 CAD 도면에 자동 반영 | 원본은 그대로 두고 바뀐 객체만 고쳐 수정 도면 DXF로 내보냄. 여러 장이면 바뀐 도면(식재계획도·시설물계획도)마다 한 장씩. REV-현장변경 레이어에 R번호·변경 내역 표시 | 3단계 |
| 기존 설계와 현장 변경의 충돌 탐지 | 수목-매설물·건물 이격, 교목 간격, 포장 위 식재, 시설 겹침, 보행 유효폭 등. **현장 변경으로 생긴 충돌**과 **원 설계에 있던 충돌**을 나눠 표시, **충돌 한 번에 정리** | 2단계 검토 |
| 준공 후 정확한 준공도면 | 최종 위치만 남긴 준공도면 DXF. 현장에서 확인한 매설물 포함, 조경 담당 승인 기록 | 3단계 |
| 가이드라인·법적 기준 충족 검토 | 조경면적 비율, 교목 인정 수량(규격 환산), 관목 수량, 상록 비율, 보행 유효폭, 이격 기준. 항목마다 충족·미달·확인과 근거·확인 수준 표시 | 2단계 검토 · 3단계 |

**복잡한 2D → 3D → CAD 과정을 3단계로 줄임**: 도면 올리기 → 3D에서 보고 고치기 → 도면 받기. 레이어 구분은 자동, 충돌은 버튼 하나로 가까운 빈 자리를 찾아 해결

## 언제 쓰나

| 신축 · 설계·시공 이전 | 분양설명회 | 시공 | 입주 직후 | 기존 단지 · 개선·리모델링 |
|---|---|---|---|---|
| **쓰는 시점**: 설계 대안 비교, 입주 예정자·고객 의견(VoC) 반영 | 확인 중: 입주민 의견 반영 절차가 있는지 | **함께 씀**: 현장 변경을 3D로 보고 도면에 반영 · 준공도면 | 하자 보수 단계 | **쓰는 시점**: 노후 조경 개선 의사결정, 입주자대표회의·관리주체와 입주민 의견 |

- 신축은 분양 시점에 설계가 대부분 끝나 있어, 입주민 의견은 **설계·시공 이전**(고객 의견 수렴)과 **기존 단지 개선·리모델링 의사결정** 단계에서 받음
- 시공 중 현장 변경 반영은 과제 2 요구 기능으로 함께 씀
- 1단계 첫 화면 아래에 같은 흐름을 표시함

<img src="docs/screens/fm-when.png" width="240" alt="휴대폰 첫 화면: 언제 쓰나">

## 서비스 방향

팀 시장조사(12-08) 정리. 수치는 아래 출처 기준이며 원문 확인이 필요함

**목표 시장: 신축 + 기존 공동주택 조경 개선**
- 현대건설이 2025년 기존 공동주택 조경·주거환경 개선 사업 'THE NEW HOUSE'를 공개함 ([현대건설 뉴스룸](https://www.hdec.kr/kr/newsroom/news_view.aspx?NewsSeq=1384&NewsType=LATEST))
- 2025년 기준 국내 아파트 약 1,329만 호 중 준공 30년 이상 약 295만 호(22.2%) ([인구주택총조사](https://www.korea.kr/news/policyNewsView.do?newsId=156772432))
- [K-apt](https://www.k-apt.go.kr/)에 조경시설 교체·보수 입찰 사례가 있음
- 현대건설은 고객 의견(VoC)을 신규 프로젝트·표준 설계 개선에 활용함 ([지속가능경영보고서 52쪽](https://en.hdec.kr/downloadfile/2026_HDEC_Sustainability_Report_K.pdf#page=52)). 입주민 조사 데이터를 기업 의사결정에 잇는 방향을 검토함

**차별화: 2D·3D 변환이 아니라 의사결정 지원**

| | CAD 설계·3D 시각화 도구 (예: [DynaScape](https://www.dynascape.com/pricing/)) | 같은공간 |
|---|---|---|
| 도면 → 3D | 제공 | 제공 (DWG·DXF 여러 장 묶음) |
| 입주민 요구 분석 | — | 말로 적은 요청을 조건으로 정리, 연령대·층별 선호 집계 |
| 설계 대안 비교 | — | 계산으로 검증한 A·B안을 같은 축척·수치로 비교 |
| 이해관계자 의사결정 | — | 휴대폰 투표 → 조경 설계·시공 담당 승인 → 전달 표지로 설계 반영, 보고서에 입주민 의견 포함 |

**수익 모델**: 기업 구독형 SaaS, 프로젝트 단위 라이선스. 현대건설을 초기 적용 대상으로 두고 도입·비용 지불 의향을 추가로 검증

**설문 근거 (팀 설문 164건, 12-09 보고서)** · 원문과 현장 인터뷰 기록은 [조사 자료](docs/research/README.md)

| 설문 결과 | 앱에 반영한 곳 |
|---|---|
| 도면의 나무 높이(H4) 문항 정답 49.4%, 오답·모름 50.6% | 선택 카드에서 규격을 "높이 4m · 밑동 지름 15cm"로 풀어 쓰고 원래 표기는 옆에 작게 |
| 개선 의견이 있던 46명 중 40명(87.0%)이 의견을 전달하지 않음 | 주민 화면 첫머리 '의견이 가는 곳', 투표 화면의 전달·처리 안내 |
| 필요한 기능 1위 '의견 수렴·선호안 투표' 42.7% | 휴대폰 투표, 연령대·층별 집계, 3단계 입주민 의견 칸 |
| 시공이 어려운 설계 우려 46.3% | 충돌 탐지·한 번에 정리, 법령 기준 검토, 담당자 승인 |
| 시각화와 실제 모습 차이 우려 43.9% | 3D 아래 "치수·위치는 도면 값 그대로, 나무는 심을 때 규격 높이" 안내 |
| A·B 선택자 123명 중 A안(쉼터 2·벤치 4) 94명(76.4%) | 주민 화면 A·B 비교가 같은 수치를 씀 |
| 불편 요소에 야간 조명·안전 27.4%, 서술형에 흡연 분리 요구 | 생활 방식 옵션 '야간 산책'(보안등 부족분), '흡연 분리' |

- 표본 한계: 20대가 121명(73.8%), 50대 이상 3명(1.8%). 무작위 대표 표본이 아니라서 고령층 선호는 앱 안 투표의 연령대 집계로 다시 확인함

## 바로 열기

| 주소 | 용도 |
|---|---|
| [henrypark62.github.io/aura-landscape-mvp](https://henrypark62.github.io/aura-landscape-mvp/) | 웹 체험판. 서버 없이 브라우저 안에서 도면을 읽고 계산함 (도면 파일은 밖으로 보내지 않음) |
| [`…/#set`](https://henrypark62.github.io/aura-landscape-mvp/#set) | 예시 단지 도면 묶음 3장(배경도 + 식재계획도 + 시설물계획도)을 엶 |
| [`…/#demo`](https://henrypark62.github.io/aura-landscape-mvp/#demo) | 예시 광장 도면 1장을 열고 3D 단계로 바로 이동 |
| [`…/static/resident.html`](https://henrypark62.github.io/aura-landscape-mvp/static/resident.html) | 주민 의견 수렴 화면 |

예시 도면은 모두 가상 단지임 (실제 단지·실제 도면 아님)
- 묶음 [`static/sample/set/`](static/sample/set): 120m × 80m, 3장. `BASE`(구역계·동외곽선·포장·녹지, 층수 표기) + `L-01 식재계획도`(교목 61주·관목군 2곳, 수종·규격 표기, BASE 외부참조) + `L-02 시설물계획도`(파고라·벤치·놀이시설 등 9개, BASE 외부참조)
- 광장 [`sample_site.dxf`](static/sample/sample_site.dxf): 48m × 32m, 수목 45주, 시설물 11개, 맨홀 2곳 (한글 레이어, cp949, 단위 mm)

## 화면별 기능

### 1. 도면 올리기

<table>
<tr>
<td align="center" width="33%"><img src="docs/screens/fm-1-start.png" width="220" alt="시작: DWG·DXF 끌어 놓기"><br><sub>시작: DWG·DXF 끌어 놓기</sub></td>
<td align="center" width="33%"><img src="docs/screens/fm-1-load.png" width="220" alt="자동 인식: 면적·수량"><br><sub>자동 인식: 면적·수량</sub></td>
<td align="center" width="33%"><img src="docs/screens/fm-set-load.png" width="220" alt="묶음 3장: 도면별 객체 수"><br><sub>묶음 3장: 도면별 객체 수</sub></td>
</tr>
</table>

<details>
<summary>PC 화면</summary>

| 시작 | 자동 인식 |
|---|---|
| ![도면 올리기](docs/screens/f-upload.png) | ![자동 인식 결과](docs/screens/f-recognize.png) |

**여러 장 묶음: 배경도 + 식재계획도 + 시설물계획도**

![예시 단지 묶음 3장 인식](docs/screens/f-set-load.png)

![예시 단지 묶음 3D: 동별 층수, 수종별 수고](docs/screens/f-set-3d.png)

</details>

- DWG·DXF를 끌어 놓거나 파일을 고름. 여러 장을 한 번에 올리거나 **도면 더하기**로 나중에 추가
- DWG는 이 브라우저 안에서 DXF로 바꿔 읽음 (처음 한 번 변환기 약 8MB를 내려받음). 도면 파일은 서버로 보내지 않고, 다시 열 때를 위해 이 기기(IndexedDB)에만 저장
- 외부참조: 식재·시설 도면이 끼운 배경도(`BASE` 등)를 이름으로 찾아 같은 좌표에 합침. 빠진 외부참조는 이름을 알려 줌
- 레이어 이름(`L-수목`, `_교목_Plant`, `구역계`, `동외곽선`, `PAVE`, `녹지`, `_관목_Out`, `맨홀` 등)과 블록 이름(`TREE-느티나무`, `파고라A`, `등의자`)으로 종류를 자동 구분. 수종명·규격·인출선·물량표·범례 레이어는 3D에서 뺌
- 수종 표기 `6-느티나무` · 규격 `H4.5xR20`을 가까운 수목 블록에 연결 → 수종·수고가 3D와 준공 수량표에 들어감. 관목군은 표기 수량(`120-산철쭉`)으로 셈
- 동외곽선 안 `20F` 표기 → 그 층수로 3D 건물을 세움. 대지 경계(구역계) 바깥의 범례·도곽·물량표는 3D에서 뺌
- 대지·식재지 면적, 교목·관목·시설물·매설물 수를 바로 보여 주고, 원 설계에 이미 있는 충돌 수를 알려 줌
- 잘못 나뉜 레이어만 표에서 골라 고침

### 2. 3D에서 보고 고치기

<table>
<tr>
<td align="center" width="33%"><img src="docs/screens/fm-2-3d.png" width="220" alt="3D: 동별 층수 그대로"><br><sub>3D: 동별 층수 그대로</sub></td>
<td align="center" width="33%"><img src="docs/screens/fm-2-opt.png" width="220" alt="옵션 → 추천 → 도면에 반영"><br><sub>옵션 → 추천 → 도면에 반영</sub></td>
<td align="center" width="33%"><img src="docs/screens/fm-2-review.png" width="220" alt="검토: 충돌·기준"><br><sub>검토: 충돌·기준</sub></td>
</tr>
</table>


<table>
<tr>
<td align="center" width="50%"><img src="docs/screens/f-3d.png" alt="3D 비스듬히"><br><sub>비스듬히</sub></td>
<td align="center" width="50%"><img src="docs/screens/f-advice.png" alt="거주자 옵션 추천"><br><sub>거주자 옵션 → 추천</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/screens/f-floor2.png" alt="2층 창에서 본 모습"><br><sub>2층 창에서</sub></td>
<td align="center"><img src="docs/screens/f-floor15.png" alt="15층 창에서 본 모습"><br><sub>15층 창에서</sub></td>
</tr>
</table>

- 시점: 비스듬히 · 위에서 · 사람 눈높이 · **N층 창에서** (건물 남쪽 창가)

**한국 단지 3D: 시설 모형과 구획 규칙**

<table>
<tr>
<td align="center" width="62%"><img src="docs/screens/f-korean-eye.png" alt="사람 눈높이: 놀이탑·보안등·블록 포장"><br><sub>사람 눈높이 (예시 단지 묶음)</sub></td>
<td align="center" width="38%"><img src="docs/screens/fm-2-eye.png" width="220" alt="휴대폰 사람 눈높이"><br><sub>휴대폰</sub></td>
</tr>
</table>

- **시설 모형**: 국내 신축 단지에서 흔한 형태로 직접 모델링
  - 문주(차량·보행), 경비실, 지하주차장 출입구 2종, 분리수거장, 보안등, 볼라드 2종
  - 운동기구 5종, 놀이탑, 평상, 카페 파빌리온, 반사 수조, 등의자, 앉음벽, 원형 화분
- **나무**: 수종별 모양 16종 + 키 큰 소나무. 도면 표기 규격(수고·수관폭)으로 크기를 맞추고 같은 수종도 조금씩 다르게 그림
- **구획 규칙** (`static/zones.js`): 도면에 그려지지 않은 부분을 규칙으로 채움
  - 포장면, 차로, 주차구획, 대지 밖 5m 보도
  - 길목 볼라드, 20m 간격 보안등, 소방차 전용구역(차로를 막지 않는 4m 이상 자리)
  - 규칙마다 법령 근거와 점검 항목: [구획 규칙 법령 근거](docs/구획_규칙_법령_근거.md)
- **현장 앵커**(.json, 선택): 정문·출입구·옹벽·필로티 통로처럼 도면에 없는 현장 정보를 '도면 더하기'로 추가. 이 브라우저에만 저장
- **휴대폰 성능**: 거리별 3단계 모형을 필요할 때만 받고, 먼 나무는 사진 판으로 그림. 화면이 바뀔 때만 다시 그림

**단지 종류: 3D 바로 위 버튼, 누르면 바로 바뀜**

![단지 종류별 3D: 아파트 단지 / 상가 단지 / 별장·주택 정원](docs/screens/f-kinds.png)

| | 아파트 단지 | 상가 단지 | 별장·주택 정원 |
|---|---|---|---|
| 3D 건물 | 15층 동: 세대별 발코니 창·슬래브 띠·세대 경계 기둥, 1층 필로티와 공동현관, 옥탑 기계실 | 2층 상가: 점포별 진열창·출입문·간판·차양, 2층 띠창, 옥상 실외기 | 2층 주택: 창틀·창턱, 현관 캐노피, 2층 발코니, 박공지붕·굴뚝, 대지 경계 울타리 |
| 시점 | 저층·중층·고층 (2·7·15층 창) | 1층 매장 앞 · 2층 테라스 | 1층 거실 · 2층 창 |
| 추천 | 저층 창 앞 시선 차단 상록교목 | 매장 앞 3m 안 교목의 간판·진열창 가림 확인, 이용객 벤치 | 집 앞 관목 생울타리 |
| 추가 목록 | 커뮤니티 센터·관리동·경비실, 구조물 22종 (분리수거장·반려견 놀이터·시소 등) | 관리동·카페 키오스크, 구조물 13종 (파라솔 테이블·계단식 스탠드 등) | 별채·창고, 구조물 18종 (바비큐 그릴·텃밭 상자·연못 등) |

- 도면에서 읽은 나무·시설의 위치와 치수는 그대로 두고 건물 모양과 주변만 바뀜
- 추가용 소형 건물(커뮤니티 센터·관리동·경비실·별채·창고)도 창틀·출입문·캐노피·파라펫까지 표현
- 위에서 보기에서는 고층 동을 배치도처럼 낮춰 대지가 가려지지 않게 함

<details>
<summary>휴대폰에서 단지 종류 바꾸기</summary>

<img src="docs/screens/fm-kinds.png" width="480" alt="휴대폰 상가 단지·별장 주택 정원">

</details>
- 위쪽 표시줄에 충돌·주의·기준 미달·현장 변경 수가 바뀔 때마다 갱신됨

**옵션: 거주하는 사람마다 다른 취향**

| 옵션 | 고를 수 있는 값 | 예시 추천 |
|---|---|---|
| 주 연령대 | 청년·신혼 · 자녀 양육 · 중장년 · 고령 | 고령: 식재보다 앉아 쉬는 곳 먼저 (그늘 파고라 + 보행로 30m마다 벤치) / 자녀 양육: 놀이터 그늘 / 중장년: 산책 동선·운동기구 / 청년·신혼: 피크닉 테이블 |
| 거주 지역 | 도심 · 교외 · 해안 · 산자락 | 해안: 내염성 수종 / 도심: 미세먼지 저감·차음 수종 |
| 주로 보는 층 (아파트) | 저층 1~3층 · 중층 4~10층 · 고층 11층 이상 | 저층: 창 앞 시선 차단 상록교목 2주 + 2층 시점 / 고층: 15층에서 내려다본 수관 확인 |
| 인근 시설 | 초등학교 · 공원 · 상가 · 지하철역 · 하천 | 초등학교: 통학 동선 보행폭 / 상가: 차폐 상록교목 / 지하철역: 보행로 옆 자전거 보관대 1곳 |
| 생활 방식 | 반려동물 · 어린이 · 고령자 · 운동·산책 · 조용한 휴식 · 야간 산책 · 흡연 분리 | 어린이: 놀이터 주변 그늘 교목 2주 / 고령자: 보행로 30m마다 벤치 / 반려동물: 놀이터와 떨어진 잔디에 반려견 놀이터 / 야간 산책: 보행로 25m당 보안등 1개 기준 부족분 (검토용 가정값) |

- 자리가 필요한 추천은 **도면에 반영**을 누르면 충돌 없는 빈 자리를 찾아 놓음. 반영한 객체도 현장 변경 기록에 남고, 같은 추천은 한 번만 반영됨(**반영 취소**로 되돌림)
- 기준 미달(예: 교목 2주 부족)은 옵션과 상관없이 맨 위에 추천
- 연령대별 추천은 가설임. [주민 의견 수렴](#주민-의견-수렴) 휴대폰 투표의 **연령대·거주 층별 집계**로 실제 선호를 확인함

<img src="docs/screens/fm-age.png" width="240" alt="휴대폰 옵션: 고령 선택 시 추천">

**고치기: 현장 변경**

| 현장 맨홀 발견 → 충돌 | 가까운 자리로 옮긴 뒤 |
|---|---|
| ![현장 장애물 충돌](docs/screens/f-conflict.png) | ![충돌 해소](docs/screens/f-resolved.png) |

- 추가: 건물 · 나무 · 구조물 · 단지 조형물 · 현장 장애물(맨홀, 매설관, 암반)

**구조물 25종: 묶음별 목록, 단지 종류에 맞는 것만 표시**

![구조물 25종 3D 모형](docs/screens/f-structures.png)

| 묶음 | 구조물 |
|---|---|
| 쉼터·휴게 | 파고라, 정자, 그늘막, 벤치, 피크닉 테이블, 파라솔 테이블, 흔들 벤치 |
| 놀이·운동 | 놀이시설, 그네, 미끄럼틀, 시소, 운동기구, 반려견 놀이터, 계단식 스탠드 |
| 수경·정원 | 분수, 벽천, 연못, 텃밭 상자, 플랜터, 아치 트렐리스, 데크 |
| 편의 | 자전거 보관대, 분리수거장, 음수대, 바비큐 그릴 |

- 모두 실제 치수의 3D 모형. 2D 도면에서는 묶음별 색(놀이 노랑, 수경 하늘, 정원 연두, 편의 회색)으로 표시
- 수정·준공도면 DXF에는 외곽선과 이름(예: `F12 정자`)으로 들어가고, 다시 읽어도 위치와 종류가 유지됨
- 원 도면의 블록 이름이 '정자', '그늘막', '벽천', '자전거보관대' 등이면 종류를 알아봄
- 자동 배치는 구조물 네 모서리까지 포장·식재지·관목군 밖인 자리만 고름. 관목군과 겹치면 충돌로 표시

<details>
<summary>휴대폰 구조물 목록</summary>

<img src="docs/screens/fm-structures.png" width="260" alt="휴대폰 구조물 목록">

</details>

- **선택 카드**: 3D에서 누른 객체가 오른쪽 패널(휴대폰은 3D 아래) 맨 위에 뜸. 수종·규격·상태(원 설계 / 이동 / 현장 추가), 충돌·주의 내용, 빼면 바뀌는 기준을 한 카드에 보여 줌
- 충돌이 있으면 카드의 **충돌 없는 자리로 옮기기** 버튼 하나로 해결 (5m 안, 0.5m 간격으로 찾음)
- **되돌리기**: 고치기 탭의 '마지막 변경 되돌리기', 변경 기록 줄마다 '취소', '처음 상태로'(두 번 눌러야 실행, 원 설계로 복귀). 옵션 탭의 추천은 한 번만 반영되고 '반영 취소'로 뺄 수 있으며, '옵션 선택 지우기'·'반영한 추천 모두 취소'도 있음
- 검토 탭의 **충돌 한 번에 정리**: 충돌마다 나무·시설을 가장 가까운(10m 안) 충돌 없는 자리로 옮기고, 옮긴 것마다 '충돌 정리: 사유'가 붙은 변경 기록(검토중)으로 남김. 승인 전까지 원 도면은 그대로
- **현장 정리 제안**에서 동선이나 계단과 겹친 수목·시설을 확인한다. 제거 변경을 추가하면 사유와 함께 승인 대기 목록에 들어간다.
- 판정 기준
  - 대지 경계선에서 1m 안쪽으로만 벗어나면 '대지 경계 걸침'(주의), 그 이상이면 '대지 밖'(충돌)
  - 포장 폴리곤 안이라도 식재지·관목군 안의 나무는 식재 섬으로 보고 포장 위 식재로 치지 않음
  - 시설과 생울타리는 0.3m 안으로 맞닿게 그린 경우 겹침으로 치지 않음
  - 도면 표기(인출선)로 세운 시설, 블록 범위가 커서 기본 크기로 줄인 시설이 낀 충돌은 위치·크기가 추정값이라 '주의'로 표시

<img src="docs/screens/fm-resolve.png" width="240" alt="휴대폰 검토 탭: 충돌 한 번에 정리"> <img src="docs/screens/fm-undo.png" width="240" alt="휴대폰 고치기 탭: 되돌리기·처음 상태로">
- 0.5m 방향키, 누른 자리로 옮기기, 원위치, 빼기(빨간 버튼), 변경 사유
- 위쪽 숫자 칸(충돌·주의·기준 미달·현장 변경)이 고칠 때마다 바로 바뀜
- PC에서는 놓기 전에 마우스 위치에 초록(가능)·빨강(충돌) 미리보기

**검토**: 충돌을 "현장 변경으로 생김 / 원 설계에 있던 것"으로 나누고, 기준 검토 표(충족·미달·확인)를 함께 보여 줌

3D 화면 왼쪽 아래 **분석 보기**에서 계절별 일조와 보행·무장애 동선을 고른다. 일조 모드에서는 지면과 함께 건물 외벽을 층별로 색칠한다. 화면 아래에서 동과 층을 고르면 방위별 환산 일조시간과 옥상 평균이 보인다. 수목·시설물의 색 표식은 상단 중앙 표본이 받은 햇빛이다. 계산은 서울과 도면 위쪽을 북쪽으로 가정한다. 세대 창과 실내 채광을 평가하려면 창과 실내 정보를 추가로 확보해야 한다.

동선 모드에서 바닥 화살표는 공동현관에서 외부 보도로 향하고, 끝의 원은 보도 연결점을 표시한다. 번호가 붙은 현관을 누르면 해당 경로가 강조되고 보도까지의 거리와 연결 상태를 볼 수 있다. 예시 단지 묶음에는 시연용 보도와 출입구가 들어 있다.

무장애 동선은 유효폭 1.2m 이상, 기울기 1/18 이하, 모형의 계단 제외 조건으로 표시한다. 지형상 원칙을 적용하기 곤란할 때의 기울기 1/12로만 연결되는 현관은 완화 후보로 표시한다. 지형 자료 없이 계산한 경로는 폭과 계단만 검토한 평지 가정이다. 접근로의 작은 단차와 포장 상태는 현장에서 확인해야 한다.

회전·축별 배율·반전 등 지원하지 않는 변환이나 같은 배경도에 서로 다른 배치가 지정된 경우 해당 도면과 이유를 알려 준다. CAD에서 참조 배치를 맞추거나 참조를 배치된 좌표의 선·면으로 변환해 DXF를 다시 올릴 수 있다.

검토 탭의 **현재 배치 분석**에서는 현관별 보행 거리와 우회율을 확인할 수 있다.

계절별 지도는 서울 기준 3월 21일, 6월 21일, 12월 21일의 햇빛을 15분 간격으로 계산한다. 북쪽이 위인 평지에서 건물, 교목 수관, 시설 차양이 가리는 빛을 반영한다. 여름에는 10~16시 동안 각 놀이·휴게시설 바닥이 받는 평균 그늘 비율을 볼 수 있다. 배치를 고치거나 되돌리면 열린 검토 화면과 다음 검토 보고서에 변경값이 반영된다.

<table>
<tr>
<td align="center" width="25%"><img src="docs/screens/fm-2-sel2.png" width="190" alt="선택 카드: 충돌 내용과 해결 버튼"><br><sub>선택 카드: 충돌 → 해결 버튼</sub></td>
<td align="center" width="25%"><img src="docs/screens/fm-2-fixed.png" width="190" alt="옮긴 뒤: 충돌 없음, 변경 R1"><br><sub>옮긴 뒤: 충돌 없음 · R1</sub></td>
<td align="center" width="25%"><img src="docs/screens/fm-structures.png" width="190" alt="추가 목록: 구조물"><br><sub>추가 목록: 구조물</sub></td>
<td align="center" width="25%"><img src="docs/screens/fm-3-out.png" width="190" alt="도면 받기"><br><sub>도면 받기</sub></td>
</tr>
</table>


### 3. 도면 받기

| 수정 도면 | 준공도면 · 조경 담당 승인 |
|---|---|
| ![수정 도면](docs/screens/f-revised.png) | ![준공도면](docs/screens/f-asbuilt.png) |

| 내려받기 | 내용 |
|---|---|
| 수정 도면 DXF | 원본 DXF에서 바뀐 객체만 고침. `REV-현장변경` 레이어에 변경 위치 원·R번호·이동 화살표·변경 내역 표, `현장-장애물` 레이어에 현장 매설물 |
| 준공도면 DXF | 모든 현장 변경을 승인한 뒤 받을 수 있음. `준공-표기` 레이어에 준공 날짜와 객체 수 |
| 변경 내역 CSV | 번호, 객체, 내용, 사유, 작성자, 시각, 승인 (엑셀에서 한글 깨짐 없음) |
| 검토 보고서 MD | 변경 내역, 충돌, 기준 검토(근거·확인 수준), 거주자 옵션 |
| 전달 표지 MD | 설계 담당에게 넘길 때 함께 보내는 한 장: 보내는 쪽·받는 쪽, 함께 보내는 파일, 입주민 의견, 반영 요청, 변경 목록 |

**생성한 CAD 파일은 누구에게 가나**

| 1 현장 변경 기록 | 2 검토·승인 | 3 CAD 반영 |
|---|---|---|
| 입주자대표회의·관리주체 요청, 현장 확인 | 조경 설계·시공 담당 | 조경 설계 담당이 수정 DXF의 `REV-현장변경` 레이어를 원 CAD 도면에 반영 → 준공도면 확정 |

- 3단계 위쪽에 이 흐름과 건수·승인 진행을 표시함. 서비스가 원 CAD를 대신 고치지 않고, 바뀐 객체와 위치를 표시한 도면을 설계 담당에게 넘기는 방식
- 도면 화면에서 **주민 의견 수렴**을 열면 업로드한 도면의 원 설계와 현장 수정안을 비교할 수 있다. 이 기기에 저장한 의견은 해당 배치 버전의 3단계와 검토 보고서에 표시된다. 별도 예시 부지의 QR 투표는 주민 화면의 독립 체험판에서 사용한다.
- 도면을 추가할 때 기존 변경 기록의 원본 객체를 확인해 승인과 변경을 함께 보존한다. 다른 단지에서 작업한 뒤에는 **다른 도면 → 저장한 단지 열기**에서 기존 도면·설정·변경 기록을 복원한다. 이 기기의 다른 탭이 먼저 저장했으면 최신 기록을 열 수 있다.

<img src="docs/screens/fm-hand.png" width="240" alt="휴대폰 도면 받기: 전달 흐름">

- 사용자 역할: 입주자대표회의·관리주체 · 조경 설계·시공 담당. 입주자대표회의·관리주체가 낸 변경은 '검토중'으로 남고, 승인은 **조경 설계·시공 담당**만 할 수 있음
- 원본 인코딩을 그대로 씀 (R12 cp949 한글 레이어 유지, R2000 이상은 UTF-8·핸들 유지)

## 동작 방식

```mermaid
flowchart LR
  A[DWG·DXF 도면<br>여러 장] --> A2[DWG → DXF 변환<br>외부참조 합치기] --> B[레이어·블록<br>자동 구분]
  B --> C[도면 모델<br>면적·수목·시설·매설물]
  C --> D[3D 모형]
  D --> E[현장 변경<br>이동·추가·삭제·장애물]
  P[거주자 옵션] --> R[추천 + 빈 자리 찾기]
  R --> E
  E --> F[충돌 탐지 · 기준 검토]
  F --> E
  F --> G[수정 도면 DXF<br>REV 레이어]
  F --> H[준공도면 DXF]
```

- 계산은 모두 `static/cad.js` 한 곳에서 함 (화면·3D는 결과만 그림). 서버가 없어도 같은 결과
- 현장 변경은 원본 위에 쌓는 기록(`move`·`add`·`delete`)으로 저장. 언제든 원 설계·수정·준공을 다시 만들 수 있음
- DXF 쓰기는 원본 줄을 그대로 두고 바뀐 객체의 좌표만 고침 → 설계사가 그린 다른 레이어·문자·치수는 손대지 않음

**검토 기준값** (`static/cad.js` → `GUIDE`)

| 항목 | 값 | 근거 | 확인 수준 |
|---|---|---|---|
| 조경면적 비율 | 대지의 15% | 건축법 제42조·시행령 제27조, 지자체 조례 | 프로젝트별 확인 |
| 교목 수량 | 조경면적 ㎡당 0.2주 (큰 나무는 규격으로 2·4·8주 인정) | 조경기준(국토교통부 고시) | 원문 확인 필요 |
| 관목 수량 | 조경면적 ㎡당 1.0주 | 조경기준(국토교통부 고시) | 원문 확인 필요 |
| 상록 교목 비율 | 20% | 조경기준 수종 비율 | 원문 확인 필요 |
| 보행 유효폭 | 1.2m 이상 (포장 면·해치로 판정, 선만 있으면 추정값으로 '확인') | 장애인·노인·임산부 등의 편의증진법 시행규칙 별표 1 | 법령 원문 확인 |
| 교목-건물 이격 | 2.0m | 사내 설계 가이드 예시값 | 사내 기준 |
| 교목-매설물 이격 | 1.5m | 사내 시공 가이드 예시값 | 사내 기준 |
| 교목 간격 | 1.5m | 사내 설계 가이드 예시값 | 사내 기준 |

> 기준값은 검토 보조용. 적용 전 법령·조례·발주처 기준 원문 확인 필요. 정식 설계·시공 승인을 대신하지 않음

**한계**
- DWG는 [LibreDWG](https://www.gnu.org/software/libredwg/) WebAssembly 빌드([`@mlightcad/libredwg-web`](https://www.npmjs.com/package/@mlightcad/libredwg-web), GPL-3.0)로 브라우저에서 DXF로 바꿔 읽음. R2004·R2007·R2018 형식으로 확인. 내려받는 수정·준공 도면은 DXF (CAD에서 DWG로 저장)
- 3D 곡면·해치·치수선은 3D에 반영하지 않음. 외부참조는 이동·배율까지 반영 (회전 없음)
- 수종 연결은 표기와 가장 가까운 수목 블록 기준. 표기가 없는 블록은 '교목'으로 남음
- 교목 인정 수량: 규격 표기(`H4.0xR15`, `H5.0xW3.0`)로 낙엽 H4·R15(B12) → 2주, H5·R20(B18) → 4주, R30(B25) → 8주, 상록 H4·W2 → 2주, H5·W3 → 4주, W5 → 8주. 고시 개정 여부는 원문 확인 필요. 규격 표기가 없는 나무는 1주
- 보행폭: 폴리선·해치로 그린 포장 면에서 계산. 포장이 선으로만 그려진 곳은 마주 보는 평행선 사이 거리로 추정하고, 경계석·줄눈 선이 섞일 수 있어 '확인'으로 표시
- 내보낸 DXF는 이 앱으로 다시 읽어 확인함 (R12 cp949 예시 도면, R2000 테스트 도면). AutoCAD 등 상용 CAD에서 여는 확인은 아직 안 함
- 수목 생장·시간대별 그늘은 후속 ([#5](https://github.com/HenryPark62/aura-landscape-mvp/issues/5), [#13](https://github.com/HenryPark62/aura-landscape-mvp/issues/13))

## 주민 의견 수렴

헤더의 **주민 의견 수렴 →** 화면. 입주자대표회의·관리주체와 입주민이 말로 적은 요청을 조건으로 정리하고, 계산으로 검증한 배치안 2개를 비교해 휴대폰 QR 투표로 의견을 모음. 직접 배치(C안), 3D 보기, 시공 전 검토 포함.

| 요청 정리 | 두 안 비교 | 휴대폰 투표 | 직접 배치 |
|---|---|---|---|
| <img src="docs/screens/m-listen.png" width="180" alt="요청 정리"> | <img src="docs/screens/m-table.png" width="180" alt="두 안 비교"> | <img src="docs/screens/m-vote.png" width="180" alt="휴대폰 투표"> | <img src="docs/screens/m-build.png" width="180" alt="직접 배치"> |

**연령대·거주 층별 선호 조사**: 휴대폰 투표에 연령대·사는 층(선택) 문항이 있고, 집계를 그룹별로 나눠 보여 줌. 그룹 인원이 적으면 비율 차이를 일반화하기 어렵다는 안내를 붙임

| 투표: 응답자 정보 (선택) | 연령대·거주 층별 집계 |
|---|---|
| <img src="docs/screens/m-vote-who.png" width="220" alt="투표 응답자 정보"> | <img src="docs/screens/m-groups.png" width="220" alt="연령대·거주 층별 집계"> |

화면별 기능, 계산 결과, 사업화 전략과의 연결은 [docs/주민의견수렴.md](docs/주민의견수렴.md)에 정리함. 유사 서비스 비교는 [docs/유사서비스_분석.md](docs/유사서비스_분석.md).

## 팀 AURA

| 팀 | 이름 | 맡은 일 |
|---|---|---|
| 시장·기획 | 마란신 | 전체 일정·팀원 간 소통, 서비스 기획·사업화 방향, 비즈니스 모델 검토, 설문·인터뷰·현장 조사 진행과 자료 취합 |
| 시장·기획 | 최정은 | 시장·사용자 조사, 현장 조사, 조사 결과 정리, PPT 제작·발표 자료 보완 |
| 기술 | 박우진 | MVP 전체 개발, 주요 기능 통합 |
| 기술 | 천재원 | 3D 모델링 디자인 디테일, 테스트 |
| 기술 | 장현준 | 웹앱 구조 수정, 최종 발표·기술 질의응답 |

## 로드맵과 이슈

전체 일정과 담당은 [#14](https://github.com/HenryPark62/aura-landscape-mvp/issues/14) 로드맵에 있음. 이슈가 닫히면 로드맵에 자동으로 체크됨.

| 마일스톤 | 기한 | 박우진 | 천재원 | 장현준 |
|---|---|---|---|---|
| [M1 · 제출](https://github.com/HenryPark62/aura-landscape-mvp/milestone/1) | 12-10 03:00 | [#1](https://github.com/HenryPark62/aura-landscape-mvp/issues/1) v1.0 릴리스<br>[#2](https://github.com/HenryPark62/aura-landscape-mvp/issues/2) 시연 영상 | [#6](https://github.com/HenryPark62/aura-landscape-mvp/issues/6) 실기기 점검<br>[#7](https://github.com/HenryPark62/aura-landscape-mvp/issues/7) 경계 조건 테스트 | [#10](https://github.com/HenryPark62/aura-landscape-mvp/issues/10) 시스템 구조도 |
| [M2 · 본선 발표](https://github.com/HenryPark62/aura-landscape-mvp/milestone/2) | 12-11 | [#3](https://github.com/HenryPark62/aura-landscape-mvp/issues/3) Claude 연결<br>[#17](https://github.com/HenryPark62/aura-landscape-mvp/issues/17) 투표 기록 보존 | [#22](https://github.com/HenryPark62/aura-landscape-mvp/issues/22) **3D 모형 디테일**<br>[#8](https://github.com/HenryPark62/aura-landscape-mvp/issues/8) 해석 정답표 | [#23](https://github.com/HenryPark62/aura-landscape-mvp/issues/23) **웹앱 구조 정리**<br>[#11](https://github.com/HenryPark62/aura-landscape-mvp/issues/11) 기술 질의응답<br>[#12](https://github.com/HenryPark62/aura-landscape-mvp/issues/12) 시연 리허설 |
| [M3 · 해커톤 이후](https://github.com/HenryPark62/aura-landscape-mvp/milestone/3) | – | [#5](https://github.com/HenryPark62/aura-landscape-mvp/issues/5) 생장 비교<br>[#13](https://github.com/HenryPark62/aura-landscape-mvp/issues/13) 시간대별 그늘<br>[#21](https://github.com/HenryPark62/aura-landscape-mvp/issues/21) 주민 참여 보강 | | |

작업 방식은 [CONTRIBUTING.md](CONTRIBUTING.md)

## 개발 환경

```bash
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python server.py          # http://127.0.0.1:8000
.venv\Scripts\python -m pytest -q       # 약 420개, 10초 이내 (node가 있으면 도면 엔진·브라우저 계산 일치, node·Chrome이 있으면 검토 화면 테스트 포함)
```

- 같은 와이파이의 휴대폰으로 보기: `set HOST=0.0.0.0` 후 실행 → `http://<PC IP>:8000`
- `aura/`의 계산을 바꾸면 `python tools/build_static.py`로 브라우저용 데이터를 다시 만듦 (배포 때는 Actions가 자동 실행)
- 요청 해석 정확도: `python tools/eval_parse.py` → 정답표(`tests/data/parse_gold.csv`) 기준 항목별 일치율과 틀린 문장 목록. `--llm`이면 Claude 해석으로 측정

<details>
<summary><b>Claude 연결</b></summary>

주민 의견 수렴 화면의 요청 정리·쉬운 설명·의견 정리에 쓰임. 키가 없으면 규칙으로 동작하고, 도면 연계 화면은 키와 상관없이 같음.

```bash
ant auth login                    # 또는 set ANTHROPIC_API_KEY=...
set AURA_MODEL=claude-opus-5-5    # 기본값. 바꿀 때만
```

- `client.beta.messages.parse` + Pydantic 응답 모델
- 호출·검증이 실패하면 같은 형식을 규칙 해석으로 채움
- 서버로 띄울 때 `ANTHROPIC_API_KEY` 환경변수를 넣으면 Claude로 동작
- 상한 조정: `AURA_LLM_PER_IP_HOUR`, `AURA_LLM_PER_DAY`

</details>

<details>
<summary><b>배포</b></summary>

- **웹 체험판**: `main`에 push하면 `.github/workflows/pages.yml`이 데이터를 만들고 GitHub Pages로 배포
- 도면 연계 화면은 서버 없이 GitHub Pages만으로 동작함
- 주민 의견 수렴의 휴대폰 투표방은 여러 기기의 표를 모을 서버가 필요해서 `server.py`(Render 무료 서버, `render.yaml`)에 저장함. 무료 서버는 15분 동안 접속이 없으면 잠듦

</details>

<details>
<summary><b>시연 영상 녹화</b></summary>

`#tour`를 headless Chrome으로 재생해 1080p MP4로 만듦. Chrome, Node 22 이상 필요.

```bat
.venv\Scripts\python -m pip install imageio-ffmpeg
node tools\record_tour.mjs https://henrypark62.github.io/aura-landscape-mvp/static/resident.html frames 1440 810 1.3334
<ffmpeg> -f concat -safe 0 -i frames\list.txt -vf "fps=30,scale=1920:1080,format=yuv420p" -c:v libx264 -crf 20 tour.mp4
```

- 마지막에 ffmpeg로 실제 파일 길이를 확인 (제출 기준 60초 미만)
- 자막은 `static/tour.js`에서 수정

</details>

<details>
<summary><b>파일 구조</b></summary>


| 파일 | 역할 |
|---|---|
| `static/cad.js` | 도면 엔진: DXF 읽기(R12 cp949·R2000 UTF-8), 여러 장 묶음·외부참조 합치기, 레이어 자동 구분, 수종·규격·층수 표기 읽기, 현장 변경 적용, 충돌 탐지, 기준 검토, 거주자 옵션 추천, 도면별 수정·준공 DXF 쓰기 |
| `static/cadplot.js` | 2D 도면 그리기 (원 설계·수정·준공) |
| `static/site3d.js` | 도면 3D 모형 (Three.js), 층별 시점, 객체 선택 |
| `static/zones.js` | 구획 규칙: 도면에 없는 포장면·차로·주차구획·볼라드·보안등·소방차 전용구역 |
| `static/glb.js` · `static/impostor.js` · `static/models/` | 3D 모형(GLB) 불러오기·거리별 단계, 먼 나무 사진 판, 시설·나무·바닥 모형 |
| `static/field.js` · `field.css` · `index.html` | 메인 화면 3단계, DWG 변환(브라우저), 도면 저장(IndexedDB) |
| `static/sample/set/` · `tools/make_sample_set.py` | 예시 단지 도면 묶음 3장 (가상 단지 120m × 80m) |
| `static/sample/sample_site.dxf` · `tools/make_sample_dxf.py` | 예시 도면 (가상 단지 중앙광장 48m × 32m) |
| `static/resident.html` | 주민 의견 수렴 화면 (아래 `aura/` 계산 사용) |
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
| `tests/cad_check.js` | 도면 엔진 확인 (읽기·충돌·기준·추천·DXF 왕복, 묶음 합치기·도면별 내보내기·인출선 수종 연결) |
| `tests/` | 문서 수치 재현, 한국어 입력, 설문 유형, 양쪽 분산, 투표방 API, 브라우저 계산 일치 |

</details>
