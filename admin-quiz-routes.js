const express = require('express');
const db = require('./src/database');

function validatePayload(body) {
  const b = body && typeof body === 'object' ? body : {};
  const rawOptions = b.options ?? b.options_json;

  let options = [];
  if (Array.isArray(rawOptions)) {
    options = rawOptions.map(o => String(o ?? '').trim());
  } else if (typeof rawOptions === 'string' && rawOptions.trim()) {
    try {
      const parsed = JSON.parse(rawOptions);
      if (Array.isArray(parsed)) {
        options = parsed.map(o => String(o ?? '').trim());
      }
    } catch (_) {
      options = [];
    }
  }

  const correctOption = String(b.correctOption ?? b.correct_option ?? '')
    .trim()
    .toUpperCase();
  const prompt = String(b.prompt ?? '').trim();
  const explanation = String(b.explanation ?? '').trim();
  const category = String(b.category ?? 'Umum').trim().slice(0, 60) || 'Umum';
  const motivation = String(b.motivation ?? '').trim();

  if (!prompt) {
    return { error: 'Teks pertanyaan wajib diisi.' };
  }
  if (options.length !== 3 || options.some(o => !o)) {
    return { error: 'Ketiga pilihan jawaban (A, B, C) wajib diisi.' };
  }
  if (!['A', 'B', 'C'].includes(correctOption)) {
    return { error: 'Kunci jawaban benar harus A, B, atau C.' };
  }
  if (!explanation) {
    return { error: 'Penjelasan jawaban wajib diisi.' };
  }

  return {
    value: {
      category,
      prompt,
      options,
      correctOption,
      explanation,
      motivation
    }
  };
}

function parseId(rawId) {
  const num = Number(rawId);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

module.exports = function createAdminQuizRouter() {
  const router = express.Router();

  // GET /api/admin/questions
  router.get('/', async (_req, res) => {
    try {
      const list = await db.getQuestions();
      res.json(list);
    } catch (err) {
      console.error('[admin-quiz-routes] GET / error:', err);
      res.status(500).json({ message: 'Gagal memuat daftar soal.' });
    }
  });

  // POST /api/admin/questions
  router.post('/', async (req, res) => {
    const { value, error } = validatePayload(req.body);
    if (error) {
      return res.status(400).json({ message: error });
    }

    try {
      const created = await db.createQuestion(value);
      res.status(201).json(created);
    } catch (err) {
      console.error('[admin-quiz-routes] POST / error:', err);
      res.status(500).json({ message: 'Gagal menambah soal baru.' });
    }
  });

  // PUT /api/admin/questions/:id
  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'ID soal tidak valid.' });
    }

    const { value, error } = validatePayload(req.body);
    if (error) {
      return res.status(400).json({ message: error });
    }

    try {
      const updated = await db.updateQuestion(id, value);
      if (!updated) {
        return res.status(404).json({ message: 'Soal tidak ditemukan.' });
      }
      res.json(updated);
    } catch (err) {
      console.error('[admin-quiz-routes] PUT /:id error:', err);
      res.status(500).json({ message: 'Gagal menyimpan perubahan soal.' });
    }
  });

  // DELETE /api/admin/questions/:id
  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'ID soal tidak valid.' });
    }

    try {
      const outcome = await db.deleteQuestion(id);
      if (outcome.status !== 200) {
        return res.status(outcome.status).json({ message: outcome.message });
      }
      res.json({ ok: true, id });
    } catch (err) {
      console.error('[admin-quiz-routes] DELETE /:id error:', err);
      res.status(500).json({ message: 'Gagal menghapus soal.' });
    }
  });

  return router;
};