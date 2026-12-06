/* Kelola Quiz — CRUD bank soal lewat /api/admin/questions */
const $ = (id) => document.getElementById(id);
const MIN_QUESTIONS = 10; // game butuh >= 10 soal agar 10 Mystery Box bisa tuntas

let items = [];
let selectedId = null; // null = mode "SOAL BARU"
let searchTerm = '';

const listContainer = $('quiz-list-container');
const listCountEl = $('list-count');
const quotaNote = $('quota-note');
const editorForm = $('editor-form');
const editorIdEl = $('editor-id');
const editorModeBadge = $('editor-mode-badge');
const editorCategory = $('editor-category');
const editorPrompt = $('editor-prompt');
const editorOpts = { A: $('editor-opt-a'), B: $('editor-opt-b'), C: $('editor-opt-c') };
const editorExplanation = $('editor-explanation');
const editorMotivation = $('editor-motivation');
const editorStatus = $('editor-status');

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

async function ensureAdminSession() {
  const res = await fetch('/api/admin/me', { cache: 'no-store' });
  if (!res.ok) {
    window.location.replace('/admin');
    return false;
  }
  return true;
}

async function api(url, options = {}) {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) {
    location.href = '/admin';
    throw new Error('Sesi admin berakhir. Silakan login kembali.');
  }
  if (!r.ok) throw new Error(d.message || 'Terjadi kesalahan.');
  return d;
}

// Terima bentuk options array ["a","b","c"] maupun objek {A,B,C}
function normalize(q) {
  const raw = Array.isArray(q.options) ? q.options : [q.options?.A, q.options?.B, q.options?.C];
  const key = String(q.correctOption ?? q.correct_option ?? 'A').trim().toUpperCase();
  return {
    id: q.id,
    code: `#Q${String(q.id).padStart(2, '0')}`,
    category: q.category || '',
    prompt: q.prompt || '',
    options: { A: raw[0] || '', B: raw[1] || '', C: raw[2] || '' },
    correct: ['A', 'B', 'C'].includes(key) ? key : 'A',
    explanation: q.explanation || '',
    motivation: q.motivation || '',
  };
}

function showStatus(text, kind = 'ok') {
  editorStatus.textContent = text;
  editorStatus.classList.remove('hidden', 'bg-cyan-accent', 'bg-light-tertiary', 'text-deep-navy', 'text-light-on-tertiary');
  editorStatus.classList.add(...(kind === 'ok' ? ['bg-cyan-accent', 'text-deep-navy'] : ['bg-light-tertiary', 'text-light-on-tertiary']));
}

function renderQuota() {
  const n = items.length;
  const ok = n >= MIN_QUESTIONS;
  quotaNote.textContent = ok
    ? `✓ ${n} soal tersedia — cukup untuk ${MIN_QUESTIONS} Mystery Box per permainan.`
    : `⚠ Baru ${n} soal. Tambah ${MIN_QUESTIONS - n} soal lagi agar pemain bisa menuntaskan ${MIN_QUESTIONS} Mystery Box.`;
}

function renderList() {
  const q = searchTerm.toLowerCase();
  const filtered = items.filter(
    (it) =>
      !q ||
      it.code.toLowerCase().includes(q) ||
      it.prompt.toLowerCase().includes(q) ||
      it.category.toLowerCase().includes(q)
  );
  listCountEl.textContent = filtered.length;
  renderQuota();

  if (!filtered.length) {
    listContainer.innerHTML =
      '<div class="p-gutter-xl text-center text-light-on-surface-variant font-body text-body-md">' +
      (items.length ? 'Tidak ada soal yang cocok dengan pencarian.' : 'Belum ada soal. Klik “SOAL BARU” untuk menambahkan.') +
      '</div>';
    return;
  }

  listContainer.innerHTML = filtered
    .map((it) => {
      const rowBg = it.id === selectedId ? 'bg-light-secondary-container' : 'bg-light-surface-variant hover:bg-light-surface';
      return (
        `<div data-row-id="${it.id}" class="${rowBg} p-gutter-md flex items-center justify-between gap-gutter-sm transition-colors duration-state-change cursor-pointer">` +
        '<div class="flex items-start gap-gutter-sm min-w-0 flex-1">' +
        `<span class="inline-flex items-center justify-center bg-deep-navy text-comic-yellow border-2 border-deep-navy rounded-sm px-2 py-1 font-label text-label-sm font-bold uppercase tabular-nums shrink-0">${esc(it.code)}</span>` +
        '<div class="min-w-0 flex-1">' +
        (it.category ? `<p class="font-label text-label-sm font-bold uppercase text-light-primary">${esc(it.category)}</p>` : '') +
        `<p class="font-body text-body-md font-medium text-deep-navy line-clamp-2 text-pretty">${esc(it.prompt)}</p>` +
        '</div></div>' +
        '<div class="flex items-center gap-2 shrink-0">' +
        `<span class="inline-flex items-center justify-center w-8 h-8 bg-comic-yellow text-on-comic-yellow border-2 border-deep-navy rounded-full font-label text-label-sm font-bold" title="Jawaban Benar">${esc(it.correct)}</span>` +
        `<button type="button" data-action="edit" data-id="${it.id}" aria-label="Edit ${esc(it.code)}" class="w-8 h-8 bg-light-primary text-light-on-primary border-2 border-deep-navy rounded-md flex items-center justify-center comic-shadow comic-shadow-hover transition-transform duration-state-change"><span class="material-symbols-outlined text-label-lg" aria-hidden="true">edit</span></button>` +
        `<button type="button" data-action="delete" data-id="${it.id}" aria-label="Hapus ${esc(it.code)}" class="w-8 h-8 bg-light-tertiary text-light-on-tertiary border-2 border-deep-navy rounded-md flex items-center justify-center comic-shadow comic-shadow-hover transition-transform duration-state-change"><span class="material-symbols-outlined text-label-lg" aria-hidden="true">delete</span></button>` +
        '</div></div>'
      );
    })
    .join('');
}

function loadIntoEditor(item) {
  editorStatus.classList.add('hidden');
  if (item) {
    selectedId = item.id;
    editorIdEl.value = item.id;
    editorModeBadge.textContent = `EDIT ${item.code}`;
    editorCategory.value = item.category;
    editorPrompt.value = item.prompt;
    editorOpts.A.value = item.options.A;
    editorOpts.B.value = item.options.B;
    editorOpts.C.value = item.options.C;
    editorExplanation.value = item.explanation;
    editorMotivation.value = item.motivation;
    const radio = editorForm.querySelector(`input[name="rightAnswer"][value="${item.correct}"]`);
    if (radio) radio.checked = true;
  } else {
    selectedId = null;
    editorIdEl.value = '';
    editorModeBadge.textContent = 'SOAL BARU';
    editorForm.reset();
    editorForm.querySelector('input[name="rightAnswer"][value="A"]').checked = true;
  }
  renderList();
}

async function loadAll(selectId) {
  try {
    const data = await api('/api/admin/questions');
    items = (Array.isArray(data) ? data : data.questions || []).map(normalize);
    const target = items.find((i) => i.id === selectId) || items[0] || null;
    loadIntoEditor(target);
  } catch (e) {
    listContainer.innerHTML = `<div class="p-gutter-xl text-center text-light-tertiary font-body text-body-md font-bold">${esc(e.message)}</div>`;
    quotaNote.textContent = 'Gagal memuat bank soal.';
  }
}

$('split-search-input').addEventListener('input', (e) => {
  searchTerm = e.target.value;
  renderList();
});

$('new-question-btn').addEventListener('click', () => loadIntoEditor(null));

$('cancel-edit-btn').addEventListener('click', () => {
  const current = items.find((q) => q.id === selectedId) || items[0] || null;
  loadIntoEditor(current);
});

listContainer.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (btn) {
    const id = Number(btn.dataset.id);
    const found = items.find((q) => q.id === id);
    if (!found) return;
        if (btn.dataset.action === 'edit') {
      loadIntoEditor(found);
    } else {
      try {
        const ok = await showConfirm({
          title: 'Hapus Soal?',
          message: `Soal ${found.code} akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.`,
          confirmText: 'Ya, Hapus',
          cancelText: 'Batal',
          danger: true,
          onConfirm: () => api(`/api/admin/questions/${id}`, { method: 'DELETE' }),
        });
        if (ok) await loadAll(selectedId === id ? null : selectedId);
      } catch (err) {
        showStatus(err.message, 'error');
      }
    }
    return;
  }
  const row = e.target.closest('[data-row-id]');
  if (row) {
    const found = items.find((q) => q.id === Number(row.dataset.rowId));
    if (found) loadIntoEditor(found);
  }
});

editorForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const correct = editorForm.querySelector('input[name="rightAnswer"]:checked')?.value || 'A';
  const body = {
    category: editorCategory.value.trim(),
    prompt: editorPrompt.value.trim(),
    options: [editorOpts.A.value.trim(), editorOpts.B.value.trim(), editorOpts.C.value.trim()],
    correctOption: correct,
    explanation: editorExplanation.value.trim(),
    motivation: editorMotivation.value.trim(),
  };
  const id = editorIdEl.value ? Number(editorIdEl.value) : null;
  const submitBtn = editorForm.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try {
    const saved = await api(id ? `/api/admin/questions/${id}` : '/api/admin/questions', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(body),
    });
    await loadAll(saved?.id ?? id);
    showStatus(id ? 'Perubahan berhasil disimpan!' : 'Soal baru berhasil ditambahkan!');
  } catch (err) {
    showStatus(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
  }
});

// Cek sesi admin dulu, lalu muat bank soal
api('/api/admin/me')
  .then(() => loadAll())
  .catch(() => {
    location.href = '/admin';
  });
