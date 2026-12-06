/**
 * public/js/utils/geo.js
 * Helper kecil dipakai coin.js, questionBox.js, obstacles.js:
 *  - part/box/cyl/ball + bake(): gabung banyak bentuk jadi 1 BufferGeometry ber-vertex-color
 *    (1 draw call), dengan outline navy tebal via "inverted hull" (ol > 0).
 *  - playerBox(): AABB pemain dari status {x,y,z,isJumping,isRolling}.
 */
import * as THREE from 'three';

export const NAVY = 0x101B35;
export const PLAYER_Z = 2.7;

const _o = new THREE.Object3D(), _n = new THREE.Vector3(), _c = new THREE.Color(), _s = new THREE.Vector3();
const _navy = new THREE.Color(NAVY);
const LIGHT = new THREE.Vector3(-0.35, 0.85, 0.45).normalize();

/**
 * @param o.p posisi [x,y,z]  o.r rotasi [x,y,z]  o.s skala [x,y,z]
 * @param o.ol tebal outline (unit dunia)  o.olColor warna outline (default navy)
 * @param o.flat true = tanpa shading normal (warna apa adanya)
 * @param o.tint fn(indeksSegitiga)=>hex  warna per segitiga (butuh geometri non-indexed / akan dikonversi)
 * @param o.hullOnly true = hanya outline, tanpa bentuk terlihat
 */
export function part(geo, color, o = {}) {
  _o.position.set(...(o.p || [0, 0, 0]));
  _o.rotation.set(...(o.r || [0, 0, 0]));
  _o.scale.set(...(o.s || [1, 1, 1]));
  _o.updateMatrix();
  return { geo, color, m: _o.matrix.clone(), ol: o.ol || 0, olColor: o.olColor ?? null, flat: !!o.flat, tint: o.tint || null, hullOnly: !!o.hullOnly };
}
export const box = (w, h, d, color, o) => part(new THREE.BoxGeometry(w, h, d), color, o);
export const cyl = (rt, rb, h, color, o, seg = 10) => part(new THREE.CylinderGeometry(rt, rb, h, seg), color, o);
export const ball = (r, color, o, detail = 1) => part(new THREE.IcosahedronGeometry(r, detail), color, o);

export function bake(parts) {
  const pos = [], col = [];
  const add = (p, hull) => {
    let m = p.m;
    if (hull) {
      p.geo.computeBoundingBox(); p.geo.boundingBox.getSize(_s);
      const k = a => (a > 1e-4 ? (a + 2 * p.ol) / a : 1);
      m = p.m.clone().multiply(new THREE.Matrix4().makeScale(k(_s.x), k(_s.y), k(_s.z)));
    }
    const src = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    src.applyMatrix4(m);
    const P = src.attributes.position, N = src.attributes.normal, n = P.count;
    const vp = new Array(n * 3), vc = new Array(n * 3);
    for (let i = 0; i < n; i++) {
      vp[i * 3] = P.getX(i); vp[i * 3 + 1] = P.getY(i); vp[i * 3 + 2] = P.getZ(i);
      const c = hull ? (p.olColor != null ? _c.setHex(p.olColor) : _navy) : _c.setHex(p.tint ? p.tint((i / 3) | 0) : p.color);
      let l = 1;
      if (!hull && !p.flat && N) { _n.fromBufferAttribute(N, i); l = 0.62 + 0.38 * Math.max(0, _n.dot(LIGHT)); }
      vc[i * 3] = c.r * l; vc[i * 3 + 1] = c.g * l; vc[i * 3 + 2] = c.b * l;
    }
    if (hull) {                                  // balik winding → hanya sisi dalam yang tampil (siluet outline)
      for (let t = 0; t < n; t += 3) for (let k = 0; k < 3; k++) {
        const a = (t + 1) * 3 + k, b = (t + 2) * 3 + k;
        let x = vp[a]; vp[a] = vp[b]; vp[b] = x;
        x = vc[a]; vc[a] = vc[b]; vc[b] = x;
      }
    }
    for (let i = 0; i < vp.length; i++) { pos.push(vp[i]); col.push(vc[i]); }
    src.dispose();
  };
  for (const p of parts) {
    if (p.ol > 0) add(p, true);
    if (!p.hullOnly) add(p, false);
    p.geo.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Material vertex-color tanpa tone mapping (warna persis seperti acuan). */
export const makePropMaterial = () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

/**
 * AABB pemain.
 * player: { x, y, z, lane, isJumping, isRolling }.  y = tinggi kaki dari tanah (opsional).
 * full=true → kolom vertikal penuh (untuk koin / kotak ? yang boleh diambil di ketinggian berapa pun).
 */
export function playerBox(player, out, { full = false, laneX = [-2.35, 0, 2.35] } = {}) {
  const x = player.x ?? laneX[player.lane ?? 1], z = player.z ?? PLAYER_Z;
  const y0 = full ? -1 : (player.y ?? (player.isJumping ? 1.0 : 0));
  const h = full ? 6 : (player.isRolling ? 0.9 : 1.7);
  out.min.set(x - 0.38, y0, z - 0.4);
  out.max.set(x + 0.38, y0 + h, z + 0.4);
  return out;
}

export function disposeAll(list) { list.forEach(d => d && d.dispose && d.dispose()); }
