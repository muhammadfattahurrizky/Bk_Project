/**
 * public/js/input/gesture.js
 * Pengenal 5 pose tangan dari 21 hand-landmark (MediaPipe HandLandmarker / Hands). Berjalan 100% di browser.
 *
 *   Pose            Bentuk tangan                                     Aksi
 *   ─────────────   ───────────────────────────────────────────────   ─────────────
 *   left            telapak terbuka, jari merapat, miring ke kiri      pindah jalur 0
 *   center          telapak terbuka, tegak ke atas                     pindah jalur 1
 *   right           telapak terbuka, jari merapat, miring ke kanan     pindah jalur 2
 *   jump            telunjuk (+ jempol) terbuka seperti huruf "L",     lompat
 *                   jari lain ditekuk
 *   roll            kepalan tertutup penuh                             roll / slide
 *
 *   const rec = createGestureRecognizer({
 *     mirror: true,                       // kamera selfie dicerminkan (default) → kiri layar = kiri pengguna
 *     aspect: video.videoWidth / video.videoHeight,
 *     onLane: (lane, info) => player.setLane(lane),
 *     onJump: () => player.jump(),
 *     onRoll: () => player.roll(),
 *   });
 *   // tiap hasil deteksi (null/undefined bila tangan tidak terlihat):
 *   const out = rec.update(extractLandmarks(result), performance.now());
 *   // out = { pose, raw, lane, tilt, confidence, fingers, fired[] }
 *
 * Anti-ganda: tiap pose harus stabil ≥ confirmMs (dan ≥ minFrames frame) sebelum dianggap sah; jump/roll
 * hanya terpicu di tepi naik (tahan pose = 1 aksi), punya cooldown, jeda antar-aksi (actionGapMs) dan harus
 * "dilepas" (rearmMs) sebelum bisa terpicu lagi. Ambang jari memakai histeresis agar tidak berkedip.
 */

export const POSE = Object.freeze({ LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUMP: 'jump', ROLL: 'roll' });
export const POSE_LABEL = Object.freeze({ left: 'JALUR KIRI', center: 'JALUR TENGAH', right: 'JALUR KANAN', jump: 'LOMPAT (L)', roll: 'GULING / SELUNCUR' });
const LANE_OF = { left: 0, center: 1, right: 2 };

const DEFAULTS = {
  mirror: true,                 // true bila video ditampilkan mirror (selfie)
  aspect: 4 / 3,                // lebar/tinggi video → koordinat x,z dibuat isotropik
  zWeight: 0.6,                 // bobot kedalaman (z MediaPipe cenderung berisik)
  mode: 'absolute',             // 'absolute': pose = jalur tujuan | 'step': miring kiri/kanan = geser 1 jalur, tegak = netral
  tiltEnterDeg: 20, tiltExitDeg: 11,       // histeresis kemiringan telapak
  extOn: 0.7, extOff: 0.45,                // histeresis jari "terbuka" / "tertekuk" (skor 0..1)
  thumbOn: 0.75, thumbOff: 0.6,            // histeresis jempol terbuka (jarak ujung jempol–pangkal telunjuk / ukuran telapak)
  requireThumbForJump: false,              // true = wajib pose "L" penuh (jempol terbuka)
  confirmMs: { lane: 110, jump: 70, roll: 90, none: 60 },
  cooldownMs: { lane: 160, jump: 650, roll: 750 },
  actionGapMs: 220,             // jeda minimum antar aksi jump/roll
  rearmMs: 140,                 // pose harus berganti sedikitnya selama ini agar jump/roll boleh terpicu lagi
  pendingMs: 350,               // aksi yang tertahan cooldown/jeda masih dicoba selama pose ditahan sampai batas ini
  minFrames: 2,                 // minimal frame berturut-turut dengan pose sama
  lostGraceMs: 400,             // tangan hilang selama ini → reset
  getLane: null,                // () => jalur saat ini (agar sinkron dgn keyboard); default memakai memori internal
  onLane: null, onJump: null, onRoll: null, onPose: null, onLost: null
};

const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];   // telunjuk, tengah, manis, kelingking
const c01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Ambil landmark tangan pertama dari hasil HandLandmarker (landmarks) / Hands lama (multiHandLandmarks) / array langsung. */
export function extractLandmarks(result) {
  if (!result) return null;
  if (Array.isArray(result)) return result.length >= 21 && typeof result[0].x === 'number' ? result : (result[0] || null);
  return (result.landmarks && result.landmarks[0]) || (result.multiHandLandmarks && result.multiHandLandmarks[0]) || null;
}

export function createGestureRecognizer(options = {}) {
  const o = { ...DEFAULTS, ...options, confirmMs: { ...DEFAULTS.confirmMs, ...(options.confirmMs || {}) }, cooldownMs: { ...DEFAULTS.cooldownMs, ...(options.cooldownMs || {}) } };
  const X = new Float32Array(21), Y = new Float32Array(21), Z = new Float32Array(21);
  const newState = () => ({
    ext: [false, false, false, false], thumb: false, tilt: 'center',
    cand: null, candSince: 0, candFrames: 0, stable: null, stableSince: 0,
    lane: 1, lastLaneAt: -1e9, lastAct: { jump: -1e9, roll: -1e9 }, lastAnyAct: -1e9, armed: { jump: true, roll: true },
    lastSeen: -1e9, lost: true, pending: null
  });
  let st = newState();
  let last = { pose: null, raw: null, lane: 1, tilt: 0, confidence: 0, fingers: null, fired: [] };

  const d = (a, b) => Math.hypot(X[a] - X[b], Y[a] - Y[b], Z[a] - Z[b]);
  function ang(a, b, c) {
    const ux = X[a] - X[b], uy = Y[a] - Y[b], uz = Z[a] - Z[b], vx = X[c] - X[b], vy = Y[c] - Y[b], vz = Z[c] - Z[b];
    const m = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1e-9;
    return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / m))) * 180 / Math.PI;
  }
  function load(lm) { for (let i = 0; i < 21; i++) { X[i] = lm[i].x * o.aspect; Y[i] = lm[i].y; Z[i] = (lm[i].z || 0) * o.aspect * o.zWeight; } }

  /** Klasifikasi 1 frame (dengan histeresis ambang pada state `s`). */
  function classify(s) {
    const palm = d(0, 9);
    if (palm < 1e-4) return { pose: null, confidence: 0, tilt: 0, fingers: null };
    const E = FINGERS.map(([m, p, dp, t]) => {
      const pipA = ang(m, p, dp), dipA = ang(p, dp, t), ratio = d(0, t) / (d(0, m) || 1e-9);
      return 0.5 * c01((pipA - 100) / 70) + 0.2 * c01((dipA - 110) / 60) + 0.3 * c01((ratio - 1.1) / 0.8);   // 0 = tertekuk penuh, 1 = lurus
    });
    for (let f = 0; f < 4; f++) { if (E[f] >= o.extOn) s.ext[f] = true; else if (E[f] <= o.extOff) s.ext[f] = false; }
    const tr = d(4, 5) / palm;
    if (tr >= o.thumbOn) s.thumb = true; else if (tr <= o.thumbOff) s.thumb = false;
    const [idx, mid, rng, pnk] = s.ext;
    const fingers = { thumb: s.thumb, index: idx, middle: mid, ring: rng, pinky: pnk };

    // kemiringan telapak (sumbu pergelangan → pangkal & ujung jari tengah), 0° = tegak ke atas, negatif = ke kiri layar
    const mx = X[9] - X[0], my = Y[9] - Y[0];                                  // pergelangan → pangkal jari tengah (sumbu telapak)
    const tx = X[12] - X[0], ty = Y[12] - Y[0];                                // pergelangan → ujung jari tengah
    const ml = Math.hypot(mx, my) || 1e-9, tl = Math.hypot(tx, ty) || 1e-9;
    let dx = mx / ml + tx / tl, dy = my / ml + ty / tl;
    if (o.mirror) dx = -dx;
    const tiltDeg = Math.atan2(dx, -dy) * 180 / Math.PI;

    if (idx && mid && rng && pnk) {                                            // TELAPAK TERBUKA
      if (Math.abs(tiltDeg) > 100) return { pose: null, confidence: 0, tilt: tiltDeg, fingers };   // jari menghadap ke bawah → abaikan
      const en = o.tiltEnterDeg, ex = o.tiltExitDeg;
      if (s.tilt === 'center') { if (tiltDeg < -en) s.tilt = 'left'; else if (tiltDeg > en) s.tilt = 'right'; }
      else if (s.tilt === 'left') { if (tiltDeg > -ex) s.tilt = tiltDeg > en ? 'right' : 'center'; }
      else if (tiltDeg < ex) s.tilt = tiltDeg < -en ? 'left' : 'center';
      return { pose: s.tilt, confidence: Math.min(...E), tilt: tiltDeg, fingers };
    }
    if (idx && !mid && !rng && !pnk) {                                         // POSE "L" / telunjuk
      if (o.requireThumbForJump && !s.thumb) return { pose: null, confidence: 0, tilt: tiltDeg, fingers };
      return { pose: POSE.JUMP, confidence: Math.min(E[0], 1 - E[1], 1 - E[2], 1 - E[3]), tilt: tiltDeg, fingers };
    }
    if (!idx && !mid && !rng && !pnk)                                          // KEPALAN
      return { pose: POSE.ROLL, confidence: 1 - Math.max(...E), tilt: tiltDeg, fingers };
    return { pose: null, confidence: 0, tilt: tiltDeg, fingers };
  }

  const confirmFor = p => (p === null ? o.confirmMs.none : p === 'jump' ? o.confirmMs.jump : p === 'roll' ? o.confirmMs.roll : o.confirmMs.lane);
  const curLane = () => (o.getLane ? o.getLane() : st.lane);

  function commit(p, now, fired) {
    const prev = st.stable; st.stable = p; st.stableSince = now;
    if (o.onPose) o.onPose(p, prev);
    st.pending = p === null ? null : { p, until: now + o.pendingMs };
    tryFire(now, fired);
  }
  /** Picu aksi untuk pose stabil saat ini bila syarat (cooldown, jeda, rearm) terpenuhi; bila belum, dicoba lagi tiap frame. */
  function tryFire(now, fired) {
    const pd = st.pending;
    if (!pd || pd.p !== st.stable || now > pd.until) { st.pending = null; return; }
    const p = pd.p;
    if (p in LANE_OF) {
      if (now - st.lastLaneAt < o.cooldownMs.lane) return;
      const cur = curLane();
      let target = null;
      if (o.mode === 'step') { if (p === 'left') target = cur - 1; else if (p === 'right') target = cur + 1; }
      else target = LANE_OF[p];
      st.pending = null;
      if (target === null) return;
      target = Math.max(0, Math.min(2, target));
      if (target !== cur) { st.lane = target; st.lastLaneAt = now; fired.push('lane:' + target); if (o.onLane) o.onLane(target, { pose: p }); }
      return;
    }
    if (st.armed[p] && now - st.lastAct[p] >= o.cooldownMs[p] && now - st.lastAnyAct >= o.actionGapMs) {   // jump / roll
      st.pending = null; st.armed[p] = false; st.lastAct[p] = st.lastAnyAct = now; fired.push(p);
      const cb = p === 'jump' ? o.onJump : o.onRoll; if (cb) cb({ pose: p });
    }
  }

  function update(lm, now = performance.now()) {
    const fired = [];
    if (!lm || lm.length < 21) {
      if (!st.lost && now - st.lastSeen > o.lostGraceMs) {
        st = Object.assign(newState(), { lane: st.lane, lastLaneAt: st.lastLaneAt }); st.lost = true;
        if (o.onLost) o.onLost();
      }
      last = { ...last, pose: st.lost ? null : last.pose, raw: null, fired };
      return last;
    }
    st.lastSeen = now; st.lost = false;
    load(lm);
    const r = classify(st);
    if (r.pose !== st.cand) { st.cand = r.pose; st.candSince = now; st.candFrames = 1; } else st.candFrames++;
    if (st.cand !== st.stable && now - st.candSince >= confirmFor(st.cand) && st.candFrames >= o.minFrames) commit(st.cand, now, fired);
    for (const p of ['jump', 'roll']) if (st.stable !== p && !st.armed[p] && now - st.stableSince >= o.rearmMs) st.armed[p] = true;   // lepas pose → siap lagi
    if (st.pending) tryFire(now, fired);
    last = { pose: st.stable, raw: r.pose, lane: st.lane, tilt: r.tilt, confidence: r.confidence, fingers: r.fingers, fired };
    return last;
  }
  function reset() { st = newState(); last = { pose: null, raw: null, lane: st.lane, tilt: 0, confidence: 0, fingers: null, fired: [] }; }
  function setLane(l) { st.lane = Math.max(0, Math.min(2, l | 0)); }
  /** Klasifikasi 1 frame tanpa state (untuk uji/debug). */
  function classifyOnce(lm) { load(lm); return classify(newState()); }
  return { update, reset, setLane, classifyOnce, get state() { return last; }, options: o };
}
