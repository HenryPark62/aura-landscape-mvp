// 도면 3D: DXF에서 읽은 조경 객체를 실제 치수(m)로 세운 단순 모형
// 도면 (x, y) → 장면 (X, Z) = (x - cx, cy - y). 북쪽이 화면 안쪽(-Z)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as GLB from './glb.js';
import * as Zones from './zones.js';
import * as Roads from './roads.js';
import * as Walk from './walknet.js';
import { analysisLayer } from './analysis-layer.js';
import { buildLayout, KIND, buildingInfo, treeDimensions, extraTrees } from './site-layout.js';
import * as Imp from './impostor.js';
import * as Terrain from './terrain.js';
import * as Cars from './cars.js';
import * as Facade from './facade.js';

// 화질: 고화질(HQ)은 그림자 4K·앰비언트 오클루전(GTAO)·멀티샘플. 발표 영상 녹화는 ?hq=1, 끄기는 ?hq=0
// 기본: 터치 위주 기기(휴대폰·태블릿)는 끄고 PC는 켬
export function highQuality() {
  const q = new URLSearchParams(location.search).get('hq');
  if (q === '1') return true;
  if (q === '0') return false;
  return !(window.matchMedia && matchMedia('(pointer: coarse)').matches);
}

const C = {
  sky: 0xf3f8f1, ground: 0xe9efe5, site: 0xf4f7f0, lawn: 0xd9eccf, planting: 0xc7e4bb, hedge: 0x6fae62,
  paving: 0xe6e8e3, rubber: 0xe9b9a0, building: 0xf1f0ea, buildingEdge: 0xc9ccc4, trunk: 0x7d5c3e,
  leaf: [0x86c97f, 0x97d38e, 0x77bd73], conifer: [0x4f8f5a, 0x5a9c63], shrub: 0x7cbf72,
  wood: 0xb58a5c, post: 0x8c6238, metal: 0x6f7a74, obstacle: 0xb0306a, conflict: 0xc14828, select: 0x2e7d3a, ghost: 0x9aa19b,
};
const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };

const LABEL_LAYER = 1;
// 소방차 전용구역 노면 그림 (w×d m). 같은 크기는 한 번만 그림
const fireTexCache = new Map();
function fireTex(w, d) {
  const key = `${w}x${d}`; if (fireTexCache.has(key)) return fireTexCache.get(key);
  const px = 64, c = document.createElement('canvas'); c.width = Math.round(w * px); c.height = Math.round(d * px);
  const g = c.getContext('2d'), Y = '#f2c230', b = 0.3 * px;
  g.save(); g.beginPath(); g.rect(0, 0, c.width, c.height); g.rect(b, b, c.width - 2 * b, c.height - 2 * b); g.clip('evenodd');
  g.strokeStyle = Y; g.lineWidth = 0.3 * px * 0.7; for (let x = -c.height; x < c.width + c.height; x += 0.5 * px) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + c.height, c.height); g.stroke(); }
  g.restore(); g.strokeStyle = Y; g.lineWidth = 4; g.strokeRect(2, 2, c.width - 4, c.height - 4); g.strokeRect(b, b, c.width - 2 * b, c.height - 2 * b);
  g.fillStyle = '#f4f1ea'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.round(Math.min(c.width * 0.42, 2.2 * px))}px Pretendard, sans-serif`; g.fillText('P', c.width / 2, c.height * 0.34);
  g.font = `800 ${Math.round(Math.min(c.width * 0.13, 0.75 * px))}px Pretendard, sans-serif`; g.fillText('소방차', c.width / 2, c.height * 0.6); g.fillText('전용', c.width / 2, c.height * 0.72);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; fireTexCache.set(key, t); return t;
}
function label(text, edge = '#4a5a4e') {
  const cw = Math.max(128, 34 * text.length + 32);
  const c = document.createElement('canvas'); c.width = cw; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,.94)'; g.beginPath(); g.roundRect(4, 8, cw - 8, 48, 10); g.fill();
  g.strokeStyle = edge; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#18201b'; g.font = '700 30px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, cw / 2, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(cw / 64 * 0.7, 0.7, 1); sp.renderOrder = 10;
  sp.layers.set(LABEL_LAYER);   // 이름표는 장면·AO와 따로 맨 위에 그림 (AO가 이름표에 그늘을 그리지 않게)
  return sp;
}

export function mount(el, opts0) {
  const { model, conflicts = [], selected = null, onPick = null, onHover = null } = opts0;
  const [ex0, ey0, ex1, ey1] = model.ext;
  const cx = (ex0 + ex1) / 2, cy = (ey0 + ey1) / 2, SW = ex1 - ex0, SH = ey1 - ey0, R = Math.max(SW, SH);
  const P = (x, y) => [x - cx, cy - y];
  // 지형 (terrain.js): 앵커 높이 격자 > 도면 표고 문자 > 평지. 장면 높이 0 = 대지 평균 높이. TY(X, Z) = 장면 좌표의 땅 높이
  const TER = Terrain.build(model, opts0.anchors || null);
  el.__terrain = TER ? { src: TER.src, base: Math.round(TER.base * 10) / 10, min: Math.round(TER.min * 10) / 10, max: Math.round(TER.max * 10) / 10 } : null;
  const TY = TER ? (X, Z) => TER.at(X + cx, cy - Z) - TER.base : () => 0;
  // 땅 기울기로 법선 (평평한 판을 땅에 맞춰 휠 때 빛이 비탈을 따라 들게)
  const tyNormal = (X, Z, out) => { const e = 1.0, gx = (TY(X + e, Z) - TY(X - e, Z)) / (2 * e), gz = (TY(X, Z + e) - TY(X, Z - e)) / (2 * e); return out.set(-gx, 1, -gz).normalize(); };

  const HQ = highQuality();
  GLB.setQuality(HQ);
  let disposed = false;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, stencil: true })   // 스텐실: 지하주차장 경사로 자리의 지면 구멍;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // 고정 그림자: 해가 고정이라 그림자 지도는 장면이 바뀔 때만 다시 그림 (invalidate(true))
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  // 발표·녹화 단계(?rec=1): AO를 움직이는 동안에도 켬
  const REC = new URLSearchParams(location.search).get('rec') === '1';
  // 필요할 때만 그리기: dirty 프레임 수만큼 그림. scene=true면 그림자도 다시
  let dirty = 2, lastMove = 0, idleT = 0;
  const invalidate = (sceneChanged = false) => { dirty = Math.max(dirty, 2); if (sceneChanged) renderer.shadowMap.needsUpdate = true; };
  // 셰이더는 그리기 전에 비동기로 컴파일 (KHR_parallel_shader_compile): 첫 그리기에서 화면이 몇 초씩 굳지 않게. 장면을 새로 세우거나 에셋이 들어오면 다시 확인
  let needCompile = true, compiling = null, texQ = [], warmShadow = false, warmRT = null, trash = [];   // trash: 컴파일이 끝난 뒤 지울 옛 메시 (컴파일 중에 재질을 지우면 three가 멈춤)
  const TEX_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap', 'bumpMap'];
  const sceneTextures = () => {   // 아직 올리지 않은(불러온) 텍스처
    const out = new Set();
    scene.traverse((o) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) for (const k of TEX_KEYS) { const t = m[k]; if (t && !out.has(t) && t.image && (t.image.width || t.image.data) && !renderer.properties.get(t).__webglTexture) out.add(t); } });
    return [...out];
  };
  GLB.onChange(() => { needCompile = true; invalidate(true); });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.95;   // 색은 살리고 밝은 곳만 눌러 줌
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.2, R * 12);   // 먼 면을 너무 멀리 두면 바닥끼리 깊이가 겹쳐 줄무늬가 생김
  // 하늘: 물리 기반 하늘 + 같은 하늘을 환경광(반사)으로. 안개는 지평선 색
  const SUN_DIR = new THREE.Vector3(-0.5, 0.9, 0.35).normalize();   // 남서쪽 오후 해 (화면 -X 서, +Z 남)
  const sky = new Sky(); sky.scale.setScalar(R * 12);   // 하늘은 방향으로만 색을 정하므로 먼 면 안쪽이면 됨
  Object.assign(sky.material.uniforms.turbidity, { value: 3.5 }); sky.material.uniforms.rayleigh.value = 1.2;
  sky.material.uniforms.mieCoefficient.value = 0.004; sky.material.uniforms.mieDirectionalG.value = 0.8;
  sky.material.uniforms.sunPosition.value.copy(SUN_DIR);
  scene.add(sky);
  const HORIZON = 0xdfe8ee;
  scene.fog = new THREE.Fog(HORIZON, R * 1.1, R * 4.5);   // 대지 밖 땅은 지평선 쪽으로 옅어지게
  sky.material.fog = false;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture; scene.environmentIntensity = 0.3;
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x9aa58e, 0.45));
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.0);
  sun.position.copy(SUN_DIR).multiplyScalar(R * 1.2); sun.castShadow = true;
  sun.shadow.mapSize.set(HQ ? 4096 : 2048, HQ ? 4096 : 2048);
  // 그림자 전용 층: 나무 원본 전체는 이 층에만 두어 그림자 지도에만 그림 (화면에는 가까운 원본 + 먼 판)
  const SHADOW_LAYER = 2; sun.shadow.camera.layers.enable(SHADOW_LAYER);
  Object.assign(sun.shadow.camera, { left: -R * 0.75, right: R * 0.75, top: R * 0.75, bottom: -R * 0.75, near: 1, far: R * 3 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = HQ ? 3 : 2;
  scene.add(sun);
  // 고화질 후처리: 장면 → 앰비언트 오클루전(구석·나무 밑 어둡게) → 톤매핑 출력. 모듈은 HQ일 때만 받음
  let composer = null, aoPass = null;
  // 나무 나누기: 카메라에서 NEAR m 안은 원본, 밖은 판. AO가 켜진 정지 화면(고품질)·녹화 단계는 모두 원본 (판은 AO에서 네모로 보임)
  const NEAR = HQ ? 45 : 32;
  let treeSets = [], carSets = [], treeFull = null, treeT = 0; const treePos = new THREE.Vector3(1e9, 0, 0);   // carSets: 주차된 차 (가까운 차만 고운 형상, 먼 차는 거친 형상)
  function partitionTrees(force) {
    if (!treeSets.length && !carSets.length) return false;
    const full = !!(aoPass && aoPass.enabled);
    if (!force && full === treeFull && camera.position.distanceTo(treePos) < 2) return false;
    treeFull = full; treePos.copy(camera.position);
    const { x: cx, y: cyy, z: cz } = camera.position, n2 = NEAR * NEAR;
    for (const t of treeSets.concat(carSets)) {
      const ni = [], fi = [];
      t.items.forEach((it, j) => { const d2 = (it.x - cx) ** 2 + (it.z - cz) ** 2 + (cyy - (it.y || 0) - it.h / 2) ** 2; (full || d2 < n2 ? ni : fi).push(j); });
      t.near.userData.setIdx(ni); t.far.userData.setIdx(fi);
    }
    return true;
  }
  if (HQ) {
    Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/GTAOPass.js'), import('three/addons/postprocessing/OutputPass.js'),
    ]).then(([{ EffectComposer }, { RenderPass }, { GTAOPass }, { OutputPass }]) => {
      if (disposed) return;
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true });
      const c = new EffectComposer(renderer, rt);
      c.addPass(new RenderPass(scene, camera));
      aoPass = new GTAOPass(scene, camera, w, h);
      aoPass.updateGtaoMaterial({ radius: 1.2, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 16 });
      aoPass.blendIntensity = 0.85;
      c.addPass(aoPass); c.addPass(new OutputPass());
      c.setPixelRatio(renderer.getPixelRatio()); c.setSize(w, h);
      composer = c; el.__hq = true;
    }).catch((e) => console.warn('고화질 후처리를 못 켬', e));
  }

  const mats = new Map();
  const mat = (color, extra) => { const k = color + (extra ? JSON.stringify(extra) : ''); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...(extra || {}) })); return mats.get(k); };
  const geoms = [];
  let parent = scene, gl = geoms;
  // 높이 올리기 lift: 'ground' = 놓는 자리의 땅 높이(지형), 숫자 = 그 높이 (동 하나·옹벽 한 토막), null = 그대로 (모형 무리 안: 무리가 이미 땅 높이에 있음)
  let lift = 'ground';
  const liftAt = (x, z) => (lift === 'ground' ? TY(x, z) : lift || 0);
  const addRaw = (g, color, x, y, z, shadow = true, extra) => { gl.push(g); const m = new THREE.Mesh(g, mat(color, extra)); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m; };
  // flat: '위에서' 보기에서 동을 납작하게 누를 때 기준 (base = 동 바닥 높이, ly = 그 위 높이)
  const add = (g, color, x, y, z, shadow = true, extra) => { const b = liftAt(x, z), m = addRaw(g, color, x, y + b, z, shadow, extra); if (parent.userData.isCtx) m.userData.flat = { base: b, ly: y }; return m; };
  // ---------- 땅 따라 휘기: 삼각형을 수평 길이 maxLen 이하로 나눈 뒤(모든 속성 보간) 꼭짓점마다 땅 높이를 더함. 위를 보는 면은 법선도 땅 기울기로
  function tessellate(geo, maxLen) {
    const src = geo.index ? geo.toNonIndexed() : geo, names = Object.keys(src.attributes), A = names.map((n) => src.attributes[n]);
    const st = A.map((a) => a.itemSize), S = st.reduce((s, v) => s + v, 0), po = st.slice(0, names.indexOf('position')).reduce((s, v) => s + v, 0);
    const vert = (i) => { const v = new Float32Array(S); let o = 0; A.forEach((a, k) => { for (let c = 0; c < st[k]; c++) v[o++] = a.array[i * st[k] + c]; }); return v; };
    const mid = (a, b) => { const m = new Float32Array(S); for (let c = 0; c < S; c++) m[c] = (a[c] + b[c]) / 2; return m; };
    const d2 = (a, b) => (a[po] - b[po]) ** 2 + (a[po + 2] - b[po + 2]) ** 2, L2 = maxLen * maxLen;
    const out = [], stack = [], n = src.attributes.position.count;
    for (let i = 0; i + 2 < n; i += 3) stack.push([vert(i), vert(i + 1), vert(i + 2)]);
    let guard = 0;
    while (stack.length) {   // 가장 긴 변의 가운데로 반씩 나눔 (도는 방향 유지)
      const [a, b, c] = stack.pop(), ab = d2(a, b), bc = d2(b, c), ca = d2(c, a), m = Math.max(ab, bc, ca);
      if (m <= L2 || ++guard > 3e6) { out.push(a, b, c); continue; }
      if (m === ab) { const p = mid(a, b); stack.push([a, p, c], [p, b, c]); }
      else if (m === bc) { const p = mid(b, c); stack.push([a, b, p], [a, p, c]); }
      else { const p = mid(c, a); stack.push([a, b, p], [p, b, c]); }
    }
    const g = new THREE.BufferGeometry(); let o = 0;
    A.forEach((a, k) => { const arr = new Float32Array(out.length * st[k]); out.forEach((v, i) => { for (let c = 0; c < st[k]; c++) arr[i * st[k] + c] = v[o + c]; }); g.setAttribute(names[k], new THREE.BufferAttribute(arr, st[k], a.normalized)); o += st[k]; });
    if (src !== geo) src.dispose();
    return g;
  }
  const _tn = new THREE.Vector3();
  function drape(geo, maxLen = 2) {   // 평지면 그대로. 원래 판은 버림
    if (!TER) return geo;
    const g = tessellate(geo, maxLen); geo.dispose();
    const p = g.attributes.position, nr = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i), Z = p.getZ(i); p.setY(i, p.getY(i) + TY(X, Z));
      if (nr && (nr.getY(i) > 0.9 || (nr.getX(i) === 0 && nr.getY(i) === 0 && nr.getZ(i) === 0))) { tyNormal(X, Z, _tn); nr.setXYZ(i, _tn.x, _tn.y, _tn.z); }   // 위를 보는 면·법선이 빈 면(양면 띠)
    }
    g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  }
  // 무리(Group) 안 평평한 판을 땅에 맞춤: 무리는 y축으로만 돌고 땅 높이에 서 있음. 판 꼭짓점의 땅 높이 - 무리 높이만큼 올리고 내림
  function drapeIn(mesh, group, base = group.position.y, maxLen = 1.5) {   // base: 무리가 기준으로 삼은 땅 높이
    if (!TER) return;
    group.updateMatrixWorld(true); const M = mesh.matrixWorld.clone(), g = tessellate(mesh.geometry, maxLen), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); p.setY(i, p.getY(i) + TY(v.x, v.z) - base); }
    g.computeBoundingBox(); g.computeBoundingSphere();
    const old = mesh.geometry; mesh.geometry = g; const k = dynGeoms.indexOf(old); if (k >= 0) dynGeoms[k] = g; else dynGeoms.push(g); old.dispose();
  }
  const box = (w, h, d, color, x, y, z, shadow) => add(new THREE.BoxGeometry(w, h, d), color, x, y, z, shadow);
  const cyl = (rt, rb, h, color, x, y, z, seg = 12, shadow) => add(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z, shadow);
  const sphere = (r, color, x, y, z) => add(new THREE.SphereGeometry(r, 14, 10), color, x, y, z);
  // 다각형 판·돌출 (도면 좌표 그대로). lift가 'ground'면 땅을 따라 휨 (돌출은 위아래가 같이 휘어 벽은 수직)
  const slabGeo = (pts, y, h) => {
    const sh = new THREE.Shape(pts.map(([x, yy]) => { const [X, Z] = P(x, yy); return new THREE.Vector2(X, -Z); }));
    const g = h ? new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }) : new THREE.ShapeGeometry(sh);
    g.rotateX(-Math.PI / 2); if (y) g.translate(0, y, 0);
    return lift === 'ground' ? drape(g) : g;
  };
  const slab = (pts, color, y, h) => {
    const b = lift === 'ground' ? 0 : lift || 0, m = addRaw(slabGeo(pts, 0, h), color, 0, y + b, 0, !!h && h > 0.3); m.receiveShadow = true;
    if (parent.userData.isCtx) m.userData.flat = { base: b, ly: y };
    return m;
  };

  // ---------- 고정: 땅, 대지, 포장, 식재지, 건물
  // 지면판은 스텐실이 구멍(GLB.HOLE_REF)인 곳을 그리지 않음: 경사로처럼 땅 밑으로 내려가는 에셋 속이 보이게 (구멍 판은 glb.js prep)
  const holeTest = (m) => Object.assign(m, { stencilWrite: true, stencilRef: GLB.HOLE_REF, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
  let baseGround;
  if (!TER) baseGround = box(R * 24, 0.1, R * 24, 0xc4c8bc, 0, -0.1, 0, false);   // 안개 끝(R*9)보다 넓게: 지평선까지 땅
  else {   // 지형 바탕: 대지 둘레 40m까지는 2m 칸, 그 밖은 점점 넓은 칸으로 지평선까지 (높이는 지형 격자 가장자리 값을 이어 씀)
    const axis = (lo, hi, far) => { const a = []; for (let v = lo; v < hi; v += 2) a.push(v); a.push(hi); let s = 2; for (let v = hi; v < far;) { s *= 1.3; v += s; a.push(v); } s = 2; const b = []; for (let v = lo; v > -far;) { s *= 1.3; v -= s; b.unshift(v); } return [...b, ...a]; };
    const xs = axis(-SW / 2 - 40, SW / 2 + 40, R * 12), zs = axis(-SH / 2 - 40, SH / 2 + 40, R * 12), nx = xs.length, nz = zs.length;
    const pos = new Float32Array(nx * nz * 3), nor = new Float32Array(nx * nz * 3), idx = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const o = (j * nx + i) * 3, X = xs[i], Z = zs[j]; pos[o] = X; pos[o + 1] = TY(X, Z) - 0.05; pos[o + 2] = Z; tyNormal(X, Z, _tn); nor[o] = _tn.x; nor[o + 1] = _tn.y; nor[o + 2] = _tn.z; }
    for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); gg.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); gg.setIndex(idx);
    baseGround = addRaw(gg, 0xc4c8bc, 0, 0, 0, false); baseGround.receiveShadow = true;
  }
  baseGround.material = holeTest(baseGround.material.clone());
  const surfs = [];   // [바닥 메시, 포장 재질 키, 밝기]: 재질 GLB를 불러오면 색 대신 텍스처로 바꿈
  // 구획 계층 (zones.js): 도면에 면으로 그려지지 않은 포장면·차도·주차구획과 규칙 배치(볼라드·보안등)
  // 도로망 (roads.js): 앵커 roads(직접 그린 도로망)와 도로변 선 streets[].road(단지 밖 도로) → 차도·보도·교차로 면 + 노면표시. 구획 격자에도 차도·보도로 찍음
  const hgt = (x, y) => TY(...P(x, y));   // 땅 높이 (도면 좌표 → 장면 높이 m): 현관 계단 계산용
  // 준공 연도(단지 설정)가 2000년 전이면 구축
  //   OLD_SITE: 단지 나이 (부속동 상가·관리동·경비실은 구축 모습). REMOD: 리모델링 계획 (동 외벽·바닥·놀이시설은 신축 구성)
  //   OLD = 구축 그대로 (외벽·실외기·현관 계단·바닥 재질·옛 놀이시설·지주목 없는 큰 나무)
  const OLD_SITE = !!(opts0.built && opts0.built < 2000), REMOD = !!opts0.remodeled, OLD = OLD_SITE && !REMOD;
  const { roadNet, zones } = buildLayout(model, opts0.anchors, { height: TER ? hgt : null, kind: opts0.kind, autoGate: !OLD, fireZones: !OLD });   // 구축 현황: 문주·소방차 전용구역 규칙 배치 없음 (그 시절 단지에는 없음)
  el.__zones = zones;
  el.__roads = roadNet ? { roads: roadNet.roads.length, junctions: roadNet.junctions.length, lanes: roadNet.lanes.length, checks: roadNet.checks, issues: roadNet.issues, edge: zones.edge } : null;
  // 보행 네트워크 (walknet.js): 처음 읽을 때 한 번만 계산 (공동현관 → 단지 밖 보도·무장애 경로·우회율·둘레 우회거리). net: 경로·거리 필드 함수
  let walk = null;
  Object.defineProperty(el, '__walk', { configurable: true, enumerable: false, get: () => {
    if (!walk) { const t0 = performance.now(), net = Walk.build(zones, model, { roadNet, height: TER ? TER.at : null, frame: Zones.aptFrame });
      walk = { net, ms: Math.round(performance.now() - t0), metrics: net.metrics, checks: net.checks, issues: net.issues, gates: net.gates.map(({ cells, ...g }) => g), doors: net.doors, detour: net.detour() }; }
    return walk; } });
  const hardBase = zones.planted;   // 녹지 면이 있는 도면: 건물도 녹지도 아닌 곳은 포장면 (실제 단지의 동 사이 보행로: 짙은 회색 블록 + 흩뿌림 무늬)
  surfs.push([slab(model.boundary, hardBase ? C.paving : C.site, 0.0), hardBase ? 'ground:block_dots' : 'lawn', 1]);   // 대지 바탕
  // 구획 면: 격자 마스크를 알파맵으로 쓴 판 한 장 (선형 보간 + alphaTest라 경계가 계단지지 않음). 재질은 불러온 뒤 applySurfaces에서 입힘
  const zoneLayers = [];
  const zoneLayer = (kind, key, y, color, onlyForced = false) => {
    const { x0, y0, nx, ny, cell } = zones.grid, mk = zones.mask(kind, onlyForced); if (!mk.some(Boolean)) return;
    const cv = document.createElement('canvas'); cv.width = nx; cv.height = ny;
    const g2 = cv.getContext('2d'), im = g2.createImageData(nx, ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = mk[(ny - 1 - j) * nx + i] ? 255 : 0, o = (j * nx + i) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255; }
    g2.putImageData(im, 0, 0);
    const tex = new THREE.CanvasTexture(cv); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    const [Xa, Zs] = P(x0, y0), [Xb, Zn] = P(x0 + nx * cell, y0 + ny * cell);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([Xa, y, Zs, Xb, y, Zs, Xb, y, Zn, Xa, y, Zn], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const dg = drape(geo); geoms.push(dg);
    const mesh = new THREE.Mesh(dg, holeTest(new THREE.MeshStandardMaterial({ color, roughness: 0.95, alphaMap: tex, alphaTest: 0.5 })));
    mesh.receiveShadow = true; scene.add(mesh);
    zoneLayers.push({ mesh, key, tex, w: nx * cell, h: ny * cell });
  };
  // 옹벽 (앵커 retaining): 단지 데크와 대지 밖 낮은 길 사이. 경계 바깥 띠(w)를 h만큼 낮추고(지면 스텐실 구멍) 옹벽 면·바깥 석축·위 난간
  // 실제 단지 하천 쪽: 하천 산책로 → 콘크리트 옹벽(약 4m) → 단지 데크 (로드뷰 25)
  {
    const R = (opts0.anchors && opts0.anchors.retaining) || [];
    const sa = model.boundary.reduce((t, p, i) => { const q = model.boundary[(i + 1) % model.boundary.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0);
    const holeM = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: GLB.HOLE_REF,
      stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp });
    const wallC = 0xd9d7d0, bankC = 0x8a857a, walkC = 0xb7b2a6, fenceC = 0x23262a, glassC = 0xa9c6cf;
    const seg = (ax, az, bx, bz, y0, y1, color, tilt = 0) => {   // 화면 좌표 선분 위 세운 판 (두께 0.3). tilt: 선분 방향 기울기(지형 비탈)
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) return;
      const m = box(L / Math.cos(tilt), y1 - y0, 0.3, color, (ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2); m.rotation.order = 'YZX'; m.rotation.y = -Math.atan2(bz - az, bx - ax); m.rotation.z = tilt; m.receiveShadow = true;
      return m;
    };
    for (const r of R) {
      const h = r.h || 4, w = r.w || 5, off = r.offset || 0, pts0 = r.pts || r;
      // offset: 옹벽이 이 선에서 바깥으로 몇 m (도면 대지 경계선 바깥에 놀이기구 등이 걸쳐 있으면 실제 옹벽은 더 바깥). 꼭짓점마다 양옆 선분 바깥 방향의 평균으로 밂
      const outN = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L; return sa > 0 ? [dy, -dx] : [-dy, dx]; };
      const pts = pts0.map((p, i) => {
        if (!off) return p;
        const n1 = i > 0 ? outN(pts0[i - 1], p) : null, n2 = i + 1 < pts0.length ? outN(p, pts0[i + 1]) : null;
        const n = n1 && n2 ? [(n1[0] + n2[0]) / 2, (n1[1] + n2[1]) / 2] : (n1 || n2), k = Math.hypot(n[0], n[1]) || 1;
        return [p[0] + n[0] / k * off, p[1] + n[1] / k * off];
      });
      // 바깥선: 꼭짓점마다 양옆 선분 바깥 방향의 평균으로 w만큼 (꺾이는 곳에 틈이 없게 낮은 길·구멍을 한 다각형으로)
      const outer = pts.map((p, i) => {
        const n1 = i > 0 ? outN(pts[i - 1], p) : null, n2 = i + 1 < pts.length ? outN(p, pts[i + 1]) : null;
        const n = n1 && n2 ? [(n1[0] + n2[0]) / 2, (n1[1] + n2[1]) / 2] : (n1 || n2), k = Math.hypot(n[0], n[1]) || 1, c = n1 && n2 ? Math.max(0.5, n1[0] * n[0] / k + n1[1] * n[1] / k) : 1;
        return [p[0] + n[0] / k * w / c, p[1] + n[1] / k * w / c];
      });
      const band = [...pts, ...outer.slice().reverse()];
      // 데크 높이 = 옹벽 선(안쪽) 위 땅 높이. 낮은 길은 가장 가까운 옹벽 점의 데크 높이 - h (지형이 없으면 0 - h)
      const W2 = pts.map((p) => P(p[0], p[1]));
      const deckAt = (X, Z) => { let best = Infinity, by = 0; for (let i = 0; i + 1 < W2.length; i++) { const [ax, az] = W2[i], [bx, bz] = W2[i + 1], vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((X - ax) * vx + (Z - az) * vz) / (vx * vx + vz * vz || 1))), qx = ax + vx * t, qz = az + vz * t, d = (X - qx) ** 2 + (Z - qz) ** 2; if (d < best) { best = d; by = TY(qx, qz); } } return by; };
      const hole = slab(band, 0x000000, 0.02); hole.material = holeM; hole.renderOrder = -10; hole.castShadow = false; hole.receiveShadow = false;
      { lift = 0; const lg0 = slabGeo(band, 0, 0), lg = TER ? tessellate(lg0, 2) : lg0; if (lg !== lg0) lg0.dispose();   // 낮은 길 바닥
        const lp = lg.attributes.position; for (let i = 0; i < lp.count; i++) lp.setY(i, deckAt(lp.getX(i), lp.getZ(i)) - h);
        lg.computeBoundingSphere(); const low = addRaw(lg, walkC, 0, 0, 0, false); low.receiveShadow = true; lift = 'ground'; }
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.1) continue;
        const [Ax0, Az0] = P(a[0], a[1]), [Bx0, Bz0] = P(b[0], b[1]);
        const [Ox0, Oz0] = P(outer[i][0], outer[i][1]), [Qx0, Qz0] = P(outer[i + 1][0], outer[i + 1][1]);
        const nS = TER ? Math.max(1, Math.ceil(L / 4)) : 1;                                              // 비탈을 따라가게 4m 토막
        for (let s = 0; s < nS; s++) {
          const t0 = s / nS, t1 = (s + 1) / nS, lp2 = (u, A, B) => A + (B - A) * u;
          const Ax = lp2(t0, Ax0, Bx0), Az = lp2(t0, Az0, Bz0), Bx = lp2(t1, Ax0, Bx0), Bz = lp2(t1, Az0, Bz0);
          const Ox = lp2(t0, Ox0, Qx0), Oz = lp2(t0, Oz0, Qz0), Qx = lp2(t1, Ox0, Qx0), Qz = lp2(t1, Oz0, Qz0);
          const deck = TY((Ax + Bx) / 2, (Az + Bz) / 2), outG = TY((Ox + Qx) / 2, (Oz + Qz) / 2) - deck;   // 바깥 땅이 낮은 길보다 높으면 석축이 그만큼
          const pl = Math.hypot(Bx - Ax, Bz - Az) || 1, tilt = Math.atan2(TY(Bx, Bz) - TY(Ax, Az), pl);   // 토막을 비탈대로 기울여 이음매 계단을 없앰
          lift = deck;
          seg(Ax, Az, Bx, Bz, -h, 0.25, wallC, tilt);                                                    // 옹벽 (데크보다 25cm 위로 두겁)
          if (!r.stream && outG > -h + 0.05) seg(Ox, Oz, Qx, Qz, -h, Math.min(0, outG), bankC, tilt);    // 바깥 석축 (하천이 있으면 하천 둔덕이 대신함)
          seg(Ax, Az, Bx, Bz, 1.38, 1.44, fenceC, tilt); seg(Ax, Az, Bx, Bz, 0.42, 0.47, fenceC, tilt);
        }
        lift = 'ground';
        const nP = Math.max(1, Math.round(L / 2.4));                                                   // 데크 위 검은 펜스 (기둥마다 그 자리 데크 높이)
        for (let k = 0; k <= nP; k++) { const t = k / nP; box(0.06, 1.2, 0.06, fenceC, Ax0 + (Bx0 - Ax0) * t, 0.85, Az0 + (Bz0 - Az0) * t); }
      }
      // 옹벽 보행 출입구 (r.stairs: 도면 점): 낮은 길에서 옹벽을 따라 데크로 오르는 계단(단높이 약 15cm) + 바깥 유리 난간 + 계단 아래 출입문 (로드뷰 25)
      for (const sp of r.stairs || []) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1, t = Math.max(0, Math.min(1, ((sp[0] - a[0]) * vx + (sp[1] - a[1]) * vy) / L2)), d = Math.hypot(a[0] + vx * t - sp[0], a[1] + vy * t - sp[1]); if (d < bd) { bd = d; bi = i; } }
        const a = pts[bi], b = pts[bi + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L, nx = sa > 0 ? dy : -dy, ny = sa > 0 ? -dx : dx;
        const t0 = ((sp[0] - a[0]) * dx + (sp[1] - a[1]) * dy), n = Math.round(h / 0.155), run = 0.3, SW = 2.0, ang = -Math.atan2(-(dy), dx);
        { const [Sx, Sz] = P(a[0] + dx * (t0 + n * run / 2), a[1] + dy * (t0 + n * run / 2)); lift = TY(Sx, Sz); }   // 계단·문은 그 자리 데크 높이 기준
        for (let k = 0; k < n; k++) {   // 아래에서 위로, 선분 방향으로 오름
          const u = t0 + k * run, cxp = a[0] + dx * (u + run / 2) + nx * (SW / 2 + 0.15), cyp = a[1] + dy * (u + run / 2) + ny * (SW / 2 + 0.15), [X, Z] = P(cxp, cyp);
          const st = box(run, (k + 1) * h / n, SW, wallC, X, -h + (k + 1) * h / n / 2, Z); st.rotation.y = ang; st.receiveShadow = true;
        }
        const g0 = [a[0] + dx * t0 + nx * (SW + 0.2), a[1] + dy * t0 + ny * (SW + 0.2)], g1 = [a[0] + dx * (t0 + n * run) + nx * (SW + 0.2), a[1] + dy * (t0 + n * run) + ny * (SW + 0.2)];
        const [G0x, G0z] = P(g0[0], g0[1]), [G1x, G1z] = P(g1[0], g1[1]), GL = Math.hypot(G1x - G0x, G1z - G0z);
        const gl = box(GL, 1.0, 0.03, glassC, (G0x + G1x) / 2, 0.5, (G0z + G1z) / 2); gl.rotation.y = -Math.atan2(G1z - G0z, G1x - G0x); gl.rotation.z = Math.atan2(h, GL); gl.position.y = -h / 2 + 0.6 + lift;
        gl.material = new THREE.MeshStandardMaterial({ color: glassC, roughness: 0.05, transparent: true, opacity: 0.35 });
        const dp = [a[0] + dx * (t0 - 1.6) + nx * 0.17, a[1] + dy * (t0 - 1.6) + ny * 0.17], [DX, DZ] = P(dp[0], dp[1]);   // 출입문 (짙은 유리)
        const door = box(1.8, 2.4, 0.06, 0x2c3438, DX, -h + 1.2, DZ); door.rotation.y = -Math.atan2(-(dy), dx);
        const fr = box(2.4, 2.9, 0.05, 0x8c9396, DX, -h + 1.45, DZ); fr.rotation.y = door.rotation.y; fr.position.x -= nx * 0.0;
        lift = 'ground';
      }
      // 하천 (r.stream): 낮은 길 바깥선을 따라 돌망태 둔덕 → 물길 → 풀 둔덕(바깥 땅 높이까지 비탈). 양끝은 extend만큼 더 이어 감 (단지 밖, 로드뷰 25·항공사진)
      // 바깥 땅이 하천을 덮지 않게 그 띠는 지면을 비움(스텐실 구멍). 높이는 가장 가까운 옹벽의 낮은 길 기준
      if (r.stream) {
        const S = r.stream, ext = [].concat(S.extend ?? 40), wB = S.bank ?? 1.2, wW = S.water ?? 6, wF = S.far ?? 9, dep = S.depth ?? 1.0;
        const away = (p, q, e) => { const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + ((p[0] - q[0]) / L) * e, p[1] + ((p[1] - q[1]) / L) * e]; };   // extend: 한 값이면 양끝, [첫 점 쪽, 끝 점 쪽]
        const base = [away(outer[0], outer[1], ext[0]), ...outer, away(outer[outer.length - 1], outer[outer.length - 2], ext[ext.length - 1])], line = [];
        for (let i = 0; i + 1 < base.length; i++) { const a = base[i], b = base[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let k = 0; k < n; k++) line.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
        line.push(base[base.length - 1]);
        const offs = [0, wB, wB + 0.8, wB + 0.8 + wW, wB + 1.6 + wW, wB + 1.6 + wW + wF];
        const cols = line.map((p, i) => {
          const n = outN(line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]);
          return offs.map((o, j) => { const [X, Z] = P(p[0] + n[0] * o, p[1] + n[1] * o), lowY = deckAt(...P(p[0], p[1])) - h;
            const y = j === 0 ? lowY : j === 1 ? lowY - dep * 0.85 : j === 2 || j === 3 ? lowY - dep : j === 4 ? lowY - dep + 0.15 : Math.max(TY(X, Z), lowY - dep + 0.4);
            return [X, y, Z]; });
        });
        const strips = [[0, 0x8f897a, 0.95], [1, 0x6f8a4c, 1], [2, 0x4b6c68, 0.08], [3, 0x6f8a4c, 1], [4, 0x6a8746, 1]];   // 돌망태, 풀, 물, 풀, 풀 비탈
        for (const [j, color, rough] of strips) {
          const pos = [];
          for (let i = 0; i + 1 < cols.length; i++) { const a = cols[i][j], b = cols[i][j + 1], c = cols[i + 1][j + 1], d = cols[i + 1][j]; pos.push(...a, ...c, ...b, ...a, ...d, ...c); }
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
          { const nn = g.attributes.normal; let up = 0; for (let k = 0; k < nn.count; k++) up += nn.getY(k); if (up < 0) { const ps = g.attributes.position.array; for (let k = 0; k < ps.length; k += 9) for (let q = 0; q < 3; q++) { const t = ps[k + 3 + q]; ps[k + 3 + q] = ps[k + 6 + q]; ps[k + 6 + q] = t; } g.computeVertexNormals(); } }   // 바깥 방향에 따라 감긴 방향이 바뀌면 뒤집음
          const m = addRaw(g, color, 0, 0, 0, false, { roughness: rough, metalness: j === 2 ? 0.2 : 0 }); m.receiveShadow = true;
        }
        const far = cols.map((c) => c[offs.length - 1]), near0 = cols.map((c) => c[0]);
        const holePts = [...near0, ...far.slice().reverse()].map(([X, , Z]) => [X + cx, cy - Z]);   // 화면 → 도면 좌표
        const hs = slab(holePts, 0x000000, 0.02); hs.material = holeM; hs.renderOrder = -10; hs.castShadow = false; hs.receiveShadow = false;
      }
    }
  }
  // 숲 언덕 (앵커 hills: [{c:[x,y], rx, ry, h}]): 단지 밖 언덕을 매끈한 봉우리 + 나무 수관처럼 울퉁불퉁한 짙은 초록으로 (나무를 하나씩 심지 않아 가벼움)
  {
    const HL = (opts0.anchors && opts0.anchors.hills) || [];
    if (HL.length) {
      const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), h00 = hash(xi, yi), h10 = hash(xi + 1, yi), h01 = hash(xi, yi + 1), h11 = hash(xi + 1, yi + 1); return h00 + (h10 - h00) * u + (h01 - h00) * v + (h00 - h10 - h01 + h11) * u * v; };
      const hgt = (x, y) => { let m = 0; for (const b of HL) { const r = Math.hypot((x - b.c[0]) / b.rx, (y - b.c[1]) / b.ry); if (r < 1) m = Math.max(m, b.h * 0.5 * (1 + Math.cos(Math.PI * r))); } return m; };
      const x0 = Math.min(...HL.map((b) => b.c[0] - b.rx)), x1 = Math.max(...HL.map((b) => b.c[0] + b.rx)), y0 = Math.min(...HL.map((b) => b.c[1] - b.ry)), y1 = Math.max(...HL.map((b) => b.c[1] + b.ry));
      const st = 3, nx = Math.ceil((x1 - x0) / st), ny = Math.ceil((y1 - y0) / st), pos = [], col = [], hv = [], c = new THREE.Color(), dark = new THREE.Color(0x26391f), lite = new THREE.Color(0x4c6b37);
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        const x = x0 + i * st, y = y0 + j * st, hh = hgt(x, y), k = Math.min(1, hh / 4), bump = (vn(x * 0.33, y * 0.33) * 1.8 + vn(x * 0.09, y * 0.09) * 2.5) * k, [X, Z] = P(x, y);
        pos.push(X, TY(X, Z) + hh + bump - 0.4, Z); hv.push(hh);
        c.copy(dark).lerp(lite, Math.min(1, vn(x * 0.21 + 7, y * 0.21) * 0.9 + bump * 0.08)); col.push(c.r, c.g, c.b);
      }
      const idx = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1; if (Math.max(hv[a], hv[b], hv[d], hv[e]) < 0.3) continue; idx.push(a, d, b, b, d, e); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
      { const nn = g.attributes.normal; let up = 0; for (let k = 0; k < nn.count; k++) up += nn.getY(k); if (up < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); } }
      geoms.push(g); const hm = new THREE.Mesh(g, mat(0xffffff, { vertexColors: true, roughness: 1 })); hm.receiveShadow = true; scene.add(hm);
    }
  }
  if (hardBase) {
    zoneLayer(Zones.K.VERGE, 'ground:block_beige', 0.006, 0xd9d2c4);   // 대지 밖 5m 띠: 도로변 보도 (방음벽·담장이 서는 곳)
    zoneLayer(Zones.K.BED, 'ground:groundcover', 0.018, 0x5f8f4e);   // 식재 섬 (외곽선만 그린 지피)
    zoneLayer(Zones.K.PLANTING, 'ground:groundcover', 0.02, 0x5f8f4e, true);   // 설계 밖 빈 땅을 녹지로 본 칸 (zones.blankGreen): 도면 녹지 판과 같은 높이·재질
    zoneLayer(Zones.K.ROAD, 'ground:asphalt', 0.012, 0x4a4b4f);
    zoneLayer(Zones.K.ROAD, 'ground:asphalt', 0.036, 0x4a4b4f, true);       // 앵커가 도면 녹지를 차도로 바꾼 칸: 녹지 판(0.02)보다 위
    zoneLayer(Zones.K.HARD, 'ground:block_dots', 0.036, 0xcfcac0, true);   // 앵커가 녹지를 포장으로 바꾼 칸 (경사로 앞 등)
    zoneLayer(Zones.K.STALL, 'ground:grassblock', 0.014, 0x6f9a62);
    // 주차선: 주차면 긴 변 두 줄 (흰색 12cm)
    const lp = [], li = [];
    for (const st of zones.stalls) {
      const q = st.pts, l01 = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), l12 = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]);
      for (const [a, b] of l01 > l12 ? [[q[0], q[1]], [q[2], q[3]]] : [[q[1], q[2]], [q[3], q[0]]]) {
        const [ax, az] = P(a[0], a[1]), [bx, bz] = P(b[0], b[1]), L = Math.hypot(bx - ax, bz - az) || 1, nxn = -(bz - az) / L * 0.06, nzn = (bx - ax) / L * 0.06, o = lp.length / 3;
        lp.push(ax + nxn, 0.034, az + nzn, bx + nxn, 0.034, bz + nzn, bx - nxn, 0.034, bz - nzn, ax - nxn, 0.034, az - nzn);
        li.push(o, o + 1, o + 2, o, o + 2, o + 3, o, o + 2, o + 1, o, o + 3, o + 2);
      }
    }
    if (lp.length) {
      const lg0 = new THREE.BufferGeometry(); lg0.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg0.setIndex(li); lg0.computeVertexNormals();
      const lg = drape(lg0, 1.5); geoms.push(lg);
      const lm = new THREE.Mesh(lg, mat(0xf2f2ee, { roughness: 0.8 })); lm.receiveShadow = true; scene.add(lm);
    }
  }
  // ---------- 차선 (규칙 배치 차도 중심선 zones.routes): 노란 중앙 점선 (폭 12cm, 3m 긋고 3m 띔). 경로를 다듬어 계단 모양을 없애고 땅을 따라감
  if (hardBase && zones.routes.length) {
    const lp = [], li = [], HWL = 0.06;
    for (const r0 of zones.routes) {
      let pts = r0.map(([x, y]) => P(x, y)); if (pts.length < 4) continue;
      for (let pass = 0; pass < 3; pass++) pts = pts.map((p, i) => { let sx = 0, sz = 0, n = 0; for (let k = Math.max(0, i - 2); k <= Math.min(pts.length - 1, i + 2); k++) { sx += pts[k][0]; sz += pts[k][1]; n += 1; } return i === 0 || i === pts.length - 1 ? p : [sx / n, sz / n]; });
      let acc = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
        const on = Math.floor(acc / 3) % 2 === 0; acc += L; if (!on || zones.netAt(r0[i][0], r0[i][1])) continue;   // 도로망 차도는 roads.js 차선으로
        const nx2 = -(bz - az) / L * HWL, nz2 = (bx - ax) / L * HWL, o = lp.length / 3;
        lp.push(ax + nx2, TY(ax, az) + 0.04, az + nz2, bx + nx2, TY(bx, bz) + 0.04, bz + nz2, bx - nx2, TY(bx, bz) + 0.04, bz - nz2, ax - nx2, TY(ax, az) + 0.04, az - nz2);
        li.push(o, o + 2, o + 1, o, o + 3, o + 2, o, o + 1, o + 2, o, o + 2, o + 3);
      }
    }
    if (lp.length) {
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setIndex(li); geoms.push(lg);
      { const nn = new Float32Array(lp.length); for (let i = 1; i < nn.length; i += 3) nn[i] = 1; lg.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); }   // 양면 띠라 법선은 위로 고정
      const lm = new THREE.Mesh(lg, mat(0xe8b82e, { roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); lm.receiveShadow = true; scene.add(lm);
    }
  }
  // ---------- 도로망 (roads.js): 차도·교차로 아스팔트, 보도(블록)·연석(화강석)·중앙분리대(잔디)는 연석 높이만큼 올림, 노면표시는 흰색·노란색 한 덩어리씩. 모두 땅을 따라 휨
  if (roadNet) {
    const RY = 0.045, specOf = new Map(roadNet.roads.map((r) => [r.id, r.spec]));   // 도면 녹지 판(0.02)·포장(0.03)·구획 판(~0.036)보다 위
    for (const p of roadNet.polys) {
      const h = ((p.road && specOf.get(p.road)) || {}).curbH ?? Roads.ROAD_LAW.curb.v.h;
      if (p.kind === 'carriage' || p.kind === 'junction') surfs.push([slab(p.pts, 0x4a4b4f, RY), 'ground:asphalt', 1]);
      else if (p.kind === 'sidewalk') surfs.push([slab(p.pts, 0xd9d2c4, RY, h), 'ground:block_beige', 1]);
      else if (p.kind === 'curb') surfs.push([slab(p.pts, 0xc9c7c0, RY, h + 0.005), 'ground:curb', 1]);
      else if (p.kind === 'median') surfs.push([slab(p.pts, 0x6f9a62, RY, h), 'ground:turf', 1]);
    }
    // 노면표시: 선은 너비만큼 띠 다각형으로, 횡단보도·정지선·화살표는 다각형 그대로. 색마다 하나로 합쳐 그림
    const markGeo = (polys) => {
      const parts = polys.map((pts) => {
        const v = pts.map(([x, y]) => P(x, y)), tri = THREE.ShapeUtils.triangulateShape(v.map(([X, Z]) => new THREE.Vector2(X, Z)), []);
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v.flatMap(([X, Z]) => [X, RY + 0.006, Z]), 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(v.flatMap(() => [0, 1, 0]), 3)); g.setIndex(tri.flatMap(([a, b, c]) => [a, b, c])); return g;
      }).filter((g) => g.index.count);
      if (!parts.length) return null;
      const g = mergeGeometries(parts); parts.forEach((q) => q.dispose()); return drape(g, 1.5);
    };
    const ribbonPoly = (l) => [...Roads.offset(l.pts, -l.w / 2), ...Roads.offset(l.pts, l.w / 2).reverse()];
    for (const [color, hex] of [['white', 0xf1f0ea], ['yellow', 0xe8b82e]]) {
      const g = markGeo([...roadNet.lines.filter((l) => l.color === color).map(ribbonPoly), ...roadNet.marks.filter((m) => m.color === color).map((m) => m.pts)]);
      if (!g) continue; geoms.push(g);
      const m = new THREE.Mesh(g, mat(hex, { roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.receiveShadow = true; scene.add(m);
    }
  }
  // ---------- 주차된 차 (규칙 배치): 주차면의 약 55%에 한국에서 흔한 차종을 세움 (cars.js CATALOG: KR-VEH-00x, 윤곽은 폴리곤·세부는 이미지, 엠블럼·차명 없음)
  const carTex = [];
  if (hardBase && zones.stalls.length && opts0.cars !== false) {
    const lots = Cars.CATALOG.map(() => []), dir = new THREE.Vector3();
    // 주차면의 절반만 채움: 자리마다 결정론적 난수로 순서를 매겨 앞쪽 절반.
    // 단지 설정에 보유 차량(세대당)과 세대수가 있고 지하주차장 출입구가 없으면: 보유 차량만큼 (주차면을 다 채우고) 남는 차는 차로에 이중주차
    const CAR_FILL = 0.5, open = zones.stalls.filter((st) => !st.blocked).map((st) => { const q = st.pts, x = (q[0][0] + q[2][0]) / 2, y = (q[0][1] + q[2][1]) / 2; return { st, r: hash(x * 0.37, y * 0.53) }; }).sort((a, b) => a.r - b.r);
    const own = opts0.cars && typeof opts0.cars === 'object' ? opts0.cars : null;
    const under = (model.objects || []).some((o) => !o.deleted && (o.type === 'parking' || o.type === 'parkwall'));
    const demand = own && own.perHousehold > 0 && own.households > 0 && !under ? Math.round(own.perHousehold * own.households) : null;
    const nPark = demand == null ? Math.round(open.length * CAR_FILL) : Math.min(open.length, demand);
    const pickType = (mx0, my0, maxL) => { let r = hash(mx0, my0 * 2.1), ti = 0; while (ti < Cars.CATALOG.length - 1 && r > Cars.CATALOG[ti].share) { r -= Cars.CATALOG[ti].share; ti += 1; } return Cars.CATALOG[ti].L > maxL + 0.2 ? 0 : ti; };
    const addCar = (mx0, my0, a, b, ti, flipP = 0.6) => {
      const [ax, az] = P(a[0], a[1]), [bx, bz] = P(b[0], b[1]), flip = hash(my0 * 1.3, mx0) > flipP ? Math.PI : 0, yaw = Math.atan2(-(bz - az), bx - ax) + flip;
      let pr = hash(mx0 * 3.3, my0 * 0.7), ci = 0; while (ci < Cars.PAINT.length - 1 && pr > Cars.PAINT[ci][1]) { pr -= Cars.PAINT[ci][1]; ci += 1; }
      const [X, Z] = P(mx0, my0), jit = (hash(mx0 * 5.1, my0 * 4.3) - 0.5) * 0.3, side = (hash(mx0 * 2.7, my0 * 6.1) - 0.5) * 0.16;
      lots[ti].push({ X: X + Math.cos(yaw) * jit + Math.sin(yaw) * side, Z: Z - Math.sin(yaw) * jit + Math.cos(yaw) * side, yaw: yaw + (hash(mx0 * 7.9, my0 * 1.9) - 0.5) * 0.05, color: Cars.CATALOG[ti].cab ? (ci % 2 ? 0x2f5fa8 : Cars.PAINT[0][0]) : Cars.PAINT[ci][0] });
    };
    for (const { st } of open.slice(0, nPark)) {
      const q = st.pts, mx0 = (q[0][0] + q[2][0]) / 2, my0 = (q[0][1] + q[2][1]) / 2;
      const l01 = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), l12 = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]), [a, b] = l01 > l12 ? [q[0], q[1]] : [q[1], q[2]];
      addCar(mx0, my0, a, b, pickType(mx0, my0, Math.max(l01, l12)));
    }
    // 이중주차: 주차면 앞(차로 쪽) 끝에서 바깥으로 1.3m, 차로를 따라 나란히. 두 대 사이 5m 넘게, 차로 칸 위만
    const G = zones.grid, clsAt = (x, y) => { const i = Math.floor((x - G.x0) / G.cell), j = Math.floor((y - G.y0) / G.cell); return i >= 0 && j >= 0 && i < G.nx && j < G.ny ? zones.cls[j * G.nx + i] : -1; };
    const extra = demand == null ? 0 : Math.max(0, demand - open.length), dbl = [];
    if (extra) {
      const cand = [];
      for (const { st } of open) {
        const q = st.pts, l01 = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), l12 = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]);
        const ends = l01 < l12 ? [[q[0], q[1]], [q[3], q[2]]] : [[q[1], q[2]], [q[0], q[3]]], c = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
        for (const [a, b] of ends) {
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(m[0] - c[0], m[1] - c[1]) || 1, u = [(m[0] - c[0]) / L, (m[1] - c[1]) / L], p = [m[0] + u[0] * 1.3, m[1] + u[1] * 1.3];
          if (clsAt(p[0], p[1]) !== Zones.K.ROAD || clsAt(p[0] + u[0] * 2.5, p[1] + u[1] * 2.5) !== Zones.K.ROAD) continue;
          cand.push({ p, a, b, r: hash(p[0] * 0.71, p[1] * 1.13) });
        }
      }
      cand.sort((x, y) => x.r - y.r);
      for (const c of cand) {
        if (dbl.length >= extra) break;
        if (dbl.some((d) => Math.hypot(d.p[0] - c.p[0], d.p[1] - c.p[1]) < 5.2)) continue;
        dbl.push(c); addCar(c.p[0], c.p[1], c.a, c.b, pickType(c.p[0], c.p[1], 4.9), 0.5);
      }
    }
    // 갓길 주차: 앵커 도로 간선에 park: true면 바깥 차로 가장자리를 따라 평행주차 (주차면·이중주차로도 모자란 차, 보유 차량 정보가 없으면 자리의 절반)
    //   대지 안, 도로 끝에서 12m 넘게, 바로 옆이 녹지·포장 보도인 곳만 (차로·주차 통로와 만나는 곳은 비움). 차는 진행 방향(우측 통행)으로
    const parkEdges = new Set((((opts0.anchors && opts0.anchors.roads) || {}).edges || []).filter((e) => e.park).map((e) => String(e.id)));
    const curb = [];
    if (roadNet && parkEdges.size) {
      const inB = (p) => ptIn(p, model.boundary || []);
      for (const r of roadNet.roads) {
        if (!(r.edges || []).some((id) => parkEdges.has(String(id).split('~')[0]))) continue;
        const pts = r.centerline, cs = Roads.cum(pts), L = cs[cs.length - 1], sp = r.spec || {}, half = ((sp.fwd || 0) + (sp.bwd || 0)) * (sp.laneW || 3) / 2 + (sp.median || 0) / 2;
        for (let sAt = 12; sAt <= L - 12; sAt += 5.9) for (const side of [1, -1]) {
          const { p, t } = Roads.pointAt(pts, cs, sAt), n = [t[1] * side, -t[0] * side], c = [p[0] + n[0] * (half - 1.1), p[1] + n[1] * (half - 1.1)];
          const out = clsAt(p[0] + n[0] * (half + 1.3), p[1] + n[1] * (half + 1.3)), back = clsAt(p[0] + n[0] * (half + 4), p[1] + n[1] * (half + 4));
          if (!inB(c) || out === Zones.K.ROAD || out === Zones.K.STALL || back === Zones.K.ROAD || back === Zones.K.STALL) continue;
          curb.push({ c, a: c, b: [c[0] + t[0] * side, c[1] + t[1] * side], r: hash(c[0] * 0.53, c[1] * 0.91) });
        }
      }
    }
    const nCurb = demand == null ? Math.round(curb.length * 0.5) : Math.min(curb.length, Math.max(0, demand - open.length - dbl.length));
    curb.sort((x, y) => x.r - y.r).slice(0, nCurb).forEach((q) => addCar(q.c[0], q.c[1], q.a, q.b, pickType(q.c[0], q.c[1], 4.9), 2));
    el.__parking = { stalls: open.length, parked: nPark, demand, doubled: dbl.length, curb: nCurb, curbSlots: curb.length, short: demand == null ? 0 : Math.max(0, demand - open.length - dbl.length - nCurb), under };
    const mx4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up4 = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), col4 = new THREE.Color(); let nCars = 0;
    const carGroup = new THREE.Group(); scene.add(carGroup);
    // 차종마다 메시 하나·재질 하나 (그린 아틀라스). 나무처럼 가까운 차만 고운 형상, 먼 차는 같은 그림을 쓰는 거친 형상
    // (이미지 판은 카메라를 향해 돌아 주차면 방향과 어긋나 보여서 쓰지 않음). 그림자는 거친 형상 전체로 (그림자 전용 층)
    const buildCars = () => {
      carGroup.children.slice().forEach((o) => { carGroup.remove(o); trash.push(o); });
      carSets = [];
      Cars.CATALOG.forEach((t, ti) => {
        const list = lots[ti]; if (!list.length) return;
        const made = Cars.make(t, { hq: HQ, env: scene.environment });
        carTex.push(...made.textures);
        const place = (im, idx) => { idx.forEach((j, i) => { const c = list[j]; im.setMatrixAt(i, mx4.compose(dir.set(c.X, TY(c.X, c.Z) + 0.02, c.Z), q4.setFromAxisAngle(up4, c.yaw), one)); im.setColorAt(i, col4.set(c.color)); });
          im.count = idx.length; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); };
        const all = list.map((_, j) => j);
        const mk = (geo) => { const im = new THREE.InstancedMesh(geo, made.material, list.length); place(im, all); im.userData.setIdx = (idx) => place(im, idx); return im; };
        const sh = mk(made.farGeometry); sh.castShadow = true; sh.receiveShadow = false; sh.layers.set(SHADOW_LAYER); carGroup.add(sh);
        const near = mk(made.geometry); near.castShadow = false; near.receiveShadow = true; carGroup.add(near);
        const far = mk(made.farGeometry); far.castShadow = false; far.receiveShadow = true; carGroup.add(far);
        carSets.push({ items: list.map((c) => ({ x: c.X, y: TY(c.X, c.Z), z: c.Z, h: t.H })), near, far });
      });
      partitionTrees(true); needCompile = true; invalidate(true);
    };
    nCars = lots.reduce((s, l) => s + l.length, 0);
    buildCars();
    el.__cars = nCars;
  }
  // 지적선 (앵커 parcels: 수치지도와 함께 올린 지적, mapdata.js가 도면 좌표로 옮기고 조성 전 지적은 걸러 냄): 땅 위 옅은 선, 2m마다 땅 높이를 따라감
  let parcelLines = null;
  if (opts0.anchors && Array.isArray(opts0.anchors.parcels) && opts0.anchors.parcels.length) {
    const lp = [];
    for (const q of opts0.anchors.parcels) for (let i = 0; i < q.pts.length; i++) {
      const [ax, az] = P(...q.pts[i]), [bx, bz] = P(...q.pts[(i + 1) % q.pts.length]), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k < n; k++) { const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n, x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n; lp.push(x0, TY(x0, z0) + 0.06, z0, x1, TY(x1, z1) + 0.06, z1); }
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); geoms.push(pg);
    const pmat = new THREE.LineBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.85, depthWrite: false }); mats.set('parcelLine', pmat);   // 화면을 닫을 때 같이 지움
    const pl = new THREE.LineSegments(pg, pmat); pl.renderOrder = 3; pl.visible = opts0.parcels !== false; scene.add(pl); parcelLines = pl;   // 옵션에서 켜고 끔 (setParcels)
  }
  // 포장 재질: 레이어 이름으로 고르고, 이름에 단서가 없으면 넓은 광장(300㎡ 넘는 한 덩어리)은 화강석 판석, 나머지 보도는 베이지·연분홍 블록
  // (실제 신축 단지 로드뷰에서 보도 기본이 베이지 계열 콘크리트 블록이었음. 적갈색 점토블록은 레이어 이름에 점토·벽돌이 있을 때만)
  const pavingKey = (a) => {
    if (a.mat) return a.mat;   // 계획 생성기가 정한 포장 재질 (역할별 위계)
    const L = a.layer || '';
    if (/모래|마사토|SAND/i.test(L)) return 'ground:sand';   // 놀이터 모래·반려견 놀이터 마사토
    if (/탄성|고무|EPDM|RUBBER/i.test(L)) return /주황|오렌지|ORANGE/i.test(L) ? 'ground:rubber_orange' : /파랑|청색|BLUE/i.test(L) ? 'ground:rubber_blue' : 'ground:rubber_green';
    if (/잔디블록|잔디블럭|GRASS.?BLOCK/i.test(L)) return 'ground:grassblock';
    if (/적색|컬러|칼라|COLOR/i.test(L)) return 'ground:red_pave';
    if (/인조잔디|TURF/i.test(L)) return 'ground:turf';
    if (/아스|차도|도로|주차|ASP/i.test(L)) return 'ground:asphalt';
    if (/데크|DECK/i.test(L)) return 'woodDeck';
    if (/판석|화강|석재|광장|GRANITE|STONE/i.test(L)) return 'granite';
    if (/인터로킹|콘크리트|회색|CONC/i.test(L)) return 'ground:block_gray';
    if (/점토|벽돌|블록|BRICK|CLAY/i.test(L)) return 'ground:clay';
    if (a.area > 300) return 'granite';
    // 동 가까이(8m 안)의 보도는 짙은 회색 + 흩뿌림 무늬, 나머지는 베이지 (실제 단지: 동 사이 보행로와 도로변 보도가 다름)
    const cx0 = a.pts.reduce((t, p) => t + p[0], 0) / a.pts.length, cy0 = a.pts.reduce((t, p) => t + p[1], 0) / a.pts.length;
    const nearB = model.areas.some((b) => b.cls === 'building' && b.bb && cx0 > b.bb[0] - 8 && cx0 < b.bb[2] + 8 && cy0 > b.bb[1] - 8 && cy0 < b.bb[3] + 8);
    return nearB ? 'ground:block_dots' : 'ground:block_beige';
  };
  for (const a of model.areas) {
    if (a.cls === 'planting') surfs.push([slab(a.pts, C.planting, 0.02), 'ground:groundcover', 1]);   // 식재지: 맥문동 같은 지피
    else if (a.cls === 'pattern') surfs.push([slab(a.pts, 0x6c6f72, 0.036), a.mat || 'ground:block_dots', 1]);   // 포장 무늬 (계획 생성기: 포장 면 위에 겹쳐 그리는 띠)
    else if (a.cls === 'lawn') surfs.push([slab(a.pts, 0x8fbf6a, 0.028), 'lawn', 1]);   // 잔디마당 (계획 생성기: 식재지 위에 겹쳐 그리는 표시 면)
    else if (a.cls === 'paving') { const rub = /탄성/.test(a.layer); surfs.push([slab(a.pts, rub ? C.rubber : C.paving, 0.03), pavingKey(a)]); }
  }
  // 앵커 포장 구역 (surfaces: 진입 광장 컬러 스탬프 포장 등, 로드뷰로 확인한 곳): 구획 면·포장보다 위
  for (const sf of (opts0.anchors && opts0.anchors.surfaces) || []) if (sf.pts && sf.pts.length >= 3) surfs.push([slab(sf.pts, sf.color || 0xe2c478, 0.044), sf.key || 'ground:stamp_kids', 1]);
  // 관목 군식: 불러오기 전에는 상자, 재질이 오면 둥글게 다듬은 관목 덩어리로 바꿈 (buildShrubs)
  const hedgeAreas = model.areas.filter((q) => q.cls === 'shrubmass');
  for (const q of surfs) q[0].material = holeTest(q[0].material.clone());   // 평평한 바닥만 (생울타리 덩어리는 아래에서 추가)
  const hedgeSlabs = hedgeAreas.map((a) => { const m = slab(a.pts, C.hedge, 0.03, 0.9); surfs.push([m, 'lawn', 0.55]); return m; });
  const pavingAreas = model.areas.filter((a) => a.cls === 'paving');
  const buildings = model.areas.filter((a) => a.cls === 'building');
  // 동 바닥 높이 (지형): 바닥면 꼭짓점·안쪽 표본의 땅 높이 중 가장 높은 곳에 세우고(top), 가장 낮은 곳(low)까지는 기단으로 메움
  const bBase = buildings.map((a) => Zones.buildingBase(a.pts, hgt));   // zones.js와 같은 계산 (현관 계단도 이 높이 기준)
  // 도면 점이 어느 동 안이면 그 동 바닥 높이, 아니면 땅 높이 (동 1층에 붙은 지하주차장 입구 등)
  const groundAt = (x, y) => { const [X, Z] = P(x, y); if (TER) for (let i = 0; i < buildings.length; i++) { const a = buildings[i]; if (ptIn([x, y], a.pts)) return bBase[i].top; } return TY(X, Z); };
  // 단지 종류에 따라 건물 모양이 바뀜: 아파트 15층 / 상가 2층(유리 1층, 차양) / 주택 2층(박공지붕, 울타리)

  let kind = KIND[opts0.kind] ? opts0.kind : 'apt';
  const ctx = new THREE.Group(); ctx.userData.isCtx = true; scene.add(ctx);
  let ctxGeoms = [], ctxMats = [], ctxInst = [], skirtD = 0;
  // '위에서' 보기: 고층 동을 배치도처럼 낮춤. 동마다 제 바닥(base)을 기준으로 누름 (지형이 있으면 동 바닥 높이가 서로 다름)
  let analysis;
  function ctxFlatten(s) {
    analysis?.setHeightScale(s);
    for (const o of ctx.children) { const f = o.userData.flat; if (!f) continue; o.position.y = f.base + f.ly * s; if (!o.isSprite) o.scale.y = s; }
    const t3 = new THREE.Object3D();
    for (const { im, list } of ctxInst) { list.forEach((t, i) => { t3.position.set(t[0], t[6] + t[1] * s, t[2]); t3.rotation.set(0, t[7] || 0, 0); t3.scale.set(t[3], t[4] * s, t[5]); t3.updateMatrix(); im.setMatrixAt(i, t3.matrix); }); im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); }
    invalidate(true);
  }
  const bbox = (pts) => { const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };

  // 아파트 벽 그림 (facade.js: 한 층 높이 그림 9종). 화면을 닫을 때 mats와 함께 지움
  // 준공 연도(단지 설정)가 2000년 전이면 구축 외벽 (베이지 도장·알루미늄 섀시·실외기, 옥상 태양광 없음, 끝벽 위쪽 큰 동 번호)
  let facM = null;
  function facadeMats() {
    if (facM) return facM;
    facM = Facade.materials(scene.environment, OLD ? 'old' : 'new'); for (const [k, m] of Object.entries(facM)) mats.set('fac_' + k, m);
    return facM;
  }
  function buildContext() {
    invalidate(true);
    ctxGeoms.forEach((g) => g.dispose()); ctxMats.forEach((m) => m.dispose());
    ctx.traverse((o) => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } });
    ctx.clear(); ctxGeoms = []; ctxMats = []; ctxInst = [];
    const pb = parent, gb = gl; parent = ctx; gl = ctxGeoms;
    const K = KIND[kind];
    let H = K.floors * K.fh, NF = K.floors;   // 동마다 도면 층수 표기("24F")가 있으면 그 층수
    const own = (m) => { ctxMats.push(m); return m; };
    const lines = (a, y, color) => {
      const g = new THREE.EdgesGeometry(new THREE.ShapeGeometry(new THREE.Shape(a.pts.map(([x, yy]) => { const [X, Z] = P(x, yy); return new THREE.Vector2(X, -Z); }))));
      g.rotateX(-Math.PI / 2); ctxGeoms.push(g);
      const b = typeof lift === 'number' ? lift : 0;
      const ln = new THREE.LineSegments(g, own(new THREE.LineBasicMaterial({ color }))); ln.position.y = y + b; ln.userData.flat = { base: b, ly: y }; ctx.add(ln);
    };
    // ---- 건물 외관 부품: 같은 재질끼리 InstancedMesh 하나로 그림 (휴대폰 성능)
    const PAL = {
      wall: { c: 0xf4f2ec }, pil: { c: 0xe2ded4, sh: 1 }, accent: { c: 0xb7ccb1 }, crown: { c: 0xc9d6c4 }, plinth: { c: 0xc9c3b6 },
      glass: { c: 0x9cc3d4, r: 0.18, m: 0.15 }, glassD: { c: 0x6f95a8, r: 0.2, m: 0.2 }, frame: { c: 0xeef0ed }, frameD: { c: 0x5d676a, r: 0.6 },
      slab: { c: 0xfbfaf6, sh: 1 }, band: { c: 0xdcd9d0 }, parapet: { c: 0xd9d6cd, sh: 1 }, coping: { c: 0xa5a8a6, sh: 1 }, solar: { c: 0x18284a, r: 0.28, m: 0.5 }, roof: { c: 0xcfd3cc }, mach: { c: 0xe6e3dc, sh: 1 }, tank: { c: 0xa9b8bf, sh: 1 },
      col: { c: 0xd8cfbd, sh: 1 }, clad: { c: 0xa8aeac, r: 0.5, m: 0.3 }, door: { c: 0x4f6a75, r: 0.25, m: 0.2 }, metalD: { c: 0x8d969a, r: 0.5, m: 0.3 }, hvac: { c: 0xb9bfbd, sh: 1 },
      sign0: { c: 0x2f6b3d }, sign1: { c: 0x8a5a3a }, sign2: { c: 0x3c5f7a }, sign3: { c: 0x6b6f2f }, awn0: { c: 0xe58e5a, sh: 1 }, awn1: { c: 0x7fae7a, sh: 1 },
      stone: { c: 0xbdb4a4 }, trim: { c: 0xfdfcf8, sh: 1 }, vframe: { c: 0xffffff }, doorW: { c: 0x7a5236 }, brick: { c: 0xa0624a, sh: 1 }, ridge: { c: 0x6e3c2a },
    };
    const BK = {};
    // 구축 외관 형상 (OLD): 발코니 슬래브 끝선·쇠 난간·실외기. [x, 높이, z, sx, sy, sz, 동 바닥, 방향]
    const OX = { lip: [], railS: [], railL: [], ac: [] };
    // 필로티 차도 (앵커 passages 중 road: true): 그 구간은 2개층 높이(PH) 아래를 비움. 화면 좌표 사각형 [X0, X1, Z0, Z1]
    const PH = 2 * K.fh;
    // 통로마다 비우는 높이 h (기본 2개층), cols: 가운데 기둥 여부 (건물 1층 지하주차장 입구처럼 높이 3m·기둥 없음도 같은 방식)
    const pilotis = ((opts0.anchors && opts0.anchors.passages) || []).filter((q) => q && q.road && q.pts).map((q) => {
      const W = q.pts.map(([x, y]) => P(x, y)), r = [Math.min(...W.map((v) => v[0])), Math.max(...W.map((v) => v[0])), Math.min(...W.map((v) => v[1])), Math.max(...W.map((v) => v[1]))];
      r.h = q.h || PH; r.cols = q.cols !== false; return r;
    });
    // 상자에서 사각형을 뺀 나머지 상자들 (XZ 평면, 축 정렬)
    const cutBox = (x0, x1, z0, z1, r) => {
      if (x1 <= r[0] || x0 >= r[1] || z1 <= r[2] || z0 >= r[3]) return [[x0, x1, z0, z1]];
      const out = [];
      if (x0 < r[0]) out.push([x0, r[0], z0, z1]);
      if (x1 > r[1]) out.push([r[1], x1, z0, z1]);
      const a = Math.max(x0, r[0]), b = Math.min(x1, r[1]);
      if (z0 < r[2]) out.push([a, b, z0, r[2]]);
      if (z1 > r[3]) out.push([a, b, r[3], z1]);
      return out;
    };
    // 부품 [x, 동 바닥에서 높이 y, z, 크기 sx·sy·sz, 동 바닥 높이]
    const put = (k, x, y, z, sx, sy, sz) => {
      const cb = typeof lift === 'number' ? lift : 0;
      const cut = pilotis.filter((r) => y - sy / 2 < r.h);
      if (!cut.length) { (BK[k] ||= []).push([x, y, z, sx, sy, sz, cb]); return; }
      let parts = [[x - sx / 2, x + sx / 2, z - sz / 2, z + sz / 2]];
      for (const r of cut) parts = parts.flatMap((q) => cutBox(...q, r));
      for (const [a, b, c, d] of parts) if (b - a > 0.01 && d - c > 0.01) (BK[k] ||= []).push([(a + b) / 2, y, (c + d) / 2, b - a, sy, d - c, cb]);
    };
    // 면 기준 배치: side s·n·e·w(남·북·동·서), u = 면 가운데에서 옆으로, y = 높이 중심, du·dy = 크기, out = 벽에서 나온 거리, dep = 두께
    const fput = (k, F, side, u, y, du, dy, out, dep) => {
      if (side === 's') put(k, F.X + u, y, F.Z + F.d / 2 + out, du, dy, dep);
      else if (side === 'n') put(k, F.X - u, y, F.Z - F.d / 2 - out, du, dy, dep);
      else if (side === 'e') put(k, F.X + F.w / 2 + out, y, F.Z - u, dep, dy, du);
      else put(k, F.X - F.w / 2 - out, y, F.Z + u, dep, dy, du);
    };
    const flen = (F, s) => (s === 's' || s === 'n' ? F.w : F.d);
    const ring4 = (k, F, y, dy, out, dep) => { for (const s of 'snew') fput(k, F, s, 0, y, (s === 's' || s === 'n') ? F.w + 2 * (out + dep / 2) : F.d, dy, out, dep); };
    const area = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    // 사각형 [x0, x1, y0, y1](도면 좌표) 안쪽만 남기는 다각형 자르기 (Sutherland–Hodgman, 볼록 영역)
    const clipRect = (pts, x0, x1, y0, y1) => {
      let out = pts;
      for (const [inside, cross] of [
        [(p) => p[0] >= x0, (p, q) => [x0, p[1] + (q[1] - p[1]) * (x0 - p[0]) / (q[0] - p[0])]],
        [(p) => p[0] <= x1, (p, q) => [x1, p[1] + (q[1] - p[1]) * (x1 - p[0]) / (q[0] - p[0])]],
        [(p) => p[1] >= y0, (p, q) => [p[0] + (q[0] - p[0]) * (y0 - p[1]) / (q[1] - p[1]), y0]],
        [(p) => p[1] <= y1, (p, q) => [p[0] + (q[0] - p[0]) * (y1 - p[1]) / (q[1] - p[1]), y1]],
      ]) {
        const src = out; out = [];
        for (let i = 0; i < src.length; i++) {
          const p = src[i], q = src[(i + 1) % src.length], pi = inside(p), qi = inside(q);
          if (pi) out.push(p);
          if (pi !== qi) out.push(cross(p, q));
        }
        if (out.length < 3) return [];
      }
      return out;
    };
    const body = (a, color, h) => {
      const mat0 = own(new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
      // 필로티 차도와 겹치는 동: 아래 PH는 통로를 뺀 조각들, 위는 외곽선 전체
      const rects = pilotis.map((q) => { const r = [q[0] + cx, q[1] + cx, cy - q[3], cy - q[2]]; r.h = q.h; r.cols = q.cols; return r; });
      const bb0 = bbox(a.pts), hit = rects.filter((r) => r[0] < bb0.x1 && r[1] > bb0.x0 && r[2] < bb0.y1 && r[3] > bb0.y0);
      const PHb = hit.length ? Math.max(...hit.map((r) => r.h)) : PH;   // 이 동에서 비우는 높이
      // 기단 (지형): 동 바닥(가장 높은 땅)보다 낮은 쪽을 메움. 필로티 차도 구간은 비움 (차로는 땅 높이로 지나감)
      const skirt = (list) => { if (skirtD > 0.05) for (const pts of list) { const s = slab(pts, PAL.plinth.c, -skirtD - 0.3, skirtD + 0.3); s.castShadow = true; } };
      if (!hit.length || h <= PHb) { skirt([a.pts]); const m = slab(a.pts, color, 0, h); m.material = mat0; m.castShadow = true; return m; }
      const BIG = 1e5; let lows = [a.pts];
      for (const [x0, x1, y0, y1] of hit) lows = lows.flatMap((pts) => [clipRect(pts, -BIG, x0, -BIG, BIG), clipRect(pts, x1, BIG, -BIG, BIG), clipRect(pts, x0, x1, -BIG, y0), clipRect(pts, x0, x1, y1, BIG)].filter((q) => q.length >= 3));
      skirt(lows);
      for (const pts of lows) { const lm = slab(pts, color, 0, PHb); lm.material = mat0; lm.castShadow = true; }
      // 필로티 기둥: 통로 가운데(두 차로 사이), 건물 앞뒤 면 안쪽에 하나씩 (로드뷰 10)
      for (const r of hit) {
        const [x0, x1, y0, y1] = r, mx = (x0 + x1) / 2; if (!r.cols || mx < bb0.x0 || mx > bb0.x1) continue;
        for (const yy of [Math.max(y0, bb0.y0) + 0.6, Math.min(y1, bb0.y1) - 0.6]) { const [X, Z] = P(mx, yy); box(0.7, r.h, 0.7, PAL.col.c, X, r.h / 2, Z); }
      }
      const m = slab(a.pts, color, PHb, h - PHb); m.material = mat0; m.castShadow = true; return m;
    };

    // ---- 아파트 외관 (꺾인 평면 포함): 외곽선 변마다 역할을 정하고 그 역할의 벽 그림(facade.js)을 벽 바로 앞 판에 붙임 (실제 단지 사진 참고)
    //  앞면(평평한 긴 쪽) = 거실·방 창과 난간, 뒷면 = 작은 창, 계단실(뒤로 튀어나온 곳) = 계단창 + 갈색 띠, 끝벽 = 민벽 + 동 번호
    //  1층은 화강석 기둥 사이 필로티, 2~4층은 회색 화강석, 그 위는 미색 도장. 옥상은 난간벽·기계실(계단실마다)·태양광
    const pilD = pilotis.map((q) => { const r = [q[0] + cx, q[1] + cx, cy - q[3], cy - q[2]]; r.h = q.h; return r; });
    function aptFacade(a, H, NF, fh, name, shops = false) {   // shops: 앞면 1층이 상가 (앵커 buildings)
      const T = facadeMats(), base = typeof lift === 'number' ? lift : 0, acc = {};
      // 평면 읽기 (zones.js aptFrame: 현관 계단 계산과 같은 결과): 겹친 점·일직선 위의 점을 뺀 외곽선, 긴 축, 앞면·뒷면, 계단실 구간
      const { pts, bb, longX, ax, cr, lo, hi, s0, s1, E, frontC, backC, frontTotal, dF, isCore, cores } = Zones.aptFrame(a.pts);
      const unitW = frontTotal / (cores.length ? cores.length * 2 : Math.max(1, Math.round(frontTotal / 13)));   // 계단실 하나에 두 세대
      const role = (e) => (e.par ? (Math.abs(e.c - frontC) < 1.0 ? 'front' : isCore(e) ? 'core' : e.L >= 5 ? 'back' : 'side')
        : e.L >= 6 && (Math.abs(e.A[ax] - s0) < 0.5 || Math.abs(e.A[ax] - s1) < 0.5) ? 'end' : 'side');
      const quad = (k, A, B, n, y0, y1, u0, u1, v0, v1) => { const [x0, z0] = P(A[0], A[1]), [x1, z1] = P(B[0], B[1]); (acc[k] ||= []).push([x0, z0, x1, z1, y0, y1, u0, u1, v0, v1, n[0], -n[1]]); };
      for (const e of E) {
        if (e.L < 0.3) continue;
        const r = role(e), nb = Math.max(1, Math.round(e.L / 3.3)), bl = e.L / nb, gT = Math.max(1, Math.round(e.L / 6.5));
        const tiles = r === 'front' ? Math.max(1, Math.round(e.L / unitW)) : r === 'back' ? gT : r === 'core' ? 1 : nb;
        const kU = r === 'front' ? 'frontU' : r === 'back' ? 'backU' : r === 'core' ? 'coreU' : 'sideU', kB = kU.slice(0, -1) + 'B', gnd = r === 'front' || r === 'back';
        if (OLD && (r === 'front' || r === 'back')) {   // 그림 한 장(세대) 자리마다 2층부터: 앞면은 슬래브 끝선 + 발코니 난간 + 실외기, 뒷면은 받침대 실외기
          const spec = r === 'front' ? Facade.OLD_FRONT : Facade.OLD_BACK, nT = r === 'front' ? tiles : gT, Wt = e.L / nT, sc = Wt / spec.W, yaw = Math.atan2(e.n[0], -e.n[1]);
          const at = (sAlong, off) => P(e.A[0] + e.d[0] * sAlong + e.n[0] * off, e.A[1] + e.d[1] * sAlong + e.n[1] * off);
          for (let f = 1; f < NF; f++) {
            const y0 = f * fh;
            if (r === 'front') { const [X, Z] = at(e.L / 2, 0.15); OX.lip.push([X, y0 + 0.08, Z, e.L, 0.2, 0.3, base, yaw]); }
            for (let t = 0; t < nT; t++) {
              const S = (xs) => (t + (t % 2 ? 1 - xs / spec.W : xs / spec.W)) * Wt;   // 거울상 되풀이 (그림과 같게)
              if (r === 'front') for (const [x, w] of spec.balc) { const [X, Z] = at(S(x + w / 2), 0.29); (w > 4 ? OX.railL : OX.railS).push([X, y0 + 0.7, Z, sc, 1, 1, base, yaw]); }
              spec.ac.forEach(([x, h, off, pr], j) => { if (hash(e.A[0] * 0.13 + t * 1.7 + j * 0.37 + e.A[1] * 0.07, f * 2.31 + e.B[0] * 0.011) >= pr) return; const [X, Z] = at(S(x), off); OX.ac.push([X, y0 + h + 0.32, Z, 1, 1, 1, base, yaw]); });
            }
          }
        }
        for (let k = 0; k < nb; k++) {
          const A = [e.A[0] + e.d[0] * bl * k + e.n[0] * 0.05, e.A[1] + e.d[1] * bl * k + e.n[1] * 0.05], B = [A[0] + e.d[0] * bl, A[1] + e.d[1] * bl], c = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
          const u0 = (k / nb) * tiles, u1 = ((k + 1) / nb) * tiles;
          const pr = pilD.find((q) => c[0] > q[0] - 0.4 && c[0] < q[1] + 0.4 && c[1] > q[2] - 0.4 && c[1] < q[3] + 0.4), yb = pr ? Math.ceil(pr.h / fh) : 0;   // 필로티 칸: 비운 층 위부터
          if (!yb) { if (shops && r === 'front') { const sT = Math.max(1, Math.round(e.L / 13)); quad('shop', A, B, e.n, 0, fh, (k / nb) * sT, ((k + 1) / nb) * sT, 0, 1); } else if (gnd) quad('ground', A, B, e.n, 0, fh, (k / nb) * gT, ((k + 1) / nb) * gT, 0, 1); else quad('sideB', A, B, e.n, 0, fh, u0, u1, 0, 1); }
          const f0 = Math.max(1, yb), fl = Math.min(NF, 4);
          if (f0 < fl) quad(kB, A, B, e.n, f0 * fh, fl * fh, u0, u1, f0, fl);
          if (NF > fl) quad(kU, A, B, e.n, Math.max(f0, fl) * fh, H, u0, u1, Math.max(f0, fl), NF);
        }
        if (r === 'end' && name) {   // 끝벽 화강석 위쪽에 큰 동 번호 (짙은 회색). 구축은 꼭대기 층 쪽에 더 크게
          const c = [(e.A[0] + e.B[0]) / 2 + e.n[0] * 0.09, (e.A[1] + e.B[1]) / 2 + e.n[1] * 0.09], [X, Z] = P(c[0], c[1]), w = OLD ? Math.min(e.L * 0.62, 6.5) : Math.min(e.L * 0.44, 3.8), yy = OLD ? H - w * 0.4 - 1.5 : Math.min(H - 3, 5.5 * fh);
          const cv2 = document.createElement('canvas'); cv2.width = 256; cv2.height = 128; const g2 = cv2.getContext('2d'); g2.fillStyle = OLD ? '#3a3631' : '#34363a'; g2.font = `${OLD ? 800 : 600} 104px Pretendard, sans-serif`; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(String(name), 128, 68);
          const tx = new THREE.CanvasTexture(cv2); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; const pg = new THREE.PlaneGeometry(w, w / 2); ctxGeoms.push(pg);
          const nm = new THREE.Mesh(pg, own(new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false }))); nm.position.set(X, base + yy, Z); nm.rotation.y = Math.atan2(e.n[0], -e.n[1]); nm.userData.flat = { base, ly: yy }; ctx.add(nm);
        }
      }
      for (const [k, list] of Object.entries(acc)) {
        const pos = [], uv = [], nor = [], idx = [];
        for (const [x0, z0, x1, z1, y0, y1, u0, u1, v0, v1, nx, nz] of list) {
          const o = pos.length / 3; pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0); uv.push(u0, v0, u1, v0, u1, v1, u0, v1); for (let q = 0; q < 4; q++) nor.push(nx, 0, nz);
          if ((z1 - z0) * nx - (x1 - x0) * nz < 0) idx.push(o, o + 1, o + 2, o, o + 2, o + 3); else idx.push(o, o + 2, o + 1, o, o + 3, o + 2);   // 감는 방향을 바깥 법선에 맞춤
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); ctxGeoms.push(g);
        const m = new THREE.Mesh(g, T[k]); m.position.y = base; m.userData.flat = { base, ly: 0 }; m.receiveShadow = true; ctx.add(m);
      }
      // 축 방향 범위 [sa, sb] × 가로 방향 범위 [ca, cb] 상자 (도면 좌표)를 높이 yc에 놓음
      const rbox = (k, sa, sb, ca, cb, yc, sy) => { const [xa, xb, ya, yb2] = longX ? [sa, sb, ca, cb] : [ca, cb, sa, sb], [X, Z] = P((xa + xb) / 2, (ya + yb2) / 2); put(k, X, yc, Z, Math.abs(xb - xa), sy, Math.abs(yb2 - ya)); };
      // 옥상: 바닥판, 난간벽(변마다) + 덮개, 계단실마다 기계실, 태양광 (항공사진: 옥상 전체 태양광)
      slab(pts, 0xb4b7b1, H, 0.15);
      for (const e of E) {
        if (e.L < 0.4) continue;
        const [X, Z] = P((e.A[0] + e.B[0]) / 2 - e.n[0] * 0.13, (e.A[1] + e.B[1]) / 2 - e.n[1] * 0.13), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]);
        put('parapet', X, H + 0.6, Z, alongX ? e.L : 0.26, 1.2, alongX ? 0.26 : e.L); put('coping', X, H + 1.24, Z, alongX ? e.L + 0.1 : 0.36, 0.08, alongX ? 0.36 : e.L + 0.1);
      }
      for (const [c0, c1] of cores) {
        rbox('mach', c0 - 0.15, c1 + 0.15, backC, backC + dF * 6.2, H + 2.3, 4.6); rbox('coping', c0 - 0.4, c1 + 0.4, backC - dF * 0.25, backC + dF * 6.45, H + 4.7, 0.2);
        rbox('frameD', (c0 + c1) / 2 - 1.2, (c0 + c1) / 2 + 1.2, backC + dF * 6.2, backC + dF * 6.26, H + 2.6, 1.0);                                        // 기계실 환기창
        // 1층 공동현관: 캐노피 + 기둥 + 유리문
        const m = (c0 + c1) / 2;
        rbox('coping', m - 2.3, m + 2.3, backC, backC - dF * 2.4, 3.1, 0.24); for (const sg of [-1, 1]) rbox('plinth', m + sg * 2.05 - 0.17, m + sg * 2.05 + 0.17, backC - dF * 2.0, backC - dF * 2.34, 1.5, 3.0);
        rbox('glassD', m - 1.5, m + 1.5, backC - dF * 0.06, backC - dF * 0.12, 1.3, 2.5); rbox('frame', m - 0.04, m + 0.04, backC - dF * 0.12, backC - dF * 0.16, 1.3, 2.5);
        // 보행 격자와 같은 현관 계단 범위를 그린다.
        for (const st of zones.stairs || []) {
          if (st.longX !== longX || Math.abs(st.backC - backC) > 0.01 || Math.abs(st.m - m) > 0.01) continue;
          if (st.assumed) {
            for (const q of st.steps) rbox('plinth', m - st.halfW, m + st.halfW, q.c0, q.c1, q.top / 2, q.top);
            for (const sg of [-1, 1]) rbox('trim', m + sg * 1.42 - 0.09, m + sg * 1.42 + 0.09, backC, backC - dF * 2.2, 0.48, 0.96);
            rbox('trim', m - 2.35, m + 2.35, backC - dF * 2.3, backC - dF * 2.46, 2.9, 0.46);
            continue;
          }
          const L0 = st.landing, hL = -L0.ground + 0.3, SW = st.halfW;
          rbox('plinth', m - L0.halfW, m + L0.halfW, L0.c0, L0.c1, -hL / 2, hL);
          for (const q of st.steps) { const hS = q.top - q.ground + 0.3; rbox('plinth', m - SW, m + SW, q.c0, q.c1, q.top - hS / 2, hS); }
          const XZ = (sa, ca) => P(...(longX ? [sa, ca] : [ca, sa]));
          const rail = (sa, ca, ya, sb, cb, yb) => {   // 난간 손잡이 (지름 5cm 막대, 장면 좌표로 기울여 놓음) + 양끝·1.5m마다 기둥
            const [xa, za] = XZ(sa, ca), [xb, zb] = XZ(sb, cb), Lh = Math.hypot(xb - xa, zb - za); if (Lh < 0.1) return;
            const r = box(Math.hypot(Lh, yb - ya), 0.05, 0.05, 0x3a3d40, (xa + xb) / 2, (ya + yb) / 2 + 0.9, (za + zb) / 2);
            r.rotation.order = 'YZX'; r.rotation.y = -Math.atan2(zb - za, xb - xa); r.rotation.z = Math.atan2(yb - ya, Lh);
            const n = Math.max(1, Math.round(Lh / 1.5));
            for (let k = 0; k <= n; k++) { const t = k / n; box(0.04, 0.9, 0.04, 0x3a3d40, xa + (xb - xa) * t, ya + (yb - ya) * t + 0.45, za + (zb - za) * t); }
          };
          const last = st.steps[st.steps.length - 1];
          if (st.rail && last) for (const sg of [-1, 1]) rail(m + sg * (SW - 0.1), L0.c1, 0, m + sg * (SW - 0.1), last.c1 + st.dF * 0.16, last.top);
          if (st.landRail) for (const sg of [-1, 1]) rail(m + sg * (L0.halfW - 0.1), L0.c0 - st.dF * 0.3, 0, m + sg * (L0.halfW - 0.1), L0.c1, 0);
        }
      }
      if (!OLD) for (const off of [1.9, 4.5]) for (let sa = s0 + 2.2; sa + 3 < s1 - 2.2; sa += 6.6) rbox('solar', sa, Math.min(sa + 6.2, s1 - 2.2), frontC - dF * off, frontC - dF * (off + 2.0), H + 0.5, 0.07);
    }
    // ---- 구축 부속동 (OLD): 단지 내 상가 · 관리사무소(경로당) · 경비실. 변마다 칸(점포 4m, 벽돌 3.6m, 경비실 3m) × 층마다 그림 한 장
    //  상가: 긴 변(6m 이상) 1층은 점포(간판 업종을 칸마다 결정론 난수로), 2층부터 학원·교습소 창 글자, 짧은 변은 타일 민벽. 옥상 물탱크 + 이름 간판
    //  관리동: 적벽돌 + 알루미늄 창, 가장 긴 변 가운데 '관리사무소' 출입구, 맞은편 긴 변 가운데 '경로당' 출입구 (캐노피). 옥상 물탱크
    //  경비실: 사방 큰 창 + '경비실' 현판
    let annexM = null;
    // 부속동 이름·종류는 zones.js와 같이 씀 (상가 앞 경계를 여는 규칙 9와 같은 판정)
    const annexName = (a) => Zones.annexName(model, a), annexType = (a) => Zones.annexKind(model, a);
    // 동 경비실 (구축): 적벽돌 + 큰 녹색 섀시 감시 창 + 녹색 철문(가장 가까운 동 쪽) + 맞은편 벽 실외기.
    //   지붕은 경비실마다 결정론 난수로 두꺼운 흰 콘크리트 처마(정면에 동 번호) 또는 낮은 슁글 모임지붕
    function guardHouse(a, H, nm) {
      const base = typeof lift === 'number' ? lift : 0, acc = {};
      const pts = a.pts, b = bbox(pts), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
      const E = pts.map((A, i) => { const B = pts[(i + 1) % pts.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L]; let n = [d[1], -d[0]];
        if (ptIn([(A[0] + B[0]) / 2 + n[0] * 0.3, (A[1] + B[1]) / 2 + n[1] * 0.3], pts)) n = [-n[0], -n[1]]; return { A, B, L, d, n }; }).filter((e) => e.L > 0.3);
      // 문: 가장 가까운 큰 건물(동) 쪽 면
      const big = model.areas.filter((q) => q.cls === 'building' && q !== a && area(q.pts) >= 150).map((q) => { const bb = bbox(q.pts); return [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2, Math.hypot(Math.max(bb.x0 - c[0], 0, c[0] - bb.x1), Math.max(bb.y0 - c[1], 0, c[1] - bb.y1))]; }).sort((p, q) => p[2] - q[2])[0];
      const dir = big ? [big[0] - c[0], big[1] - c[1]] : [0, 1];
      const door = E.reduce((m, e) => (e.n[0] * dir[0] + e.n[1] * dir[1] > m.n[0] * dir[0] + m.n[1] * dir[1] ? e : m), E[0]);
      const acE = E.reduce((m, e) => (e.n[0] * door.n[0] + e.n[1] * door.n[1] < m.n[0] * door.n[0] + m.n[1] * door.n[1] ? e : m), E[0]);
      for (const e of E) {
        const key = e === door ? 'gDoor' : e === acE ? 'gWall' : 'gWin', flip = e.n[0] * e.d[1] - e.n[1] * e.d[0] < 0;
        const A = [e.A[0] + e.n[0] * 0.04, e.A[1] + e.n[1] * 0.04], B = [e.B[0] + e.n[0] * 0.04, e.B[1] + e.n[1] * 0.04], [x0, z0] = P(A[0], A[1]), [x1, z1] = P(B[0], B[1]);
        (acc[key] ||= []).push([x0, z0, x1, z1, 0, H, flip ? 1 : 0, flip ? 0 : 1, e.n[0], -e.n[1]]);
        if (e === door) {   // 문 앞 두 단 + 문 위 작은 차양
          const s0 = (flip ? 1 - 0.26 : 0.26) * e.L, at = (off) => P(e.A[0] + e.d[0] * s0 + e.n[0] * off, e.A[1] + e.d[1] * s0 + e.n[1] * off), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]);
          for (const [off, h] of [[0.25, 0.3], [0.55, 0.15]]) { const [X, Z] = at(off); put('plinth', X, h / 2, Z, alongX ? 1.3 : 0.3, h, alongX ? 0.3 : 1.3); }
          const [cXd, cZd] = at(0.45); put('coping', cXd, 2.25, cZd, alongX ? 1.5 : 0.9, 0.06, alongX ? 0.9 : 1.5);
        }
        if (e === acE) { const [X, Z] = P((e.A[0] + e.B[0]) / 2 - e.d[0] * e.L * 0.18 + e.n[0] * 0.21, (e.A[1] + e.B[1]) / 2 - e.d[1] * e.L * 0.18 + e.n[1] * 0.21); OX.ac.push([X, 1.55, Z, 1, 1, 1, base, Math.atan2(e.n[0], -e.n[1])]); }
      }
      for (const [k, list] of Object.entries(acc)) {
        const pos = [], uv = [], nor = [], idx = [];
        for (const [x0, z0, x1, z1, y0, y1, u0, u1, nx, nz] of list) {
          const o = pos.length / 3; pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0); uv.push(u0, 0, u1, 0, u1, 1, u0, 1); for (let q = 0; q < 4; q++) nor.push(nx, 0, nz);
          if ((z1 - z0) * nx - (x1 - x0) * nz < 0) idx.push(o, o + 1, o + 2, o, o + 2, o + 3); else idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); ctxGeoms.push(g);
        const m = new THREE.Mesh(g, annexM[k]); m.position.y = base; m.userData.flat = { base, ly: 0 }; m.receiveShadow = true; m.castShadow = true; ctx.add(m);
      }
      // 지붕 (장면 좌표 상자: 도면 사각형 + 처마 OV)
      const OV = 0.55, [X, Z] = P(c[0], c[1]), w = b.x1 - b.x0 + 2 * OV, d = b.y1 - b.y0 + 2 * OV, flat = hash(c[0] * 0.71, c[1] * 0.37) < 0.6;
      if (flat) {
        put('trim', X, H + 0.2, Z, w, 0.4, d); put('frameD', X, H + 0.005, Z, w - 0.1, 0.01, d - 0.1);
        const no = (/(\d+)\s*동/.exec(nm) || [])[1];
        if (no) {   // 처마 정면(문 쪽)에 동 번호
          const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; const g2 = cv.getContext('2d'); g2.fillStyle = '#2f3134'; g2.font = '700 78px Pretendard, sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(no, 128, 52);
          const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; ctxGeoms.push(tx); const pg = new THREE.PlaneGeometry(0.85, 0.32); ctxGeoms.push(pg);
          const alongX = Math.abs(door.d[0]) > Math.abs(door.d[1]), half = alongX ? d / 2 : w / 2, [nx2, nz2] = [door.n[0], -door.n[1]];
          const lab = new THREE.Mesh(pg, own(new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false })));
          lab.position.set(X + nx2 * (half + 0.01), base + H + 0.2, Z + nz2 * (half + 0.01)); lab.rotation.y = Math.atan2(door.n[0], -door.n[1]); lab.userData.flat = { base, ly: H + 0.2 }; ctx.add(lab);
        }
      } else {
        put('trim', X, H + 0.09, Z, w, 0.18, d);
        const rh = 0.75, rg = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); rg.rotateY(Math.PI / 4); rg.scale(w, rh, d); ctxGeoms.push(rg);
        const rm = new THREE.Mesh(rg, own(new THREE.MeshStandardMaterial({ color: 0x55595c, roughness: 0.9, flatShading: true }))); rm.position.set(X, base + H + 0.18 + rh / 2, Z); rm.castShadow = true; rm.userData.flat = { base, ly: H + 0.18 + rh / 2 }; ctx.add(rm);
      }
    }
    function annexFacade(a, H, NF, fh, type) {
      if (!annexM) { annexM = Facade.annexMaterials(scene.environment); for (const [k, m] of Object.entries(annexM)) mats.set('annex_' + k, m); }
      if (type === 'guard') { guardHouse(a, H, String(annexName(a) || '')); return; }
      const base = typeof lift === 'number' ? lift : 0, acc = {}, nm = String(annexName(a) || '');
      let pts = a.pts.filter((p, i, arr) => { const q = arr[(i + 1) % arr.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05; });
      const E = pts.map((A, i) => { const B = pts[(i + 1) % pts.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L]; let n = [d[1], -d[0]];
        if (ptIn([(A[0] + B[0]) / 2 + n[0] * 0.3, (A[1] + B[1]) / 2 + n[1] * 0.3], pts)) n = [-n[0], -n[1]]; return { A, B, L, d, n }; });
      const longest = E.reduce((m, e) => (e.L > m.L ? e : m), E[0]), opposite = E.filter((e) => e !== longest).reduce((m, e) => (e.d[0] * longest.d[0] + e.d[1] * longest.d[1] < -0.9 && (!m || e.L > m.L) ? e : m), null);
      const bayW = type === 'shop' || type === 'community' ? 4 : type === 'office' ? 3.6 : 3;
      E.forEach((e, ei) => {
        if (e.L < 0.5) return;
        const nb = Math.max(1, Math.round(e.L / bayW)), bl = e.L / nb, flip = e.n[0] * e.d[1] - e.n[1] * e.d[0] < 0;   // 바깥에서 볼 때 왼쪽→오른쪽이 되게 (글자가 거울상이 되지 않게)
        for (let k = 0; k < nb; k++) {
          const A = [e.A[0] + e.d[0] * bl * k + e.n[0] * 0.04, e.A[1] + e.d[1] * bl * k + e.n[1] * 0.04], B = [A[0] + e.d[0] * bl, A[1] + e.d[1] * bl];
          for (let f = 0; f < NF; f++) {
            const r = Math.floor(hash(e.A[0] * 0.37 + k * 1.3 + ei * 2.1, e.A[1] * 0.29 + f * 3.7) * 8) % 8, mid = k === Math.floor((nb - 1) / 2);
            const key = type === 'community' ? (f === 0 ? (mid && e === longest ? 'comDoor' : 'comG') : 'comU') : type === 'shop' ? (e.L >= 6 ? (f === 0 ? 'shopG' : 'shopU') + r : 'tile')
              : type === 'office' ? (f === 0 && mid && e === longest ? 'door관리사무소' : f === 0 && mid && e === opposite ? 'door경로당' : e.L >= 5 ? 'brick' : 'brickPlain') : 'guard';
            const [x0, z0] = P(A[0], A[1]), [x1, z1] = P(B[0], B[1]);
            (acc[key] ||= []).push([x0, z0, x1, z1, f * fh, (f + 1) * fh, flip ? 1 : 0, flip ? 0 : 1, e.n[0], -e.n[1]]);
            if (f === 0 && key === 'comDoor') { const m = [(A[0] + B[0]) / 2 + e.n[0] * 1.0, (A[1] + B[1]) / 2 + e.n[1] * 1.0], [X, Z] = P(m[0], m[1]), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]); put('doorW', X, fh - 0.5, Z, alongX ? 5.0 : 2.0, 0.14, alongX ? 2.0 : 5.0); }   // 목재 캐노피
            if (f === 0 && key.startsWith('door')) {   // 출입구 캐노피
              const m = [(A[0] + B[0]) / 2 + e.n[0] * 0.75, (A[1] + B[1]) / 2 + e.n[1] * 0.75], [X, Z] = P(m[0], m[1]), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]);
              put('coping', X, 2.55, Z, alongX ? 3.0 : 1.5, 0.16, alongX ? 1.5 : 3.0);
            }
          }
        }
      });
      for (const [k, list] of Object.entries(acc)) {
        const pos = [], uv = [], nor = [], idx = [];
        for (const [x0, z0, x1, z1, y0, y1, u0, u1, nx, nz] of list) {
          const o = pos.length / 3; pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0); uv.push(u0, 0, u1, 0, u1, 1, u0, 1); for (let q = 0; q < 4; q++) nor.push(nx, 0, nz);
          if ((z1 - z0) * nx - (x1 - x0) * nz < 0) idx.push(o, o + 1, o + 2, o, o + 2, o + 3); else idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); ctxGeoms.push(g);
        const m = new THREE.Mesh(g, annexM[k]); m.position.y = base; m.userData.flat = { base, ly: 0 }; m.receiveShadow = true; ctx.add(m);
      }
      // 옥상: 녹색 우레탄 방수 바닥 + 난간벽 + 물탱크 (+ 상가 이름 간판). 커뮤니티센터는 옥상 녹화 + 흰 난간
      if (type === 'community') { slab(pts, 0x8fae7c, H, 0.1); for (const e of E) { if (e.L < 0.4) continue; const [X, Z] = P((e.A[0] + e.B[0]) / 2 - e.n[0] * 0.1, (e.A[1] + e.B[1]) / 2 - e.n[1] * 0.1), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]); put('trim', X, H + 0.3, Z, alongX ? e.L + 0.3 : 0.3, 0.6, alongX ? 0.3 : e.L + 0.3); } return; }
      slab(pts, 0x6f8b68, H, 0.08);
      for (const e of E) {
        if (e.L < 0.4) continue;
        const [X, Z] = P((e.A[0] + e.B[0]) / 2 - e.n[0] * 0.1, (e.A[1] + e.B[1]) / 2 - e.n[1] * 0.1), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]);
        put('parapet', X, H + 0.45, Z, alongX ? e.L : 0.2, 0.9, alongX ? 0.2 : e.L);
      }
      const b = bbox(pts), [cX, cZ] = P((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      if (type !== 'guard') { const [tX, tZ] = P(b.x0 + (b.x1 - b.x0) * 0.75, b.y0 + (b.y1 - b.y0) * 0.6); put('tank', tX, H + 1.0, tZ, 2.6, 1.9, 2.0); put('coping', tX, H + 0.05, tZ, 3.0, 0.1, 2.4); }
      if (type === 'shop' && nm) {
        // 간판은 긴 변 가운데 대지 경계(길)에 가장 가까운 쪽을 봄
        const Bd = model.boundary || [], dB = (p) => { let d = Infinity; for (let i = 0; i < Bd.length; i++) { const q0 = Bd[i], q1 = Bd[(i + 1) % Bd.length], vx = q1[0] - q0[0], vy = q1[1] - q0[1], t = Math.max(0, Math.min(1, ((p[0] - q0[0]) * vx + (p[1] - q0[1]) * vy) / (vx * vx + vy * vy || 1))); d = Math.min(d, Math.hypot(p[0] - q0[0] - vx * t, p[1] - q0[1] - vy * t)); } return d; };
        const e = E.filter((q) => q.L >= longest.L * 0.9).reduce((m, q) => (dB([(q.A[0] + q.B[0]) / 2, (q.A[1] + q.B[1]) / 2]) < dB([(m.A[0] + m.B[0]) / 2, (m.A[1] + m.B[1]) / 2]) ? q : m)), tex = Facade.roofSign(nm); ctxGeoms.push(tex);
        const w = Math.min(e.L * 0.5, 9), pg = new THREE.PlaneGeometry(w, w / 4); ctxGeoms.push(pg);
        const [X, Z] = P((e.A[0] + e.B[0]) / 2 - e.n[0] * 0.6, (e.A[1] + e.B[1]) / 2 - e.n[1] * 0.6);
        const sg = new THREE.Mesh(pg, own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }))); sg.position.set(X, base + H + 0.9 + w / 8, Z); sg.rotation.y = Math.atan2(e.n[0], -e.n[1]); sg.userData.flat = { base, ly: H + 0.9 + w / 8 }; ctx.add(sg);
        { const [bX, bZ] = P((e.A[0] + e.B[0]) / 2 - e.n[0] * 0.68, (e.A[1] + e.B[1]) / 2 - e.n[1] * 0.68), alongX = Math.abs(e.d[0]) > Math.abs(e.d[1]); put('coping', bX, H + 0.9 + w / 8, bZ, alongX ? w : 0.12, w / 4, alongX ? 0.12 : w); }   // 간판 뒷판
        for (const sgn of [-1, 1]) { const [px, pz] = P((e.A[0] + e.B[0]) / 2 - e.n[0] * 0.7 + e.d[0] * sgn * w * 0.4, (e.A[1] + e.B[1]) / 2 - e.n[1] * 0.7 + e.d[1] * sgn * w * 0.4); put('coping', px, H + 0.9, pz, 0.12, 1.8, 0.12); }
      }
      void cX; void cZ;
    }
    function mall(F, a) {
      const nS = Math.max(2, Math.round(F.w / 6)), sw = F.w / nS;
      body(a, 0xf3ead8, H);
      for (let i = 0; i < nS; i++) {
        const cs = -F.w / 2 + (i + 0.5) * sw, gw = sw - 0.6;
        fput('glass', F, 's', cs, 1.75, gw, 3.1, 0.02, 0.06);                                        // 1층 진열창
        for (let k = 1; k < 4; k++) fput('frameD', F, 's', cs - gw / 2 + (k * gw) / 4, 1.75, 0.08, 3.1, 0.06, 0.08);
        fput('door', F, 's', cs, 1.2, 1.7, 2.3, 0.08, 0.04);
        fput('sign' + (i % 4), F, 's', cs, 3.65, sw - 0.5, 0.55, 0.12, 0.16);                         // 점포 간판
        fput('awn' + (i % 2), F, 's', cs, 3.12, sw - 0.5, 0.1, 0.75, 1.3);                            // 차양
        fput('glass', F, 's', cs, 5.9, sw - 0.9, 1.7, 0.02, 0.05);                                   // 2층 띠창
        for (let k = 1; k < 3; k++) fput('frameD', F, 's', cs - (sw - 0.9) / 2 + (k * (sw - 0.9)) / 3, 5.9, 0.07, 1.7, 0.05, 0.06);
        fput('glass', F, 'n', cs, 5.9, sw * 0.5, 1.2, 0.02, 0.05);
      }
      for (let k = 0; k <= nS; k++) fput('col', F, 's', -F.w / 2 + k * sw, 2.0, 0.45, 4.0, 0.12, 0.3);
      fput('band', F, 's', 0, 4.05, F.w + 0.1, 0.35, 0.08, 0.2);
      for (const s of 'ew') { fput('glass', F, s, F.d * 0.22, 1.75, F.d * 0.4, 3.1, 0.02, 0.06); fput('glass', F, s, 0, 5.9, F.d * 0.5, 1.4, 0.02, 0.05); }
      for (const off of [-0.25, 0.25]) fput('metalD', F, 'n', F.w * off, 1.5, 2.6, 3.0, 0.03, 0.06);  // 북측 반입구
      ring4('clad', F, 7.55, 0.9, 0.04, 0.1);
      ring4('parapet', F, H + 0.4, 0.8, -0.1, 0.2);
      put('roof', F.X, H + 0.05, F.Z, F.w - 0.4, 0.1, F.d - 0.4);
      for (const off of [-0.25, 0, 0.25]) put('hvac', F.X + F.w * off, H + 0.65, F.Z - F.d * 0.15, 2.0, 1.2, 1.5);
      box(F.w * 0.45, 1.1, 0.15, 0x2f6b3d, F.X, H + 1.35, F.Z + F.d / 2 - 0.3);                     // 옥상 대표 간판
    }

    function villa(F, a) {
      body(a, 0xfaf6ee, H);
      ring4('stone', F, 0.35, 0.7, 0.03, 0.1);
      ring4('trim', F, K.fh, 0.18, 0.04, 0.12);
      ring4('trim', F, H - 0.1, 0.22, 0.06, 0.14);
      for (const s of 'snew') {
        const L = flen(F, s), nb = Math.max(1, Math.floor(L / 3.2)), mid = Math.floor((nb - 1) / 2);
        for (let b = 0; b < nb; b++) {
          const cu = -L / 2 + ((b + 0.5) * L) / nb;
          for (const f of [0, 1]) {
            const yb = f * K.fh;
            if (s === 's' && f === 0 && b === nb - 1 && nb > 1) {                                       // 현관문 + 캐노피 + 계단
              fput('vframe', F, s, cu, 1.15, 1.3, 2.35, 0.04, 0.08); fput('doorW', F, s, cu, 1.1, 1.1, 2.2, 0.08, 0.04);
              fput('trim', F, s, cu, 2.55, 1.9, 0.12, 0.6, 1.2); fput('stone', F, s, cu, 0.1, 1.9, 0.2, 0.5, 1.0);
              continue;
            }
            const big = s === 's' && b === mid, side = s === 'e' || s === 'w';
            const du = big ? (f ? 1.6 : 2.4) : side ? 1.0 : 1.4, dy = big ? 2.2 : side ? 1.2 : 1.4, y = big ? yb + 1.2 : yb + 1.6;
            fput('vframe', F, s, cu, y, du + 0.16, dy + 0.16, 0.04, 0.08);
            fput('glass', F, s, cu, y, du, dy, 0.08, 0.03);
            if (!big) fput('trim', F, s, cu, y - dy / 2 - 0.12, du + 0.3, 0.08, 0.12, 0.22);
            if (big && f === 1) {                                                                       // 2층 발코니
              fput('slab', F, s, cu, K.fh, 3.0, 0.15, 0.6, 1.2);
              fput('trim', F, s, cu, K.fh + 1.0, 3.0, 0.06, 1.15, 0.06);
              for (let k = 0; k <= 8; k++) fput('trim', F, s, cu - 1.45 + k * 0.3625, K.fh + 0.5, 0.05, 0.95, 1.15, 0.05);
            }
          }
        }
      }
      const long = F.w >= F.d, base = long ? F.d : F.w, len = long ? F.w : F.d, rh = Math.min(3.2, base * 0.45);
      const tri = new THREE.Shape([new THREE.Vector2(-base / 2 - 0.4, 0), new THREE.Vector2(base / 2 + 0.4, 0), new THREE.Vector2(0, rh)]);
      const rg = new THREE.ExtrudeGeometry(tri, { depth: len + 0.6, bevelEnabled: false }); rg.translate(0, 0, -(len + 0.6) / 2);
      const roof = add(rg, 0x8f4f36, F.X, H, F.Z, true); if (long) roof.rotation.y = Math.PI / 2;
      put('ridge', F.X, H + rh + 0.05, F.Z, long ? len + 0.6 : 0.3, 0.14, long ? 0.3 : len + 0.6);
      put('brick', F.X + (long ? len * 0.3 : 0), H + (rh + 0.8) / 2, F.Z + (long ? 0 : len * 0.3), 0.7, rh + 0.8, 0.7);   // 굴뚝
      for (const s of long ? 'ew' : 'sn') { fput('vframe', F, s, 0, H + rh * 0.38, 0.86, 0.86, 0.3, 0.06); fput('glass', F, s, 0, H + rh * 0.38, 0.7, 0.7, 0.34, 0.03); }
      return rh;
    }

    buildings.forEach((a, i) => {
      const { anchor: ab, annex: axI, name, floors } = buildingInfo(model, a, opts0.anchors, kind);
      NF = floors; H = NF * K.fh;
      lift = bBase[i].top; skirtD = bBase[i].top - bBase[i].low;   // 이 동의 부품은 모두 동 바닥 높이 기준
      const b = bbox(a.pts), [X, Z] = P((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), w = b.x1 - b.x0, d = b.y1 - b.y0;
      const F = { X, Z, w, d };
      const rect = area(a.pts) / Math.max(1e-6, w * d) > 0.85;   // 직사각형이 아니면 외관 부품 없이 덩어리 + 층선
      let top = H;
      const ax = axI === 'community' || axI === 'teahouse' ? axI : OLD_SITE ? axI : null;   // 부속동 외관(구축 상가·관리동·경비실 모습)은 구축 단지만, 새 커뮤니티센터는 언제나. 층수는 buildingInfo (일조 계산과 같은 값)
      // 에셋 건물 (주민 카페 티하우스): 모형의 긴 변(x)을 외곽선 긴 변에, 모형 정면(+z)을 a.face 쪽으로
      const asset = ax === 'teahouse' && a.asset && GLB.FILES[a.asset] ? a.asset : null;
      if (asset) {   // 모형을 아직 안 받았으면 받은 뒤에 끼움 (건물은 다시 그리지 않음)
        const fc = a.face || [0, -1], ry = Math.atan2(fc[0], -fc[1]), base = lift, host = ctx;
        const putM = () => { const tm = GLB.place(asset, { w: Math.max(w, d), d: Math.min(w, d), h: 0, fit: 'footprint' }); /* 높이는 바닥 크기 비율대로 */ if (!tm) return; tm.rotation.y = ry; tm.position.set(X, base, Z); host.add(tm); invalidate(true); };
        if (GLB.get(asset)) putM(); else GLB.preload([asset]).then(() => { if (!disposed) putM(); });
        top = (7 * Math.max(w, d)) / 12;
      } else if (ax === 'community' || ax === 'teahouse') { H = NF * 3.6; body(a, 0xf4f2ec, H); annexFacade(a, H, NF, 3.6, 'community'); top = H + 1.2; }
      else if (ax) { if (ax === 'guard') H = 2.8; body(a, ax === 'office' ? 0x8e4a38 : ax === 'shop' ? 0xcbb998 : 0xe9e5da, H); annexFacade(a, H, NF, K.fh, ax); top = H + (ax === 'shop' ? 3.2 : 2.2); }
      else if (kind === 'apt') { body(a, PAL.wall.c, H); aptFacade(a, H, NF, K.fh, (ab && ab.name) || (OLD_SITE && a.name ? String(a.name).replace(/\s*동$/, '') : null), !!(ab && ab.shops)); top = H + 5.0; }
      else if (!rect) { body(a, kind === 'mall' ? 0xf3ead8 : PAL.wall.c, H); for (let y = K.fh; y < H; y += K.fh) lines(a, y, C.buildingEdge); }
      else if (kind === 'mall') { mall(F, a); top = H + 1.9; }
      else top = H + villa(F, a);
      // 이름표: 아파트는 도면 문자, 그 밖은 단지 종류 이름
      const named = [name, name && `${NF}층`].filter(Boolean).join(' · ');
      const tops = kind === 'apt' ? (named ? [{ s: named, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }] : model.texts.filter((q) => !q.leader && /동/.test(q.s) && ptIn([q.x, q.y], a.pts)).slice(0, 1)) : [{ s: kind === 'mall' ? `상가 ${String.fromCharCode(65 + i)}동` : (i ? '별채' : '주택'), x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }];
      if (ax === 'guard') tops.length = 0;   // 경비실은 이름표 없음 (동마다 있어 화면이 어수선함)
      for (const t of tops) { const sp = label(t.s); const [tx, tz] = P(t.x, t.y); sp.position.set(tx, top + 1.6 + lift, tz); sp.userData.flat = { base: lift, ly: top + 1.6 }; sp.scale.multiplyScalar(kind === 'apt' ? 2.2 : 1.6); ctx.add(sp); }
    });
    lift = 'ground'; skirtD = 0;
    if (OX.lip.length || OX.ac.length) {   // 구축 외벽(OLD)·구축 경비실 실외기   // 구축 외관 형상: 같은 것끼리 InstancedMesh 하나 (위에서 보기 납작하게도 ctxInst로)
      const tm = new THREE.Object3D();
      const inst = (geo, mat, list, shadow) => {
        if (!list.length) return; ctxGeoms.push(geo);
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((t, i) => { tm.position.set(t[0], t[1] + t[6], t[2]); tm.rotation.set(0, t[7], 0); tm.scale.set(t[3], t[4], t[5]); tm.updateMatrix(); im.setMatrixAt(i, tm.matrix); });
        im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); ctx.add(im); ctxInst.push({ im, list });
      };
      inst(new THREE.BoxGeometry(1, 1, 1), own(new THREE.MeshStandardMaterial({ color: 0xcbc3b2, roughness: 0.92 })), OX.lip, true);
      const rt = Facade.railTexture(); ctxGeoms.push(rt);
      const railM = own(new THREE.MeshStandardMaterial({ map: rt, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.2 }));
      const railG = (w) => { const g = new THREE.PlaneGeometry(w, 1.0), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / 0.11); return g; };
      inst(railG(3.0), railM, OX.railS, true); inst(railG(6.0), railM, OX.railL, true);
      const acm = Facade.acMaterials(); acm.textures.forEach((t) => ctxGeoms.push(t)); acm.list.forEach((m) => own(m));
      inst(new THREE.BoxGeometry(0.86, 0.64, 0.34), acm.list, OX.ac, true);
      el.__oldFacade = { lips: OX.lip.length, rails: OX.railS.length + OX.railL.length, ac: OX.ac.length };
    }
    const unit = new THREE.BoxGeometry(1, 1, 1); ctxGeoms.push(unit);
    const tmp = new THREE.Object3D();
    for (const [k, list] of Object.entries(BK)) {
      const p = PAL[k];
      const im = new THREE.InstancedMesh(unit, own(new THREE.MeshStandardMaterial({ color: p.c, roughness: p.r ?? 0.9, metalness: p.m || 0 })), list.length);
      list.forEach((t, i) => { tmp.position.set(t[0], t[1] + t[6], t[2]); tmp.scale.set(t[3], t[4], t[5]); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
      im.castShadow = !!p.sh; im.receiveShadow = true; ctx.add(im); ctxInst.push({ im, list });
    }
    // 주택 정원: 대지 경계 낮은 나무 울타리
    if (kind === 'villa') {
      const pts = model.boundary;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        const [AX, AZ] = P(ax, ay), [BX, BZ] = P(bx, by), L = Math.hypot(BX - AX, BZ - AZ), ang = Math.atan2(BZ - AZ, BX - AX);
        for (const y of [0.45, 0.95]) { const r = box(L, 0.08, 0.06, 0xb08a5c, (AX + BX) / 2, y, (AZ + BZ) / 2, false); r.rotation.y = -ang; }
        for (let k = 0; k <= Math.floor(L / 2); k++) { const f = k / Math.max(1, Math.floor(L / 2)); box(0.1, 1.1, 0.1, 0x8c6238, AX + (BX - AX) * f, 0.55, AZ + (BZ - AZ) * f, false); }
      }
    }
    parent = pb; gl = gb;
  }
  buildContext();
  function ptIn([x, y], pts) { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; }

  // ---------- 바뀌는 것: 객체, 표시
  const dyn = new THREE.Group(); scene.add(dyn);
  let dynGeoms = [];
  const leafG = new THREE.SphereGeometry(1, 16, 12); geoms.push(leafG);
  const trunkG = new THREE.CylinderGeometry(0.75, 1, 1, 8); geoms.push(trunkG);
  const coneG = new THREE.CylinderGeometry(0, 1, 1, 12); geoms.push(coneG);
  let heavy = false;   // 객체가 많으면 수목 그림자 끔
  const pickG = new THREE.CylinderGeometry(1, 1, 1, 10), pickMat = new THREE.MeshBasicMaterial(); geoms.push(pickG);
  // ---------- 수목 지주: 새로 심은 교목에 목재 지주목 + 줄기 감기(녹화마대). 수고 4m 이상이거나 줄기가 굵으면 삼발이, 그 아래는 이각
  // 지주목 지름 6cm, 삼발이 다리는 줄기에서 0.9m 떨어져 박고 높이 1.5m 안팎에서 줄기에 묶음 (국방부 지주목 상세도 L2400·Ø60 참고, 나머지 추정)
  let stakesOn = opts0.stakes !== false;
  const trunkR = (o) => { const { R = 0, B = 0 } = Object.fromEntries((String(o.spec || '').toUpperCase().match(/[RB]\s*[\d.]+/g) || []).map((t) => [t[0], parseFloat(t.slice(1))])); const cm = R || B * 1.2; return cm ? Math.min(0.18, cm / 200) : o.cat === 'tree' && o.type === 'conifer' ? 0.05 : 0.06; };
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xa88762, roughness: 0.85 }), wrapMat = new THREE.MeshStandardMaterial({ color: 0x7d6a4c, roughness: 1 }), tieMat = new THREE.MeshStandardMaterial({ color: 0x2c2a26, roughness: 0.7 });
  const stakeGeo = (() => {   // 높이 1(묶는 높이)·다리 간격 1인 단위 모형. 인스턴스마다 높이만 늘림
    const tri = mergeGeometries([0, 1, 2].map((k) => { const a = k * 2.094 + 0.3, b = new THREE.Vector3(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9), t = new THREE.Vector3(Math.cos(a) * 0.07, 1.06, Math.sin(a) * 0.07);
      const d = t.clone().sub(b), L = d.length(), g = new THREE.CylinderGeometry(0.03, 0.032, L, 7);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((b.x + t.x) / 2, L * d.y / 2, (b.z + t.z) / 2); return g; }));
    const two = mergeGeometries([-1, 1].map((sx) => { const g = new THREE.CylinderGeometry(0.03, 0.032, 1.15, 7); g.translate(sx * 0.32, 0.575, 0); return g; })
      .concat([(() => { const g = new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6); g.rotateZ(Math.PI / 2); g.translate(0, 0.95, 0); return g; })()]));
    const wrap = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); wrap.translate(0, 0.5, 0);
    const tie = new THREE.CylinderGeometry(1, 1, 0.05, 10); 
    [tri, two, wrap, tie].forEach((g) => geoms.push(g));
    return { tri, two, wrap, tie };
  })();
  function addStakes(items) {
    const big = items.filter((it) => it.h >= 4 || it.trunk >= 0.06), small = items.filter((it) => !(it.h >= 4 || it.trunk >= 0.06) && it.h >= 2);
    const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const inst = (geo, mat, list, f, shadow = true) => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((it, i) => im.setMatrixAt(i, f(it))); im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = shadow && !heavy; im.receiveShadow = true; dyn.add(im); };
    const tieH = (it) => Math.min(1.8, Math.max(1.2, it.h * 0.3));
    inst(stakeGeo.tri, woodMat, big, (it) => mx.compose(v.set(it.x, it.y || 0, it.z), q.setFromAxisAngle(up, it.yaw), sc.set(1, tieH(it), 1)));
    inst(stakeGeo.two, woodMat, small, (it) => mx.compose(v.set(it.x, it.y || 0, it.z), q.setFromAxisAngle(up, it.yaw), sc.set(1, 1, 1)));
    const all = big.concat(small);
    inst(stakeGeo.wrap, wrapMat, all, (it) => mx.compose(v.set(it.x, (it.y || 0) + 0.15, it.z), q.identity(), sc.set(it.trunk * 1.35 + 0.01, tieH(it) + 0.1, it.trunk * 1.35 + 0.01)), false);
    inst(stakeGeo.tie, tieMat, all, (it) => mx.compose(v.set(it.x, (it.y || 0) + 0.15 + tieH(it) * 0.92, it.z), q.identity(), sc.set(it.trunk * 1.5 + 0.015, 1, it.trunk * 1.5 + 0.015)), false);
  }
  const shared = (g, color, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(g, mat(color)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = !heavy; m.receiveShadow = !heavy; parent.add(m); return m; };
  const maxFloors = Math.max(KIND.apt.floors, ...buildings.map((a) => a.floors || 0));
  let pickables = [];
  let padMat = null;

  // 조경 에셋 GLB: 종류·수종으로 고름. 없으면(불러오는 중·실패) 아래 코드 모형
  const { treeOv, treeTop, treeR } = treeDimensions(opts0.anchors);
  const glbKey = (o) => {
    // 앵커 수종 바꾸기(as): 도면 수종과 현장 수종이 다를 때 (예: 도면 배롱나무 자리에 실제로는 키 큰 소나무 군식)
    const ov = (o.type === 'tree' || o.type === 'conifer') ? treeOv(o) : null;
    if (ov && ov.as) o = { ...o, label: ov.as, type: /소나무|해송|곰솔|적송|잣나무|전나무|주목|향나무/.test(ov.as) ? 'conifer' : 'tree', _ov: ov };
    if (o.asset && (o.asset.startsWith('kr:') || GLB.FILES[o.asset])) return o.asset;   // 계획 생성기가 고른 에셋
    const lb = o.label || '';
    // 구축 단지(OLD) 놀이터: 그 시절 철제 놀이기구 (tools/make_old_assets.py, KR-OLD)
    if (OLD && o.cat !== 'tree') {
      if (/회전\s*무대|뺑뺑이|회전놀이/.test(lb)) return 'kr:KR-OLD-004_merry_go_round';
      if (/정글\s*짐/.test(lb)) return 'kr:KR-OLD-005_jungle_gym';
      if (/철봉/.test(lb)) return 'kr:KR-OLD-006_chin_bars';
      if (o.type === 'swing') return 'kr:KR-OLD-001_steel_swing';
      if (o.type === 'slide') return 'kr:KR-OLD-002_steel_slide';
      if (o.type === 'seesaw') return 'kr:KR-OLD-003_steel_seesaw';
      if (o.type === 'shelter') return 'kr:KR-OLD-007_wisteria_pergola';   // 그 시절 쉼터는 등나무 퍼걸러 (평지붕·태양광 쉼터는 신축)
      if (o.type === 'bench') return 'kr:KR-OLD-008_wood_bench';
      if (/허리/.test(lb)) return 'kr:KR-OLD-009_waist_twister';
    }
    switch (o.type) {
      // 수목: 도면 수종 이름으로 수종별 형상(tree:*)을 먼저 찾고, 없으면 기본 4종
      case 'tree': return /메타|낙우송/.test(lb) ? 'metasequoia' : /느티|팽나무|푸조/.test(lb) ? 'hackberry' : GLB.speciesKey(lb) || (treeTop(o) >= 7 ? 'hackberry' : 'multistem');
      case 'conifer': return /메타|낙우송/.test(lb) ? 'metasequoia' : /소나무|해송|곰솔|적송/.test(lb) && treeTop(o) >= 8 && GLB.speciesKey('키큰소나무') ? GLB.speciesKey('키큰소나무') : /소나무|해송|곰솔|반송/.test(lb) ? 'pine' : GLB.speciesKey(lb) || 'pine';   // 8m 넘는 소나무는 키 큰 군식형
      case 'shrub': return /억새|수크령|그라스|그래스|갈대|사초|띠/.test(lb) ? 'grass' : null;
      // 한국 신축 단지 일반 시설 (KR): 실제 단지 사진에서 본 형태. 놀이시설은 크기로 탑 세트·배·흔들놀이를 고름
      case 'shelter': return 'kr:KR-FAC-002_flat_shelter';
      case 'canopy': return 'shadeSail';
      case 'play': { const big = Math.max(o.w || 0, o.d || 0); return big >= 4.5 && Math.min(o.w, o.d) >= 3 ? 'kr:KR-PLY-001_play_tower' : big >= 3.2 ? 'kr:KR-PLY-002_boat_play' : 'kr:KR-PLY-003_spring_rider'; }
      case 'pool': return 'kr:KR-WAT-001_reflecting_pool';
      case 'cafe': return 'kr:KR-FAC-001_cafe_pavilion';
      case 'framebench': return 'kr:KR-FAC-003_frame_bench';
      case 'garden': return 'kr:KR-FAC-004_planter_box';
      case 'lamp': return 'kr:KR-LGT-001_security_lamp';
      case 'recycle': return 'kr:KR-FAC-005_recycle_house';
      case 'vent': return 'kr:KR-FAC-006_vent_box';
      // 볼라드: 이름에 화강·석재 → 원형 석재, 강관·반사띠 → 단순 강관, 그 밖에는 이 단지에 쓰인 슬리브형 (스테인리스 봉 + 굵은 슬리브)
      case 'bollard': return /화강|석재|STONE/i.test(lb) ? 'kr:KR-FAC-008_bollard_stone' : /강관|반사띠|PIPE/i.test(lb) ? 'kr:KR-FAC-007_bollard_steel' : 'kr:KR-FAC-010_bollard_sleeve';
      case 'guard': return 'kr:KR-FAC-009_guard_house';
      case 'gate': return 'kr:KR-GTE-001_vehicle_gate';
      case 'pedgate': return 'kr:KR-GTE-002_pedestrian_gate';
      case 'parking': return 'kr:KR-PRK-001_parking_entrance';
      case 'parkwall': return 'kr:KR-PRK-002_parking_wall_entrance';
      case 'carbar': return 'kr:KR-GTE-003_car_barrier';
      case 'picnic': return 'kr:KR-FAC-011_table_set';
      case 'bench': return 'kr:KR-FAC-012_bench_back';
      case 'seatwall': return 'kr:KR-FAC-013_seat_wall';
      // 운동기구: 도면 이름으로 (주민운동시설 블록 이름: 역기올리기·어깨유연성운동·허리돌리기·파도타기·독립형 달리기운동)
      case 'fitness': return /역기|가슴|밀기|PRESS/i.test(lb) ? 'kr:KR-FIT-003_chest_press' : /허리|트위스트|TWIST/i.test(lb) ? 'kr:KR-FIT-002_waist_twister' : /파도|흔들|WAVE|SURF/i.test(lb) ? 'kr:KR-FIT-004_wave_board' : /달리기|걷기|WALK/i.test(lb) ? 'kr:KR-FIT-005_air_walker' : 'kr:KR-FIT-001_shoulder_wheel';
      case 'barrier': return 'kr:KR-WAL-001_noise_barrier';
      case 'pond': return 'mirrorPond';
      case 'rock': return 'boulder';
      default: return null;
    }
  };
  const RULE_KEY = { lamp: 'kr:KR-LGT-001_security_lamp', bollard: 'kr:KR-FAC-010_bollard_sleeve', gate: 'kr:KR-GTE-001_vehicle_gate', pedgate: 'kr:KR-GTE-002_pedestrian_gate',
    guard: 'kr:KR-FAC-009_guard_house', parking: 'kr:KR-PRK-001_parking_entrance', parkwall: 'kr:KR-PRK-002_parking_wall_entrance', carbar: 'kr:KR-GTE-003_car_barrier', roundplanter: 'kr:KR-FAC-014_round_planter', kidsstation: 'kr:KR-FAC-015_kids_station', barrier: 'kr:KR-WAL-001_noise_barrier' };
  const ruleKey = (pr) => RULE_KEY[pr.type] || null;
  const glbModel = (o, key) => {
    if (o.cat === 'tree') {   // 수종마다 같은 모양이 반복되지 않게 방향·크기를 좌표 시드로 조금씩 (도면 치수보다 커지지 않게 줄이기만)
      const hk = 0.88 + hash(o.x * 1.7, o.y) * 0.24, rk = 0.9 + hash(o.y, o.x * 1.3) * 0.2, m = GLB.place(key, { r: treeR(o) * rk, h: treeTop(o) * hk, fit: 'tree', shadow: !heavy });
      if (m) m.rotation.y = hash(o.y, o.x) * Math.PI * 2;
      return m;
    }
    if (o.r && !o.w) return GLB.place(key, { w: 2 * o.r, d: 2 * o.r, shadow: !heavy });
    if (/^kr:KR-(LGT|FAC-00[78]|FAC-01[0-5]|GTE-003|FIT)/.test(key)) return GLB.place(key, { fit: 'native' });   // 보안등·볼라드: 실제 크기
    // KR 에셋은 실제 크기로 만든 모형이라 높이로 줄이지 않고 바닥 크기 안에만 맞춤 (키우는 것은 15%까지)
    return GLB.place(key, { w: o.w, d: o.d, h: o.type === 'pond' || key.startsWith('kr:') ? 0 : o.h, fit: o.type === 'pond' ? 'stretch' : 'footprint', maxScale: key.startsWith('kr:') ? 1.15 : Infinity });
  };

  function model3d(o, X, Z) {
    const g = new THREE.Group(); g.position.set(X, groundAt(o.x, o.y), Z); g.rotation.y = (o.rot || 0) * Math.PI / 180;   // 무리는 그 자리 땅(동 안이면 동 바닥) 높이
    const pb = parent, lb = lift; parent = g; lift = null;
    const w = o.w, d = o.d;
    const tag = (s, y) => { const t = label(s); t.position.set(0, y, 0); g.add(t); };
    // 소형 건물: 벽·기단·창(창틀)·출입문·캐노피·파라펫. 남쪽(+Z)이 정면
    const building = (wall, roof, h, name, green, opt = {}) => {
      const W = w - 0.2, D = d - 0.2, wy = opt.winY || h * 0.55, wh = opt.winH || Math.min(1.4, h * 0.38);
      box(W, h, D, wall, 0, h / 2, 0);
      box(W + 0.08, 0.45, D + 0.08, 0xc9c3b6, 0, 0.22, 0, false);
      const win = (side, L, skipMid) => {
        const n = opt.noWin ? 0 : Math.max(1, Math.floor(L / (opt.bay || 2.2)));
        for (let k = 0; k < n; k++) {
          if (skipMid && k === Math.floor((n - 1) / 2)) continue;
          const u = -L / 2 + ((k + 0.5) * L) / n, ww = Math.min(1.5, (L / n) * 0.7);
          const at = (o, t) => side === 's' ? [u, D / 2 + o, ww + t, 0.04] : side === 'n' ? [u, -D / 2 - o, ww + t, 0.04] : side === 'e' ? [W / 2 + o, u, 0.04, ww + t] : [-W / 2 - o, u, 0.04, ww + t];
          const f = at(0.02, 0.14); box(f[2], wh + 0.14, f[3], 0xfafaf7, f[0], wy, f[1], false);
          const g2 = at(0.05, 0); box(g2[2], wh, g2[3], 0x9cc3d4, g2[0], wy, g2[1], false);
        }
      };
      win('s', W, true); win('n', W); win('e', D); win('w', D);
      if (opt.band) box(W + 0.04, h * 0.42, 0.04, 0x9cc3d4, 0, h * 0.5, D / 2 + 0.03, false);   // 커뮤니티: 전면 유리 커튼월
      box(1.3, 2.3, 0.08, 0x4f6a75, 0, 1.15 + 0.1, D / 2 + 0.05, false);                      // 출입문
      box(1.5, 2.45, 0.05, 0xfafaf7, 0, 1.2 + 0.1, D / 2 + 0.02, false);
      box(Math.min(W, 2.4), 0.14, 1.1, roof, 0, 2.7, D / 2 + 0.55);                            // 캐노피
      box(w, 0.2, d, roof, 0, h + 0.1, 0);
      for (const z of [d / 2 - 0.08, -d / 2 + 0.08]) box(w, 0.45, 0.16, roof, 0, h + 0.42, z);
      for (const x of [w / 2 - 0.08, -w / 2 + 0.08]) box(0.16, 0.45, d - 0.32, roof, x, h + 0.42, 0);
      if (green) { box(w - 0.6, 0.14, d - 0.6, 0x9fd49a, 0, h + 0.27, 0, false); for (const x of [-0.25, 0.25]) { const m = new THREE.Mesh(leafG, mat(0x86c97f)); m.position.set(w * x, h + 0.6, 0); m.scale.set(0.45, 0.35, 0.45); m.castShadow = true; parent.add(m); } }
      if (opt.sign) box(Math.min(W * 0.6, 3), 0.45, 0.06, 0x2f6b3d, 0, h - 0.45, D / 2 + 0.05, false);
      if (name) tag(name, h + 1.2);
    };
    const gk = glbKey(o), gm = gk && GLB.get(gk) && o.cat !== 'tree' ? glbModel(o, gk) : null;   // 수목은 draw()에서 수종별로 묶어 그림
    if (gm && o.type === 'play' && !OLD && GLB.get('ground:play_teal')) {   // 구축 놀이터는 모래 바닥 그대로   // 놀이시설 밑 탄성포장 (안전거리만큼 넓게, 모서리 둥글게)
      const pw = (o.w || 3) + 3, pd = (o.d || 3) + 3, r = 1.2, sh = new THREE.Shape();
      sh.moveTo(-pw / 2 + r, -pd / 2); sh.lineTo(pw / 2 - r, -pd / 2); sh.quadraticCurveTo(pw / 2, -pd / 2, pw / 2, -pd / 2 + r); sh.lineTo(pw / 2, pd / 2 - r); sh.quadraticCurveTo(pw / 2, pd / 2, pw / 2 - r, pd / 2);
      sh.lineTo(-pw / 2 + r, pd / 2); sh.quadraticCurveTo(-pw / 2, pd / 2, -pw / 2, pd / 2 - r); sh.lineTo(-pw / 2, -pd / 2 + r); sh.quadraticCurveTo(-pw / 2, -pd / 2, -pw / 2 + r, -pd / 2);
      const pg = new THREE.ShapeGeometry(sh); pg.rotateX(-Math.PI / 2); dynGeoms.push(pg);
      if (!padMat) padMat = holeTest(GLB.groundMat('ground:play_teal'));   // 옹벽 아래 낮은 길(지면 구멍)에 걸치지 않게
      const pad = new THREE.Mesh(pg, padMat); pad.position.y = 0.04; pad.receiveShadow = true; pad.userData.glb = true; g.add(pad); drapeIn(pad, g);
    }
    if (gm) { g.add(gm); parent = pb; lift = lb; return g; }
    switch (o.type) {
      case 'tree': {   // 도면 규격 H(수고)가 있으면 그 높이
        const r = o.r || 1.5, s = 0.85 + hash(o.x, o.y) * 0.3, top = o.h && o.spec ? o.h : 2.4 + r * 1.6, th = Math.max(1.2, top - r * 1.6 * s);
        shared(trunkG, C.trunk, 0, th / 2, 0, 0.16, th, 0.16);
        shared(leafG, C.leaf[Math.floor(hash(o.y, o.x) * 3)], 0, th + r * 0.7 * s, 0, r, r * 0.9 * s, r);
        break;
      }
      case 'conifer': {
        const r = o.r || 1.2, top = o.h && o.spec ? o.h : 4.4, th = Math.min(1.2, top * 0.25), ch = top - th * 0.8;
        shared(trunkG, C.trunk, 0, th / 2, 0, 0.14, th, 0.14);
        shared(coneG, C.conifer[0], 0, th * 0.8 + ch * 0.36, 0, r, ch * 0.72, r);
        shared(coneG, C.conifer[1], 0, th * 0.8 + ch * 0.68, 0, r * 0.72, ch * 0.64, r * 0.72);
        break;
      }
      case 'shrub': { const m = new THREE.Mesh(leafG, mat(C.shrub)); m.scale.set(o.r, o.r * 0.8, o.r); m.position.set(0, o.r * 0.7, 0); m.castShadow = true; g.add(m); break; }
      case 'shelter':
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.14, 2.6, 0.14, C.post, a * (w / 2 - 0.2), 1.3, b * (d / 2 - 0.2));
        for (let k = -3; k <= 3; k++) box(0.08, 0.14, d, C.wood, k * (w / 7), 2.7, 0);
        box(w, 0.12, 0.12, C.post, 0, 2.6, -(d / 2 - 0.2)); box(w, 0.12, 0.12, C.post, 0, 2.6, d / 2 - 0.2);
        box(w * 0.6, 0.08, 0.45, C.wood, 0, 0.45, 0); break;
      case 'firezone': {   // 소방자동차 전용구역 노면 표시: 노란 빗금 테두리(두께 30cm, 간격 50cm) + 글자 (소방기본법 시행령 별표 2의5)
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: fireTex(w, d), transparent: true, roughness: 0.8, depthWrite: false }));
        dynGeoms.push(m.geometry); m.geometry.rotateX(-Math.PI / 2); m.position.y = 0.045; m.receiveShadow = true; m.renderOrder = 2; g.add(m); drapeIn(m, g); break;
      }
      case 'seatwall': box(w, 0.38, d, 0xbdb7aa, 0, 0.19, 0); box(w + 0.04, 0.05, d + 0.06, C.wood, 0, 0.405, 0); break;   // 앉음벽: 석재 벽 + 목재 좌판
      case 'bench': box(w, 0.08, d, C.wood, 0, 0.45, 0); box(w, 0.4, 0.06, C.wood, 0, 0.7, -d / 2 + 0.05); box(0.08, 0.42, d * 0.8, C.metal, -w / 2 + 0.2, 0.21, 0); box(0.08, 0.42, d * 0.8, C.metal, w / 2 - 0.2, 0.21, 0); break;
      // ---- 쉼터·휴게
      case 'pavilion': {   // 정자: 마루 + 기둥 4 + 단청 띠 + 기와 모임지붕
        const s2 = Math.min(w, d) / 2 - 0.35;
        box(w - 0.4, 0.45, d - 0.4, 0xa07850, 0, 0.23, 0); box(1.2, 0.22, 0.5, 0xa07850, 0, 0.11, d / 2 - 0.05);
        for (const [x, z] of [[-s2, -s2], [s2, -s2], [-s2, s2], [s2, s2]]) cyl(0.13, 0.15, 2.7, 0x7a4a2c, x, 1.8, z, 10);
        for (const z of [-s2, s2]) box(2 * s2 + 0.3, 0.28, 0.22, 0x3f7a5a, 0, 3.1, z); for (const x of [-s2, s2]) box(0.22, 0.28, 2 * s2 + 0.3, 0x3f7a5a, x, 3.1, 0);
        for (const z of [-s2, s2]) box(2 * s2, 0.08, 0.24, 0xb5523b, 0, 2.92, z);
        for (const x of [-s2, s2]) box(0.06, 0.35, 2 * s2, 0x7a4a2c, x, 0.75, 0); box(2 * s2, 0.35, 0.06, 0x7a4a2c, 0, 0.75, -s2);   // 난간 (앞은 열림)
        const rf = cyl(0.25, Math.hypot(w, d) / 2 + 0.25, 1.3, 0x5b6164, 0, 3.85, 0, 4); rf.rotation.y = Math.PI / 4;
        cyl(0.05, 0.25, 0.35, 0x4a4f52, 0, 4.65, 0, 4).rotation.y = Math.PI / 4;
        break;
      }
      case 'canopy': {   // 그늘막: 기둥 4 + 낮은 사각뿔 천막
        const s2x = w / 2 - 0.2, s2z = d / 2 - 0.2;
        for (const [x, z] of [[-s2x, -s2z], [s2x, -s2z], [-s2x, s2z], [s2x, s2z]]) cyl(0.05, 0.05, 2.6, C.metal, x, 1.3, z, 8);
        const t = cyl(0.05, Math.hypot(w, d) / 2, 0.55, 0xf5f1e6, 0, 2.85, 0, 4); t.rotation.y = Math.PI / 4; t.scale.set(1, 1, d / w);
        break;
      }
      case 'picnic': {
        box(w * 0.8, 0.06, 0.8, C.wood, 0, 0.76, 0);
        for (const z of [-0.65, 0.65]) box(w * 0.8, 0.05, 0.3, C.wood, 0, 0.45, z);
        for (const x of [-w * 0.3, w * 0.3]) { box(0.08, 0.75, 0.08, C.post, x, 0.38, 0); box(0.08, 0.06, 1.6, C.post, x, 0.4, 0); }
        break;
      }
      case 'parasol': {
        cyl(0.5, 0.5, 0.05, 0xf2efe8, 0, 0.75, 0, 20); cyl(0.04, 0.04, 2.45, C.metal, 0, 1.22, 0, 8);
        cyl(0.04, Math.min(w, d) / 2, 0.45, 0xe58e5a, 0, 2.3, 0, 10);
        for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; box(0.42, 0.45, 0.42, 0xd9d4c8, Math.cos(a) * 0.85, 0.23, Math.sin(a) * 0.85); }
        break;
      }
      case 'swingbench': {   // 흔들 벤치: 양쪽 A형 틀 + 지붕 + 매단 의자
        for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-0.45, 0.45]) { const m = box(0.08, 2, 0.08, C.wood, x, 1, z * 0.55); m.rotation.x = z > 0 ? -0.22 : 0.22; }
        box(w, 0.1, 0.1, C.wood, 0, 1.98, 0); box(w + 0.2, 0.06, d, 0xe9e3d5, 0, 2.08, 0);
        for (const x of [-w * 0.3, w * 0.3]) cyl(0.012, 0.012, 1.4, C.metal, x, 1.28, 0, 6);
        box(w * 0.7, 0.06, 0.5, C.wood, 0, 0.55, 0); box(w * 0.7, 0.4, 0.05, C.wood, 0, 0.78, -0.25);
        break;
      }
      // ---- 놀이·운동
      case 'swing': {
        for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const s of [-1, 1]) { const m = box(0.09, 2.45, 0.09, 0x3c7fbf, x, 1.18, s * 0.42); m.rotation.x = s * 0.33; }
        box(w, 0.1, 0.1, 0x3c7fbf, 0, 2.3, 0);
        for (const x of [-w * 0.2, w * 0.2]) { for (const dz of [-0.12, 0.12]) cyl(0.012, 0.012, 1.75, C.metal, x, 1.38, dz, 6); box(0.48, 0.05, 0.22, 0xe8b43a, x, 0.5, 0); }
        break;
      }
      case 'slide': {
        const tx = -w / 2 + 0.6;
        for (const [x, z] of [[tx - 0.45, -0.45], [tx + 0.45, -0.45], [tx - 0.45, 0.45], [tx + 0.45, 0.45]]) box(0.08, 2.0, 0.08, 0x3c7fbf, x, 1.0, z);
        box(1.0, 0.08, 1.0, 0xe9d9a8, tx, 1.4, 0); box(1.0, 0.5, 0.05, 0x3c7fbf, tx, 1.7, -0.5); box(1.0, 0.18, 1.0, 0xc14828, tx, 2.1, 0);
        for (let k = 0; k < 4; k++) box(0.05, 0.05, 0.7, C.metal, tx - 0.55, 0.3 + k * 0.33, 0);   // 사다리
        const L = Math.hypot(w - 1.1, 1.35), ch = box(L, 0.06, 0.6, 0xe8b43a, tx + 0.5 + (w - 1.1) / 2, 0.75, 0); ch.rotation.z = -Math.atan2(1.35, w - 1.1);
        for (const z of [-0.3, 0.3]) { const r = box(L, 0.18, 0.04, 0xe8b43a, tx + 0.5 + (w - 1.1) / 2, 0.85, z); r.rotation.z = ch.rotation.z; }
        break;
      }
      case 'seesaw': {
        box(0.3, 0.4, 0.3, 0x3c7fbf, 0, 0.2, 0);
        const tilt = 0.12, pl = box(w, 0.08, 0.3, 0xe8b43a, 0, 0.45, 0); pl.rotation.z = tilt;
        for (const s of [-1, 1]) { const x = s * (w / 2 - 0.35), y = 0.45 + Math.tan(tilt) * x; box(0.35, 0.05, 0.32, 0xc14828, x, y + 0.06, 0); cyl(0.02, 0.02, 0.35, C.metal, x - s * 0.22, y + 0.24, 0, 6); }
        break;
      }
      case 'dogpark': {   // 반려견 놀이터: 잔디 바닥 + 낮은 울타리 + 허들·터널
        box(w - 0.1, 0.03, d - 0.1, 0xcfe6b3, 0, 0.02, 0, false);
        const rail = (len, x, z, along) => { for (const y of [0.4, 1.0]) box(along ? len : 0.05, 0.06, along ? 0.05 : len, 0xb08a5c, x, y, z, false); };
        rail(w, 0, -d / 2, true); rail(w, 0, d / 2, true); rail(d, -w / 2, 0, false); rail(d, w / 2, 0, false);
        for (let k = 0; k <= Math.round(w / 1.5); k++) for (const z of [-d / 2, d / 2]) box(0.08, 1.15, 0.08, C.post, -w / 2 + (k * w) / Math.round(w / 1.5), 0.58, z, false);
        for (let k = 0; k <= Math.round(d / 1.5); k++) for (const x of [-w / 2, w / 2]) box(0.08, 1.15, 0.08, C.post, x, 0.58, -d / 2 + (k * d) / Math.round(d / 1.5), false);
        for (const x of [-w * 0.2, w * 0.05]) { for (const z of [-0.5, 0.5]) box(0.05, 0.6, 0.05, 0xe8b43a, x, 0.3, z); box(0.05, 0.05, 1, 0xc14828, x, 0.5, 0); }
        const tg = new THREE.CylinderGeometry(0.4, 0.4, 1.6, 16, 1, true, 0, Math.PI); const tn = add(tg, 0x3c7fbf, w * 0.28, 0, -0.6, true, { side: THREE.DoubleSide }); tn.rotation.z = Math.PI / 2; tn.rotation.y = 0;
        break;
      }
      case 'stage': {   // 계단식 스탠드: 뒤(-Z)로 올라가는 3단 + 나무 좌판
        const n = 3, td = d / n;
        for (let k = 0; k < n; k++) { const h = 0.45 * (k + 1); box(w, h, td, 0xd8d2c6, 0, h / 2, d / 2 - td * (k + 0.5)); box(w - 0.2, 0.05, td * 0.6, C.wood, 0, h + 0.03, d / 2 - td * (k + 0.5) + td * 0.15); }
        break;
      }
      // ---- 수경·정원
      case 'waterwall': {
        box(w, 2.2, 0.4, 0xb9b1a3, 0, 1.1, -d / 2 + 0.2);
        add(new THREE.BoxGeometry(w * 0.8, 1.7, 0.03), 0x9fd3e6, 0, 1.25, -d / 2 + 0.42, false, { emissive: 0x6fb8d6, emissiveIntensity: 0.25 });
        box(w, 0.35, d - 0.4, 0xcfc8bb, 0, 0.18, 0.2); box(w - 0.2, 0.03, d - 0.6, 0x9fd3e6, 0, 0.36, 0.2, false);
        break;
      }
      case 'pond': {
        const wa = cyl(1, 1, 0.08, 0x8fc9dc, 0, 0.05, 0, 28, false); wa.scale.set(w / 2 - 0.2, 1, d / 2 - 0.2);
        for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 + 0.12 * hash(k, w), 0), mat(0xa39d92)); dynGeoms.push(st.geometry); st.position.set(Math.cos(a) * (w / 2 - 0.15), 0.12, Math.sin(a) * (d / 2 - 0.15)); st.scale.y = 0.6; st.castShadow = true; g.add(st); }
        for (const [x, z] of [[-0.5, 0.2], [0.4, -0.3], [0.9, 0.4]]) { const lp = cyl(0.22, 0.22, 0.02, 0x6fae62, x, 0.11, z, 12, false); lp.scale.z = 0.8; }
        break;
      }
      case 'garden': {
        box(w, 0.45, 0.08, C.wood, 0, 0.23, d / 2 - 0.04); box(w, 0.45, 0.08, C.wood, 0, 0.23, -d / 2 + 0.04);
        box(0.08, 0.45, d, C.wood, w / 2 - 0.04, 0.23, 0); box(0.08, 0.45, d, C.wood, -w / 2 + 0.04, 0.23, 0);
        box(w - 0.16, 0.36, d - 0.16, 0x6b4f35, 0, 0.18, 0, false);
        for (let i = 0; i < Math.floor(w / 0.5); i++) for (const z of [-d * 0.22, d * 0.22]) { const m = new THREE.Mesh(leafG, mat(i % 3 ? 0x7cbf72 : 0x9bcf6a)); m.position.set(-w / 2 + 0.3 + i * 0.5, 0.48, z); m.scale.set(0.18, 0.14, 0.18); g.add(m); }
        break;
      }
      case 'planter': {
        box(w, 0.7, d, 0xd8d4cc, 0, 0.35, 0); box(w - 0.15, 0.05, d - 0.15, 0x6b4f35, 0, 0.71, 0, false);
        { const m = new THREE.Mesh(leafG, mat(C.shrub)); m.position.set(0, 1.05, 0); m.scale.set(w * 0.32, 0.42, d * 0.32); m.castShadow = true; g.add(m); }
        for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; sphere(0.09, [0xe58e9a, 0xf2d15c, 0xffffff][k % 3], Math.cos(a) * w * 0.36, 0.8, Math.sin(a) * d * 0.36); }
        break;
      }
      case 'arch': {
        for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) { box(0.1, 2.0, 0.1, 0xf5f2ea, x, 1.0, -0.25); box(0.1, 2.0, 0.1, 0xf5f2ea, x, 1.0, 0.25); for (let k = 0; k < 5; k++) box(0.04, 0.04, 0.55, 0xf5f2ea, x, 0.3 + k * 0.4, 0); }
        for (const z of [-0.25, 0.25]) { const t = add(new THREE.TorusGeometry(w / 2 - 0.1, 0.05, 8, 24, Math.PI), 0xf5f2ea, 0, 2.0, z); t.castShadow = true; }
        for (let k = 0; k < 9; k++) { const a = (k / 8) * Math.PI, m = new THREE.Mesh(leafG, mat(k % 2 ? 0x77bd73 : 0x86c97f)); m.position.set(Math.cos(a) * (w / 2 - 0.1), 2.0 + Math.sin(a) * (w / 2 - 0.1), 0); m.scale.set(0.28, 0.24, 0.36); g.add(m); }
        break;
      }
      // ---- 편의
      case 'bike': {   // 자전거 보관대: 뒤쪽 기둥 + 기운 지붕 + 거치대
        for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) { box(0.08, 2.3, 0.08, C.metal, x, 1.15, -d / 2 + 0.2); box(0.08, 0.08, d, C.metal, x, 2.25, 0); }
        const rf = box(w + 0.2, 0.06, d + 0.2, 0xcfe0e6, 0, 2.3, 0); rf.rotation.x = -0.08;
        const n = Math.max(3, Math.floor(w / 0.9));
        for (let k = 0; k < n; k++) { const x = -w / 2 + 0.45 + k * ((w - 0.9) / (n - 1)); const t = add(new THREE.TorusGeometry(0.35, 0.03, 6, 16, Math.PI), C.metal, x, 0, 0.1); t.rotation.y = Math.PI / 2; }
        for (const x of [-w * 0.25, w * 0.15]) { for (const z of [-0.45, 0.5]) { const wh = add(new THREE.TorusGeometry(0.32, 0.03, 6, 18), 0x333a36, x, 0.34, z); wh.rotation.y = Math.PI / 2; } box(0.04, 0.04, 0.9, 0x2f6b3d, x, 0.6, 0.02); }
        break;
      }
      case 'recycle': {   // 분리수거장: 지붕 + 뒷벽 + 색 수거함
        for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) box(0.1, 2.3, 0.1, C.metal, x, 1.15, z);
        box(w + 0.2, 0.1, d + 0.3, 0x6f8a78, 0, 2.38, 0); box(w - 0.2, 1.6, 0.06, 0xd9d4c8, 0, 0.9, -d / 2 + 0.12);
        [0x3c7fbf, 0xe8b43a, 0x6fae62, 0x8d969a].forEach((c, k) => { const x = -w / 2 + 0.6 + k * ((w - 1.2) / 3); box(0.75, 1.0, 0.8, c, x, 0.5, -0.1); box(0.78, 0.06, 0.83, 0x55605a, x, 1.03, -0.1); });
        break;
      }
      case 'drink': cyl(0.18, 0.22, 0.85, 0xb9b1a3, 0, 0.43, 0, 12); cyl(0.3, 0.22, 0.14, 0xd8d4cc, 0, 0.92, 0, 16); cyl(0.02, 0.02, 0.15, C.metal, 0, 1.05, 0.12, 6); break;
      case 'bbq': {
        for (const [x, z] of [[-0.3, -0.2], [0.3, -0.2], [-0.3, 0.2], [0.3, 0.2]]) box(0.05, 0.75, 0.05, C.metal, x, 0.38, z);
        box(0.8, 0.25, 0.5, 0x2f3533, 0, 0.85, 0); const lid = add(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 16, 1, false, 0, Math.PI), 0x2f3533, 0, 0.97, 0); lid.rotation.z = Math.PI / 2;
        for (const x of [-0.55, 0.55]) box(0.3, 0.04, 0.45, C.wood, x, 0.88, 0);
        break;
      }
      case 'lamp': cyl(0.05, 0.07, 3.4, C.metal, 0, 1.7, 0, 8); { const m = add(new THREE.SphereGeometry(0.2, 12, 10), 0xfff2c0, 0, 3.5, 0, false, { emissive: 0xffe08a, emissiveIntensity: 0.6 }); m.castShadow = false; } break;
      case 'play':
        box(w - 0.2, 0.05, d - 0.2, 0xeadcb8, 0, 0.05, 0, false);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cyl(0.07, 0.07, 2.4, 0x5a8fc0, a * 0.9 - 0.6, 1.2, b * 0.9, 8);
        box(2, 0.14, 2, 0xe8b43a, -0.6, 1.4, 0); box(2.2, 0.1, 2.2, 0x5a8fc0, -0.6, 2.45, 0);
        { const sl = box(0.7, 0.08, 2.4, 0xe0604a, 1.3, 0.75, 0); sl.rotation.z = -0.5; }
        tag('놀이터', 3.4); break;
      case 'fitness': cyl(0.05, 0.05, 2, C.metal, -0.6, 1, 0, 8); cyl(0.05, 0.05, 2, C.metal, 0.6, 1, 0, 8); box(1.3, 0.07, 0.07, C.metal, 0, 1.95, 0); box(0.5, 0.5, 0.3, 0x5a8fc0, 0, 0.5, 0.4); break;
      case 'fountain': { const r = Math.min(w, d) / 2; cyl(r, r * 1.03, 0.45, 0xd8d4cc, 0, 0.23, 0, 28); cyl(r * 0.88, r * 0.88, 0.05, 0x9fd3e6, 0, 0.47, 0, 28); cyl(0.15, 0.2, 1.1, 0xcfcac0, 0, 0.6, 0, 10); break; }
      case 'deck': box(w, 0.22, d, 0xb98c5e, 0, 0.12, 0); break;
      case 'sculpture': box(0.7, 0.5, 0.7, 0xd8d4cc, 0, 0.25, 0); { const tg = new THREE.TorusGeometry(0.42, 0.11, 12, 32); const m = add(tg, 0xd0a060, 0, 1.15, 0); m.rotation.y = 0.6; } cyl(0.05, 0.05, 2, 0xd0a060, 0, 1.3, 0, 8); break;
      case 'clock': cyl(0.09, 0.12, 3, 0x55605a, 0, 1.5, 0, 10); box(0.6, 0.6, 0.6, 0x55605a, 0, 3.3, 0); break;
      case 'kiosk': box(w - 0.4, 2.5, d - 0.4, 0xf6efe2, 0, 1.25, 0); box(w + 0.2, 0.12, d + 0.2, 0xe58e5a, 0, 2.7, 0); tag('카페', 3.6); break;
      case 'community': building(0xf3f0e8, 0xd9d4c8, o.h || 4.2, '커뮤니티', true, { band: true, sign: true }); break;
      case 'office': building(0xece8de, 0xc9c2b4, o.h || 3.5, '관리동', false, { sign: true }); break;
      case 'guard': building(0xe8e4da, 0xb9b2a4, o.h || 3, '경비실', false, { bay: 1.6 }); break;
      case 'annex': building(0xf2ece0, 0xb0704a, o.h || 3.8, '별채'); break;
      case 'shed': building(0xb89a72, 0x8a6542, o.h || 2.6, '', false, { noWin: true }); break;
      case 'manhole': cyl(o.r, o.r, 0.06, 0x55605a, 0, 0.06, 0, 20, false); cyl(0.04, 0.04, 1.4, C.obstacle, 0, 0.7, 0, 6, false); box(0.5, 0.3, 0.02, C.obstacle, 0.25, 1.25, 0, false); break;
      case 'rock': { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(o.r, 0), mat(0x9a948a)); dynGeoms.push(m.geometry); m.scale.set(1, 0.6, 1); m.position.y = o.r * 0.4; m.castShadow = true; g.add(m); break; }
      default: box(w, Math.max(0.4, o.h || 1), d, 0xd9cdb8, 0, Math.max(0.4, o.h || 1) / 2, 0);
    }
    parent = pb; lift = lb;
    return g;
  }

  function ring(X, Z, r, color, y = 0.08, width = 0.12, dashed = false) {
    const g = new THREE.RingGeometry(r, r + width, 48); g.rotateX(-Math.PI / 2); dynGeoms.push(g);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: dashed, opacity: dashed ? 0.55 : 1, depthWrite: false }));
    m.position.set(X, y + TY(X, Z), Z); m.renderOrder = 5; dyn.add(m); return m;
  }

  // ---------- 노면표시 (규칙 7): 횡단보도 흰 줄(폭 45cm·간격 45cm), 과속방지턱(노랑·검정 빗금, 높이 8cm·너비 1.8m 원호형). 땅을 따라 휨
  const markMat = new THREE.MeshStandardMaterial({ color: 0xf1f0ea, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); mats.set('roadMark', markMat);
  let humpTex = null;
  const humpMat = () => { if (!humpTex) { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#f2c230'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#1d1d1f'; for (let k = -128; k < 256; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 32, 0); g.lineTo(k + 160, 128); g.lineTo(k + 128, 128); g.closePath(); g.fill(); } humpTex = new THREE.CanvasTexture(c); humpTex.colorSpace = THREE.SRGBColorSpace; humpTex.wrapS = humpTex.wrapT = THREE.RepeatWrapping; humpTex.anisotropy = 8; }
    return mats.get('hump') || (mats.set('hump', new THREE.MeshStandardMaterial({ map: humpTex, roughness: 0.7 })), mats.get('hump')); };
  function roadMark(pr, X, Z) {
    const g = new THREE.Group(), base = TY(X, Z); g.position.set(X, base, Z); g.rotation.y = (pr.rot || 0) * Math.PI / 180;
    if (pr.type === 'crosswalk') {   // 로컬 X = 건너는 방향(줄을 늘어놓는 방향), 로컬 Z = 차가 다니는 방향(줄 길이)
      const { stripe, gap } = LAW_CW, pos = [], idx = [], L = pr.len, W = pr.w;
      for (let u = -L / 2 + 0.3; u + stripe <= L / 2 - 0.2; u += stripe + gap) { const o = pos.length / 3; pos.push(u, 0, -W / 2, u + stripe, 0, -W / 2, u + stripe, 0, W / 2, u, 0, W / 2); idx.push(o, o + 2, o + 1, o, o + 3, o + 2); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); dynGeoms.push(geo);
      const m = new THREE.Mesh(geo, markMat); m.position.y = 0.05; m.receiveShadow = true; g.add(m); drapeIn(m, g, base, 1.0);
    } else {   // 과속방지턱: 로컬 X = 진행 방향(너비 d), 로컬 Z = 차로 폭(len). 윗면은 원호(포물선 근사)
      const d = pr.d || 1.8, L = pr.len || 6, H = 0.08, geo = new THREE.BoxGeometry(d, 1, L, 12, 1, 1), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), top = p.getY(i) > 0; p.setY(i, top ? H * Math.max(0, 1 - (2 * x / d) ** 2) + 0.005 : -0.03); }
      geo.computeVertexNormals(); dynGeoms.push(geo); humpMat().map.repeat.set(1, L / 1.2);
      const m = new THREE.Mesh(geo, humpMat()); m.position.y = 0.03; m.castShadow = false; m.receiveShadow = true; g.add(m); drapeIn(m, g, base, 1.0);
    }
    dyn.add(g);
  }
  const LAW_CW = Zones.LAW.crosswalk.v;
  // ---------- 울타리 (규칙 8): 검정 강관 기둥 + 위·가운데 가로대, 토막마다 땅 높이·기울기를 따라감 (InstancedMesh 두 개)
  function fences(list) {
    const unit = new THREE.BoxGeometry(1, 1, 1); dynGeoms.push(unit);
    const fm = mats.get('fence') || (mats.set('fence', new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.4, metalness: 0.5 })), mats.get('fence'));
    const posts = new THREE.InstancedMesh(unit, fm, list.length * 2), rails = new THREE.InstancedMesh(unit, fm, list.length * 2), mx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YZX'), v = new THREE.Vector3(), sc = new THREE.Vector3();
    let np = 0, nr = 0;
    for (const f of list) {
      const [ax, az] = P(f.x, f.y), [bx, bz] = P(f.x1, f.y1), ya = TY(ax, az), yb = TY(bx, bz), L = Math.hypot(bx - ax, bz - az), h = f.h || 1.2;
      for (const [x, y, z] of [[ax, ya, az], [bx, yb, bz]]) posts.setMatrixAt(np++, mx.compose(v.set(x, y + h / 2, z), q.identity(), sc.set(0.06, h, 0.06)));
      e.set(0, -Math.atan2(bz - az, bx - ax), Math.atan2(yb - ya, L)); q.setFromEuler(e);
      for (const hh of [h - 0.04, h * 0.45]) rails.setMatrixAt(nr++, mx.compose(v.set((ax + bx) / 2, (ya + yb) / 2 + hh, (az + bz) / 2), q, sc.set(Math.hypot(L, yb - ya), 0.045, 0.045)));
    }
    for (const im of [posts, rails]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true; dyn.add(im); }
  }

  let lastConf = conflicts, lastSel = selected;
  let present = !!opts0.present;   // 발표 보기: 충돌 고리·선택·이동 표시를 숨기고 천천히 돌아봄
  function draw(m, conf, sel) {
    needCompile = true;
    const tD0 = performance.now();
    invalidate(true);   // 장면이 바뀜: 다시 그리고 그림자도 다시
    lastConf = conf; lastSel = sel;
    dynGeoms.forEach((g) => g.dispose());
    dyn.traverse((o) => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } if (o.isInstancedMesh) o.dispose(); else if (o.material && o.material.isMeshBasicMaterial) o.material.dispose(); });
    dyn.clear(); dynGeoms = []; pickables = []; GLB.clearLods();
    const batches = new Map();
    heavy = m.objects.length > 300;
    const pb = parent, gb = gl; parent = dyn; gl = dynGeoms;
    // 현장 앵커 addTrees: 도면에 없는 현장 나무 (원형 화단의 소나무 등). 화면에만 그리고 고르기·기준 판정에는 넣지 않음
    for (const o of [...m.objects, ...extraTrees(opts0.anchors, zones.props)]) {
      if (o.deleted) continue;
      const [X, Z] = P(o.x, o.y);
      if (o.pts) {   // 매설관: 선
        const pts = o.pts.map(([x, y]) => { const [a, b] = P(x, y); return new THREE.Vector3(a, 0.1 + TY(a, b), b); });
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), Math.max(8, pts.length * 6), 0.12, 6, false);
        dynGeoms.push(tube); const mm = new THREE.Mesh(tube, mat(C.obstacle)); mm.userData.id = o.id; dyn.add(mm); pickables.push(mm);
        continue;
      }
      const tk = o.cat === 'tree' ? glbKey(o) : null;
      if (tk && GLB.get(tk)) {   // 수목: 수종별로 모아 한 번에 그림 (아래). 좌표 시드로 방향·키(0.88~1.12배)·수관 폭(0.9~1.1배)을 따로 흔듦
        const hk = 0.88 + hash(o.x * 1.7, o.y) * 0.24, rk = 0.9 + hash(o.y, o.x * 1.3) * 0.2;
        (batches.get(tk) || batches.set(tk, []).get(tk)).push({ id: o.id, x: X, y: TY(X, Z), z: Z, r: treeR(o) * rk, h: treeTop(o) * hk, yaw: hash(o.y, o.x) * Math.PI * 2, trunk: trunkR(o), field: o.origin === 'field', noPick: !!o.anchorTree, stake: (!o.anchorTree || !!o.stake) && !OLD && !(OLD_SITE && treeTop(o) >= 7.5) });   // 구축 단지의 자란 나무(리모델링 계획에서 보존한 나무 포함)는 지주목 없음
      } else {
        const g = model3d(o, X, Z);
        g.userData.id = o.id; g.traverse((q) => { q.userData.id = o.id; });
        dyn.add(g); pickables.push(g);
      }
      if (o.moved && !present) {
        const [ox, oz] = P(o.x0, o.y0);
        ring(ox, oz, (o.r || Math.max(o.w, o.d) / 2), C.ghost, 0.07, 0.1, true);
        const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ox, 0.12 + TY(ox, oz), oz), new THREE.Vector3(X, 0.12 + TY(X, Z), Z)]); dynGeoms.push(lg);
        dyn.add(new THREE.Line(lg, new THREE.LineBasicMaterial({ color: C.conflict })));
      }
    }
    // 수목 묶음: 수종마다 InstancedMesh. 누르기는 보이지 않는 원기둥(수관 범위)으로 받음
    // 화면에는 가까운 나무만 원본, 먼 나무는 판(임포스터, impostor.js). 그림자는 원본 전체로 (그림자 전용 층, 장면이 바뀔 때만 계산)
    const picks = []; treeSets = []; treeFull = null; const tT0 = performance.now(); let tBake = 0;
    for (const [tk, items] of batches) {
      const a = GLB.get(tk), sh = GLB.instanced(tk, items, { shadow: !heavy || HQ }); if (!sh) continue;
      sh.traverse((o) => { if (o.isMesh) { o.layers.set(SHADOW_LAYER); o.receiveShadow = false; } }); dyn.add(sh);
      const near = GLB.instanced(tk, items, { shadow: false }); dyn.add(near);
      const tb = performance.now(); const e = Imp.atlas(renderer, tk, a, { sunDir: SUN_DIR, sun: sun.intensity, hemi: 0.45, env: scene.environment, envIntensity: scene.environmentIntensity }); tBake += performance.now() - tb;
      const far = Imp.mesh(e, items, a.size); dyn.add(far);
      treeSets.push({ items, near, far }); picks.push(...items.filter((it) => !it.noPick));
    }
    partitionTrees(true);
    if (window.__perfLog) console.warn('[perf] trees', Math.round(performance.now() - tT0), 'ms, bake', Math.round(tBake), 'ms, species', batches.size);
    const stakeItems = [...batches.values()].flat().filter((it) => it.stake);
    if (stakeItems.length && stakesOn) addStakes(stakeItems);
    if (picks.length) {
      const pm = new THREE.InstancedMesh(pickG, pickMat, picks.length), mx = new THREE.Matrix4();
      picks.forEach((it, i) => pm.setMatrixAt(i, mx.makeScale(it.r, it.h, it.r).setPosition(it.x, (it.y || 0) + it.h / 2, it.z)));
      pm.instanceMatrix.needsUpdate = true; pm.computeBoundingSphere(); pm.visible = false; pm.userData.ids = picks.map((it) => it.id);
      dyn.add(pm); pickables.push(pm);
    }
    // 규칙 배치 (zones.js): 길목 볼라드·보행로 보안등. 도면 객체가 아니라 기준 판정·충돌에는 들어가지 않음
    const fenceSegs = [];
    for (const pr of zones.props) {
      const [X, Z] = P(pr.x, pr.y);
      if (pr.type === 'firezone') {   // 소방자동차 전용구역 노면 표시 (동마다 한 곳, 소방기본법 시행령 제7조의13)
        const fm = new THREE.Mesh(new THREE.PlaneGeometry(pr.w, pr.d), new THREE.MeshStandardMaterial({ map: fireTex(pr.w, pr.d), transparent: true, roughness: 0.8, depthWrite: false }));
        dynGeoms.push(fm.geometry); fm.geometry.rotateX(-Math.PI / 2); fm.receiveShadow = true; fm.renderOrder = 2;
        const fy = TY(X, Z), fg = new THREE.Group(); fg.position.set(X, fy + 0.045, Z); fg.rotation.y = (pr.rot || 0) * Math.PI / 180; fg.add(fm); drapeIn(fm, fg, fy); dyn.add(fg);
        continue;
      }
      if (pr.type === 'crosswalk' || pr.type === 'hump') { roadMark(pr, X, Z); continue; }
      if (pr.type === 'fence') { fenceSegs.push(pr); continue; }
      if (pr.type === 'streettree' || pr.type === 'bgtree') continue;   // 수목 묶음에서 그림
      const gk = ruleKey(pr), pm = gk && GLB.get(gk) ? GLB.place(gk, { fit: 'native' }) : null; if (!pm) continue;
      pm.position.set(X, groundAt(pr.x, pr.y), Z); pm.rotation.y = (pr.rot || 0) * Math.PI / 180; if (pr.scale) pm.scale.x = pr.scale;
      if (pr.s) { const sc = Array.isArray(pr.s) ? pr.s : [pr.s, pr.s, pr.s]; pm.scale.set(pm.scale.x * sc[0], pm.scale.y * sc[1], pm.scale.z * sc[2]); }   // 앵커 크기 배율 (현장 사진 비례)
      if (pr.mirror) pm.scale.z *= -1; dyn.add(pm);
    }
    if (fenceSegs.length) fences(fenceSegs);
    for (const c of present ? [] : conf) {
      const o = c.a ? m.objects.find((q) => q.id === c.a) : null;
      if (o && o.deleted) continue;
      if (!o && !(c.cause === 'anchor' && c.x != null)) continue;
      const [X, Z] = o ? P(o.x, o.y) : P(c.x, c.y);
      ring(X, Z, (o ? (o.r || Math.max(o.w, o.d) / 2) : (c.r || 2)) + 0.4, c.sev === '충돌' ? C.conflict : 0xe8b43a, 0.09, 0.18);
    }
    if (sel && !present) {
      const o = m.objects.find((q) => q.id === sel);
      if (o && !o.deleted) { const [X, Z] = P(o.x, o.y); ring(X, Z, (o.r || Math.max(o.w, o.d) / 2) + 0.15, C.select, 0.1, 0.22); }
    }
    parent = pb; gl = gb;
    if (window.__perfLog) console.warn("[perf] draw", Math.round(performance.now() - tD0), "ms");
  }
  draw(model, conflicts, selected);

  // ---------- 미리보기 (놓을 자리)
  const ghostMat = new THREE.MeshBasicMaterial({ color: C.select, transparent: true, opacity: 0.35, depthWrite: false });
  const ghost = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24), ghostMat); geoms.push(ghost.geometry); ghost.visible = false; scene.add(ghost);
  // 고치기 탭 '도로' 그리는 중: 중심선 띠(종류 색, 반투명) + 찍은 점. pts 도면 좌표, w 폭 m. null이면 지움
  let draft = null;
  const DRAFT_C = { car: 0x2f6fd6, fire: 0xd8453a, walk: 0x2f9a5a };
  function setDraft(pts, w, kindR) {
    if (draft) { scene.remove(draft); draft.traverse((q) => { q.geometry?.dispose(); q.material?.dispose(); }); draft = null; }
    invalidate();
    if (!pts || !pts.length) return;
    draft = new THREE.Group(); draft.renderOrder = 5;
    const col = DRAFT_C[kindR] || 0x2f6fd6, mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
    const h = (w || 4) / 2, pos = [], idx = [];
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = P(...pts[k - 1]), [bx, bz] = P(...pts[k]), L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      const nx = -(bz - az) / L * h, nz = (bx - ax) / L * h, o = pos.length / 3;
      for (const [x, z] of [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]) pos.push(x, TY(x, z) + 0.25, z);
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    if (pos.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); draft.add(new THREE.Mesh(g, mat)); }
    const dot = new THREE.SphereGeometry(0.45, 12, 8), dm = new THREE.MeshBasicMaterial({ color: col });
    pts.forEach(([x, y], k) => { const [X, Z] = P(x, y), m = new THREE.Mesh(k ? dot : dot.clone(), k ? dm : dm.clone()); m.position.set(X, TY(X, Z) + 0.5, Z); draft.add(m); });
    scene.add(draft);
  }
  function setGhost(gh) {
    invalidate();
    if (!gh) { ghost.visible = false; return; }
    const [X, Z] = P(gh.x, gh.y), r = gh.r || 1, h = gh.h || 1;
    ghost.scale.set(r, h, r); ghost.position.set(X, h / 2 + TY(X, Z), Z); ghostMat.color.set(gh.ok ? C.select : C.conflict); ghost.visible = true;
  }

  // ---------- 카메라
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minDistance = 2; controls.maxDistance = R * 4;
  const fit = (w, h) => { const v = THREE.MathUtils.degToRad(camera.fov) / 2, hz = Math.atan(Math.tan(v) * camera.aspect); return Math.max(h / 2 / Math.tan(v), w / 2 / Math.tan(hz)); };
  // 거주 층 시점: 건물 남쪽 창가에서 대지 쪽을 봄. 바로 앞에 나무가 없는 창을 고름
  let curModel = model;
  const frontAt = () => {
    const b = buildings[0]; if (!b) return null;
    const xs = b.pts.map((p) => p[0]), ys = b.pts.map((p) => p[1]);
    const x0 = Math.min(...xs) + 2, x1 = Math.max(...xs) - 2, my = Math.min(...ys), mid = (x0 + x1) / 2;
    const trees = curModel.objects.filter((o) => !o.deleted && (o.cat === 'tree'));
    let best = null;
    for (let x = x0; x <= x1; x += 0.5) {
      const clear = Math.min(8, ...trees.map((t) => Math.hypot(t.x - x, t.y - my) - (t.r || 1)));
      const score = clear * 2 - Math.abs(x - mid) * 0.15;
      if (!best || score > best.score) best = { x, score };
    }
    return P(best.x, my);
  };
  let walkFrame = null, walkFrameData, walkFrameMode;
  const views = {
    oblique: () => { const tall = kind === 'apt' && (R > 120 || buildings.some((a) => a.floors));   // 큰 단지·층수 표기 도면: 고층 동이 조경을 가리지 않게 더 위에서
      const dir = new THREE.Vector3(-0.3, tall ? 2.6 : 1.15, tall ? 0.7 : 0.85), d = fit(SW + 6, SH + 6) * (camera.aspect < 1 ? 1.15 : 1.12); return { pos: dir.normalize().multiplyScalar(d).add(new THREE.Vector3(0, 0, 3)).toArray(), target: [0, 0, 3] }; },
    top: () => {
      if (!walkFrame) return { pos: [0, fit(SW + 2, SH + 2) + 1, 0.01], target: [0, 0, 0] };
      const { minX, maxX, minZ, maxZ } = walkFrame;
      const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
      return { pos: [x, fit(maxX-minX+12, maxZ-minZ+12) + Math.max(5, (TER?.max - TER?.base) || 0), z+0.01], target: [x, 0, z] };
    },
    eye: () => { const v = eyeSpot() || { pos: [0, 1.6, SH / 2 + (kind === 'villa' ? -1 : 2)], target: [0, 1.4, 0] }; v.pos[1] += TY(v.pos[0], v.pos[2]); v.target[1] += TY(v.target[0], v.target[2]); return v; },   // 땅 높이 + 눈높이   // 주택은 울타리 안쪽에서
    floor: (n = 3) => {
      const K = KIND[kind], y = Math.max(1.6, Math.min(n, kind === 'apt' ? maxFloors : K.floors) * K.fh - 1.4), front = frontAt();
      if (!front) return { pos: [0, y + TY(0, -SH / 2), -SH / 2], target: [0, TY(0, SH / 4), SH / 4] };
      const tg = [front[0] * 0.3, 0, front[1] + Math.min(SH * 0.7, 18 + y * 0.3)]; tg[1] = TY(tg[0], tg[2]);
      return { pos: [front[0], y + (bBase[0] ? bBase[0].top : 0), front[1] + 1.2], target: tg };   // 동 바닥 높이 + 층 높이
    },
  };
  // 사람 눈높이 자리 찾기: 포장 면 위(건물에서 3m 이상)에 서서 8방향 가운데 수목·시설이 가장 많이 보이고 건물에 막히지 않는 쪽
  // 넓은 단지에서 대지 가장자리 벽 앞에 서지 않게 함. 포장 면이 없으면 기본 자리
  function eyeSpot() {
    const pav = curModel.areas.filter((a) => a.cls === 'paving' && a.area > 12), objs = curModel.objects.filter((o) => !o.deleted && o.cat !== 'obstacle');
    if (!pav.length || objs.length < 4) return null;
    const dist = (x, y, pts) => { let d = Infinity; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, ay] = pts[j], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0; d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy)); } return d; };
    const blocked = (x, y) => buildings.some((b) => ptIn([x, y], b.pts) || dist(x, y, b.pts) < 3);
    let best = null;
    for (const a of pav) {
      const cx0 = a.pts.reduce((s, p) => s + p[0], 0) / a.pts.length, cy0 = a.pts.reduce((s, p) => s + p[1], 0) / a.pts.length;
      for (const [x, y] of [[cx0, cy0], ...a.pts.filter((_, i) => i % Math.max(1, Math.floor(a.pts.length / 6)) === 0).map((p) => [(p[0] + cx0) / 2, (p[1] + cy0) / 2])]) {
        if (!ptIn([x, y], a.pts) || blocked(x, y) || objs.some((o) => Math.hypot(o.x - x, o.y - y) < (o.r || Math.max(o.w || 0, o.d || 0) / 2 || 1) + 1.5)) continue;   // 시설 바닥 크기만큼 떨어져 섬
        for (let k = 0; k < 8; k++) {
          const ux = Math.cos(k * Math.PI / 4), uy = Math.sin(k * Math.PI / 4);
          if ([4, 8, 12].some((t) => blocked(x + ux * t, y + uy * t))) continue;   // 바로 앞이 건물이면 제외
          let sc = 0;
          for (const o of objs) { const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy); if (d < 4 || d > 45) continue; const c = (dx * ux + dy * uy) / d; if (c > 0.82) sc += (o.cat === 'facility' ? 2.5 : 1) * (d < 25 ? 1 : 0.5); }
          if (!best || sc > best.sc) best = { sc, x, y, ux, uy };
        }
      }
    }
    if (!best) return null;
    const [X, Z] = P(best.x, best.y), [TX, TZ] = P(best.x + best.ux * 18, best.y + best.uy * 18);
    return { pos: [X, 1.6, Z], target: [TX, 1.9, TZ] };
  }
  let anim = null, last = 'oblique', lastArg = null;
  function setView(name, arg, instant) {
    if (!views[name]) return; last = name; lastArg = arg;
    ctxFlatten(name === 'top' && kind === 'apt' ? 0.08 : 1);   // 위에서 볼 때 고층 동은 배치도처럼 낮춤 (동마다 제 바닥 기준)
    const v = views[name](arg);
    const to = { p: new THREE.Vector3(...v.pos), t: new THREE.Vector3(...v.target) };
    if (instant) { camera.position.copy(to.p); controls.target.copy(to.t); controls.update(); return; }
    anim = { from: { p: camera.position.clone(), t: controls.target.clone() }, to, t0: performance.now() };
  }
  function focus(x, y) {
    const [X, Z] = P(x, y);
    const off = camera.position.clone().sub(controls.target).setLength(Math.min(30, camera.position.distanceTo(controls.target)));
    anim = { from: { p: camera.position.clone(), t: controls.target.clone() }, to: { p: new THREE.Vector3(X, TY(X, Z), Z).add(off), t: new THREE.Vector3(X, TY(X, Z), Z) }, t0: performance.now() };
  }
  function resize() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    if (composer) composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    invalidate();
  }
  resize(); setView('oblique', null, true);
  const ro = new ResizeObserver(() => resize()); ro.observe(el);

  // ---------- 누르기: 객체 고르기 / 땅 좌표
  const ray = new THREE.Raycaster(); ray.layers.enable(LABEL_LAYER); const ndc = new THREE.Vector2(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function hitAt(ev, inspect = false) {
    const b = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const objs = ray.intersectObjects(pickables, true), hit = objs[0];
    const id = !hit ? null : hit.instanceId != null && hit.object.userData.ids ? hit.object.userData.ids[hit.instanceId] : hit.object.userData.id;
    const g = new THREE.Vector3();
    let pt = ray.ray.intersectPlane(floor, g) ? { x: g.x + cx, y: cy - g.z } : null;
    if (pt && TER) for (let k = 0; k < 4; k++) { floor.constant = -TY(g.x, g.z); if (!ray.ray.intersectPlane(floor, g)) break; pt = { x: g.x + cx, y: cy - g.z }; }   // 지형: 땅 높이 면으로 몇 번 고쳐 맞춤
    floor.constant = 0;
    return { id, pt, receiver: inspect ? analysis?.pick(ray, hit?.distance ?? Infinity) : null };
  }
  let down = null;
  const cv = renderer.domElement;
  const onDown = (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; };
  const onUp = (ev) => { if (!down) return; const mv = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), dt = performance.now() - down.t; down = null; if (mv < 8 && dt < 700 && onPick) onPick(hitAt(ev, true)); };
  const onMove = (ev) => { if (ev.pointerType === 'mouse' && !ev.buttons && onHover) { onHover(hitAt(ev)); invalidate(); } };
  cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointerup', onUp); cv.addEventListener('pointermove', onMove);

  // ---------- PC 키보드: WASD 이동(보는 방향 기준), Q/E 내려가기·올라가기, 화살표 제자리 둘러보기(←→ 좌우, ↑↓ 올려보기·내려보기), Shift 빠르게
  // 마우스가 3D 위에 있거나(누르는 순간 :hover로 확인 — 3D가 열릴 때 이미 위에 있어도 됨) 3D를 마지막으로 눌렀을 때만 (옆 패널 스크롤·입력칸은 그대로)
  const KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyQ: 1, KeyE: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1 };
  const held = new Set(), tap = new Set(); let kbFocus = false, kbT = 0;   // tap: 같은 프레임 안에 눌렀다 뗀 키도 한 걸음은 움직이게
  const typing = (t) => t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  const onKey = (ev) => {
    if (!KEYS[ev.code]) return;
    if (ev.type === 'keyup') { held.delete(ev.code); return; }
    // defaultPrevented: 화면 쪽(field.js)이 먼저 씀 — 객체를 고른 상태의 화살표는 그 객체를 0.5m씩 옮김
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || typing(ev.target) || !(el.matches(':hover') || kbFocus) || !el.isConnected) return;
    ev.preventDefault(); if (!held.has(ev.code)) { held.add(ev.code); tap.add(ev.code); kbT = performance.now(); anim = null; controls.autoRotate = false; invalidate(); }
  };
  const onBlur = () => { held.clear(); tap.clear(); };
  const onDocDown = (ev) => { kbFocus = el.contains(ev.target); };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey); window.addEventListener('blur', onBlur); document.addEventListener('pointerdown', onDocDown, true);
  const kbOff = new THREE.Vector3(), kbSph = new THREE.Spherical(), kbFwd = new THREE.Vector3(), kbRight = new THREE.Vector3();
  function keyStep(now, shift) {
    let dt = Math.min(0.05, (now - kbT) / 1000); kbT = now;
    const tapped = tap.size > 0; if (tapped && dt < 0.08) dt = 0.08;   // 짧게 한 번 누름 = 한 걸음 (약 5°, 눈높이에서 약 0.7m)
    if ((!held.size && !tapped) || !dt) return false;
    const on = new Set([...held, ...tap]); tap.clear(); const k = (c) => (on.has(c) ? 1 : 0);
    kbOff.copy(camera.position).sub(controls.target);
    const fast = shift ? 2.5 : 1, dist = kbOff.length();
    const mf = k('KeyW') - k('KeyS'), mr = k('KeyD') - k('KeyA');
    if (mf || mr) {   // 땅과 나란히 이동: 높이는 그대로 (사람 눈높이에서 걷는 느낌)
      camera.getWorldDirection(kbFwd); kbFwd.y = 0; if (kbFwd.lengthSq() < 1e-6) kbFwd.set(-kbOff.x, 0, -kbOff.z); kbFwd.normalize();
      kbRight.set(-kbFwd.z, 0, kbFwd.x);
      const v = THREE.MathUtils.clamp(dist * 0.9, 4, 60) * fast * dt;
      const mv = kbFwd.multiplyScalar(mf * v).add(kbRight.multiplyScalar(mr * v));
      const lim = R * 1.2, nt = controls.target.clone().add(mv);   // 대지에서 너무 멀리 나가지 않게
      nt.x = THREE.MathUtils.clamp(nt.x, -lim, lim); nt.z = THREE.MathUtils.clamp(nt.z, -lim, lim); mv.subVectors(nt, controls.target);
      const g0 = TY(controls.target.x, controls.target.z);
      controls.target.add(mv); camera.position.add(mv);
      const dg = TY(controls.target.x, controls.target.z) - g0; controls.target.y += dg; camera.position.y += dg;   // 지형: 땅을 따라 오르내림
    }
    const up = k('KeyE') - k('KeyQ');
    if (up) {   // 높이만 바꿈: 카메라와 보는 점을 같이 올리고 내림 (보는 각도는 그대로). 땅 밑(눈높이 1.2m 아래)·너무 높은 곳은 막음
      const v = THREE.MathUtils.clamp(dist * 0.6, 3, 40) * fast * dt * up;
      const gy = TY(camera.position.x, camera.position.z), dy = THREE.MathUtils.clamp(camera.position.y + v, gy + 1.2, gy + R * 2) - camera.position.y;
      camera.position.y += dy; controls.target.y += dy;
    }
    const rl = k('ArrowLeft') - k('ArrowRight'), ud = k('ArrowUp') - k('ArrowDown');
    if (rl || ud) {   // 제자리에서 고개 돌리기: 카메라는 그대로, 보는 점을 카메라 둘레로 돌림 (← 누르면 왼쪽을 봄)
      kbSph.setFromVector3(kbOff.negate());   // 카메라 → 보는 점
      kbSph.theta += rl * 1.2 * fast * dt;
      // 위로는 수평까지만 (보는 점이 카메라보다 높으면 끌기 조작이 카메라를 옮겨 버림), 아래로는 거의 바로 아래까지
      kbSph.phi = THREE.MathUtils.clamp(kbSph.phi - ud * 0.8 * fast * dt, Math.PI - controls.maxPolarAngle, Math.PI - 0.05);
      kbOff.setFromSpherical(kbSph); controls.target.copy(camera.position).add(kbOff);
    }
    return true;
  }
  let kbShift = false; const onShift = (ev) => { kbShift = ev.shiftKey; };
  window.addEventListener('keydown', onShift); window.addEventListener('keyup', onShift);

  let lodT = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    if (anim) {
      const k = Math.min(1, (now - anim.t0) / 650), e = 1 - Math.pow(1 - k, 3);
      camera.position.lerpVectors(anim.from.p, anim.to.p, e); controls.target.lerpVectors(anim.from.t, anim.to.t, e);
      if (k >= 1) anim = null;
      lastMove = now; dirty = Math.max(dirty, 2);
    }
    if ((held.size || tap.size) && keyStep(now, kbShift)) { lastMove = now; dirty = Math.max(dirty, 2); }
    if (controls.update() || controls.autoRotate) { lastMove = now; dirty = Math.max(dirty, 2); }   // 끌기·관성·발표 모드 회전
    if (now - lodT > 400) { lodT = now; GLB.updateLods(camera); }   // 0.4초마다: 가까워진 시설만 더 좋은 단계를 받음
    // AO(구석 음영)는 멈췄을 때만 (움직이는 동안은 장면을 한 번 더 그리는 비용을 아낌). 발표·녹화 단계는 항상
    let aoFlip = false;
    if (aoPass) { const want = REC || now - lastMove > 250; if (aoPass.enabled !== want) { aoPass.enabled = want; aoFlip = true; dirty = Math.max(dirty, 1); } }
    if (aoFlip || now - treeT > 200) { treeT = now; if (partitionTrees(aoFlip)) dirty = Math.max(dirty, 1); }
    if (now - idleT > 1000) { idleT = now; dirty = Math.max(dirty, 1); }   // 가만히 있어도 1초에 한 번 (늦게 들어온 텍스처 등)
    if (needCompile && !compiling) {
      needCompile = false; const prevRT = renderer.getRenderTarget();
      if (composer) renderer.setRenderTarget(composer.readBuffer);   // 고화질은 중간 버퍼에 그리므로 그 기준(톤매핑은 후처리)의 셰이더를 미리 만듦
      compiling = Promise.race([renderer.compileAsync(scene, camera), new Promise((ok) => setTimeout(ok, 10000))]).catch(() => {}).finally(() => {   // 10초 넘으면 그냥 그림 (컴파일은 그리면서 마저 함)
        compiling = null; dirty = Math.max(dirty, 2); texQ = sceneTextures(); warmShadow = true; });
      renderer.setRenderTarget(prevRT);
    }
    if (compiling) return;   // 컴파일이 끝날 때까지 이전 화면을 둠 (조작·UI는 그대로 움직임)
    if (trash.length) { const done = new Set(); for (const o of trash.splice(0)) for (const r of [o.geometry, o.material]) if (!done.has(r)) { done.add(r); r.dispose(); } }
    if (texQ.length) { const t0 = performance.now(); while (texQ.length && performance.now() - t0 < 30) renderer.initTexture(texQ.pop()); if (texQ.length) return; }   // 텍스처도 프레임마다 30ms씩 나눠 올림
    if (warmShadow) {   // 그림자 지도(깊이 셰이더 포함)를 한 프레임 먼저 그림: 첫 그리기의 멈춤을 둘로 나눔. 1×1 버퍼에 아무것도 안 보이는 카메라로
      warmShadow = false;
      if (renderer.shadowMap.needsUpdate) { warmRT ||= new THREE.WebGLRenderTarget(1, 1); const prevRT = renderer.getRenderTarget(), mask = camera.layers.mask; renderer.setRenderTarget(warmRT); camera.layers.disableAll(); renderer.render(scene, camera); camera.layers.mask = mask; renderer.setRenderTarget(prevRT); dirty = Math.max(dirty, 2); return; }
    }
    if (!dirty) return;
    dirty -= 1;
    el.__frames = (el.__frames || 0) + 1;
    const fT0 = performance.now(), fI = renderer.info, fTex = fI.memory.textures, fPr = (fI.programs || []).length, sh = renderer.shadowMap.needsUpdate;
    if (composer) composer.render(); else renderer.render(scene, camera);
    camera.layers.set(LABEL_LAYER); renderer.autoClear = false;   // 이름표만 덧그림 (그림자 지도는 고정이라 다시 계산 안 함)
    renderer.render(scene, camera); renderer.autoClear = true; camera.layers.set(0);
    if (window.__perfLog && performance.now() - fT0 > 300) console.warn(`[perf] frame ${Math.round(performance.now() - fT0)} ms, textures +${fI.memory.textures - fTex}, programs +${(fI.programs || []).length - fPr}, shadow ${sh}`);
  });

  // 자동 캡처·테스트용: 도면 좌표 → 캔버스 비율
  // 개발용 측정: 그리기 호출·삼각형·메모리·프레임 시간 (성능 검토용, 화면에는 영향 없음)
  el.__stats = async (ms = 3000) => {
    let n = 0, worst = 0, prev = performance.now(); const t0 = prev, f0 = renderer.info.render.frame;
    await new Promise((ok) => { const f = (t) => { n += 1; worst = Math.max(worst, t - prev); prev = t; if (t - t0 < ms) requestAnimationFrame(f); else ok(); }; requestAnimationFrame(f); });
    let meshes = 0, inst = 0, instCount = 0, shadowCasters = 0, transparent = 0; const mats = new Set();
    scene.traverse((o) => { if (!o.isMesh) return; if (!o.visible) return; meshes += 1; if (o.isInstancedMesh) { inst += 1; instCount += o.count; } if (o.castShadow) shadowCasters += 1; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { mats.add(m); if (m.transparent) transparent += 1; }); });
    const drawn = Math.round((renderer.info.render.frame - f0) / 2 / (ms / 1000) * 10) / 10;   // 실제로 그린 횟수/초 (장면 + 이름표 두 번씩)
    dirty = Math.max(dirty, 2);   // 아래 한 프레임 측정을 위해 그림
    const i = renderer.info, ar = i.autoReset; i.autoReset = false; i.reset();   // 한 프레임 동안의 합 (후처리 패스 포함)
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); i.autoReset = ar;
    return { drawnPerSec: drawn, fps: Math.round(n / (ms / 1000)), worstMs: Math.round(worst), calls: Math.round(i.render.calls / 2), triangles: Math.round(i.render.triangles / 2), frames: i.render.frame, geometries: i.memory.geometries, textures: i.memory.textures, programs: (i.programs || []).length,
      meshes, instancedMeshes: inst, instances: instCount, shadowCasters, transparent, materials: mats.size, hq: HQ, pixelRatio: renderer.getPixelRatio(), size: [renderer.domElement.width, renderer.domElement.height], shadowMap: sun.shadow.mapSize.x, ao: !!composer };
  };
  // 개발·영상 녹화용: 도면 좌표(x, y)를 높이 h에서 바라봄. az 방위(도, 도면 +x에서 반시계), elv 올려본 각(도), dist 거리(m)
  el.__look = (x, y, { h = 2, az = 210, elv = 12, dist = 30 } = {}) => {
    const [X, Z] = P(x, y), a = az * Math.PI / 180, e = elv * Math.PI / 180;
    controls.autoRotate = false; anim = null;
    const hy = h + TY(X, Z);   // h는 그 자리 땅에서 높이
    controls.target.set(X, hy, Z); invalidate();
    camera.position.set(X + dist * Math.cos(e) * Math.cos(a), hy + dist * Math.sin(e), Z - dist * Math.cos(e) * Math.sin(a));
    controls.update();
  };
  // 녹화·캡처용: 캔버스 비율 위치(fx, fy) → 그 아래 땅의 도면 좌표, 도면 좌표(높이 h m) → 캔버스 비율 위치
  el.__pick = (fx, fy) => { const b = renderer.domElement.getBoundingClientRect(); return hitAt({ clientX: b.left + b.width * fx, clientY: b.top + b.height * fy }).pt; };
  el.__proj = (x, y, h = 0) => { const [X, Z] = P(x, y), v = new THREE.Vector3(X, TY(X, Z) + h, Z).project(camera); return [(v.x + 1) / 2, (1 - v.y) / 2, v.z < 1]; };
  el.__labels = (on) => { scene.traverse((o) => { if (o.isSprite) o.visible = !!on; }); invalidate(); };   // 녹화용: 동 이름표 등 글자 숨기기
  el.__objs = () => curModel.objects.filter((o) => !o.deleted).map((o) => ({ id: o.id, type: o.type, cat: o.cat, x: o.x, y: o.y }));
  el.__bldg = () => buildings.map((b) => { const xs = b.pts.map((q) => q[0]), ys = b.pts.map((q) => q[1]); return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys), h: (b.floors || 15) * 3 }; });
  // 개발용 측정 스위치 (성능 검토: 하나씩 꺼서 비교). 화면 기본값은 바꾸지 않음
  el.__perf = ({ shadows, ao, trees, shrubs } = {}) => {
    if (shadows !== undefined) { sun.castShadow = shadows; }
    invalidate(true);
    if (ao !== undefined && aoPass) aoPass.enabled = ao;
    const vis = (pred, v) => scene.traverse((o) => { if (o.isInstancedMesh && pred(o)) o.visible = v; });
    if (trees !== undefined) vis((o) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return /bark|card/.test((m && m.name) || ''); }, trees);
    if (shrubs !== undefined) vis((o) => { const m = Array.isArray(o.material) ? o.material[0] : o.material; return !((m && m.name) || ''); }, shrubs);
    return 'ok';
  };
  el.__breakdown = () => {   // 개발용: 화면에 있는 삼각형을 무리별로 (재질 이름·종류 기준) 많은 순
    const g = new Map();
    scene.traverse((o) => {
      if (!o.isMesh || !o.visible) return; let vis = true; for (let p = o.parent; p; p = p.parent) if (!p.visible) { vis = false; break; } if (!vis) return;
      const geo = o.geometry, tri = (geo.index ? geo.index.count : (geo.attributes.position ? geo.attributes.position.count : 0)) / 3, n = o.isInstancedMesh ? o.count : 1;
      const m = Array.isArray(o.material) ? o.material[0] : o.material, k = (o.isInstancedMesh ? '[inst] ' : '') + (m && m.name ? m.name : (o.userData.glb ? 'glb' : 'code')) + (o.castShadow ? ' ·그림자' : '');
      const e = g.get(k) || { tris: 0, meshes: 0, inst: 0 }; e.tris += tri * n; e.meshes += 1; e.inst += n; g.set(k, e);
    });
    return [...g.entries()].sort((a, b) => b[1].tris - a[1].tris).slice(0, 18).map(([k, v]) => `${Math.round(v.tris / 1000)}k  ${k}  (메시 ${v.meshes}, 개수 ${v.inst})`);
  };
  el.__toScreen = (x, y, h = 0) => { const [X, Z] = P(x, y); const v = new THREE.Vector3(X, h + TY(X, Z), Z).project(camera); return { fx: (v.x + 1) / 2, fy: (1 - v.y) / 2 }; };

  // ---------- 관목 군식: 둥글게 다듬은 관목(영산홍·회양목 등)을 군식 구역 안에 촘촘히. 수종으로 간격·색을 정함
  // 바닥은 바크 멀칭. 수종 표기가 없으면 영산홍 기준
  const SHRUB = [
    [/회양목/, { gap: 0.42, h: 0.5, tint: [1.08, 1.12, 0.72] }],
    [/사철/, { gap: 0.55, h: 0.7, tint: [0.78, 0.92, 0.7] }],
    [/눈주목|주목/, { gap: 0.6, h: 0.55, tint: [0.58, 0.72, 0.6] }],
    [/조팝|황매화|산수국|수수꽃다리|화살|병꽃|말발도리/, { gap: 0.75, h: 0.95, tint: [1.0, 1.06, 0.82], loose: true }],
    [/./, { gap: 0.55, h: 0.6, tint: [0.84, 0.95, 0.76] }],   // 영산홍·철쭉·산철쭉
  ];
  // 꽃·단풍 색 (계획 생성기의 관목 띠 bloom: true만): 영산홍·철쭉 분홍, 수국 푸른빛, 황매화 노랑, 남천·화살나무 붉은 단풍
  const BLOOM = [[/영산홍/, { gap: 0.6, h: 0.6, tint: [3.6, 0.7, 3.0] }], [/철쭉/, { gap: 0.6, h: 0.65, tint: [3.0, 0.7, 4.6] }], [/수국/, { gap: 0.75, h: 0.9, tint: [1.5, 1.05, 6.0], loose: true }],
    [/황매화|개나리/, { gap: 0.75, h: 0.95, tint: [3.2, 1.7, 0.6], loose: true }], [/남천|화살/, { gap: 0.65, h: 0.8, tint: [3.0, 0.45, 0.8], loose: true }], [/조팝/, { gap: 0.75, h: 0.95, tint: [3.0, 1.8, 6.0], loose: true }]];   // 잎 텍스처(녹색, 파랑이 아주 낮음)에 곱하는 값이라 붉은·푸른 쪽을 크게
  const shrubOf = (a) => { const sp = (a.species || []).join(' '); if (a.bloom) for (const [re, v] of BLOOM) if (re.test(sp)) return v; for (const [re, v] of SHRUB) if (re.test(sp)) return v; return SHRUB[SHRUB.length - 1][1]; };
  const shrubGroup = new THREE.Group(); scene.add(shrubGroup);
  let shrubGeoms = [], shrubMats = [], shrubsBuilt = false;
  function domeGeometry(loose) {   // 아래가 잘린 구에 울퉁불퉁한 면 (같은 모양 반복이 덜 보이게 세 가지 시드 중 하나)
    const g = new THREE.SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (loose ? 0.14 : 0.06) * Math.sin(x * 7.1 + z * 3.3) * Math.cos(y * 5.7 - x * 2.1) + (loose ? 0.06 : 0.03) * Math.sin(z * 13 + y * 11);
      p.setXYZ(i, x * k, Math.max(-0.31, y) * k, z * k);
    }
    g.computeVertexNormals(); g.translate(0, 0.31, 0); return g;
  }
  function buildShrubs() {
    if (shrubsBuilt || !hedgeAreas.length || !GLB.get('ground:hedge') || !GLB.get('ground:mulch')) return;
    shrubsBuilt = true;
    const groups = new Map(), mx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    hedgeAreas.forEach((a, ai) => {
      const sp = shrubOf(a), [x0, y0, x1, y1] = a.bb || [Math.min(...a.pts.map((p) => p[0])), Math.min(...a.pts.map((p) => p[1])), Math.max(...a.pts.map((p) => p[0])), Math.max(...a.pts.map((p) => p[1]))];
      // 가는 띠(평균 폭 1.6m 이하: 건물 밑·보도 가장자리 생울타리)는 둥근 관목을 늘어놓지 않고 잘 다듬은 연속 생울타리로 (로드뷰: 동 밑 회양목·사철 생울타리)
      const per = a.pts.reduce((t, p, i) => { const q = a.pts[(i + 1) % a.pts.length]; return t + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0), avgW = per ? 2 * (a.area || 0) / per : 9;
      if (avgW < 1.6) {
        const hm = GLB.groundMat('ground:hedge', { tint: sp.tint, repeat: 1.4 }); shrubMats.push(hm);
        const hs = hedgeSlabs[ai], ng = slabGeo(a.pts, 0, Math.max(0.45, Math.min(1.1, sp.h * 0.95))); hs.geometry.dispose(); hs.geometry = ng; shrubGeoms.push(ng);   // 높이를 늘리지 않고 새로 (땅에 맞춘 높이가 같이 늘지 않게)
        hs.material = hm; hs.castShadow = true; hs.receiveShadow = true; hs.visible = true; hs.userData.keepMat = true;
        return;
      }
      const key = JSON.stringify(sp); if (!groups.has(key)) groups.set(key, { sp, items: [] }); const list = groups.get(key).items;
      const g = sp.gap, row = g * 0.87;
      for (let y = y0 + g * 0.4, j = 0; y < y1; y += row, j++) {
        for (let x = x0 + g * 0.4 + (j % 2) * g / 2; x < x1; x += g) {
          const jx = x + (hash(x, y) - 0.5) * g * 0.25, jy = y + (hash(y, x) - 0.5) * g * 0.25;
          if (!ptIn([jx, jy], a.pts)) continue;
          const [X, Z] = P(jx, jy), s = g * (0.62 + hash(jx * 3, jy) * 0.12);
          list.push({ X, Z, s, h: sp.h * (0.85 + hash(jy, jx * 3) * 0.3), yaw: hash(jx, jy * 7) * 6.28, c: 0.92 + hash(jx * 5, jy * 5) * 0.16 });
        }
      }
      hedgeSlabs[ai].visible = false;
      const mg = slabGeo(a.pts, 0, 0.05); shrubGeoms.push(mg);
      const base = new THREE.Mesh(mg, GLB.groundMat('ground:mulch')); shrubMats.push(base.material);   // 같은 모양 판을 멀칭 바닥으로
      base.position.y = 0.025; base.receiveShadow = true; shrubGroup.add(base);
    });
    for (const { sp, items } of groups.values()) {
      if (!items.length) continue;
      const geo = domeGeometry(sp.loose); shrubGeoms.push(geo);
      const mat = GLB.groundMat('ground:hedge', { tint: sp.tint, repeat: 2.2 }); shrubMats.push(mat);
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, i) => { im.setMatrixAt(i, mx.compose(new THREE.Vector3(it.X, 0.04 + TY(it.X, it.Z), it.Z), q.setFromAxisAngle(up, it.yaw), new THREE.Vector3(it.s, it.h, it.s))); im.setColorAt(i, col.setScalar(it.c)); });
      im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); shrubGroup.add(im);
    }
  }

  // ---------- 경계석: 포장 가장자리에 화강석 띠 (폭 12cm, 포장면보다 3cm 높게)
  let curbBuilt = false;
  function buildCurbs() {
    if (curbBuilt || !pavingAreas.length || !GLB.get('ground:curb')) return;
    curbBuilt = true;
    const segs = [];
    // 포장 면끼리 맞닿거나 겹친 변에는 경계석을 놓지 않음 (길 조각을 이어 그린 도면: 변 양쪽이 모두 포장이면 건너뜀). 1m 토막으로 보고 이어진 토막은 다시 합침
    const pavBB = pavingAreas.map((a) => { const xs = a.pts.map((q) => q[0]), ys = a.pts.map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; });
    const inPav = (x, y) => { for (let q = 0; q < pavingAreas.length; q++) { const bb = pavBB[q]; if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue; if (ptIn([x, y], pavingAreas[q].pts)) return true; } return false; };
    for (const a of pavingAreas) for (let i = 0, j = a.pts.length - 1; i < a.pts.length; j = i++) {
      const p0 = a.pts[j], p1 = a.pts[i], Lm = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (Lm <= 0.15) continue;
      const ux = (p1[0] - p0[0]) / Lm, uy = (p1[1] - p0[1]) / Lm, nP = Math.max(1, Math.ceil(Lm / 1.0)), keep = [];
      for (let k = 0; k < nP; k++) { const t = ((k + 0.5) / nP) * Lm, mx = p0[0] + ux * t, my = p0[1] + uy * t; keep.push(!(inPav(mx - uy * 0.2, my + ux * 0.2) && inPav(mx + uy * 0.2, my - ux * 0.2))); }
      for (let k = 0; k < nP; k++) { if (!keep[k]) continue; let e = k; while (e + 1 < nP && keep[e + 1]) e++;
        const t0 = (k / nP) * Lm, t1 = ((e + 1) / nP) * Lm, [A, B] = [P(p0[0] + ux * t0, p0[1] + uy * t0), P(p0[0] + ux * t1, p0[1] + uy * t1)], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        const nS = TER ? Math.max(1, Math.ceil(L / 2.5)) : 1, ang = Math.atan2(B[1] - A[1], B[0] - A[0]);   // 지형: 2.5m 토막으로 땅을 따라감
        for (let q = 0; q < nS; q++) { const u = (q + 0.5) / nS, x = A[0] + (B[0] - A[0]) * u, z = A[1] + (B[1] - A[1]) * u; segs.push({ x, z, y: TY(x, z), L: L / nS + (q === nS - 1 ? 0.12 : 0.02), ang }); }
        k = e; }
    }
    if (!segs.length) return;
    const geo = new THREE.BoxGeometry(1, 0.08, 0.12); shrubGeoms.push(geo);
    const mat = GLB.groundMat('ground:curb', { repeat: 1 }); shrubMats.push(mat);
    const im = new THREE.InstancedMesh(geo, mat, segs.length), mx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    segs.forEach((s, i) => im.setMatrixAt(i, mx.compose(new THREE.Vector3(s.x, 0.03 + s.y, s.z), q.setFromAxisAngle(up, -s.ang), new THREE.Vector3(s.L, 1, 1))));
    im.receiveShadow = true; im.castShadow = false; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); shrubGroup.add(im);
  }

  // ---------- 조경 에셋 GLB: 필요한 것만 불러오고, 다 오면 다시 그림
  const surfMats = new Map();
  // 구축 단지(OLD): 블록 포장은 바랜 I형 인터로킹·300각 시멘트 보도블록, 아스팔트는 땜질·금 간 아스팔트
  const OLDK = { 'ground:block_dots': 'ground:old_iblock', 'ground:clay': 'ground:old_iblock', 'ground:block_beige': 'ground:old_square', 'ground:block_gray': 'ground:old_square', 'ground:asphalt': 'ground:old_asphalt' };
  const gKey = (k) => (OLD && OLDK[k]) || k;
  function applySurfaces() {
    for (const [mesh, key0, tint = 1] of surfs) {
      const key = gKey(key0);
      if (mesh.userData.keepMat) continue;   // 생울타리로 바꾼 관목 띠
      const k = `${key}|${tint}`;
      if (!surfMats.has(k)) { const sm = GLB.surface(key); if (!sm) continue; sm.color.multiplyScalar(tint); if (tint === 1) holeTest(sm); surfMats.set(k, sm); }
      mesh.material = surfMats.get(k);
    }
    for (const zl of zoneLayers) {   // 구획 면: 바닥 재질 + 마스크
      if (zl.done) continue;
      const gm = GLB.groundMat(gKey(zl.key)); if (!gm) continue;
      const k0 = gm.map.repeat.x; gm.map.repeat.set(zl.w * k0, zl.h * k0); gm.normalMap.repeat.set(zl.w * k0, zl.h * k0);
      gm.alphaMap = zl.tex; gm.alphaTest = 0.5; holeTest(gm); shrubMats.push(gm);
      zl.mesh.material.dispose(); zl.mesh.material = gm; zl.done = true;
    }
  }
  function ensure(m) {
    GLB.loadSpecies().then(() => {   // 수종 목록을 읽은 뒤에 필요한 모형을 정함
      if (disposed) return;
      const keys = [...surfs.map((q) => gKey(q[1])), ...zoneLayers.map((q) => gKey(q.key)), ...new Set(zones.props.map(ruleKey).filter(Boolean)), ...m.objects.filter((o) => !o.deleted).map(glbKey).filter(Boolean), ...m.areas.filter((a) => a.cls === 'building' && a.asset && GLB.FILES[a.asset]).map((a) => a.asset), ...zones.props.filter((q) => q.type === 'streettree' || q.type === 'bgtree').map((q) => glbKey({ type: /소나무/.test(q.label) ? 'conifer' : 'tree', label: q.label, x: q.x, y: q.y, h: q.h })).filter(Boolean), ...(m.objects.some((o) => o.type === 'play') ? ['ground:play_teal'] : []),
        ...(hedgeAreas.length ? ['ground:hedge', 'ground:mulch'] : []), ...(pavingAreas.length ? ['ground:curb'] : [])];
      const finish = () => { applySurfaces(); buildShrubs(); buildCurbs(); invalidate(true); };
      if (keys.every((k) => GLB.get(k))) { finish(); if (!el.__glbReady) { el.__glbReady = true; draw(curModel, lastConf, lastSel); } return; }   // 처음 한 번은 수종 형상으로 다시 그림
      GLB.preload(keys).then(() => { if (disposed) return; finish(); draw(curModel, lastConf, lastSel); el.__glbReady = true; });
    });
  }
  ensure(model);
  analysis = analysisLayer(scene, P, TY, invalidate);

  return {
    update(m, opts = {}) { curModel = m; draw(m, opts.conflicts || [], opts.selected || null); ensure(m); },
    // 규칙 배치·현장 앵커와의 충돌: 앵커끼리·앵커와 도면, 겹쳐 놓은 소방구역 (zones.conflicts) + 사용자가 옮기거나 더한 객체가 그 시설과 겹침 (Zones.clash)
    zoneConflicts(m = curModel) {
      // 빼거나 옮긴 객체의 처음 충돌은 버리고, 옮긴 객체는 Zones.clash가 지금 자리로 다시 판정
      const gone = new Set(m.objects.filter(o => o.deleted || o.moved).map(o => o.id));
      return zones.conflicts.filter(c => !c.clearance && !gone.has(c.a)).concat(Zones.clash(zones, m.objects));
    },
    zoneHits: (o) => Zones.clash(zones, [{ ...o, origin: 'field' }]),
    fire: () => zones.fire || null,   // 규칙 소방구역 배치 결과 (법령 표 판정에 씀)
    setView, focus, setGhost,
    setAnalysis(data, mode, door) {
      // 창틀·발코니가 분석면 앞을 덮지 않게 일조 모드에서는 층별 분석 외피와 기존 동 이름표를 그린다.
      const facadeMode = !!data?.solar?.receivers.buildings.length && !!data.solar.periods[mode];
      for (const part of ctx.children) if (!part.isSprite) part.visible = !facadeMode;
      analysis.show(data, mode, door);
      const walk = mode === 'walk' || mode === 'accessible' ? data?.walk : null;
      if (walk !== walkFrameData || (walk && mode !== walkFrameMode)) {
        const hadFrame = walkFrame;
        walkFrameData = walk; walkFrameMode = mode; walkFrame = null;
        for (const door of walk?.doors || []) for (const [x,y] of (mode === 'accessible' ? door.bfPath : door.path) || []) {
          const [X,Z] = P(x,y);
          walkFrame ||= { minX: -SW/2, maxX: SW/2, minZ: -SH/2, maxZ: SH/2 };
          walkFrame.minX = Math.min(walkFrame.minX, X); walkFrame.maxX = Math.max(walkFrame.maxX, X);
          walkFrame.minZ = Math.min(walkFrame.minZ, Z); walkFrame.maxZ = Math.max(walkFrame.maxZ, Z);
        }
        if (last === 'top' && (walkFrame || hadFrame)) setView('top');
      }
    },
    setStakes(on) { stakesOn = !!on; draw(curModel, lastConf, lastSel); },
    setDraft,
    // 도로 중심선 (도면 좌표 꺾은선): 규칙 차도(zones.routes) + 도로망 도로 (고치기 탭 '도로'에서 끝점을 붙일 때)
    roadLines: () => [...(zones.routes || []), ...((roadNet && roadNet.roads) || []).map((r) => r.centerline).filter(Boolean)],
    setParcels(on) { if (parcelLines) { parcelLines.visible = !!on; invalidate(); } },
    hasParcels: () => !!parcelLines,
    setPresent(on) { present = !!on; controls.autoRotate = present; controls.autoRotateSpeed = 0.45; draw(curModel, lastConf, lastSel); },
    presenting: () => present,
    setKind(k) { if (!KIND[k] || k === kind) return; kind = k; buildContext(); ctxFlatten(last === 'top' && kind === 'apt' ? 0.08 : 1); if (last === 'floor') setView('floor', lastArg); },
    view: () => last,
    snapshot: () => renderer.domElement.toDataURL('image/png'),
    dispose() {
      analysis.dispose();
      cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointerup', onUp); cv.removeEventListener('pointermove', onMove);
      renderer.setAnimationLoop(null); ro.disconnect(); controls.dispose();
      window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur); document.removeEventListener('pointerdown', onDocDown, true);
      window.removeEventListener('keydown', onShift); window.removeEventListener('keyup', onShift);
      dynGeoms.forEach((g) => g.dispose()); geoms.forEach((g) => g.dispose()); ctxGeoms.forEach((g) => g.dispose()); ctxMats.forEach((m) => m.dispose());
      disposed = true;
      if (padMat) { padMat.map.dispose(); padMat.normalMap.dispose(); padMat.dispose(); }
      shrubGeoms.forEach((g) => g.dispose()); shrubMats.forEach((mm) => { if (mm.map) mm.map.dispose(); if (mm.normalMap) mm.normalMap.dispose(); mm.dispose(); });
      shrubGroup.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      // GLB 원본 텍스처는 다음 화면에서도 씀. 재질 배열(여러 재질 메시)이면 각각 (배열의 .map은 Array 함수라 그대로 부르면 오류)
      scene.traverse((o) => { if (!o.material || o.userData.glb) return; for (const mm of [].concat(o.material)) if (mm && mm.map && mm.map.isTexture) mm.map.dispose(); });
      surfMats.forEach((sm) => { for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (sm[k]) sm[k].dispose(); sm.dispose(); });
      carTex.forEach((x) => x.dispose());
      if (facM) for (const m of Object.values(facM)) { m.map.dispose(); m.roughnessMap.dispose(); }
      mats.forEach((mm) => mm.dispose()); envRT.dispose(); pmrem.dispose(); sky.geometry.dispose(); sky.material.dispose();
      if (warmRT) warmRT.dispose();
      if (composer) { composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); aoPass.dispose(); }
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
