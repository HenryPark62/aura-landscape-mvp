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

function label(text, edge = '#8a5a2b') {
  const wide = text.length > 3, cw = wide ? 256 : 128;
  const c = document.createElement('canvas'); c.width = cw; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.roundRect(4, 8, cw - 8, 48, 10); g.fill();
  g.strokeStyle = edge; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#18201b'; g.font = '700 30px Pretendard, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, cw / 2, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(wide ? 2.8 : 1.4, 0.7, 1); sp.renderOrder = 10;
  return sp;
}

export function mount(el, { layout, site, selectedId = null, changed = [], build = false, onHover = null, onTap = null, catalog = null }) {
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
  let parent = scene, gl = geoms;  // 배치가 바뀌는 부분은 dyn 그룹에 따로 모아 다시 그림
  const box = (w, h, d, color, x, y, z, shadow = true) => {
    const g = new THREE.BoxGeometry(w, h, d); gl.push(g);
    const m = new THREE.Mesh(g, mat(color)); m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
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

  if (build) {  // 1m 격자
    const pts = [];
    for (let x = 0; x <= W; x++) pts.push(x - W / 2, 0.075, -H / 2, x - W / 2, 0.075, H / 2);
    for (let y = 0; y <= H; y++) pts.push(-W / 2, 0.075, y - H / 2, W / 2, 0.075, y - H / 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geoms.push(g);
    const gridMat = new THREE.LineBasicMaterial({ color: 0xb9c7b5 });
    scene.add(new THREE.LineSegments(g, gridMat)); mats.set('grid', gridMat);
  }

  // 식재 구역과 교목
  const trunkG = new THREE.CylinderGeometry(0.075, 0.09, 2.2, 10); geoms.push(trunkG);
  const leafG = new THREE.IcosahedronGeometry(1, 2); geoms.push(leafG);
  const dyn = new THREE.Group(); scene.add(dyn);
  let dynGeoms = [];
  function drawLayout(layout, selectedId, changed) {
  dynGeoms.forEach((g) => g.dispose());
  dyn.traverse((o) => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } if (o.isLineSegments) o.material.dispose(); });
  dyn.clear(); dynGeoms = []; parent = dyn; gl = dynGeoms;
  for (const t of layout.tiles) {
    const [X, Z] = P(t.x + t.w / 2, t.y + t.h / 2);
    box(t.w - 0.2, 0.28, t.h - 0.2, COLOR.planter, X, 0.2, Z);
    box(t.w - 0.36, 0.02, t.h - 0.36, COLOR.soil, X, 0.35, Z, false);
    const r = hash(t.x, t.y);
    const leaf = new THREE.Mesh(leafG, mat(COLOR.leaf[Math.floor(r * 3)]));
    if (build) {  // 칸이 가리지 않게 낮은 수관만
      const s = 0.55 + r * 0.1;
      leaf.scale.set(s, s * 0.7, s); leaf.position.set(X, 0.75, Z); leaf.castShadow = true; dyn.add(leaf);
      continue;
    }
    const trunk = new THREE.Mesh(trunkG, mat(COLOR.trunk)); trunk.position.set(X, 0.35 + 1.1, Z); trunk.castShadow = true; dyn.add(trunk);
    const s = 0.9 + r * 0.2;
    leaf.scale.set(s, s * 1.05, s); leaf.position.set(X, 3.0 + r * 0.1, Z); leaf.castShadow = true; dyn.add(leaf);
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
    const tag = label(sh.id); tag.position.set(X, 3.4, Z); dyn.add(tag);
  }
  for (const e of layout.extras || []) drawExtra(e);
  for (const c of changed) {
    const [X, Z] = P(c.x + 0.5, c.y + 0.5);
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.02, 0.96)); dynGeoms.push(g);
    const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: COLOR.changed }));
    line.position.set(X, 0.4, Z); dyn.add(line);
  }
  parent = scene; gl = geoms;
  }
  drawLayout(layout, selectedId, changed);

  // 원기둥·박공지붕 (box와 같이 parent·gl에 추가)
  function cyl(rt, rb, h, color, x, y, z, seg = 12) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg); gl.push(g);
    const m = new THREE.Mesh(g, mat(color)); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  // 박공지붕: 세모 단면(폭 wid, 높이 h)을 x축으로 len만큼. y는 지붕 밑면 높이
  function prism(len, wid, h, color, x, y, z, shadow = true) {
    const sh = new THREE.Shape(); sh.moveTo(-wid / 2, 0); sh.lineTo(wid / 2, 0); sh.lineTo(0, h); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }); g.translate(0, 0, -len / 2); gl.push(g);
    const m = new THREE.Mesh(g, mat(color)); m.rotation.y = Math.PI / 2; m.position.set(x, y, z);
    m.castShadow = shadow; parent.add(m); return m;
  }
  // ---------- 직접 배치 시설 (단순 모형, 치수는 data/catalog.json) ----------
  function drawExtra(e) {
    const spec = ((catalog && catalog.items) || []).find((i) => i.key === e.type) || { height: 2 };
    const [X, Z] = P(e.x + e.w / 2, e.y + e.h / 2), w = e.w, d = e.h, ht = spec.height;
    const tag = (text) => { const t = label(text, '#4a5a4e'); t.position.set(X, ht + 0.9, Z); dyn.add(t); };
    const building = (wall, roof, glass, name, green = false) => {
      box(w - 0.3, ht, d - 0.3, wall, X, ht / 2 + 0.06, Z);
      if (glass) box(w - 0.26, ht * 0.38, d - 0.26, glass, X, ht * 0.42, Z, false);
      box(w - 0.1, 0.16, d - 0.1, roof, X, ht + 0.12, Z);
      if (green) box(w - 0.7, 0.1, d - 0.7, 0x9fd49a, X, ht + 0.25, Z, false);  // 옥상 녹화
      tag(name);
    };
    switch (e.type) {
      case 'community': building(0xf3f0e8, 0xd9d4c8, 0x9cc7d6, '커뮤니티', true); break;
      case 'office': building(0xece8de, 0xc9c2b4, 0xb8d0d8, '관리동'); break;
      case 'guard': building(0xe8e4da, 0xb9b2a4, 0xb8d0d8, '경비실'); break;
      case 'kiosk':
        box(w - 0.4, ht - 0.5, d - 0.4, 0xf6efe2, X, (ht - 0.5) / 2 + 0.06, Z);
        box(w + 0.2, 0.12, d + 0.2, 0xe58e5a, X, ht - 0.3, Z); tag('카페'); break;
      case 'annex':
        box(w - 0.3, ht * 0.65, d - 0.3, 0xf2ece0, X, ht * 0.325 + 0.06, Z);
        prism(w - 0.1, d - 0.1, ht * 0.35, 0xb0704a, X, ht * 0.65 + 0.06, Z); tag('별채'); break;
      case 'shed':
        box(w - 0.4, ht * 0.7, d - 0.4, 0xb89a72, X, ht * 0.35 + 0.06, Z);
        prism(w - 0.2, d - 0.3, ht * 0.3, 0x8a6542, X, ht * 0.7 + 0.06, Z); break;
      case 'tree': {
        const r = hash(e.x + 0.5, e.y + 0.5);
        const leaf = new THREE.Mesh(leafG, mat(COLOR.leaf[Math.floor(r * 3)]));
        if (build) { leaf.scale.set(0.42, 0.34, 0.42); leaf.position.set(X, 0.5, Z); }
        else { cyl(0.07, 0.09, 2.2, COLOR.trunk, X, 1.1, Z, 8); leaf.scale.set(0.75, 0.8, 0.75); leaf.position.set(X, 2.7, Z); }
        leaf.castShadow = true; dyn.add(leaf); break;
      }
      case 'conifer': {
        const s = build ? 0.45 : 1;
        cyl(0.06, 0.08, 0.8 * s, COLOR.trunk, X, 0.4 * s, Z, 8);
        cyl(0.0, 0.55, 2.2 * s, 0x4f8f5a, X, 0.8 * s + 1.1 * s, Z, 10);
        cyl(0.0, 0.42, 1.6 * s, 0x5a9c63, X, 0.8 * s + 2.0 * s, Z, 10); break;
      }
      case 'shrub': {
        const m = new THREE.Mesh(leafG, mat(0x7cbf72)); m.scale.set(0.45, 0.32, 0.45); m.position.set(X, 0.34, Z); m.castShadow = true; dyn.add(m); break;
      }
      case 'play':
        box(w - 0.1, 0.05, d - 0.1, 0xeadcb8, X, 0.08, Z, false);
        for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) cyl(0.06, 0.06, 1.8, 0x5a8fc0, X + dx - 0.3, 0.9, Z + dz, 8);
        box(1.5, 0.12, 1.5, 0xe8b43a, X - 0.3, 1.2, Z);
        box(1.7, 0.08, 1.7, 0x5a8fc0, X - 0.3, 1.95, Z);
        { const sl = box(0.6, 0.08, 1.9, 0xe0604a, X + 0.95, 0.65, Z); sl.rotation.x = 0; sl.rotation.z = -0.55; }
        tag('놀이터'); break;
      case 'fitness':
        box(w - 0.2, 0.05, d - 0.2, 0xd9e3d5, X, 0.08, Z, false);
        cyl(0.05, 0.05, 1.9, 0x7d8a84, X - 0.5, 0.95, Z, 8); cyl(0.05, 0.05, 1.9, 0x7d8a84, X + 0.5, 0.95, Z, 8);
        box(1.1, 0.07, 0.07, 0x7d8a84, X, 1.85, Z); box(0.5, 0.5, 0.3, 0x5a8fc0, X, 0.5, Z + 0.5); break;
      case 'fountain':
        cyl(0.92, 0.95, 0.45, 0xd8d4cc, X, 0.28, Z, 24);
        cyl(0.8, 0.8, 0.05, 0x9fd3e6, X, 0.5, Z, 24);
        cyl(0.12, 0.16, 1.1, 0xcfcac0, X, 0.6, Z, 10); break;
      case 'deck':
        box(w - 0.1, 0.22, d - 0.1, 0xb98c5e, X, 0.15, Z);
        for (let k = -2; k <= 2; k++) box(0.03, 0.01, d - 0.12, 0x8a6542, X + k * (w - 0.2) / 5, 0.265, Z, false); break;
      case 'sculpture':
        box(0.7, 0.5, 0.7, 0xd8d4cc, X, 0.3, Z);
        { const g = new THREE.TorusGeometry(0.42, 0.11, 12, 32); dynGeoms.push(g);
          const m = new THREE.Mesh(g, mat(0xd0a060)); m.position.set(X, 1.15, Z); m.rotation.y = 0.6; m.castShadow = true; dyn.add(m); }
        cyl(0.05, 0.05, 2.0, 0xd0a060, X, 1.3, Z, 8); break;
      case 'clock':
        cyl(0.09, 0.12, ht - 0.6, 0x55605a, X, (ht - 0.6) / 2, Z, 10);
        box(0.6, 0.6, 0.6, 0x55605a, X, ht - 0.3, Z);
        cyl(0.24, 0.24, 0.02, 0xffffff, X, ht - 0.3, Z + 0.31, 20).rotation.x = Math.PI / 2; break;
      case 'lamp':
        cyl(0.04, 0.06, ht, 0x3f4a44, X, ht / 2, Z, 8);
        { const g = new THREE.SphereGeometry(0.18, 12, 10); dynGeoms.push(g);
          const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffe08a, emissiveIntensity: 0.6 }));
          dynGeoms.push({ dispose: () => m.material.dispose() }); m.position.set(X, ht + 0.1, Z); dyn.add(m); }
        break;
      default: box(w - 0.2, 0.5, d - 0.2, 0xcccccc, X, 0.3, Z);
    }
  }

  // ---------- 단지 종류별 주변 (부지 밖, 배경용) ----------
  const ctxGroup = new THREE.Group(); scene.add(ctxGroup);
  let ctxGeoms = [];
  function setKind(kind) {
    ctxGeoms.forEach((g) => g.dispose()); ctxGroup.traverse((o) => { if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); } });
    ctxGroup.clear(); ctxGeoms = [];
    if (!kind) return;
    const pb = parent, gb = gl; parent = ctxGroup; gl = ctxGeoms;
    const tower = (x, z, w, d, h) => {
      box(w, h, d, 0xf1f1ec, x, h / 2, z, false);
      for (let y = 3; y < h; y += 3) box(w + 0.04, 0.35, d + 0.04, 0xc9d3d6, x, y, z, false);
      box(w + 0.3, 0.3, d + 0.3, 0xb7bdb5, x, h + 0.15, z, false);
    };
    if (kind === 'apt') {
      // 뒤쪽(북측)에만 주동을 둠: 옆에 두면 카메라 가까이서 화면을 가림
      tower(-4.5, -H / 2 - 4.5, 7, 4, 15); tower(4.5, -H / 2 - 4.5, 7, 4, 12);
      tower(-W / 2 - 6, -H / 2 - 2.5, 5, 4, 12); tower(W / 2 + 6, -H / 2 - 2.5, 5, 4, 15);
      for (const sx of [-1, 1]) for (let z = -H / 2 + 1; z <= H / 2 - 1; z += 2.2) box(1.2, 0.8, 1.6, 0x9fcf98, sx * (W / 2 + 1.2), 0.4, z, false);  // 옆 산울타리
    } else if (kind === 'mall') {
      const cols = [0xe58e5a, 0x5a8fc0, 0x6cbf68, 0xe8b43a];
      for (let i = 0; i < 4; i++) {
        const x = -W / 2 + 2 + i * 4.2;
        box(4, 7, 4, 0xf4efe6, x, 3.5, -H / 2 - 3.4, false);
        box(4.1, 0.15, 1.2, cols[i], x, 3.0, -H / 2 - 1.2, false);
        box(3.6, 2.2, 0.06, 0x9cc7d6, x, 1.4, -H / 2 - 1.47, false);
      }
      box(3, 3.2, 12, 0xefe9de, W / 2 + 2.6, 1.6, 0, false);
      box(1.0, 0.12, 11, 0xe58e5a, W / 2 + 0.7, 2.6, 0, false);
    } else if (kind === 'villa') {
      box(6, 3.6, 8, 0xf4efe4, -W / 2 - 4, 1.8, -1, false);
      prism(6.4, 8.4, 2.4, 0xb0704a, -W / 2 - 4, 3.6, -1, false);
      for (let x = -W / 2; x <= W / 2; x += 1.6) box(0.08, 1.0, 0.08, 0xb89a72, x, 0.5, H / 2 + 1.6, false);
      box(W, 0.06, 0.06, 0xb89a72, 0, 0.85, H / 2 + 1.6, false);
      for (const [x, z] of [[W / 2 + 3, -4], [W / 2 + 4, 2], [-2, -H / 2 - 4], [4, -H / 2 - 5]]) {
        const m = new THREE.Mesh(leafG, mat(COLOR.leaf[1])); m.scale.set(1.4, 1.5, 1.4); m.position.set(x, 2.6, z); ctxGroup.add(m);
        box(0.18, 2.2, 0.18, COLOR.trunk, x, 1.1, z, false);
      }
    }
    parent = pb; gl = gb;
  }
  setKind(layout.kind || null);

  // 직접 배치: 놓을 자리 미리보기 (초록 = 놓을 수 있음, 빨강 = 안 됨)
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x4f9f55, transparent: true, opacity: 0.45, depthWrite: false });
  const ghostG = new THREE.BoxGeometry(1, 1, 1); geoms.push(ghostG);
  const ghost = new THREE.Mesh(ghostG, ghostMat); ghost.visible = false; ghost.renderOrder = 5; scene.add(ghost);
  function setGhost(g) {
    if (!g) { ghost.visible = false; return; }
    const r = g.rect, [X, Z] = P(r.x + r.w / 2, r.y + r.h / 2), hgt = Math.max(0.3, Math.min(g.height || 0.5, 4.5));
    ghost.scale.set(r.w - 0.06, hgt, r.h - 0.06); ghost.position.set(X, hgt / 2 + 0.05, Z);
    ghostMat.color.set(g.ok ? 0x4f9f55 : 0xc14828); ghost.visible = true;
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
    build: () => {
      const dir = new THREE.Vector3(0, 16, 9), d = Math.max(12, fit(W + 1.5, H + 3) * (camera.aspect < 1 ? 1.12 : 1.0));
      return { pos: dir.normalize().multiplyScalar(d).toArray(), target: [0, 0, 0.6] };
    },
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
  setView(build ? 'build' : 'oblique', true);

  // 누른 위치 → 부지 좌표 (m). 끌기(회전)와 누르기를 움직인 거리로 구분
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
  const pick = (ev) => {
    const b = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(floor, hit)) return null;
    const x = hit.x + W / 2, y = hit.z + H / 2;
    return x < 0 || y < 0 || x > W || y > H ? null : { x, y };
  };
  let down = null;
  const cv = renderer.domElement;
  const onDown = (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; };
  const onUp = (ev) => {
    if (!down) return;
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), dt = performance.now() - down.t;
    down = null;
    if (moved < 8 && dt < 600 && onTap) onTap(pick(ev));
  };
  const onMove = (ev) => { if (ev.pointerType === 'mouse' && !ev.buttons && onHover) onHover(pick(ev)); };
  const onLeave = () => { if (onHover) onHover(null); };
  if (build) {
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointermove', onMove); cv.addEventListener('pointerleave', onLeave);
    cv.style.cursor = 'crosshair';
  }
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

  // 도면 칸 (x, y) 가운데 → 캔버스 안 비율 (자동 캡처·테스트용)
  function toScreen(x, y) {
    const [X, Z] = P(x, y), v = new THREE.Vector3(X, 0.1, Z).project(camera);
    return { fx: (v.x + 1) / 2, fy: (1 - v.y) / 2 };
  }
  el.dataset.probe = '1'; el.__toScreen = toScreen;

  return {
    setView,
    toScreen,
    update(layout, opts = {}) { drawLayout(layout, opts.selectedId || null, opts.changed || []); },
    setGhost,
    setKind,
    dispose() {
      cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointermove', onMove); cv.removeEventListener('pointerleave', onLeave);
      drawLayout({ tiles: [], shelters: [] }, null, []);
      renderer.setAnimationLoop(null); ro.disconnect(); controls.dispose();
      scene.traverse((o) => { if (o.material && o.material.map) o.material.map.dispose(); });
      geoms.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose());
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
