// 도면의 공간 좌표 (동, 북, 높이). 표본에서 태양 방향으로 쏜 광선이 건물·차양·수관과 만나는지 검사한다.
function inside(x, y, pts) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a,b] = pts[i], [c,d] = pts[j];
    if ((b > y) !== (d > y) && x < a + (y-b)*(c-a)/(d-b)) hit = !hit;
  }
  return hit;
}

function blocked(p, sun, o) {
  if (o.top <= p.z) return false;
  const t = (o.top - p.z) / sun.up;
  if (o.tree) {
    // 타원체를 단위구로 바꿔 광선과 구 중심 사이의 최단 거리를 구한다.
    const { x, y, h, r } = o.tree, rz = h * 0.35;
    const a = (p.x-x)/r, b = (p.y-y)/r, c = (p.z-o.top+rz)/rz;
    const ex = sun.east/r, ey = sun.north/r, ez = sun.up/rz;
    const u = Math.max(0, -(a*ex + b*ey + c*ez)/(ex*ex + ey*ey + ez*ez));
    return (a+u*ex)**2 + (b+u*ey)**2 + (c+u*ez)**2 < 1;
  }
  if (inside(p.x + t*sun.east, p.y + t*sun.north, o.pts)) return true;
  if (o.roof) return false;
  for (let i = 0, j = o.pts.length - 1; i < o.pts.length; j = i++) {
    const [x,y] = o.pts[j], dx = o.pts[i][0]-x, dy = o.pts[i][1]-y;
    const den = sun.east*dy - sun.north*dx;
    if (Math.abs(den) < 1e-10) continue;
    const a = x-p.x, b = y-p.y, dist = (a*dy-b*dx)/den, u = (a*sun.north-b*sun.east)/den;
    if (u >= 0 && u <= 1 && dist > 0 && dist < t && p.z + dist*sun.up >= o.base) return true;
  }
  return false;
}

// 태양 방향과 직교하는 폭 8m 띠에 물체를 색인한다. 같은 띠의 물체만 광선을 가릴 수 있다.
function shadowIndex(blockers, sun) {
  const horizontal = Math.hypot(sun.east, sun.north) || 1;
  const project = (x,y) => (x*sun.north-y*sun.east)/horizontal;
  const bins = new Map();
  for (const o of blockers) {
    let lo, hi;
    if (o.tree) {
      const center = project(o.tree.x,o.tree.y);
      lo = center-o.tree.r; hi = center+o.tree.r;
    } else {
      lo = Infinity; hi = -Infinity;
      for (const [x,y] of o.pts) { const v = project(x,y); lo = Math.min(lo,v); hi = Math.max(hi,v); }
    }
    for (let k = Math.floor(lo/8); k <= Math.floor(hi/8); k++) {
      if (!bins.has(k)) bins.set(k, []);
      bins.get(k).push(o);
    }
  }
  return (x,y) => bins.get(Math.floor(project(x,y)/8)) || [];
}

export function receivingSurfaces(buildings, trees, roofs, assets, ground, solids) {
  const blockers = [], probes = [], walls = [], tops = [];
  const add = (x,y,z,nx=0,ny=0) => {
    probes.push({x,y,z:z+0.001,nx,ny});
    return probes.length-1;
  };
  const names = [];
  for (const b of buildings) {
    const pts = b.pts, bi = names.length;
    const base = b.base;
    names.push({ name: b.name, floors: b.floors, pts, h: b.h, base, assumed: b.assumed });
    blockers.push({ pts, top: base+b.h, base });
    // 좌표 원점을 옮겨 큰 CAD 좌표에서도 감김 방향을 안정적으로 구한다.
    let signed = 0;
    for (let i = 1; i+1 < pts.length; i++)
      signed += (pts[i][0]-pts[0][0])*(pts[i+1][1]-pts[0][1]) - (pts[i][1]-pts[0][1])*(pts[i+1][0]-pts[0][0]);
    const sign = Math.sign(signed);
    if (!sign) continue;
    for (let i=0; i<pts.length; i++) {
      const [x,y]=pts[i], end=pts[(i+1)%pts.length], dx=end[0]-x, dy=end[1]-y, length=Math.hypot(dx,dy);
      if (length < 0.01) continue;
      const nx=sign*dy/length, ny=-sign*dx/length, spans=Math.max(1,Math.ceil(length/6));
      for (let s=0; s<spans; s++) {
        const a=[x+dx*s/spans,y+dy*s/spans], c=[x+dx*(s+1)/spans,y+dy*(s+1)/spans];
        const first=probes.length, fh=b.h/b.floors;
        for (let f=0; f<b.floors; f++) add((a[0]+c[0])/2+nx*0.01,(a[1]+c[1])/2+ny*0.01,base+(f+0.5)*fh,nx,ny);
        walls.push({bi,a,c,nx,ny,first,length:length/spans,fh});
      }
    }
    // 지붕은 내부 표본의 평균. 오목한 평면에서도 바깥 지점을 포함하지 않는다.
    const xs=pts.map(p=>p[0]), ys=pts.map(p=>p[1]), x0=Math.min(...xs), y0=Math.min(...ys);
    const w=Math.max(...xs)-x0, d=Math.max(...ys)-y0;
    const cols=Math.min(24,Math.ceil(w/5)), rows=Math.min(24,Math.ceil(d/5));
    const roofProbes=[];
    for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
      const x=x0+(i+0.5)*w/cols, y=y0+(j+0.5)*d/rows;
      if(inside(x,y,pts)) roofProbes.push(add(x,y,base+b.h));
    }
    names[bi].roofProbes=roofProbes;
  }
  for (const r of roofs) blockers.push({ pts:r.pts, top:ground(r.x,r.y)+r.roof, roof:true });
  for (const o of solids) blockers.push({pts:o.pts, top:o.base+o.h, base:o.base});
  for (const t of trees) if (t.r>0 && t.h>0) blockers.push({tree:t, top:ground(t.x,t.y)+t.h});
  for (const o of [...trees,...assets]) {
    if (!(o.h>=0 && Number.isFinite(o.x) && Number.isFinite(o.y))) continue;
    tops.push({id:o.id, label:o.label, x:o.x,y:o.y,h:o.h,r:o.r || Math.min(o.w || 1,o.d || 1)/2,
      probe:add(o.x,o.y,ground(o.x,o.y)+o.h)});
  }
  const periods={};
  return {
    data:{buildings:names,walls,tops,periods},
    summarize(key) {
      const hours = periods[key];
      for (const [bi,b] of names.entries()) {
        const floors = Array.from({length:b.floors}, () => Array(8).fill(0));
        const lengths = Array(8).fill(0);
        for (const w of walls) {
          if (w.bi !== bi) continue;
          const dir = (Math.round(Math.atan2(w.nx,w.ny)/(Math.PI/4))+8)%8;
          lengths[dir] += w.length;
          floors.forEach((s,f) => { s[dir] += hours[w.first+f]*w.length; });
        }
        const totalLength = lengths.reduce((a,n)=>a+n,0);
        const totalHours = floors.reduce((n,row)=>n+row.reduce((a,h)=>a+h,0),0);
        b.summary ||= {};
        b.summary[key] = {
          mean: totalLength ? totalHours/(b.floors*totalLength) : null,
          floors: floors.map(row=>row.map((sum,d)=>lengths[d] ? sum/lengths[d] : null)),
          roof: b.roofProbes?.length ? b.roofProbes.reduce((n,i)=>n+hours[i],0)/b.roofProbes.length : null,
        };
      }
    },
    accumulate(key,sun) {
      const hours=periods[key] ||= new Float32Array(probes.length), candidates=shadowIndex(blockers,sun);
      for (let i=0; i<probes.length; i++) {
        const p=probes[i];
        if ((p.nx || p.ny) && p.nx*sun.east+p.ny*sun.north<=0) continue;
        let light=1;
        for (const o of candidates(p.x,p.y)) {
          if (!blocked(p,sun,o)) continue;
          if (!o.tree) { light=0; break; }
          light *= key==='summer' || o.tree.evergreen ? 0.03 : 0.5;
        }
        hours[i]+=0.25*light;
      }
    },
  };
}
