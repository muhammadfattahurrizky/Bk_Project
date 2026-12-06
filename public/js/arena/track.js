/**
 * public/js/arena/track.js
 * Lintasan 3 jalur bergaya komik/arcade (acuan: landing-bg-city).
 *
 * API:
 *   const track = createTrack(options);
 *   scene.add(track.group);
 *   track.update(dt, speed);      // dt detik, speed unit dunia/detik (objek game: 10.8)
 *   track.getLaneX(laneIndex);    // default 0,1,2 (kiri→kanan); {centered:true} → -1,0,1
 *   track.laneXs / track.metrics  // [-w,0,w] dan ukuran dunia (dipakai buildings.js)
 *   track.dispose();
 *
 * Arah dunia: kamera di +Z melihat ke -Z. Marka & curb bergerak ke +Z (mendekati kamera).
 */
import * as THREE from 'three';

export const PALETTE = Object.freeze({
  navy: 0x101B35, blue: 0x1677FF, gold: 0xFFD52A, cream: 0xFFF8E8,
  red: 0xE8372C, coral: 0xFF6B4A, sky: 0x4CC9F0, purple: 0x6B4BD6
});

/** Periode pola tekstur sepanjang Z (unit dunia). Marka putus-putus = 1 periode. */
export const TRACK_PERIOD = 4.2;

export function deriveMetrics(o = {}) {
  const m = {
    laneCount: 3, laneWidth: 2.35, roadHalf: 4.2, roadY: -0.12,
    curbWidth: 0.45, curbHeight: 0.16, sidewalkWidth: 3.2,
    nearZ: 14, farZ: -80, ...o
  };
  m.curbOuter = m.roadHalf + m.curbWidth;
  m.sidewalkOuter = m.curbOuter + m.sidewalkWidth;
  m.length = m.nearZ - m.farZ;
  m.centerZ = (m.nearZ + m.farZ) / 2;
  return m;
}

const hex = n => '#' + n.toString(16).padStart(6, '0');
const NAVY = hex(PALETTE.navy), CREAM = hex(PALETTE.cream), GOLD = hex(PALETTE.gold);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

/* ---------- Tekstur aspal: grain + halftone + marka (tileable di sumbu Y) ---------- */
function createRoadTexture(m, aniso) {
  const W = 512, H = 256, ppu = W / (m.roadHalf * 2);
  const X = x => (x + m.roadHalf) * ppu;
  const [c, g] = makeCanvas(W, H);
  const rnd = mulberry32(11);

  g.fillStyle = '#6D6F7C'; g.fillRect(0, 0, W, H);

  // jejak ban samar di tiap jalur (garis vertikal → tetap seamless)
  for (let i = 0; i < m.laneCount; i++) {
    const cx = X((i - (m.laneCount - 1) / 2) * m.laneWidth);
    g.fillStyle = 'rgba(16,27,53,.10)';
    for (const dx of [-0.42, 0.42]) g.fillRect(cx + dx * ppu - 7, 0, 14, H);
  }
  // bayangan tepi jalan
  for (const [x0, x1] of [[0, W * 0.12], [W, W * 0.88]]) {
    const gr = g.createLinearGradient(x0, 0, x1, 0);
    gr.addColorStop(0, 'rgba(16,27,53,.24)'); gr.addColorStop(1, 'rgba(16,27,53,0)');
    g.fillStyle = gr; g.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), H);
  }
  // halftone halus (grid 8px membagi 512 & 256 → tileable)
  g.fillStyle = 'rgba(16,27,53,.22)';
  for (let y = 0, r = 0; y < H; y += 8, r++)
    for (let x = (r % 2) * 4; x < W; x += 8) { g.beginPath(); g.arc(x + 2, y + 2, 1.25, 0, 6.2832); g.fill(); }
  // grain
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,248,232,.12)' : 'rgba(16,27,53,.18)';
    g.fillRect((rnd() * W) | 0, (rnd() * H) | 0, 1 + ((rnd() * 2) | 0), 1 + ((rnd() * 2) | 0));
  }

  // garis dengan outline navy
  const line = (x, w, y0, y1, inner) => {
    g.fillStyle = NAVY; g.fillRect(x - w / 2 - 3, y0 - 3, w + 6, y1 - y0 + 6);
    g.fillStyle = inner; g.fillRect(x - w / 2, y0, w, y1 - y0);
  };
  // garis tepi kuning (solid)
  for (const s of [-1, 1]) line(X(s * (m.roadHalf - 0.24)), 9, 0, H, GOLD);
  // marka putus-putus cream di batas antar-jalur: x = (k - laneCount/2) * laneWidth
  const dashLen = Math.round(1.9 * H / TRACK_PERIOD), y0 = Math.round(H * 0.28);
  for (let k = 1; k < m.laneCount; k++)
    line(X((k - m.laneCount / 2) * m.laneWidth), 8, y0, y0 + dashLen, CREAM);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, m.length / TRACK_PERIOD);
  t.anisotropy = aniso;
  return t;
}

/* ---------- Tekstur trotoar: krem-pink halftone + sambungan paving ---------- */
function createSidewalkTexture(m, aniso) {
  const W = 256, H = 256, [c, g] = makeCanvas(W, H);
  g.fillStyle = '#E9D1C3'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#D2B2A3';
  for (let y = 0, r = 0; y < H; y += 8, r++)
    for (let x = (r % 2) * 4; x < W; x += 8) { g.beginPath(); g.arc(x + 2, y + 2, 1.4, 0, 6.2832); g.fill(); }
  g.fillStyle = 'rgba(16,27,53,.30)'; g.fillRect(0, 0, W, 3);       // sambungan melintang tiap periode
  g.fillStyle = 'rgba(16,27,53,.16)'; g.fillRect(0, 0, 3, H); g.fillRect(W - 3, 0, 3, H);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, m.length / TRACK_PERIOD);
  t.anisotropy = aniso;
  return t;
}

export function createTrack(options = {}) {
  const m = deriveMetrics(options.metrics || options);
  const aniso = options.anisotropy ?? 4;
  const centered = !!options.centered;
  const curbPattern = options.curbPattern || [PALETTE.blue, PALETTE.red, PALETTE.blue, PALETTE.gold];
  const group = new THREE.Group(); group.name = 'track';
  const disposables = [];
  const keep = o => (disposables.push(o), o);

  const laneXs = Array.from({ length: m.laneCount }, (_, i) => (i - (m.laneCount - 1) / 2) * m.laneWidth);

  /* Aspal + marka */
  const roadTex = keep(createRoadTexture(m, aniso));
  const roadMat = keep(new THREE.MeshBasicMaterial({ map: roadTex, toneMapped: false }));
  const roadGeo = keep(new THREE.PlaneGeometry(m.roadHalf * 2, m.length));
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2; road.position.set(0, m.roadY, m.centerZ);
  group.add(road);

  /* Trotoar kiri & kanan (tekstur + material dibagi) */
  const swTex = keep(createSidewalkTexture(m, aniso));
  const swMat = keep(new THREE.MeshBasicMaterial({ map: swTex, toneMapped: false }));
  const swGeo = keep(new THREE.PlaneGeometry(m.sidewalkWidth, m.length));
  for (const s of [-1, 1]) {
    const sw = new THREE.Mesh(swGeo, swMat);
    sw.rotation.x = -Math.PI / 2;
    sw.position.set(s * (m.curbOuter + m.sidewalkWidth / 2), m.roadY + m.curbHeight - 0.01, m.centerZ);
    group.add(sw);
  }

  /* Tanah di belakang trotoar (menutup celah di bawah gedung yang mundur) */
  const gGeo = keep(new THREE.PlaneGeometry(60, m.length));
  const gMat = keep(new THREE.MeshBasicMaterial({ color: 0xB79F96, toneMapped: false }));
  for (const s of [-1, 1]) {
    const gr = new THREE.Mesh(gGeo, gMat);
    gr.rotation.x = -Math.PI / 2;
    gr.position.set(s * (m.sidewalkOuter + 30), m.roadY - 0.02, m.centerZ);
    group.add(gr);
  }

  /* Curb: dasar navy panjang + segmen warna (InstancedMesh, 1 draw call) */
  const baseH = m.curbHeight - 0.025;
  const baseGeo = keep(new THREE.BoxGeometry(m.curbWidth + 0.12, baseH, m.length));
  const baseMat = keep(new THREE.MeshBasicMaterial({ color: PALETTE.navy, toneMapped: false }));
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(baseGeo, baseMat);
    b.position.set(s * (m.roadHalf + m.curbWidth / 2), m.roadY + baseH / 2, m.centerZ);
    group.add(b);
  }
  const segLen = 1.8, P = curbPattern.length;
  const count = Math.ceil((m.length / segLen + 2) / P) * P;   // kelipatan panjang pola → pola menyambung saat daur ulang
  const cycle = count * segLen;
  const segGeo = keep(new THREE.BoxGeometry(m.curbWidth, m.curbHeight, segLen - 0.1));
  const segMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const curbs = new THREE.InstancedMesh(segGeo, segMat, count * 2);
  curbs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  curbs.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < count; i++)
    for (let s = 0; s < 2; s++) curbs.setColorAt(i + s * count, col.setHex(curbPattern[i % P]));
  curbs.instanceColor.needsUpdate = true;
  group.add(curbs);
  disposables.push(curbs);

  const dummy = new THREE.Object3D();
  let curbScroll = 0, dist = 0;
  function layoutCurbs() {
    for (let i = 0; i < count; i++) {
      const d = (((i * segLen - curbScroll) % cycle) + cycle) % cycle;   // jarak dari nearZ
      const z = m.nearZ - d - segLen / 2;
      for (let s = 0; s < 2; s++) {
        dummy.position.set((s ? 1 : -1) * (m.roadHalf + m.curbWidth / 2), m.roadY + m.curbHeight / 2, z);
        dummy.updateMatrix();
        curbs.setMatrixAt(i + s * count, dummy.matrix);
      }
    }
    curbs.instanceMatrix.needsUpdate = true;
  }
  layoutCurbs();

  function update(dt, speed = 10.8) {
    const dz = speed * Math.min(dt, 0.1);
    dist = (dist + dz) % (TRACK_PERIOD * 1000);
    const off = (dist / TRACK_PERIOD) % 1;     // offset naik → pola bergeser ke +Z (ke arah kamera)
    roadTex.offset.y = off; swTex.offset.y = off;
    curbScroll = (curbScroll + dz) % cycle;
    layoutCurbs();
  }
  function getLaneX(i) {
    const idx = Math.max(0, Math.min(m.laneCount - 1, Math.round(centered ? i + (m.laneCount - 1) / 2 : i)));
    return laneXs[idx];
  }
  function dispose() {
    disposables.forEach(d => d.dispose && d.dispose());
    group.removeFromParent();
  }
  return { group, metrics: m, laneCount: m.laneCount, laneXs, getLaneX, update, dispose };
}
