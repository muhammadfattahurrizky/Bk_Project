/**
 * public/js/entities/coin.js  (acuan: hud-coin.png)
 *
 *   const coins = createCoins({ laneX, onCollect(info){...} });
 *   scene.add(coins.group);
 *   coins.spawn(lane, {z, y});            // 1 koin di jalur 0..2
 *   coins.spawnLine(lane, 3, 1.6);        // barisan koin searah -Z
 *   coins.update(dt, speed, player);      // player = {x,y,z,lane,isJumping,isRolling}
 *   coins.reset(); coins.dispose();
 *
 * Koin = 1 geometri vertex-color (1 draw call): sisi bergerigi oranye-emas, rim timbul,
 * alur dalam, bintang 5 sudut tebal di kedua sisi, outline navy. Pool objek, tanpa alokasi per frame.
 * createSparkles() juga diekspor (dipakai questionBox.js).
 */
import * as THREE from 'three';
import { part, bake, makePropMaterial, playerBox, disposeAll } from '../utils/geo.js';

const R = 0.46, T = 0.16;          // radius & ketebalan koin

function starShape(outer, inner) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? inner : outer;
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  s.closePath();
  return s;
}

function coinParts() {
  const parts = [];
  // sisi bergerigi: 28 segmen emas/oranye bergantian
  const edge = new THREE.CylinderGeometry(R, R, T, 28, 1, true);
  edge.rotateX(Math.PI / 2);
  parts.push(part(edge, 0xFFB41A, { tint: t => ((t >> 1) % 2 ? 0xE8780A : 0xFFB41A) }));
  // outline navy seluruh koin
  parts.push(part(new THREE.CylinderGeometry(R, R, T, 28), 0, { r: [Math.PI / 2, 0, 0], ol: 0.04, hullOnly: true }));
  for (const s of [1, -1]) {
    const zf = s * T / 2, rot = s > 0 ? [0, 0, 0] : [0, Math.PI, 0];
    parts.push(part(new THREE.CircleGeometry(R - 0.004, 32), 0xFFD52A, { p: [0, 0, zf + s * 0.002], r: rot, flat: true }));
    parts.push(part(new THREE.RingGeometry(R * 0.70, R * 0.76, 32), 0xE59A00, { p: [0, 0, zf + s * 0.004], r: rot, flat: true }));   // alur dalam
    parts.push(part(new THREE.TorusGeometry(R * 0.89, 0.034, 6, 32), 0xFFEE7A, { p: [0, 0, zf + s * 0.012], r: rot, flat: true }));    // rim timbul
    const star = new THREE.ExtrudeGeometry(starShape(0.25, 0.115), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
    star.translate(0, 0, -0.015);
    parts.push(part(star, 0xFFE35A, { p: [0, 0, zf + s * 0.03], r: rot, flat: true, ol: 0.016, olColor: 0xC46A00 }));                   // bintang tebal
  }
  return parts;
}

/* ---------------- Partikel kilau (sprite aditif, pool) ---------------- */
export function createSparkles(o = {}) {
  const colors = o.colors || [0xFFD52A, 0xFFF8E8], max = o.max ?? 48;
  const group = new THREE.Group(); group.name = 'sparkles';
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(32, 2);                       // bintang 4 sudut
  g.quadraticCurveTo(34, 30, 62, 32); g.quadraticCurveTo(34, 34, 32, 62);
  g.quadraticCurveTo(30, 34, 2, 32); g.quadraticCurveTo(30, 30, 32, 2); g.fill();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const mats = colors.map(c => new THREE.SpriteMaterial({ map: tex, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const free = [], live = [];
  for (let i = 0; i < max; i++) {
    const s = new THREE.Sprite(mats[i % mats.length]); s.visible = false; group.add(s);
    free.push({ s, v: new THREE.Vector3(), life: 0, max: 0.5, size: 0.3 });
  }
  function emit(x, y, z, opt = {}) {
    const n = opt.count ?? 8;
    for (let i = 0; i < n; i++) {
      const p = free.pop(); if (!p) return;
      const a = Math.random() * Math.PI * 2, sp = 1.4 + Math.random() * 2;
      p.v.set(Math.cos(a) * sp, 1 + Math.random() * 2.2, Math.sin(a) * sp * 0.5);
      p.max = p.life = 0.35 + Math.random() * 0.25; p.size = (opt.size ?? 0.3) * (0.7 + Math.random() * 0.6);
      p.s.material = mats[(Math.random() * mats.length) | 0];
      p.s.position.set(x, y, z); p.s.scale.setScalar(p.size); p.s.visible = true; live.push(p);
    }
  }
  function update(dt, speed = 0) {
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i]; p.life -= dt;
      if (p.life <= 0) { p.s.visible = false; free.push(p); live.splice(i, 1); continue; }
      p.v.y -= 5 * dt;
      p.s.position.x += p.v.x * dt; p.s.position.y += p.v.y * dt; p.s.position.z += p.v.z * dt + speed * dt;   // ikut bergeser bersama dunia
      p.s.scale.setScalar(p.size * (p.life / p.max));
    }
  }
  function reset() { while (live.length) { const p = live.pop(); p.s.visible = false; free.push(p); } }
  function dispose() { reset(); disposeAll(mats); tex.dispose(); group.removeFromParent(); }
  return { group, emit, update, reset, dispose };
}

/* ---------------- Sistem koin ---------------- */
export function createCoins(o = {}) {
  const laneX = o.laneX || [-2.35, 0, 2.35], zFar = o.zFar ?? -36, zRemove = o.zRemove ?? 6;
  const group = new THREE.Group(); group.name = 'coins';
  const geo = bake(coinParts()), mat = makePropMaterial();
  const sparkles = createSparkles({ colors: [0xFFD52A, 0xFFF8E8, 0xFFB000] });
  group.add(sparkles.group);

  const pool = [], active = [];
  const make = () => { const m = new THREE.Mesh(geo, mat); m.visible = false; group.add(m); return m; };
  for (let i = 0; i < (o.poolSize ?? 24); i++) pool.push(make());

  const pBox = new THREE.Box3(), cBox = new THREE.Box3(), _v = new THREE.Vector3(), _size = new THREE.Vector3(0.9, 0.9, 0.5);
  let t = 0;

  function spawn(lane, opt = {}) {
    const mesh = pool.pop() || make();
    const c = { mesh, lane, x: laneX[lane], y: opt.y ?? 1.35, z: opt.z ?? zFar, phase: opt.phase ?? Math.random() * 6.283 };
    mesh.visible = true; mesh.position.set(c.x, c.y, c.z); active.push(c);
    return c;
  }
  function spawnLine(lane, count = 3, spacing = 1.6, opt = {}) {
    for (let i = 0; i < count; i++) spawn(lane, { ...opt, z: (opt.z ?? zFar) - i * spacing, phase: i * 0.5 });
  }
  function release(i) { const c = active[i]; c.mesh.visible = false; pool.push(c.mesh); active.splice(i, 1); }

  function update(dt, speed = 10.8, player = {}) {
    t += dt;
    const dz = speed * dt;
    playerBox(player, pBox, { full: true, laneX });
    for (let i = active.length - 1; i >= 0; i--) {
      const c = active[i]; c.z += dz;
      const y = c.y + Math.sin(t * 4 + c.phase) * 0.14;                 // melayang
      c.mesh.position.set(c.x, y, c.z); c.mesh.rotation.y = t * 3 + c.phase;   // berputar
      cBox.setFromCenterAndSize(_v.set(c.x, y, c.z), _size);
      if (pBox.intersectsBox(cBox)) {
        sparkles.emit(c.x, y, c.z, { count: 9 });
        if (o.onCollect) o.onCollect({ lane: c.lane, x: c.x, y, z: c.z });
        release(i); continue;
      }
      if (c.z > zRemove) release(i);
    }
    sparkles.update(dt, speed);
  }
  function reset() { for (let i = active.length - 1; i >= 0; i--) release(i); sparkles.reset(); }
  function dispose() { reset(); sparkles.dispose(); geo.dispose(); mat.dispose(); group.removeFromParent(); }
  return { group, spawn, spawnLine, update, reset, dispose, count: () => active.length };
}
