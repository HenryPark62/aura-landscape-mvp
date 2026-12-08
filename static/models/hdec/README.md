# 조경 에셋 (웹용)

현대건설 단지 조경 요소 29종 3D 모형 v3의 웹용 묶음. `static/glb.js`가 불러 `static/site3d.js`의 도면 3D에 씀.

- 형식: glTF 2.0 (.glb), 단위 m, Y축 위. `EXT_meshopt_compression`(형상 압축), `EXT_texture_webp`(2K 텍스처). 형상 단순화는 하지 않음
- 목록: `catalog.json` (ID, 이름, 분류, 설계 크기, 삼각형 수, 제작 방식, 추정한 부분)
- 마스터(무압축 PNG 텍스처)·Blender 원본·참고 사진은 저장소에 넣지 않음

## 다시 만들기

```
npx @gltf-transform/cli optimize <마스터>.glb <웹용>.glb --compress meshopt --texture-compress webp --texture-size 2048 --simplify false
```
(Node 22 이상)

## 앱에서 쓰는 곳

| 도면 객체 | 모형 |
|---|---|
| 낙엽교목 | 수고 7m 이상 팽나무(TRE-002), 그 아래 다간형 교목(TRE-004). 수종 이름에 메타세쿼이아·낙우송이 있으면 TRE-003 |
| 상록교목 | 소나무(TRE-001) |
| 관목 중 억새·수크령 등 그래스 | 그래스 군식(GRD-001) |
| 파고라 / 그늘막 / 놀이시설 / 연못 / 암반 | FAC-003 / SHD-001 / PLY-002 / WAT-001 / ROC-001 |
| 바닥 포장 / 탄성 포장 / 식재지 | PAV-002 화강석 / PAV-004 탄성 고무칩 / PAV-003 잔디 (재질만 꺼내 2m마다 반복) |

크기는 도면 치수를 넘지 않게 맞춤 (수목: 수관 지름 2r·수고, 시설: 바닥 w×d 안에 비율 유지). 충돌 판정은 도면 치수로 함.

## 라이선스와 출처

- 텍스처: Poly Haven, ambientCG (CC0)
- 일부 경관석 형상: Poly Haven (CC0)
- 시설물·수경·놀이시설 형상, 수목 가지 골격과 가지 카드: 자체 제작
- 형태는 현대건설 보도 사진을 참고했으며 사진 자체는 쓰지 않음. 작가 작품·디자이너 가구·브랜드 로고는 모델링하지 않음
