/* QR 코드: qrcode-generator(MIT, jsDelivr)로 모듈을 계산하고 SVG로 그린다. 처음 쓸 때만 내려받음 */
(function () {
  const SRC = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
  let loading = null;
  const load = () => (loading = loading || new Promise((res, rej) => {
    if (window.qrcode) return res(window.qrcode);
    const s = document.createElement('script');
    s.src = SRC; s.async = true;
    s.onload = () => (window.qrcode ? res(window.qrcode) : rej(new Error('qrcode')));
    s.onerror = () => { loading = null; rej(new Error('qrcode load')); };
    document.head.appendChild(s);
  }));
  async function svg(text, label = 'QR 코드') {
    const qrcode = await load();
    const qr = qrcode(0, 'M');
    qr.addData(text); qr.make();
    const n = qr.getModuleCount(), m = 4, size = n + m * 2;
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
    return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#173F22"/></svg>`;
  }
  window.AuraQR = { svg };
})();
