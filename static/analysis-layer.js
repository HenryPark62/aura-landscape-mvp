// 도면 좌표를 장면 좌표로 옮겨 기존 지면·건물과 같은 깊이 검사로 그린다.
import * as THREE from 'three';
import { drawWalking } from './walk-layer.js';

export function analysisLayer(scene, project, ground, invalidate) {
  const group = new THREE.Group();
  group.name = 'site-analysis';
  scene.add(group);
  let current, mode, door, heightScale = 1;

  function clear() {
    for (const mesh of group.children) {
      if (!mesh.isSprite) mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
      if (mesh.isInstancedMesh) mesh.dispose();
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
    surfaceColors(s.receivers, season, period.daylight);
  }

  function surfaceColors(receivers, season, daylight) {
    const hours = receivers.periods[season];
    const color = new THREE.Color();
    function tint(value) {
      const f = daylight ? value / daylight : 0;
      return color.setRGB((36+212*f)/255, (60+156*f)/255, (115-35*f)/255, THREE.SRGBColorSpace);
    }
    const batches = receivers.buildings.map(() => ({pos:[], rgb:[], panels:[]}));
    function face(batch, vertices, value) {
      tint(value);
      for (const v of vertices) { batch.pos.push(...v); batch.rgb.push(color.r,color.g,color.b); }
    }
    for (const wall of receivers.walls) {
      const {a,c,nx,ny,bi,first,fh} = wall;
      const [ax,az] = project(a[0]+nx*0.09,a[1]+ny*0.09);
      const [cx,cz] = project(c[0]+nx*0.09,c[1]+ny*0.09);
      for (let f=0; f<receivers.buildings[bi].floors; f++) {
        const lo=fh*f, hi=fh*(f+1), p=[ax,lo,az], q=[cx,lo,cz], r=[ax,hi,az], t=[cx,hi,cz];
        face(batches[bi], [p,q,r,q,t,r], hours[first+f]);
        batches[bi].panels.push(first+f);
      }
    }
    receivers.buildings.forEach((b,i) => {
      const batch = batches[i];
      if (b.roofProbes?.length) {
        const mean = b.roofProbes.reduce((v,k)=>v+hours[k],0)/b.roofProbes.length;
        const pts = b.pts.map(([x,y])=>new THREE.Vector2(...project(x,y)));
        for (const tri of THREE.ShapeUtils.triangulateShape(pts,[])) {
          face(batch,tri.map(k=>[pts[k].x,b.h+0.12,pts[k].y]),mean);
        }
      }
      if (!batch.pos.length) return;
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(batch.pos,3));
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(batch.rgb,3));
      const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false}));
      mesh.userData.facade=true; mesh.position.y=b.base; mesh.scale.y=heightScale; group.add(mesh);
      mesh.userData.building=i; mesh.userData.panels=batch.panels;
    });
    if (!receivers.tops.length) return;
    const marks = new THREE.InstancedMesh(new THREE.SphereGeometry(1,10,6),new THREE.MeshBasicMaterial({toneMapped:false}), receivers.tops.length);
    const transform = new THREE.Object3D();
    receivers.tops.forEach((o,i) => {
      const [x,z]=project(o.x,o.y), radius=Math.max(0.28,Math.min(1.6,o.r*0.8));
      transform.position.set(x,ground(x,z)+o.h+0.14,z); transform.scale.set(radius,0.28,radius); transform.updateMatrix();
      marks.setMatrixAt(i, transform.matrix); marks.setColorAt(i,tint(hours[o.probe]));
    });
    marks.userData.tops=true; group.add(marks);
  }


  return {
    pick(ray, nearest) {
      if (mode === 'walk' || mode === 'accessible') {
        const pins = group.children.filter(m => m.userData.door != null);
        const hit = ray.intersectObjects(pins, false)[0];
        return hit && (heightScale < 1 || hit.distance <= nearest) ? { door: hit.object.userData.door } : null;
      }
      if (!current?.solar?.periods[mode]) return null;
      const meshes=group.children.filter(m=>m.userData.facade || m.userData.tops);
      const hit=ray.intersectObjects(meshes,false)[0];
      if (!hit || hit.distance>nearest) return null;
      const r=current.solar.receivers, meta=hit.object.userData;
      if (meta.tops) return {target:r.buildings.length+hit.instanceId};
      const b=r.buildings[meta.building], probe=meta.panels[Math.floor(hit.faceIndex/2)];
      const z=(hit.point.y-hit.object.position.y)/heightScale;
      return {target:meta.building, floor:Math.min(b.floors,Math.max(1,Math.floor(z*b.floors/b.h)+1)),
        probe, roof:probe==null};
    },
    setHeightScale(scale) {
      heightScale = scale;
      for (const mesh of group.children) {
        if (mesh.userData.facade) mesh.scale.y = scale;
        if (mesh.userData.door != null || mesh.userData.walkRoute) mesh.material.depthTest = scale === 1;
      }
    },
    show(data, next, selected = null) {
      if (data === current && mode === next && door === selected) return;
      clear(); current = data; mode = next; door = selected;
      if (data && (next === 'walk' || next === 'accessible')) drawWalking(group, data.walk, next === 'accessible', selected, project, ground, heightScale < 1);
      else if (data?.solar?.periods[next]) solar(data.solar, next);
      invalidate();
    },
    dispose() { clear(); group.removeFromParent(); current = null; },
  };
}
