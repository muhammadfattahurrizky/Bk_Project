const $ = (id) => document.getElementById(id);
let submissions = [];
let visibleRows = [];          // baris yang sedang tampil (hasil filter)
const selected = new Set();    // id (string) baris yang dicentang
let activeId = null;           // id baris yang sedang dibuka detailnya

async function api(url, options = {}) {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || 'Terjadi kesalahan.');
  return d;
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function resetLoginForm() {
  const form = $('loginForm');
  const u = $('username');
  const p = $('password');
  const err = $('loginError');
  const icon = $('togglePasswordIcon');
  const btn = $('togglePassword');

  if (form) form.reset();
  if (u) u.value = '';
  if (p) {
    p.value = '';
    p.type = 'password';
  }
  if (icon) icon.textContent = 'visibility';
  if (btn) {
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-label', 'Tampilkan password');
  }
  if (err) err.textContent = '';
}

async function checkSession() {
  try {
    await api('/api/admin/me');
    showDashboard();
  } catch {
    resetLoginForm();
    $('loginPanel').classList.remove('hidden');
  }
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginError').textContent = '';
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username: $('username').value, password: $('password').value }),
    });
    resetLoginForm();
    showDashboard();
  } catch (err) {
    $('loginError').textContent = err.message;
  }
});

async function showDashboard() {
  $('loginPanel').classList.add('hidden');
  $('dashboard').classList.remove('hidden');
  await loadSubmissions();
}

async function loadSubmissions() {
  try {
    submissions = await api('/api/admin/submissions');
    $('totalStudents').textContent = submissions.length;
    $('totalBoxes').textContent = submissions.reduce((n, s) => n + s.collected, 0);
    $('averageScore').textContent = submissions.length
      ? Math.round(submissions.reduce((n, s) => n + s.score, 0) / submissions.length)
      : 0;
    $('totalCorrect').textContent = submissions.reduce((n, s) => n + s.correctCount, 0);
    applyFilter();
  } catch (e) {
    $('submissionRows').innerHTML = `<tr><td colspan="7">${esc(e.message)}</td></tr>`;
  }
}

function applyFilter() {
  const q = $('searchInput').value.toLowerCase().trim();
  renderRows(
    q
      ? submissions.filter((s) => [s.studentName, s.school, s.grade].join(' ').toLowerCase().includes(q))
      : submissions
  );
}

function renderRows(rows) {
  visibleRows = rows;
  // Seleksi hanya berlaku untuk data yang tampil (hindari menghapus data tersembunyi)
  const visibleIds = new Set(rows.map((s) => String(s.id)));
  [...selected].forEach((id) => { if (!visibleIds.has(id)) selected.delete(id); });

  const td = 'py-3.5 px-4 font-body text-body-md text-deep-navy';
  $('submissionRows').innerHTML = rows.length
    ? rows
      .map(
        (s) =>
          `<tr data-player-row data-row-id="${s.id}" class="student-row transition-colors duration-state-change"><td class="${td} font-bold">${esc(s.studentName)}</td><td class="${td}">${esc([s.school, s.grade].filter(Boolean).join(' · ') || '-')}</td><td class="${td} tabular-nums font-bold">${s.score}</td><td class="${td} tabular-nums">${s.coins}</td><td class="${td} tabular-nums">${s.collected}</td><td class="${td} text-right"><button data-id="${s.id}" type="button" class="inline-flex items-center bg-comic-yellow text-on-comic-yellow font-label text-label-sm uppercase border-2 border-deep-navy rounded-md px-3.5 py-1.5 comic-shadow comic-shadow-hover transition-transform duration-state-change">DETAIL</button></td><td class="${td} text-center w-14"><label class="row-check"><input type="checkbox" class="row-check__input" data-select="${s.id}" aria-label="Pilih ${esc(s.studentName)}"><span class="row-check__box" aria-hidden="true"></span></label></td></tr>`
      )
      .join('')
    : '<tr><td colspan="7" class="py-gutter-xl px-gutter-md text-center"><img src="/assets/dashboard-empty.svg" alt="" class="mx-auto w-full max-w-xs mb-gutter-sm"><p class="font-headline text-title-lg text-deep-navy">Belum ada hasil permainan.</p><p class="font-body text-body-md text-light-on-surface-variant">Hasil skor, koin, dan refleksi siswa akan muncul di sini setelah permainan selesai.</p></td></tr>';

  syncSelectionUI();
}

// Sinkronkan centang baris, header "pilih semua", tombol Hapus, dan warna baris
function syncSelectionUI() {
  const total = visibleRows.length;
  const count = visibleRows.filter((s) => selected.has(String(s.id))).length;
  const all = $('selectAll');
  if (all) {
    all.disabled = total === 0;
    all.checked = total > 0 && count === total;
    all.indeterminate = count > 0 && count < total;
  }
  $('selectedCount').textContent = selected.size;
  $('deleteSelectedBtn').classList.toggle('hidden', selected.size === 0);
  document.querySelectorAll('#submissionRows tr[data-row-id]').forEach((tr) => {
    const id = tr.dataset.rowId;
    const on = selected.has(id);
    tr.classList.toggle('is-selected', on);
    tr.classList.toggle('is-active', id === activeId);
    const cb = tr.querySelector('input[data-select]');
    if (cb) cb.checked = on;
  });
}

// Delegasi event: centang tidak memicu klik baris
$('submissionRows').addEventListener('change', (e) => {
  const cb = e.target.closest('input[data-select]');
  if (!cb) return;
  if (cb.checked) selected.add(String(cb.dataset.select));
  else selected.delete(String(cb.dataset.select));
  syncSelectionUI();
});

$('submissionRows').addEventListener('click', (e) => {
  if (e.target.closest('.row-check')) return; // klik pada centang: jangan buka detail
  const row = e.target.closest('tr[data-row-id]');
  if (row) showDetail(row.dataset.rowId);
});

$('selectAll').addEventListener('change', (e) => {
  visibleRows.forEach((s) => {
    if (e.target.checked) selected.add(String(s.id));
    else selected.delete(String(s.id));
  });
  syncSelectionUI();
});

$('deleteSelectedBtn').addEventListener('click', async () => {
  const ids = [...selected];
  if (!ids.length) return;
  const n = ids.length;
  try {
    const ok = await showConfirm({
      title: n === 1 ? 'Hapus Data Siswa?' : `Hapus ${n} Data Siswa?`,
      message:
        (n === 1 ? 'Data siswa terpilih' : `${n} data siswa terpilih`) +
        ' akan dihapus permanen, termasuk jawaban dan refleksinya. Tindakan ini tidak bisa dibatalkan.',
      confirmText: 'Ya, Hapus',
      cancelText: 'Batal',
      danger: true,
      onConfirm: () =>
        api('/api/admin/submissions', {
          method: 'DELETE',
          body: JSON.stringify({ ids: ids.map((i) => (Number.isFinite(+i) ? +i : i)) }),
        }),
    });
    if (!ok) return;
    if (activeId && ids.includes(activeId)) {
      $('detailPanel').classList.add('hidden');
      activeId = null;
    }
    selected.clear();
    await loadSubmissions();
    showSuccess(n === 1 ? 'Data siswa berhasil dihapus.' : `${n} data siswa berhasil dihapus.`);
  } catch (err) {
    showError(err.message || 'Data belum bisa dihapus. Silakan coba lagi.', { confirmText: 'Mengerti' });
  }
});

$('searchInput').addEventListener('input', applyFilter);

async function showDetail(id) {
  activeId = String(id);
  syncSelectionUI();
  try {
    const d = await api(`/api/admin/submissions/${id}`);
    $('detailName').textContent = d.studentName;
    $('detailMeta').textContent = `${d.school || 'Sekolah tidak diisi'} · ${d.grade || 'Kelas tidak diisi'} · Skor ${d.score} · ${d.coins} koin · ${d.collected} box · Benar ${d.correctCount} · Salah ${d.wrongCount} · ${d.createdAt}`;
    $('detailAnswers').innerHTML = d.answers.length
      ? d.answers
        .map((a, i) => {
          const ok = a.isCorrect;
          return `<article class="bg-light-surface-variant border-2 border-deep-navy border-l-8 ${ok ? 'border-l-electric-blue' : 'border-l-light-tertiary'} rounded-lg comic-shadow overflow-hidden"><div class="${ok ? 'bg-light-primary-container' : 'bg-light-secondary-container'} border-b-2 border-deep-navy p-gutter-md flex flex-col gap-1"><span class="self-start inline-flex items-center ${ok ? 'bg-light-primary text-light-on-primary' : 'bg-light-tertiary text-light-on-tertiary'} border-2 border-deep-navy rounded-md px-2 py-0.5 font-label text-label-sm uppercase">${ok ? '✓ BENAR' : '✕ SALAH'} · ${esc(a.category)}</span><h3 class="font-label text-body-md font-bold text-deep-navy text-pretty">${i + 1}. ${esc(a.prompt)}</h3></div><div class="p-gutter-md flex flex-col gap-2.5 font-body text-body-md text-deep-navy whitespace-pre-wrap"><p><b class="${ok ? 'text-light-primary' : 'text-light-tertiary'}">Jawaban siswa:</b> ${esc(a.selectedOption)}. ${esc(a.options[a.selectedOption.charCodeAt(0) - 65])}</p><p><b class="text-light-primary">Jawaban benar:</b> ${esc(a.correctOption)}. ${esc(a.options[a.correctOption.charCodeAt(0) - 65])}</p><p class="text-light-on-surface-variant"><b class="text-deep-navy">Pembahasan:</b> ${esc(a.explanation)}</p><p class="bg-light-surface border-2 border-deep-navy rounded-md p-gutter-sm"><b class="text-deep-navy">Pesan motivasi:</b> ${esc(a.motivation || '-')}</p></div></article>`;
        })
        .join('')
      : '<p class="font-body text-body-md text-light-on-surface-variant">Siswa belum mendapatkan Mystery Box.</p>';

    $('detailReflections').innerHTML = [d.reflection1, d.reflection2, d.reflection3]
      .map(
        (v, i) =>
          `<article class="bg-light-surface border-2 border-deep-navy rounded-lg p-gutter-md comic-shadow"><p class="font-label text-label-lg font-bold text-light-primary mb-1">Refleksi ${i + 1}</p><p class="font-body text-body-md text-deep-navy whitespace-pre-wrap">${esc(v || '-')}</p></article>`
      )
      .join('');

    $('detailPanel').classList.remove('hidden');
    $('detailPanel').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    activeId = null;
    syncSelectionUI();
    showError(e.message);
  }
}

$('closeDetail').addEventListener('click', () => {
  $('detailPanel').classList.add('hidden');
  activeId = null;
  syncSelectionUI();
});

$('logoutBtn').addEventListener('click', async () => {
  try {
    await api('/api/admin/logout', { method: 'POST' });
  } finally {
    $('dashboard').classList.add('hidden');
    $('detailPanel').classList.add('hidden');
    selected.clear();
    activeId = null;
    resetLoginForm();
    $('loginPanel').classList.remove('hidden');
  }
});

checkSession();