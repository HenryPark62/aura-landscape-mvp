import * as THREE from 'three';

// 길의 폭은 화면에서 읽기 위한 표시 폭이다. 보행 유효폭은 walknet에서 따로 계산한다.
const WALK = { path: 0x00897b, arrow: 0xe3fff7 };
const ACCESSIBLE = { path: 0x2562c5, arrow: 0xecf5ff };

function pathMesh(group, vertices, color, planView, order) {
  if (!vertices.length) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const material = new THREE.MeshBasicMaterial({
    color, side: THREE.DoubleSide, toneMapped: false, transparent: true, depthWrite: false, depthTest: !planView,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.walkRoute = true;
  mesh.renderOrder = order;
  group.add(mesh);
}

function entrancePin(group, door, [x,z], height, status, selected, planView) {
  const art = document.createElement('canvas');
  art.width = 96; art.height = 112;
  const ctx = art.getContext('2d');
  ctx.lineWidth = selected ? 8 : 5;
  ctx.fillStyle = { linked: '#103b3a', missing: '#852f20', unknown: '#535e6b' }[status];
  ctx.strokeStyle = selected ? '#ffd570' : '#fff';
  ctx.beginPath();
  ctx.moveTo(34, 75); ctx.lineTo(48, 98); ctx.lineTo(62, 75);
  ctx.arc(48, 43, 35, Math.PI * 0.37, Math.PI * 2.63, true);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.font = '700 42px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff'; ctx.fillText(door.id + 1, 48, 45);
  const texture = new THREE.CanvasTexture(art);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, toneMapped: false, depthTest: !planView, depthWrite: false, alphaTest: 0.08, transparent: true,
  }));
  const size = selected ? 5.1 : 4.1;
  sprite.center.set(0.5, 0.12);
  sprite.position.set(x, height + 0.38, z);
  sprite.scale.set(size, size * art.height / art.width, 1);
  sprite.userData.door = door.id;
  sprite.renderOrder = 20;
  group.add(sprite);
}

// 마지막 보도에서 거꾸로 간격을 재서 경로가 합쳐져도 같은 곳에 화살표를 찍는다.
function arrows(points, work) {
  let next = 2;
  for (let i = points.length - 1; i > 0; i--) {
    const [x,z] = points[i], [a,b] = points[i-1];
    const length = Math.hypot(x-a,z-b);
    while (length >= next) {
      const dx = (x-a)/length, dz = (z-b)/length;
      work(x-next*dx,z-next*dz,dx,dz);
      next += 5;
    }
    next -= length;
  }
}

export function drawWalking(group, walk, accessible, selected, project, ground, planView) {
  const palette = accessible ? ACCESSIBLE : WALK;
  const vertex = (x,z,lift) => [x, ground(x,z)+lift, z];
  const groups = [
    { outline: [], body: [], chevrons: [], destinations: [], segments: new Set(), arrowAt: new Set(), endAt: new Set(), highlight: false },
    { outline: [], body: [], chevrons: [], destinations: [], segments: new Set(), arrowAt: new Set(), endAt: new Set(), highlight: true },
  ];
  for (const door of walk.doors || []) {
    const active = door.id === selected;
    const available = accessible ? door.bf : door.reach;
    const [x,z] = project(door.x,door.y);
    entrancePin(group, door, [x,z], ground(x,z), walk.note ? 'unknown' : available ? 'linked' : 'missing', active, planView);
    const points = (accessible ? door.bfPath : door.path)?.map(([x,y]) => project(x,y));
    if (!points?.length) continue;
    const g = groups[Number(active || selected == null)], height = g.highlight ? 0.43 : 0.29;
    for (let i = 1; i < points.length; i++) {
      const [a,b] = points[i-1], [u,v] = points[i];
      const key = [a,b,u,v].join(',');
      if (g.segments.has(key)) continue;
      g.segments.add(key);
      const length = Math.hypot(u-a,v-b);
      if (!length) continue;
      function strip(out, half, lift) {
        const dx = (v-b)/length*half, dz = (a-u)/length*half;
        const p = vertex(a-dx,b-dz,lift), q = vertex(a+dx,b+dz,lift);
        const r = vertex(u-dx,v-dz,lift), s = vertex(u+dx,v+dz,lift);
        out.push(...p,...q,...r,...q,...s,...r);
      }
      strip(g.outline, g.highlight ? 0.83 : 0.58, height);
      strip(g.body, g.highlight ? 0.55 : 0.35, height+0.028);
    }
    if (g.highlight) arrows(points, (x,z,dx,dz) => {
      const key = [Math.round(x*5),Math.round(z*5)].join(',');
      if (g.arrowAt.has(key)) return;
      g.arrowAt.add(key);
      const left = vertex(x-dx*0.48-dz*0.38,z-dz*0.48+dx*0.38,height+0.065);
      const tip = vertex(x+dx*0.46,z+dz*0.46,height+0.065);
      const right = vertex(x-dx*0.48+dz*0.38,z-dz*0.48-dx*0.38,height+0.065);
      const notch = vertex(x-dx*0.12,z-dz*0.12,height+0.065);
      g.chevrons.push(...left,...tip,...notch,...notch,...tip,...right);
    });
    const [endX,endZ] = points.at(-1), endKey = points.at(-1).join(',');
    if (g.endAt.has(endKey)) continue;
    g.endAt.add(endKey);
    const at = (radius, i) => vertex(endX+radius*Math.cos(i*Math.PI/8),endZ+radius*Math.sin(i*Math.PI/8),height+0.08);
    for (let i=0; i<16; i++) {
      const a=at(1.65,i), b=at(1.65,i+1), c=at(1.18,i), d=at(1.18,i+1);
      g.destinations.push(...a,...b,...c,...c,...b,...d);
    }
  }
  for (const g of groups) {
    const order = g.highlight ? 15 : 10;
    pathMesh(group, g.outline, g.highlight ? 0x083633 : 0x344957, planView, order);
    pathMesh(group, g.body, g.highlight ? palette.path : 0x7895a0, planView, order+1);
    pathMesh(group, g.chevrons, palette.arrow, planView, order+2);
    pathMesh(group, g.destinations, g.highlight ? palette.arrow : 0xb2c4cb, planView, order+3);
  }
}
