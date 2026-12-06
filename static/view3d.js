// 3D 보기: 계산된 배치를 실제 치수(m)로 세운 단순 모형
// 쉼터 3m×3m·높이 2.6m, 벤치 2개, 식재 구역 2m×2m, 교목 H4.0×R15 (식재 시점)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const COLOR = {
  ground: 0xeaf3e6, slab: 0xf7f8f2, walk: 0xdfe4dc, walkLine: 0xc2cabf, entrance: 0xe8b43a,
  planter: 0x5aa660, soil: 0xb5e0ac, trunk: 0x8a6a48, leaf: [0x86c97f, 0x97d38e, 0x77bd73],
  pad: 0xf0e0c8, post: 0x8c6238, slat: 0xb7895a, bench: 0x9a6a3a, select: 0x4f9f55, changed: 0xc14828,
};

function hash(x, y) { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); }

function label(text) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.roundRect(4, 8, 120, 48, 10); g.fill();
  g.strokeStyle = '#8a5a2b'; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#18201b'; g.font = '700 30px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(1.4, 0.7, 1); sp.renderOrder = 10;
  return sp;
}

export function mount(el, { layout, site, selectedId = null, changed = [] }) {
  const W = site.width, H = site.height;
  const P = (x, y) => [x - W / 2, y - H / 2];  // 도면 (x, y) → 장면 (X, Z)

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf2f9ef);
  scene.fog = new THREE.Fog(0xf2f9ef, 40, 80);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfd6cc, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-10, 18, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const mats = new Map();
  const mat = (color) => { if (!mats.has(color)) mats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.9 })); return mats.get(color); };
  const geoms = [];
  const box = (w, h, d, color, x, y, z, shadow = true) => {
    const g = new THREE.BoxGeometry(w, h, d); geoms.push(g);
    const m = new THREE.Mesh(g, mat(color)); m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
  };

  // 바닥과 대상지
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), mat(COLOR.ground));
  geoms.push(ground.geometry); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  box(W, 0.06, H, COLOR.slab, 0, 0.03, 0, false);

  for (const w of site.walkways || []) {
    const [X, Z] = P(w.x + w.w / 2, w.y + w.h / 2);
    box(w.w, 0.04, w.h, COLOR.walk, X, 0.08, Z, false);
    for (let z = 0.6; z < w.h - 0.4; z += 1.2) box(0.08, 0.01, 0.6, COLOR.walkLine, X, 0.105, w.y - H / 2 + z + 0.3, false);
  }
  for (const e of site.entrances || []) {
    const [X] = P(e.x + e.w / 2, 0);
    const Z = e.y === 0 ? -H / 2 - 0.5 : H / 2 + 0.5;
    box(e.w, 0.05, 1, COLOR.entrance, X, 0.03, Z, false);
  }

  // 식재 구역과 교목
  const trunkG = new THREE.CylinderGeometry(0.075, 0.09, 2.2, 10); geoms.push(trunkG);
  const leafG = new THREE.IcosahedronGeometry(1, 2); geoms.push(leafG);
  for (const t of layout.tiles) {
    const [X, Z] = P(t.x + t.w / 2, t.y + t.h / 2);
    box(t.w - 0.2, 0.28, t.h - 0.2, COLOR.planter, X, 0.2, Z);
    box(t.w - 0.36, 0.02, t.h - 0.36, COLOR.soil, X, 0.35, Z, false);
    const r = hash(t.x, t.y);
    const trunk = new THREE.Mesh(trunkG, mat(COLOR.trunk)); trunk.position.set(X, 0.35 + 1.1, Z); trunk.castShadow = true; scene.add(trunk);
    const leaf = new THREE.Mesh(leafG, mat(COLOR.leaf[Math.floor(r * 3)]));
    const s = 0.9 + r * 0.2;
    leaf.scale.set(s, s * 1.05, s); leaf.position.set(X, 3.0 + r * 0.1, Z); leaf.castShadow = true; scene.add(leaf);
  }

  // 쉼터 (퍼걸러), 벤치, 번호
  for (const sh of layout.shelters) {
    const [X, Z] = P(sh.x + sh.w / 2, sh.y + sh.h / 2);
    const on = sh.id === selectedId;
    box(sh.w - 0.1, 0.08, sh.h - 0.1, on ? 0xd9eadf : COLOR.pad, X, 0.1, Z, false);
    const ix = sh.w / 2 - 0.3, iz = sh.h / 2 - 0.3;
    for (const [dx, dz] of [[-ix, -iz], [ix, -iz], [-ix, iz], [ix, iz]]) box(0.14, 2.6, 0.14, on ? COLOR.select : COLOR.post, X + dx, 1.4, Z + dz);
    box(sh.w - 0.4, 0.14, 0.14, COLOR.post, X, 2.68, Z - iz);
    box(sh.w - 0.4, 0.14, 0.14, COLOR.post, X, 2.68, Z + iz);
    for (let k = -3; k <= 3; k++) box(0.08, 0.1, sh.h - 0.2, COLOR.slat, X + k * (sh.w - 0.6) / 6, 2.8, Z);
    for (const side of [-1, 1]) {
      const bz = Z + side * (sh.h / 2 - 0.75);
      box(1.8, 0.08, 0.45, COLOR.bench, X, 0.48, bz);
      box(0.08, 0.4, 0.4, COLOR.post, X - 0.8, 0.26, bz); box(0.08, 0.4, 0.4, COLOR.post, X + 0.8, 0.26, bz);
    }
    const tag = label(sh.id); tag.position.set(X, 3.4, Z); scene.add(tag);
  }
  for (const c of changed) {
    const [X, Z] = P(c.x + 0.5, c.y + 0.5);
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.02, 0.96)); geoms.push(g);
    const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: COLOR.changed }));
    line.position.set(X, 0.4, Z); scene.add(line);
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minDistance = 1.5; controls.maxDistance = 80;

  const south = (site.entrances || []).find((e) => e.y > 0) || { x: W / 2 - 1, w: 2 };
  // 화면 비율에 맞춰 대상지 전체가 들어오는 거리 계산 (세로로 긴 휴대폰 화면 대응)
  const fit = (w, h) => {
    const v = THREE.MathUtils.degToRad(camera.fov) / 2, hz = Math.atan(Math.tan(v) * camera.aspect);
    return Math.max(h / 2 / Math.tan(v), w / 2 / Math.tan(hz));
  };
  const views = {
    oblique: () => {
      const dir = new THREE.Vector3(-W * 0.75, 13, H * 1.15), d = Math.max(15, fit(W + 4, H + 4) * (camera.aspect < 1 ? 1.05 : 0.92));
      return { pos: dir.normalize().multiplyScalar(d).toArray(), target: [0, 0.5, 0] };
    },
    top: () => ({ pos: [0, Math.max(24, fit(W + 2, H + 2) + 1), 0.01], target: [0, 0, 0] }),
    eye: () => ({ pos: [south.x + south.w / 2 - W / 2, 1.6, H / 2 + (camera.aspect < 1 ? 7 : 2)], target: [south.x + south.w / 2 - W / 2, 1.6, -H / 2] }),
  };
  let anim = null;
  function setView(name, instant) {
    if (!views[name]) return;
    const v = views[name]();
    const from = { p: camera.position.clone(), t: controls.target.clone() };
    const to = { p: new THREE.Vector3(...v.pos), t: new THREE.Vector3(...v.target) };
    if (instant) { camera.position.copy(to.p); controls.target.copy(to.t); controls.update(); return; }
    anim = { from, to, t0: performance.now() };
  }

  function resize() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  resize();
  setView('oblique', true);
  const ro = new ResizeObserver(resize); ro.observe(el);

  renderer.setAnimationLoop((now) => {
    if (anim) {
      const k = Math.min(1, (now - anim.t0) / 700), e = 1 - Math.pow(1 - k, 3);
      camera.position.lerpVectors(anim.from.p, anim.to.p, e);
      controls.target.lerpVectors(anim.from.t, anim.to.t, e);
      if (k === 1) anim = null;
    }
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    setView,
    dispose() {
      renderer.setAnimationLoop(null); ro.disconnect(); controls.dispose();
      scene.traverse((o) => { if (o.material && o.material.map) o.material.map.dispose(); });
      geoms.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose());
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
