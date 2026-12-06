/**
 * public/js/arena/buildings.js
 * Kota modern penuh warna bergaya komik (acuan: "Panorama Kota Modern Penuh Warna").
 *
 * API (tidak berubah):
 *   const city = createBuildings({ metrics: track.metrics, seed: 7 });
 *   scene.add(city.group);
 *   city.prewarm(renderer);     // OPSIONAL: unggah semua tekstur ke GPU di awal (hindari hitch saat lari)
 *   city.update(dt, speed);     // segmen bergerak ke +Z lalu didaur ulang ke ujung jauh (-Z)
 *   city.dispose();
 *
 * Arketipe bangunan (tiap arketipe punya beberapa varian warna/ukuran):
 *   shop       ruko/toko 1-2 lantai, kanopi garis (merah-putih, oranye, biru), papan kafe, panji
 *   ruko       ruko 3 lantai, balkon, kanopi
 *   block      apartemen berpita warna, kantor bata, slab kuning, blok putih modern berjendela biru
 *   glass      pencakar langit kaca (biru cerah, baja metalik, teal, indigo, senja, langit) + mast/lattice telekomunikasi
 *   spire      menara kaca berujung lancip (piramida) + jarum
 *   rotunda    gedung silinder bertingkat (3 tier)
 *   arch       bangunan atap melengkung (barrel vault) modern
 *   dome       bangunan kubah + menara (arsitektur lokal)
 *   billboard  gedung dengan papan reklame gradien cerah (ikon kafe/gelombang/matahari)
 *   landmark   plaza + monumen ikonik (bola emas)
 * Prop: lampu jalan (+panji), pohon rindang (3 bentuk), pot tanaman, rambu, gerobak berpayung.
 *
 * Lapisan skyline: FRONT (rendah, detail) → BACK (menengah-tinggi) → FAR (sangat tinggi, berkabut) + siluet haze.
 * Fasad = atlas CanvasTexture (muka jalan + sisi + atap) → 1 draw call badan + 1 draw call ekstra per gedung.
 * Semua prototipe dibuat di awal (tanpa pembuatan geometri/tekstur saat game berjalan); instance di-pool & di-clone
 * (geometri/material dibagi), sehingga dispose() cukup membuang resource prototipe.
 */
import * as THREE from 'three';
import { PALETTE, deriveMetrics } from './track.js';

/*@@PAINTERS_BEGIN*/
const PPU = 40;   // piksel tekstur per unit dunia (gedung jauh memakai ppu lebih kecil)
const hex = n => '#' + n.toString(16).padStart(6, '0');
const C = {
  navy: hex(PALETTE.navy), blue: hex(PALETTE.blue), gold: hex(PALETTE.gold), cream: hex(PALETTE.cream),
  red: hex(PALETTE.red), sky: hex(PALETTE.sky), purple: hex(PALETTE.purple), coral: hex(PALETTE.coral),
  deepBlue: '#0E4DB8', paleBlue: '#7DB6FF', brick: '#D1342B', darkRed: '#A3221D', darkGold: '#D9A300',
  orange: '#FF8A1F', darkOrange: '#D96A00', teal: '#14B8A6', deepTeal: '#0E8F84', white: '#F8F5EE',
  sand: '#F4E3B0', darkSand: '#D9C27F', glassHi: '#8FD6FF', pink: '#FF5FA2'
};
const GREEN = 0x2FA84F, LIME = 0x7AD14B, DKGREEN = 0x1E8E3E, POLE = 0x1B2C5A, TRUNK = 0x8A5A44;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(8, Math.round(w)); c.height = Math.max(8, Math.round(h)); return [c, c.getContext('2d')]; };
function canvasTex(cv, aniso) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; }

/* ---------------- primitif kanvas gaya komik ---------------- */
function halftone(g, x, y, w, h, color, { step = 7, rMax = 2.6, dir = 'down' } = {}) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = color;
  for (let py = y, row = 0; py < y + h + step; py += step, row++)
    for (let px = x + (row % 2) * step / 2; px < x + w + step; px += step) {
      const tx = (px - x) / w, ty = (py - y) / h;
      const t = dir === 'down' ? ty : dir === 'up' ? 1 - ty : dir === 'right' ? tx : dir === 'left' ? 1 - tx : 1;
      const r = rMax * Math.max(0, Math.min(1, t));
      if (r < 0.5) continue;
      g.beginPath(); g.arc(px, py, r, 0, 6.2832); g.fill();
    }
  g.restore();
}
function rect(g, x, y, w, h, fill, lw = 4) {
  g.fillStyle = fill; g.fillRect(x, y, w, h);
  if (lw) { g.lineWidth = lw; g.strokeStyle = C.navy; g.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw); }
}
function circle(g, cx, cy, r, fill, lw = 4) {
  g.beginPath(); g.arc(cx, cy, r, 0, 6.2832); g.fillStyle = fill; g.fill();
  if (lw) { g.lineWidth = lw; g.strokeStyle = C.navy; g.stroke(); }
}
function arch(g, x, y, w, h, fill) {
  g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath();
  g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.strokeStyle = C.navy; g.stroke();
}
function windowPane(g, x, y, w, h, rng, o = {}) {
  const cols = o.cols || 2, rows = o.rows || 2, t = Math.max(3, Math.min(w, h) * 0.14);
  g.fillStyle = C.navy; g.fillRect(x, y, w, h);
  g.fillStyle = o.frame || C.cream; g.fillRect(x + 2, y + 2, w - 4, h - 4);
  const px = x + 2 + t, py = y + 2 + t, pw = w - 4 - 2 * t, ph = h - 4 - 2 * t, gap = 2.5;
  const cw = (pw - gap * (cols - 1)) / cols, ch = (ph - gap * (rows - 1)) / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cx = px + c * (cw + gap), cy = py + r * (ch + gap), roll = rng();
    if (o.pal) g.fillStyle = roll < (o.lit ?? 0.2) ? C.gold : o.pal[(rng() * o.pal.length) | 0];
    else g.fillStyle = roll < (o.lit ?? 0.55) ? C.gold : roll < 0.8 ? C.sky : roll < 0.92 ? C.purple : C.cream;
    g.fillRect(cx, cy, cw, ch);
    g.strokeStyle = 'rgba(255,248,232,.85)'; g.lineWidth = 1.6;      // kilau kaca
    g.beginPath(); g.moveTo(cx + cw * 0.2, cy + ch * 0.85); g.lineTo(cx + cw * 0.55, cy + ch * 0.15); g.stroke();
  }
}
function cupIcon(g, cx, cy, s) {            // ikon cangkir kafe
  g.fillStyle = C.navy; g.beginPath();
  g.moveTo(cx - s * 0.55, cy - s * 0.25); g.lineTo(cx + s * 0.55, cy - s * 0.25); g.lineTo(cx + s * 0.38, cy + s * 0.55); g.lineTo(cx - s * 0.38, cy + s * 0.55); g.closePath(); g.fill();
  g.lineWidth = Math.max(2, s * 0.16); g.strokeStyle = C.navy; g.beginPath(); g.arc(cx + s * 0.62, cy + s * 0.1, s * 0.26, -1.4, 1.4); g.stroke();
  g.strokeStyle = C.red; g.lineWidth = Math.max(1.5, s * 0.1);
  for (const dx of [-0.2, 0.2]) { g.beginPath(); g.moveTo(cx + s * dx, cy - s * 0.4); g.quadraticCurveTo(cx + s * (dx + 0.18), cy - s * 0.6, cx + s * dx, cy - s * 0.85); g.stroke(); }
}

/* ---------------- painter fasad (ctx = { W, H, r: rng, st, ppu }) ---------------- */
function paintGlass(g, { W, H, r, st, ppu }) {
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, st.g[0]); gr.addColorStop(0.5, st.g[1]); gr.addColorStop(1, st.g[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  halftone(g, 0, 0, W, H, 'rgba(16,27,53,.25)', { dir: 'down', rMax: 2.4 });
  const top = H * 0.035, bot = H * 0.9, cols = st.cols, rows = Math.max(4, Math.round((bot - top) / (ppu * st.floorH)));
  const cw = W / cols, rh = (bot - top) / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {            // sel: lampu menyala / kilau
    const roll = r(), cx = x * cw, cy = top + y * rh;
    if (roll < st.lit) { g.fillStyle = C.gold; g.fillRect(cx + 3, cy + 3, cw - 6, rh - 6); }
    else if (roll < 0.42) { g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(cx + 3, cy + 3, cw - 6, rh - 6); }
  }
  g.strokeStyle = st.mull || 'rgba(255,248,232,.9)'; g.lineWidth = 2.6;        // mullion grid
  for (let x = 1; x < cols; x++) { g.beginPath(); g.moveTo(x * cw, top); g.lineTo(x * cw, bot); g.stroke(); }
  for (let y = 1; y < rows; y++) { g.beginPath(); g.moveTo(0, top + y * rh); g.lineTo(W, top + y * rh); g.stroke(); }
  for (let y = 4; y < rows; y += 4) rect(g, 0, top + y * rh - 3, W, 6, C.navy, 0);      // pita lantai teknis
  g.fillStyle = 'rgba(255,255,255,.16)';                                                // goresan pantulan
  for (const [x0, w0] of [[0.1, 0.18], [0.62, 0.1]]) {
    g.beginPath(); g.moveTo(W * x0, 0); g.lineTo(W * (x0 + w0), 0); g.lineTo(W * (x0 + w0 - 0.35), H); g.lineTo(W * (x0 - 0.35), H); g.closePath(); g.fill();
  }
  rect(g, 0, 0, W, top, st.accent, 0);
  rect(g, 0, bot, W, H - bot, C.navy, 0);
  rect(g, W * 0.32, bot + (H - bot) * 0.15, W * 0.36, (H - bot) * 0.85, C.gold, 0);
  rect(g, W * 0.06, bot + (H - bot) * 0.3, W * 0.2, (H - bot) * 0.5, C.sky, 0); rect(g, W * 0.74, bot + (H - bot) * 0.3, W * 0.2, (H - bot) * 0.5, C.sky, 0);
}
function paintBlock(g, { W, H, r, st, ppu }) {
  const area = H * 0.86, rows = Math.max(3, Math.floor(area / ((st.floorH || 1.25) * ppu))), rh = area / rows, cols = st.cols || 3;
  rect(g, 0, 0, W, H, st.wall, 0); halftone(g, 0, 0, W, H, st.dark, { dir: st.dir || 'right', rMax: 2.8 });
  for (let y = 0; y < rows; y++) {
    const y0 = H * 0.03 + y * rh;
    if (st.bands) {
      rect(g, 0, y0, W, rh, st.bands[Math.floor(y / (st.bandEvery || 2)) % st.bands.length], 0);
      halftone(g, 0, y0, W, rh, 'rgba(16,27,53,.3)', { dir: 'down', rMax: 2.1 });
    }
    const cw = (W * 0.84) / cols;
    for (let x = 0; x < cols; x++)
      windowPane(g, W * 0.08 + x * cw + cw * 0.08, y0 + rh * 0.14, cw * 0.84, rh * 0.6, r, { frame: st.frame, cols: st.pc || 1, rows: st.pr || 1, lit: st.lit ?? 0.45, pal: st.pal });
    if (st.balcony) {
      rect(g, W * 0.04, y0 + rh * 0.8, W * 0.92, rh * 0.15, C.navy, 0);
      g.fillStyle = C.cream; for (let b = 0; b < 14; b++) g.fillRect(W * 0.06 + b * (W * 0.88 / 14), y0 + rh * 0.82, 2, rh * 0.1);
    } else { g.fillStyle = st.line || C.navy; g.fillRect(0, y0 + rh - 3, W, 3); }
  }
  rect(g, 0, 0, W, H * 0.03, st.top || C.navy, 0);
  rect(g, 0, H * 0.89, W, H * 0.11, C.navy, 0);
  rect(g, W * 0.12, H * 0.905, W * 0.3, H * 0.095, C.gold, 0); rect(g, W * 0.58, H * 0.905, W * 0.3, H * 0.095, C.sky, 0);
}
function paintShop(g, { W, H, r, st }) {
  rect(g, 0, 0, W, H, st.wall, 0); halftone(g, 0, 0, W, H, st.dark, { dir: 'right' });
  for (const fx of [0.025, 0.935]) { rect(g, W * fx, H * 0.08, W * 0.04, H * 0.34, st.banner[0], 2); rect(g, W * fx, H * 0.25, W * 0.04, H * 0.17, st.banner[1], 0); }   // panji toko
  for (let i = 0; i < 3; i++) windowPane(g, W * (0.12 + i * 0.28), H * 0.09, W * 0.2, H * 0.31, r, { frame: st.frame });
  rect(g, W * 0.07, H * 0.44, W * 0.86, H * 0.1, st.sign, 4);                                   // papan nama
  if (st.icon === 'cup') { circle(g, W * 0.17, H * 0.49, H * 0.052, C.cream, 3); cupIcon(g, W * 0.17, H * 0.49, H * 0.05); }
  else for (let i = 0; i < 5; i++) rect(g, W * (0.3 + i * 0.1), H * 0.465, W * 0.06, H * 0.05, C.cream, 0);
  windowPane(g, W * 0.06, H * 0.63, W * 0.6, H * 0.33, r, { frame: st.frame, cols: 3, rows: 1, lit: 0.9 });
  rect(g, W * 0.72, H * 0.61, W * 0.22, H * 0.39, st.door);
  rect(g, 0, H * 0.97, W, H * 0.03, C.navy, 0);
}
function paintRuko(g, { W, H, r, st }) {
  rect(g, 0, 0, W, H, st.wall, 0); halftone(g, 0, 0, W, H, st.dark, { dir: 'down' });
  const fh = H * 0.235;
  for (let f = 0; f < 3; f++) {
    for (let i = 0; i < 3; i++) windowPane(g, W * (0.1 + i * 0.29), H * 0.035 + f * fh, W * 0.22, fh * 0.72, r, { frame: st.frame });
    rect(g, 0, H * 0.035 + f * fh + fh * 0.8, W, H * 0.02, st.band, 3);
    if (st.balcony && f > 0) { g.fillStyle = C.navy; for (let b = 0; b < 12; b++) g.fillRect(W * 0.1 + b * (W * 0.8 / 12), H * 0.035 + f * fh + fh * 0.72, 2, fh * 0.08); }
  }
  rect(g, 0, H * 0.78, W, H * 0.07, st.band);
  rect(g, W * 0.08, H * 0.86, W * 0.5, H * 0.14, st.shop);
  for (let y = H * 0.89; y < H * 0.99; y += H * 0.025) rect(g, W * 0.08, y, W * 0.5, 2, C.navy, 0);
  windowPane(g, W * 0.66, H * 0.86, W * 0.26, H * 0.14, r, { cols: 1, rows: 1, lit: 1 });
}
function paintDome(g, { W, H, r, st }) {
  rect(g, 0, 0, W, H, st.wall, 0); halftone(g, 0, 0, W, H, st.dark, { dir: 'right' });
  rect(g, 0, H * 0.05, W, H * 0.07, st.trim, 3);
  g.fillStyle = C.navy; for (let i = 0; i < 18; i++) g.fillRect(W * (0.04 + i * 0.052), H * 0.125, W * 0.025, H * 0.03);   // dentil
  const n = 4, aw = W * 0.15, ay = H * 0.24;
  for (let i = 0; i < n; i++) {
    const ax = W * (0.07 + i * 0.235) + (i >= 2 ? W * 0.02 : 0);
    if (i === 1 || i === 2) continue;
    arch(g, ax, ay, aw, H * 0.34, st.glass); rect(g, ax + aw * 0.4, ay + H * 0.17, aw * 0.2, H * 0.17, C.cream, 0);
  }
  arch(g, W * 0.36, H * 0.3, W * 0.28, H * 0.7, st.door);                               // pintu lengkung utama
  arch(g, W * 0.41, H * 0.38, W * 0.18, H * 0.62, st.glass);
  rect(g, 0, H * 0.62, W, H * 0.05, st.trim, 3);
  for (let i = 0; i < 4; i++) { const x = W * (0.08 + i * 0.235) + (i >= 2 ? W * 0.02 : 0); if (i === 1 || i === 2) continue; windowPane(g, x, H * 0.72, aw, H * 0.2, r, { cols: 2, rows: 1, frame: C.cream, lit: 0.6 }); }
  rect(g, 0, H * 0.96, W, H * 0.04, C.navy, 0);
}
function paintBillboard(g, { W, H, r, st }) {
  rect(g, 0, 0, W, H, st.wall, 0); halftone(g, 0, 0, W, H, st.dark, { dir: 'right' });
  const rows = Math.max(3, Math.floor(H * 0.8 / (PPU * 1.2))), rh = H * 0.8 / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < 2; x++)
    windowPane(g, W * (0.07 + x * 0.25), H * 0.05 + y * rh, W * 0.2, rh * 0.7, r, { frame: st.frame, lit: 0.5 });
  const bx = W * 0.58, by = H * 0.06, bw = W * 0.37, bh = H * 0.6;                      // papan reklame
  rect(g, bx - 4, by - 4, bw + 8, bh + 8, C.navy, 0);
  const gr = g.createLinearGradient(bx, by, bx + bw, by + bh);
  st.grad.forEach((c, i) => gr.addColorStop(i / (st.grad.length - 1), c));
  g.fillStyle = gr; g.fillRect(bx, by, bw, bh);
  halftone(g, bx, by, bw, bh, 'rgba(255,255,255,.35)', { dir: 'up', rMax: 2.6 });
  g.save(); g.beginPath(); g.rect(bx, by, bw, bh); g.clip();
  g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(bx + bw * 0.2, by + bh * 0.95, bw * 0.9, bh * 0.28, -0.35, 0, 6.2832); g.fill();   // gelombang
  g.fillStyle = 'rgba(16,27,53,.25)'; g.beginPath(); g.ellipse(bx + bw * 0.9, by + bh * 1.02, bw * 0.8, bh * 0.22, 0.35, 0, 6.2832); g.fill();
  g.restore();
  if (st.art === 'sun') circle(g, bx + bw * 0.5, by + bh * 0.3, bw * 0.2, C.gold, 3);
  else if (st.art === 'cup') { circle(g, bx + bw * 0.5, by + bh * 0.32, bw * 0.24, C.cream, 3); cupIcon(g, bx + bw * 0.5, by + bh * 0.32, bw * 0.2); }
  else { circle(g, bx + bw * 0.34, by + bh * 0.28, bw * 0.12, C.cream, 3); circle(g, bx + bw * 0.66, by + bh * 0.4, bw * 0.08, C.gold, 3); }
  g.fillStyle = C.navy; g.fillRect(bx + bw * 0.1, by + bh * 0.72, bw * 0.8, bh * 0.07); g.fillRect(bx + bw * 0.1, by + bh * 0.84, bw * 0.5, bh * 0.05);   // "teks" abstrak
  rect(g, bx + bw / 2 - 5, by + bh + 4, 10, H * 0.14, C.navy, 0);
  rect(g, 0, H * 0.86, W, H * 0.14, C.navy, 0);
  rect(g, W * 0.08, H * 0.88, W * 0.4, H * 0.12, st.shop, 0); windowPane(g, W * 0.56, H * 0.885, W * 0.34, H * 0.115, r, { cols: 3, rows: 1, lit: 1 });
}
function paintBand(g, { W, H, r, st }) {          // dinding silinder (u melingkar), W = keliling
  rect(g, 0, 0, W, H, st.wall, 0); halftone(g, 0, 0, W, H, st.dark, { dir: 'down', rMax: 2 });
  rect(g, 0, 0, W, H * 0.13, st.accent, 0);
  const n = 12;
  for (let i = 0; i < n; i++) windowPane(g, W * (i / n) + (W / n) * 0.13, H * 0.26, (W / n) * 0.74, H * 0.5, r, { frame: st.frame, pal: st.pal, lit: 0.3, cols: 2, rows: 1 });
  rect(g, 0, H * 0.84, W, H * 0.16, C.navy, 0);
  g.fillStyle = C.navy; g.fillRect(0, H * 0.125, W, 3);
}
function paintSide(g, ctx) {                       // sisi/belakang gedung: sederhana, selaras dengan palet
  const { st } = ctx;
  if (st.g) return paintGlass(g, { ...ctx, st: { ...st, cols: 2, lit: 0.1 } });
  paintBlock(g, { ...ctx, st: { wall: st.wall || C.cream, dark: st.dark || C.darkSand, frame: st.frame || C.cream, cols: 2, floorH: st.floorH || 1.4, lit: 0.4, bands: st.bands, pal: st.pal, top: st.top } });
}

/** Lukis atlas: [muka jalan | sisi | strip atap]. */
function outline(g, W, H) { g.strokeStyle = C.navy; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, H - 10); }
function paintAtlas(spec, rng) {
  const ppu = spec.ppu || PPU, fw = Math.round(spec.w * ppu), sw = fw, rw = 8, H = Math.round(spec.h * ppu);
  const [cv, g] = mkCanvas(fw + sw + rw, H), ctx = { r: rng, st: spec.st, ppu };
  g.save(); g.beginPath(); g.rect(0, 0, fw, H); g.clip(); spec.paint(g, { ...ctx, W: fw, H }); outline(g, fw, H); g.restore();
  g.save(); g.translate(fw, 0); g.beginPath(); g.rect(0, 0, sw, H); g.clip(); paintSide(g, { ...ctx, W: sw, H }); outline(g, sw, H); g.restore();
  g.fillStyle = spec.roof || C.navy; g.fillRect(fw + sw, 0, rw, H);
  return { cv, fw, sw, rw, H };
}

/* ---------------- Palet varian ---------------- */
const GLASS = [
  { g: ['#A6E1FF', '#3E9BFF', '#1D5FD6'], accent: C.red },         // biru cerah
  { g: ['#EAF3FF', '#9DB8E0', '#5F7FB5'], accent: C.blue },        // metalik baja
  { g: ['#B4F5E8', '#2CC4B0', '#0E8F84'], accent: C.gold },        // teal
  { g: ['#D9CCFF', '#7D63F0', '#4A34B8'], accent: C.gold },        // indigo
  { g: ['#FFE0C2', '#FF9A5C', '#D9531E'], accent: C.navy },        // kaca senja (oranye)
  { g: ['#D2F4FF', '#4CC9F0', '#1678B8'], accent: C.orange }       // langit cerah
];
const SHOPS = [
  { wall: C.red, dark: C.darkRed, frame: C.blue, sign: C.blue, door: C.gold, awn: [C.red, C.cream], banner: [C.gold, C.red], icon: null },
  { wall: C.cream, dark: '#E8D9B8', frame: C.orange, sign: C.orange, door: C.blue, awn: [C.orange, C.cream], banner: [C.blue, C.cream], icon: 'cup' },
  { wall: C.blue, dark: C.deepBlue, frame: C.cream, sign: C.gold, door: C.red, awn: [C.blue, C.cream], banner: [C.red, C.cream], icon: null },
  { wall: C.teal, dark: C.deepTeal, frame: C.cream, sign: C.red, door: C.gold, awn: [C.red, C.cream], banner: [C.gold, C.blue], icon: 'cup' }
];
const RUKOS = [
  { wall: C.gold, dark: C.darkGold, frame: C.blue, band: C.red, shop: C.blue, awn: [C.blue, C.cream], balcony: false },
  { wall: C.coral, dark: '#D9482A', frame: C.cream, band: C.navy, shop: C.gold, awn: [C.gold, C.cream], balcony: true },
  { wall: '#FFF1D0', dark: '#E8D3A0', frame: C.blue, band: C.orange, shop: C.red, awn: [C.red, C.cream], balcony: true }
];
const BLOCKS = [
  { name: 'apartment', w: 5.4, h: 11, wall: C.blue, dark: C.deepBlue, bands: [C.red, C.gold, C.blue], frame: C.cream, cols: 3, floorH: 1.35, balcony: true, lit: 0.55, top: C.navy, accent: C.gold },
  { name: 'office', w: 4.6, h: 12.5, wall: C.brick, dark: C.darkRed, frame: C.cream, cols: 4, floorH: 0.95, lit: 0.45, top: C.navy, accent: C.blue },
  { name: 'slab', w: 4.2, h: 11, wall: C.gold, dark: C.darkGold, frame: C.blue, cols: 2, pc: 2, floorH: 1.1, lit: 0.4, top: C.blue, accent: C.red, line: C.blue },
  { name: 'white', w: 5.0, h: 8.5, wall: C.white, dark: '#D9CFBF', frame: C.white, cols: 3, pc: 2, floorH: 1.2, lit: 0.12, pal: ['#4CA9FF', '#2F86F0', '#8FD6FF'], line: C.blue, top: C.red, accent: C.red },
  { name: 'white', w: 4.6, h: 10, wall: '#FFF8E8', dark: '#E8D9B8', frame: C.cream, cols: 3, pc: 2, floorH: 1.15, lit: 0.1, pal: ['#2CC4B0', '#14B8A6', '#9FF0E2'], line: C.teal, top: C.orange, accent: C.orange },
  { name: 'apartment', w: 5.0, h: 9, wall: C.coral, dark: '#D9482A', bands: [C.coral, C.cream], bandEvery: 1, frame: C.cream, cols: 3, floorH: 1.3, balcony: true, lit: 0.5, top: C.navy, accent: C.blue }
];
const BILLBOARDS = [
  { wall: C.cream, dark: '#E8D9B8', frame: C.blue, shop: C.red, grad: ['#FFD52A', '#FF5FA2', '#7D63F0'], art: 'sun' },
  { wall: '#E9F1FF', dark: '#B9CDF2', frame: C.cream, shop: C.orange, grad: ['#24D8E8', '#1677FF', '#6B4BD6'], art: 'wave' },
  { wall: C.gold, dark: C.darkGold, frame: C.blue, shop: C.blue, grad: ['#FFF8E8', '#FF8A1F', '#E8372C'], art: 'cup' }
];
const DOMES = [
  { wall: C.sand, dark: C.darkSand, trim: C.gold, glass: C.deepTeal, door: C.teal, dome: 0x1BA39C, minaret: true },
  { wall: '#FFF8E8', dark: '#E8D9B8', trim: C.orange, glass: C.deepBlue, door: C.blue, dome: 0x1677FF, minaret: false }
];
/*@@PAINTERS_END*/

/* ======================= Geometri vertex-color (baked) ======================= */
const _d = new THREE.Object3D();
function part(geo, color, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], ol = 0) {
  _d.position.set(p[0], p[1], p[2]); _d.rotation.set(r[0], r[1], r[2]); _d.scale.set(s[0], s[1], s[2]); _d.updateMatrix();
  return { geo, color, m: _d.matrix.clone(), ol };
}
const box = (w, h, d, color, p, r, ol) => part(new THREE.BoxGeometry(w, h, d), color, p, r, undefined, ol);
const cyl = (rt, rb, h, color, p, r, ol, seg = 8) => part(new THREE.CylinderGeometry(rt, rb, h, seg), color, p, r, undefined, ol);
const ball = (rad, color, p, ol) => part(new THREE.IcosahedronGeometry(rad, 1), color, p, undefined, undefined, ol);
const cone = (rad, h, color, p, r, ol, seg = 8, ts = 0, tl = Math.PI * 2) => part(new THREE.ConeGeometry(rad, h, seg, 1, false, ts, tl), color, p, r, undefined, ol);
const dome = (rad, color, p, ol, seg = 16) => part(new THREE.SphereGeometry(rad, seg, 10, 0, Math.PI * 2, 0, Math.PI / 2), color, p, undefined, undefined, ol);
/** Setengah silinder berporos X (menghadap atas) — atap barrel. */
const vault = (rad, len, color, p, ol) => part(new THREE.CylinderGeometry(rad, rad, len, 22, 1, false, 0, Math.PI), color, p, [0, 0, Math.PI / 2], undefined, ol);

const LIGHT = new THREE.Vector3(-0.35, 0.85, 0.45).normalize();
/** Gabung banyak part jadi 1 BufferGeometry (position + color). ol>0 → outline navy (hull terbalik). */
function bake(parts) {
  const pos = [], col = [], n = new THREE.Vector3(), navy = new THREE.Color(PALETTE.navy), tmp = new THREE.Color();
  const add = (p, hull) => {
    let m = p.m;
    if (hull) {
      p.geo.computeBoundingBox();
      const s = p.geo.boundingBox.getSize(new THREE.Vector3());
      m = p.m.clone().multiply(new THREE.Matrix4().makeScale(
        (s.x + 2 * p.ol) / (s.x || 1), (s.y + 2 * p.ol) / (s.y || 1), (s.z + 2 * p.ol) / (s.z || 1)));
    }
    const src = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    src.applyMatrix4(m);
    const P = src.attributes.position, N = src.attributes.normal, base = hull ? navy : tmp.setHex(p.color);
    const vp = [], vc = [];
    for (let i = 0; i < P.count; i++) {
      vp.push(P.getX(i), P.getY(i), P.getZ(i));
      let l = 1;
      if (!hull) { n.fromBufferAttribute(N, i); l = 0.62 + 0.38 * Math.max(0, n.dot(LIGHT)); }
      vc.push(base.r * l, base.g * l, base.b * l);
    }
    if (hull) for (let t = 0; t < P.count; t += 3) for (let k = 0; k < 3; k++) {    // balik winding: hanya sisi dalam yang tampil
      let a = (t + 1) * 3 + k, b = (t + 2) * 3 + k, x = vp[a]; vp[a] = vp[b]; vp[b] = x;
      x = vc[a]; vc[a] = vc[b]; vc[b] = x;
    }
    for (let i = 0; i < vp.length; i++) { pos.push(vp[i]); col.push(vc[i]); }
    src.dispose();
  };
  for (const p of parts) { if (p.ol > 0) add(p, true); add(p, false); p.geo.dispose(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Box dengan UV atlas: +X = muka jalan, ±Z/-X = sisi, ±Y = strip atap. */
function atlasBox(w, h, d, a) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv, T = a.fw + a.sw + a.rw, e = 1.5 / T;
  const uF = a.fw / T, uS = a.sw / T;
  for (let i = 0; i < uv.count; i++) {
    const face = (i / 4) | 0, u = uv.getX(i);
    const [u0, u1] = face === 0 ? [e, uF - e] : face === 2 || face === 3 ? [uF + uS + e, 1 - e] : [uF + e, uF + uS - e];
    uv.setX(i, u0 + (u1 - u0) * u);
  }
  return geo;
}

/* ---------------- ekstra atap/kanopi (lokal: asal = tengah-bawah, +X = arah jalan) ---------------- */
const roofCap = (w, h, accent) => [
  box(w + 0.3, 0.22, w + 0.3, PALETTE.navy, [0, h + 0.11, 0]),
  box(w + 0.1, 0.14, w + 0.1, accent, [0, h + 0.29, 0])
];
function awning(w, y, c1, c2) {
  const out = [], n = 8, sw = (w * 0.92) / n;
  for (let i = 0; i < n; i++) out.push(box(1.2, 0.09, sw, i % 2 ? c2 : c1, [w / 2 + 0.5, y, -w * 0.46 + sw * (i + 0.5)], [0, 0, -0.38], 0.03));
  out.push(box(0.07, 0.2, w * 0.92, PALETTE.navy, [w / 2 + 1.06, y - 0.25, 0]));
  return out;
}
const hx = s => parseInt(s.slice(1), 16);
function rooftop(w, h, r) {                                    // AC, tangki air, kotak lift
  const out = [], n = 1 + ((r() * 2) | 0);
  for (let i = 0; i < n; i++) {
    const px = (r() - 0.5) * w * 0.5, pz = (r() - 0.5) * w * 0.5;
    if (r() < 0.5) out.push(box(0.8, 0.5, 0.8, PALETTE.cream, [px, h + 0.6, pz], undefined, 0.04));
    else out.push(cyl(0.42, 0.42, 0.7, PALETTE.cream, [px, h + 0.7, pz], undefined, 0.04, 10), cone(0.46, 0.25, PALETTE.red, [px, h + 1.18, pz], undefined, 0.03, 10));
  }
  return out;
}
function mast(h, kind) {                                       // antena / menara lattice merah-putih
  if (kind === 'lattice') {
    const out = [];
    for (let i = 0; i < 4; i++) out.push(cyl(0.16 - i * 0.03, 0.2 - i * 0.03, 0.9, i % 2 ? PALETTE.cream : PALETTE.red, [0, h + 1.25 + i * 0.9, 0], undefined, 0.03, 6));
    out.push(cyl(0.025, 0.025, 1.4, PALETTE.navy, [0, h + 4.35, 0]), ball(0.12, PALETTE.red, [0, h + 5.1, 0], 0.03));
    return out;
  }
  if (kind === 'mast') return [cyl(0.045, 0.045, 2.6, PALETTE.navy, [0, h + 2.0, 0]), ball(0.14, PALETTE.gold, [0, h + 3.4, 0], 0.03)];
  return [];
}

/* ======================= Registri arketipe ======================= */
/**
 * Tiap arketipe: { count, spec(v, r) } → spec: { w, h, setback, st, paint, extras(w,h), ppu?, roof? }
 * (atau { kind: 'rotunda' } untuk silinder; 'landmark' & prop dibangun khusus di bawah)
 */
const ARCH = {
  shop: {
    count: SHOPS.length,
    spec(v, r) {
      const st = SHOPS[v], w = 4.4 + r() * 1.5, h = 4.3 + r() * 0.9;
      return { w, h, setback: 0.3, st, paint: paintShop, roof: st.wall,
        extras: (w, h) => [...roofCap(w, h, hx(st.sign)), ...awning(w, h * 0.545, hx(st.awn[0]), hx(st.awn[1])), ...rooftop(w, h, r)] };
    }
  },
  ruko: {
    count: RUKOS.length,
    spec(v, r) {
      const st = RUKOS[v], w = 4.4 + r() * 0.8, h = 8 + r() * 1.4;
      return { w, h, setback: 0.4, st, paint: paintRuko, roof: st.wall,
        extras: (w, h) => [...roofCap(w, h, hx(st.band)), ...awning(w, h * 0.2, hx(st.awn[0]), hx(st.awn[1])), ...rooftop(w, h, r)] };
    }
  },
  block: {
    count: BLOCKS.length,
    spec(v, r) {
      const st = BLOCKS[v], w = st.w + (r() - 0.5) * 0.4, h = st.h + (r() - 0.5) * 1.4;
      return { w, h, setback: 0.8, st, paint: paintBlock, roof: st.wall,
        extras: (w, h) => [...roofCap(w, h, hx(st.accent)),
          ...(st.name === 'white' ? [box(w * 0.5, 0.7, w * 0.5, PALETTE.cream, [0, h + 0.65, 0], undefined, 0.05)] : []), ...rooftop(w, h, r)] };
    }
  },
  glass: {
    count: GLASS.length,
    spec(v, r) {
      const p = GLASS[v], w = 3.3 + r() * 1.2, h = 12.5 + r() * 6.5, ant = ['mast', 'lattice', 'none', 'lattice', 'mast', 'none'][v];
      return { w, h, setback: 2.2, ppu: 34, st: { g: p.g, cols: r() < 0.5 ? 3 : 4, floorH: 1.05, lit: 0.12, accent: p.accent, wall: p.g[1], dark: p.g[2], frame: C.cream }, paint: paintGlass, roof: p.g[1],
        extras: (w, h) => [...roofCap(w, h, hx(p.accent)), box(w * 0.6, 1.1, w * 0.6, hx(p.g[1]), [0, h + 0.85, 0], undefined, 0.05), ...mast(h + 0.4, ant)] };
    }
  },
  spire: {
    count: 2,
    spec(v, r) {
      const p = GLASS[v === 0 ? 0 : 1], w = 3.1 + r() * 0.5, h = 11 + r() * 3;
      return { w, h, setback: 2.4, ppu: 34, st: { g: p.g, cols: 3, floorH: 1.05, lit: 0.1, accent: p.accent, mull: C.cream, wall: p.g[1], dark: p.g[2], frame: C.cream }, paint: paintGlass, roof: p.g[1],
        extras: (w, h) => [
          box(w + 0.16, 0.2, w + 0.16, PALETTE.navy, [0, h + 0.1, 0]),
          cone(w * 0.72, w * 2.0, hx(p.g[1]), [0, h + 0.2 + w, 0], [0, Math.PI / 4, 0], 0.06, 4),     // piramida lancip
          cyl(0.035, 0.035, 1.8, PALETTE.navy, [0, h + 0.2 + w * 2 + 0.8, 0]), ball(0.1, PALETTE.gold, [0, h + 0.2 + w * 2 + 1.75, 0], 0.03)] };
    }
  },
  rotunda: {
    count: 2,
    spec(v, r) {
      const wall = v === 0 ? C.white : '#FFF8E8', accent = v === 0 ? C.blue : C.orange, pal = v === 0 ? ['#4CA9FF', '#2F86F0', '#8FD6FF'] : ['#FFB45C', '#FF8A1F', '#8FD6FF'];
      return { kind: 'rotunda', w: 4.8 + r() * 0.5, setback: 1.4, tiers: [3.6, 3.2, 2.8], radii: [1, 0.8, 0.6], accent, st: { wall, dark: '#D9CFBF', accent, frame: C.white, pal } };
    }
  },
  arch: {
    count: 2,
    spec(v, r) {
      const g = v === 0 ? ['#BFE8FF', '#5AB0FF', '#2A74E0'] : ['#FFE9B8', '#FFC45A', '#F0922A'], acc = v === 0 ? C.orange : C.blue;
      const w = 5.2 + r() * 0.5, h = 4.6 + r() * 0.8;
      return { w, h, setback: 0.3, ppu: 40, st: { g, cols: 4, floorH: 1.4, lit: 0.12, accent: acc, wall: C.cream, dark: C.darkSand, frame: C.cream }, paint: paintGlass, roof: g[1],
        extras: (w, h) => [box(w + 0.3, 0.2, w + 0.3, PALETTE.navy, [0, h + 0.1, 0]), vault(w / 2, w + 0.2, hx(g[0]), [0, h + 0.2, 0], 0.07),
          ...[-w / 2 + 0.05, 0, w / 2 - 0.05].map(x => vault(w / 2 + 0.05, 0.14, hx(acc), [x, h + 0.2, 0], 0.03))] };
    }
  },
  dome: {
    count: DOMES.length,
    spec(v, r) {
      const st = DOMES[v], w = 5.0 + r() * 0.6, h = 5 + r() * 0.8;
      return { w, h, setback: 0.3, st, paint: paintDome, roof: st.wall,
        extras: (w, h) => {
          const out = [...roofCap(w, h, hx(st.trim)), cyl(w * 0.3, w * 0.3, 0.7, hx(st.wall), [0, h + 0.65, 0], undefined, 0.05, 14),
            dome(w * 0.32, st.dome, [0, h + 1.0, 0], 0.06, 18), cyl(0.04, 0.04, 0.9, PALETTE.navy, [0, h + 1.0 + w * 0.32 + 0.4, 0]), ball(0.11, PALETTE.gold, [0, h + 1.0 + w * 0.32 + 0.9, 0], 0.03)];
          for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) out.push(dome(0.34, st.dome, [sx * w * 0.38, h + 0.3, sz * w * 0.38], 0.04, 12));
          if (st.minaret) {
            const mx = w * 0.4, mz = -w * 0.38;
            out.push(cyl(0.22, 0.28, 4.6, hx(st.wall), [mx, h + 2.5, mz], undefined, 0.05, 10), cyl(0.38, 0.38, 0.14, PALETTE.gold, [mx, h + 4.2, mz], undefined, 0.03, 10),
              cyl(0.24, 0.24, 0.9, hx(st.wall), [mx, h + 4.8, mz], undefined, 0.04, 10), dome(0.28, st.dome, [mx, h + 5.25, mz], 0.04, 10), ball(0.08, PALETTE.gold, [mx, h + 5.7, mz], 0.02));
          }
          return out;
        } };
    }
  },
  billboard: {
    count: BILLBOARDS.length,
    spec(v, r) {
      const st = BILLBOARDS[v], w = 5.0 + r() * 0.6, h = 9 + r() * 2;
      return { w, h, setback: 0.7, st, paint: paintBillboard, roof: st.wall,
        extras: (w, h) => [...roofCap(w, h, hx(st.shop)), ...rooftop(w, h, r)] };
    }
  },
  landmark: { count: 1, spec: () => ({ kind: 'landmark', w: 7, setback: 0.5 }) }
};

/* ---------------- Prop pinggir jalan ---------------- */
function lampParts(v) {
  const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 4.9, 0), new THREE.Vector3(0, 5.6, 0), new THREE.Vector3(0.35, 5.85, 0), new THREE.Vector3(1.35, 5.5, 0));
  const out = [
    box(0.38, 0.22, 0.38, PALETTE.navy, [0, 0.11, 0]),
    cyl(0.08, 0.11, 4.8, POLE, [0, 2.62, 0], undefined, 0.04),
    part(new THREE.TubeGeometry(curve, 10, 0.07, 6), POLE),
    box(0.62, 0.16, 0.34, PALETTE.navy, [1.4, 5.5, 0], undefined, 0.03),
    box(0.5, 0.07, 0.26, PALETTE.gold, [1.4, 5.39, 0])
  ];
  if (v === 1) out.push(box(0.05, 0.75, 0.5, PALETTE.red, [0.32, 3.9, 0], undefined, 0.03), box(0.05, 0.75, 0.5, PALETTE.cream, [0.32, 3.15, 0], undefined, 0.03));   // panji merah-putih
  if (v === 2) out.push(box(0.05, 0.75, 0.5, PALETTE.blue, [0.32, 3.9, 0], undefined, 0.03), box(0.05, 0.75, 0.5, PALETTE.gold, [0.32, 3.15, 0], undefined, 0.03));    // panji biru-kuning
  return out;
}
const bushParts = v => v === 0 ? [
  box(1.0, 0.4, 0.9, PALETTE.blue, [0, 0.2, 0], undefined, 0.05), box(0.92, 0.08, 0.82, PALETTE.navy, [0, 0.42, 0]),
  ball(0.42, GREEN, [-0.2, 0.74, 0], 0.04), ball(0.36, LIME, [0.22, 0.72, 0.12], 0.04), ball(0.3, GREEN, [0.05, 1.0, -0.05], 0.04)
] : [
  box(1.1, 0.46, 0.9, PALETTE.cream, [0, 0.23, 0], undefined, 0.05), box(1.0, 0.08, 0.8, PALETTE.gold, [0, 0.48, 0]),
  ball(0.4, DKGREEN, [-0.22, 0.8, 0], 0.04), ball(0.34, LIME, [0.24, 0.78, 0.1], 0.04), ball(0.12, PALETTE.red, [-0.05, 1.12, 0.2], 0.02), ball(0.1, PALETTE.gold, [0.3, 1.08, -0.1], 0.02)
];
function signParts(v) {
  if (v === 0) return [cyl(0.04, 0.04, 2.4, POLE, [0, 1.2, 0]), part(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 20), PALETTE.red, [0, 2.55, 0], [Math.PI / 2, 0, 0], undefined, 0.04), box(0.46, 0.1, 0.07, PALETTE.cream, [0, 2.55, 0.04])];
  if (v === 1) return [cyl(0.04, 0.04, 2.4, POLE, [0, 1.2, 0]), box(0.07, 0.7, 0.55, PALETTE.blue, [0, 2.55, 0], undefined, 0.03), box(0.08, 0.28, 0.32, PALETTE.cream, [0, 2.55, 0])];   // halte bus
  return [cyl(0.04, 0.04, 2.2, POLE, [0, 1.1, 0]), box(0.06, 0.62, 0.62, PALETTE.gold, [0, 2.4, 0], [Math.PI / 4, 0, 0], 0.03), box(0.08, 0.22, 0.2, PALETTE.navy, [0, 2.4, 0])];             // rambu pejalan
}
function treeParts(v) {
  const t = [cyl(0.12, 0.18, 1.6, TRUNK, [0, 0.8, 0], undefined, 0.04, 6)];
  if (v === 0) return [...t, ball(0.95, GREEN, [0, 2.3, 0], 0.06), ball(0.75, LIME, [-0.65, 1.95, 0.2], 0.05), ball(0.7, DKGREEN, [0.6, 2.0, -0.15], 0.05), ball(0.6, LIME, [0.1, 2.95, 0.1], 0.05)];
  if (v === 1) return [cyl(0.13, 0.2, 2.4, TRUNK, [0, 1.2, 0], undefined, 0.04, 6), ball(0.8, DKGREEN, [0, 2.7, 0], 0.06), ball(0.65, GREEN, [0.05, 3.5, 0], 0.05), ball(0.45, LIME, [0, 4.1, 0.05], 0.04)];
  return [...t, ball(0.85, LIME, [0, 2.2, 0], 0.06), ball(0.6, GREEN, [-0.55, 1.9, 0.2], 0.05), ball(0.18, PALETTE.red, [0.4, 2.7, 0.55], 0.02), ball(0.16, PALETTE.gold, [-0.3, 2.9, 0.5], 0.02), ball(0.16, PALETTE.coral, [0.7, 2.2, 0.3], 0.02)];
}
const cartParts = () => [
  box(1.3, 0.7, 0.8, PALETTE.gold, [0, 0.75, 0], undefined, 0.05), box(1.34, 0.12, 0.84, PALETTE.red, [0, 1.16, 0]),
  part(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12), PALETTE.navy, [-0.45, 0.22, 0.42], [Math.PI / 2, 0, 0]), part(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12), PALETTE.navy, [0.45, 0.22, 0.42], [Math.PI / 2, 0, 0]),
  cyl(0.03, 0.03, 1.6, PALETTE.navy, [0, 1.95, 0]),
  cone(0.95, 0.45, PALETTE.red, [0, 2.9, 0], undefined, 0.04, 10, 0, Math.PI), cone(0.95, 0.45, PALETTE.cream, [0, 2.9, 0], undefined, 0.04, 10, Math.PI, Math.PI)    // payung belang
];
function landmarkParts() {
  const out = [box(7, 0.3, 7, PALETTE.navy, [0, 0.15, 0]), box(6.7, 0.22, 6.7, PALETTE.cream, [0, 0.41, 0]), box(3.6, 0.3, 3.6, PALETTE.navy, [0, 0.7, 0]), box(3.4, 0.2, 3.4, PALETTE.gold, [0, 0.9, 0])];
  const H = 10.5, Y = new THREE.Vector3(0, 1, 0);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const b = new THREE.Vector3(sx * 0.95, 1.0, sz * 0.95), t = new THREE.Vector3(sx * 0.12, H, sz * 0.12), dir = t.clone().sub(b), L = dir.length();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize()));
    out.push(cyl(0.07, 0.2, L, 0xF4F8FF, [(b.x + t.x) / 2, (b.y + t.y) / 2, (b.z + t.z) / 2], [e.x, e.y, e.z], 0.05, 10));
  }
  out.push(part(new THREE.TorusGeometry(0.82, 0.07, 6, 18), PALETTE.blue, [0, 5.2, 0], [Math.PI / 2, 0, 0]), ball(0.55, PALETTE.gold, [0, H + 0.45, 0], 0.05), cyl(0.04, 0.04, 1.4, PALETTE.navy, [0, H + 1.4, 0]));
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) out.push(cyl(0.08, 0.1, 0.7, TRUNK, [sx * 2.8, 0.8, sz * 2.8], undefined, 0.03, 6), ball(0.55, GREEN, [sx * 2.8, 1.5, sz * 2.8], 0.04), ball(0.4, LIME, [sx * 2.8 + 0.2, 1.75, sz * 2.8], 0.04));
  return out;
}

/* Siluet kota jauh (haze) di ujung lintasan */
function skylineTexture(aniso) {
  const W = 1024, H = 256, [cv, g] = mkCanvas(W, H), r = mulberry32(99);
  const cols = ['#9CC6FF', '#8CB6F2', '#A8A2EC', '#B8D8FF', '#84ADE8'];
  for (let x = 0; x < W;) {
    const w = 26 + r() * 44, h = 50 + r() * 150;
    g.fillStyle = cols[(r() * cols.length) | 0]; g.fillRect(x, H - h, w, h);
    const roll = r();
    if (roll < 0.2) g.fillRect(x + w / 2 - 2, H - h - 34, 4, 34);                                              // antena
    else if (roll < 0.38) { g.beginPath(); g.moveTo(x, H - h); g.lineTo(x + w / 2, H - h - w * 1.1); g.lineTo(x + w, H - h); g.closePath(); g.fill(); }   // atap lancip
    else if (roll < 0.5) { g.beginPath(); g.arc(x + w / 2, H - h, w * 0.36, Math.PI, 0); g.fill(); }          // kubah
    g.fillStyle = 'rgba(255,255,255,.35)';
    for (let wy = H - h + 8; wy < H - 6; wy += 14) for (let wx = x + 5; wx < x + w - 6; wx += 10) if (r() < 0.55) g.fillRect(wx, wy, 4, 6);
    x += w + r() * 6;
  }
  const gr = g.createLinearGradient(0, H * 0.45, 0, H);
  gr.addColorStop(0, 'rgba(207,233,255,0)'); gr.addColorStop(1, 'rgba(207,233,255,.85)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  return canvasTex(cv, aniso);
}

/* ======================= Sistem daur ulang ======================= */
export function createBuildings(options = {}) {
  const m = options.metrics || deriveMetrics(options.track || {});
  const seed = options.seed ?? 7, aniso = options.anisotropy ?? 4;
  const group = new THREE.Group(); group.name = 'buildings';
  const disposables = [], textures = [];
  const propMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  disposables.push(propMat);
  const protos = {};
  const hash = s => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };

  function buildBody(spec, rng) {
    const a = paintAtlas(spec, rng), tex = canvasTex(a.cv, aniso), mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const geo = atlasBox(spec.w, spec.h, spec.w, a), ex = bake(spec.extras(spec.w, spec.h));
    const body = new THREE.Mesh(geo, mat); body.position.y = spec.h / 2;
    const obj = new THREE.Group(); obj.add(body, new THREE.Mesh(ex, propMat));
    disposables.push(tex, mat, geo, ex); textures.push(tex);
    return obj;
  }
  function buildRotunda(spec, rng) {
    const R0 = spec.w / 2, obj = new THREE.Group(), parts = [];
    let y = 0;
    spec.tiers.forEach((th, i) => {
      const rad = R0 * spec.radii[i], circ = Math.round(2 * Math.PI * rad * 30), [cv, g] = mkCanvas(circ, th * 40);
      paintBand(g, { W: cv.width, H: cv.height, r: rng, st: spec.st });
      const tex = canvasTex(cv, aniso), mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      const geo = new THREE.CylinderGeometry(rad, rad, th, 20, 1, true), mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = y + th / 2; obj.add(mesh); disposables.push(tex, mat, geo); textures.push(tex);
      parts.push(cyl(rad + 0.16, rad + 0.16, 0.24, PALETTE.navy, [0, y + th + 0.12, 0], undefined, 0, 20), cyl(rad + 0.08, rad + 0.08, 0.12, hx(spec.accent), [0, y + th + 0.3, 0], undefined, 0, 20));
      y += th + 0.36;
    });
    const rt = R0 * spec.radii[2];
    parts.push(dome(rt * 0.6, hx(spec.accent), [0, y, 0], 0.05, 14), cyl(0.035, 0.035, 2.2, PALETTE.navy, [0, y + rt * 0.6 + 1.0, 0]), ball(0.12, PALETTE.gold, [0, y + rt * 0.6 + 2.1, 0], 0.03));
    const ex = bake(parts); obj.add(new THREE.Mesh(ex, propMat)); disposables.push(ex);
    return obj;
  }
  function buildProp(parts) { const geo = bake(parts); disposables.push(geo); return new THREE.Group().add(new THREE.Mesh(geo, propMat)); }

  function proto(key) {
    if (protos[key]) return protos[key];
    const [arch, vs] = key.split(':'), v = +vs, rng = mulberry32(seed * 977 + hash(arch) + v * 131);
    let obj, width;
    if (ARCH[arch]) {
      const spec = ARCH[arch].spec(v, rng);
      width = spec.w;
      obj = spec.kind === 'rotunda' ? buildRotunda(spec, rng) : spec.kind === 'landmark' ? buildProp(landmarkParts()) : buildBody(spec, rng);
      protos[key] = { key, arch, obj, depth: width, width, setback: spec.setback || 0 };
    } else {
      const table = { lamp: [lampParts, 0.6], bush: [bushParts, 1.1], sign: [signParts, 0.7], tree: [treeParts, 2.0], cart: [cartParts, 1.9] }[arch];
      obj = buildProp(table[0](v)); protos[key] = { key, arch, obj, depth: table[1], width: table[1], setback: 0 };
    }
    return protos[key];
  }
  const COUNTS = { lamp: 3, bush: 2, sign: 3, tree: 3, cart: 1 };
  const countOf = a => (ARCH[a] ? ARCH[a].count : COUNTS[a]);

  // Bangun SEMUA prototipe di awal agar tidak ada pembuatan tekstur/geometri saat game berjalan
  for (const a of [...Object.keys(ARCH), ...Object.keys(COUNTS)]) for (let v = 0; v < countOf(a); v++) proto(`${a}:${v}`);

  // Skyline statis (haze)
  const skyTex = skylineTexture(aniso), skyMat = new THREE.MeshBasicMaterial({ map: skyTex, transparent: true, fog: false, toneMapped: false, depthWrite: false });
  const skyGeo = new THREE.PlaneGeometry(170, 42.5), sky = new THREE.Mesh(skyGeo, skyMat);
  sky.position.set(0, 21.25 + m.roadY, m.farZ - 5); group.add(sky);
  disposables.push(skyTex, skyMat, skyGeo); textures.push(skyTex);

  const rows = [];
  function pickArch(row) {
    const opts = row.kinds.length > 1 ? row.kinds.filter(k => k.arch !== row.lastArch) : row.kinds;
    let t = opts.reduce((a, k) => a + k.w, 0) * row.rng();
    for (const k of opts) { t -= k.w; if (t <= 0) return (row.lastArch = k.arch); }
    return (row.lastArch = opts[0].arch);
  }
  function spawn(row, farEdge) {
    const arch = pickArch(row), n = countOf(arch);
    let v = (row.rng() * n) | 0;
    if (n > 1 && v === row.lastV[arch]) v = (v + 1 + ((row.rng() * (n - 1)) | 0)) % n;       // hindari varian kembar berurutan
    row.lastV[arch] = v;
    const key = `${arch}:${v}`, p = proto(key), pool = row.pool[key] || (row.pool[key] = []);
    const js = row.jitter ? 1 + (row.rng() - 0.5) * row.jitter : 1, sy = js * (row.jitterY ? 1 + (row.rng() - 0.5) * row.jitterY : 1) * (row.scaleY || 1);
    const depth = p.depth * js, obj = pool.pop() || p.obj.clone();
    const z = farEdge - (row.gap[0] + row.rng() * (row.gap[1] - row.gap[0])) - depth / 2;
    obj.position.set(row.side * row.xFor(p, js, row.rng), 0, z);
    obj.scale.set(js, sy, js);
    obj.rotation.y = row.side < 0 ? 0 : Math.PI;      // +X lokal selalu menghadap jalan
    obj.visible = true; row.group.add(obj);
    row.active.push({ obj, key, z, depth });
    return z - depth / 2;
  }
  function makeRow(cfg) {
    const row = { jitter: 0, jitterY: 0, ...cfg, rng: mulberry32(cfg.seed), active: [], pool: {}, lastArch: null, lastV: {}, group: new THREE.Group() };
    group.add(row.group); rows.push(row);
    let edge = m.nearZ + 3;
    while (edge > m.farZ) edge = spawn(row, edge);
  }

  // Lapisan skyline: depan rendah/detail → belakang tinggi → sangat jauh
  const FRONT = [{ arch: 'shop', w: 3.2 }, { arch: 'ruko', w: 2.4 }, { arch: 'block', w: 2.4 }, { arch: 'arch', w: 1.3 }, { arch: 'dome', w: 1.2 }, { arch: 'billboard', w: 1.6 }, { arch: 'glass', w: 0.7 }];
  const BACK = [{ arch: 'glass', w: 3 }, { arch: 'spire', w: 1.6 }, { arch: 'rotunda', w: 1.5 }, { arch: 'block', w: 1.6 }, { arch: 'billboard', w: 0.8 }, { arch: 'landmark', w: 0.35 }];
  const FAR = [{ arch: 'glass', w: 3 }, { arch: 'spire', w: 1.4 }, { arch: 'block', w: 0.8 }];
  for (const side of [-1, 1]) {
    const s0 = seed * 10 + (side + 1) * 7;
    makeRow({ side, seed: s0 + 1, kinds: FRONT, gap: [0, 0.4], jitter: 0.12, xFor: (p, js, r) => m.sidewalkOuter + 0.05 + (p.width * js) / 2 + r() * p.setback });
    makeRow({ side, seed: s0 + 2, kinds: BACK, gap: [0.6, 2.6], jitter: 0.14, jitterY: 0.2, xFor: (p, js, r) => m.sidewalkOuter + 5.5 + (p.width * js) / 2 + r() * 3.5 });
    makeRow({ side, seed: s0 + 5, kinds: FAR, gap: [1.5, 5], jitter: 0.2, jitterY: 0.25, scaleY: 1.3, xFor: (p, js, r) => m.sidewalkOuter + 19 + (p.width * js) / 2 + r() * 5 });
    makeRow({ side, seed: s0 + 3, kinds: [{ arch: 'lamp', w: 1 }], gap: [11, 15], xFor: () => m.curbOuter + 0.55 });
    makeRow({ side, seed: s0 + 6, kinds: [{ arch: 'tree', w: 1 }], gap: [5, 10], xFor: (p, js, r) => m.curbOuter + 1.85 + r() * 0.35 });
    makeRow({ side, seed: s0 + 4, kinds: [{ arch: 'bush', w: 5 }, { arch: 'sign', w: 1.2 }, { arch: 'cart', w: 0.5 }], gap: [3, 11],
      xFor: p => p.arch === 'sign' ? m.curbOuter + 1.4 : p.arch === 'cart' ? m.curbOuter + 2.1 : m.sidewalkOuter - 0.62 });
  }

  function update(dt, speed = 10.8) {
    const dz = speed * Math.min(dt, 0.1);
    for (const row of rows) {
      const a = row.active;
      for (const e of a) { e.z += dz; e.obj.position.z = e.z; }
      while (a.length && a[0].z - a[0].depth / 2 > m.nearZ) {            // lewat kamera → masuk pool
        const e = a.shift(); e.obj.visible = false; row.group.remove(e.obj);
        (row.pool[e.key] || (row.pool[e.key] = [])).push(e.obj);
      }
      let edge = a.length ? a[a.length - 1].z - a[a.length - 1].depth / 2 : m.nearZ;
      while (edge > m.farZ) edge = spawn(row, edge);                      // isi lagi di ujung jauh (-Z)
    }
  }
  /** Unggah semua tekstur ke GPU sekarang (panggil setelah renderer dibuat). Aman bila renderer tidak mendukung. */
  function prewarm(renderer) {
    if (!renderer || typeof renderer.initTexture !== 'function') return;
    for (const t of textures) { try { renderer.initTexture(t); } catch (_) { /* abaikan */ } }
  }
  function dispose() {
    disposables.forEach(d => d.dispose && d.dispose());
    rows.length = 0; group.removeFromParent();
  }
  return { group, update, prewarm, dispose };
}
