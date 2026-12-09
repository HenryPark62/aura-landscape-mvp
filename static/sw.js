// 오프라인 캐시: 같은 출처 파일은 캐시를 먼저 보여 주고 뒤에서 갱신, 3D 라이브러리(CDN)는 캐시 우선
// 사이트 맨 위(/sw.js)에 두어야 전체 페이지를 담당함. GitHub Pages 배포와 server.py가 이 파일을 그 위치로 내보냄
const CACHE = 'aura-v118';
const SHELL = ['./', 'static/field.css', 'static/cad.js', 'static/law.js', 'static/cadplot.js', 'static/field.js', 'static/site3d.js', 'static/glb.js', 'static/zones.js', 'static/roads.js', 'static/walknet.js', 'static/plan.js', 'static/resident-plans.js', 'static/site-layout.js', 'static/solar.js', 'static/solar-receivers.js', 'static/analysis-layer.js', 'static/walk-layer.js', 'static/review-worker.js', 'static/site-review.js', 'static/impostor.js', 'static/terrain.js', 'static/cars.js', 'static/facade.js', 'static/mapdata.js', 'static/sample/sample_site.dxf', 'static/sample/preview.svg', 'static/resident.html', 'static/style.css', 'static/plot.js', 'static/local.js', 'static/sandbox.js', 'static/app.js', 'static/tour.js',
  'static/field-projects.js', 'static/resident-project.js', 'static/view3d.js', 'static/qr.js', 'static/vote.html', 'static/vote.js', 'static/engine-data.json', 'static/manifest.webmanifest', 'static/icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.includes('/api/')) return;
  if (url.origin === location.origin) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  } else if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; })));
  }
});
