import { pool } from '../db/pool.mjs';
import { withTransaction } from '../db/transaction.mjs';
import { config } from '../config.mjs';
import { requestError } from '../utils/http-error.mjs';
import { STUDY_TIMEZONE } from './study-plan.logic.mjs';

export const LIMITS = { minQuestions: 3, maxQuestions: 30, defaultQuestions: 10, maxOpenSessions: 20 };
// XP is decided here, never by the client: a small base for finishing plus a bonus per correct answer.
export const xpFor = ({ answered, correct }) => (answered > 0 ? 5 + 2 * correct : 0);

const isId = (value) => Number.isInteger(value) && value > 0;

/** Validates the request body and returns clean values, or throws a 422 with field messages. */
export function parseStartRequest(body = {}) {
  const fieldErrors = {};
  const count = body.count === undefined ? LIMITS.defaultQuestions : body.count;
  if (!Number.isInteger(count) || count < LIMITS.minQuestions || count > LIMITS.maxQuestions) fieldErrors.count = `Choose between ${LIMITS.minQuestions} and ${LIMITS.maxQuestions} questions.`;
  if (body.subject !== undefined && !/^[a-z0-9_-]{2,20}$/.test(String(body.subject))) fieldErrors.subject = 'Unknown subject.';
  if (body.topicId !== undefined && !isId(body.topicId)) fieldErrors.topicId = 'Unknown topic.';
  if (body.chapterId !== undefined && !isId(body.chapterId)) fieldErrors.chapterId = 'Unknown chapter.';
  if (body.difficulty !== undefined && !['easy', 'medium', 'hard'].includes(body.difficulty)) fieldErrors.difficulty = 'Difficulty must be easy, medium or hard.';
  if (body.includeDemo !== undefined && typeof body.includeDemo !== 'boolean') fieldErrors.includeDemo = 'Must be true or false.';
  if (Object.keys(fieldErrors).length) throw requestError(422, 'VALIDATION_FAILED', 'Check the practice options and try again.', fieldErrors);
  if (body.includeDemo && config.isProduction) throw requestError(422, 'DEMO_NOT_AVAILABLE', 'Demo questions are not available in production.');
  return { count, subject: body.subject, topicId: body.topicId, chapterId: body.chapterId, difficulty: body.difficulty, includeDemo: body.includeDemo === true };
}

export async function startSession(userId, input) {
  const opts = parseStartRequest(input);
  return withTransaction(async (client) => {
    // Serialise per student so the open-session cap cannot be bypassed by parallel requests.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`practice:${userId}`]);
    const open = await client.query(`SELECT COUNT(*)::int AS n FROM practice_sessions WHERE user_id = $1 AND status = 'in_progress'`, [userId]);
    if (open.rows[0].n >= LIMITS.maxOpenSessions) throw requestError(429, 'TOO_MANY_OPEN_SESSIONS', 'Finish or submit an open practice session before starting another.');

    let subjectId = null; let topicId = null; let chapterId = null;
    if (opts.topicId) {
      const topic = await client.query('SELECT id, subject_id FROM topics WHERE id = $1 AND is_active', [opts.topicId]);
      if (!topic.rowCount) throw requestError(404, 'NOT_FOUND', 'Topic not found.');
      topicId = topic.rows[0].id; subjectId = topic.rows[0].subject_id;
    } else if (opts.chapterId) {
      const chapter = await client.query('SELECT id, subject_id FROM chapters WHERE id = $1 AND is_active', [opts.chapterId]);
      if (!chapter.rowCount) throw requestError(404, 'NOT_FOUND', 'Chapter not found.');
      chapterId = chapter.rows[0].id; subjectId = chapter.rows[0].subject_id;
    } else if (opts.subject) {
      const subject = await client.query('SELECT id FROM subjects WHERE code = $1', [opts.subject]);
      if (!subject.rowCount) throw requestError(404, 'NOT_FOUND', 'Subject not found.');
      subjectId = subject.rows[0].id;
    }

    // Prefer questions this student has seen least, then pick randomly among them.
    const picked = await client.query(
      `SELECT q.id, q.content_version
         FROM questions q JOIN topics t ON t.id = q.topic_id
         LEFT JOIN LATERAL (SELECT COUNT(*)::int AS seen FROM practice_session_questions psq JOIN practice_sessions ps ON ps.id = psq.session_id
                             WHERE ps.user_id = $1 AND psq.question_id = q.id) s ON TRUE
        WHERE q.review_status = 'verified' AND t.is_active
          AND ($6::int IS NULL OR t.chapter_id = $6)
          AND ($2::boolean OR q.source_kind <> 'demo')
          AND ($3::int IS NULL OR t.subject_id = $3)
          AND ($4::int IS NULL OR q.topic_id = $4)
          AND ($5::text IS NULL OR q.difficulty = $5)
        ORDER BY s.seen ASC, random() LIMIT $7`,
      [userId, opts.includeDemo, subjectId, topicId, opts.difficulty ?? null, chapterId, opts.count]);
    if (!picked.rowCount) {
      throw requestError(409, 'NO_QUESTIONS_AVAILABLE', opts.includeDemo ? 'No verified questions match these options yet.' : 'No verified questions match these options yet. Questions appear here once they have been reviewed and imported.');
    }

    const created = await client.query(
      `INSERT INTO practice_sessions(user_id, subject_id, topic_id, difficulty, includes_demo, total_questions) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [userId, subjectId, topicId, opts.difficulty ?? null, opts.includeDemo, picked.rowCount]);
    const sessionId = created.rows[0].id;
    for (const [index, row] of picked.rows.entries()) {
      await client.query('INSERT INTO practice_session_questions(session_id, position, question_id, content_version) VALUES ($1,$2,$3,$4)', [sessionId, index + 1, row.id, row.content_version]);
    }
    return sessionId;
  }).then((sessionId) => getSession(userId, sessionId));
}

const sessionRow = (row) => ({
  id: row.id, status: row.status, totalQuestions: row.total_questions, startedAt: row.started_at, submittedAt: row.submitted_at,
  includesDemo: row.includes_demo, difficulty: row.difficulty, subject: row.subject_code ? { code: row.subject_code, name: row.subject_name } : null, topic: row.topic_id ? { id: row.topic_id, name: row.topic_name } : null,
});
const resultRow = (row) => ({ correct: row.correct_count, incorrect: row.incorrect_count, unanswered: row.unanswered_count, scorePercent: Number(row.score_percent), timeSpentSec: row.time_spent_sec, xpAwarded: row.xp_awarded });

/**
 * Loads one of the signed-in student's sessions. The user id is part of the query, so other students' sessions are 404.
 * While in progress the payload has no answer keys, no explanations and no grading. After submit it includes the review.
 */
export async function getSession(userId, sessionId, db = pool) {
  if (!/^[0-9a-f-]{36}$/i.test(String(sessionId))) throw requestError(404, 'NOT_FOUND', 'Practice session not found.');
  const head = await db.query(
    `SELECT ps.*, s.code AS subject_code, s.name AS subject_name, t.name AS topic_name
       FROM practice_sessions ps LEFT JOIN subjects s ON s.id = ps.subject_id LEFT JOIN topics t ON t.id = ps.topic_id
      WHERE ps.id = $1 AND ps.user_id = $2`, [sessionId, userId]);
  if (!head.rowCount) throw requestError(404, 'NOT_FOUND', 'Practice session not found.');
  const session = sessionRow(head.rows[0]);
  const submitted = session.status === 'submitted';

  const items = (await db.query(
    `SELECT psq.position, psq.question_id, psq.selected_position, psq.is_correct, (bm.question_id IS NOT NULL) AS bookmarked, q.stem, q.difficulty, q.source_kind, t.name AS topic_name,
            ${submitted ? 'k.correct_position, k.explanation' : 'NULL::smallint AS correct_position, NULL::text AS explanation'}
       FROM practice_session_questions psq
       JOIN questions q ON q.id = psq.question_id JOIN topics t ON t.id = q.topic_id
       LEFT JOIN question_bookmarks bm ON bm.user_id = $2 AND bm.question_id = psq.question_id
       ${submitted ? 'LEFT JOIN question_answer_keys k ON k.question_id = q.id' : ''}
      WHERE psq.session_id = $1 ORDER BY psq.position`, [sessionId, userId])).rows;
  const options = (await db.query(
    `SELECT psq.position AS qpos, o.position, o.body FROM practice_session_questions psq JOIN question_options o ON o.question_id = psq.question_id
      WHERE psq.session_id = $1 ORDER BY psq.position, o.position`, [sessionId])).rows;

  const questions = items.map((item) => ({
    position: item.position, questionId: Number(item.question_id), stem: item.stem, difficulty: item.difficulty, topic: item.topic_name, isDemo: item.source_kind === 'demo',
    options: options.filter((o) => o.qpos === item.position).map((o) => ({ position: o.position, body: o.body })),
    selectedPosition: item.selected_position, bookmarked: item.bookmarked,
    ...(submitted ? { isCorrect: item.is_correct, correctPosition: item.correct_position, explanation: item.explanation } : {}),
  }));
  return { session, questions, ...(submitted ? { result: resultRow(head.rows[0]) } : {}) };
}

export async function saveAnswer(userId, sessionId, { position, selectedPosition }) {
  if (!Number.isInteger(position) || position < 1) throw requestError(422, 'VALIDATION_FAILED', 'Unknown question.', { position: 'Unknown question.' });
  if (selectedPosition !== null && !(Number.isInteger(selectedPosition) && selectedPosition >= 1)) throw requestError(422, 'VALIDATION_FAILED', 'Choose one of the options.', { selectedPosition: 'Choose one of the options.' });
  if (!/^[0-9a-f-]{36}$/i.test(String(sessionId))) throw requestError(404, 'NOT_FOUND', 'Practice session not found.');
  const session = await pool.query('SELECT status FROM practice_sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
  if (!session.rowCount) throw requestError(404, 'NOT_FOUND', 'Practice session not found.');
  if (session.rows[0].status !== 'in_progress') throw requestError(409, 'SESSION_ALREADY_SUBMITTED', 'This practice session has already been submitted.');
  const updated = await pool.query(
    `UPDATE practice_session_questions psq SET selected_position = $3, answered_at = CASE WHEN $3::smallint IS NULL THEN NULL ELSE NOW() END
      WHERE psq.session_id = $1 AND psq.position = $2
        AND ($3::smallint IS NULL OR EXISTS (SELECT 1 FROM question_options o WHERE o.question_id = psq.question_id AND o.position = $3))
      RETURNING psq.position`, [sessionId, position, selectedPosition]);
  if (!updated.rowCount) throw requestError(422, 'VALIDATION_FAILED', 'That option does not belong to this question.', { selectedPosition: 'That option does not belong to this question.' });
  return { position, selectedPosition };
}

/** Grades the session once. A repeated or parallel submit returns the stored result and never awards XP twice. */
export async function submitSession(userId, sessionId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(sessionId))) throw requestError(404, 'NOT_FOUND', 'Practice session not found.');
  await withTransaction(async (client) => {
    const locked = await client.query('SELECT id, status, started_at, total_questions FROM practice_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE', [sessionId, userId]);
    if (!locked.rowCount) throw requestError(404, 'NOT_FOUND', 'Practice session not found.');
    if (locked.rows[0].status === 'submitted') return;

    await client.query(
      `UPDATE practice_session_questions psq SET is_correct = (psq.selected_position IS NOT NULL AND psq.selected_position = k.correct_position)
         FROM question_answer_keys k WHERE psq.session_id = $1 AND k.question_id = psq.question_id`, [sessionId]);
    const tally = (await client.query(
      `SELECT COUNT(*) FILTER (WHERE selected_position IS NOT NULL)::int AS answered, COUNT(*) FILTER (WHERE is_correct)::int AS correct
         FROM practice_session_questions WHERE session_id = $1`, [sessionId])).rows[0];
    const total = locked.rows[0].total_questions;
    const incorrect = tally.answered - tally.correct;
    const xp = xpFor(tally);
    const elapsed = Math.min(Math.round((Date.now() - new Date(locked.rows[0].started_at).getTime()) / 1000), 6 * 60 * 60);
    await client.query(
      `UPDATE practice_sessions SET status = 'submitted', submitted_at = NOW(), correct_count = $2, incorrect_count = $3, unanswered_count = $4,
              score_percent = $5, time_spent_sec = $6, xp_awarded = $7 WHERE id = $1`,
      [sessionId, tally.correct, incorrect, total - tally.answered, Math.round((tally.correct / total) * 10000) / 100, elapsed, xp]);
    if (xp > 0) {
      await client.query(`INSERT INTO xp_events(user_id, kind, ref, xp) VALUES ($1,'practice',$2,$3) ON CONFLICT (user_id, kind, ref) DO NOTHING`, [userId, sessionId, xp]);
    }
    if (tally.answered > 0) {
      await client.query(
        `INSERT INTO study_activity(user_id, activity_date, minutes, questions) VALUES ($1, (NOW() AT TIME ZONE $4)::date, $2, $3)
         ON CONFLICT (user_id, activity_date) DO UPDATE SET minutes = study_activity.minutes + EXCLUDED.minutes, questions = study_activity.questions + EXCLUDED.questions, updated_at = NOW()`,
        [userId, Math.min(Math.round(elapsed / 60), 120), tally.answered, STUDY_TIMEZONE]);
    }
  });
  return getSession(userId, sessionId);
}

export async function listHistory(userId, { page = 1, limit = 20 } = {}) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const l = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
  const [rows, total] = await Promise.all([
    pool.query(
      `SELECT ps.id, ps.status, ps.total_questions, ps.started_at, ps.submitted_at, ps.correct_count, ps.score_percent, ps.includes_demo, s.code AS subject_code, s.name AS subject_name, t.name AS topic_name
         FROM practice_sessions ps LEFT JOIN subjects s ON s.id = ps.subject_id LEFT JOIN topics t ON t.id = ps.topic_id
        WHERE ps.user_id = $1 ORDER BY ps.started_at DESC LIMIT $2 OFFSET $3`, [userId, l, (p - 1) * l]),
    pool.query('SELECT COUNT(*)::int AS n FROM practice_sessions WHERE user_id = $1', [userId]),
  ]);
  return {
    page: p, limit: l, total: total.rows[0].n,
    sessions: rows.rows.map((r) => ({ id: r.id, status: r.status, totalQuestions: r.total_questions, startedAt: r.started_at, submittedAt: r.submitted_at, correct: r.correct_count, scorePercent: r.score_percent === null ? null : Number(r.score_percent), includesDemo: r.includes_demo, subject: r.subject_code ? { code: r.subject_code, name: r.subject_name } : null, topic: r.topic_name })),
  };
}
