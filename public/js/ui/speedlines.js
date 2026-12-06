/* public/js/ui/speedlines.js
 * Garis kecepatan (action lines) gaya komik: memancar dari titik hilang ke langit/horizon atas.
 * Overlay canvas 2D (pointer-events: none), tidak menyentuh scene Three.js.
 * Elemen UI (HUD, tombol, kotak CAM) di-"lubangi" tiap frame sehingga tidak pernah tertutup garis.
 *
 *   const lines = createSpeedLines({ parent: renderer.domElement.parentElement });
 *   lines.update(dt, speedNorm);   // speedNorm 0..1
 *   lines.dispose();
 */
const NAVY = '#101B35', WHITE = '#FFF8E8', CYAN = '#7FE7FF';

export function createSpeedLines(o = {}) {
  const parent = o.parent || document.body;
  const vpX = o.vpX ?? 0.5;                       // titik hilang (fraksi lebar layar)
  const vpY = o.vpY ?? 0.38;                      // titik hilang / garis horizon (fraksi tinggi layar)
  const COUNT = o.count ?? 46;
  const avoid = o.avoidSelectors ?? ['.hud', '.hud-pill', '.hud-badge', '#hud', '#camBox', '#camPreview', '.cam-box', '.cam-preview', '#cam', '.game-btn', '.btn', 'button'];
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const cv = document.createElement('canvas');
  cv.className = 'speedlines-layer';
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:' + (o.zIndex ?? 1) + ';';
  parent.appendChild(cv);
  const g = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, enabled = !reduce, visible = true;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = parent.clientWidth || window.innerWidth; H = parent.clientHeight || window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  };
  resize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(parent); else window.addEventListener('resize', resize);

  /* sudut hanya ke atas (langit): -π+0.14 … -0.14 rad */
  const streak = fresh => {
    const cyan = Math.random() < 0.32, navy = !cyan && Math.random() < 0.62;
    return {
      a: -Math.PI + 0.14 + Math.random() * (Math.PI - 0.28),
      p: fresh ? Math.random() : 0,                 // progres 0..1 (dekat titik hilang → tepi)
      sp: 0.55 + Math.random() * 0.75,              // kecepatan progres
      len: 0.07 + Math.random() * 0.16,             // panjang (fraksi jarak maks)
      w: (navy ? 5 : cyan ? 2.2 : 3) + Math.random() * 3,
      col: navy ? NAVY : cyan ? CYAN : WHITE,
      navy
    };
  };
  const S = Array.from({ length: COUNT }, () => streak(true));

  const holes = () => {
    const r = cv.getBoundingClientRect(), out = [];
    for (const sel of avoid) for (const el of document.querySelectorAll(sel)) {
      if (el === cv || el.contains(cv) || cv.contains(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      out.push([b.left - r.left - 4, b.top - r.top - 4, b.width + 8, b.height + 8]);
    }
    return out;
  };

  function draw(speed) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const cx = W * vpX, cy = H * vpY, maxR = Math.hypot(Math.max(cx, W - cx), cy) * 1.05, r0 = Math.min(W, H) * 0.1;
    g.save();
    g.beginPath(); g.rect(0, 0, W, cy + H * 0.015); g.clip();                 // hanya langit + horizon atas (di atas jalan jauh)
    g.lineCap = 'butt';
    for (const s of S) {
      const e = s.p * s.p * 0.55 + s.p * 0.45;                                // akselerasi ke luar
      const d0 = r0 + e * (maxR - r0), d1 = d0 + s.len * maxR * (0.4 + e) * (0.6 + 0.8 * speed);
      const al = Math.min(1, s.p * 5) * Math.min(1, (1 - s.p) * 3) * (0.35 + 0.65 * speed);
      if (al <= 0.02) continue;
      const ca = Math.cos(s.a), sa = Math.sin(s.a), nx = -sa, ny = ca;
      const w0 = s.w * 0.12, w1 = s.w * (0.6 + e * 1.1) * (0.7 + 0.5 * speed);
      g.globalAlpha = al;
      g.fillStyle = s.col;
      g.beginPath();                                                           // runcing di dalam, tebal di luar (gaya cel komik)
      g.moveTo(cx + ca * d0 + nx * w0, cy + sa * d0 + ny * w0);
      g.lineTo(cx + ca * d1 + nx * w1, cy + sa * d1 + ny * w1);
      g.lineTo(cx + ca * d1 - nx * w1, cy + sa * d1 - ny * w1);
      g.lineTo(cx + ca * d0 - nx * w0, cy + sa * d0 - ny * w0);
      g.closePath(); g.fill();
      if (s.navy && w1 > 3.5) {                                                // inti putih tipis di atas garis navy
        g.globalAlpha = al * 0.9; g.fillStyle = WHITE;
        g.beginPath();
        g.moveTo(cx + ca * (d0 + (d1 - d0) * 0.25), cy + sa * (d0 + (d1 - d0) * 0.25));
        g.lineTo(cx + ca * d1 + nx * w1 * 0.28, cy + sa * d1 + ny * w1 * 0.28);
        g.lineTo(cx + ca * d1 - nx * w1 * 0.28, cy + sa * d1 - ny * w1 * 0.28);
        g.closePath(); g.fill();
      }
    }
    g.restore();
    g.globalAlpha = 1;
    for (const h of holes()) g.clearRect(h[0], h[1], h[2], h[3]);               // jangan tutupi HUD / tombol / kotak CAM
  }

  function update(dt, speedNorm = 1) {
    if (!enabled || !visible) { if (cv.style.display !== 'none') cv.style.display = 'none'; return; }
    if (cv.style.display === 'none') cv.style.display = '';
    const sp = Math.max(0, Math.min(1, speedNorm));
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      s.p += dt * s.sp * (0.5 + 1.3 * sp);
      if (s.p >= 1) S[i] = streak(false);
    }
    draw(sp);
  }
  const setEnabled = v => { enabled = !!v && !reduce; if (!enabled) cv.style.display = 'none'; };
  const setVisible = v => { visible = !!v; if (!visible) cv.style.display = 'none'; };
  function dispose() {
    if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
    cv.remove();
  }
  return { canvas: cv, update, resize, setEnabled, setVisible, dispose };
}
