const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const dataDir = path.join(__dirname, '..', 'data');
const dbFile = path.join(dataDir, 'cyber-smart.json');

const questionBank = [
  {
    id: 101,
    prompt: 'Melihat teman melakukan sesuatu yang membuat kesal, muncul keinginan untuk menyindirnya melalui media sosial. Apa yang sebaiknya dilakukan?',
    category: 'Mengendalikan Emosi',
    options: [
      'Membuat postingan sindiran agar teman tersebut mengetahui rasa kesal.',
      'Menahan diri dan menyampaikan perasaan secara langsung dengan baik.',
      'Mengunggah status sindiran agar teman-teman lain ikut mengetahui masalahnya.'
    ],
    correct_option: 'B',
    explanation: 'Menahan diri dan menyampaikan perasaan secara langsung dengan baik merupakan tindakan yang tepat. Membuat postingan sindiran di media sosial dapat memperkeruh masalah, menimbulkan kesalahpahaman, bahkan menyakiti perasaan orang lain. Jika ada sesuatu yang mengganggu, sebaiknya komunikasikan secara baik-baik tanpa melibatkan orang lain di media sosial.',
    motivation: 'Kendalikan emosi sebelum mengetik, karena satu unggahan bisa berdampak panjang.'
  },
  {
    id: 102,
    prompt: 'Kamu memiliki foto atau video teman yang memalukan. Kamu merasa konten tersebut lucu dan ingin mengunggahnya ke media sosial sebagai bahan lelucon. Apa yang sebaiknya kamu lakukan?',
    category: 'Privasi Teman',
    options: [
      'Tetap mengunggah foto atau video tersebut karena hanya sekadar bercanda.',
      'Mengunggahnya ke grup pertemanan saja agar tidak diketahui banyak orang.',
      'Tidak mengunggahnya karena dapat mempermalukan teman dan melanggar privasinya.'
    ],
    correct_option: 'C',
    explanation: 'Mengunggah foto atau video yang mempermalukan teman tanpa izin bukanlah bentuk candaan yang tepat. Meskipun tujuannya hanya bercanda, konten tersebut bisa membuat teman merasa malu, tersinggung, bahkan menjadi korban cyberbullying. Sebaiknya hargai privasi orang lain dengan meminta izin sebelum membagikan foto atau video mereka.',
    motivation: 'Menghargai privasi teman adalah tanda kedewasaan di ruang digital.'
  },
  {
    id: 103,
    prompt: 'Ketika kamu melihat unggahan teman yang pendapatnya berbeda dengan pendapatmu, kamu merasa tidak setuju dan ingin memberikan komentar. Apa yang sebaiknya kamu lakukan?',
    category: 'Etika Berkomentar',
    options: [
      'Menuliskan komentar kasar agar teman tersebut menyadari bahwa pendapatnya salah.',
      'Menyampaikan ketidaksetujuan dengan bahasa yang sopan tanpa menghina atau merendahkan.',
      'Mengajak teman lain untuk ikut berkomentar negatif agar pendapatmu didukung banyak orang.'
    ],
    correct_option: 'B',
    explanation: 'Menyampaikan pendapat dengan bahasa yang sopan merupakan bentuk etika dalam menggunakan media sosial. Setiap orang memiliki hak untuk menyampaikan pendapat, tetapi perbedaan pandangan sebaiknya disikapi dengan saling menghargai. Komentar kasar, hinaan, atau ajakan untuk menyerang seseorang dapat menimbulkan konflik dan termasuk perilaku yang tidak baik di ruang digital. Oleh karena itu, sebelum berkomentar, pikirkan terlebih dahulu apakah perkataan kita dapat menyakiti orang lain.',
    motivation: 'Berbeda pendapat itu wajar, tetap sopan agar diskusi tetap sehat.'
  },
  {
    id: 104,
    prompt: 'Kamu menerima pesan melalui Instagram dari akun yang mengaku sebagai pihak resmi sebuah aplikasi. Akun tersebut mengatakan bahwa kamu mendapatkan hadiah dan meminta kode OTP serta kata sandi untuk mencairkannya. Apa yang sebaiknya kamu lakukan?',
    category: 'Keamanan Data Pribadi',
    options: [
      'Memberikan kode OTP dan kata sandi karena hadiah tersebut terlihat menarik.',
      'Mengirimkan kode OTP saja karena kata sandi akun tidak perlu diberikan.',
      'Tidak memberikan kode OTP maupun kata sandi dan memeriksa kebenaran informasi melalui saluran resmi aplikasi.'
    ],
    correct_option: 'C',
    explanation: 'Kode OTP dan kata sandi merupakan informasi pribadi yang harus dijaga kerahasiaannya. Memberikan informasi tersebut kepada orang lain dapat menyebabkan akun diambil alih atau disalahgunakan. Pesan yang menawarkan hadiah belum tentu benar dan bisa menjadi cara pelaku melakukan penipuan atau phishing. Oleh karena itu, jangan pernah membagikan kode OTP dan kata sandi, serta selalu periksa informasi melalui saluran resmi.',
    motivation: 'Jaga OTP dan kata sandi seperti menjaga kunci rumah sendiri.'
  },
  {
    id: 105,
    prompt: 'Setelah selesai mengerjakan tugas, kamu merasa lelah dan ingin membuka media sosial "sebentar saja". Tanpa sadar, kamu sudah menghabiskan waktu berjam-jam dan tugas berikutnya menjadi tertunda. Apa yang sebaiknya kamu lakukan?',
    category: 'Manajemen Waktu',
    options: [
      'Terus menggulir media sosial karena sudah terlanjur menghabiskan banyak waktu.',
      'Menetapkan batas waktu penggunaan media sosial dan menyalakan pengingat atau timer.',
      'Menyalahkan aplikasi media sosial karena membuat waktu terbuang.'
    ],
    correct_option: 'B',
    explanation: 'Menetapkan batas waktu dan menggunakan pengingat membantu mengontrol durasi bermain media sosial agar tidak mengganggu kewajiban utama. Mengatur waktu secara sadar membuat penggunaan media sosial tetap seimbang dengan belajar dan istirahat.',
    motivation: 'Kamu yang memegang kendali atas waktumu, bukan layar ponselmu.'
  },
  {
    id: 106,
    prompt: 'Kamu melihat kabar mengejutkan di media sosial tentang kejadian di sekolah yang belum jelas kebenarannya. Banyak teman langsung membagikan ulang kabar tersebut. Apa yang sebaiknya kamu lakukan?',
    category: 'Literasi Informasi & Hoaks',
    options: [
      'Langsung membagikan ulang agar tidak ketinggalan informasi terbaru.',
      'Memeriksa kebenaran informasi dari sumber terpercaya sebelum ikut menyebarkannya.',
      'Ikut membuat spekulasi di kolom komentar agar semakin ramai.'
    ],
    correct_option: 'B',
    explanation: 'Memverifikasi informasi sebelum membagikan sangat penting agar kita tidak ikut menyebarkan hoaks yang dapat meresahkan banyak orang. Pastikan kabar berasal dari sumber resmi atau dapat dipertanggungjawabkan.',
    motivation: 'Saring sebelum sharing agar ruang digital tetap jernih.'
  },
  {
    id: 107,
    prompt: 'Ada seorang teman sekelas yang sering diejek atau dijadikan bahan candaan buruk di grup chat hingga ia jarang berbicara. Apa yang sebaiknya kamu lakukan?',
    category: 'Empati & Anti-Bullying',
    options: [
      'Ikut menertawakan agar dianggap kompak oleh anggota grup.',
      'Diam saja karena merasa bukan urusan pribadi.',
      'Menegur dengan baik agar ejekan dihentikan dan menanyakan kabar teman tersebut secara pribadi.'
    ],
    correct_option: 'C',
    explanation: 'Menunjukkan empati dan menolak perundungan di ruang digital membantu menciptakan lingkungan yang aman bagi semua orang. Dukungan kecil kepada teman yang terdampak dapat sangat berarti.',
    motivation: 'Satu sikap peduli bisa menghentikan luka yang tidak terlihat.'
  },
  {
    id: 108,
    prompt: 'Kamu ingin mengunggah foto kegiatan bersama teman-teman. Salah satu teman terlihat kurang nyaman dengan pose fotonya. Apa yang sebaiknya kamu lakukan?',
    category: 'Persetujuan & Privasi',
    options: [
      'Tetap mengunggahnya karena mayoritas teman setuju.',
      'Menanyakan persetujuannya terlebih dahulu atau memilih foto lain yang semua merasa nyaman.',
      'Mengunggahnya lalu menandai namanya tanpa memberi tahu.'
    ],
    correct_option: 'B',
    explanation: 'Persetujuan bersama penting dalam membagikan foto yang melibatkan orang lain. Menghargai kenyamanan teman menjaga hubungan pertemanan tetap saling percaya.',
    motivation: 'Kenyamanan bersama lebih penting daripada sekadar mengejar unggahan.'
  },
  {
    id: 109,
    prompt: 'Akun media sosialmu tiba-tiba mengeluarkan notifikasi login dari perangkat yang tidak dikenal. Apa langkah pertama yang sebaiknya kamu lakukan?',
    category: 'Keamanan Akun',
    options: [
      'Mengabaikannya selama akun masih bisa dibuka.',
      'Segera mengganti kata sandi, mengaktifkan autentikasi dua faktor (2FA), dan memeriksa sesi aktif.',
      'Menghapus aplikasi selamanya tanpa mengamankan akun.'
    ],
    correct_option: 'B',
    explanation: 'Mengganti kata sandi dengan kombinasi kuat, mengaktifkan 2FA, dan mengakhiri sesi mencurigakan adalah langkah cepat untuk mengamankan akun dari peretasan.',
    motivation: 'Bertindak cepat mengamankan akun menyelamatkan data dan reputasimu.'
  },
  {
    id: 110,
    prompt: 'Saat membandingkan kehidupan sehari-harimu dengan unggahan liburan atau pencapaian orang lain di media sosial, kamu merasa kurang percaya diri. Apa yang sebaiknya kamu lakukan?',
    category: 'Kesehatan Mental Digital',
    options: [
      'Membandingkan diri terus-menerus agar merasa tertekan.',
      'Mengingat bahwa media sosial sering menampilkan sisi terbaik yang dikurasi, lalu fokus pada proses dan kesehatan dirimu sendiri.',
      'Membalas dengan unggahan berlebihan agar terlihat lebih hebat.'
    ],
    correct_option: 'B',
    explanation: 'Unggahan di media sosial tidak selalu menggambarkan kenyataan utuh seseorang. Menjaga kesehatan mental berarti fokus pada perkembangan diri sendiri dan mengambil jeda saat diperlukan.',
    motivation: 'Nilai dirimu tidak ditentukan oleh sorotan layar orang lain.'
  },
  {
    id: 111,
    prompt: 'Kamu menemukan tautan unduhan aplikasi atau file gratis yang menjanjikan fitur premium di kolom komentar video. Apa yang sebaiknya kamu lakukan?',
    category: 'Keamanan Digital',
    options: [
      'Langsung mengunduh dan menjalankannya di perangkat utama.',
      'Menghindari tautan tidak resmi yang berisiko mengandung malware atau pencurian data.',
      'Membagikannya ke banyak teman untuk dicoba bersama.'
    ],
    correct_option: 'B',
    explanation: 'Tautan atau file dari sumber tidak resmi sering dimanfaatkan untuk menyebarkan program berbahaya atau mencuri informasi pribadi. Gunakan toko aplikasi atau situs resmi.',
    motivation: 'Waspada pada yang serba instan agar perangkat dan datamu tetap aman.'
  },
  {
    id: 112,
    prompt: 'Ketika terjadi diskusi panas di kolom komentar sebuah isu, emosi mulai terpancing dan ingin membalas dengan sarkasme. Apa yang sebaiknya kamu lakukan?',
    category: 'Regulasi Diri',
    options: [
      'Mengetik balasan panjang saat sedang emosi.',
      'Menarik napas sejenak, menutup komentar, atau menunda menanggapi sampai emosi mereda.',
      'Menantang debat terbuka agar terlihat menang.'
    ],
    correct_option: 'B',
    explanation: 'Memberi jeda saat emosi memuncak mencegah ucapan impulsif yang bisa memperburuk keadaan. Menenangkan diri terlebih dahulu membuat respons lebih bijak.',
    motivation: 'Jeda sejenak sering kali menyelamatkan banyak hal.'
  }
];

const usePostgres = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());

let pool = null;
let store = null;

function formatLocalTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function cleanIndicatorValue(value) {
  return String(value ?? 'Umum').trim().slice(0, 120) || 'Umum';
}

function normalizeQuestion(row) {
  let options = [];
  if (Array.isArray(row.options)) {
    options = row.options;
  } else if (typeof row.options_json === 'string' && row.options_json.trim()) {
    try {
      options = JSON.parse(row.options_json);
    } catch {
      options = [];
    }
  }
  return {
    id: Number(row.id),
    prompt: row.prompt,
    category: row.category,
    options,
    correctOption: row.correct_option ?? row.correctOption,
    explanation: row.explanation,
    motivation: row.motivation
  };
}

function createPgPool(connectionString) {
  const trimmed = connectionString.trim();
  const isLocal = /localhost|127\.0\.0\.1/i.test(trimmed);
  const sslModeMatch = trimmed.match(/[?&]sslmode=([^&]+)/i);
  const sslMode = sslModeMatch ? decodeURIComponent(sslModeMatch[1]).toLowerCase() : '';

  let sslConfig = false;
  if (!isLocal) {
    if (sslMode === 'disable') {
      sslConfig = false;
    } else if (sslMode === 'no-verify') {
      sslConfig = { rejectUnauthorized: false };
    } else {
      sslConfig = { rejectUnauthorized: true };
    }
  }

  return new Pool({
    connectionString: trimmed,
    ssl: sslConfig
  });
}

function loadJsonStore() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(dbFile)) {
    const initial = {
      questions: questionBank,
      submissions: [],
      answers: [],
      nextQuestionId: 113,
      nextSubmissionId: 1,
      nextAnswerId: 1
    };
    fs.writeFileSync(dbFile, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }

  const raw = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  return {
    questions: Array.isArray(raw.questions) && raw.questions.length ? raw.questions : questionBank,
    submissions: Array.isArray(raw.submissions) ? raw.submissions : [],
    answers: Array.isArray(raw.answers) ? raw.answers : [],
    nextQuestionId: raw.nextQuestionId || ((raw.questions?.length || 0) + 1),
    nextSubmissionId: raw.nextSubmissionId || ((raw.submissions?.length || 0) + 1),
    nextAnswerId: raw.nextAnswerId || ((raw.answers?.length || 0) + 1)
  };
}

function saveJsonStore() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(dbFile, JSON.stringify(store, null, 2), 'utf8');
}

async function init() {
  if (usePostgres) {
    pool = createPgPool(process.env.DATABASE_URL);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS questions (
        id INTEGER PRIMARY KEY,
        prompt TEXT NOT NULL,
        category TEXT NOT NULL,
        options_json TEXT NOT NULL,
        correct_option TEXT NOT NULL,
        explanation TEXT NOT NULL,
        motivation TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS submissions (
        id SERIAL PRIMARY KEY,
        student_name TEXT NOT NULL,
        school TEXT NOT NULL DEFAULT '',
        grade TEXT NOT NULL DEFAULT '',
        score INTEGER NOT NULL DEFAULT 0,
        collected INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        coins INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0,
        wrong_count INTEGER NOT NULL DEFAULT 0,
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        reflection1 TEXT NOT NULL DEFAULT '',
        reflection2 TEXT NOT NULL DEFAULT '',
        reflection3 TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS answers (
        id SERIAL PRIMARY KEY,
        submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
        question_id INTEGER NOT NULL REFERENCES questions(id),
        answer TEXT NOT NULL,
        selected_option TEXT NOT NULL,
        is_correct INTEGER NOT NULL DEFAULT 0
      );
    `);

    const { rows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM questions');
    if ((rows[0]?.cnt || 0) === 0) {
      for (const q of questionBank) {
        await pool.query(
          `INSERT INTO questions (id, prompt, category, options_json, correct_option, explanation, motivation)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [q.id, q.prompt, q.category, JSON.stringify(q.options), q.correct_option, q.explanation, q.motivation]
        );
      }
    }
    console.log('Terhubung ke database PostgreSQL (Neon).');
  } else {
    store = loadJsonStore();
    console.log('DATABASE_URL belum diatur — menggunakan penyimpanan JSON lokal (data/cyber-smart.json).');
  }
}

async function getQuestions() {
  if (usePostgres) {
    const { rows } = await pool.query(
      'SELECT id, prompt, category, options_json, correct_option, explanation, motivation FROM questions ORDER BY id'
    );
    return rows.map(normalizeQuestion);
  }
  return [...store.questions].sort((a, b) => a.id - b.id).map(normalizeQuestion);
}

async function getQuestionsByIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  if (usePostgres) {
    const placeholders = ids.map((_, idx) => `$${idx + 1}`).join(', ');
    const { rows } = await pool.query(
      `SELECT id, prompt, category, options_json, correct_option, explanation, motivation FROM questions WHERE id IN (${placeholders})`,
      ids
    );
    return rows.map(normalizeQuestion);
  }
  const idSet = new Set(ids.map(Number));
  return store.questions.filter((q) => idSet.has(Number(q.id))).map(normalizeQuestion);
}

async function createSubmission({
  studentName,
  school,
  grade,
  score,
  collected,
  coins,
  correctCount,
  wrongCount,
  durationSeconds,
  reflections,
  answerRows
}) {
  const createdAt = formatLocalTimestamp();

  if (usePostgres) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const subRes = await client.query(
        `INSERT INTO submissions (
          student_name, school, grade, score, collected, created_at,
          coins, correct_count, wrong_count, duration_seconds,
          reflection1, reflection2, reflection3
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING id`,
        [
          studentName,
          school,
          grade,
          score,
          collected,
          createdAt,
          coins,
          correctCount,
          wrongCount,
          durationSeconds,
          reflections[0],
          reflections[1],
          reflections[2]
        ]
      );
      const submissionId = subRes.rows[0].id;

      for (const a of answerRows) {
        await client.query(
          `INSERT INTO answers (submission_id, question_id, answer, selected_option, is_correct)
           VALUES ($1, $2, $3, $4, $5)`,
          [submissionId, a.questionId, a.selected, a.selected, a.isCorrect ? 1 : 0]
        );
      }

      await client.query('COMMIT');
      return submissionId;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const submissionId = store.nextSubmissionId++;
  store.submissions.push({
    id: submissionId,
    student_name: studentName,
    school,
    grade,
    score,
    collected,
    created_at: createdAt,
    coins,
    correct_count: correctCount,
    wrong_count: wrongCount,
    duration_seconds: durationSeconds,
    reflection1: reflections[0],
    reflection2: reflections[1],
    reflection3: reflections[2]
  });

  for (const a of answerRows) {
    store.answers.push({
      id: store.nextAnswerId++,
      submission_id: submissionId,
      question_id: a.questionId,
      answer: a.selected,
      selected_option: a.selected,
      is_correct: a.isCorrect ? 1 : 0
    });
  }

  saveJsonStore();
  return submissionId;
}

async function listSubmissions() {
  if (usePostgres) {
    const { rows } = await pool.query(`
      SELECT
        id,
        student_name AS "studentName",
        school,
        grade,
        score,
        collected,
        coins,
        correct_count AS "correctCount",
        wrong_count AS "wrongCount",
        created_at AS "createdAt"
      FROM submissions
      ORDER BY id DESC
    `);
    return rows;
  }

  return [...store.submissions]
    .sort((a, b) => b.id - a.id)
    .map((s) => ({
      id: s.id,
      studentName: s.student_name,
      school: s.school,
      grade: s.grade,
      score: s.score,
      collected: s.collected,
      coins: s.coins,
      correctCount: s.correct_count,
      wrongCount: s.wrong_count,
      createdAt: s.created_at
    }));
}

async function getSubmissionById(id) {
  if (usePostgres) {
    const subRes = await pool.query(
      `SELECT
        id,
        student_name AS "studentName",
        school,
        grade,
        score,
        collected,
        coins,
        correct_count AS "correctCount",
        wrong_count AS "wrongCount",
        duration_seconds AS "durationSeconds",
        created_at AS "createdAt",
        reflection1,
        reflection2,
        reflection3
      FROM submissions
      WHERE id = $1`,
      [id]
    );
    const sub = subRes.rows[0];
    if (!sub) return null;

    const ansRes = await pool.query(
      `SELECT
        q.prompt,
        q.category,
        q.options_json,
        q.correct_option AS "correctOption",
        q.explanation,
        q.motivation,
        a.selected_option AS "selectedOption",
        a.is_correct AS "isCorrect"
      FROM answers a
      JOIN questions q ON q.id = a.question_id
      WHERE a.submission_id = $1
      ORDER BY a.id`,
      [id]
    );

    const answers = ansRes.rows.map((row) => {
      const norm = normalizeQuestion(row);
      return {
        prompt: row.prompt,
        category: row.category,
        options: norm.options,
        correctOption: row.correctOption,
        explanation: row.explanation,
        motivation: row.motivation,
        selectedOption: row.selectedOption,
        isCorrect: row.isCorrect
      };
    });

    return { ...sub, answers };
  }

  const sub = store.submissions.find((item) => Number(item.id) === Number(id));
  if (!sub) return null;

  const ansList = store.answers
    .filter((a) => Number(a.submission_id) === Number(id))
    .sort((a, b) => a.id - b.id)
    .map((a) => {
      const q = store.questions.find((item) => Number(item.id) === Number(a.question_id)) || {};
      const normQ = normalizeQuestion(q);
      return {
        prompt: q.prompt || '',
        category: q.category || '',
        options: normQ.options,
        correctOption: q.correct_option || '',
        explanation: q.explanation || '',
        motivation: q.motivation || '',
        selectedOption: a.selected_option,
        isCorrect: a.is_correct
      };
    });

  return {
    id: sub.id,
    studentName: sub.student_name,
    school: sub.school,
    grade: sub.grade,
    score: sub.score,
    collected: sub.collected,
    coins: sub.coins,
    correctCount: sub.correct_count,
    wrongCount: sub.wrong_count,
    durationSeconds: sub.duration_seconds,
    createdAt: sub.created_at,
    reflection1: sub.reflection1,
    reflection2: sub.reflection2,
    reflection3: sub.reflection3,
    answers: ansList
  };
}

async function deleteSubmissions(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger))];
  if (!list.length) return 0;

  if (usePostgres) {
    const res = await pool.query(
      `WITH del_answers AS (
         DELETE FROM answers WHERE submission_id = ANY($1::int[])
       )
       DELETE FROM submissions WHERE id = ANY($1::int[])`,
      [list]
    );
    return res.rowCount;
  }

  const idSet = new Set(list);
  const before = store.submissions.length;
  store.submissions = store.submissions.filter((s) => !idSet.has(Number(s.id)));
  store.answers = store.answers.filter((a) => !idSet.has(Number(a.submission_id)));
  const deleted = before - store.submissions.length;
  if (deleted) saveJsonStore();
  return deleted;
}

async function getNextQuestionId() {
  if (usePostgres) {
    const { rows } = await pool.query('SELECT COALESCE(MAX(id), 100)::int + 1 AS next_id FROM questions');
    return Number(rows[0]?.next_id || 101);
  }
  const maxId = store.questions.reduce((m, q) => Math.max(m, Number(q.id) || 0), 100);
  return Math.max(store.nextQuestionId || 0, maxId + 1);
}

async function createQuestion({ category, prompt, options, correctOption, explanation, motivation }) {
  const cleanCat = cleanIndicatorValue(category);
  const cleanPrompt = String(prompt || '').trim();
  const cleanOptions = Array.isArray(options) ? options.map((o) => String(o ?? '').trim()) : [];
  const cleanCorrect = String(correctOption || '').trim().toUpperCase();
  const cleanExplanation = String(explanation || '').trim();
  const cleanMotivation = String(motivation || '').trim();

  if (usePostgres) {
    const nextId = await getNextQuestionId();
    const { rows } = await pool.query(
      `INSERT INTO questions (id, prompt, category, options_json, correct_option, explanation, motivation)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, prompt, category, options_json, correct_option, explanation, motivation`,
      [nextId, cleanPrompt, cleanCat, JSON.stringify(cleanOptions), cleanCorrect, cleanExplanation, cleanMotivation]
    );
    return normalizeQuestion(rows[0]);
  }

  const id = await getNextQuestionId();
  store.nextQuestionId = id + 1;
  const record = {
    id,
    prompt: cleanPrompt,
    category: cleanCat,
    options: cleanOptions,
    correct_option: cleanCorrect,
    explanation: cleanExplanation,
    motivation: cleanMotivation
  };
  store.questions.push(record);
  saveJsonStore();
  return normalizeQuestion(record);
}

async function updateQuestion(id, { category, prompt, options, correctOption, explanation, motivation }) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) return null;

  const cleanCat = cleanIndicatorValue(category);
  const cleanPrompt = String(prompt || '').trim();
  const cleanOptions = Array.isArray(options) ? options.map((o) => String(o ?? '').trim()) : [];
  const cleanCorrect = String(correctOption || '').trim().toUpperCase();
  const cleanExplanation = String(explanation || '').trim();
  const cleanMotivation = String(motivation || '').trim();

  if (usePostgres) {
    const { rows } = await pool.query(
      `UPDATE questions
       SET prompt = $1,
           category = $2,
           options_json = $3,
           correct_option = $4,
           explanation = $5,
           motivation = $6
       WHERE id = $7
       RETURNING id, prompt, category, options_json, correct_option, explanation, motivation`,
      [cleanPrompt, cleanCat, JSON.stringify(cleanOptions), cleanCorrect, cleanExplanation, cleanMotivation, numId]
    );
    return rows.length ? normalizeQuestion(rows[0]) : null;
  }

  const idx = store.questions.findIndex((q) => Number(q.id) === numId);
  if (idx === -1) return null;

  store.questions[idx] = {
    ...store.questions[idx],
    id: numId,
    prompt: cleanPrompt,
    category: cleanCat,
    options: cleanOptions,
    correct_option: cleanCorrect,
    explanation: cleanExplanation,
    motivation: cleanMotivation
  };
  saveJsonStore();
  return normalizeQuestion(store.questions[idx]);
}

async function deleteQuestion(id) {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) return { status: 400, message: 'ID soal tidak valid.' };

  if (usePostgres) {
    try {
      const res = await pool.query('DELETE FROM questions WHERE id = $1', [numId]);
      if (!res.rowCount) return { status: 404, message: 'Soal tidak ditemukan.' };
      return { status: 200, ok: true };
    } catch (err) {
      if (err && err.code === '23503') {
        return {
          status: 409,
          message: 'Soal tidak bisa dihapus karena sudah dipakai pada jawaban siswa.'
        };
      }
      throw err;
    }
  }

  const usedInAnswers = store.answers.some((a) => Number(a.question_id) === numId);
  if (usedInAnswers) {
    return {
      status: 409,
      message: 'Soal tidak bisa dihapus karena sudah dipakai pada jawaban siswa.'
    };
  }

  const before = store.questions.length;
  store.questions = store.questions.filter((q) => Number(q.id) !== numId);
  if (store.questions.length === before) {
    return { status: 404, message: 'Soal tidak ditemukan.' };
  }
  saveJsonStore();
  return { status: 200, ok: true };
}

module.exports = {
  init,
  getQuestions,
  getQuestionsByIds,
  createSubmission,
  listSubmissions,
  getSubmissionById,
  deleteSubmissions,
  getNextQuestionId,
  createQuestion,
  updateQuestion,
  deleteQuestion
};