// 도면 묶음(DXF) → 도면 모델 JSON (지형 맞추기용: 범위·대지 경계·건물 외곽선·문자)
//   node tools/dump_model.js <out.json> <a.dxf> [b.dxf ...]
// DWG는 먼저 DXF로 바꿔서 넣음. 결과에는 도면 좌표가 들어 있으므로 공개 저장소 밖에 둠
const fs = require('node:fs');
const path = require('node:path');
const C = require('../static/cad.js');

const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) { console.error('사용: node tools/dump_model.js <out.json> <a.dxf> [b.dxf ...]'); process.exit(2); }
const { model } = C.loadSet(files.map((f) => ({ name: path.basename(f), input: fs.readFileSync(f) })));
fs.writeFileSync(out, JSON.stringify({
  ext: model.ext, boundary: model.boundary,
  areas: model.areas.filter((a) => a.cls === 'building' || a.cls === 'boundary').map((a) => ({ cls: a.cls, pts: a.pts })),
  texts: model.texts.filter((t) => !t.leader).map((t) => ({ s: t.s, x: t.x, y: t.y })),
}));
console.log(`건물 ${model.areas.filter((a) => a.cls === 'building').length}동, 문자 ${model.texts.length}개 → ${out}`);
