import { pool } from '../db/pool.mjs';
import { requestError } from '../utils/http-error.mjs';

const STATUSES = ['not_started', 'in_progress', 'completed'];
const pct = (done, total) => (total > 0 ? Math.round((done / total) * 100) : 0);

/** Subject cards with topic/chapter totals and this student's completion. */
export async function listSubjects(userId) {
  const result = await pool.query(
    `SELECT s.code, s.name,
            (SELECT COUNT(*)::int FROM chapters c WHERE c.subject_id = s.id AND c.is_active) AS chapters_total,
            COUNT(t.id)::int AS topics_total,
            COUNT(p.topic_id) FILTER (WHERE p.status = 'completed')::int AS topics_completed,
            COUNT(p.topic_id) FILTER (WHERE p.status = 'in_progress')::int AS topics_in_progress
     FROM subjects s
     LEFT JOIN topics t ON t.subject_id = s.id AND t.is_active
     LEFT JOIN topic_progress p ON p.topic_id = t.id AND p.user_id = $1
     GROUP BY s.id ORDER BY s.position`, [userId]);
  const subjects = await Promise.all(result.rows.map(async (row) => ({
    code: row.code, name: row.name, chaptersTotal: row.chapters_total,
    topicsTotal: row.topics_total, topicsCompleted: row.topics_completed, topicsInProgress: row.topics_in_progress,
    progressPercent: pct(row.topics_completed, row.topics_total),
    nextTopic: await nextTopicFor(userId, row.code),
  })));
  const totals = subjects.reduce((a, s) => ({ total: a.total + s.topicsTotal, done: a.done + s.topicsCompleted }), { total: 0, done: 0 });
  return { subjects, overall: { topicsTotal: totals.total, topicsCompleted: totals.done, progressPercent: pct(totals.done, totals.total) } };
}

/** The first unfinished topic (in-progress ones first) used for "Continue learning". */
async function nextTopicFor(userId, subjectCode) {
  const r = await pool.query(
    `SELECT t.id, t.name, c.name AS chapter_name FROM topics t
     JOIN subjects s ON s.id = t.subject_id LEFT JOIN chapters c ON c.id = t.chapter_id
     LEFT JOIN topic_progress p ON p.topic_id = t.id AND p.user_id = $1
     WHERE s.code = $2 AND t.is_active AND COALESCE(p.status, 'not_started') <> 'completed'
     ORDER BY (p.status = 'in_progress') DESC NULLS LAST, c.position NULLS LAST, t.position LIMIT 1`, [userId, subjectCode]);
  return r.rowCount ? { id: r.rows[0].id, name: r.rows[0].name, chapter: r.rows[0].chapter_name } : null;
}

export async function getSubject(userId, code) {
  const subject = (await pool.query('SELECT id, code, name FROM subjects WHERE code = $1', [code])).rows[0];
  if (!subject) throw requestError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  const rows = (await pool.query(
    `SELECT c.id AS chapter_id, c.name AS chapter_name, c.position AS chapter_position,
            t.id AS topic_id, t.name AS topic_name, t.position AS topic_position, t.minutes, t.questions,
            COALESCE(p.status, 'not_started') AS status
     FROM chapters c
     LEFT JOIN topics t ON t.chapter_id = c.id AND t.is_active
     LEFT JOIN topic_progress p ON p.topic_id = t.id AND p.user_id = $1
     WHERE c.subject_id = $2 AND c.is_active ORDER BY c.position, t.position`, [userId, subject.id])).rows;
  const chapters = [];
  for (const row of rows) {
    let chapter = chapters.find((c) => c.id === row.chapter_id);
    if (!chapter) { chapter = { id: row.chapter_id, name: row.chapter_name, topics: [] }; chapters.push(chapter); }
    if (row.topic_id) chapter.topics.push({ id: row.topic_id, name: row.topic_name, status: row.status, estimatedMinutes: row.minutes, practiceQuestions: row.questions });
  }
  for (const c of chapters) {
    c.topicsTotal = c.topics.length;
    c.topicsCompleted = c.topics.filter((t) => t.status === 'completed').length;
    c.progressPercent = pct(c.topicsCompleted, c.topicsTotal);
  }
  const topicsTotal = chapters.reduce((n, c) => n + c.topicsTotal, 0);
  const topicsCompleted = chapters.reduce((n, c) => n + c.topicsCompleted, 0);
  return { code: subject.code, name: subject.name, topicsTotal, topicsCompleted, progressPercent: pct(topicsCompleted, topicsTotal), nextTopic: await nextTopicFor(userId, code), chapters };
}

/** Self-reported learning status. Grants no XP (XP comes only from verified missions). */
export async function setTopicStatus(userId, topicId, status) {
  if (!STATUSES.includes(status)) throw requestError(422, 'VALIDATION_FAILED', 'Status must be not_started, in_progress or completed.', { status: 'Invalid status.' });
  const topic = await pool.query('SELECT t.id, s.code FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE t.id = $1', [topicId]);
  if (!topic.rowCount) throw requestError(404, 'TOPIC_NOT_FOUND', 'Topic not found.');
  if (status === 'not_started') await pool.query('DELETE FROM topic_progress WHERE user_id = $1 AND topic_id = $2', [userId, topicId]);
  else await pool.query(
    `INSERT INTO topic_progress(user_id, topic_id, status) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, topic_id) DO UPDATE SET status = EXCLUDED.status, updated_at = NOW()`, [userId, topicId, status]);
  return getSubject(userId, topic.rows[0].code);
}

/** One topic with its place in the syllabus order (previous/next topic within the same subject). */
export async function getTopic(userId, topicId) {
  const rows = (await pool.query(
    `SELECT t.id, t.name, t.minutes, t.questions, COALESCE(p.status, 'not_started') AS status,
            s.code AS subject_code, s.name AS subject_name, c.id AS chapter_id, c.name AS chapter_name
     FROM topics t JOIN subjects s ON s.id = t.subject_id
     LEFT JOIN chapters c ON c.id = t.chapter_id
     LEFT JOIN topic_progress p ON p.topic_id = t.id AND p.user_id = $1
     WHERE t.id = $2`, [userId, topicId])).rows;
  if (!rows.length) throw requestError(404, 'TOPIC_NOT_FOUND', 'Topic not found.');
  const t = rows[0];
  const order = (await pool.query(
    `SELECT t2.id, t2.name FROM topics t2 JOIN subjects s2 ON s2.id = t2.subject_id
     LEFT JOIN chapters c2 ON c2.id = t2.chapter_id
     WHERE s2.code = $1 AND t2.is_active ORDER BY c2.position NULLS LAST, t2.position, t2.id`, [t.subject_code])).rows;
  const index = order.findIndex((o) => o.id === t.id);
  const ref = (o) => (o ? { id: o.id, name: o.name } : null);
  return {
    id: t.id, name: t.name, status: t.status, estimatedMinutes: t.minutes, practiceQuestions: t.questions,
    subject: { code: t.subject_code, name: t.subject_name },
    chapter: t.chapter_id ? { id: t.chapter_id, name: t.chapter_name } : null,
    position: { index: index + 1, total: order.length },
    previousTopic: ref(order[index - 1]), nextTopic: ref(order[index + 1]),
  };
}
