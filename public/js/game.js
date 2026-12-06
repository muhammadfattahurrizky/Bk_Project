import * as THREE from 'three';
import { createTrack } from './arena/track.js';
import { createBuildings } from './arena/buildings.js';
import { createCoins } from './entities/coin.js';
import { createQuestionBoxes } from './entities/questionBox.js';
import { createObstacles, createWaveDirector } from './entities/obstacles.js';
import { createHud } from './ui/hud.js';
import { createIntroSequence } from './intro/introSequence.js';
import { createSpeedLines } from './ui/speedlines.js';
import { createPlayer, loadSavedCharacter, saveCharacter } from './entities/player.js';
import { createGestureRecognizer, extractLandmarks, POSE_LABEL } from './input/gesture.js';

let player, selectedCharacter = loadSavedCharacter();
let coinSys, boxSys, obstSys, waves, hud;
let speedLines;
let gestures = null;
let introSeq = null;

window.addEventListener('cyber-character', (e) => {
  selectedCharacter = e.detail;
  saveCharacter(selectedCharacter);
  if (player) player.setCharacter(selectedCharacter);
});

const $ = (id) => document.getElementById(id);
const playerInfo = JSON.parse(sessionStorage.getItem('cyberSmartPlayer') || 'null');
if (!playerInfo) location.href = '/#mulai';
$('playerLabel').textContent = playerInfo?.name?.toUpperCase() || 'PLAYER';

const intro = $('gameIntro');
const play = $('playArea');
const result = $('resultArea');
const video = $('cameraVideo');
const canvas = $('gameCanvas');
const stage = $('cameraStage');
const cursor = $('handCursor');

let handLandmarker = null;
let stream = null;
let cameraActive = false;
let running = false;
let paused = false;
let gameEnded = false;

let animationId = 0;
let handFrame = 0;
let lastDetect = 0;
let renderer = null;
let scene = null;
let gameCamera = null;

let questions = [];
let answers = [];
let coins = 0;
let boxes = 0;
let score = 0;
let remaining = 300;
let lives = 3;
let lane = 1;
let spawnClock = 0;
let lastTime = 0;
let lastDamageAt = 0;
let endReason = 'WAKTU HABIS';

let action = 'run';
let quizOpen = false;
let currentQuestion = null;
let draftAnswer = null;
let manualMode = false;
let reviewFilter = 'all';

let smoothedX = null;
let smoothedY = null;
let lastVideoTime = -1;
let questionDeck = [];
let audioCtx = null;
let masterGain = null;
let soundEnabled = true;
let bgmTimer = null;
let bgmStep = 0;
let fullscreenRequested = false;

const laneX = [-2.35, 0, 2.35];
const safeText = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

const mat = (color, roughness = 0.55, metalness = 0.08) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

let roadMat, laneMat, goldMat, pinkMat, cyanMat, darkMat;
let roadGroup, sceneryGroup, objectGroup;
let track, city;
const WORLD_SPEED = 10.8;
let worldSpeed = WORLD_SPEED;
let questionTex = null;
let crashAt = -1e9;
let coinGeometry, boxGeometry;

const TOTAL_TIME = 300;       // sama dengan remaining di resetGame()
const RAMP_SECONDS = 210;     // detik sampai kesulitan maksimum
const MAX_MYSTERY_BOXES = 10; // target Mystery Box per permainan
const getDifficulty = () => Math.min(1, Math.max(0, (TOTAL_TIME - remaining) / RAMP_SECONDS));
// Target nyata: tidak lebih dari jumlah soal yang tersedia di bank soal
const getBoxTarget = () => Math.min(MAX_MYSTERY_BOXES, questions.length || MAX_MYSTERY_BOXES);

const cam = { x: 0, y: 5.2, lx: 0, ly: 1.1, fov: 57, roll: 0 };
let cursorSX = null;
let handLostAt = 0;
let dwellTarget = null;
let dwellStart = 0;
let dwellLockUntil = 0;
let fxTimer = 0;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (c, t, l, dt) => c + (t - c) * (1 - Math.exp(-l * dt));

const DWELL_MS = 1100;
const CAM_ROLL = 0.02;
const QUIZ_HINT = 'Pilih satu jawaban. Hasil benar/salah dan pembahasan akan muncul setelah Game Over.';

function disposeObject(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const m = o.material;
    if (m) {
      (Array.isArray(m) ? m : [m]).forEach((x) => {
        if (x.map) x.map.dispose();
        x.dispose();
      });
    }
  });
}

async function loadQuestions() {
  const r = await fetch('/api/questions');
  if (!r.ok) throw new Error('Pertanyaan tidak dapat dimuat.');
  questions = await r.json();
  if (!questions.length) throw new Error('Bank pertanyaan PDF belum tersedia di database.');
  questionDeck = [...questions].sort(() => Math.random() - 0.5);
}

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.34;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function tone(freq, duration = 0.12, type = 'sine', volume = 0.18, when = 0) {
  if (!soundEnabled || !audioCtx || !masterGain) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  const start = audioCtx.currentTime + when;
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.018);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  o.connect(g);
  g.connect(masterGain);
  o.start(start);
  o.stop(start + duration + 0.04);
}

function kick(when = 0) {
  if (!soundEnabled || !audioCtx) return;
  const start = audioCtx.currentTime + when;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(115, start);
  o.frequency.exponentialRampToValueAtTime(42, start + 0.13);
  g.gain.setValueAtTime(0.12, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
  o.connect(g);
  g.connect(masterGain);
  o.start(start);
  o.stop(start + 0.18);
}

function sfx(name) {
  if (!soundEnabled) return;
  initAudio();
  if (!audioCtx) return;
  if (name === 'count') {
    tone(660, 0.18, 'square', 0.16);
  } else if (name === 'coin') {
    tone(880, 0.09, 'sine', 0.2);
    tone(1320, 0.14, 'sine', 0.16, 0.07);
  } else if (name === 'box') {
    tone(523, 0.12, 'triangle', 0.2);
    tone(784, 0.14, 'triangle', 0.2, 0.12);
    tone(1046, 0.22, 'triangle', 0.18, 0.25);
  } else if (name === 'crash') {
    tone(125, 0.28, 'sawtooth', 0.2);
    tone(75, 0.32, 'triangle', 0.18, 0.08);
    tone(190, 0.12, 'square', 0.08, 0.04);
  } else if (name === 'correct') {
    tone(660, 0.13, 'sine', 0.16);
    tone(880, 0.18, 'sine', 0.16, 0.13);
  } else if (name === 'wrong') {
    tone(220, 0.22, 'triangle', 0.16);
    tone(165, 0.25, 'triangle', 0.13, 0.18);
  } else if (name === 'jump') {
    tone(440, 0.08, 'sine', 0.1);
    tone(660, 0.12, 'sine', 0.12, 0.06);
  } else if (name === 'select') {
    tone(520, 0.07, 'sine', 0.075);
  } else if (name === 'win') {
    [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) =>
      tone(f, 0.22, 'triangle', 0.2, i * 0.13)
    );
    tone(1568, 0.6, 'sine', 0.16, 0.95);
  }
}

function startBgm() {
  stopBgm();
  if (!soundEnabled) return;
  initAudio();
  if (!audioCtx) return;
  const melody = [
    523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46,
    523.25, 659.25, 783.99, 1046.5, 880, 783.99, 698.46, 659.25,
  ];
  const bass = [130.81, 130.81, 164.81, 164.81, 146.83, 146.83, 174.61, 174.61];
  bgmTimer = setInterval(() => {
    if (!running || paused || !soundEnabled || !audioCtx) return;
    const step = bgmStep % 16;
    tone(melody[step], 0.19, 'triangle', 0.075);
    if (step % 2 === 0) tone(bass[(bgmStep >> 1) % bass.length], 0.28, 'sine', 0.065);
    if (step % 4 === 0) kick();
    if (step % 4 === 2) tone(2100, 0.035, 'square', 0.018);
    bgmStep++;
  }, 240);
}

function stopBgm() {
  if (bgmTimer) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
}

// ===== Backsound MP3 (lapisan terpisah; tidak mengubah startBgm/stopBgm/tone/sfx) =====
const BACKSOUND_SRC = '/audio/main-backsound.mp3';
const BACKSOUND_VOLUME = 0.28;
let backsound = null;
let backsoundWanted = false; // true sejak playIntro() sampai finishGame()/stopCamera()
let backsoundRetryAt = 0;

function ensureBacksound() {
  if (backsound) return backsound;
  backsound = new Audio(BACKSOUND_SRC);
  backsound.loop = true;
  backsound.volume = BACKSOUND_VOLUME;
  backsound.preload = 'auto';
  backsound.addEventListener('error', () => console.warn('Backsound gagal dimuat:', BACKSOUND_SRC));
  return backsound;
}

function backsoundShouldPlay() {
  return backsoundWanted && soundEnabled && !paused && !quizOpen && !gameEnded && !document.hidden;
}

// Samakan status putar MP3 dengan state game (paused, quizOpen, soundEnabled, dll.)
function syncBacksound() {
  if (!backsoundWanted) return;
  const a = ensureBacksound();
  if (!backsoundShouldPlay()) {
    if (!a.paused) a.pause(); // jeda saja, posisi lagu dipertahankan
    return;
  }
  if (!a.paused) return;
  const p = a.play();
  if (p && p.catch) {
    p.catch(() => {
      // Autoplay diblokir: coba lagi pada interaksi pertama / countdown / loop
      const unlock = () => {
        document.removeEventListener('pointerdown', unlock, true);
        document.removeEventListener('keydown', unlock, true);
        document.removeEventListener('touchstart', unlock, true);
        syncBacksound();
      };
      document.addEventListener('pointerdown', unlock, true);
      document.addEventListener('keydown', unlock, true);
      document.addEventListener('touchstart', unlock, true);
    });
  }
}

function startBacksound() {
  backsoundWanted = true;
  syncBacksound();
}

// Berhenti total: pause + kembali ke awal
function stopBacksound() {
  backsoundWanted = false;
  if (backsound) {
    backsound.pause();
    backsound.currentTime = 0;
  }
}

// Dipanggil dari loop(): coba ulang (maks. 1x/2 dtk) bila lagu masih terblokir
function retryBacksound(now) {
  if (!backsoundWanted || !backsound || !backsound.paused || !backsoundShouldPlay()) return;
  if (now - backsoundRetryAt < 2000) return;
  backsoundRetryAt = now;
  syncBacksound();
}

document.addEventListener('visibilitychange', syncBacksound);

function setStatus(text, ok = false) {
  const el = $('trackingStatus');
  el.innerHTML = `<i class="${ok ? 'online' : ''}"></i> ${text}`;
}

function init3D() {
  if (renderer) {
    resize3D();
    return;
  }
  renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;

  scene = new THREE.Scene();
  gameCamera = new THREE.PerspectiveCamera(57, stage.clientWidth / stage.clientHeight, 0.1, 100);
  gameCamera.position.set(0, 5.2, 10.5);
  gameCamera.lookAt(0, 1.1, -9);

  scene.add(new THREE.HemisphereLight(0xddeeff, 0x302033, 2.0));
  const sun = new THREE.DirectionalLight(0xffffff, 2.7);
  sun.position.set(-4, 10, 7);
  scene.add(sun);

  const pinkLight = new THREE.PointLight(0xff4b9b, 30, 30);
  pinkLight.position.set(5, 5, -12);
  scene.add(pinkLight);

  const blueLight = new THREE.PointLight(0x36d9ff, 24, 28);
  blueLight.position.set(-5, 4, -20);
  scene.add(blueLight);

  roadMat = mat(0x20232d, 0.88);
  laneMat = new THREE.MeshStandardMaterial({
    color: 0xf3e8d0,
    roughness: 0.6,
    transparent: true,
    opacity: 0.7,
  });
  goldMat = new THREE.MeshStandardMaterial({
    color: 0xffc928,
    metalness: 0.72,
    roughness: 0.2,
    emissive: 0x8a5100,
    emissiveIntensity: 0.45,
  });
  pinkMat = mat(0xff3f83, 0.34, 0.3);
  cyanMat = mat(0x29c9e8, 0.3, 0.25);
  darkMat = mat(0x252b3b, 0.72, 0.1);

  track = createTrack({ laneWidth: 2.35 });
  scene.add(track.group);

  city = createBuildings({ metrics: track.metrics, seed: 7 });
  scene.add(city.group);

  roadGroup = track.group;
  sceneryGroup = city.group;
  scene.fog = new THREE.Fog(0xcfe9ff, 48, 92);

  objectGroup = new THREE.Group();
  scene.add(objectGroup);

  coinSys = createCoins({
    laneX,
    onCollect: () => {
      coins++;
      score += 10;
      sfx('coin');
      flashHint('+10 KOIN ✨');
    },
  });
  boxSys = createQuestionBoxes({
    laneX,
    onHit: (q) => {
      boxes++;
      score += 25;
      sfx('box');
      openQuestion(q);
    },
  });
  obstSys = createObstacles({
    laneX,
    onHit: () => {
      player.hit();
      score = Math.max(0, score - 15);
      const t = performance.now();
      if (t - lastDamageAt > 1250) {
        lives = Math.max(0, lives - 1);
        lastDamageAt = t;
      }
      crashAt = performance.now();
      sfx('crash');
      updateHud();
      flashHint(lives > 0 ? `DUARR! NYAWA TERSISA ${lives} ♥` : 'DUARR! NYAWA HABIS!');
    },
    onAvoid: () => flashHint('BERHASIL MENGHINDAR!'),
  });
  waves = createWaveDirector(obstSys);
  scene.add(coinSys.group, boxSys.group, obstSys.group);

  hud = createHud();
  speedLines = createSpeedLines({ parent: stage, zIndex: 2 });
  coinGeometry = new THREE.TorusGeometry(0.36, 0.12, 10, 24);
  boxGeometry = new THREE.BoxGeometry(0.85, 0.85, 0.85);

  player = createPlayer({ character: selectedCharacter, laneX });
  scene.add(player.group);

  resize3D();
}

function resize3D() {
  if (!renderer || !stage) return;
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  gameCamera.aspect = w / h;
  gameCamera.updateProjectionMatrix();
}

window.addEventListener('resize', resize3D);
$('startCamera').addEventListener('click', () => startGame(true));
$('startManual').addEventListener('click', () => startGame(false));

async function startGame(useCamera) {
  $('startCamera').disabled = true;
  $('startManual').disabled = true;
  initAudio();

  try {
    await loadQuestions();
    if (useCamera) {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser tidak mendukung kamera. Gunakan Chrome atau Edge melalui localhost.');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });
      video.srcObject = stream;
      await video.play();
      setStatus('MEMUAT HAND TRACKING...', false);

      const visionModule = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14');
      const vision = await visionModule.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
      );
      const model =
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

      try {
        handLandmarker = await visionModule.HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: model, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch (gpuError) {
        console.warn('GPU hand tracking tidak tersedia, mencoba CPU.', gpuError);
        handLandmarker = await visionModule.HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: model, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }

      cameraActive = true;
      manualMode = false;
      setStatus('TUNJUKKAN SATU TANGAN KE KAMERA', false);
      startHandLoop();
    } else {
      manualMode = true;
      video.style.display = 'none';
      $('camPip').classList.add('hidden');
      cursor.classList.add('hidden');
      setStatus('MODE MANUAL · KEYBOARD AKTIF', true);
    }

    intro.classList.add('hidden');
    play.classList.remove('hidden');
    selectedCharacter = loadSavedCharacter();
    init3D();
    player.setCharacter(selectedCharacter);
    resetGame();

    try {
      if (!document.fullscreenElement && play.requestFullscreen) {
        await play.requestFullscreen();
        fullscreenRequested = true;
        play.classList.add('is-fullscreen');
      }
    } catch (fsErr) {
      console.info('Fullscreen tidak tersedia:', fsErr.message);
    }

    await playIntro();
    if (gameEnded) return;
    await countdownWithIdleRender();
    running = true;
    lastTime = performance.now();
    animationId = requestAnimationFrame(loop);
    startBgm();
  } catch (err) {
    console.error(err);
    stopCamera();
    $('startCamera').disabled = false;
    $('startManual').disabled = false;
    showError(
      'Belum bisa memulai permainan.' +
        (err && err.name === 'Error' && err.message ? ' ' + err.message : '') +
        '\n\nPeriksa izin kamera dan koneksi internet. Kamu juga bisa mencoba mode manual.',
      { confirmText: 'Mengerti' }
    );
  }
}

function resetGame() {
  coins = 0;
  boxes = 0;
  score = 0;
  remaining = 300;
  lives = 3;
  lastDamageAt = 0;
  endReason = 'WAKTU HABIS';
  lane = 1;
  if (coinSys) {
    coinSys.reset();
    boxSys.reset();
    obstSys.reset();
    waves.reset();
  }
  answers = [];
  spawnClock = 0;
  worldSpeed = WORLD_SPEED;
  action = 'run';
  if (objectGroup) {
    [...objectGroup.children].forEach((c) => {
      objectGroup.remove(c);
      disposeObject(c);
    });
  }
  crashAt = -1e9;
  player.reset();
  gestures?.reset();
  cam.x = 0;
  cam.lx = 0;
  cam.roll = 0;
  cam.fov = 57;
  handLostAt = 0;
  resetDwell();
  updateLaneGuide();
  updateHud();
}

async function playIntro() {
  initAudio();
  startBacksound();
  introSeq = createIntroSequence({
    scene,
    camera: gameCamera,
    renderer,
    player,
    laneX,
    stage,
    layer: $('introLayer'),
    skipBtn: $('introSkip'),
    captionEl: $('introCaption'),
    getName: () => (player.character === 'female' ? 'Luna' : 'Arka'),
    shouldAbort: () => gameEnded,
    onCue: (name) => {
      if (name === 'bell') {
        tone(880, 0.45, 'triangle', 0.2);
        tone(660, 0.5, 'triangle', 0.2, 0.3);
        tone(880, 0.45, 'triangle', 0.2, 0.6);
      } else if (name === 'gate') {
        tone(140, 0.5, 'sawtooth', 0.08);
        tone(190, 0.4, 'square', 0.04, 0.15);
      } else if (name === 'rush') {
        sfx('jump');
      }
    },
  });
  try {
    await introSeq.play();
  } finally {
    introSeq.dispose();
    introSeq = null;
    resetGame(); // pastikan timer, skor, rintangan, kamera, dan pemain bersih
  }
}

async function countdownWithIdleRender() {
  syncBacksound(); // fallback autoplay: coba lagi saat countdown
  let alive = true;
  const idle = (now) => {
    if (!alive) return;
    animate3D(now, 0.016);
    requestAnimationFrame(idle);
  };
  requestAnimationFrame(idle);
  try {
    await countdown();
  } finally {
    alive = false;
  }
}

async function countdown() {
  const el = $('countdownOverlay');
  el.classList.remove('hidden');
  for (let n = 3; n >= 1; n--) {
    $('countdownNumber').textContent = n;
    sfx('count');
    await new Promise((r) => setTimeout(r, 850));
  }
  el.classList.add('hidden');
}

function updateHud() {
  hud.set({ time: remaining, score, coins, boxes, lives });
}

function loop(now) {
  if (!running || paused || gameEnded) return;
  retryBacksound(now);
  const dt = Math.min((now - lastTime) / 1000, 0.04);
  lastTime = now;
  remaining = Math.max(0, remaining - dt);

  const diff = getDifficulty();
  worldSpeed = WORLD_SPEED * (1 + 0.32 * diff);
  waves.tick(dt);
  spawnClock += dt;
  if (spawnClock > 1.05 - 0.37 * diff) {
    spawnObject(diff);
    spawnClock = 0;
  }

  updateObjects(dt);
  animate3D(now, dt);
  updateHud();
  hud.update(dt);

  if (remaining <= 0) {
    endReason = 'WAKTU HABIS';
    finishGame();
    return;
  }
  if (lives <= 0) {
    endReason = 'NYAWA HABIS';
    finishGame();
    return;
  }
  animationId = requestAnimationFrame(loop);
}

function pickFreeLane() {
  const free = [0, 1, 2].filter((l) => obstSys.isLaneClear(l, -52, -24));
  const pool = free.length ? free : [0, 1, 2];
  return pool[Math.floor(Math.random() * pool.length)];
}

function spawnObject(diff = 0) {
  const roll = Math.random();
  const needMoreBoxes = boxes + boxSys.pendingCount() < getBoxTarget() && questionDeck.length > 0;
  // Selama box belum mencapai target dan belum ada box aktif di lintasan, prioritaskan spawn box
  const boxChance = needMoreBoxes && boxSys.pendingCount() === 0 ? 0.5 : 0.17;
  const coinCut = 0.53 - 0.16 * diff;

  if (needMoreBoxes && roll < boxChance) {
    boxSys.spawn(pickFreeLane(), questionDeck.shift());
  } else if (roll < coinCut) {
    coinSys.spawnLine(pickFreeLane(), 3, 1.6);
  } else {
    waves.spawnWave(diff, worldSpeed);
  }
}

function updateObjects(dt) {
  const p = player.getState();
  coinSys.update(dt, worldSpeed, p);
  boxSys.update(dt, worldSpeed, p);
  obstSys.update(dt, worldSpeed, p);
}

function animate3D(now, dt = 0.016) {
  if (!renderer) return;
  player.update(dt, running && !paused ? worldSpeed : 0, laneX);
  const st = player.getState();
  lane = st.lane;
  action = st.isJumping ? 'jump' : st.isRolling ? 'slide' : 'run';
  updateCamera(dt, st);
  if (running && !paused) {
    track.update(dt, worldSpeed);
    city.update(dt, worldSpeed);
    speedLines?.update(dt, Math.min(1, 0.45 + (worldSpeed - WORLD_SPEED) / 6));
  }
  renderer.render(scene, gameCamera);
}

function updateCamera(dt, st) {
  const s = st;
  const t = performance.now();
  const jumpK = clamp(s.y / 1.75, 0, 1);
  const slideK = st.isRolling ? 1 : 0;
  const crashK = Math.max(0, 1 - (t - crashAt) / 450);

  cam.x = damp(cam.x, s.x * 0.5, 5, dt);
  cam.y = damp(cam.y, 5.2 + jumpK * 0.45 - slideK * 0.45, 6, dt);
  cam.lx = damp(cam.lx, s.x * 0.72, 6, dt);
  cam.ly = damp(cam.ly, 1.1 + jumpK * 0.5 - slideK * 0.15, 6, dt);
  cam.fov = damp(cam.fov, 57 + jumpK * 3 + slideK * 4 + crashK * 5, 7, dt);
  cam.roll = damp(cam.roll, clamp(-(laneX[lane] - s.x) * CAM_ROLL, -0.05, 0.05), 7, dt);

  const sh = crashK * crashK * 0.22;
  gameCamera.position.set(
    cam.x + (Math.random() - 0.5) * sh,
    cam.y + (Math.random() - 0.5) * sh,
    10.5 + crashK * 0.6
  );
  gameCamera.lookAt(cam.lx, cam.ly, -9);
  gameCamera.rotateZ(cam.roll);

  if (Math.abs(gameCamera.fov - cam.fov) > 0.01) {
    gameCamera.fov = cam.fov;
    gameCamera.updateProjectionMatrix();
  }
}

function openQuestion(q) {
  if (!q || quizOpen) return;
  currentQuestion = q;
  draftAnswer = null;
  quizOpen = true;
  paused = true;
  stopBgm();
  syncBacksound(); // kuis terbuka -> jeda backsound
  cancelAnimationFrame(animationId);

  $('quizCategory').textContent = q.category || 'TANTANGAN DIGITAL';
  $('quizPrompt').textContent = q.prompt || '';
  const opts = Array.isArray(q.options) ? q.options : [];
  $('quizOptions').innerHTML = opts
    .map(
      (opt, i) =>
        `<button type="button" data-option="${String.fromCharCode(65 + i)}"><b>${String.fromCharCode(65 + i)}.</b> ${safeText(opt)}</button>`
    )
    .join('');

  $('quizFeedback').classList.add('hidden');
  $('quizInstruction').classList.remove('hidden');
  $('quizOptions').classList.remove('hidden');
  $('quizModal').classList.remove('hidden');
  stage.classList.add('quiz-active');
  resetDwell();
  dwellLockUntil = performance.now() + 700;
  $('quizInstruction').textContent =
    QUIZ_HINT +
    (cameraActive
      ? ' Atau arahkan kursor tangan ke jawaban dan tahan ±1 detik, atau gunakan gestur jari (1=A, 2=B, 3=C).'
      : '');
  resetGesture(900);
  setGestureBadge('options');

  $('quizOptions').onclick = (ev) => {
    const btn = ev.target.closest('button[data-option]');
    if (!btn || btn.disabled) return;
    answerQuestion(btn.dataset.option);
  };
}

function highlightDraftOption(option) {
  $('quizOptions')
    .querySelectorAll('button[data-option]')
    .forEach((b) => {
      b.disabled = false;
      b.classList.remove('answer-correct', 'answer-wrong', 'answer-selected');
      if (option && b.dataset.option === option) {
        b.classList.add('answer-selected');
      }
    });
}

function answerQuestion(option) {
  if (!currentQuestion || !option) return;
  const q = currentQuestion;
  const opts = Array.isArray(q.options) ? q.options : [];
  const optIdx = Math.max(0, Math.min(opts.length - 1, option.charCodeAt(0) - 65));

  draftAnswer = {
    option,
    text: opts[optIdx] || '',
  };

  try {
    sfx('select');
  } catch (_) {}

  highlightDraftOption(option);

  $('quizInstruction').classList.add('hidden');
  $('quizFeedback').classList.remove('hidden');
  resetGesture(0);
  setGestureBadge('continue');

  $('continueGame').onclick = () => {
    if (!currentQuestion) return;
    const chosen = draftAnswer || { option, text: opts[optIdx] || '' };
    const activeQ = currentQuestion;
    const activeOpts = Array.isArray(activeQ.options) ? activeQ.options : [];
    const rawKey = String(activeQ.correctOption ?? activeQ.correct_option ?? 'A').trim().toUpperCase();
    const keyOpt = ['A', 'B', 'C', 'D'].includes(rawKey) ? rawKey : 'A';
    const keyIdx = Math.max(0, Math.min(activeOpts.length - 1, keyOpt.charCodeAt(0) - 65));
    const correct = chosen.option === keyOpt;

    answers.push({
      questionId: activeQ.id,
      category: activeQ.category || '',
      prompt: activeQ.prompt || '',
      options: activeOpts,
      selectedOption: chosen.option,
      selectedText: chosen.text,
      correctOption: keyOpt,
      correctText: activeOpts[keyIdx] || '',
      explanation: activeQ.explanation || '',
      motivation: activeQ.motivation || '',
      isCorrect: correct,
    });

    if (correct) score += 50;

    stage.classList.remove('quiz-active');
    resetDwell();
    resetGesture(0);
    setGestureBadge(null);
    draftAnswer = null;
    currentQuestion = null;
    quizOpen = false;
    $('quizModal').classList.add('hidden');

    // Mystery Box target tercapai & kuis terakhir dijawab -> akhiri game
    if (boxes >= getBoxTarget() && answers.length >= getBoxTarget()) {
      endReason = 'MYSTERY_BOX_COMPLETE';
      finishGame();
      return;
    }

    setStatus('JAWABAN TERSIMPAN · LANJUTKAN!', cameraActive);
    paused = false;
    lastTime = performance.now();
    animationId = requestAnimationFrame(loop);
    startBgm();
    syncBacksound(); // lanjut main -> backsound lanjut
  };
}

let hintTimer = 0;
function flashHint(text) {
  $('stageHint').textContent = text;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    $('stageHint').textContent = 'BUKA TELAPAK: KIRI / TENGAH / KANAN · L: LOMPAT · KEPAL: GULING';
  }, 1000);
}

function moveTo(target) {
  const b = player.getState().lane;
  player.setLane(target);
  const n = player.getState().lane;
  if (n !== b) {
    lane = n;
    flashHint(['JALUR KIRI', 'JALUR TENGAH', 'JALUR KANAN'][n]);
    updateLaneGuide();
    cursorFx('lane', ['◀ KIRI', 'TENGAH', 'KANAN ▶'][n]);
  }
}

function move(dir) {
  moveTo(player.getState().lane + dir);
}

function jump() {
  if (player.jump()) {
    sfx('jump');
    flashHint('LOMPAT!');
    cursorFx('jump', 'LOMPAT');
  }
}

function slide() {
  if (player.roll()) {
    flashHint('ROLL!');
    cursorFx('slide', 'ROLL');
  }
}

function cursorFx(kind, label) {
  const b = cursor.querySelector('b');
  delete cursor.dataset.fx;
  void cursor.offsetWidth;
  cursor.dataset.fx = kind;
  if (b && label) b.textContent = label;
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => {
    delete cursor.dataset.fx;
    if (b) b.textContent = 'ANDA';
  }, 450);
}

function updateLaneGuide() {
  const g = $('laneGuide');
  if (g) [...g.children].forEach((el, i) => el.classList.toggle('on', i === lane));
}

window.addEventListener('keydown', (e) => {
  if (!running || paused) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
  if (e.key === 'ArrowLeft') move(-1);
  if (e.key === 'ArrowRight') move(1);
  if (e.key === 'ArrowUp' || e.key === ' ') jump();
  if (e.key === 'ArrowDown') slide();
});

function startHandLoop() {
  if (!cameraActive || !handLandmarker) return;
  const detect = (now) => {
    if (!cameraActive) return;
    if (
      video.readyState >= 2 &&
      now - lastDetect > 42 &&
      video.currentTime !== lastVideoTime
    ) {
      lastDetect = now;
      lastVideoTime = video.currentTime;
      try {
        const result = handLandmarker.detectForVideo(video, now);
        handleHand(result);
      } catch (e) {
        console.warn('Hand tracking frame failed:', e);
      }
    }
    handFrame = requestAnimationFrame(detect);
  };
  handFrame = requestAnimationFrame(detect);
}

const MAP_MX = 0.08;
const MAP_MY = 0.10;

function mapToStage(px, py) {
  return {
    x: clamp((1 - px - MAP_MX) / (1 - 2 * MAP_MX), 0, 1),
    y: clamp((py - MAP_MY) / (1 - 2 * MAP_MY), 0, 1),
  };
}

const adaptive = (prev, raw) =>
  prev === null ? raw : prev + (raw - prev) * Math.min(0.65, 0.16 + Math.abs(raw - prev) * 3.4);

function resetDwell() {
  if (dwellTarget) dwellTarget.classList.remove('dwell-hover');
  dwellTarget = null;
  cursor.classList.remove('dwelling');
  cursor.style.setProperty('--dwell', '0deg');
}

function quizHover(cx, cy, now) {
  const r = stage.getBoundingClientRect();
  const px = r.left + cx * r.width;
  const py = r.top + cy * r.height;
  let hit = null;

  if (now >= dwellLockUntil) {
    const els = [...$('quizOptions').querySelectorAll('button:not(:disabled)'), $('continueGame')];
    for (const el of els) {
      if (!el.getClientRects().length) continue;
      const b = el.getBoundingClientRect();
      if (px >= b.left && px <= b.right && py >= b.top && py <= b.bottom) {
        hit = el;
        break;
      }
    }
  }

  if (hit !== dwellTarget) {
    resetDwell();
    dwellTarget = hit;
    dwellStart = now;
    if (hit) {
      hit.classList.add('dwell-hover');
      cursor.classList.add('dwelling');
    }
    return;
  }

  if (!hit) return;
  const p = clamp((now - dwellStart) / DWELL_MS, 0, 1);
  cursor.style.setProperty('--dwell', `${p * 360}deg`);
  if (p >= 1) {
    const el = hit;
    resetDwell();
    dwellLockUntil = now + 1200;
    sfx('select');
    el.click();
  }
}

/* ---------------- gestur kuis ---------------- */
const GESTURE_HOLD_MS = 350;
const GESTURE_COOLDOWN_MS = 250;
const GESTURE_GRACE_MS = 220;
const GESTURE_TITLE = {
  A: '1 JARI → A',
  B: '2 JARI → B',
  C: '3 JARI → C',
  CONTINUE: '👍 → LANJUT',
};

let gestureCand = null;
let gestureSince = 0;
let gestureMissingSince = 0;
let gestureCooldownUntil = 0;
let gesturePhase = null;

function setGestureBadge(phase) {
  gesturePhase = phase;
  const badge = $('gestureBadge');
  if (!badge) return;
  if (!phase) {
    badge.classList.add('hidden');
    return;
  }
  badge.dataset.phase = phase;
  badge.classList.remove('hidden');
  updateGestureBadgeUI(null, 0);
}

function updateGestureBadgeUI(code, pct) {
  const bar = $('gestureBar');
  const safePct = clamp((Number(pct) || 0) * 100, 0, 100);
  if (bar) bar.style.width = `${safePct}%`;
}

function resetGesture(cooldownMs = 0) {
  gestureCand = null;
  gestureSince = 0;
  gestureMissingSince = 0;
  if (cooldownMs > 0) gestureCooldownUntil = performance.now() + cooldownMs;
  else if (cooldownMs === 0) gestureCooldownUntil = 0;
  updateGestureBadgeUI(null, 0);
}

function angleDeg(a, b, c) {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const mag1 = Math.hypot(abx, aby);
  const mag2 = Math.hypot(cbx, cby);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 0;
  const cos = clamp((abx * cbx + aby * cby) / (mag1 * mag2), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

function thumbIsUp(lm, palmScale) {
  const mcp = lm[2];
  const ip = lm[3];
  const tip = lm[4];
  const wrist = lm[0];
  const indexMcp = lm[5];
  const indexTip = lm[8];
  const middleTip = lm[12];

  const ang = angleDeg(mcp, ip, tip);
  const reach = Math.hypot(tip.x - wrist.x, tip.y - wrist.y) / Math.max(palmScale, 1e-5);
  if (ang < 145 || reach < 1.15) return false;

  const dx = tip.x - ip.x;
  const dy = tip.y - ip.y; // y layar membesar ke bawah
  const upAngleDeg = (Math.atan2(Math.hypot(dx, 0), -dy) * 180) / Math.PI;
  if (dy >= 0 || upAngleDeg > 50) return false;

  const margin = Math.max(palmScale * 0.12, 0.015);
  return (
    tip.y < ip.y - margin * 0.5 &&
    tip.y < indexMcp.y - margin * 0.4 &&
    tip.y < wrist.y - margin &&
    tip.y < indexTip.y - margin * 0.4 &&
    tip.y < middleTip.y - margin * 0.4
  );
}

function fingerState(lm, mcpIdx, pipIdx, tipIdx, palmScale) {
  const pipAng = angleDeg(lm[mcpIdx], lm[pipIdx], lm[tipIdx]);
  const reach =
    Math.hypot(lm[tipIdx].x - lm[0].x, lm[tipIdx].y - lm[0].y) / Math.max(palmScale, 1e-5);
  const tipAbovePip = lm[tipIdx].y < lm[pipIdx].y - palmScale * 0.06;

  if ((pipAng >= 125 && reach >= 1.22) || (tipAbovePip && pipAng >= 115 && reach >= 1.15)) {
    return 'ext';
  }
  if (pipAng <= 148 && reach <= 1.45 && !tipAbovePip) {
    return 'curl';
  }
  return reach >= 1.26 ? 'ext' : 'curl';
}

function classifyQuizGesture(lm) {
  if (!Array.isArray(lm) || lm.length < 21) return null;
  const palmScale = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y);
  if (palmScale < 0.02) return null;

  const idx = fingerState(lm, 5, 6, 8, palmScale);
  const mid = fingerState(lm, 9, 10, 12, palmScale);
  const rng = fingerState(lm, 13, 14, 16, palmScale);
  const pnk = fingerState(lm, 17, 18, 20, palmScale);

  const idxExt = idx === 'ext';
  const midExt = mid === 'ext';
  const rngExt = rng === 'ext';
  const pnkExt = pnk === 'ext';

  if (idxExt && !midExt && !rngExt && !pnkExt) return 'A';
  if (idxExt && midExt && !rngExt && !pnkExt) return 'B';
  if (idxExt && midExt && rngExt && !pnkExt) return 'C';

  const allCurled = !idxExt && !midExt && !rngExt && !pnkExt;
  if (allCurled && thumbIsUp(lm, palmScale)) {
    return 'CONTINUE';
  }

  return null;
}

function fireQuizGesture(code, feedbackActive) {
  if (feedbackActive && code === 'CONTINUE') {
    const btn = $('continueGame');
    if (btn && !btn.disabled) btn.click();
    return;
  }
  if (code === 'A' || code === 'B' || code === 'C') {
    const btn = $('quizOptions')?.querySelector(`button[data-option="${code}"]`);
    if (btn) btn.click();
  }
}

function updateQuizGesture(lm, now) {
  const feedbackActive = !($('quizFeedback')?.classList.contains('hidden'));
  if (now < gestureCooldownUntil) {
    gestureCand = null;
    gestureSince = 0;
    gestureMissingSince = 0;
    const rem = Math.ceil((gestureCooldownUntil - now) / 100) / 10;
    setStatus(`TUNGGU ${rem.toFixed(1)}s · GESTUR KUIS`, true);
    updateGestureBadgeUI(null, 0);
    return false;
  }

  const raw = classifyQuizGesture(lm, feedbackActive);
  if (raw) {
    gestureMissingSince = 0;
    if (gestureCand !== raw) {
      gestureCand = raw;
      gestureSince = now;
    }
    const elapsed = now - gestureSince;
    const pct = clamp(elapsed / GESTURE_HOLD_MS, 0, 1);
    setStatus(`${GESTURE_TITLE[raw]} · TAHAN ${Math.round(pct * 100)}%`, true);
    updateGestureBadgeUI(raw, pct);

    if (elapsed >= GESTURE_HOLD_MS) {
      const firedCode = gestureCand;
      resetGesture(GESTURE_COOLDOWN_MS);
      resetDwell();
      fireQuizGesture(firedCode, feedbackActive);
    }
    return true;
  }

  if (gestureCand) {
    if (!gestureMissingSince) gestureMissingSince = now;
    if (now - gestureMissingSince <= GESTURE_GRACE_MS) {
      const pct = clamp((now - gestureSince) / GESTURE_HOLD_MS, 0, 1);
      setStatus(`${GESTURE_TITLE[gestureCand]} · TAHAN ${Math.round(pct * 100)}%`, true);
      updateGestureBadgeUI(gestureCand, pct);
      return true;
    }
    gestureCand = null;
    gestureSince = 0;
    gestureMissingSince = 0;
  }

  setStatus(
    feedbackActive
      ? 'GESTUR KUIS · JEMPOL 👍 = LANJUTKAN'
      : 'GESTUR KUIS · 1=A · 2=B · 3=C',
    true
  );
  updateGestureBadgeUI(null, 0);
  return false;
}

function makeGestures() {
  const live = () => running && !paused && !gameEnded && !quizOpen;
  return createGestureRecognizer({
    mirror: true,
    aspect: (video.videoWidth || 640) / (video.videoHeight || 480),
    getLane: () => lane,
    onLane: (l) => {
      if (live()) moveTo(l);
    },
    onJump: () => {
      if (live()) jump();
    },
    onRoll: () => {
      if (live()) slide();
    },
  });
}

function handleHand(result) {
  const t = performance.now();
  const lm = extractLandmarks(result);
  if (!lm || lm.length < 21) {
    if (!handLostAt) handLostAt = t;
    const lost = t - handLostAt;
    if (lost > 350) {
      gestureCand = null;
      cursor.classList.add('hidden');
      setStatus('TANGAN BELUM TERDETEKSI · TUNJUKKAN TELAPAK', false);
      resetDwell();
    } else {
      cursor.classList.add('cursor-lost');
    }
    if (lost > 1200) {
      smoothedX = null;
      smoothedY = null;
      cursorSX = null;
    }
    if (gestures) gestures.update(null, t);
    return;
  }

  handLostAt = 0;
  cursor.classList.remove('cursor-lost');
  const tip = mapToStage(lm[8].x, lm[8].y);
  cursorSX = adaptive(cursorSX, tip.x);
  smoothedY = adaptive(smoothedY, tip.y);
  cursor.style.left = `${cursorSX * 100}%`;
  cursor.style.top = `${smoothedY * 100}%`;
  cursor.classList.remove('hidden');

  if (!gestures) gestures = makeGestures();
  if (quizOpen) {
    const holdingGesture = updateQuizGesture(lm, t);
    if (holdingGesture || gestureCand) {
      resetDwell();
      dwellStart = t + 400;
    } else {
      quizHover(cursorSX, smoothedY, t);
    }
    gestures.reset();
    return;
  }

  const g = gestures.update(lm, t);
  setStatus(g.pose ? `POSE: ${POSE_LABEL[g.pose]}` : 'HAND DETECTED · BUAT POSE', true);
}

$('fullscreenBtn').addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await play.requestFullscreen();
      play.classList.add('is-fullscreen');
    } else {
      await document.exitFullscreen();
      play.classList.remove('is-fullscreen');
    }
  } catch (e) {
    flashHint('FULLSCREEN TIDAK DIDUKUNG BROWSER');
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) play.classList.remove('is-fullscreen');
  else if (running) play.classList.add('is-fullscreen');
  setTimeout(resize3D, 100);
});

function toggleSound() {
  soundEnabled = !soundEnabled;
  const label = soundEnabled ? '🔊 SUARA' : '🔇 SENYAP';
  $('soundToggle').textContent = label;
  $('gameSoundToggle').textContent = soundEnabled ? '🔊' : '🔇';
  $('soundToggle').setAttribute('aria-pressed', String(soundEnabled));
  $('gameSoundToggle').setAttribute('aria-pressed', String(soundEnabled));
  syncBacksound();
  if (soundEnabled) {
    initAudio();
    if (running && !paused) startBgm();
  } else {
    stopBgm();
  }
}

$('soundToggle').addEventListener('click', toggleSound);
$('gameSoundToggle').addEventListener('click', toggleSound);

$('pauseBtn').addEventListener('click', () => {
  if (!running || gameEnded) return;
  paused = !paused;
  $('pauseBtn').textContent = paused ? '▶' : 'Ⅱ';
  syncBacksound();
  if (paused) {
    cancelAnimationFrame(animationId);
    stopBgm();
  } else {
    lastTime = performance.now();
    animationId = requestAnimationFrame(loop);
    startBgm();
  }
});

$('endBtn').addEventListener('click', async () => {
  const ok = await showConfirm({
    title: 'Akhiri Permainan?',
    message: 'Hasil yang sudah kamu dapatkan tetap akan dihitung.',
    confirmText: 'Ya, Akhiri',
    cancelText: 'Lanjut Main',
    danger: true,
  });
  if (ok) {
    endReason = 'DIHENTIKAN PEMAIN';
    finishGame();
  }
});

function stopCamera() {
  cameraActive = false;
  cancelAnimationFrame(handFrame);
  stopBgm();
  stopBacksound();
  gestures?.reset();
  gestures = null;
  resetGesture(0);
  setGestureBadge(null);
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  if (handLandmarker) {
    handLandmarker.close();
    handLandmarker = null;
  }
  cursor.classList.add('hidden');
  $('laneGuide')?.classList.add('hidden');
  handLostAt = 0;
  resetDwell();
}

function finishGame() {
  if (gameEnded) return;
  gameEnded = true;
  running = false;
  paused = true;
  cancelAnimationFrame(animationId);
  stopBgm();
  stopBacksound();
  stopCamera();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  play.classList.remove('is-fullscreen');
  play.classList.add('hidden');
  result.classList.remove('hidden');

  const correct = answers.filter((a) => a.isCorrect).length;
  const wrong = answers.length - correct;
  const isComplete = endReason === 'MYSTERY_BOX_COMPLETE';
  const target = getBoxTarget();
  if (isComplete) {
    $('resultGreeting').textContent = `Selamat, ${playerInfo.name}! Kamu telah menyelesaikan game ini dan menjawab pertanyaan quiz (${answers.length}/${target} Mystery Box)!`;
  } else {
    $('resultGreeting').textContent = `Hebat, ${playerInfo.name}! ${
      endReason === 'NYAWA HABIS'
        ? 'Tiga nyawamu sudah habis.'
        : endReason === 'DIHENTIKAN PEMAIN'
          ? 'Permainan dihentikan.'
          : 'Waktu permainan selama 5 menit sudah selesai.'
    } Berikut hasil permainanmu.`;
  }
  showCelebration(isComplete, target);

  $('finalCoins').textContent = coins;
  $('finalBoxes').textContent = boxes;
  $('finalCorrect').textContent = correct;
  $('finalWrong').textContent = wrong;
  $('finalScore').textContent = score;
  renderReview('all');
}

function showCelebration(on, target) {
  const area = $('resultArea');
  const box = $('resultCelebration');
  area.classList.toggle('is-celebrating', on);
  if (!box) return;
  box.classList.toggle('hidden', !on);
  if (!on) return;

  const pill = $('celebrationPill');
  if (pill) pill.textContent = `${target} MYSTERY BOX TUNTAS!`;

  // Confetti komik (dibuat sekali)
  const layer = $('celebrationConfetti');
  if (layer && !layer.children.length) {
    const colors = ['#FFD52A', '#24D8E8', '#1677FF', '#F04438', '#FFFFFF'];
    for (let i = 0; i < 44; i++) {
      const c = document.createElement('i');
      c.style.left = `${Math.random() * 100}%`;
      c.style.background = colors[i % colors.length];
      c.style.animationDelay = `${(Math.random() * 2.4).toFixed(2)}s`;
      c.style.animationDuration = `${(2.4 + Math.random() * 2).toFixed(2)}s`;
      c.style.setProperty('--rot', `${Math.round(Math.random() * 720 - 360)}deg`);
      c.style.setProperty('--drift', `${Math.round(Math.random() * 60 - 30)}px`);
      if (i % 3 === 0) c.className = 'round';
      layer.appendChild(c);
    }
  }
  sfx('win');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderReview(filter) {
  reviewFilter = filter;
  document
    .querySelectorAll('.review-tab')
    .forEach((b) => b.classList.toggle('active', b.dataset.filter === filter));
  const list = answers.filter(
    (a) => filter === 'all' || (filter === 'correct' ? a.isCorrect : !a.isCorrect)
  );
  $('answerReview').innerHTML = list.length
    ? list
        .map(
          (a) =>
            `<details open class="review-item ${a.isCorrect ? 'correct' : 'wrong'}"><summary>${
              a.isCorrect ? '✓ BENAR' : '✕ SALAH'
            } · ${safeText(a.category)} — ${safeText(
              a.prompt
            )}</summary><div class="review-content"><p><b>Jawabanmu:</b> ${a.selectedOption}. ${safeText(
              a.selectedText
            )}</p><p><b>Jawaban benar:</b> ${a.correctOption}. ${safeText(
              a.correctText
            )}</p><p><b>Pembahasan:</b> ${safeText(
              a.explanation
            )}</p><p><b>Pesan motivasi:</b> ${safeText(
              a.motivation || 'Terus belajar menjadi pengguna media sosial yang bijak.'
            )}</p></div></details>`
        )
        .join('')
    : '<p class="muted">Belum ada jawaban pada kategori ini.</p>';
}

document
  .querySelectorAll('.review-tab')
  .forEach((b) => b.addEventListener('click', () => renderReview(b.dataset.filter)));

$('reflectionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (answers.length === 0) {
    const ok = await showConfirm({
      title: 'Belum Ada Mystery Box',
      message: 'Kamu belum mendapatkan Mystery Box. Tetap kirim hasil dan refleksi?',
      confirmText: 'Ya, Kirim',
      cancelText: 'Batal',
    });
    if (!ok) return;
  }
  const btn = $('submitResult');
  btn.disabled = true;
  btn.textContent = 'MENGIRIM HASIL...';

  try {
    const payload = {
      studentName: playerInfo.name,
      school: playerInfo.school,
      grade: playerInfo.grade,
      character: selectedCharacter,
      score,
      coins,
      collected: boxes,
      correctCount: answers.filter((a) => a.isCorrect).length,
      wrongCount: answers.filter((a) => !a.isCorrect).length,
      durationSeconds: Math.max(0, Math.round(300 - remaining)),
      endReason,
      answers: answers.map((a) => ({ questionId: a.questionId, selectedOption: a.selectedOption })),
      reflections: [
        $('reflection1').value.trim(),
        $('reflection2').value.trim(),
        $('reflection3').value.trim(),
      ],
    };

    const r = await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.message || 'Gagal menyimpan hasil.');

    $('reflectionForm').classList.add('hidden');
    $('thankYou').classList.remove('hidden');
    sessionStorage.removeItem('cyberSmartPlayer');
  } catch (err) {
    showError(err.message, { confirmText: 'Coba Lagi' });
    btn.disabled = false;
    btn.textContent = 'KIRIM HASIL & REFLEKSI ✓';
  }
});

function disposeScene() {
  if (track) track.dispose();
  if (city) city.dispose();
  coinSys?.dispose();
  boxSys?.dispose();
  obstSys?.dispose();
  hud?.dispose();
  speedLines?.dispose();
  speedLines = null;
  player?.dispose();
  if (!scene) return;
  scene.traverse((o) => disposeObject(o));
  if (questionTex) questionTex.dispose();
}

window.addEventListener('beforeunload', () => {
  introSeq?.dispose();
  stopCamera();
  introSeq?.dispose();
  disposeScene();
  introSeq = null;
  if (renderer) renderer.dispose();
});