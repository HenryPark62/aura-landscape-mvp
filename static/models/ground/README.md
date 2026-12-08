# 바닥·식재 재질

한국 아파트 단지 바닥과 식재 재질 14종. `tools/make_ground.py`가 코드로 그린 텍스처 (사진 없음, 고정 시드).

| 키 | 용도 | 타일 |
|---|---|---|
| block_beige | **보도 기본**: 베이지·연분홍 콘크리트 블록 (일자, 실제 신축 단지 로드뷰 참고) | 1.6m |
| block_dots | 동 가까이 보행로: 짙은 회색 블록 + 흰·베이지·주황 흩뿌림 | 1.6m |
| play_teal | 놀이터 탄성포장 (청록 + 원형 무늬) | 6m |
| grassblock | 잔디블록 (지상주차장 주차면, 분리수거장 앞) | 1.2m |
| red_pave | 단지 내 도로 보행 우선 구간 적색 포장 | 1.2m |
| turf | 운동시설 인조잔디 | 0.8m |
| clay | 점토블록 보도 (적갈색 혼합, 90도 헤링본, 200×100mm) | 1.6m |
| block_gray | 콘크리트 인터로킹 블록 (회색, 일자 엇갈림) | 1.6m |
| curb | 화강석 경계석 (포장 가장자리 띠) | 1m |
| rubber_green·orange·blue | 놀이터·운동시설 탄성포장 (고무칩) | 1m |
| asphalt | 비상차로·지상주차장 | 1.2m |
| hedge | 둥글게 다듬은 관목 잎면 (수종별로 색을 곱함) | 0.8m |
| groundcover | 맥문동 지피 | 1.2m |
| mulch | 관목 밑 바크 멀칭 | 1m |

- 파일: `<키>_c.webp` 색, `<키>_n.webp` 노멀. `ground.json`에 타일 크기·거칠기
- 치수와 색은 흔히 쓰는 규격을 따른 추정. 현장 사진을 받으면 색·깔기 방식을 고침
- 다시 만들기: `python tools/make_ground.py` (numpy, pillow). 일부만: `python tools/make_ground.py block_beige turf`
