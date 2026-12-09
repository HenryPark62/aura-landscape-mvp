// 임포스터: 먼 나무·차를 3D 형상 대신 "미리 찍어 둔 사진 판"으로 그림 (차는 흰 차로 굽고 인스턴스 색을 곱함)
//
// - 수종마다 처음 한 번, 앱 안에서 형상을 N방향(기본 8)으로 렌더해 이미지 묶음(가로로 N칸)을 만듦. 해·하늘빛은 장면과 같음
//   (해는 세계 기준으로 고정, 찍는 카메라만 나무 둘레를 돎 → 칸마다 그 방향에서 본 밝기가 맞음)
// - 판은 세로축만 돌아 카메라를 향하고(원통형 빌보드), 카메라가 나무를 보는 방향(나무 자체 회전 빼고)에 맞는 칸을 고름
// - 그림자·AO에는 쓰지 않음: 그림자는 원본 형상(그림자 전용 층), AO가 켜진 정지 화면은 원본으로 그림 (site3d.js)
import * as THREE from 'three';

const N = 8, CELL = 256, ELEV = [0, 35, 70], M = ELEV.length;   // 방위 N칸 × 높이각 M줄 (내려다볼 때는 위에서 찍은 줄)
const cache = new Map();   // key → { tex, size }
const quad = new THREE.PlaneGeometry(1, 1);   // 가운데 기준 (카메라를 정면으로 향하는 판)

// a: GLB 형상 { obj, size } (원점 = 줄기 밑동, size.x = 지름, size.y = 높이). light: { sunDir, sun, hemi, env, envIntensity }
export function atlas(renderer, key, a, light) {
  if (cache.has(key)) return cache.get(key);
  const W = Math.max(a.size.x, a.size.z), H = a.size.y, Rb = 0.5 * Math.hypot(W, H);   // 나무를 감싸는 구 (중심: 높이 H/2)
  const rt = new THREE.WebGLRenderTarget(CELL * N, CELL * M, { type: THREE.HalfFloatType, samples: 4 });
  rt.texture.generateMipmaps = false; rt.texture.minFilter = THREE.LinearFilter;   // 밉맵을 쓰면 멀리서 잎 가장자리가 투명 기준 아래로 떨어져 나무가 성겨 보임
  const scene = new THREE.Scene();
  scene.environment = light.env || null; scene.environmentIntensity = light.envIntensity ?? 0.3;
  scene.add(new THREE.HemisphereLight(0xdcecff, 0x9aa58e, light.hemi ?? 0.45));
  const sun = new THREE.DirectionalLight(0xfff1dc, light.sun ?? 3.0); sun.position.copy(light.sunDir).multiplyScalar(100); scene.add(sun);
  const obj = a.obj.clone(true); scene.add(obj);
  const cam = new THREE.OrthographicCamera(-Rb, Rb, Rb, -Rb, 0.1, Rb * 6 + 10), ctr = new THREE.Vector3(0, H / 2, 0);
  const prevTarget = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha(), prevShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
  for (let r = 0; r < M; r++) for (let i = 0; i < N; i++) {
    const phi = (i / N) * Math.PI * 2, el = ELEV[r] * Math.PI / 180, D = Rb * 3 + 5;   // 칸 (i, r): 나무 둘레 각도 phi (0 → +Z 쪽), 높이각 el
    cam.position.set(Math.sin(phi) * Math.cos(el) * D, H / 2 + Math.sin(el) * D, Math.cos(phi) * Math.cos(el) * D); cam.lookAt(ctr); cam.updateMatrixWorld();
    rt.viewport.set(i * CELL, r * CELL, CELL, CELL); rt.scissor.set(i * CELL, r * CELL, CELL, CELL); rt.scissorTest = true;
    renderer.setRenderTarget(rt); renderer.render(scene, cam);
  }
  rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height); rt.scissor.set(0, 0, rt.width, rt.height);
  renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevClear, prevAlpha); renderer.shadowMap.enabled = prevShadow;
  const e = { tex: rt.texture, rt, size: new THREE.Vector2(Rb * 2, H) };   // size.x: 판 한 변 (구 지름), size.y: 나무 높이 (중심 높이 계산용)
  cache.set(key, e); return e;
}

// 판 재질: 원통형 빌보드 + 방향 칸 고르기 (MeshBasic 기반이라 안개·톤 매핑은 장면과 같음)
export function material(e) {
  const m = new THREE.MeshBasicMaterial({ map: e.tex, alphaTest: 0.35, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uImpSize = { value: e.size };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform vec2 uImpSize;`)
      .replace('#include <project_vertex>', `
        vec3 iC = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float iK = length(instanceMatrix[0].xyz), iS = length(instanceMatrix[1].xyz);
        float iYaw = atan(-instanceMatrix[0].z, instanceMatrix[0].x);
        vec3 iM = iC + vec3(0.0, 0.5 * uImpSize.y * iS, 0.0);   // 나무 가운데 높이
        vec3 iD = cameraPosition - iM; float iL = max(length(iD), 1e-4);
        float iA = atan(iD.x, iD.z) - iYaw;
        float iF = mod(floor(iA / ${(2 * Math.PI / N).toFixed(8)} + 0.5), ${N.toFixed(1)});
        float iE = degrees(asin(clamp(iD.y / iL, -1.0, 1.0)));
        float iRow = iE < ${((ELEV[0] + ELEV[1]) / 2).toFixed(1)} ? 0.0 : (iE < ${((ELEV[1] + ELEV[2]) / 2).toFixed(1)} ? 1.0 : 2.0);
        #ifdef USE_MAP
          vMapUv = vec2((iF + uv.x) / ${N.toFixed(1)}, (iRow + uv.y) / ${M.toFixed(1)});
        #endif
        float iSz = uImpSize.x * 0.5 * (iK + iS);   // 판 한 변 (가로·세로 배율 평균)
        vec4 mvPosition = viewMatrix * vec4(iM, 1.0);
        mvPosition.xy += position.xy * iSz;   // 화면을 정면으로 향하는 판
        gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'impostor-v2';
  return m;
}

// 판 묶음: 수종 하나의 모든 나무 자리(items)를 담을 InstancedMesh. setIdx(번호들)로 보일 나무만 채움
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
export function mesh(e, items, aSize) {
  const im = new THREE.InstancedMesh(quad, e.mat || (e.mat = material(e)), items.length);   // 재질은 수종마다 하나 (다시 그려도 재사용)
  const span = Math.max(aSize.x, aSize.z);
  im.userData.setIdx = (idx) => {
    idx.forEach((j, i) => { const it = items[j]; const k = (2 * it.r) / span; im.setMatrixAt(i, _m.compose(_p.set(it.x, it.y || 0, it.z), _q.setFromAxisAngle(_up, it.yaw || 0), _s.set(k, it.h / aSize.y, k))); if (it.color != null) im.setColorAt(i, _c.set(it.color)); });   // 차: 흰 차로 구운 판에 차마다 색을 곱함
    im.count = idx.length; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere();
  };
  im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false; im.userData.glb = true; im.userData.impostor = true;
  return im;
}

export function dispose() { for (const e of cache.values()) { e.rt.dispose(); if (e.mat) e.mat.dispose(); } cache.clear(); }
