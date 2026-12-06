/**
 * public/js/ui/hud.js  (acuan: heart.png, hud-coin.png, hud-question-box.png, hud-timer.png)
 *
 *   const hud = createHud();                       // memakai id: timer, score, coinCount, boxCount, lifeCount
 *   hud.set({ time, score, coins, boxes, lives }); // aman dipanggil tiap frame (hanya menyentuh DOM bila berubah)
 *   hud.update(dt);                                // animasi hitung-naik skor
 *   hud.dispose();
 *
 * Ikon = SVG inline bergaya komik (outline navy #101B35) menggantikan emoji di <span class="ico">.
 * CSS animasi disuntikkan otomatis (tidak perlu mengubah game.css).
 */
const NAVY = '#101B35';
let uid = 0;
const star = (cx, cy, R, r, sy = 1) => Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R;
  return `${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad * sy).toFixed(1)}`;
}).join(' ');
const svg = (inner, defs = '') => `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">${defs ? `<defs>${defs}</defs>` : ''}${inner}</svg>`;

const HEART = 'M32 54 C10 38 4 26 10 16 C16 7 28 8 32 17 C36 8 48 7 54 16 C60 26 54 38 32 54 Z';
function heartSVG() {
  const id = 'hh' + uid++;
  return svg(`
    <path d="${HEART}" transform="translate(0,4)" fill="#9E0C16" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
    <path d="${HEART}" fill="url(#${id})" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
    <ellipse cx="20" cy="19" rx="8" ry="4.5" transform="rotate(-38 20 19)" fill="#fff" opacity=".9"/>
    <circle cx="13.5" cy="28" r="2.4" fill="#fff" opacity=".85"/>`,
    `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF6B6B"/><stop offset=".55" stop-color="#F0242B"/><stop offset="1" stop-color="#B80F1A"/></linearGradient>`);
}
function coinSVG() {
  const id = 'hc' + uid++;
  return svg(`
    <g transform="rotate(-16 32 32)">
      <ellipse cx="38" cy="33" rx="19" ry="25" fill="#E8780A" stroke="${NAVY}" stroke-width="4"/>
      <ellipse cx="32" cy="32" rx="19" ry="25" fill="url(#${id})" stroke="${NAVY}" stroke-width="4"/>
      <ellipse cx="32" cy="32" rx="14" ry="20" fill="none" stroke="#E59A00" stroke-width="2.5"/>
      <polygon points="${star(32, 33, 11, 5, 1.25)}" fill="#FFE35A" stroke="#C46A00" stroke-width="2" stroke-linejoin="round"/>
    </g>`,
    `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF07A"/><stop offset=".5" stop-color="#FFD52A"/><stop offset="1" stop-color="#FFB000"/></linearGradient>`);
}
function boxSVG() {
  const id = 'hb' + uid++;
  return svg(`
    <g transform="translate(0,3)">
      <polygon points="32,8 56,19 32,30 8,19" fill="#6BB6FF" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
      <polygon points="8,19 32,30 32,56 8,45" fill="#1677FF" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
      <polygon points="32,30 56,19 56,45 32,56" fill="#1258C9" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
      <polygon points="27,10.3 37,10.3 37,27.7 27,27.7" fill="#FFD52A" stroke="${NAVY}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="16,22.7 23,26 23,51.8 16,48.6" fill="#FFD52A" stroke="${NAVY}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="41,26 48,22.7 48,48.6 41,51.8" fill="#E6B800" stroke="${NAVY}" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="19.5" cy="41.5" r="9.5" fill="url(#${id})" stroke="${NAVY}" stroke-width="3.2"/>
      <text x="19.5" y="46.2" text-anchor="middle" font-family="'Arial Black',Nunito,Arial,sans-serif" font-weight="900" font-size="14.5" fill="#101B35">?</text>
    </g>`,
    `<radialGradient id="${id}" cx="35%" cy="30%" r="65%"><stop offset="0" stop-color="#FFF07A"/><stop offset="1" stop-color="#FFD52A"/></radialGradient>`);
}
function timerSVG() {
  const ticks = Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `<line x1="${(30 + Math.sin(a) * 12.5).toFixed(1)}" y1="${(37 - Math.cos(a) * 12.5).toFixed(1)}" x2="${(30 + Math.sin(a) * 15).toFixed(1)}" y2="${(37 - Math.cos(a) * 15).toFixed(1)}" stroke="#3A3F4C" stroke-width="2.4" stroke-linecap="round"/>`; }).join('');
  return svg(`
    <rect x="23" y="3" width="14" height="9" rx="2" fill="#B9C0CC" stroke="${NAVY}" stroke-width="3"/>
    <rect x="8" y="12" width="11" height="7" rx="2" transform="rotate(-40 13 15)" fill="#B9C0CC" stroke="${NAVY}" stroke-width="3"/>
    <circle cx="30" cy="37" r="23" fill="#1677FF" stroke="${NAVY}" stroke-width="4"/>
    <circle cx="30" cy="37" r="17" fill="#FFF8E8" stroke="${NAVY}" stroke-width="3"/>
    ${ticks}
    <path d="M27 40 L41 24 L33 42 Z" fill="#E8372C" stroke="${NAVY}" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="30" cy="37" r="3.6" fill="#FFB400" stroke="${NAVY}" stroke-width="2"/>
    <path d="M49 6 L58 4 L52 14 Z" fill="#FFD52A" stroke="${NAVY}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M55 18 L62 13 L59 24 Z" fill="#FFD52A" stroke="${NAVY}" stroke-width="2" stroke-linejoin="round"/>`);
}

const CSS = `
.hud .ico{display:grid;place-items:center;line-height:0}
.hud .ico svg{width:clamp(24px,2.7vw,36px);height:clamp(24px,2.7vw,36px);display:block;filter:drop-shadow(0 2px 0 rgba(16,27,53,.25))}
.hud-hearts{display:inline-flex;gap:3px;align-items:center;letter-spacing:0}
.hud-heart{width:clamp(22px,2.4vw,30px);height:clamp(22px,2.4vw,30px);display:block;transition:filter .2s,opacity .2s,transform .2s}
.hud-heart svg{width:100%;height:100%;display:block;filter:drop-shadow(0 2px 0 rgba(16,27,53,.25))}
.hud-heart.off{filter:grayscale(1) brightness(1.2);opacity:.35;transform:scale(.88)}
.hud-lost{animation:hudLost .55s ease-out}
.hud-gain{animation:hudGain .55s cubic-bezier(.2,1.6,.4,1)}
.hud-up{animation:hudUp .42s cubic-bezier(.2,1.6,.4,1)}
.hud-hit{animation:hudHit .5s}
.hud-tick{animation:hudTick .5s}
.hud .hud-warn b{color:#E8372C!important}
@keyframes hudUp{0%{transform:scale(1)}40%{transform:scale(1.2)}100%{transform:scale(1)}}
@keyframes hudTick{0%{transform:scale(1)}30%{transform:scale(1.12)}100%{transform:scale(1)}}
@keyframes hudGain{0%{transform:scale(.4)}60%{transform:scale(1.3)}100%{transform:scale(1)}}
@keyframes hudLost{0%{transform:scale(1.3) rotate(-12deg)}100%{transform:scale(.88) rotate(0)}}
@keyframes hudHit{0%,100%{transform:translateX(0);background-color:#fffdf5}15%{transform:translateX(-5px);background-color:#ffd3d0}35%{transform:translateX(5px)}55%{transform:translateX(-3px);background-color:#ffd3d0}75%{transform:translateX(2px)}}
@media (prefers-reduced-motion:reduce){.hud-up,.hud-tick,.hud-gain,.hud-lost,.hud-hit{animation:none}}`;

const pulse = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const fmt = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

export function createHud(opts = {}) {
  const ids = { timer: 'timer', score: 'score', coins: 'coinCount', boxes: 'boxCount', lives: 'lifeCount', ...(opts.ids || {}) };
  const maxLives = opts.maxLives ?? 3;
  const $ = id => document.getElementById(id);
  const el = { timer: $(ids.timer), score: $(ids.score), coins: $(ids.coins), boxes: $(ids.boxes), lives: $(ids.lives) };
  Object.entries(el).forEach(([k, v]) => { if (!v) console.warn(`[hud] elemen "${ids[k]}" tidak ditemukan`); });
  const pill = e => e && (e.closest('.hud > div') || e.parentElement);
  const pills = { timer: pill(el.timer), score: pill(el.score), coins: pill(el.coins), boxes: pill(el.boxes), lives: pill(el.lives) };

  const style = document.createElement('style'); style.id = 'cs-hud-style'; style.textContent = CSS; document.head.appendChild(style);

  // ikon SVG menggantikan emoji
  const restore = [];
  const icons = { timer: timerSVG, coins: coinSVG, boxes: boxSVG,
    score: () => svg(`<polygon points="${star(32, 33, 25, 11)}" fill="#FFD52A" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/><polygon points="${star(32, 33, 14, 6)}" fill="#FFF07A" opacity=".8"/>`) };   // skor = bintang emas
  for (const k of ['timer', 'score', 'coins', 'boxes']) {
    const p = pills[k]; if (!p) continue;
    let ico = p.querySelector('.ico');
    if (!ico) { ico = document.createElement('span'); ico.className = 'ico'; p.insertBefore(ico, p.firstChild); restore.push(() => ico.remove()); }
    else { const old = ico.innerHTML; restore.push(() => { ico.innerHTML = old; }); }
    ico.innerHTML = icons[k]();
  }

  // hati nyawa
  const hearts = [];
  if (el.lives) {
    const wrap = document.createElement('span'); wrap.className = 'hud-hearts';
    for (let i = 0; i < maxLives; i++) { const h = document.createElement('span'); h.className = 'hud-heart'; h.innerHTML = heartSVG(); wrap.appendChild(h); hearts.push(h); }
    const oldText = el.lives.textContent; el.lives.textContent = ''; el.lives.appendChild(wrap);
    restore.push(() => { el.lives.textContent = oldText; });
  }

  const st = { first: true, sec: -1, target: 0, disp: 0, coins: -1, boxes: -1, lives: -1 };
  let lastUpdate = 0;
  const writeScore = () => { if (el.score) el.score.textContent = Math.round(st.disp).toLocaleString('id-ID'); };

  function set(s) {
    const anim = !st.first;
    const sec = Math.max(0, Math.ceil(s.time ?? 0));
    if (sec !== st.sec) {
      st.sec = sec; if (el.timer) el.timer.textContent = fmt(sec);
      const warn = sec > 0 && sec <= 10;
      pills.timer && pills.timer.classList.toggle('hud-warn', warn);
      if (warn) pulse(pills.timer, 'hud-tick');
    }
    const score = s.score ?? 0;
    if (score !== st.target) {
      if (anim && score > st.target) pulse(pills.score, 'hud-up');
      st.target = score;
      if (!anim || score < st.disp || performance.now() - lastUpdate > 300) { st.disp = score; writeScore(); }   // tanpa update(): langsung tampil
    }
    if (s.coins !== st.coins) { if (anim && s.coins > st.coins) pulse(pills.coins, 'hud-up'); st.coins = s.coins; if (el.coins) el.coins.textContent = s.coins; }
    if (s.boxes !== st.boxes) { if (anim && s.boxes > st.boxes) pulse(pills.boxes, 'hud-up'); st.boxes = s.boxes; if (el.boxes) el.boxes.textContent = s.boxes; }
    if (s.lives !== st.lives) {
      const dec = st.lives >= 0 && s.lives < st.lives;
      hearts.forEach((h, i) => {
        const on = i < s.lives;
        if (h.classList.contains('off') === on) { h.classList.toggle('off', !on); if (anim) pulse(h, on ? 'hud-gain' : 'hud-lost'); }
      });
      if (anim) pulse(pills.lives, dec ? 'hud-hit' : 'hud-up');
      st.lives = s.lives;
      el.lives && el.lives.setAttribute('aria-label', `${s.lives} dari ${maxLives} nyawa tersisa`);
    }
    st.first = false;
  }
  function update(dt) {
    lastUpdate = performance.now();
    if (Math.abs(st.target - st.disp) > 0.5) { st.disp += (st.target - st.disp) * Math.min(1, dt * 10); writeScore(); }
    else if (st.disp !== st.target) { st.disp = st.target; writeScore(); }
  }
  function dispose() {
    restore.forEach(f => f()); style.remove();
    Object.values(pills).forEach(p => p && p.classList.remove('hud-warn', 'hud-up', 'hud-hit', 'hud-tick'));
  }
  return { set, update, pulse: (k, cls = 'hud-up') => pulse(pills[k], cls), dispose };
}
