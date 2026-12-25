import { pool } from '../db/pool.mjs';
import { requestError } from '../utils/http-error.mjs';

export const MAX_BOOKMARKS = 500;
const parseQuestionId = (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw requestError(422, 'VALIDATION_FAILED', 'Unknown question.', { questionId: 'Unknown question.' });
  return n;
};

/**
 * Saves a question for the signed-in student. A student can only save a question that appeared in one of their own practice
 * sessions, so the endpoint cannot be used to browse the question bank by id. Saving twice is harmless.
 */
export async function addBookmark(userId, rawQuestionId, max = MAX_BOOKMARKS) {
  const questionId = parseQuestionId(rawQuestionId);
  const seen = await pool.query(
    `SELECT 1 FROM practice_session_questions psq JOIN practice_sessions ps ON ps.id = psq.session_id WHERE ps.user_id = $1 AND psq.question_id = $2 LIMIT 1`, [userId, questionId]);
  if (!seen.rowCount) throw requestError(404, 'NOT_FOUND', 'Question not found.');
  const count = await pool.query('SELECT COUNT(*)::int AS n FROM question_bookmarks WHERE user_id = $1', [userId]);
  const exists = await pool.query('SELECT 1 FROM question_bookmarks WHERE user_id = $1 AND question_id = $2', [userId, questionId]);
  if (!exists.rowCount && count.rows[0].n >= max) throw requestError(409, 'BOOKMARK_LIMIT', `You can save up to ${max} questions. Remove some to save more.`);
  await pool.query('INSERT INTO question_bookmarks(user_id, question_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId, questionId]);
  return { questionId, bookmarked: true };
}

export async function removeBookmark(userId, rawQuestionId) {
  const questionId = parseQuestionId(rawQuestionId);
  await pool.query('DELETE FROM question_bookmarks WHERE user_id = $1 AND question_id = $2', [userId, questionId]);
  return { questionId, bookmarked: false };
}

/** Saved questions, newest first. Only stem, topic and difficulty: never options, keys or explanations. */
export async function listBookmarks(userId, { page = 1, limit = 20 } = {}) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const l = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
  const [rows, total] = await Promise.all([
    pool.query(
      `SELECT b.question_id, b.created_at, q.stem, q.difficulty, q.source_kind, t.name AS topic_name, s.code AS subject_code, s.name AS subject_name
         FROM question_bookmarks b JOIN questions q ON q.id = b.question_id JOIN topics t ON t.id = q.topic_id JOIN subjects s ON s.id = t.subject_id
        WHERE b.user_id = $1 ORDER BY b.created_at DESC, b.question_id DESC LIMIT $2 OFFSET $3`, [userId, l, (p - 1) * l]),
    pool.query('SELECT COUNT(*)::int AS n FROM question_bookmarks WHERE user_id = $1', [userId]),
  ]);
  return {
    page: p, limit: l, total: total.rows[0].n,
    bookmarks: rows.rows.map((r) => ({ questionId: Number(r.question_id), savedAt: r.created_at, stem: r.stem, difficulty: r.difficulty, isDemo: r.source_kind === 'demo', topic: r.topic_name, subject: { code: r.subject_code, name: r.subject_name } })),
  };
}
