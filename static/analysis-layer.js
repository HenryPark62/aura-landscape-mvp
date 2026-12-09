// 도면 좌표를 장면 좌표로 옮겨 기존 지면·건물과 같은 깊이 검사로 그린다.
import * as THREE from 'three';

export function analysisLayer(scene, project, ground, invalidate) {
  const group = new THREE.Group();
  group.name = 'site-analysis';
  scene.add(group);
  let current, mode;

  function clear() {
    for (const mesh of group.children) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    group.clear();
  }

  function solar(s, season) {
    const { nx, ny, cell, x0, y0 } = s.grid, period = s.periods[season];
    const rgba = new Uint8Array(nx * ny * 4);
    for (let k = 0; k < s.mask.length; k++) {
      if (s.mask[k] !== 1) continue;
      const f = period.daylight ? period.hours[k] / period.daylight : 0;
      rgba.set([36 + 212 * f, 60 + 156 * f, 115 - 35 * f, 255], k * 4);
    }
    const tex = new THREE.DataTexture(rgba, nx, ny);
    tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
    const geom = new THREE.PlaneGeometry(nx * cell, ny * cell, nx, ny);
    const pos = geom.attributes.position;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const [x,z] = project(x0 + i * cell, y0 + (ny - j) * cell);
      pos.setXYZ(j * (nx + 1) + i, x, ground(x,z) + 0.21, z);
    }
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.1, opacity: 0.82, transparent: true, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(geom, mat); mesh.renderOrder = 4; group.add(mesh);
  }

  function walking(walk, accessible) {
    const ribbon = [], pins = [], colors = [];
    const mark = (x, z, color) => {
      const h = ground(x, z) + 0.32;
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, b = (i + 1) * Math.PI / 4;
        pins.push(x, h + 2.2, z, x + Math.cos(a), h, z + Math.sin(a), x + Math.cos(b), h, z + Math.sin(b));
        for (let j = 0; j < 3; j++) colors.push(color.r, color.g, color.b);
      }
    };
    for (const door of walk.doors || []) {
      const pts = accessible ? door.bfPath : door.path;
      const ok = accessible ? door.bf : door.reach;
      mark(...project(door.x, door.y), new THREE.Color(walk.note ? 0x87919d : ok ? 0x00886e : 0xd63a29));
      if (!pts) continue;
      for (let i = 1; i < pts.length; i++) {
        const [x,z] = project(...pts[i-1]), [u,v] = project(...pts[i]);
        const len = Math.hypot(u-x, v-z);
        if (!len) continue;
        const dx = (v-z) / len * 0.48, dz = (x-u) / len * 0.48;
        const a = [x-dx,ground(x,z)+0.29,z-dz], b = [x+dx,a[1],z+dz];
        const c = [u-dx,ground(u,v)+0.29,v-dz], d = [u+dx,c[1],v+dz];
        ribbon.push(...a,...b,...c,...b,...d,...c);
      }
    }
    for (const [coords, markers] of [[ribbon,false],[pins,true]]) {
      if (!coords.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(coords,3));
      if (markers) g.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
      group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: markers ? 0xffffff : 0x00a982,
        side: THREE.DoubleSide, vertexColors: markers, toneMapped: false })));
    }
  }

  return {
    show(data, next) {
      if (data === current && mode === next) return;
      clear(); current = data; mode = next;
      if (data && (next === 'walk' || next === 'accessible')) walking(data.walk, next === 'accessible');
      else if (data?.solar?.periods[next]) solar(data.solar, next);
      invalidate();
    },
    dispose() { clear(); group.removeFromParent(); current = null; },
  };
}
