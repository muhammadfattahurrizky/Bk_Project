/**
 * public/js/entities/obstacles.js
 * (acuan: Low/High/Standard Barrier, barrel.png, crate.png, cone.png)
 *
 *   const obst = createObstacles({ laneX, onHit(info){...}, onAvoid(info){...} });
 *   scene.add(obst.group);
 *   obst.spawn('lowBarrier', lane, { z });      // atau obst.spawnRandom(lane?)
 *   obst.update(dt, speed, player);             // player = {x,y,z,lane,isJumping,isRolling}
 *   obst.reset(); obst.dispose();
 *
 * Aksi menghindar (OBSTACLE_META[type].requires):
 *   lowBarrier      : jump          (tinggi 0.85, rapat ke tanah → roll tidak membantu)
 *   highBarrier     : roll          (celah bawah 1.55, balok 1.55–2.1 → jump tidak membantu)
 *   standardBarrier : jump | roll   (balok 0.95–1.27, celah bawah 0.95 > tinggi pemain saat roll 0.9)
 *   barrel/crate/cone : jump atau pindah jalur
 * Tabrakan = AABB pemain vs AABB tiap rintangan (balok + tiang terpisah, jadi pindah jalur lewat tiang tetap kena).
 * Catatan: agar standardBarrier nyaman dilompati, puncak lompat avatar disarankan ≥ 1.75.
 *
 * Kendaraan jalan raya (mode 'lane_only' → wajib pindah jalur; hit-box setinggi 2.4 sehingga lompat/seluncur tidak menolong):
 *   angkotSerang, motorMaxim, motorGojek, sepeda, bakter, mobilSport, mobilPickup, becak, trukDump
 *   obst.spawn(type, lane, { z, v | move: 'static'|'slow'|'medium'|'fast' })   // semua kendaraan menghadap pemain; v = laju jalan; diam dilarang di jalur tengah
 *   Kesulitan bertahap + jaminan adil: lihat createWaveDirector() di bagian bawah file.
 */
import * as THREE from 'three';
import { box, ball, cyl, part, bake, makePropMaterial, playerBox, disposeAll, NAVY, PLAYER_Z } from '../utils/geo.js';

const BLUE = 0x1677FF, BLUE2 = 0x1F6FE8, BLUE3 = 0x0B3F9E, GOLD = 0xFFD52A, CREAM = 0xFFF8E8, RED = 0xF04438, SILVER = 0xC9CED8;
const YEL = 0xF5C518, GLASS = 0x9FD3FF, DARK = 0x2B2F3A, BLACK = 0x1B1F2A, MAXIM = 0xFFD21F, GOJEK = 0x1EB53A, SKIN = 0xF2C7A0, CAR_RED = 0xE53935;
const css = n => '#' + n.toString(16).padStart(6, '0');

export const OBSTACLE_META = Object.freeze({
  lowBarrier: { requires: 'jump', weight: 2 },
  highBarrier: { requires: 'roll', weight: 2 },
  standardBarrier: { requires: 'jump|roll', weight: 2 },
  barrel: { requires: 'jump|lane', weight: 1.5 },
  crate: { requires: 'jump|lane', weight: 1.5 },
  cone: { requires: 'jump|lane', weight: 1.5 },
  /* Kendaraan jalan raya: mode 'lane_only' = wajib pindah jalur (hit-box setinggi ±2.4, lompat/seluncur tidak menolong).
     Semua kendaraan MENGHADAP pemain/kamera. tiers = kategori kecepatan yang boleh dipakai tipe itu (lihat SPEED_TIERS).
     weight 0 = tidak ikut spawnRandom(); dipilih oleh createWaveDirector(). */
  angkotSerang: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['slow', 'medium', 'fast'] },
  motorMaxim: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['medium', 'fast'] },
  motorGojek: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['medium', 'fast'] },
  sepeda: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['slow', 'medium'] },
  bakter: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['slow', 'medium'] },
  mobilSport: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['medium', 'fast'] },
  mobilPickup: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['slow', 'medium', 'fast'] },
  becak: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['slow'] },
  trukDump: { requires: 'lane', mode: 'lane_only', weight: 0, vehicle: true, tiers: ['slow', 'medium'] }
});
/** Kecepatan JALAN kendaraan [min,max] unit/detik; kendaraan melaju ke arah pemain sehingga laju datang = kecepatan dunia + nilai ini */
export const SPEED_TIERS = Object.freeze({ slow: [3, 4.5], medium: [6, 8], fast: [10, 12] });
export const VEHICLE_TYPES = Object.freeze(Object.keys(OBSTACLE_META).filter(k => OBSTACLE_META[k].vehicle));
const HIT_H = 2.4;                                                  // tinggi hit-box kendaraan (> puncak lompat 1.75)
const hb = (hw, hl) => [{ min: [-hw, 0, -hl], max: [hw, HIT_H, hl] }];   // hit-box simetris sumbu z (aman utk versi berpapasan)

/* ---------------- Tekstur kanvas ---------------- */
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tex = (c, aniso = 4) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

/** Garis miring "/" dua warna + halftone bawah + garis tepi navy (palang) */
function stripeCanvas(w, h, a, b, sw) {
  const [c, g] = mkCanvas(w, h), slant = h;
  g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b;
  for (let x = -slant; x < w + slant; x += sw * 2) {
    g.beginPath(); g.moveTo(x, h); g.lineTo(x + sw, h); g.lineTo(x + sw + slant, 0); g.lineTo(x + slant, 0); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgba(16,27,53,.18)';
  for (let y = h * 0.6, r = 0; y < h; y += 7, r++) for (let x = (r % 2) * 3.5; x < w; x += 7) { g.beginPath(); g.arc(x, y, 1.2 + (y - h * 0.6) / h * 1.6, 0, 6.283); g.fill(); }
  g.fillStyle = css(NAVY); g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
  return c;
}
function barrelCanvas() {
  const [c, g] = mkCanvas(512, 256);
  const band = (y0, y1, col) => { g.fillStyle = col; g.fillRect(0, y0, 512, y1 - y0); };
  const hazard = (y0, y1) => {
    g.save(); g.beginPath(); g.rect(0, y0, 512, y1 - y0); g.clip();
    band(y0, y1, css(GOLD)); g.fillStyle = css(NAVY); const h = y1 - y0;
    for (let x = -h; x < 512 + h; x += 32) { g.beginPath(); g.moveTo(x, y1); g.lineTo(x + 16, y1); g.lineTo(x + 16 + h, y0); g.lineTo(x + h, y0); g.closePath(); g.fill(); }
    g.restore();
  };
  hazard(0, 50); band(50, 106, css(RED)); band(106, 184, '#D9D3E6'); band(184, 200, css(RED)); hazard(200, 256);
  g.fillStyle = 'rgba(16,27,53,.28)'; g.fillRect(0, 106, 512, 5); g.fillRect(0, 179, 512, 5);                    // bayangan antar-pita
  const hl = g.createLinearGradient(430, 0, 495, 0);                                                              // kilau vertikal
  hl.addColorStop(0, 'rgba(255,255,255,0)'); hl.addColorStop(0.5, 'rgba(255,255,255,.32)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl; g.fillRect(430, 0, 65, 256);
  g.fillStyle = css(NAVY); g.fillRect(0, 0, 512, 5); g.fillRect(0, 251, 512, 5);
  return c;
}
function crateCanvas() {
  const [c, g] = mkCanvas(256, 256);
  g.fillStyle = '#E89B2A'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#9C5A12'; g.lineWidth = 4; for (const x of [64, 128, 192]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }   // papan
  g.strokeStyle = 'rgba(122,66,10,.45)'; g.lineWidth = 1.5;
  for (let i = 0; i < 70; i++) { const x = (i * 37) % 256, y = (i * 91) % 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 2, y + 14 + (i % 9)); g.stroke(); }   // serat kayu
  const bar = (len, ang) => {                                                                                     // palang kayu terang ber-outline navy
    g.save(); g.translate(128, 128); g.rotate(ang);
    g.fillStyle = css(NAVY); g.fillRect(-len / 2 - 3, -19, len + 6, 38);
    g.fillStyle = '#F4B642'; g.fillRect(-len / 2, -15, len, 30);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(-len / 2, -15, len, 7);
    g.restore();
  };
  bar(340, Math.PI / 4); bar(340, -Math.PI / 4);
  for (const [x, y, w, h] of [[0, 0, 256, 30], [0, 226, 256, 30], [0, 0, 30, 256], [226, 0, 30, 256]]) {        // bingkai tepi
    g.fillStyle = css(NAVY); g.fillRect(x, y, w, h); g.fillStyle = '#F4B642'; g.fillRect(x + 4, y + 4, w - 8, h - 8);
  }
  for (const [x, y] of [[0, 0], [212, 0], [0, 212], [212, 212]]) {                                                // pelat sudut + paku
    g.fillStyle = css(NAVY); g.fillRect(x, y, 44, 44); g.fillStyle = '#6B3B10'; g.fillRect(x + 4, y + 4, 36, 36);
    g.beginPath(); g.arc(x + 22, y + 22, 8, 0, 6.283); g.fillStyle = '#C0C5CF'; g.fill(); g.lineWidth = 3; g.strokeStyle = css(NAVY); g.stroke();
  }
  g.strokeStyle = css(NAVY); g.lineWidth = 12; g.strokeRect(0, 0, 256, 256);
  return c;
}
function coneCanvas() {
  const [c, g] = mkCanvas(128, 256);                              // atas kanvas = ujung kerucut
  g.fillStyle = '#FF6A00'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#F4EEF8'; g.fillRect(0, 256 * 0.32, 128, 256 * 0.17); g.fillRect(0, 256 * 0.64, 128, 256 * 0.17);   // 2 pita putih
  g.fillStyle = 'rgba(16,27,53,.22)'; g.fillRect(0, 256 * 0.32, 128, 4); g.fillRect(0, 256 * 0.64, 128, 4);
  const hl = g.createLinearGradient(100, 0, 125, 0);
  hl.addColorStop(0, 'rgba(255,255,255,0)'); hl.addColorStop(0.5, 'rgba(255,255,255,.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl; g.fillRect(100, 0, 25, 256);
  return c;
}

/** Teks tempel (decal) transparan: SERANG, ANGKOT, Bakter, maxim, gojek */
function labelCanvas(text, o = {}) {
  const w = o.w || 512, h = o.h || 128, [c, g] = mkCanvas(w, h);
  const font = s => `${o.italic ? 'italic ' : ''}900 ${s}px "Arial Black", Arial, sans-serif`;
  let size = h * (o.swoosh ? 0.62 : 0.78); g.font = font(size);
  while (g.measureText(text).width > w * 0.9 && size > 12) { size -= 4; g.font = font(size); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const cy = o.swoosh ? h * 0.42 : h / 2;
  if (o.stroke) { g.lineWidth = size * 0.16; g.lineJoin = 'round'; g.strokeStyle = o.stroke; g.strokeText(text, w / 2, cy); }
  g.fillStyle = o.color || '#fff'; g.fillText(text, w / 2, cy);
  if (o.swoosh) { g.strokeStyle = o.color || '#fff'; g.lineCap = 'round'; g.lineWidth = h * 0.07; g.beginPath(); g.moveTo(w * 0.1, h * 0.9); g.quadraticCurveTo(w * 0.5, h * 0.72, w * 0.9, h * 0.86); g.stroke(); }
  return c;
}

/* ---------------- Sistem rintangan ---------------- */
export function createObstacles(o = {}) {
  const laneX = o.laneX || [-2.35, 0, 2.35], zFar = o.zFar ?? -36, zRemove = o.zRemove ?? 6;
  const laneW = Math.abs(laneX[1] - laneX[0]);
  const weights = { ...Object.fromEntries(Object.entries(OBSTACLE_META).map(([k, v]) => [k, v.weight])), ...(o.weights || {}) };
  const group = new THREE.Group(); group.name = 'obstacles';
  const disposables = [];
  const keep = x => (disposables.push(x), x);
  const propMat = keep(makePropMaterial());
  const textures = {};
  const texMat = (key, canvasFn) => {
    if (!textures[key]) { const t = keep(tex(canvasFn())); textures[key] = keep(new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); }
    return textures[key];
  };
  const hazardMat = () => texMat('hazard', () => stripeCanvas(512, 128, css(GOLD), css(NAVY), 44));
  const candyMat = () => texMat('candy', () => stripeCanvas(512, 112, css(CREAM), css(RED), 46));
  const beam = (w, h, d, y, mat) => {
    const geo = keep(new THREE.BoxGeometry(w, h, d)), m = new THREE.Mesh(geo, mat); m.position.set(0, y, 0); return m;
  };
  const beaconGeo = keep(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  const beaconMat = keep(new THREE.MeshBasicMaterial({ color: 0xFF8A1F, toneMapped: false }));

  const finish = (parts, extra = [], boxes = [], depth = 0.6) => {
    const geo = keep(bake(parts)), obj = new THREE.Group();
    obj.add(new THREE.Mesh(geo, propMat)); extra.forEach(m => obj.add(m));
    return { obj, boxes, depth };
  };

  /* ---- helper kendaraan: roda berputar, decal teks, tabung miring ---- */
  const WHEEL = { car: { r: 0.34, w: 0.24 }, moto: { r: 0.36, w: 0.16 }, bike: { r: 0.42, w: 0.05, bike: true }, baj: { r: 0.3, w: 0.2 }, pick: { r: 0.38, w: 0.26 }, truck: { r: 0.45, w: 0.3 } };
  const wheelGeos = {}, planeGeos = {};
  const X90 = [0, 0, Math.PI / 2];
  const wheelGeo = kind => {
    if (wheelGeos[kind]) return wheelGeos[kind];
    const C = WHEEL[kind], P = [], R = C.r;
    if (C.bike) {
      P.push(part(new THREE.TorusGeometry(R, 0.035, 6, 20), BLACK, { r: [0, Math.PI / 2, 0], flat: true }));
      for (let i = 0; i < 4; i++) P.push(part(new THREE.BoxGeometry(0.02, R * 1.9, 0.02), 0xB8BEC9, { r: [i * Math.PI / 4, 0, 0], flat: true }));
      P.push(part(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 8), SILVER, { r: X90, flat: true }));
    } else {
      P.push(part(new THREE.CylinderGeometry(R, R, C.w, 18), BLACK, { r: X90, flat: true }));
      P.push(part(new THREE.CylinderGeometry(R * 0.62, R * 0.62, C.w + 0.02, 14), SILVER, { r: X90, flat: true }));
      for (let i = 0; i < 3; i++) P.push(part(new THREE.BoxGeometry(C.w + 0.04, R * 1.15, 0.06), 0x6B7280, { r: [i * Math.PI / 3, 0, 0], flat: true }));
    }
    return (wheelGeos[kind] = keep(bake(P)));
  };
  const mkWheel = (kind, x, y, z) => {
    const m = new THREE.Mesh(wheelGeo(kind), propMat); m.name = 'wheel'; m.userData.r = WHEEL[kind].r; m.position.set(x, y, z); return m;
  };
  const rbox = (w, h, d, color, p, r = [0, 0, 0]) => part(new THREE.BoxGeometry(w, h, d), color, { p, r, flat: true });
  const sph = (r, color, p) => part(new THREE.SphereGeometry(r, 14, 10), color, { p });
  const labelMat = (key, text, o) => {
    if (!textures[key]) {
      const t = keep(tex(labelCanvas(text, o)));
      textures[key] = keep(new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    }
    return textures[key];
  };
  const decal = (key, text, o, w, h, p, ry = 0) => {                    // ry: 0 = menghadap +z, π/2 = +x, -π/2 = -x, π = -z
    const gk = w + 'x' + h, geo = planeGeos[gk] || (planeGeos[gk] = keep(new THREE.PlaneGeometry(w, h)));
    const m = new THREE.Mesh(geo, labelMat(key, text, o)); m.position.set(p[0], p[1], p[2]); m.rotation.y = ry; return m;
  };
  const sides = (key, text, o, w, h, x, y, z) => [decal(key, text, o, w, h, [x, y, z], Math.PI / 2), decal(key, text, o, w, h, [-x, y, z], -Math.PI / 2)];

  /* Sepeda motor + pengendara berjaket (Maxim kuning / Gojek hijau) */
  const motor = c => {
    const P = [], ex = [], BODY2 = 0x3A4152, PANTS = 0x2F3442;
    P.push(box(0.34, 0.14, 1.0, DARK, { p: [0, 0.42, -0.05], ol: 0.03 }));                 // pijakan kaki
    P.push(box(0.36, 0.42, 0.85, DARK, { p: [0, 0.68, 0.55], ol: 0.035 }));                // bodi belakang
    P.push(box(0.3, 0.1, 0.62, BLACK, { p: [0, 0.94, 0.5], ol: 0.025 }));                  // jok
    P.push(box(0.32, 0.62, 0.34, BODY2, { p: [0, 0.78, -0.7], ol: 0.035 }));               // fairing depan
    for (const s of [-1, 1]) {
      P.push(box(0.04, 0.2, 0.5, c.accent, { p: [s * 0.19, 0.7, 0.55] }));                 // aksen warna
      P.push(box(0.1, 0.12, 0.5, SILVER, { p: [s * 0.2, 0.34, 0.55] }));                   // knalpot
      P.push(box(0.11, 0.08, 0.08, BLACK, { p: [s * 0.4, 1.22, -0.68] }));                 // grip stang
      P.push(box(0.07, 0.14, 0.04, BLACK, { p: [s * 0.32, 1.35, -0.68] }));                // spion
      P.push(box(0.12, 0.12, 0.6, c.jacket, { p: [s * 0.3, 1.32, -0.3], ol: 0.025 }));     // lengan
      P.push(box(0.15, 0.15, 0.6, PANTS, { p: [s * 0.22, 1.02, 0.05], ol: 0.025 }));       // paha
      P.push(box(0.14, 0.5, 0.16, PANTS, { p: [s * 0.22, 0.7, -0.3], ol: 0.025 }));        // betis
      P.push(box(0.16, 0.1, 0.3, CREAM, { p: [s * 0.22, 0.43, -0.33], ol: 0.02 }));        // sepatu
      P.push(sph(0.07, c.logo, [s * 0.23, 1.9, 0.08]));                                    // logo helm
    }
    P.push(box(0.78, 0.06, 0.07, SILVER, { p: [0, 1.22, -0.68] }));                        // stang
    P.push(box(0.2, 0.14, 0.05, CREAM, { p: [0, 0.98, -0.88] }));                          // lampu depan
    P.push(box(0.22, 0.08, 0.05, RED, { p: [0, 0.8, 0.99] }));                             // lampu belakang
    P.push(box(0.46, 0.2, 0.34, PANTS, { p: [0, 0.99, 0.42] }));                           // pinggul
    P.push(box(0.5, 0.62, 0.3, c.jacket, { p: [0, 1.3, 0.2], ol: 0.035 }));                // jaket
    P.push(sph(0.25, c.helmet, [0, 1.88, 0.1]));                                           // helm
    P.push(box(0.34, 0.14, 0.08, 0x1B2A41, { p: [0, 1.86, -0.14] }));                      // visor
    ex.push(mkWheel('moto', 0, 0.36, -0.88), mkWheel('moto', 0, 0.36, 0.88));
    ex.push(decal(c.key, c.text, c.label, 0.42, 0.14, [0, 1.32, 0.356], 0));
    ex.push(decal(c.key, c.text, c.label, 0.42, 0.14, [0, 1.32, 0.044], Math.PI));               // tulisan di dada jaket (terlihat dari depan)               // tulisan di punggung jaket
    return finish(P, ex, hb(0.5, 1.25), 2.4);
  };

  const BUILD = {
    lowBarrier() {
      const P = [], lx = 0.82;
      for (const s of [-1, 1]) {
        P.push(box(0.36, 0.5, 0.52, BLUE, { p: [s * lx, 0.25, 0], ol: 0.035 }));
        P.push(box(0.28, 0.38, 0.44, BLUE2, { p: [s * lx, 0.69, 0], ol: 0.035 }));
        P.push(box(0.4, 0.1, 0.56, GOLD, { p: [s * lx, 0.05, 0], ol: 0.03 }));
        P.push(box(0.3, 0.2, 0.06, GOLD, { p: [s * lx, 0.22, 0.29], ol: 0.025 }));
        P.push(ball(0.045, SILVER, { p: [s * lx, 0.22, 0.335], ol: 0.015 }, 0));
      }
      P.push(box(1.46, 0.05, 0.5, 0xF59E0B, { p: [0, 0.1, 0], ol: 0.025 }));
      P.push(box(1.5, 0.58, 0.48, 0, { p: [0, 0.4, 0], ol: 0.035, hullOnly: true }));
      return finish(P, [beam(1.46, 0.58, 0.46, 0.4, hazardMat())], [{ min: [-1.0, 0, -0.28], max: [1.0, 0.85, 0.28] }], 0.6);
    },
    highBarrier() {
      const P = [], beacons = [];
      for (const s of [-1, 1]) {
        P.push(box(0.36, 2.5, 0.44, BLUE, { p: [s * 0.9, 1.4, 0], ol: 0.04 }));
        P.push(box(0.66, 0.3, 0.62, BLUE2, { p: [s * 0.9, 0.15, 0], ol: 0.04 }));
        P.push(box(0.46, 0.2, 0.07, GOLD, { p: [s * 0.9, 0.14, 0.34], ol: 0.025 }));
        P.push(box(0.13, 0.8, 0.05, GOLD, { p: [s * 0.9, 1.85, 0.24], ol: 0.02 }));
        P.push(box(0.12, 0.4, 0.05, BLUE3, { p: [s * 0.9, 0.95, 0.24] }));
        P.push(cyl(0.15, 0.18, 0.1, NAVY, { p: [s * 0.9, 2.7, 0] }, 12));
        const b = new THREE.Mesh(beaconGeo, beaconMat); b.position.set(s * 0.9, 2.74, 0); beacons.push(b);       // lampu suar
      }
      P.push(box(1.52, 0.57, 0.5, 0, { p: [0, 1.83, 0], ol: 0.03, hullOnly: true }));
      return finish(P, [beam(1.5, 0.55, 0.48, 1.83, hazardMat()), ...beacons], [
        { min: [-0.95, 1.55, -0.3], max: [0.95, 2.1, 0.3] },
        { min: [-1.1, 0, -0.28], max: [-0.7, 2.8, 0.28] }, { min: [0.7, 0, -0.28], max: [1.1, 2.8, 0.28] }], 0.7);
    },
    standardBarrier() {
      const P = [];
      for (const s of [-1, 1]) {
        P.push(box(0.3, 1.3, 0.4, BLUE, { p: [s * 0.88, 0.75, 0], ol: 0.035 }));
        P.push(box(0.58, 0.28, 0.58, BLUE2, { p: [s * 0.88, 0.14, 0], ol: 0.035 }));
        P.push(box(0.4, 0.2, 0.07, GOLD, { p: [s * 0.88, 0.14, 0.32], ol: 0.025 }));
        P.push(box(0.36, 0.2, 0.46, GOLD, { p: [s * 0.88, 1.5, 0], ol: 0.03 }));                                 // tutup kuning
        P.push(box(0.26, 0.6, 0.05, CREAM, { p: [s * 0.88, 1.0, 0.22], ol: 0.02 }));                             // pelat krem
        P.push(ball(0.045, 0x4A5163, { p: [s * 0.88, 1.18, 0.26], ol: 0.015 }, 0));
        P.push(ball(0.045, 0x4A5163, { p: [s * 0.88, 0.82, 0.26], ol: 0.015 }, 0));
      }
      P.push(box(1.5, 0.33, 0.46, 0, { p: [0, 1.11, 0], ol: 0.03, hullOnly: true }));
      return finish(P, [beam(1.46, 0.32, 0.42, 1.11, candyMat())], [
        { min: [-0.95, 0.95, -0.26], max: [0.95, 1.27, 0.26] },
        { min: [-1.05, 0, -0.3], max: [-0.71, 1.6, 0.3] }, { min: [0.71, 0, -0.3], max: [1.05, 1.6, 0.3] }], 0.6);
    },
    barrel() {
      const P = [], H = 1.05, r = 0.45;
      P.push(cyl(r, r, H, 0, { p: [0, H / 2, 0], ol: 0.035, hullOnly: true }, 24));
      P.push(cyl(0.43, 0.43, 0.06, 0x6B7280, { p: [0, H - 0.03, 0] }, 24));                                       // tutup
      P.push(cyl(0.37, 0.37, 0.02, 0x3F4656, { p: [0, H + 0.005, 0] }, 24));
      P.push(part(new THREE.TorusGeometry(0.43, 0.04, 6, 24), 0x9AA3B2, { p: [0, H, 0], r: [Math.PI / 2, 0, 0], flat: true }));
      for (const y of [0.84, 0.3, 0.21]) P.push(part(new THREE.TorusGeometry(r + 0.005, 0.028, 6, 24), 0x3B4258, { p: [0, y, 0], r: [Math.PI / 2, 0, 0], flat: true }));   // cincin rusuk
      const sideGeo = keep(new THREE.CylinderGeometry(r, r, H, 24, 1, true)), side = new THREE.Mesh(sideGeo, texMat('barrel', barrelCanvas));
      side.position.y = H / 2;
      return finish(P, [side], [{ min: [-0.46, 0, -0.46], max: [0.46, H, 0.46] }], 0.9);
    },
    crate() {
      const geo = keep(new THREE.BoxGeometry(1.05, 1.0, 1.05)), m = new THREE.Mesh(geo, texMat('crate', crateCanvas)); m.position.y = 0.5;
      const obj = new THREE.Group(); obj.add(m);
      return { obj, boxes: [{ min: [-0.53, 0, -0.53], max: [0.53, 1.0, 0.53] }], depth: 1.05 };
    },
    cone() {
      const P = [];
      P.push(box(0.95, 0.12, 0.95, 0x2B2F3A, { p: [0, 0.06, 0], ol: 0.035 }));                                    // alas hitam tebal
      P.push(box(0.8, 0.03, 0.8, 0x3A3F4C, { p: [0, 0.13, 0] }));
      P.push(cyl(0.06, 0.38, 0.95, 0, { p: [0, 0.575, 0], ol: 0.03, hullOnly: true }, 20));
      P.push(part(new THREE.TorusGeometry(0.06, 0.02, 6, 14), 0x9A3A00, { p: [0, 1.05, 0], r: [Math.PI / 2, 0, 0], flat: true }));
      P.push(cyl(0.05, 0.05, 0.02, NAVY, { p: [0, 1.05, 0] }, 12));                                               // lubang kecil di puncak
      const bodyGeo = keep(new THREE.CylinderGeometry(0.07, 0.38, 0.95, 20, 1, true)), body = new THREE.Mesh(bodyGeo, texMat('cone', coneCanvas));
      body.position.y = 0.575;
      return finish(P, [body], [{ min: [-0.45, 0, -0.45], max: [0.45, 1.05, 0.45] }], 0.95);
    },
    angkotSerang() {
      const P = [], ex = [];
      P.push(box(1.5, 1.45, 3.1, BLUE, { p: [0, 1.12, 0], ol: 0.04 }));                    // bodi utama
      P.push(box(1.54, 0.3, 3.14, BLUE2, { p: [0, 0.55, 0] }));                            // rok bawah
      P.push(box(1.42, 0.1, 2.9, BLUE3, { p: [0, 1.9, 0.02], ol: 0.03 }));                 // atap
      P.push(box(1.2, 0.05, 1.7, SILVER, { p: [0, 1.98, 0.35] }));                         // rak atap
      P.push(box(0.95, 0.24, 0.4, GOLD, { p: [0, 2.12, -0.7], ol: 0.03 }));                // papan ANGKOT
      for (const s of [-1, 1]) {
        P.push(box(0.05, 0.55, 2.3, GLASS, { p: [s * 0.76, 1.55, 0.15] }));                // jendela samping
        P.push(box(0.02, 1.0, 0.02, NAVY, { p: [s * 0.76, 1.1, -0.2] }));                  // garis pintu
        P.push(box(0.04, 0.22, 2.4, GOLD, { p: [s * 0.76, 0.72, 0.1] }));                  // strip kuning
        P.push(box(0.28, 0.2, 0.05, CREAM, { p: [s * 0.5, 0.92, -1.57] }));                // lampu depan
        P.push(box(0.14, 0.34, 0.05, RED, { p: [s * 0.66, 1.0, 1.57] }));                  // lampu belakang
        P.push(box(0.1, 0.2, 0.1, NAVY, { p: [s * 0.84, 1.45, -1.25] }));                  // spion
      }
      P.push(box(1.28, 0.6, 0.05, GLASS, { p: [0, 1.5, -1.56] }));                         // kaca depan
      P.push(box(1.2, 0.5, 0.05, GLASS, { p: [0, 1.55, 1.56] }));                          // kaca belakang
      P.push(box(0.6, 0.18, 0.04, NAVY, { p: [0, 0.9, -1.56] }));                          // gril
      P.push(box(1.58, 0.22, 0.22, NAVY, { p: [0, 0.5, -1.62], ol: 0.03 }));               // bumper depan
      P.push(box(1.58, 0.22, 0.22, NAVY, { p: [0, 0.5, 1.62], ol: 0.03 }));                // bumper belakang
      P.push(box(0.42, 0.17, 0.04, GOLD, { p: [0, 0.72, 1.58] }));                         // pelat nomor
      ex.push(mkWheel('car', 0.68, 0.34, -1.0), mkWheel('car', -0.68, 0.34, -1.0), mkWheel('car', 0.68, 0.34, 1.0), mkWheel('car', -0.68, 0.34, 1.0));
      ex.push(...sides('serang', 'SERANG', { color: '#FFFFFF', stroke: '#0B3F9E', italic: true }, 1.1, 0.28, 0.762, 1.0, 0.1));
      ex.push(decal('angkot', 'ANGKOT', { color: '#101B35' }, 0.82, 0.2, [0, 2.12, -0.495], 0), decal('angkot', 'ANGKOT', { color: '#101B35' }, 0.82, 0.2, [0, 2.12, -0.905], Math.PI));
      return finish(P, ex, hb(0.8, 1.7), 3.3);
    },
    motorMaxim() {
      return motor({ key: 'maxim', text: 'maxim', label: { color: '#101B35', w: 384, h: 128 }, jacket: MAXIM, helmet: MAXIM, accent: MAXIM, logo: NAVY });
    },
    motorGojek() {
      return motor({ key: 'gojek', text: 'gojek', label: { color: '#FFFFFF', w: 384, h: 128 }, jacket: GOJEK, helmet: GOJEK, accent: GOJEK, logo: CREAM });
    },
    sepeda() {
      const P = [], ex = [];
      P.push(rbox(0.06, 0.6, 0.06, BLUE, [0, 0.72, 0.3], [-0.2, 0, 0]));                   // tabung jok
      P.push(rbox(0.06, 0.06, 0.8, BLUE, [0, 0.98, -0.12]));                               // tabung atas
      P.push(rbox(0.06, 0.06, 0.94, BLUE, [0, 0.715, -0.135], [0.6, 0, 0]));               // tabung bawah
      P.push(rbox(0.05, 0.05, 0.5, BLUE, [0, 0.44, 0.48]));                                // chainstay
      P.push(rbox(0.05, 0.05, 0.72, BLUE, [0, 0.71, 0.51], [0.94, 0, 0]));                 // seatstay
      P.push(rbox(0.05, 0.05, 0.61, BLUE3, [0, 0.71, -0.62], [-1.26, 0, 0]));              // garpu
      P.push(rbox(0.07, 0.2, 0.07, BLUE, [0, 1.05, -0.52]));                               // head tube
      P.push(box(0.5, 0.05, 0.05, BLACK, { p: [0, 1.2, -0.5] }));                          // stang
      P.push(box(0.05, 0.15, 0.05, BLACK, { p: [0, 1.12, -0.5] }));
      P.push(box(0.04, 0.15, 0.04, SILVER, { p: [0, 1.08, 0.32] }));
      P.push(box(0.16, 0.06, 0.28, BLACK, { p: [0, 1.17, 0.34], ol: 0.02 }));              // jok
      P.push(sph(0.1, SILVER, [0, 0.45, 0.25]));                                           // gir
      P.push(box(0.34, 0.3, 0.3, NAVY, { p: [0, 1.32, 0.34], ol: 0.025 }));                // pinggul
      P.push(box(0.42, 0.58, 0.26, CREAM, { p: [0, 1.68, 0.22], ol: 0.03 }));              // kemeja putih
      P.push(box(0.34, 0.5, 0.2, NAVY, { p: [0, 1.72, 0.4], ol: 0.03 }));                  // ransel
      P.push(box(0.36, 0.06, 0.22, GOLD, { p: [0, 1.5, 0.4] }));                           // aksen ransel
      P.push(sph(0.19, SKIN, [0, 2.15, 0.12]));                                            // kepala
      P.push(part(new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), BLACK, { p: [0, 2.19, 0.14] }));   // rambut
      for (const s of [-1, 1]) {
        P.push(rbox(0.1, 0.1, 0.94, CREAM, [s * 0.21, 1.53, -0.15], [-0.73, 0, 0]));       // lengan
        P.push(rbox(0.15, 0.15, 0.53, NAVY, [s * 0.14, 1.1, 0.12], [-0.6, 0, 0]));         // paha
        P.push(rbox(0.13, 0.13, 0.47, NAVY, [s * 0.14, 0.72, -0.03], [1.26, 0, 0]));       // betis
        P.push(box(0.14, 0.08, 0.26, CREAM, { p: [s * 0.14, 0.46, 0.05], ol: 0.02 }));      // sepatu
      }
      ex.push(mkWheel('bike', 0, 0.42, -0.72), mkWheel('bike', 0, 0.42, 0.72));
      return finish(P, ex, hb(0.45, 1.15), 2.4);
    },
    bakter() {
      const P = [], ex = [], DK = 0x1F2330;
      P.push(box(1.3, 0.9, 1.9, BLUE, { p: [0, 0.85, 0.2], ol: 0.04 }));                   // bodi
      P.push(box(0.95, 0.75, 0.55, BLUE, { p: [0, 0.8, -1.0], ol: 0.035 }));               // hidung
      P.push(box(0.5, 0.08, 0.7, BLUE3, { p: [0, 0.55, -1.1] }));                          // spakbor depan
      P.push(box(1.2, 0.43, 1.7, 0x2A2F3E, { p: [0, 1.52, 0.3] }));                        // kabin gelap
      P.push(box(1.38, 0.1, 2.0, DK, { p: [0, 1.78, 0.2], ol: 0.03 }));                    // atap kanvas hitam
      P.push(box(1.1, 0.43, 0.05, GLASS, { p: [0, 1.52, -0.7] }));                         // kaca depan
      P.push(box(1.3, 0.43, 0.06, DK, { p: [0, 1.52, 1.07] }));                            // panel belakang
      P.push(box(0.26, 0.2, 0.06, CREAM, { p: [0, 0.85, -1.29] }));                        // lampu depan
      P.push(box(0.34, 0.15, 0.04, CREAM, { p: [0, 0.58, 1.16] }));                        // pelat
      for (const s of [-1, 1]) {
        P.push(box(0.08, 0.43, 0.08, DK, { p: [s * 0.63, 1.52, -0.62] }));                 // tiang depan
        P.push(box(0.08, 0.43, 0.08, DK, { p: [s * 0.63, 1.52, 1.0] }));                   // tiang belakang
        P.push(box(0.28, 0.1, 0.8, BLUE3, { p: [s * 0.62, 0.55, 0.75] }));                 // spakbor belakang
        P.push(box(0.12, 0.2, 0.05, RED, { p: [s * 0.5, 0.8, 1.16] }));                    // lampu belakang
      }
      ex.push(mkWheel('baj', 0, 0.3, -1.05), mkWheel('baj', 0.62, 0.3, 0.75), mkWheel('baj', -0.62, 0.3, 0.75));
      ex.push(...sides('bakter', 'Bakter', { color: '#FFFFFF', italic: true, swoosh: true, w: 512, h: 160 }, 1.0, 0.31, 0.655, 0.85, 0.25));
      ex.push(decal('bakter', 'Bakter', { color: '#FFFFFF', italic: true, swoosh: true, w: 512, h: 160 }, 0.9, 0.28, [0, 1.0, 1.155], 0));
      return finish(P, ex, hb(0.72, 1.3), 2.6);
    },
    mobilPickup() {
      const P = [], ex = [], CAB = 0x1B1D22;
      P.push(box(1.5, 0.5, 3.8, 0x15171C, { p: [0, 0.6, 0], ol: 0.04 }));                  // sasis
      P.push(box(1.46, 0.95, 1.3, CAB, { p: [0, 1.3, -1.2], ol: 0.04 }));                  // kabin boxy
      P.push(box(1.3, 0.5, 0.05, GLASS, { p: [0, 1.4, -1.86] }));                          // kaca depan
      P.push(box(1.0, 0.22, 0.05, DARK, { p: [0, 0.95, -1.88] }));                         // gril
      P.push(box(0.12, 0.12, 0.04, SILVER, { p: [0, 0.95, -1.9] }));                       // logo
      P.push(box(1.56, 0.2, 0.2, SILVER, { p: [0, 0.5, -1.92], ol: 0.03 }));               // bumper perak depan
      P.push(box(1.56, 0.18, 0.14, SILVER, { p: [0, 0.5, 1.95], ol: 0.03 }));              // bumper belakang
      P.push(box(1.5, 0.1, 2.0, DARK, { p: [0, 0.9, 0.95] }));                             // lantai bak
      P.push(box(1.5, 0.5, 0.06, BLACK, { p: [0, 1.15, 1.93], ol: 0.03 }));                // pintu bak belakang
      P.push(box(1.5, 0.55, 0.06, BLACK, { p: [0, 1.18, -0.05], ol: 0.03 }));              // dinding depan bak
      P.push(box(1.4, 0.06, 0.06, BLACK, { p: [0, 2.1, -0.55] }));                         // palang rak kabin
      for (const s of [-1, 1]) {
        P.push(box(0.06, 0.5, 2.0, BLACK, { p: [s * 0.72, 1.15, 0.95], ol: 0.03 }));       // dinding bak
        P.push(box(0.05, 0.45, 0.9, GLASS, { p: [s * 0.745, 1.45, -1.15] }));              // jendela
        P.push(box(0.2, 0.2, 0.06, CREAM, { p: [s * 0.55, 0.95, -1.88] }));                // lampu depan
        P.push(box(0.1, 0.1, 0.05, 0xFF8A1F, { p: [s * 0.7, 0.7, -1.88] }));               // lampu sein
        P.push(box(0.12, 0.2, 0.05, RED, { p: [s * 0.68, 0.95, 1.98] }));                  // lampu belakang
        P.push(box(0.1, 0.22, 0.12, BLACK, { p: [s * 0.82, 1.45, -1.65] }));               // spion
        P.push(box(0.06, 0.32, 0.06, BLACK, { p: [s * 0.65, 1.94, -0.55] }));              // tiang rak
      }
      ex.push(mkWheel('pick', 0.72, 0.38, -1.2), mkWheel('pick', -0.72, 0.38, -1.2), mkWheel('pick', 0.72, 0.38, 1.1), mkWheel('pick', -0.72, 0.38, 1.1));
      return finish(P, ex, hb(0.82, 2.0), 4.0);
    },
    becak() {
      const P = [], ex = [], RB = 0xC62828, RB2 = 0x8E1B1B, SEAT = 0x2D5FA8, CANOPY = 0x3A2A2A;
      P.push(box(1.1, 0.1, 1.1, RB, { p: [0, 0.62, -0.7], ol: 0.03 }));                    // lantai kabin
      P.push(box(0.9, 0.2, 0.5, SEAT, { p: [0, 0.78, -0.75], ol: 0.025 }));                // jok
      P.push(box(0.9, 0.5, 0.1, SEAT, { p: [0, 1.05, -0.52], ol: 0.025 }));                // sandaran
      P.push(box(1.1, 0.35, 0.06, RB, { p: [0, 0.85, -1.28], ol: 0.025 }));                // pagar depan
      P.push(box(1.25, 0.1, 1.5, CANOPY, { p: [0, 1.95, -0.7], ol: 0.03 }));               // kap hitam
      P.push(box(1.1, 0.06, 0.45, CANOPY, { p: [0, 1.82, -1.4] }));                        // kap depan melengkung
      P.push(box(0.06, 0.06, 2.4, RB, { p: [0.5, 0.55, 0.0] }));                           // rangka kiri
      P.push(box(0.06, 0.06, 2.4, RB, { p: [-0.5, 0.55, 0.0] }));
      P.push(box(1.2, 0.05, 0.05, SILVER, { p: [0, 0.42, -0.7] }));                        // as roda depan
      for (const s of [-1, 1]) {
        P.push(box(0.05, 0.4, 1.1, RB, { p: [s * 0.55, 0.85, -0.72] }));                   // pagar samping
        P.push(box(0.06, 0.4, 0.8, 0x2FA84F, { p: [s * 0.62, 0.75, -0.75], ol: 0.02 }));   // spakbor lukis hijau
        P.push(box(0.065, 0.1, 0.8, BLUE, { p: [s * 0.62, 0.9, -0.75] }));                 // pita biru
        P.push(box(0.065, 0.08, 0.3, CREAM, { p: [s * 0.62, 0.65, -0.75] }));              // ornamen krem
        P.push(box(0.05, 0.9, 0.05, RB2, { p: [s * 0.58, 1.45, -1.35] }));                 // tiang kap depan
        P.push(box(0.05, 0.9, 0.05, RB2, { p: [s * 0.58, 1.45, -0.2] }));                  // tiang kap belakang
        P.push(rbox(0.15, 0.15, 0.39, 0x3E6FA3, [s * 0.12, 1.03, 0.5], [-0.69, 0, 0]));    // paha (jeans)
        P.push(rbox(0.13, 0.13, 0.47, 0x3E6FA3, [s * 0.12, 0.7, 0.475], [1.02, 0, 0]));    // betis
        P.push(box(0.14, 0.08, 0.26, 0x5A3A22, { p: [s * 0.12, 0.45, 0.6], ol: 0.02 }));   // sepatu
        P.push(rbox(0.1, 0.1, 0.72, 0xA8A55A, [s * 0.22, 1.5, 0.3], [-0.98, 0, 0]));       // lengan kaos
      }
      P.push(rbox(0.06, 0.06, 0.5, RB, [0, 1.0, 0.4]));                                    // rangka sepeda belakang
      P.push(rbox(0.06, 0.06, 0.61, RB, [0, 0.75, 0.375], [0.96, 0, 0]));
      P.push(rbox(0.06, 0.6, 0.06, RB, [0, 0.75, 0.65], [-0.2, 0, 0]));
      P.push(rbox(0.05, 0.05, 0.4, RB, [0, 0.44, 0.8]));
      P.push(rbox(0.05, 0.05, 0.72, RB, [0, 0.735, 0.825], [1.07, 0, 0]));
      P.push(box(0.55, 0.05, 0.05, BLACK, { p: [0, 1.2, 0.1] }));                          // stang
      P.push(box(0.05, 0.3, 0.05, RB, { p: [0, 1.05, 0.12] }));
      P.push(box(0.16, 0.06, 0.26, BLACK, { p: [0, 1.12, 0.68] }));                        // sadel
      P.push(box(0.42, 0.6, 0.26, 0xA8A55A, { p: [0, 1.65, 0.55], ol: 0.03 }));            // kaos pengayuh
      P.push(sph(0.19, SKIN, [0, 2.12, 0.45]));                                            // kepala
      P.push(part(new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), DARK, { p: [0, 2.16, 0.47] }));   // topi
      P.push(box(0.2, 0.04, 0.16, DARK, { p: [0, 2.12, 0.3] }));                           // lidah topi
      ex.push(mkWheel('bike', 0.6, 0.42, -0.7), mkWheel('bike', -0.6, 0.42, -0.7), mkWheel('bike', 0, 0.42, 1.0));
      return finish(P, ex, hb(0.72, 1.45), 2.8);
    },
    trukDump() {
      const P = [], ex = [], DYEL = 0xD6A800;
      P.push(box(1.5, 0.25, 4.4, DARK, { p: [0, 0.65, 0] }));                              // sasis
      P.push(box(1.7, 1.55, 1.4, YEL, { p: [0, 1.55, -1.6], ol: 0.04 }));                  // kabin lebar
      P.push(box(1.5, 0.6, 0.05, GLASS, { p: [0, 1.95, -2.32] }));                         // kaca depan
      P.push(box(1.0, 0.35, 0.05, DARK, { p: [0, 1.2, -2.32] }));                          // gril
      P.push(box(1.76, 0.3, 0.25, YEL, { p: [0, 0.7, -2.35], ol: 0.03 }));                 // bumper kuning
      P.push(box(1.7, 0.15, 2.9, DYEL, { p: [0, 1.0, 0.9] }));                             // lantai bak
      P.push(box(1.7, 1.3, 0.1, YEL, { p: [0, 1.7, -0.55], ol: 0.03 }));                   // dinding depan bak
      P.push(box(1.7, 1.1, 0.08, YEL, { p: [0, 1.6, 2.35], ol: 0.03 }));                   // pintu bak belakang
      P.push(box(1.54, 0.1, 2.8, 0x7A6542, { p: [0, 2.1, 0.9] }));                         // muatan tanah
      P.push(box(1.7, 0.2, 0.1, DARK, { p: [0, 0.75, 2.35] }));                            // bumper belakang
      for (const s of [-1, 1]) {
        P.push(box(0.08, 1.2, 2.9, YEL, { p: [s * 0.81, 1.65, 0.9], ol: 0.03 }));          // dinding bak
        for (const z of [-0.1, 0.5, 1.1, 1.7]) P.push(box(0.1, 1.15, 0.06, DYEL, { p: [s * 0.83, 1.65, z] }));   // rusuk bak
        P.push(box(0.05, 0.6, 0.9, GLASS, { p: [s * 0.86, 1.95, -1.75] }));                // jendela
        P.push(box(0.3, 0.25, 0.06, CREAM, { p: [s * 0.6, 1.2, -2.32] }));                 // lampu depan
        P.push(box(0.1, 0.1, 0.06, 0xFF8A1F, { p: [s * 0.78, 0.7, -2.48] }));              // lampu sein
        P.push(box(0.1, 0.35, 0.1, BLACK, { p: [s * 0.95, 2.1, -2.1] }));                  // spion
        P.push(box(0.15, 0.2, 0.05, RED, { p: [s * 0.65, 1.0, 2.4] }));                    // lampu belakang
      }
      ex.push(mkWheel('truck', 0.78, 0.45, -1.6), mkWheel('truck', -0.78, 0.45, -1.6));
      for (const z of [1.1, 1.75]) ex.push(mkWheel('truck', 0.78, 0.45, z), mkWheel('truck', -0.78, 0.45, z));   // roda ganda belakang
      return finish(P, ex, hb(0.95, 2.4), 4.7);
    },
    mobilSport() {                                                      // hypercar merah, aksen hitam, spoiler besar
      const P = [], ex = [];
      P.push(box(1.6, 0.34, 3.4, CAR_RED, { p: [0, 0.47, 0], ol: 0.04 }));                 // bodi sangat rendah
      P.push(box(1.4, 0.16, 1.0, CAR_RED, { p: [0, 0.52, -1.25], ol: 0.03 }));             // hidung
      P.push(box(1.1, 0.3, 1.4, BLACK, { p: [0, 0.8, 0.35], ol: 0.035 }));                 // kanopi hitam
      P.push(box(1.0, 0.04, 0.8, CAR_RED, { p: [0, 0.96, 0.35] }));                        // atap merah
      P.push(box(1.0, 0.2, 0.05, 0x2A3A52, { p: [0, 0.82, -0.36] }));                      // kaca depan
      P.push(box(0.5, 0.04, 0.6, BLACK, { p: [0, 0.7, -0.8] }));                           // ventilasi kap
      P.push(box(1.7, 0.06, 0.3, BLACK, { p: [0, 0.3, -1.75] }));                          // splitter
      P.push(box(1.5, 0.12, 0.14, BLACK, { p: [0, 0.38, 1.72] }));                         // diffuser
      P.push(box(1.7, 0.07, 0.45, BLACK, { p: [0, 1.15, 1.6], ol: 0.025 }));               // sayap belakang besar
      for (const s of [-1, 1]) {
        P.push(box(0.06, 0.16, 0.7, BLACK, { p: [s * 0.8, 0.5, 0.3] }));                   // intake samping
        P.push(box(0.06, 0.3, 0.5, BLACK, { p: [s * 0.85, 1.08, 1.6] }));                  // endplate sayap
        P.push(box(0.08, 0.35, 0.12, BLACK, { p: [s * 0.4, 0.95, 1.5] }));                 // tiang sayap
        P.push(box(0.4, 0.07, 0.05, CREAM, { p: [s * 0.5, 0.58, -1.72] }));                // lampu depan
        P.push(box(0.4, 0.07, 0.05, 0xFF5A4A, { p: [s * 0.5, 0.6, 1.72] }));               // lampu belakang
        P.push(box(0.12, 0.07, 0.1, CAR_RED, { p: [s * 0.82, 0.78, -0.3] }));              // spion
      }
      ex.push(mkWheel('car', 0.74, 0.36, -1.1), mkWheel('car', -0.74, 0.36, -1.1), mkWheel('car', 0.74, 0.36, 1.1), mkWheel('car', -0.74, 0.36, 1.1));
      return finish(P, ex, hb(0.85, 1.78), 3.5);
    }
  };

  /* Skala per kendaraan (diperbesar agar tegas; lebar jalur = 2.35, jadi setengah lebar maks ≈ 1.1) */
  const SCALE = { angkotSerang: 1.25, motorMaxim: 1.35, motorGojek: 1.35, sepeda: 1.4, bakter: 1.35, mobilSport: 1.2, mobilPickup: 1.2, becak: 1.35, trukDump: 1.15 };
  const protos = {}, pools = {}, active = [];
  /** Semua kendaraan dirakit menghadap -z, lalu dibungkus: diputar 180° (menghadap kamera/pemain) + diskala. Hit-box ikut diskala. */
  const proto = type => {
    if (protos[type]) return protos[type];
    const b = BUILD[type]();
    if (!OBSTACLE_META[type].vehicle) return (protos[type] = b);
    const k = SCALE[type] || 1, wrap = new THREE.Group(), inner = b.obj;
    inner.rotation.y = Math.PI; inner.scale.setScalar(k);
    inner.traverse(c => { if (c.name === 'wheel') c.userData.r *= k; });
    wrap.add(inner);
    const boxes = b.boxes.map(bx => ({ min: [bx.min[0] * k, 0, bx.min[2] * k], max: [bx.max[0] * k, bx.max[1] * k, bx.max[2] * k] }));
    return (protos[type] = { obj: wrap, boxes, depth: b.depth * k });
  };
  const acquire = type => (pools[type] || (pools[type] = [])).pop() || proto(type).obj.clone();
  const pBox = new THREE.Box3(), wBox = new THREE.Box3();
  let t = 0;

  const tierOf = v => (v <= 0 ? 'static' : v < 5 ? 'slow' : v < 9 ? 'medium' : 'fast');
  /** Laju jalan kendaraan untuk kategori: 'static' | 'slow' | 'medium' | 'fast' (nilai tengah rentang SPEED_TIERS) */
  const relOf = (type, move) => {
    if (!OBSTACLE_META[type].vehicle) return 0;
    const r = SPEED_TIERS[move];
    return r ? (r[0] + r[1]) / 2 : 0;
  };
  const depthOf = type => proto(type).depth;

  /** Apakah rintangan baru di lajur ini (z0, laju dunia+rel) tidak akan menumpuk/menyalip rintangan aktif di lajur yang sama? */
  function canPlace(lane, rel, depth, z0, speed, margin = 1.0) {
    const rNew = speed + rel;
    for (const e of active) {
      if (e.lane !== lane || e.hit) continue;
      const rOld = speed + e.rel, oldNear = e.z > z0;
      const [nz, nd, nr, fz, fd, fr] = oldNear ? [e.z, e.depth, rOld, z0, depth, rNew] : [z0, depth, rNew, e.z, e.depth, rOld];
      const gap = nz - fz - (nd + fd) / 2 - margin;
      if (gap < 0) return false;
      const closing = fr - nr;
      if (closing > 0 && gap / closing < (zRemove + nd / 2 - nz) / nr) return false;
    }
    return true;
  }
  const isLaneClear = (lane, zMin, zMax) => !active.some(e => e.lane === lane && e.z + e.depth / 2 > zMin && e.z - e.depth / 2 < zMax);

  /** opt: { z, v (laju jalan unit/detik, ≥0) | move ('static'|'slow'|'medium'|'fast') }. Kendaraan diam dilarang di jalur tengah (lane 1). */
  function spawn(type, lane, opt = {}) {
    const meta = OBSTACLE_META[type];
    let v = 0;
    if (meta.vehicle) {
      v = opt.v ?? relOf(type, opt.move || 'static');
      if (lane === 1 && v <= 0) v = relOf(type, meta.tiers[0]);         // aturan jalur tengah: kendaraan harus berjalan
    }
    const p = proto(type), obj = acquire(type), x = laneX[lane], z = opt.z ?? zFar, wheels = [];
    obj.traverse(c => { if (c.name === 'wheel') wheels.push(c); });
    obj.visible = true; obj.position.set(x, 0, z); group.add(obj);
    const e = { type, lane, obj, move: tierOf(v), rel: v, v, wheels, boxes: p.boxes, depth: p.depth, x, z, hit: false, t: 0, near: false, passed: false };
    active.push(e);
    return e;
  }
  function spawnRandom(lane = null, opt = {}) {
    const keys = Object.keys(weights).filter(k => weights[k] > 0);
    let r = keys.reduce((a, k) => a + weights[k], 0) * Math.random(), type = keys[0];
    for (const k of keys) { r -= weights[k]; if (r <= 0) { type = k; break; } }
    return spawn(type, lane ?? Math.floor(Math.random() * laneX.length), opt);
  }
  const info = e => ({ type: e.type, lane: e.lane, requires: OBSTACLE_META[e.type].requires, mode: OBSTACLE_META[e.type].mode || null, move: e.move, speed: e.v, x: e.x, z: e.z });
  function release(i) {
    const e = active[i]; e.obj.visible = false; group.remove(e.obj);
    (pools[e.type] || (pools[e.type] = [])).push(e.obj); active.splice(i, 1);
  }

  function update(dt, speed = 10.8, player = {}) {
    t += dt;
    const pz = player.z ?? PLAYER_Z;
    playerBox(player, pBox, { laneX });
    const px = (pBox.min.x + pBox.max.x) / 2;
    beaconMat.color.setRGB(1, 0.3 + 0.3 * (0.5 + 0.5 * Math.sin(t * 7)), 0.04 + 0.08 * (0.5 + 0.5 * Math.sin(t * 7)));   // lampu suar berdenyut
    for (let i = active.length - 1; i >= 0; i--) {
      const e = active[i]; e.z += (speed + e.rel) * dt; e.obj.position.z = e.z;
      if (e.v > 0 && !e.hit) for (const w of e.wheels) w.rotation.x -= (e.v / w.userData.r) * dt;   // roda berputar saat kendaraan melaju
      if (e.hit) {                                                  // kena: collider mati, berkedip lalu hilang
        e.t += dt; e.obj.visible = ((e.t * 18) | 0) % 2 === 0;
        if (e.t > 0.5) release(i);
        continue;
      }
      if (Math.abs(e.z - pz) < 1.8 + e.depth / 2 && Math.abs(px - e.x) < laneW * 0.55) e.near = true;
      for (const b of e.boxes) {
        wBox.min.set(e.x + b.min[0], b.min[1], e.z + b.min[2]); wBox.max.set(e.x + b.max[0], b.max[1], e.z + b.max[2]);
        if (pBox.intersectsBox(wBox)) { e.hit = true; e.t = 0; if (o.onHit) o.onHit(info(e)); break; }
      }
      if (!e.hit && !e.passed && e.z - e.depth / 2 > pz + 0.45) {  // lewat tanpa tabrakan di jalur pemain
        e.passed = true; if (e.near && o.onAvoid) o.onAvoid(info(e));
      }
      if (e.z - e.depth / 2 > zRemove) release(i);
    }
  }
  function reset() { for (let i = active.length - 1; i >= 0; i--) release(i); }
  function dispose() { reset(); disposeAll(disposables); group.removeFromParent(); }
  return { group, spawn, spawnRandom, update, reset, dispose, count: () => active.length, meta: OBSTACLE_META, zFar, canPlace, isLaneClear, relOf, depthOf };
}

/* =====================================================================
 * Pengatur gelombang rintangan + kurva kesulitan (anti-mustahil)
 *   const waves = createWaveDirector(obst);
 *   waves.tick(dt);                          // tiap frame
 *   waves.spawnWave(difficulty 0..1, speed); // tiap kali ingin memunculkan rintangan
 *   waves.reset();
 * Tiap calon gelombang disimulasikan dulu (waktu tiba tiap rintangan di jalur pemain). Gelombang hanya dimunculkan bila
 * di setiap saat minimal 1 jalur bebas DAN jalur bebas itu masih terjangkau (pindah 1 jalur butuh waktu reaksi).
 * Waktu reaksi mengecil bersama kesulitan (konstanta di PAD_IN / SWITCH_T).
 * ===================================================================== */
export function createWaveDirector(obst, o = {}) {
  const LANES = o.lanes ?? 3, pz = o.playerZ ?? PLAYER_Z, zFar = obst.zFar;
  const lerp = (a, b, k) => a + (b - a) * k, clamp01 = k => Math.max(0, Math.min(1, k));
  const PAD_IN = d => lerp(0.55, 0.38, d), PAD_OUT = 0.08, SWITCH_T = d => lerp(0.45, 0.32, d), STEP = 0.05;
  let clk = 0; const plan = [];                                        // plan: {lane,t0,t1} waktu rintangan menempati zona pemain

  const wpick = items => {
    const sum = items.reduce((a, it) => a + it[1], 0); let r = Math.random() * sum;
    for (const it of items) { r -= it[1]; if (r <= 0) return it[0]; }
    return items[items.length - 1][0];
  };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const CLASSIC = ['lowBarrier', 'highBarrier', 'standardBarrier', 'barrel', 'crate', 'cone'];
  const pickType = d => {
    const cw = lerp(0.3, 0.12, d), items = CLASSIC.map(k => [k, cw]);
    items.push(['sepeda', 1], ['bakter', 1], ['angkotSerang', 1.2], ['mobilPickup', 1.2], ['becak', 0.9]);
    if (d >= 0.12) items.push(['motorMaxim', 1], ['motorGojek', 1]);
    if (d >= 0.2) items.push(['trukDump', 0.6 + 0.6 * d]);
    if (d >= 0.3) items.push(['mobilSport', 0.8 + 0.4 * d]);
    return wpick(items);
  };
  /** Laju jalan kendaraan: porsi bergerak 50%→90% seiring kesulitan; jalur tengah SELALU bergerak; 'fast' baru muncul setelah d≥0.12 */
  const pickV = (type, lane, d) => {
    const m = OBSTACLE_META[type];
    if (!m.vehicle) return 0;
    if (lane !== 1 && Math.random() >= clamp01(0.5 + 0.4 * d)) return 0;
    const w = { slow: lerp(1, 0.35, d), medium: lerp(0.6, 1, d), fast: d < 0.12 ? 0 : lerp(0.15, 0.9, d) };
    let items = m.tiers.map(t => [t, w[t]]).filter(it => it[1] > 0);
    if (!items.length) items = [[m.tiers[0], 1]];
    const [a, b] = SPEED_TIERS[wpick(items)];
    return a + Math.random() * (b - a);
  };
  const pickPattern = d => wpick([['single', 1], ['double', 0.15 + 0.55 * d], ['stagger', d > 0.25 ? 0.15 + 0.5 * d : 0], ['chain', d > 0.45 ? 0.6 * d : 0]]);

  function candidate(d, speed) {
    const pat = pickPattern(d), order = shuffle([0, 1, 2].slice(0, LANES)), gap = lerp(1.15, 0.62, d) * (0.9 + Math.random() * 0.3);
    const mem = [], add = (lane, sec) => {
      const type = pickType(d), v = pickV(type, lane, d);
      mem.push({ type, lane, v, extra: speed * sec + v });              // + v: kendaraan cepat muncul lebih jauh agar sempat terlihat
    };
    if (pat === 'single') add(order[0], 0);
    else if (pat === 'double') { add(order[0], 0); add(order[1], 0); }
    else if (pat === 'stagger') { add(order[0], 0); add(order[1], gap); }
    else order.forEach((ln, k) => add(ln, k * gap));                   // chain: 3 jalur berurutan, tiap jalur berbeda
    return mem;
  }

  /** Simulasi waktu: selalu ada jalur bebas & terjangkau? */
  function feasible(iv, d) {
    const pin = PAD_IN(d), sw = SWITCH_T(d);
    let tEnd = clk; for (const x of iv) tEnd = Math.max(tEnd, x.t1 + PAD_OUT);
    let R = null, acc = 0;
    for (let T = clk; T <= tEnd; T += STEP) {
      const free = [];
      for (let l = 0; l < LANES; l++) if (!iv.some(x => x.lane === l && T >= x.t0 - pin && T <= x.t1 + PAD_OUT)) free.push(l);
      if (!free.length) return false;
      if (!R) R = new Set(free);
      else {
        acc += STEP;
        if (acc >= sw) { acc -= sw; for (const l of [...R]) { R.add(l - 1); R.add(l + 1); } }
        R = new Set([...R].filter(l => free.includes(l)));
        if (!R.size) return false;
      }
    }
    return true;
  }

  function evaluate(mem, d, speed) {
    const iv = [];
    for (const m of mem) {
      const depth = obst.depthOf(m.type), z0 = zFar - m.extra, rate = speed + m.v, veh = OBSTACLE_META[m.type].vehicle;
      if (!obst.canPlace(m.lane, m.v, depth, z0, speed, veh ? 2.5 : 1.0)) return null;   // jarak aman antar-kendaraan sejalur (tak menumpuk/menyalip)
      iv.push({ lane: m.lane, t0: clk + (pz - 0.5 - (z0 + depth / 2)) / rate, t1: clk + (pz + 0.5 + depth / 2 - z0) / rate });
    }
    return feasible([...plan, ...iv], d) ? iv : null;
  }

  function spawnWave(difficulty = 0, speed = 10.8) {
    const d = clamp01(difficulty);
    for (let n = 0; n < 12; n++) {
      const mem = candidate(d, speed), iv = evaluate(mem, d, speed);
      if (!iv) continue;
      mem.forEach(m => obst.spawn(m.type, m.lane, { z: zFar - m.extra, v: m.v }));
      plan.push(...iv);
      return mem.length;
    }
    return 0;                                                          // tak ada susunan adil → lewati (lebih baik kosong daripada mustahil)
  }
  function tick(dt) { clk += dt; for (let i = plan.length - 1; i >= 0; i--) if (plan[i].t1 + 0.5 < clk) plan.splice(i, 1); }
  function reset() { clk = 0; plan.length = 0; }
  return { spawnWave, tick, reset };
}
