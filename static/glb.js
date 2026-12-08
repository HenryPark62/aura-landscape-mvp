// 조경 에셋 GLB (현대건설 조경 에셋 v3 웹용): 불러오기·크기 맞추기·포장 재질
// 원본(마스터)은 저장소 밖 assets/hdec_v3/models. 여기 파일은 meshopt 형상 압축 + 2K WebP 텍스처 (형상 단순화 없음)
// 불러오는 동안·실패하면 site3d.js의 코드 모형을 그대로 씀
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = new URL('./models/hdec/', import.meta.url).href;
export const FILES = {
  pine: 'HD-TRE-001_pine_specimen', hackberry: 'HD-TRE-002_hackberry_specimen', metasequoia: 'HD-TRE-003_metasequoia',
  multistem: 'HD-TRE-004_multistem_tree', grass: 'HD-GRD-001_ornamental_grass_clump',
  ribbedBench: 'HD-FAC-001_curved_ribbed_bench', portalPergola: 'HD-FAC-002_portal_frame_pergola', slatPavilion: 'HD-FAC-003_slat_gable_pavilion',
  eyePlanter: 'HD-FAC-004_3dp_eye_planter', colonnade: 'HD-FAC-005_circular_colonnade', canopyTeahouse: 'HD-FAC-006_curved_canopy_teahouse',
  archTeahouse: 'HD-FAC-007_arched_two_story_teahouse', glassTeahouse: 'HD-FAC-008_gable_glass_teahouse', waveWall: 'HD-FAC-009_wave_band_wall',
  netTower: 'HD-PLY-001_big_net_playtower', ribbedPlay: 'HD-PLY-002_ribbed_play_sculpture', shadeSail: 'HD-SHD-001_shade_sail',
  boulder: 'HD-ROC-001_boulder', mossyRocks: 'HD-ROC-002_mossy_rock_group', roundBoulder: 'HD-ROC-003_landscape_boulder',
  mirrorPond: 'HD-WAT-001_mirror_pond', cascadeWall: 'HD-WAT-002_cascade_wall_deck', steppedRill: 'HD-WAT-003_linear_stepped_rill',
  rockHill: 'HD-WAT-004_rock_hill_valley',
  gravel: 'HD-PAV-001_gravel_tile', granite: 'HD-PAV-002_granite_paving_tile', lawn: 'HD-PAV-003_lawn_tile',
  epdm: 'HD-PAV-004_epdm_tile', woodDeck: 'HD-PAV-005_wood_deck_tile',
};
const TILE_M = 2;   // 포장 타일 GLB 한 장 = 2m × 2m

let loader = null;
const pending = new Map();
const ready = new Map();   // key → { obj, size } (불러온 뒤 바로 꺼내 쓰기)

// 바닥 중앙을 원점으로 옮기고 크기를 잼. 메시는 그림자를 켜고 공유 표시(정리할 때 지우지 않게)
function prep(gltf) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  root.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  const obj = new THREE.Group(); obj.add(root);
  obj.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.userData.glb = true; } });
  return { obj, size };
}

export function load(key) {
  if (!FILES[key]) return Promise.resolve(null);
  if (!pending.has(key)) {
    loader = loader || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    pending.set(key, loader.loadAsync(`${BASE}${FILES[key]}.glb`)
      .then((g) => { const a = prep(g); ready.set(key, a); return a; })
      .catch((e) => { console.warn('GLB 불러오기 실패', key, e); return null; }));
  }
  return pending.get(key);
}
export const preload = (keys) => Promise.all([...new Set(keys)].map(load));
export const get = (key) => ready.get(key) || null;

// 크기 맞추기. 도면 치수(바닥 w×d, 수목 반지름 r·높이 h)를 넘지 않게
// fit: 'footprint' 비율 유지, 바닥 안에 들어가게 (긴 변 방향을 맞춰 돌림)
//      'stretch'   바닥을 w×d로 꽉 채움 (낮고 평평한 것: 수조 등). 높이는 h 또는 원래 높이
//      'tree'      수관 지름 2r, 높이 h
export function place(key, { w, d, h, r, fit = 'footprint', shadow = true }) {
  const a = get(key); if (!a) return null;
  const o = a.obj.clone(true), { x: sx, y: sy, z: sz } = a.size;
  const g = new THREE.Group(); g.add(o);
  if (fit === 'tree') {
    const k = (2 * r) / Math.max(sx, sz);
    o.scale.set(k, h / sy, k);
  } else {
    const turn = (w >= d) !== (sx >= sz);   // 모형의 긴 변을 바닥의 긴 변에 맞춤
    if (turn) o.rotation.y = Math.PI / 2;
    const mx = turn ? sz : sx, mz = turn ? sx : sz;
    if (fit === 'stretch') { const kx = w / mx, kz = d / mz; o.scale.set(turn ? kz : kx, h ? h / sy : Math.min(kx, kz), turn ? kx : kz); }
    else { const k = Math.min(w / mx, d / mz, h ? h / sy : Infinity); o.scale.setScalar(k); }
  }
  if (!shadow) o.traverse((m) => { if (m.isMesh) m.castShadow = false; });
  return g;
}

// 포장 재질: 타일 GLB의 재질을 복제해 반복. ShapeGeometry의 UV는 도면 미터 좌표라 2m마다 한 장
export function surface(key) {
  const a = get(key); if (!a) return null;
  let src = null; a.obj.traverse((m) => { if (!src && m.isMesh) src = m.material; });
  if (!src) return null;
  const m = src.clone();
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
    if (!m[k]) continue;
    const t = m[k].clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / TILE_M, 1 / TILE_M); t.needsUpdate = true; m[k] = t;
  }
  m.side = THREE.FrontSide;
  return m;
}
