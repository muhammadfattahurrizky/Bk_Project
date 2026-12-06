require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const db = require('./src/database');
const adminQuizRoutes = require('./admin-quiz-routes');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const ALLOWED_END_REASONS = new Set([
  'MYSTERY_BOX_COMPLETE',
  'WAKTU HABIS',
  'NYAWA HABIS',
  'DIHENTIKAN PEMAIN'
]);

if (
  !process.env.ADMIN_USERNAME ||
  !process.env.ADMIN_PASSWORD ||
  !process.env.SESSION_SECRET
) {
  console.error(
    'Konfigurasi belum lengkap. Salin .env.example menjadi .env lalu isi ADMIN_USERNAME, ADMIN_PASSWORD, dan SESSION_SECRET.'
  );
  process.exit(1);
}

const adminAccounts = [
  {
    username: process.env.ADMIN_USERNAME,
    passwordHash: bcrypt.hashSync(process.env.ADMIN_PASSWORD, 10)
  }
];

if (process.env.ADMIN2_USERNAME && process.env.ADMIN2_PASSWORD) {
  adminAccounts.push({
    username: process.env.ADMIN2_USERNAME,
    passwordHash: bcrypt.hashSync(process.env.ADMIN2_PASSWORD, 10)
  });
}

function isHttpsRequest(req) {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function requireAdmin(req, res, next) {
  if (!req.session?.isAdmin) {
    return res.status(401).json({ message: 'Silakan login sebagai admin BK terlebih dahulu.' });
  }
  return next();
}

function parseIntId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '150kb' }));

app.use(
  session({
    name: 'cybersmart.sid',
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    proxy: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' ? 'auto' : false,
      maxAge: 4 * 60 * 60 * 1000
    }
  })
);

app.use((req, res, next) => {
  if (
    process.env.NODE_ENV === 'production' &&
    req.session &&
    req.session.cookie &&
    req.session.cookie.secure === 'auto'
  ) {
    req.session.cookie.secure = isHttpsRequest(req);
  }
  next();
});

app.use(express.static(PUBLIC_DIR));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build')));
app.use(
  '/vendor/three/jsm',
  express.static(path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'))
);

/* ---------------- Routes: Admin Quiz ---------------- */
app.use('/api/admin/questions', requireAdmin, adminQuizRoutes());

/* ---------------- Routes: Public Game & Submissions ---------------- */
app.get('/api/questions', async (req, res) => {
  try {
    const questions = await db.getQuestions();
    return res.json(questions);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Gagal memuat daftar pertanyaan.' });
  }
});

app.post('/api/submissions', async (req, res) => {
  try {
    const body = req.body || {};
    const name = typeof body.studentName === 'string' ? body.studentName.trim() : '';
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ message: 'Nama pemain wajib diisi (2–80 karakter).' });
    }

    if (!Array.isArray(body.answers) || body.answers.length > 16) {
      return res.status(400).json({ message: 'Format jawaban tidak valid.' });
    }

    const ids = body.answers.map((a) => Number(a.questionId));
    if (ids.some((x) => !Number.isInteger(x)) || new Set(ids).size !== ids.length) {
      return res.status(400).json({ message: 'Ada pertanyaan tidak valid atau duplikat.' });
    }

    const qs = ids.length ? await db.getQuestionsByIds(ids) : [];
    if (qs.length !== ids.length) {
      return res.status(400).json({ message: 'Pertanyaan tidak ditemukan.' });
    }

    const answerRows = body.answers.map((a) => {
      const q = qs.find((x) => Number(x.id) === Number(a.questionId));
      const selected = String(a.selectedOption || '').toUpperCase();
      if (!['A', 'B', 'C'].includes(selected)) {
        throw new Error('Pilihan jawaban harus A, B, atau C.');
      }
      return {
        questionId: Number(a.questionId),
        selected,
        isCorrect: selected === q.correctOption
      };
    });

    const reflections = Array.isArray(body.reflections)
      ? body.reflections.slice(0, 3).map((x) => String(x || '').trim().slice(0, 1200))
      : [];
    if (reflections.length !== 3 || reflections.some((x) => !x)) {
      return res.status(400).json({ message: 'Lengkapi ketiga pertanyaan refleksi.' });
    }

    const rawEndReason = typeof body.endReason === 'string' ? body.endReason.trim() : '';
    const endReason = ALLOWED_END_REASONS.has(rawEndReason) ? rawEndReason : 'WAKTU HABIS';

    const correct = answerRows.filter((a) => a.isCorrect).length;
    const wrong = answerRows.length - correct;
    const score = Math.max(0, Math.min(100000, Number(body.score) || 0));

    const id = await db.createSubmission({
      studentName: name,
      school: String(body.school || '').slice(0, 100),
      grade: String(body.grade || '').slice(0, 30),
      score: Math.round(score),
      collected: Math.min(16, Math.max(0, Number(body.collected) || 0)),
      coins: Math.max(0, Math.min(9999, Number(body.coins) || 0)),
      correctCount: correct,
      wrongCount: wrong,
      durationSeconds: Math.max(0, Math.min(300, Number(body.durationSeconds) || 0)),
      endReason,
      reflections,
      answerRows
    });

    return res.status(201).json({
      message: 'Hasil permainan dan refleksi berhasil disimpan.',
      submissionId: id,
      correct,
      wrong
    });
  } catch (err) {
    return res.status(400).json({ message: err.message || 'Gagal menyimpan hasil.' });
  }
});

/* ---------------- Routes: Admin Auth & Submissions ---------------- */
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  const account = adminAccounts.find((x) => x.username === username);
  if (!account || typeof password !== 'string' || !bcrypt.compareSync(password, account.passwordHash)) {
    return res.status(401).json({ message: 'Username atau password salah.' });
  }
  req.session.isAdmin = true;
  req.session.adminUsername = account.username;
  return res.json({ message: 'Login berhasil.', username: account.username });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  req.session.destroy(() => res.json({ message: 'Logout berhasil.' }));
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  return res.json({ username: req.session.adminUsername });
});

app.get('/api/admin/submissions', requireAdmin, async (req, res) => {
  try {
    const rows = await db.listSubmissions();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Gagal mengambil daftar hasil siswa.' });
  }
});

app.get('/api/admin/submissions/:id', requireAdmin, async (req, res) => {
  try {
    const id = parseIntId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'ID tidak valid.' });
    }
    const detail = await db.getSubmissionById(id);
    if (!detail) {
      return res.status(404).json({ message: 'Data tidak ditemukan.' });
    }
    return res.json(detail);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Gagal mengambil detail hasil siswa.' });
  }
});

app.delete('/api/admin/submissions', requireAdmin, async (req, res) => {
  try {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(raw.map(Number))];
    if (!ids.length || ids.length > 500 || ids.some((x) => !Number.isInteger(x) || x <= 0)) {
      return res.status(400).json({ message: 'Pilih minimal satu data siswa yang valid.' });
    }
    const deleted = await db.deleteSubmissions(ids);
    if (!deleted) {
      return res.status(404).json({ message: 'Data tidak ditemukan atau sudah dihapus.' });
    }
    return res.json({ ok: true, deleted });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Gagal menghapus data siswa.' });
  }
});

/* ---------------- Routes: HTML Pages ---------------- */
app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.get('/admin-quiz', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin-quiz.html')));
app.get('/admin-quiz.html', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin-quiz.html')));
app.get('/game', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'game.html')));

db.init()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Cyber Smart Run berjalan di http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Gagal menginisialisasi database:', err);
    process.exit(1);
  });