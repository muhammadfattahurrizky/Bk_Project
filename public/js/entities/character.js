/**
 * public/js/entities/character.js — builder karakter 3D (siswa / siswi) mengacu lembar karakter anime.
 * Rig/joint/pegas TIDAK berubah (kontrak dengan player.js dijaga).
 *
 *   const rig = buildCharacter('male'|'female', disposables[], { faceTexture, lightComp? });
 * Depan karakter = -Z, kanan = +X (sama dengan player.js).
 *
 * Teknik utama:
 *  - revolve()  : benda putar dengan profil + modulasi radius/tinggi (lipit rok, lipatan celana, kuncir bergelombang)
 *  - sweep()    : tabung/pita menyapu sepanjang kurva dengan penampang elips (helai rambut, tali ransel, dasi, jahitan)
 *  - rbox()     : kotak membulat dengan normal analitik (ransel, saku, sol sepatu, gesper)
 *  - rambut     : helai (lock) melengkung di atas tempurung kepala, koordinat bola (azimut, elevasi, angkat)
 *  - toon 3 tingkat berwarna + outline inverted-hull; semua geometri didaftarkan ke `ds` untuk dispose
 */
import * as THREE from 'three';

/** Dimensi rig — dipakai juga oleh player.js (jangan diubah sepihak). */
export const RIG = { LU: 0.38, LL: 0.38, ANK: 0.08, HIP_Y: 0.84, CM_Y: 0.55 };

/** Semua angka proporsi & warna di satu tempat. Warna: [dasar, bayangan]. */
export const CHARACTER_SPEC = {
  outline: { color: 0x14142B, thick: 0.02 },
  light: { comp: 0.66, depth: 0.5 },                    // comp: kompensasi cahaya dunia (tone mapping dimatikan di material)
  colors: {
    skinF: [0xF7CFA6, 0xE5A987], skinM: [0xF2BE91, 0xD99A6E],
    earF: [0xF0B898, 0xD98F72], earM: [0xE8A87F, 0xC98562],
    shirt: [0xF4F2FF, 0xCFCDEB], sole: [0xF4F3FA, 0xCFCDEB], soleD: [0xB9B6D0, 0x8F8CAE],
    navy: [0x1E2A6E, 0x141C4D], navyD: [0x161F52, 0x0E1438], navyHi: [0x2F45A8, 0x1E2D78],
    skirt: [0x1E2A6E, 0x141C4D],
    pack: [0x24337F, 0x141C4D], packD: [0x1A2561, 0x0E1438], packHi: [0x3551BA, 0x24337F],
    hairF: [0x4B2A1D, 0x2E1912], hairM: [0x4B2A1B, 0x2E1912], hairHi: [0x9A5429, 0x6A3519],
    gold: [0xE8A818, 0xB07C0C], belt: [0x1A1A22, 0x0E0E14], silver: [0xC9CED8, 0x9AA0B0], blue: [0x1677FF, 0x0E4DB0],
  },
  female: { headR: 0.2, jaw: 0.24, zS: 0.97, eyeTheta: 1.79, hairTheta: 1.2, shoulderX: 0.2 },
  male: { headR: 0.212, jaw: 0.12, zS: 0.96, eyeTheta: 1.92, hairTheta: 1.25, shoulderX: 0.215 },
};

/* ---------------- helper geometri ---------------- */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const bez = (a, b, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;

function place(geo, o = {}) {
  const p = o.p || [0, 0, 0], r = o.r || [0, 0, 0], s = typeof o.s === 'number' ? [o.s, o.s, o.s] : (o.s || [1, 1, 1]);
  _m.compose(new THREE.Vector3(p[0], p[1], p[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2])), new THREE.Vector3(s[0], s[1], s[2]));
  return geo.applyMatrix4(_m);
}

/** Benda putar dengan titik sambung kolom tertutup. Profil [radius,y] URUT BAWAH→ATAS.
 *  mod(a,t) mengalikan radius, modY(a,t) menggeser tinggi (t = 0 bawah … 1 atas). Depan = a=π (−Z). */
function revolve(pts, seg = 18, mod, modY) {
  const n = pts.length, pos = new Float32Array(seg * n * 3), idx = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, sn = Math.sin(a), cs = Math.cos(a);
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1), rr = pts[j][0] * (mod ? mod(a, t) : 1), k = (i * n + j) * 3;
      pos[k] = rr * sn; pos[k + 1] = pts[j][1] + (modY ? modY(a, t) : 0); pos[k + 2] = rr * cs;
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) {
    const a = i * n + j, b = ((i + 1) % seg) * n + j, c = b + 1, d = a + 1;
    idx.push(a, b, d, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Menyapu penampang elips (setengah-lebar hw(u), setengah-tebal hh(u)) sepanjang path. refFn(p,out) = arah "keluar" permukaan. */
function sweep(path, hw, hh, refFn, sides = 8) {
  const n = path.length, pos = [], idx = [];
  const t = V(0, 0, 0), s = V(0, 0, 0), b = V(0, 0, 0), rf = V(0, 0, 0);
  for (let i = 0; i < n; i++) {
    const p = path[i];
    t.subVectors(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]).normalize();
    refFn(p, rf);
    s.crossVectors(t, rf);
    if (s.lengthSq() < 1e-8) s.crossVectors(t, V(0, 1, 0));
    if (s.lengthSq() < 1e-8) s.crossVectors(t, V(1, 0, 0));
    s.normalize(); b.crossVectors(s, t).normalize();
    const u = i / (n - 1), w = hw(u), h = hh(u);
    for (let k = 0; k < sides; k++) {
      const an = (k / sides) * Math.PI * 2, c = Math.cos(an) * w, sn = Math.sin(an) * h;
      pos.push(p.x + s.x * c + b.x * sn, p.y + s.y * c + b.y * sn, p.z + s.z * c + b.z * sn);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const a = i * sides + k, bb = i * sides + (k + 1) % sides, c = (i + 1) * sides + (k + 1) % sides, d = (i + 1) * sides + k;
    idx.push(a, bb, d, bb, c, d);
  }
  const c0 = pos.length / 3; pos.push(path[0].x, path[0].y, path[0].z);
  const c1 = c0 + 1; pos.push(path[n - 1].x, path[n - 1].y, path[n - 1].z);
  const L = (n - 1) * sides;
  for (let k = 0; k < sides; k++) { const k2 = (k + 1) % sides; idx.push(c0, k2, k); idx.push(c1, L + k, L + k2); }
  // pastikan semua segitiga menghadap keluar (volume bertanda positif)
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3;
    vol += pos[A] * (pos[B + 1] * pos[C + 2] - pos[B + 2] * pos[C + 1]) - pos[A + 1] * (pos[B] * pos[C + 2] - pos[B + 2] * pos[C]) + pos[A + 2] * (pos[B] * pos[C + 1] - pos[B + 1] * pos[C]);
  }
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const x = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = x; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Kotak membulat dengan normal analitik (tanpa retakan jahitan, aman untuk outline). */
function rbox(w, h, d, r, seg = 4) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg), P = g.attributes.position, N = g.attributes.normal;
  const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const cx = clamp(x, -ix, ix), cy = clamp(y, -iy, iy), cz = clamp(z, -iz, iz);
    let dx = x - cx, dy = y - cy, dz = z - cz; const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    P.setXYZ(i, cx + dx * r, cy + dy * r, cz + dz * r); N.setXYZ(i, dx, dy, dz);
  }
  return g;
}

/** Kepala: bola dengan rahang meruncing. grow>1 dipakai untuk tempelan wajah. */
function deform(geo, r, G, grow = 1) {
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (y < 0) { const k = 1 - G.jaw * Math.pow(-y, 1.5); x *= k; z *= k; }
    P.setXYZ(i, x * r * grow, y * r * grow, z * r * G.zS * grow);
  }
  return geo;
}

function merge(list) {
  const gs = list.map(g => (g.index ? g.toNonIndexed() : g));
  let n = 0; gs.forEach(g => { n += g.attributes.position.count; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of gs) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

function outlineGeo(geo, k) {
  const g = geo.clone(), P = g.attributes.position, N = g.attributes.normal, t = CHARACTER_SPEC.outline.thick * k;
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + N.getX(i) * t, P.getY(i) + N.getY(i) * t, P.getZ(i) + N.getZ(i) * t);
  return g;
}

function gradient(base, sh, depth) {                    // gradientMap 3 tingkat BERWARNA (bayangan lavender pada kain putih)
  const b = new THREE.Color(base), s = new THREE.Color(sh);
  const r = [s.r / b.r, s.g / b.g, s.b / b.b].map(v => Math.min(1, v));
  const tiers = [r.map(v => v * depth), r.map(v => ((v + 1) / 2) * (0.5 + depth * 0.5)), [1, 1, 1]];
  const d = new Uint8Array(12);
  tiers.forEach((t, i) => { d[i * 4] = Math.round(t[0] * 255); d[i * 4 + 1] = Math.round(t[1] * 255); d[i * 4 + 2] = Math.round(t[2] * 255); d[i * 4 + 3] = 255; });
  const tex = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

/** radius profil pada tinggi y (profil URUT NAIK) */
function rAt(pts, y) {
  if (y <= pts[0][1]) return pts[0][0];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (y >= a[1] && y <= b[1] && b[1] > a[1]) return lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1]));
  }
  return pts[pts.length - 1][0];
}

/* ---------------- profil badan (dipakai bersama oleh badan, tali ransel, kancing, lencana) ---------------- */
const TORSO_F = [[0, -0.04], [0.128, -0.04], [0.126, 0.06], [0.14, 0.2], [0.158, 0.32], [0.165, 0.4], [0.14, 0.46], [0.07, 0.49], [0, 0.49]];
const TORSO_M = [[0, -0.04], [0.15, -0.04], [0.152, 0.08], [0.17, 0.22], [0.19, 0.34], [0.19, 0.41], [0.15, 0.46], [0.075, 0.49], [0, 0.49]];

/* ---------------- builder ---------------- */
export function buildCharacter(gender, ds, opts = {}) {
  const F = gender === 'female', G = CHARACTER_SPEC[gender], C = CHARACTER_SPEC.colors;
  const { LU, LL, ANK, HIP_Y, CM_Y } = RIG;
  const comp = opts.lightComp ?? CHARACTER_SPEC.light.comp, depth = CHARACTER_SPEC.light.depth;
  const R = G.headR;
  let seed = F ? 6789 : 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const mats = {};
  const M = key => {
    if (mats[key]) return mats[key];
    const ck = key === 'skin' ? (F ? 'skinF' : 'skinM') : key === 'hair' ? (F ? 'hairF' : 'hairM') : key === 'ear' ? (F ? 'earF' : 'earM') : key;
    const [b, s] = C[ck], gm = gradient(b, s, depth);
    const m = new THREE.MeshToonMaterial({ color: new THREE.Color(b).multiplyScalar(comp), gradientMap: gm, toneMapped: false });
    if (key === 'skirt') m.side = THREE.DoubleSide;
    ds.push(gm, m); return (mats[key] = m);
  };
  const OUT = new THREE.MeshBasicMaterial({ color: CHARACTER_SPEC.outline.color, side: THREE.BackSide, toneMapped: false }); ds.push(OUT);

  const Lv = (pts, key, o = {}) => ({ geo: place(revolve(pts, o.seg || 18, o.mod, o.modY), o), key, ol: o.ol ?? 1 });
  const Sp = (key, o = {}) => ({ geo: place(new THREE.SphereGeometry(1, o.w || 16, o.h || 12), o), key, ol: o.ol ?? 1 });
  const Rb = (key, w, h, d, r, o = {}) => ({ geo: place(rbox(w, h, d, r), o), key, ol: o.ol ?? 1 });
  const Sw = (key, path, hw, hh, ref, o = {}) => ({ geo: sweep(path, hw, hh, ref, o.sides || 8), key, ol: o.ol ?? 0.5 });

  function emit(bone, parts) {                           // gabung per material + satu mesh outline (inverted hull)
    const by = {}, ol = [];
    for (const p of parts) { (by[p.key] = by[p.key] || []).push(p.geo); if (p.ol > 0) ol.push(outlineGeo(p.geo, p.ol)); }
    for (const k in by) { const g = merge(by[k]); ds.push(g); bone.add(new THREE.Mesh(g, M(k))); }
    if (ol.length) { const g = merge(ol); ds.push(g); bone.add(new THREE.Mesh(g, OUT)); }
  }
  const P = (parent, x, y, z, order) => { const g = new THREE.Group(); g.position.set(x, y, z); if (order) g.rotation.order = order; parent.add(g); return g; };

  const cm = new THREE.Group(); cm.position.y = CM_Y; cm.rotation.order = 'YXZ';
  const pelvis = P(cm, 0, HIP_Y - CM_Y, 0, 'YXZ');

  /* ---- pinggul ---- */
  emit(pelvis, F
    ? [Lv([[0, -0.07], [0.125, -0.07], [0.15, 0], [0.148, 0.1], [0, 0.1]], 'navy', { s: [1, 1, 0.72] })]
    : [Lv([[0, -0.07], [0.145, -0.07], [0.165, 0], [0.158, 0.1], [0, 0.1]], 'navy', { s: [1, 1, 0.74] }),
      Lv([[0.158, 0.085], [0.168, 0.09], [0.168, 0.128], [0.158, 0.133]], 'belt', { s: [1, 1, 0.74], seg: 24 }),
      // gesper logam: bingkai perak + lubang gelap + lidah
      Rb('silver', 0.066, 0.05, 0.014, 0.008, { p: [0, 0.108, -0.127], ol: 0.45 }),
      Rb('belt', 0.04, 0.03, 0.016, 0.004, { p: [0, 0.108, -0.129], ol: 0 }),
      Rb('silver', 0.006, 0.034, 0.012, 0.002, { p: [0.006, 0.108, -0.132], ol: 0 }),
      // kelokan ikat pinggang (belt loop)
      Rb('belt', 0.016, 0.052, 0.014, 0.004, { p: [-0.085, 0.108, -0.1], r: [0, 0.55, 0], ol: 0.3 }),
      Rb('belt', 0.016, 0.052, 0.014, 0.004, { p: [0.085, 0.108, -0.1], r: [0, -0.55, 0], ol: 0.3 })]);

  /* ---- sepatu: sneaker chunky putih, aksen navy, sol tebal, tali ---- */
  const shoe = () => {
    const parts = [
      Rb('sole', 0.13, 0.046, 0.3, 0.021, { p: [0, -0.057, -0.07] }),                      // midsole tebal
      Rb('soleD', 0.126, 0.012, 0.292, 0.005, { p: [0, -0.077, -0.07], ol: 0 }),            // outsole
      Sp('sole', { p: [0, -0.008, -0.06], s: [0.062, 0.054, 0.132], w: 20 }),               // badan atas
      Sp('sole', { p: [0, -0.03, -0.15], s: [0.058, 0.042, 0.068] }),                        // ujung (toe cap)
      Sp('navy', { p: [0, -0.012, 0.052], s: [0.062, 0.05, 0.042], ol: 0.6 }),               // tumit (heel counter)
      Sp('navy', { p: [0.056, -0.018, -0.045], s: [0.014, 0.036, 0.08], ol: 0.3 }),           // panel samping
      Sp('navy', { p: [-0.056, -0.018, -0.045], s: [0.014, 0.036, 0.08], ol: 0.3 }),
      Lv([[0.05, -0.012], [0.066, -0.006], [0.066, 0.03], [0.052, 0.036]], 'navy', { p: [0, 0.0, 0.016], seg: 16, ol: 0.5 }),   // kerah pergelangan
      Rb('sole', 0.05, 0.075, 0.016, 0.006, { p: [0, 0.03, -0.045], r: [-0.55, 0, 0], ol: 0.45 }),  // lidah sepatu
      Rb('navy', 0.044, 0.02, 0.014, 0.005, { p: [0, 0.062, -0.058], r: [-0.55, 0, 0], ol: 0.4 })];
    for (let i = 0; i < 3; i++) {                                                           // tali menyilang
      const z = -0.045 - i * 0.034, y = 0.04 - i * 0.002 - (i === 2 ? 0.0 : 0);
      parts.push(Rb('sole', 0.074, 0.009, 0.013, 0.004, { p: [0, y + 0.012, z], r: [0, i % 2 ? 0.2 : -0.2, 0], ol: 0.35 }));
    }
    parts.push(Sp('sole', { p: [-0.016, 0.054, -0.03], s: [0.014, 0.01, 0.009], ol: 0.35 }), Sp('sole', { p: [0.016, 0.054, -0.03], s: [0.014, 0.01, 0.009], ol: 0.35 }));
    return parts;
  };

  /* ---- kaki ---- */
  const trouserMod = (a, t) => 1 + 0.03 * Math.exp(-Math.pow(a - Math.PI, 2) / 0.02) + (t < 0.4 ? 0.016 * (1 - t / 0.4) * Math.sin(6 * a + 1) : 0);
  const MP_HIP = [[0, -0.38], [0.102, -0.38], [0.108, -0.2], [0.114, -0.04], [0.108, 0.03], [0, 0.04]];
  const MP_KNEE = [[0.09, -0.405], [0.114, -0.4], [0.109, -0.372], [0.098, -0.3], [0.1, -0.15], [0.102, 0], [0, 0.01]];
  const strip = (prof, y0, y1, sx) => {                  // jahitan samping celana (biru terang)
    const path = []; for (let i = 0; i <= 7; i++) { const y = lerp(y0, y1, i / 7); path.push(V(sx * (rAt(prof, y) + 0.001), y, 0)); }
    return Sw('navyHi', path, () => 0.006, () => 0.004, (p, o) => o.set(sx, 0, 0), { sides: 6, ol: 0 });
  };
  const leg = sx => {
    const hip = P(pelvis, sx * 0.1, 0, 0), knee = P(hip, 0, -LU, 0), ankle = P(knee, 0, -LL, 0);
    if (F) {
      emit(hip, [Lv([[0, -0.38], [0.064, -0.38], [0.072, -0.3], [0.083, -0.16], [0.088, -0.04], [0.082, 0.02], [0, 0.03]], 'skin'), Sp('skin', { s: 0.084, ol: 0.5 })]);
      emit(knee, [Sp('skin', { s: 0.064, ol: 0.5 }),
        Lv([[0, -0.38], [0.04, -0.38], [0.044, -0.34], [0.06, -0.2], [0.066, -0.08], [0.064, 0], [0, 0.01]], 'skin'),
        // kaus kaki putih setinggi betis + manset berusuk
        Lv([[0.047, -0.378], [0.054, -0.34], [0.062, -0.27], [0.069, -0.2], [0.071, -0.17]], 'shirt', { seg: 16 }),
        Lv([[0.071, -0.17], [0.079, -0.172], [0.08, -0.2], [0.073, -0.208]], 'shirt', { seg: 16, ol: 0.55 }),
        Lv([[0.069, -0.215], [0.073, -0.217], [0.073, -0.222], [0.069, -0.224]], 'sole', { seg: 16, ol: 0.2 }),
        Lv([[0.067, -0.235], [0.071, -0.237], [0.071, -0.242], [0.067, -0.244]], 'sole', { seg: 16, ol: 0.2 })]);
    } else {
      emit(hip, [Lv(MP_HIP, 'navy', { s: [1, 1, 0.92], seg: 28, mod: trouserMod }), Sp('navy', { s: 0.108, ol: 0.5 }), strip(MP_HIP, -0.37, 0.0, sx)]);
      emit(knee, [Sp('navy', { s: [0.102, 0.1, 0.095], ol: 0.5 }),
        Lv(MP_KNEE, 'navy', { s: [1, 1, 0.95], seg: 28, mod: trouserMod }), strip(MP_KNEE, -0.385, -0.02, sx)]);
    }
    emit(ankle, shoe());
    return { hip, knee, ankle };
  };
  const legL = leg(-1), legR = leg(1);

  /* ---- badan ---- */
  const TP = F ? TORSO_F : TORSO_M, TZ = F ? 0.68 : 0.7;
  const surfZ = (x, y) => -TZ * Math.sqrt(Math.max(rAt(TP, y) ** 2 - x * x, 0));        // z permukaan depan badan
  const torso = P(pelvis, 0, 0.08, 0, 'YXZ');
  const strapRef = (p, o) => { const r = rAt(TP, p.y), r2 = rAt(TP, p.y + 0.004), dr = (r2 - r) / 0.004; o.set(p.x, -r * dr, p.z / (TZ * TZ)).normalize(); };
  const strapPath = sx => {                               // dari punggung atas → lewat bahu → turun ke dada depan
    const xs = F ? 0.105 : 0.115; let yTop = 0.49;
    for (let y = 0.4; y <= 0.49; y += 0.0005) if (rAt(TP, y) < Math.abs(xs)) { yTop = y; break; }
    const pts = [], h = 0.012;
    const add = (x, y, front) => { const z = front ? surfZ(x, y) : -surfZ(x, y), q = V(x, y, z), n = V(0, 0, 0); strapRef(q, n); q.addScaledVector(n, h + 0.002); pts.push(q); };
    for (const d of [0.1, 0.07, 0.045, 0.025, 0.01]) add(sx * xs, yTop - d, false);
    add(sx * xs, yTop - 0.001, true);
    pts.splice(pts.length - 1, 1, V(sx * xs, yTop + h + 0.002, 0));
    [0.012, 0.03, 0.055, 0.09, 0.13, 0.18, 0.24, 0.3].forEach((d, i) => add(sx * (xs + 0.006 * i), yTop - d, true));
    return pts;
  };
  const strap = sx => Sw('pack', strapPath(sx), u => 0.028 * (u > 0.93 ? lerp(1, 0.6, (u - 0.93) / 0.07) : 1), () => 0.011, strapRef, { sides: 10, ol: 0.45 });
  const placeOn = (x, y, lift = 0.004) => {
    const z = surfZ(x, y) - lift, zz = surfZ(x + 0.004, y) - surfZ(x - 0.004, y);
    return { p: [x, y, z], ry: Math.PI + Math.atan2(zz, 0.008) };
  };
  const torsoParts = [
    Lv(TP, 'shirt', { s: [1, 1, TZ], seg: 28 }),
    strap(-1), strap(1)];
  // placket + kancing
  { const x = 0; for (const y of [0.34, 0.26, 0.18, 0.1]) torsoParts.push(Sp('shirt', { p: [x, y, surfZ(0, y) - 0.003], s: [0.011, 0.011, 0.006], ol: 0.3 })); }
  torsoParts.push(Rb('shirt', 0.004, 0.46, 0.004, 0.0015, { p: [0.0, 0.2, surfZ(0, 0.2) - 0.0015], ol: 0 }));
  emit(torso, torsoParts);

  /* ---- kerah lipat ---- */
  const collarY = 0.488, collarZ = surfZ(0, collarY);
  emit(torso, [
    Lv([[0.064, 0.468], [0.088, 0.484], [0.086, 0.528], [0.07, 0.524]], 'shirt', { seg: 20, ol: 0.55 }),                           // pita kerah (berdiri)
    Sp('shirt', { p: [-0.056, collarY + 0.014, collarZ - 0.008], s: [0.066, 0.011, 0.05], r: [-0.55, 0.35, 0.5], ol: 0.55 }),      // kelepak kiri
    Sp('shirt', { p: [0.056, collarY + 0.014, collarZ - 0.008], s: [0.066, 0.011, 0.05], r: [-0.55, -0.35, -0.5], ol: 0.55 }),     // kelepak kanan
    Sp('shirt', { p: [-0.07, collarY + 0.028, -collarZ * 0.3], s: [0.04, 0.012, 0.05], r: [0.2, 0.2, 0.4], ol: 0.45 }),
    Sp('shirt', { p: [0.07, collarY + 0.028, -collarZ * 0.3], s: [0.04, 0.012, 0.05], r: [0.2, -0.2, -0.4], ol: 0.45 })]);

  /* ---- lengan ---- */
  const arm = sx => {
    const sh = P(torso, sx * G.shoulderX, 0.42, 0), el = P(sh, 0, -0.26, 0), wr = P(el, 0, -0.25, 0);
    emit(sh, [Sp('shirt', { s: 0.084, ol: 0.7 }),
      Lv([[0.1, -0.155], [0.096, -0.14], [0.094, -0.07], [0.09, 0.03], [0.07, 0.075], [0, 0.08]], 'shirt', { seg: 16 }),
      Lv([[0.099, -0.158], [0.105, -0.156], [0.105, -0.146], [0.096, -0.143]], 'shirt', { seg: 16, ol: 0.5 }),                 // lipatan ujung lengan
      Lv([[0, -0.27], [0.046, -0.27], [0.049, -0.15], [0.054, -0.05], [0.05, 0.03], [0, 0.04]], 'skin', { seg: 14 })]);
    emit(el, [Sp('skin', { s: 0.05, ol: 0.5 }), Lv([[0, -0.25], [0.036, -0.25], [0.04, -0.2], [0.047, -0.1], [0.05, -0.02], [0, 0]], 'skin', { seg: 14 })]);
    emit(wr, [Sp('skin', { p: [0, -0.05, 0], s: [0.052, 0.06, 0.056], w: 14 }),                     // telapak
      Sp('skin', { p: [0, -0.095, -0.012], s: [0.046, 0.034, 0.04], w: 14, ol: 0.5 }),               // jari (kepalan)
      Sp('skin', { p: [sx * 0.004, -0.04, -0.05], s: [0.02, 0.03, 0.022], ol: 0.5 })]);              // ibu jari
    return { sh, el, wr };
  };
  const armL = arm(-1), armR = arm(1);

  /* ---- leher jenjang + kepala + telinga + tempelan wajah ---- */
  const neck = P(torso, 0, 0.49, 0);
  emit(neck, [Lv([[0.046, -0.04], [0.042, 0.02], [0.04, 0.08], [0.04, 0.1], [0, 0.1]], 'skin', { seg: 14, ol: 0.5 })]);
  const head = P(neck, 0, 0.072, 0, 'YXZ');
  const earP = sx => [Sp('skin', { p: [sx * R * 0.985, R * 0.93, 0.004], s: [0.03, 0.054, 0.04], ol: 0.55 }),
    Sp('ear', { p: [sx * R * 1.0, R * 0.93, 0.002], s: [0.016, 0.034, 0.024], ol: 0 })];
  emit(head, [{ geo: place(deform(new THREE.SphereGeometry(1, 30, 22), R, G), { p: [0, R, 0] }), key: 'skin', ol: 1 }, ...earP(-1), ...earP(1)]);

  const faces = {};
  for (const e of ['smile', 'open', 'focus', 'ouch']) { faces[e] = opts.faceTexture(e, F); ds.push(faces[e]); }
  faces.idle = faces.smile;
  const faceMat = new THREE.MeshBasicMaterial({ map: faces.smile, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const dphi = 1.5, dth = 1.35, th0 = G.eyeTheta - 0.45 * dth;                 // mata ≈ 45% tinggi tempelan
  const faceGeo = place(deform(new THREE.SphereGeometry(1, 24, 18, Math.PI * 1.5 - dphi / 2, dphi, th0, dth), R, G, 1.007), { p: [0, R, 0] });
  ds.push(faceMat, faceGeo);
  const face = new THREE.Mesh(faceGeo, faceMat); face.renderOrder = 2; head.add(face);

  /* ---- rambut: tempurung + helai melengkung (koordinat bola di kepala) ---- */
  const hair = P(head, 0, R, 0);                                              // pivot di pusat kepala
  const HP = (az, el, lf) => { const ce = Math.cos(el); return V(R * lf * ce * Math.sin(az), R * lf * Math.sin(el), -R * G.zS * lf * ce * Math.cos(az)); };
  const headRef = (p, o) => o.set(p.x / (R * R), p.y / (R * R), p.z / Math.pow(R * G.zS, 2)).normalize();
  /** helai: 3 titik kontrol [azimut, elevasi, angkat]; lebar w, meruncing ke ujung */
  const lock = (c0, c1, c2, w, key = 'hair', o = {}) => {
    const N = o.n || 9, path = [];
    for (let i = 0; i <= N; i++) { const t = i / N; path.push(HP(bez(c0[0], c1[0], c2[0], t), bez(c0[1], c1[1], c2[1], t), bez(c0[2], c1[2], c2[2], t))); }
    const th = o.th ?? 0.8;
    return Sw(key, path, u => w * Math.pow(1 - u, 0.75) + 0.0008, u => w * th * (1 - 0.5 * u) * Math.pow(1 - u, 0.35) + 0.0006, headRef, { sides: o.sides || 7, ol: o.ol ?? 0.5 });
  };
  const cap = { geo: place(new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, G.hairTheta), { p: [0, 0.01, 0.015], s: [R * (F ? 1.08 : 1.12), R * (F ? 1.06 : 1.1), R * (F ? 1.1 : 1.13)] }), key: 'hair', ol: 1 };
  const pony = [];

  if (F) {
    const hp = [cap, Sp('hair', { p: [0, -0.03, R * 0.26], s: [R * 1.03, R * 0.95, R * 0.84] })];
    // poni berlapis, terbelah sedikit ke kiri
    const bangs = [[-1.0, 0.1, 0.03, -0.42], [-0.82, 0.28, 0.034, -0.32], [-0.58, 0.38, 0.032, -0.22], [-0.34, 0.43, 0.028, -0.12], [-0.1, 0.45, 0.024, -0.04],
      [0.14, 0.43, 0.028, 0.08], [0.38, 0.4, 0.032, 0.18], [0.64, 0.32, 0.034, 0.28], [0.92, 0.18, 0.03, 0.4]];
    for (const [ta, te, w, ra] of bangs) hp.push(lock([ra, 1.18, 1.13], [(ra + ta) / 2 + 0.04 * Math.sign(ta), (1.18 + te) / 2 + 0.07, 1.12], [ta, te, 1.065], w));
    // helai samping membingkai wajah (telinga tetap terlihat)
    for (const s of [-1, 1]) {
      hp.push(lock([s * 0.95, 0.95, 1.1], [s * 1.24, 0.25, 1.13], [s * 1.18, -0.58, 1.08], 0.04));
      hp.push(lock([s * 0.9, 0.7, 1.12], [s * 1.04, 0.1, 1.15], [s * 0.98, -0.38, 1.08], 0.03));
      hp.push(lock([s * 1.35, 0.85, 1.1], [s * 1.5, 0.55, 1.15], [s * 1.55, 0.36, 1.1], 0.04));            // di atas telinga
    }
    // lapisan belakang (bergerigi di tengkuk)
    for (let k = 0; k < 9; k++) {
      const az = 2.1 + k * 0.27, ear = Math.abs(az - Math.PI * 0.5) < 0.2 || Math.abs(az - Math.PI * 1.5) < 0.0;
      hp.push(lock([az, 0.95, 1.11], [az + 0.08, 0.2, 1.12], [az + 0.04 * (k % 2 ? 1 : -1), -0.42 - 0.16 * rnd(), 1.12 + 0.05 * rnd()], 0.05));
    }
    // highlight hangat
    for (const [a, e0, e1, w] of [[-0.45, 1.25, 0.7, 0.02], [0.2, 1.3, 0.75, 0.022], [0.7, 1.15, 0.62, 0.02], [-0.95, 1.0, 0.45, 0.018], [1.3, 0.95, 0.4, 0.018]])
      hp.push(lock([a * 0.5, e0, 1.14], [a * 0.8, (e0 + e1) / 2 + 0.08, 1.15], [a, e1, 1.115], w, 'hairHi', { ol: 0 }));
    emit(hair, hp);

    // kuncir kuda tinggi, bervolume & bergelombang: busur tetap + 3 ruas berpegas
    const root = P(hair, 0, R * 0.68, R * 0.8, 'YXZ'); let parent;
    const rad = [0.088, 0.082, 0.068], lens = [0.2, 0.19, 0.17];
    const outRef = (p, o) => { o.set(p.x, 0, p.z); if (o.lengthSq() < 1e-8) o.set(0, 0, 1); o.normalize(); };
    const arch = [];
    for (const dx of [0, -0.034, 0.034]) arch.push(Sw('hair', [V(dx * 0.4, -0.03, -0.005), V(dx * 0.7, 0.025, 0.04), V(dx, 0.055, 0.1), V(dx, 0.055, 0.125)], () => 0.05, () => 0.042, (p, o) => o.set(0, 1, 0.3).normalize(), { sides: 9, ol: 0.6 }));
    emit(root, [Sp('hair', { p: [0, -0.01, 0], s: 0.075, ol: 0.6 }), Lv([[0.07, -0.03], [0.086, -0.02], [0.086, 0.016], [0.072, 0.024]], 'gold', { seg: 14, ol: 0.55 }), ...arch]);
    parent = P(root, 0, 0.055, 0.125, 'YXZ');
    for (let i = 0; i < 3; i++) {
      const seg = P(parent, 0, i ? -lens[i - 1] : 0, 0, 'YXZ'), l = lens[i], r = rad[i], parts = [];
      const wave = (a, t) => 1 + 0.14 * Math.sin(3 * a + i * 1.7) * (0.4 + 0.6 * (1 - t));
      parts.push(Lv([[0.012, -l], [r * 0.45, -l * 0.92], [r * 0.95, -l * 0.5], [r * 1.05, -0.02], [r * 0.8, 0.008], [0, 0.016]], i % 2 ? 'hairHi' : 'hair', { seg: 16, mod: wave }), Sp('hair', { s: r * 0.98, ol: 0.6 }));
      for (let k = 0; k < 4; k++) {                                            // helai-helai yang mengembang & melengkung di ujung
        const th = k * Math.PI / 2 + i * 0.7, cx = Math.cos(th), cz = Math.sin(th), fl = (i === 2 ? 1.6 : 1) * (0.9 + 0.4 * rnd());
        parts.push(Sw(k % 2 ? 'hairHi' : 'hair', [V(cx * r * 0.4, -0.01, cz * r * 0.4), V(cx * r * 1.25, -l * 0.5, cz * r * 1.25), V(cx * r * (1.3 + 0.25 * fl) + 0.012 * fl, -l * 1.02, cz * r * (1.3 + 0.25 * fl))],
          u => r * 0.5 * Math.pow(1 - u, 0.8) + 0.001, u => r * 0.38 * Math.pow(1 - u, 0.5) + 0.001, outRef, { sides: 7, ol: 0.5 }));
      }
      emit(seg, parts); pony.push(seg); parent = seg;
    }
  } else {
    const hp = [cap, Sp('hair', { p: [0, -0.02, R * 0.22], s: [R * 1.06, R * 0.9, R * 0.82] }), Sp('hair', { p: [0, R * 0.72, R * 0.08], s: [R * 1.0, R * 0.52, R * 1.0] })];
    // poni acak-acakan menutup dahi bagian atas
    for (let i = 0; i < 9; i++) {
      const ta = -1.05 + i * 0.26 + (rnd() - 0.5) * 0.08, te = 0.3 + 0.12 * Math.sin(i * 1.3) + 0.08, ra = ta * 0.35;
      hp.push(lock([ra, 1.2, 1.16], [(ra + ta) / 2 + (rnd() - 0.5) * 0.1, (1.2 + te) / 2 + 0.1, 1.22], [ta + 0.06 * Math.sign(ta), te, 1.12 + 0.05 * rnd()], 0.036 + 0.006 * rnd()));
    }
    // helai atas mengembang melengkung (bukan kerucut kaku)
    for (let k = 0; k < 11; k++) {
      const az = k * (Math.PI * 2 / 11) + 0.3, dir = k % 2 ? 1 : -1;
      hp.push(lock([az, 1.28, 1.12], [az + 0.16 * dir, 1.04, 1.27], [az + 0.34 * dir, 0.78 - 0.1 * rnd(), 1.29], 0.048 + 0.008 * rnd()));
    }
    // lapisan samping & belakang (telinga tetap terlihat)
    for (let k = 0; k < 14; k++) {
      const az = 0.95 + k * ((Math.PI * 2 - 1.9) / 13), nearEar = (az > 1.3 && az < 1.85) || (az > 4.43 && az < 4.98);
      hp.push(lock([az, 0.88, 1.12], [az + 0.12, nearEar ? 0.62 : 0.25, 1.21], [az + 0.05, nearEar ? 0.4 : -0.22 - 0.22 * rnd(), 1.17 + 0.06 * rnd()], 0.052));
    }
    for (const s of [-1, 1]) hp.push(lock([s * 1.22, 0.32, 1.08], [s * 1.2, 0.0, 1.1], [s * 1.13, -0.3, 1.08], 0.03));      // cambang pendek
    // highlight hangat
    for (const [a, e0, e1, w] of [[-0.5, 1.3, 0.85, 0.022], [0.15, 1.3, 0.8, 0.024], [0.8, 1.2, 0.72, 0.022], [2.4, 1.2, 0.8, 0.022], [3.6, 1.25, 0.82, 0.022], [5.3, 1.2, 0.75, 0.02]])
      hp.push(lock([a, e0, 1.16], [a + 0.1, (e0 + e1) / 2, 1.28], [a + 0.24, e1, 1.305], w, 'hairHi', { ol: 0 }));
    emit(hair, hp);
  }

  /* ---- ransel: badan membulat, saku depan/samping, jahitan, tali bahu menyambung ke badan ---- */
  const pack = P(torso, 0, 0.4, 0.12);
  const pk = [
    Rb('pack', 0.34, 0.44, 0.17, 0.06, { p: [0, -0.14, 0.1], ol: 0.9 }),                         // badan utama
    Rb('packHi', 0.3, 0.05, 0.172, 0.022, { p: [0, 0.07, 0.1], ol: 0.5 }),                         // tutup atas
    Rb('packD', 0.26, 0.2, 0.06, 0.03, { p: [0, -0.22, 0.2], ol: 0.7 }),                           // saku depan
    Rb('packHi', 0.262, 0.012, 0.064, 0.005, { p: [0, -0.125, 0.2], ol: 0 }),                       // piping saku depan
    Rb('packD', 0.07, 0.22, 0.1, 0.03, { p: [-0.2, -0.2, 0.1], ol: 0.6 }), Rb('packD', 0.07, 0.22, 0.1, 0.03, { p: [0.2, -0.2, 0.1], ol: 0.6 }),   // saku samping
    Rb('packHi', 0.074, 0.01, 0.104, 0.004, { p: [-0.2, -0.1, 0.1], ol: 0 }), Rb('packHi', 0.074, 0.01, 0.104, 0.004, { p: [0.2, -0.1, 0.1], ol: 0 }),
    Rb('packD', 0.2, 0.012, 0.02, 0.004, { p: [0, -0.02, 0.19], ol: 0 }),                           // garis ritsleting atas
    Sw('packD', [V(-0.045, 0.1, 0.08), V(-0.04, 0.145, 0.1), V(0.04, 0.145, 0.1), V(0.045, 0.1, 0.08)], () => 0.011, () => 0.009, (p, o) => o.set(0, 1, 0), { sides: 6, ol: 0.5 })];  // handle
  if (!F) pk.push(Rb('packD', 0.046, 0.22, 0.016, 0.006, { p: [-0.075, -0.1, 0.2], ol: 0.4 }), Rb('packD', 0.046, 0.22, 0.016, 0.006, { p: [0.075, -0.1, 0.2], ol: 0.4 }),
    Rb('silver', 0.034, 0.03, 0.02, 0.006, { p: [-0.075, -0.17, 0.212], ol: 0.4 }), Rb('silver', 0.034, 0.03, 0.02, 0.006, { p: [0.075, -0.17, 0.212], ol: 0.4 }));
  else pk.push(Rb('silver', 0.04, 0.012, 0.014, 0.004, { p: [0, -0.15, 0.234], ol: 0.35 }), Rb('packHi', 0.1, 0.01, 0.066, 0.004, { p: [0, -0.31, 0.2], ol: 0 }));
  emit(pack, pk);

  /* ---- dasi (laki-laki) / pita kupu-kupu (perempuan): ikut pegas group `tie` ---- */
  const tieY = F ? 0.45 : 0.46, tieZ = surfZ(0, tieY) - 0.01;
  const tie = P(torso, 0, tieY, tieZ);
  if (F) {
    const wing = sx => [
      Sp('navy', { p: [sx * 0.085, 0.002, 0.004], s: [0.082, 0.052, 0.022], r: [0, 0, -sx * 0.14], ol: 0.6 }),
      Sp('navyHi', { p: [sx * 0.09, 0.012, -0.012], s: [0.05, 0.016, 0.006], r: [0, 0, -sx * 0.2], ol: 0 }),     // lipatan terang
      Sp('navyD', { p: [sx * 0.07, -0.01, -0.014], s: [0.045, 0.02, 0.006], r: [0, 0, -sx * 0.1], ol: 0 })];     // lipatan gelap
    const tail = sx => Sw('navy', [V(sx * 0.016, -0.015, 0), V(sx * 0.03, -0.065, 0.004), V(sx * 0.052, -0.125, 0.012)], u => 0.02 + 0.014 * u, () => 0.007, (p, o) => o.set(0, 0, -1), { sides: 6, ol: 0.5 });
    emit(tie, [Rb('navy', 0.05, 0.05, 0.034, 0.015, { p: [0, 0, -0.002], ol: 0.6 }), ...wing(-1), ...wing(1), tail(-1), tail(1)]);
  } else {
    const path = [], N = 10; for (let i = 0; i <= N; i++) { const t = i / N, y = tieY - 0.03 - 0.3 * t; path.push(V(0, y - tieY, surfZ(0, y) - tieZ - 0.012)); }
    emit(tie, [Sp('navy', { s: [0.042, 0.036, 0.032], ol: 0.6 }), Sp('navyHi', { p: [-0.012, 0.006, -0.026], s: [0.012, 0.014, 0.006], ol: 0 }),
      Sw('navy', path, u => (u < 0.82 ? lerp(0.016, 0.04, u / 0.82) : lerp(0.04, 0.003, (u - 0.82) / 0.18)), () => 0.009, (p, o) => o.set(0, 0, -1), { sides: 8, ol: 0.55 })]);
    // lencana saku di dada kiri (−X): perisai kuning, aksen biru, alas gelap sebagai garis tepi
    const sh = new THREE.Shape(); sh.moveTo(-0.5, 0.5); sh.lineTo(0.5, 0.5); sh.lineTo(0.5, 0.0); sh.quadraticCurveTo(0.5, -0.3, 0, -0.55); sh.quadraticCurveTo(-0.5, -0.3, -0.5, 0); sh.closePath();
    const shield = (sx_, sy_, sz_) => new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 8 }).scale(sx_, sy_, sz_);
    const bp = placeOn(-0.078, 0.275, 0.001);
    emit(torso, [
      { geo: place(shield(0.062, 0.07, 0.006), { p: [bp.p[0], bp.p[1] + 0.004, bp.p[2] + 0.002], r: [0, bp.ry, 0] }), key: 'belt', ol: 0 },
      { geo: place(shield(0.052, 0.06, 0.008), { p: [bp.p[0], bp.p[1] + 0.003, bp.p[2] - 0.002], r: [0, bp.ry, 0] }), key: 'gold', ol: 0 },
      { geo: place(shield(0.028, 0.034, 0.008), { p: [bp.p[0], bp.p[1] - 0.001, bp.p[2] - 0.006], r: [0, bp.ry, 0] }), key: 'blue', ol: 0 },
      Sp('gold', { p: [bp.p[0], bp.p[1] + 0.006, bp.p[2] - 0.012], s: [0.009, 0.009, 0.004], ol: 0 })]);
  }

  /* ---- rok lipit: lipatan tajam menguat ke arah hem, hem bergelombang, dua sisi ---- */
  let skirt = null;
  if (F) {
    skirt = P(pelvis, 0, 0.03, 0);
    const N = 18, tri = x => (2 / Math.PI) * Math.asin(Math.sin(x));
    const pleat = (a, t) => { const v = tri(a * N), w = Math.pow(1 - t, 1.1); return 1 + 0.085 * w * Math.sign(v) * Math.pow(Math.abs(v), 0.7); };
    const hemY = (a, t) => -0.014 * Math.pow(1 - t, 3) * (0.5 + 0.5 * Math.sin(N * a + 1));
    emit(skirt, [
      Lv([[0.28, -0.208], [0.268, -0.18], [0.24, -0.13], [0.205, -0.07], [0.172, -0.01], [0.158, 0.04]], 'skirt', { s: [1, 1, 0.9], seg: 72, mod: pleat, modY: hemY }),
      Lv([[0.27, -0.214], [0.286, -0.212], [0.288, -0.2], [0.275, -0.197]], 'skirt', { s: [1, 1, 0.9], seg: 72, mod: a => pleat(a, 0), modY: a => hemY(a, 0), ol: 0.8 }),
      Lv([[0.152, 0.0], [0.162, 0.01], [0.162, 0.085], [0.152, 0.09]], 'navyD', { s: [1, 1, 0.78], seg: 28, ol: 0.6 })]);
  }

  return { cm, pelvis, torso, neck, head, hair, face, faceMat, faces, pack, tie, skirt, pony,
    hipL: legL.hip, hipR: legR.hip, kneeL: legL.knee, kneeR: legR.knee, ankleL: legL.ankle, ankleR: legR.ankle,
    shL: armL.sh, shR: armR.sh, elL: armL.el, elR: armR.el, wrL: armL.wr, wrR: armR.wr };
}
