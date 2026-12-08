# 품질 단계 (LOD)

마스터 GLB 하나에서 `tools/make_lods.mjs`가 만든 3단계와 공유 텍스처.

| 단계 | 형상 | 텍스처 | 쓰는 때 |
|---|---|---|---|
| lod0 | 100% | 2048px | 고화질 모드(`?hq=1`, 영상 녹화) 전부, 보통 모드에서 카메라 가까이(약 18m 안) 시설 |
| lod1 | 50% | 1024px | 보통 모드의 수목·바닥 재질, 중간 거리 시설 |
| lod2 | 18% | 512px | 보통 모드에서 시설을 처음 띄울 때, 먼 시설 |

- 텍스처는 `static/models/tex/<내용 해시>.webp` 한 폴더에 모음. 여러 에셋이 같은 화강석·목재를 쓰면 같은 파일을 가리킴 (한 번만 내려받음)
- 보통 모드에서 시설은 lod2로 먼저 보이고, 0.4초마다 카메라 거리를 보고 필요한 단계 하나만 받아서 바꿔 끼움 (`static/glb.js` `updateLods`)
- 잎 카드가 있는 수목은 단순화를 덜 함 (얇은 카드가 뭉개짐)
- 목록: `index.json` (단계별 삼각형 수, 형상 용량 KB, 텍스처 파일)

다시 만들기 (마스터는 저장소 밖):
```
npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
node tools/make_lods.mjs ../assets/kr_v1/models ../assets/hdec_v3/models
```
