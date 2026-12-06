/**
 * public/js/intro/introSequence.js
 * In-engine intro cutscene "pulang sekolah": gerbang tertutup → terbuka → siswa NPC bergerombol keluar →
 * fokus ke karakter utama (Arka/Luna) yang tergesa lalu berlari → kamera mulus menuju pose kamera gameplay.
 *
 *   const intro = createIntroSequence({
 *     scene, camera, renderer, player, laneX, stage,
 *     layer, skipBtn, captionEl,              // elemen DOM (#introLayer, #introSkip, #introCaption)
 *     getName: () => 'Arka',                  // nama karakter untuk teks
 *     shouldAbort: () => false,               // true → intro berhenti (mis. game diakhiri)
 *     onCue: (name) => {}                     // 'bell' | 'gate' | 'rush' (hook suara)
 *   });
 *   const how = await intro.play();           // 'done' | 'skip' | 'abort'
 *   intro.dispose();                          // aman dipanggil berulang
 *
 * Seluruh objek 3D intro dirakit di satu THREE.Group, dilepas dari scene dan di-dispose saat selesai/di-skip.
 * Intro tidak menyentuh koin / kotak / rintangan / timer; ia hanya meminjam `player` (posisi group) dan `camera`,
 * lalu mengembalikannya persis ke kondisi awal gameplay (player di PLAYER_Z, kamera 0,5.2,10.5 → 0,1.1,-9, fov 57).
 * Arah dunia: kamera gameplay di +Z melihat -Z; gerbang sekolah ada di belakang kamera gameplay (z = GATE_Z).
 */
import * as THREE from 'three';
import { PLAYER_Z } from '../utils/geo.js';

export const INTRO_DURATION = 9.0;
const D = INTRO_DURATION, GATE_Z = 18;
const C = { navy: 0x101B35, gate: 0x232B59, gateIn: 0x2F3A73, blue: 0x1677FF, gold: 0xFFD52A, cream: 0xFFF8E8, red: 0xE8372C, roof: 0xD9531E, wall: 0xF3D9BE, road: 0x6D6F7C, yard: 0xE9D1C3, white: 0xFFFFFF };
const SKIN = [0xF2C7A0, 0xE0AC7E, 0xC98B5E, 0xA66B43];
const HAIR = [0x1B1410, 0x2A1B12, 0x3A2A20, 0x101B35, 0x4B2E1A];
const BAGS = [0x1677FF, 0xE8372C, 0x101B35, 0xFFD52A, 0x6B4BD6, 0x24D8E8];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const ss = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const eio = x => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];

export function createIntroSequence(ctx) {
  const { scene, camera, renderer, player, stage } = ctx;
  const ds = [];                                                       // semua yang harus di-dispose
  const keep = o => (ds.push(o), o);
  const root = new THREE.Group(); root.name = 'intro-scene';
  let disposed = false, used = false, raf = 0, playing = false, doneCb = null;
  let restore = null;

  /* ---------------- sumber daya bersama ---------------- */
  const mats = new Map();
  const M = hex => { let m = mats.get(hex); if (!m) { m = keep(new THREE.MeshBasicMaterial({ color: hex, toneMapped: false })); mats.set(hex, m); } return m; };
  const INK = keep(new THREE.MeshBasicMaterial({ color: C.navy, side: THREE.BackSide, toneMapped: false }));
  const tex = canvas => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; return keep(t); };
  const lit = keep(new THREE.BoxGeometry(1, 1, 1));                    // kotak berwarna per-sisi (shading palsu ala cel)
  {
    const shade = [0.8, 0.8, 1, 0.55, 0.88, 0.97], col = [];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) col.push(shade[f], shade[f], shade[f]);
    lit.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const litMats = new Map();
  const ML = hex => { let m = litMats.get(hex); if (!m) { m = keep(new THREE.MeshBasicMaterial({ color: hex, vertexColors: true, toneMapped: false })); litMats.set(hex, m); } return m; };
  const G = {
    box: keep(new THREE.BoxGeometry(1, 1, 1)), sph: keep(new THREE.SphereGeometry(1, 14, 10)),
    cyl: keep(new THREE.CylinderGeometry(1, 1, 1, 10)), cone4: keep(new THREE.ConeGeometry(0.7071, 1, 4)),
    plane: keep(new THREE.PlaneGeometry(1, 1)), cap: keep(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55))
  };
  const ink = (m, t) => {
    const k = new THREE.Mesh(m.geometry, INK);
    k.scale.set(1 + t / m.scale.x, 1 + t / m.scale.y, 1 + t / m.scale.z);
    m.add(k); return k;
  };
  const mk = (parent, geo, mat, sx, sy, sz, x, y, z, t = 0) => {
    const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); parent.add(m); if (t) ink(m, t); return m;
  };
  const box = (p, w, h, d, hex, x, y, z, t) => mk(p, G.box, M(hex), w, h, d, x, y, z, t);
  const lbox = (p, w, h, d, hex, x, y, z, t) => mk(p, lit, ML(hex), w, h, d, x, y, z, t);
  const sph = (p, r, hex, x, y, z, t, sy = 1) => mk(p, G.sph, M(hex), r, r * sy, r, x, y, z, t);

  /* ---------------- tekstur: fasad sekolah & lambang ---------------- */
  function facadeCanvas(cols) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#F4E3C6'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = 'rgba(214,150,110,.30)';
    for (let y = 0, r = 0; y < 256; y += 8, r++) for (let x = (r % 2) * 4; x < 512; x += 8) { g.beginPath(); g.arc(x + 2, y + 2, 1.3, 0, 6.283); g.fill(); }
    g.fillStyle = '#E8472C'; g.fillRect(0, 0, 512, 12);
    const ww = 512 / cols;
    for (let r = 0; r < 2; r++) for (let i = 0; i < cols; i++) {
      const x = i * ww + ww * 0.2, y = 38 + r * 104, w = ww * 0.6, h = 72;
      g.fillStyle = '#101B35'; g.fillRect(x - 5, y - 5, w + 10, h + 10);
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#6FB7FF'); gr.addColorStop(1, '#1677FF');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.fillStyle = '#101B35'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x, y + h / 2 - 2, w, 4);
      g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(x + 4, y + h - 4); g.lineTo(x + 20, y + 4); g.lineTo(x + 30, y + 4); g.lineTo(x + 14, y + h - 4); g.fill();
    }
    return c;
  }
  function shieldCanvas() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d');
    g.beginPath(); g.moveTo(64, 6); g.lineTo(118, 22); g.lineTo(118, 80); g.quadraticCurveTo(118, 130, 64, 154); g.quadraticCurveTo(10, 130, 10, 80); g.lineTo(10, 22); g.closePath();
    g.fillStyle = '#1677FF'; g.fill(); g.lineWidth = 7; g.strokeStyle = '#101B35'; g.stroke();
    g.lineWidth = 3; g.strokeStyle = '#FFD52A'; g.stroke();
    g.fillStyle = '#FFD52A'; g.strokeStyle = '#FFD52A'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(64, 134); g.lineTo(64, 56); g.stroke();
    for (const [dx, dy, a] of [[0, 40, 0], [-18, 62, -0.7], [18, 62, 0.7], [-14, 84, -0.7], [14, 84, 0.7]]) { g.save(); g.translate(64 + dx, dy); g.rotate(a); g.beginPath(); g.ellipse(0, 0, 8, 17, 0, 0, 6.283); g.fill(); g.restore(); }
    return c;
  }

  /* ---------------- sekolah, tanah, pagar & gerbang ---------------- */
  const gate = { L: null, R: null };
  function buildEnvironment() {
    const addPlane = (hex, w, d, x, y, z) => { const m = new THREE.Mesh(G.plane, M(hex)); m.rotation.x = -Math.PI / 2; m.scale.set(w, d, 1); m.position.set(x, y, z); root.add(m); return m; };
    addPlane(C.yard, 90, 50, 0, -0.13, 14 + 25);                       // halaman sekolah
    addPlane(C.road, 8.4, 5.2, 0, -0.118, 14 + 2.6);                   // sambungan jalan sampai gerbang
    for (const s of [-1, 1]) addPlane(C.gold, 0.18, 5.2, s * 3.96, -0.116, 14 + 2.6);
    addPlane(0xD8C0B2, 8.4, 24, 0, -0.12, GATE_Z + 12.5);               // paving jalan masuk

    // pilar, lampu, tembok
    for (const s of [-1, 1]) {
      const x = s * 5.0;
      lbox(root, 1.5, 0.5, 1.5, C.red, x, 0.25, GATE_Z, 0.07);
      lbox(root, 1.3, 3.0, 1.3, C.wall, x, 2.0, GATE_Z, 0.07);
      lbox(root, 1.7, 0.35, 1.7, C.red, x, 3.67, GATE_Z, 0.07);
      lbox(root, 0.5, 0.6, 0.5, 0xFFF3C4, x, 4.15, GATE_Z, 0.05);
      lbox(root, 0.7, 0.12, 0.7, 0x2B2F3A, x, 4.55, GATE_Z, 0.04);
      mk(root, G.cone4, M(0x2B2F3A), 0.5, 0.3, 0.5, x, 4.76, GATE_Z).rotation.y = Math.PI / 4;
      lbox(root, 10.6, 2.2, 0.55, C.wall, s * 10.95, 1.1, GATE_Z, 0.06);
      lbox(root, 10.8, 0.35, 0.75, C.red, s * 10.95, 2.38, GATE_Z, 0.06);
    }
    // daun gerbang (engsel di sisi dalam pilar)
    const L = 4.3;
    const leaf = d => {
      const g = new THREE.Group();
      const x = o => d * o;
      for (let i = 0; i < 13; i++) mk(g, G.cyl, M(C.gate), 0.045, 2.4, 0.045, x(0.25 + i * (L - 0.5) / 12), 1.55, 0);
      box(g, L, 0.1, 0.1, C.gate, x(L / 2), 2.72, 0);
      box(g, L, 0.1, 0.1, C.gate, x(L / 2), 1.2, 0);
      box(g, 0.14, 2.7, 0.14, C.gate, x(0.07), 1.45, 0);
      box(g, 0.14, 2.7, 0.14, C.gate, x(L - 0.07), 1.45, 0);
      box(g, L, 0.85, 0.1, C.gate, x(L / 2), 0.45, 0, 0.04);
      box(g, L - 0.5, 0.5, 0.12, C.gateIn, x(L / 2), 0.45, 0);
      box(g, 0.16, 0.3, 0.16, 0xC9CED8, x(0.05), 1.0, 0.0);           // engsel
      return g;
    };
    gate.L = leaf(1); gate.L.position.set(-4.35, 0, GATE_Z); root.add(gate.L);
    gate.R = leaf(-1); gate.R.position.set(4.35, 0, GATE_Z); root.add(gate.R);

    // gedung sekolah
    const fT = tex(facadeCanvas(6)), wT = tex(facadeCanvas(8));
    const fM = keep(new THREE.MeshBasicMaterial({ map: fT, toneMapped: false })), wM = keep(new THREE.MeshBasicMaterial({ map: wT, toneMapped: false }));
    const sideM = M(0xE6CFAE), topM = M(C.roof);
    const block = (w, h, d, x, z, front) => { const m = new THREE.Mesh(G.box, [sideM, sideM, topM, sideM, sideM, front]); m.scale.set(w, h, d); m.position.set(x, h / 2, z); root.add(m); ink(m, 0.12); return m; };
    const hip = (w, h, d, x, y, z) => { const m = mk(root, G.cone4, M(C.roof), w, h, d, x, y, z, 0.14); m.rotation.y = Math.PI / 4; return m; };
    block(9, 7, 5.5, 0, GATE_Z + 14, fM); hip(10.8, 3.2, 7.2, 0, 7 + 1.6, GATE_Z + 14);
    block(11, 5, 4.5, -10.5, GATE_Z + 13, wM); hip(12.4, 2.0, 5.6, -10.5, 5 + 1.0, GATE_Z + 13);
    block(11, 5, 4.5, 10.5, GATE_Z + 13, wM); hip(12.4, 2.0, 5.6, 10.5, 5 + 1.0, GATE_Z + 13);
    lbox(root, 4.2, 3.2, 1.3, C.wall, 0, 1.6, GATE_Z + 11.2, 0.07);   // beranda masuk
    lbox(root, 4.6, 0.3, 1.6, C.roof, 0, 3.35, GATE_Z + 11.1, 0.06);
    box(root, 1.6, 2.4, 0.06, C.navy, 0, 1.2, GATE_Z + 10.52);
    const sT = tex(shieldCanvas());
    const sh = new THREE.Mesh(G.plane, keep(new THREE.MeshBasicMaterial({ map: sT, transparent: true, toneMapped: false })));
    sh.scale.set(1.9, 2.4, 1); sh.position.set(0, 5.0, GATE_Z + 11.2); sh.rotation.y = Math.PI; root.add(sh);

    // pohon
    for (const [x, z] of [[-7.5, GATE_Z + 5], [7.5, GATE_Z + 5.5], [-8.5, GATE_Z + 9], [8.5, GATE_Z + 9.5], [-13, GATE_Z + 6], [13, GATE_Z + 6.5]]) {
      mk(root, G.cyl, M(0x7A4A2A), 0.2, 1.7, 0.2, x, 0.85, z, 0.04);
      sph(root, 1.25, 0x4FA93A, x, 2.5, z, 0.08); sph(root, 0.9, 0x8FD14F, x + 0.4, 3.3, z - 0.2, 0.06);
    }
  }

  /* ---------------- siswa NPC (low-poly, outline navy) ---------------- */
  function makeNpc(o) {
    const g = new THREE.Group(), legs = [], arms = [];
    for (const s of [-1, 1]) {
      const pv = new THREE.Group(); pv.position.set(s * 0.12, 0.8, 0); g.add(pv);
      if (o.female) { box(pv, 0.14, 0.8, 0.15, o.skin, 0, -0.4, 0); box(pv, 0.15, 0.22, 0.16, C.white, 0, -0.69, 0); }
      else box(pv, 0.19, 0.8, 0.21, C.navy, 0, -0.4, 0, 0.03);
      box(pv, 0.18, 0.1, 0.3, 0x24242C, 0, -0.76, -0.05);
      legs.push(pv);
    }
    if (o.female) mk(g, G.cyl, M(C.navy), 0.26, 0.4, 0.26, 0, 0.68, 0).scale.set(0.27, 0.36, 0.27);
    const up = new THREE.Group(); up.position.y = 0.8; g.add(up);
    box(up, 0.5, 0.5, 0.28, C.white, 0, 0.27, 0, 0.035);
    if (!o.female) box(up, 0.07, 0.3, 0.02, C.navy, 0, 0.3, -0.145);
    else box(up, 0.2, 0.09, 0.02, C.navy, 0, 0.44, -0.145);
    box(up, 0.4, 0.46, 0.18, o.bag, 0, 0.28, 0.22, 0.03);
    for (const s of [-1, 1]) {
      const pv = new THREE.Group(); pv.position.set(s * 0.3, 0.48, 0); up.add(pv);
      box(pv, 0.13, 0.26, 0.13, C.white, 0, -0.13, 0);
      box(pv, 0.1, 0.26, 0.1, o.skin, 0, -0.39, 0);
      arms.push(pv);
    }
    sph(up, 0.19, o.skin, 0, 0.73, 0, 0.03);
    if (o.hijab) sph(up, 0.225, C.white, 0, 0.72, 0.045, 0.02, 1.05);
    else {
      mk(up, G.cap, M(o.hair), 0.205, 0.2, 0.205, 0, 0.745, 0.015);
      box(up, 0.34, 0.07, 0.1, o.hair, 0, 0.86, -0.11);
      if (o.female) box(up, 0.1, 0.34, 0.1, o.hair, 0, 0.6, 0.2);
    }
    for (const s of [-1, 1]) sph(up, 0.026, 0x101018, s * 0.07, 0.73, -0.178, 0);
    g.scale.setScalar(o.scale);
    return { g, up, legs, arms };
  }
  const npcs = [];
  function spawnCrowd() {
    const rows = [{ z: GATE_Z + 0.9, n: 7 }, { z: GATE_Z + 1.7, n: 7 }];
    rows.forEach((row, r) => {
      for (let i = 0; i < row.n; i++) {
        const x = lerp(-3.6, 3.6, (i + (r ? 0.5 : 0)) / (row.n - (r ? 0 : 1))) + rnd(-0.2, 0.2);
        if (Math.abs(x - 0.8) < 0.55 && Math.abs(row.z - (GATE_Z + 0.9)) < 1.0) continue;   // slot karakter utama
        const female = Math.random() < 0.42, parts = makeNpc({ female, hijab: female && Math.random() < 0.3, skin: pick(SKIN), hair: pick(HAIR), bag: pick(BAGS), scale: rnd(0.93, 1.05) });
        const jog = Math.random() < 0.45, side = x < -0.1 ? -1 : x > 0.1 ? 1 : (Math.random() < 0.5 ? -1 : 1);
        const n = {
          ...parts, x, z: row.z, ph: rnd(0, 6.28), seed: rnd(0, 6.28),
          t0: 3.1 + r * 0.45 + Math.abs(x) * 0.04 + rnd(0, 0.35),
          speed: jog ? rnd(4.6, 5.8) : rnd(2.4, 3.4),
          tx: Math.random() < 0.2 ? side * rnd(5.2, 6.2) : side * rnd(1.2, 3.8),
          mode: pick(['wave', 'wave', 'bars', 'none'])
        };
        n.g.position.set(x, 0, row.z); root.add(n.g); npcs.push(n);
      }
    });
  }
  function stepNpc(n, t, dt) {
    const go = t >= n.t0;
    let sp = 0;
    if (go) {
      sp = n.speed * ss((t - n.t0) / 0.6 + 0.15);
      n.z -= sp * dt;
      if (n.z < GATE_Z - 0.6) n.x += (n.tx - n.x) * Math.min(1, dt * 1.3);
    }
    n.ph += dt * (go ? 4 + sp * 2.0 : 0);
    const amp = 0.3 + 0.09 * sp, s = Math.sin(n.ph);
    n.legs[0].rotation.x = s * amp; n.legs[1].rotation.x = -s * amp;
    n.up.rotation.x = go ? -(0.03 + 0.03 * sp) : 0;
    if (go) {
      n.arms[0].rotation.set(-s * amp * 0.9, 0, 0); n.arms[1].rotation.set(s * amp * 0.9, 0, 0);
      n.g.position.y = Math.abs(Math.cos(n.ph)) * 0.05 * (sp / 3);
    } else {                                                           // menunggu di balik gerbang
      n.g.position.y = Math.sin(t * 3 + n.seed) * 0.012;
      if (n.mode === 'wave') { n.arms[1].rotation.set(0, 0, 2.6 + Math.sin(t * 8 + n.seed) * 0.35); n.arms[0].rotation.set(0, 0, 0); }
      else if (n.mode === 'bars') { n.arms[0].rotation.set(1.45, 0, 0); n.arms[1].rotation.set(1.45, 0, 0); n.up.rotation.x = -0.06; }
      else { n.arms[0].rotation.set(0, 0, 0); n.arms[1].rotation.set(0, 0, 0); }
    }
    n.g.rotation.y = go ? clamp((n.x - n.tx) * 0.06, -0.3, 0.3) : 0;
    n.g.position.x = n.x; n.g.position.z = n.z;
    const fade = 1 - ss((t - (D - 1.2)) / 1.0);                        // menghilang halus di akhir (tanpa sisa NPC)
    n.g.scale.setScalar(Math.max(fade, 0.0001) * n.baseScale);
  }

  /* ---------------- kerumunan latar (InstancedMesh) ---------------- */
  let mass = null;
  function buildMass() {
    const slots = [];
    for (let r = 0; r < 9; r++) {
      const z = GATE_Z + 2.7 + r * 0.78, half = r < 3 ? 3.9 : 6.4, n = Math.floor(half * 2 / 0.74);
      for (let i = 0; i < n; i++) if (Math.random() < 0.86) slots.push({ x: -half + (i + 0.5) * (half * 2 / n) + rnd(-0.12, 0.12), z: z + rnd(-0.2, 0.2), s: rnd(0.92, 1.06), ph: rnd(0, 6.28) });
    }
    const N = slots.length, white = M(C.white);
    const mkIM = (geo) => { const im = keep(new THREE.InstancedMesh(geo, white, N)); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; root.add(im); return im; };
    const torso = mkIM(G.box), legs = mkIM(G.box), heads = mkIM(G.sph), col = new THREE.Color();
    slots.forEach((s, i) => {
      torso.setColorAt(i, col.setHex(Math.random() < 0.12 ? 0xDCEBFF : C.white));
      legs.setColorAt(i, col.setHex(C.navy));
      const r = Math.random();
      heads.setColorAt(i, col.setHex(r < 0.6 ? pick(HAIR) : r < 0.85 ? pick(SKIN) : C.white));
    });
    const d = new THREE.Object3D();
    mass = {
      update(t) {
        slots.forEach((s, i) => {
          const y = Math.abs(Math.sin(t * 3.2 + s.ph)) * 0.05, k = s.s;
          d.rotation.set(0, 0, 0);
          d.position.set(s.x, 1.07 * k + y, s.z); d.scale.set(0.5 * k, 0.5 * k, 0.28); d.updateMatrix(); torso.setMatrixAt(i, d.matrix);
          d.position.set(s.x, 0.4 * k, s.z); d.scale.set(0.4 * k, 0.8 * k, 0.24); d.updateMatrix(); legs.setMatrixAt(i, d.matrix);
          d.position.set(s.x, 1.53 * k + y, s.z); d.scale.setScalar(0.19 * k); d.updateMatrix(); heads.setMatrixAt(i, d.matrix);
        });
        torso.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
      }
    };
    mass.update(0);
  }

  /* ---------------- karakter utama (pakai instance `player` milik game) ---------------- */
  const T_MAIN = 4.3, DM = D - T_MAIN, MAIN_X0 = 0.8, MAIN_Z0 = GATE_Z + 0.9, DIST = MAIN_Z0 - PLAYER_Z;
  const NP = 200, cum = new Float32Array(NP + 1);
  const fSpeed = u => (u < 0.2 ? 0.45 : u < 0.45 ? lerp(0.45, 1.4, ss((u - 0.2) / 0.25)) : u < 0.78 ? 1.4 : lerp(1.4, 0, ss((u - 0.78) / 0.22)));
  for (let i = 1; i <= NP; i++) cum[i] = cum[i - 1] + fSpeed((i - 0.5) / NP);
  const TOT = cum[NP];
  const prog = u => { const f = clamp(u, 0, 1) * NP, i = Math.min(NP - 1, f | 0); return (cum[i] + (cum[i + 1] - cum[i]) * (f - i)) / TOT; };
  const worldSpeed = u => fSpeed(clamp(u, 0, 1)) / (TOT / NP) * DIST / DM;   // unit dunia/detik
  function stepMain(t, dt) {
    const u = (t - T_MAIN) / DM;
    let z = MAIN_Z0, x = MAIN_X0, sp = 0;
    if (u > 0) {
      z = MAIN_Z0 - prog(u) * DIST;
      x = lerp(MAIN_X0, 0, ss(u / 0.55)) + Math.sin(u * 14) * 0.3 * (1 - ss(u / 0.6));   // sedikit zig-zag tergesa-gesa
      sp = clamp(worldSpeed(u) * 1.9, 0, 11);                          // laju animasi lari (bukan laju dunia)
    }
    player.group.position.set(x, 0, z);
    player.update(dt, sp, ctx.laneX);
  }

  /* ---------------- kamera ---------------- */
  const KT = [0, 2.6, 4.8, 6.6, 7.8, D];
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.3, 9.4), new THREE.Vector3(0, 2.6, 8.4), new THREE.Vector3(-2.2, 2.9, 7.0),
    new THREE.Vector3(3.6, 3.4, 7.4), new THREE.Vector3(2.2, 4.4, 9.4), new THREE.Vector3(0, 5.2, 10.5)
  ], false, 'centripetal');
  const GATE_T = new THREE.Vector3(0, 1.9, GATE_Z + 0.5), GAME_T = new THREE.Vector3(0, 1.1, -9), tmpP = new THREE.Vector3(), tmpT = new THREE.Vector3(), charT = new THREE.Vector3();
  function stepCamera(t) {
    let i = 0; while (i < KT.length - 2 && t > KT[i + 1]) i++;
    const f = i + clamp((t - KT[i]) / (KT[i + 1] - KT[i]), 0, 1);
    curve.getPoint(f / (KT.length - 1), tmpP);
    const gp = player.group.position;
    charT.set(gp.x, 1.25, gp.z - 0.4);
    tmpT.copy(GATE_T).lerp(charT, ss((t - 3.4) / 1.2)).lerp(GAME_T, ss((t - 7.0) / (D - 7.0)));
    camera.position.copy(tmpP); camera.lookAt(tmpT);
    const fov = lerp(46, 57, ss(t / D));
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  /* ---------------- teks & suara ---------------- */
  const CAPS = [
    [0.3, 2.9, 'SEKOLAH <b>BUBAR</b>! SEMUA SISWA TAK SABAR PULANG...'],
    [3.1, 5.2, () => `<b>${ctx.getName ? ctx.getName() : 'ARKA'}</b> TERGESA-GESA KELUAR GERBANG!`],
    [5.3, 7.3, 'JALANAN RAMAI! <b>AYO LARI</b> PULANG!'],
    [7.5, 8.9, 'HATI-HATI DI JALAN. <b>SELALU FOKUS!</b>']
  ];
  const CUES = [{ t: 1.4, n: 'bell' }, { t: 1.8, n: 'gate' }, { t: 4.3, n: 'rush' }];
  let capIdx = -2, cueDone = [];

  /* ---------------- siklus hidup ---------------- */
  function onKey(e) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); finish('skip'); } }
  const onSkip = () => finish('skip');
  let finished = false;
  function finish(how) {
    if (finished) return; finished = true;
    cancelAnimationFrame(raf);
    if (doneCb) { const cb = doneCb; doneCb = null; cleanup(); cb(how); } else cleanup();
  }

  function play() {
    return new Promise(resolve => {
      if (disposed || used) return resolve('abort');      // satu kali pakai
      used = true;
      doneCb = resolve; playing = true;
      const floorNode = player.group.children[1];
      restore = { pos: player.group.position.clone(), rotY: player.group.rotation.y, floor: floorNode, floorVis: floorNode ? floorNode.visible : true };
      if (floorNode && floorNode.isGroup) floorNode.visible = false;
      scene.add(root);
      buildEnvironment(); spawnCrowd(); buildMass();
      npcs.forEach(n => { n.baseScale = n.g.scale.x; });
      player.group.rotation.y = 0; player.group.position.set(MAIN_X0, 0, MAIN_Z0);
      stage.classList.add('intro-on'); ctx.layer.classList.remove('hidden');
      ctx.skipBtn.addEventListener('click', onSkip); window.addEventListener('keydown', onKey);
      cueDone = CUES.map(() => false); capIdx = -2;
      let last = performance.now(), t = 0;
      const frame = now => {
        if (finished) return;
        if (ctx.shouldAbort && ctx.shouldAbort()) return finish('abort');
        const dt = Math.min((now - last) / 1000, 0.05); last = now; t += dt;
        const open = eio((t - 1.8) / 1.6);
        gate.L.rotation.y = -1.65 * open; gate.R.rotation.y = 1.65 * open;
        CUES.forEach((c, k) => { if (!cueDone[k] && t >= c.t) { cueDone[k] = true; if (ctx.onCue) ctx.onCue(c.n); } });
        for (const n of npcs) stepNpc(n, t, dt);
        if (mass) mass.update(t);
        stepMain(t, dt);
        stepCamera(t);
        const ci = CAPS.findIndex(c => t >= c[0] && t < c[1]);
        if (ci !== capIdx) {
          capIdx = ci;
          if (ci < 0) ctx.captionEl.classList.remove('show');
          else { const s = CAPS[ci][2]; ctx.captionEl.innerHTML = typeof s === 'function' ? s() : s; ctx.captionEl.classList.add('show'); }
        }
        renderer.render(scene, camera);
        if (t >= D) return finish('done');
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    });
  }
  const skip = () => finish('skip');

  function cleanup() {
    if (!playing) return; playing = false;
    ctx.skipBtn.removeEventListener('click', onSkip); window.removeEventListener('keydown', onKey);
    scene.remove(root);
    ds.forEach(d => d.dispose && d.dispose()); ds.length = 0;
    if (restore) {                                                     // kembalikan karakter & kamera ke kondisi awal gameplay
      player.group.position.copy(restore.pos); player.group.rotation.y = restore.rotY;
      if (restore.floor) restore.floor.visible = restore.floorVis;
      restore = null;
    }
    player.reset();
    camera.position.set(0, 5.2, 10.5); camera.lookAt(0, 1.1, -9); camera.fov = 57; camera.updateProjectionMatrix();
    ctx.captionEl.classList.remove('show'); ctx.captionEl.innerHTML = '';
    ctx.layer.classList.add('hidden'); stage.classList.remove('intro-on');
    npcs.length = 0; mass = null;
  }
  function dispose() {
    if (disposed) return; disposed = true;
    finished = true; cancelAnimationFrame(raf);
    const cb = doneCb; doneCb = null; cleanup();
    if (cb) cb('abort');
  }
  return { play, skip, dispose, get active() { return playing; } };
}
