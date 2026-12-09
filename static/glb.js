// 조경 에셋 GLB: 불러오기·크기 맞추기·포장 재질·품질 단계(LOD)
// 원본(마스터)은 저장소 밖 assets/hdec_v3/models, assets/kr_v1/models
// 품질 단계 (tools/make_lods.mjs): static/models/lod/<키>/lod0·1·2.gltf + 공유 텍스처 static/models/tex/
//   lod0 형상 100% + 2K, lod1 50% + 1K, lod2 18% + 512px. 같은 텍스처는 파일 하나를 여러 에셋이 같이 씀
//   고화질(영상 녹화): 모두 lod0. 보통: 시설은 lod2로 먼저 띄우고 카메라가 가까이 가면 그 시설만 lod1·lod0을 받음 (THREE.LOD)
//   수목·바닥 재질은 lod1 (인스턴싱이라 거리별로 바꾸지 않음)
// 단계 파일이 없는 에셋은 예전 단일 GLB(static/models/hdec, static/models/kr)를 씀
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
const ready = new Map();   // key → { obj, size } (불러온 뒤 바로 꺼내 쓰기). 단계가 있는 에셋은 'key#단계'
THREE.Cache.enabled = true;   // 같은 텍스처 주소는 한 번만 받음

// ---------- 품질 단계
const LOD_BASE = new URL('./models/lod/', import.meta.url).href;
let lodIndex = null, lodIndexP = null, HQ = false;
export function setQuality(hq) { HQ = !!hq; }
function loadLodIndex() {
  lodIndexP = lodIndexP || fetch(`${LOD_BASE}index.json`).then((r) => (r.ok ? r.json() : {})).then((j) => { lodIndex = j; return j; }).catch(() => { lodIndex = {}; return lodIndex; });
  return lodIndexP;
}
const masterOf = (key) => key.startsWith('kr:') ? key.slice(3) : FILES[key] || null;
const STATIC_LEVEL = new Set(['pine', 'hackberry', 'metasequoia', 'multistem', 'lawn', 'granite', 'woodDeck', 'gravel', 'epdm']);   // 수목(인스턴싱)·바닥 재질
const hasLods = (key) => !!(lodIndex && lodIndex[masterOf(key)]);
// 처음 받는 단계: 수목·바닥 재질은 화면 어디서나 보여 고화질이면 바로 최고 단계. 시설은 고화질도 1K(1단계)로 먼저 열고 가까워지면 2K
// (고화질 첫 진입 데이터 약 36MB → 줄임. 휴대폰·저화질은 그대로 2단계부터)
const firstLevel = (key) => STATIC_LEVEL.has(key) ? (HQ ? 0 : 1) : HQ ? 1 : 2;
function loadLevel(key, lv) {
  const id = `${key}#${lv}`;
  if (!pending.has(id)) {
    loader = loader || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    pending.set(id, loader.loadAsync(`${LOD_BASE}${masterOf(key)}/lod${lv}.gltf`).then((g) => { const a = prep(g); a.level = lv; ready.set(id, a); return a; })
      .catch((e) => { console.warn('품질 단계 불러오기 실패', id, e); return null; }));
  }
  return pending.get(id);
}
// 지금 가진 가장 좋은 단계 (작은 번호)
function best(key) { for (const lv of [0, 1, 2]) { const a = ready.get(`${key}#${lv}`); if (a) return a; } return null; }

// 바닥 중앙을 원점으로 옮기고 크기를 잼. 메시는 그림자를 켜고 공유 표시(정리할 때 지우지 않게)
// keepOrigin: 원점(줄기 밑동)을 그대로 두고, 폭은 원점에서 가장 먼 가지까지의 두 배로 잼 (수목 형상)
// 지면 구멍: 재질 이름이 kr_hole인 판(지하주차장 경사로 등)은 보이지 않게 스텐실에 1만 씀. 지면판은 1인 곳을 그리지 않음 (site3d holeTest)
// 구멍이 있는 모형은 땅 밑으로 내려가는 부분이 있으므로 높이 원점(지면 0)을 그대로 둠
export const HOLE_REF = 1;
let holeMat = null;
const holeMaterial = () => holeMat || (holeMat = new THREE.MeshBasicMaterial({
  colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: HOLE_REF,
  stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp,
}));
function prep(gltf, keepOrigin = false) {
  const root = gltf.scene;
  let hole = false;
  root.traverse((m) => { if (m.isMesh && m.material && m.material.name === 'kr_hole') { m.material = holeMaterial(); m.renderOrder = -10; m.userData.hole = true; hole = true; } });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(); root.traverse((m) => { if (m.isMesh && !m.userData.hole) box.expandByObject(m); });
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  if (keepOrigin) { size.x = size.z = 2 * Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z); size.y = box.max.y; }
  else root.position.sub(new THREE.Vector3(c.x, hole ? 0 : box.min.y, c.z));
  if (hole) size.y = box.max.y;   // 땅 위 높이만
  const obj = new THREE.Group(); obj.add(root);
  obj.traverse((m) => { if (m.isMesh) { m.castShadow = !m.userData.hole; m.receiveShadow = !m.userData.hole; m.userData.glb = true; } });
  return { obj, size, hole };
}

// ---------- 수종별 형상 (tools/make_trees.py): 형상만 있는 GLB + 위 수목 4종에서 빌린 재질. 키는 'tree:<수종>'
const TREE_BASE = new URL('./models/trees/', import.meta.url).href;
let species = null, speciesP = null;
export function loadSpecies() {
  speciesP = speciesP || fetch(`${TREE_BASE}species.json`).then((r) => r.json()).then((j) => { species = j; return j; }).catch((e) => { console.warn('수종 목록을 못 읽음', e); species = {}; return species; });
  return speciesP;
}
// 도면 수종 이름 → 'tree:<수종>' (목록을 아직 못 읽었거나 없는 수종이면 null)
export function speciesKey(label) {
  if (!species || !label) return null;
  for (const [k, e] of Object.entries(species)) if (e.names.some((n) => label.includes(n))) return `tree:${k}`;
  return null;
}
const matOf = (asset, re) => { let m = null; asset.obj.traverse((q) => { if (!m && q.isMesh && re.test(q.material.name || q.name)) m = q.material; }); return m; };
async function loadTree(key) {
  const sp = (await loadSpecies())[key.slice(5)]; if (!sp) return null;
  await loadLodIndex();
  const [g, bark, card] = await Promise.all([loader.loadAsync(`${TREE_BASE}${sp.file}.glb`), load(sp.bark), load(sp.card)]);
  if (!bark || !card) return null;
  const leaf = matOf(card, /card/i).clone(); leaf.color.setRGB(sp.tint[0], sp.tint[1], sp.tint[2]); leaf.name = `card_${key.slice(5)}`;
  const wood = matOf(bark, /bark/i);
  g.scene.traverse((m) => { if (m.isMesh) m.material = /card/i.test(m.name) ? leaf : wood; });
  return prep(g, true);
}

// ---------- 바닥·식재 재질 (tools/make_ground.py): 키는 'ground:<이름>'. 색·노멀 텍스처 한 쌍 + 타일 크기(m)
const GROUND_BASE = new URL('./models/ground/', import.meta.url).href;
let groundMeta = null;
async function loadGround(key) {
  groundMeta = groundMeta || fetch(`${GROUND_BASE}ground.json`).then((r) => r.json());
  const meta = (await groundMeta)[key.slice(7)]; if (!meta) return null;
  const tl = new THREE.TextureLoader(), name = key.slice(7);
  const sfx = HQ ? '' : '_s';   // 휴대폰·저화질: 512px 판 (tools/make_ground.py small)
  const [map, normal] = await Promise.all([tl.loadAsync(`${GROUND_BASE}${name}_c${sfx}.webp`), tl.loadAsync(`${GROUND_BASE}${name}_n${sfx}.webp`)]);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { ground: true, map, normal, meta, obj: new THREE.Group(), size: new THREE.Vector3(1, 1, 1) };
}
// 재질 하나 만들기 (매번 새것: 화면을 닫을 때 지워도 다른 화면에 영향 없음). tint: 색에 곱함, scale: 타일을 몇 배로 볼지
export function groundMat(key, { tint = 1, repeat = null, scale = 1 } = {}) {
  const a = get(key); if (!a || !a.ground) return null;
  const k = repeat || 1 / (a.meta.tile * scale);
  const map = a.map.clone(), normal = a.normal.clone();
  for (const t of [map, normal]) { t.repeat.set(k, k); t.needsUpdate = true; }
  const m = new THREE.MeshStandardMaterial({ map, normalMap: normal, roughness: a.meta.rough, metalness: 0 });
  if (Array.isArray(tint)) m.color.setRGB(tint[0], tint[1], tint[2]); else m.color.setScalar(tint);
  if (a.meta.blocks) blockColors(m, a.meta);
  return m;
}
// 블록 포장: 텍스처는 회색 블록(줄눈·결)만 담고, 블록 색은 블록 자리(미터 좌표의 줄·칸)를 해시해 팔레트에서 뽑음
// → 타일(1.6m)마다 같은 색 배열이 되풀이되지 않음. 일자 엇갈림 깔기(블록 2u×u, 홀수 줄은 u만큼 밀림: tools/make_ground.py pavers)
function blockColors(m, meta) {
  const B = meta.blocks, n = Math.min(8, B.palette.length), tot = B.palette.slice(0, n).reduce((s, p) => s + p[3], 0), c = new THREE.Color();
  const base = c.setRGB(B.base / 255, B.base / 255, B.base / 255, THREE.SRGBColorSpace).r, pal = [], cum = []; let acc = 0;
  for (let i = 0; i < 8; i++) { const p = B.palette[Math.min(i, n - 1)]; c.setRGB(p[0] / 255, p[1] / 255, p[2] / 255, THREE.SRGBColorSpace); pal.push(new THREE.Vector3(c.r / base, c.g / base, c.b / base)); acc += i < n ? p[3] / tot : 0; cum.push(i < n - 1 ? acc : 2); }
  m.onBeforeCompile = (sh) => {
    const avg = new THREE.Vector3(); for (let i = 0; i < n; i++) avg.addScaledVector(pal[i], B.palette[i][3] / tot);
    Object.assign(sh.uniforms, { uBlkTile: { value: meta.tile }, uBlkU: { value: B.unit }, uBlkPal: { value: pal }, uBlkCum: { value: cum }, uBlkAvg: { value: avg } });
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uBlkTile; uniform float uBlkU; uniform vec3 uBlkPal[8]; uniform float uBlkCum[8]; uniform vec3 uBlkAvg;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 bm = vMapUv * uBlkTile;
        float brow = floor(-bm.y / uBlkU), bcol = floor((bm.x - mod(brow, 2.0) * uBlkU) / (2.0 * uBlkU));
        float bh = fract(sin(dot(vec2(bcol, brow), vec2(127.1, 311.7))) * 43758.5453), bv = fract(sin(dot(vec2(bcol, brow), vec2(269.5, 183.3))) * 43758.5453);
        vec3 bc = uBlkPal[7];
        for (int i = 6; i >= 0; i--) if (bh < uBlkCum[i]) bc = uBlkPal[i];
        float bfw = max(fwidth(bm.x), fwidth(bm.y));   // 화소 하나가 덮는 길이: 블록보다 커지면 평균색으로 (멀리서 자글거림 방지)
        diffuseColor.rgb *= mix(bc * (0.9 + 0.18 * bv), uBlkAvg, smoothstep(uBlkU * 0.35, uBlkU * 1.6, bfw));
      }`);
  };
  m.customProgramCacheKey = () => 'blk2';
}

// ---------- 한국 신축 단지 시설 (tools/make_kr_assets.py): 키는 'kr:<ID_slug>'
const KR_BASE = new URL('./models/kr/', import.meta.url).href;

export function load(key) {
  if (!lodIndex && (key.startsWith('kr:') || FILES[key])) return loadLodIndex().then(() => load(key));   // 단계 목록을 먼저 읽음
  if (hasLods(key)) return loadLevel(key, firstLevel(key));
  if (key.startsWith('kr:')) {
    if (!pending.has(key)) {
      loader = loader || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      pending.set(key, loader.loadAsync(`${KR_BASE}${key.slice(3)}.glb`).then((g) => { const a = prep(g); ready.set(key, a); return a; }).catch((e) => { console.warn('KR 에셋 불러오기 실패', key, e); return null; }));
    }
    return pending.get(key);
  }
  if (key.startsWith('ground:')) {
    if (!pending.has(key)) pending.set(key, loadGround(key).then((a) => { if (a) ready.set(key, a); return a; }).catch((e) => { console.warn('바닥 재질 불러오기 실패', key, e); return null; }));
    return pending.get(key);
  }
  if (key.startsWith('tree:')) {
    if (!pending.has(key)) {
      loader = loader || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      pending.set(key, loadTree(key).then((a) => { if (a) ready.set(key, a); return a; }).catch((e) => { console.warn('수종 형상 불러오기 실패', key, e); return null; }));
    }
    return pending.get(key);
  }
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
export const get = (key) => (hasLods(key) ? best(key) : ready.get(key)) || null;

// 크기 맞추기. 도면 치수(바닥 w×d, 수목 반지름 r·높이 h)를 넘지 않게
// fit: 'footprint' 비율 유지, 바닥 안에 들어가게 (긴 변 방향을 맞춰 돌림)
//      'stretch'   바닥을 w×d로 꽉 채움 (낮고 평평한 것: 수조 등). 높이는 h 또는 원래 높이
//      'tree'      수관 지름 2r, 높이 h
// fit 'native': 실제 크기 그대로 (보안등·볼라드처럼 도면 기호 크기가 모형 크기와 다른 것). maxScale: 바닥에 맞출 때 키우는 한도
export function place(key, opts) {
  const a = get(key); if (!a) return null;
  const g = new THREE.Group();
  if (!hasLods(key) || STATIC_LEVEL.has(key)) { g.add(fitted(a, opts)); return g; }
  // 시설: 거리별 단계. 가진 단계로 먼저 채우고, 가까워지면 더 좋은 단계를 받아 끼움 (updateLods)
  const lod = new THREE.LOD(), span = Math.max(a.size.x, a.size.y, a.size.z);
  const near = Math.max(18, span * 3), far = Math.max(45, span * 7);
  lod.userData = { key, opts, near, far, have: new Set() };
  for (const lv of [0, 1, 2]) { const al = ready.get(`${key}#${lv}`); if (al) addLevel(lod, al, lv); }
  g.add(lod); lods.add(lod);
  return g;
}
const lods = new Set();   // 화면에 있는 시설 LOD (다시 그리면 비움)
const DIST = (lod, lv) => [0, lod.userData.near, lod.userData.far][lv];
// 3D 화면에 알림: 품질 단계가 바뀌어 다시 그려야 함 (필요할 때만 그리기·고정 그림자)
let changed = null;
export function onChange(f) { changed = f; }
function addLevel(lod, a, lv) {
  if (lod.userData.have.has(lv)) return;
  const o = fitted(a, lod.userData.opts); o.userData.lv = lv;
  lod.addLevel(o, DIST(lod, lv)); lod.userData.have.add(lv);
  // 가진 단계 중 가장 좋은 것은 거리 0부터 보이게 (나머지는 단계별 거리부터). THREE.LOD는 거리 순으로 정렬돼 있어야 함
  const bestLv = Math.min(...lod.userData.have);
  lod.levels.forEach((L) => { L.distance = L.object.userData.lv === bestLv ? 0 : DIST(lod, L.object.userData.lv); });
  lod.levels.sort((x, y) => x.distance - y.distance);
  if (changed) changed();
}
export function clearLods() { lods.clear(); }
// 카메라 위치로 필요한 단계를 정해 받음 (화면 그리기 사이에 가끔 부름)
const _wp = new THREE.Vector3();
export function updateLods(camera) {
  for (const lod of lods) {
    if (!lod.parent) { lods.delete(lod); continue; }
    lod.getWorldPosition(_wp); const d = _wp.distanceTo(camera.position), u = lod.userData;
    const want = d < u.near ? 0 : d < u.far || HQ ? 1 : 2;   // 고화질은 멀어도 1단계 아래로 내리지 않음
    if (u.have.has(want) || pending.has(`${u.key}#${want}`) && !ready.get(`${u.key}#${want}`)) continue;   // 이미 있거나 받는 중
    const al = ready.get(`${u.key}#${want}`);   // 필요한 단계 하나만 받음 (중간 단계는 건너뜀)
    if (al) addLevel(lod, al, want); else loadLevel(u.key, want).then((x) => { if (x && lod.parent) addLevel(lod, x, want); });
  }
}
function fitted(a, { w, d, h, r, fit = 'footprint', shadow = true, maxScale = Infinity }) {
  const o = a.obj.clone(true), { x: sx, y: sy, z: sz } = a.size;
  if (fit === 'native') {
    // 그대로
  } else if (fit === 'tree') {
    const k = (2 * r) / Math.max(sx, sz);
    o.scale.set(k, h / sy, k);
  } else {
    const turn = (w >= d) !== (sx >= sz);   // 모형의 긴 변을 바닥의 긴 변에 맞춤
    if (turn) o.rotation.y = Math.PI / 2;
    const mx = turn ? sz : sx, mz = turn ? sx : sz;
    if (fit === 'stretch') { const kx = w / mx, kz = d / mz; o.scale.set(turn ? kz : kx, h ? h / sy : Math.min(kx, kz), turn ? kx : kz); }
    else { const k = Math.min(w / mx, d / mz, h ? h / sy : Infinity, maxScale); o.scale.setScalar(k); }
  }
  if (!shadow) o.traverse((m) => { if (m.isMesh) m.castShadow = false; });
  return o;
}

// 포장 재질: 타일 GLB의 재질을 복제해 반복. ShapeGeometry의 UV는 도면 미터 좌표라 2m마다 한 장
export function surface(key) {
  const a = get(key); if (!a) return null;
  if (a.ground) return groundMat(key);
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

// 같은 모형 여러 개를 한 번에 그림 (수목). items: [{ x, z, r 수관 반지름, h 높이, yaw }] → InstancedMesh 묶음
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
export function instanced(key, items, { shadow = true } = {}) {
  const a = get(key); if (!a || !items.length) return null;
  const g = new THREE.Group(), span = Math.max(a.size.x, a.size.z);
  a.obj.updateMatrixWorld(true);
  a.obj.traverse((src) => {
    if (!src.isMesh) return;
    const im = new THREE.InstancedMesh(src.geometry, src.material, items.length);
    items.forEach((it, i) => {
      const k = (2 * it.r) / span;
      _m.compose(_p.set(it.x, it.y || 0, it.z), _q.setFromAxisAngle(_up, it.yaw || 0), _s.set(k, it.h / a.size.y, k)).multiply(src.matrixWorld);
      im.setMatrixAt(i, _m);
    });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
    im.castShadow = shadow; im.receiveShadow = true; im.userData.glb = true; im.userData.src = src.matrixWorld.clone();
    g.add(im);
  });
  // 보일 나무만 채우기 (가까운 나무만 원본으로 그릴 때): idx = items 번호들
  g.userData.setIdx = (idx) => g.children.forEach((im) => {
    idx.forEach((j, i) => { const it = items[j], k = (2 * it.r) / span; _m.compose(_p.set(it.x, it.y || 0, it.z), _q.setFromAxisAngle(_up, it.yaw || 0), _s.set(k, it.h / a.size.y, k)).multiply(im.userData.src); im.setMatrixAt(i, _m); });
    im.count = idx.length; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
  });
  return g;
}
