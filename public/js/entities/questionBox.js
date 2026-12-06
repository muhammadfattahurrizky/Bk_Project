/**
 * public/js/entities/questionBox.js  (acuan: hud-question-box.png)
 *
 *   const boxes = createQuestionBoxes({ laneX, onHit(question, info){ openQuestion(question); }, onMiss(q){} });
 *   scene.add(boxes.group);
 *   boxes.spawn(lane, questionObject, { z });
 *   boxes.update(dt, speed, player);   // player = {x,y,z,lane,isJumping,isRolling}
 *   boxes.pendingCount();              // jumlah kotak aktif di lintasan
 *   boxes.reset(); boxes.dispose();
 *
 * Kubus biru elektrik, bingkai emas di 12 rusuk, 24 paku keling perak, "?" putih ber-outline navy
 * di 4 sisi tegak. Melayang + berputar pelan, bayangan blob di lantai, kilau saat disentuh.
 */
import * as THREE from 'three';
import { box, ball, bake, makePropMaterial, playerBox, disposeAll } from '../utils/geo.js';
import { createSparkles } from './coin.js';

const S = 0.9, T = 0.13, GOLD = 0xFFD52A, SILVER = 0xD9DEE8;

function sideTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 256);
  gr.addColorStop(0, '#3F95FF'); gr.addColorStop(0.55, '#1677FF'); gr.addColorStop(1, '#0F5BD6');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,.14)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(150, 0); g.lineTo(0, 150); g.closePath(); g.fill();   // kilau
  g.strokeStyle = '#0B49B0'; g.lineWidth = 6; g.strokeRect(22, 22, 212, 212);                                                         // panel dalam
  g.font = '900 190px "Arial Black", Nunito, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = 26; g.strokeStyle = '#101B35'; g.strokeText('?', 128, 138);                                                           // outline gelap
  g.fillStyle = '#0B3F9E'; g.fillText('?', 134, 144);                                                                                 // bayangan
  g.fillStyle = '#FFFFFF'; g.fillText('?', 128, 138);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function topTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#2F8BFF'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#5AA6FF'; g.fillRect(16, 16, 96, 96);
  g.strokeStyle = '#0B49B0'; g.lineWidth = 5; g.strokeRect(16, 16, 96, 96);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function frameParts() {
  const P = [], h = S / 2, L = S + T;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(box(T, L, T, GOLD, { p: [sx * h, 0, sz * h], ol: 0.035 }));   // 4 tiang tegak
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) P.push(box(L, T, T, GOLD, { p: [0, sy * h, sz * h], ol: 0.035 }));                           // rusuk sepanjang X
    for (const sx of [-1, 1]) P.push(box(T, T, L, GOLD, { p: [sx * h, sy * h, 0], ol: 0.035 }));                           // rusuk sepanjang Z
  }
  const d = T / 2 + 0.015;                                                                                                  // paku keling di tiap sudut, 3 sisi
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    P.push(ball(0.055, SILVER, { p: [sx * (h + d), sy * h, sz * h], ol: 0.015 }, 1));
    P.push(ball(0.055, SILVER, { p: [sx * h, sy * (h + d), sz * h], ol: 0.015 }, 1));
    P.push(ball(0.055, SILVER, { p: [sx * h, sy * h, sz * (h + d)], ol: 0.015 }, 1));
  }
  return P;
}

export function createQuestionBoxes(o = {}) {
  const laneX = o.laneX || [-2.35, 0, 2.35], zFar = o.zFar ?? -34, zRemove = o.zRemove ?? 6, baseY = o.y ?? 1.15;
  const group = new THREE.Group(); group.name = 'questionBoxes';
  const disposables = [];
  const keep = x => (disposables.push(x), x);

  const sideTex = keep(sideTexture()), topTex = keep(topTexture());
  const sideMat = keep(new THREE.MeshBasicMaterial({ map: sideTex, toneMapped: false }));
  const topMat = keep(new THREE.MeshBasicMaterial({ map: topTex, toneMapped: false }));
  const bodyGeo = keep(new THREE.BoxGeometry(S, S, S));
  const frameGeo = keep(bake(frameParts()));
  const propMat = keep(makePropMaterial());
  const blobGeo = keep(new THREE.CircleGeometry(0.55, 20)); blobGeo.rotateX(-Math.PI / 2);
  const blobMat = keep(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));

  // prototipe: root → spin(body+frame) + blob (blob tetap di lantai)
  const proto = new THREE.Group();
  const spin = new THREE.Group(); spin.name = 'spin';
  spin.add(new THREE.Mesh(bodyGeo, [sideMat, sideMat, topMat, topMat, sideMat, sideMat]), new THREE.Mesh(frameGeo, propMat));
  const blob = new THREE.Mesh(blobGeo, blobMat); blob.name = 'blob';
  proto.add(spin, blob);

  const sparkles = createSparkles({ colors: [0x7FD0FF, 0xFFF8E8, 0xFFD52A] });
  group.add(sparkles.group);

  const pool = [], active = [];
  const make = () => { const r = proto.clone(); r.visible = false; group.add(r); return r; };
  for (let i = 0; i < (o.poolSize ?? 6); i++) pool.push(make());

  const pBox = new THREE.Box3(), bBox = new THREE.Box3(), _v = new THREE.Vector3(), _size = new THREE.Vector3(S * 1.15, S * 1.15, S * 1.15);
  let t = 0;

  function spawn(lane, q = null, opt = {}) {
    const root = pool.pop() || make();
    const e = { root, spin: root.getObjectByName('spin'), blob: root.getObjectByName('blob'), lane, q, x: laneX[lane], z: opt.z ?? zFar, phase: Math.random() * 6.283 };
    root.visible = true; root.position.set(e.x, baseY, e.z); active.push(e);
    return e;
  }
  function release(i) { const e = active[i]; e.root.visible = false; pool.push(e.root); active.splice(i, 1); }

  function update(dt, speed = 10.8, player = {}) {
    t += dt;
    const dz = speed * dt;
    playerBox(player, pBox, { full: true, laneX });
    for (let i = active.length - 1; i >= 0; i--) {
      const e = active[i]; e.z += dz;
      const y = baseY + Math.sin(t * 3 + e.phase) * 0.16;
      e.root.position.set(e.x, y, e.z);
      e.spin.rotation.y = t * 1.0 + e.phase;                      // berputar ringan
      e.spin.rotation.x = Math.sin(t * 1.7 + e.phase) * 0.08;
      e.blob.position.y = -y - 0.1;                               // bayangan menempel lantai
      e.blob.scale.setScalar(1 - (y - baseY + 0.16) * 0.4);
      bBox.setFromCenterAndSize(_v.set(e.x, y, e.z), _size);
      if (pBox.intersectsBox(bBox)) {
        sparkles.emit(e.x, y, e.z, { count: 14, size: 0.36 });
        const info = { lane: e.lane, x: e.x, y, z: e.z };
        release(i);
        if (o.onHit) o.onHit(e.q, info);                          // → buka modal kuis
        continue;
      }
      if (e.z > zRemove) { const q = e.q; release(i); if (o.onMiss) o.onMiss(q); }
    }
    sparkles.update(dt, speed);
  }
  function reset() { for (let i = active.length - 1; i >= 0; i--) release(i); sparkles.reset(); }
  function dispose() { reset(); sparkles.dispose(); disposeAll(disposables); group.removeFromParent(); }
  return { group, spawn, update, reset, dispose, pendingCount: () => active.length };
}
