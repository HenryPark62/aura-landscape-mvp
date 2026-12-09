// 품질 단계(LOD) 만들기: 마스터 GLB 하나 → 3단계 + 공유 텍스처
//
//   node tools/make_lods.mjs <마스터 폴더|파일>... [--only 키,키]
//   예) node tools/make_lods.mjs "../assets/kr_v1/models" "../assets/hdec_v3/models"
//
// 결과
//   static/models/lod/<키>/lod0.gltf·lod1.gltf·lod2.gltf (+ .bin)   형상 100% / 50% / 18%
//   static/models/tex/<해시>.webp                                    텍스처 (2048 / 1024 / 512px)
//   static/models/lod/index.json                                     키 → 단계별 삼각형 수·용량·텍스처
//
// - 텍스처는 내용 해시로 이름을 붙여 한 폴더에 모음: 여러 에셋이 같은 화강석·목재를 쓰면 파일 하나를 같이 씀 (한 번만 내려받음)
// - 형상은 meshopt 압축, 단순화는 meshoptimizer (잎 카드처럼 얇은 면은 단순화 비율을 덜 줄임)
// - 마스터는 저장소 밖(assets/kr_v1/models, assets/hdec_v3/models)에 두고 고치지 않음
// - 필요: Node 22 이상, npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt, textureCompress, resample, flatten, join as joinPrims, sparse } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = process.env.AURA_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), '..');   // 패키지를 다른 폴더에 설치했으면 거기로 복사해 돌리고 AURA_ROOT로 저장소를 지정
const OUT = join(ROOT, 'static', 'models', 'lod'), TEX = join(ROOT, 'static', 'models', 'tex');
const LEVELS = [{ ratio: 1, px: 2048 }, { ratio: 0.5, px: 1024 }, { ratio: 0.18, px: 512 }];

// 앱이 쓰는 에셋만 (키: 마스터 파일 이름에서 .glb를 뺀 것)
const USED = new Set([
  'KR-PLY-001_play_tower', 'KR-WAT-001_reflecting_pool', 'KR-FAC-001_cafe_pavilion', 'KR-LGT-001_security_lamp', 'KR-FAC-005_recycle_house',
  'KR-GTE-001_vehicle_gate', 'KR-GTE-002_pedestrian_gate', 'KR-FAC-009_guard_house', 'KR-PRK-001_parking_entrance', 'KR-WAL-001_noise_barrier',
  'KR-FAC-002_flat_shelter', 'KR-FAC-003_frame_bench', 'KR-FAC-004_planter_box', 'KR-FAC-006_vent_box', 'KR-FAC-007_bollard_steel', 'KR-FAC-008_bollard_stone', 'KR-PLY-002_boat_play', 'KR-PLY-003_spring_rider', 'KR-FAC-010_bollard_sleeve', 'KR-PRK-002_parking_wall_entrance', 'KR-GTE-003_car_barrier', 'KR-FIT-001_shoulder_wheel', 'KR-FIT-002_waist_twister', 'KR-FIT-003_chest_press', 'KR-FIT-004_wave_board', 'KR-FIT-005_air_walker', 'KR-FAC-011_table_set', 'KR-FAC-012_bench_back', 'KR-FAC-013_seat_wall', 'KR-FAC-014_round_planter', 'KR-FAC-015_kids_station',
  'HD-TRE-001_pine_specimen', 'HD-TRE-002_hackberry_specimen', 'HD-TRE-003_metasequoia', 'HD-TRE-004_multistem_tree', 'HD-GRD-001_ornamental_grass_clump',
  'HD-SHD-001_shade_sail', 'HD-WAT-001_mirror_pond', 'HD-ROC-001_boulder', 'HD-PAV-002_granite_paving_tile', 'HD-PAV-003_lawn_tile', 'HD-PAV-005_wood_deck_tile',
]);

const args = process.argv.slice(2), oi = args.indexOf('--only');
const only = oi >= 0 ? new Set(args[oi + 1].split(',')) : null;
const inputs = args.filter((a, i) => !a.startsWith('--') && (oi < 0 || i !== oi + 1)).flatMap((p) => statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.glb')).map((f) => join(p, f)) : [p]);

await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptEncoder });
mkdirSync(OUT, { recursive: true }); mkdirSync(TEX, { recursive: true });
const indexPath = join(OUT, 'index.json'), index = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : {};
const kb = (b) => Math.round(b / 1024);

for (const file of inputs) {
  const key = basename(file, '.glb');
  if (!USED.has(key) || (only && !only.has(key))) continue;
  const entry = { levels: [] };
  for (const [li, L] of LEVELS.entries()) {
    const doc = await io.read(file);
    const cards = doc.getRoot().listMaterials().some((m) => m.getAlphaMode() === 'MASK');   // 잎 카드가 있으면 덜 줄임
    const ratio = L.ratio === 1 ? 1 : cards ? Math.min(1, L.ratio * 1.8) : L.ratio;
    await doc.transform(dedup(), flatten(), joinPrims(), weld(), ...(ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: li === 1 ? 0.002 : 0.01 })] : []),
      resample(), prune(), sparse(),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [L.px, L.px], quality: li === 0 ? 88 : 82 }));
    // 텍스처: 내용 해시 이름으로 공유 폴더에 (같은 그림이면 같은 파일)
    const texNames = [];
    for (const t of doc.getRoot().listTextures()) {
      const img = t.getImage(); if (!img) continue;
      const name = `${createHash('sha1').update(img).digest('hex').slice(0, 16)}.webp`;
      if (!existsSync(join(TEX, name))) writeFileSync(join(TEX, name), img);
      t.setURI(`../../tex/${name}`); texNames.push(name);
    }
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    const dir = join(OUT, key); mkdirSync(dir, { recursive: true });
    const { json, resources } = await io.writeJSON(doc, { basename: `lod${li}` });
    // 텍스처는 공유 폴더에 이미 씀: 여기서는 .gltf와 .bin만
    let bytes = 0;
    for (const [uri, data] of Object.entries(resources)) { if (uri.startsWith('../../tex/')) continue; writeFileSync(join(dir, uri), data); bytes += data.byteLength; }
    const js = JSON.stringify(json); writeFileSync(join(dir, `lod${li}.gltf`), js); bytes += js.length;
    let tris = 0;
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const ix = p.getIndices(); tris += (ix ? ix.getCount() : p.getAttribute('POSITION').getCount()) / 3; }
    entry.levels.push({ tris: Math.round(tris), kb: kb(bytes), tex: [...new Set(texNames)] });
  }
  index[key] = entry;
  const L = entry.levels; console.log(`${key.padEnd(36)} 삼각형 ${L.map((l) => l.tris).join(' / ')}  형상 ${L.map((l) => l.kb + 'K').join(' / ')}  텍스처 ${L[0].tex.length}장`);
}
writeFileSync(indexPath, JSON.stringify(index, null, 1) + '\n');
const texFiles = readdirSync(TEX); const texKB = texFiles.reduce((s, f) => s + statSync(join(TEX, f)).size, 0) / 1024;
console.log(`공유 텍스처 ${texFiles.length}장, ${Math.round(texKB)}KB`);
