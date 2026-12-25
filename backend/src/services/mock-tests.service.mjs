import { pool } from '../db/pool.mjs';
import { withTransaction } from '../db/transaction.mjs';
import { config } from '../config.mjs';
import { requestError } from '../utils/http-error.mjs';
import { STUDY_TIMEZONE } from './study-plan.logic.mjs';
import { SCORING_POLICY_VERSION, deadlineFor, isPastDeadline, mockXp, scoreAttempt } from './mock-tests.logic.mjs';

const UUID = /^[0-9a-f-]{36}$/i;
const notFound = (what = 'Mock test attempt') => requestError(404, 'NOT_FOUND', `${what} not found.`);
const demoAllowed = (definition) => definition.allow_demo && !config.isProduction;

/** How many verified questions exist per subject, counting demo ones only where this test may use them. */
async function availability(definition, db = pool) {
  const codes = definition.sections.map((s) => s.subject);
  const fixed = definition.fixed_questions;
  if (fixed) {
    // A test with a fixed paper is startable only while every one of its questions is still usable.
    const sections = [];
    for (const s of definition.sections) {
      const ids = fixed[s.subject] ?? [];
      const row = (await db.query(
        `SELECT s.name, COUNT(q.id)::int AS available FROM subjects s
           LEFT JOIN topics t ON t.subject_id = s.id AND t.is_active
           LEFT JOIN questions q ON q.topic_id = t.id AND q.external_id = ANY($2::text[]) AND q.review_status = 'verified' AND ($3::boolean OR q.source_kind <> 'demo')
          WHERE s.code = $1 GROUP BY s.name`, [s.subject, ids, demoAllowed(definition)])).rows[0];
      sections.push({ subject: s.subject, name: row?.name ?? s.subject, questions: s.questions, available: row?.available ?? 0 });
    }
    const short = sections.filter((s) => s.available < s.questions);
    return { sections, startable: short.length === 0, shortages: short.map((s) => `${s.name}: ${s.available} of ${s.questions} questions of this paper are available`) };
  }
  const { rows } = await db.query(
    `SELECT s.code, s.name, COUNT(q.id)::int AS available
       FROM subjects s LEFT JOIN topics t ON t.subject_id = s.id AND t.is_active
       LEFT JOIN questions q ON q.topic_id = t.id AND q.review_status = 'verified' AND ($2::boolean OR q.source_kind <> 'demo')
      WHERE s.code = ANY($1::text[]) GROUP BY s.code, s.name`, [codes, demoAllowed(definition)]);
  const bySubject = new Map(rows.map((r) => [r.code, r]));
  const sections = definition.sections.map((s) => {
    const row = bySubject.get(s.subject);
    return { subject: s.subject, name: row?.name ?? s.subject, questions: s.questions, available: row?.available ?? 0 };
  });
  const short = sections.filter((s) => s.available < s.questions);
  return { sections, startable: short.length === 0, shortages: short.map((s) => `${s.name}: ${s.available} of ${s.questions} verified questions available`) };
}

const definitionRow = (d) => ({
  code: d.code, title: d.title, exam: d.exam, durationMinutes: d.duration_minutes, marksCorrect: Number(d.marks_correct), marksIncorrect: Number(d.marks_incorrect),
  totalQuestions: d.sections.reduce((n, s) => n + s.questions, 0), isOfficialPattern: d.is_official_pattern, usesDemoQuestions: demoAllowed(d), description: d.description,
  testType: d.test_type ?? null,
});

export async function listMockTests(userId) {
  const defs = (await pool.query('SELECT * FROM mock_test_definitions WHERE is_active ORDER BY is_official_pattern DESC, id')).rows;
  const open = (await pool.query(`SELECT id, definition_id, deadline_at FROM mock_attempts WHERE user_id = $1 AND status = 'in_progress'`, [userId])).rows;
  const last = (await pool.query(
    `SELECT DISTINCT ON (definition_id) definition_id, id, score, max_score, submitted_at FROM mock_attempts WHERE user_id = $1 AND status = 'submitted' ORDER BY definition_id, submitted_at DESC`, [userId])).rows;
  const tests = [];
  for (const d of defs) {
    const avail = await availability(d);
    const o = open.find((a) => a.definition_id === d.id); const l = last.find((a) => a.definition_id === d.id);
    tests.push({
      ...definitionRow(d), startable: avail.startable, sections: avail.sections,
      unavailableReason: avail.startable ? null : `Not enough verified questions yet. ${avail.shortages.join('; ')}.`,
      openAttempt: o ? { id: o.id, deadlineAt: o.deadline_at } : null,
      lastResult: l ? { attemptId: l.id, score: Number(l.score), maxScore: Number(l.max_score), submittedAt: l.submitted_at } : null,
    });
  }
  return { tests };
}

async function loadDefinition(code, db = pool) {
  const d = (await db.query('SELECT * FROM mock_test_definitions WHERE code = $1 AND is_active', [String(code)])).rows[0];
  if (!d) throw notFound('Mock test');
  return d;
}

export async function getMockTest(userId, code) {
  const d = await loadDefinition(code);
  const avail = await availability(d);
  const open = (await pool.query(`SELECT id, deadline_at FROM mock_attempts WHERE user_id = $1 AND definition_id = $2 AND status = 'in_progress'`, [userId, d.id])).rows[0];
  return {
    test: { ...definitionRow(d), sections: avail.sections, startable: avail.startable, unavailableReason: avail.startable ? null : `Not enough verified questions yet. ${avail.shortages.join('; ')}.`, openAttempt: open ? { id: open.id, deadlineAt: open.deadline_at } : null },
    instructions: Array.isArray(d.instructions) ? d.instructions : [],
    rules: [
      `The timer is kept by the server and runs for ${d.duration_minutes} minutes from the moment you start. Closing the page does not pause it.`,
      'Your answers are saved as you go. You can leave and resume until time runs out.',
      Number(d.marks_incorrect) > 0 ? `Each correct answer scores ${Number(d.marks_correct)}; each wrong answer loses ${Number(d.marks_incorrect)}.` : `Each correct answer scores ${Number(d.marks_correct)}. There is no negative marking.`,
      'When time is up the server submits your attempt automatically.',
    ],
  };
}

/** Starts a mock, or resumes the student's open attempt for this test. Questions are chosen once, here, and never change. */
export async function startAttempt(userId, code) {
  const definition = await loadDefinition(code);
  const attemptId = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`mock:${userId}:${definition.id}`]);
    const existing = (await client.query(`SELECT id, deadline_at FROM mock_attempts WHERE user_id = $1 AND definition_id = $2 AND status = 'in_progress' FOR UPDATE`, [userId, definition.id])).rows[0];
    if (existing && !isPastDeadline(existing.deadline_at, Date.now() - 5_000)) return { id: existing.id, resumed: true };
    if (existing) await finalize(client, existing.id, { auto: true });

    const avail = await availability(definition, client);
    if (!avail.startable) throw requestError(409, 'NOT_ENOUGH_QUESTIONS', `This mock test is not ready yet. ${avail.shortages.join('; ')}.`);

    const rows = [];
    for (const section of definition.sections) {
      if (definition.fixed_questions) {
        const ids = definition.fixed_questions[section.subject] ?? [];
        const fixed = await client.query(
          `SELECT q.id, q.content_version, q.source_kind, s.id AS subject_id
             FROM questions q JOIN topics t ON t.id = q.topic_id JOIN subjects s ON s.id = t.subject_id
            WHERE s.code = $1 AND q.external_id = ANY($2::text[]) AND q.review_status = 'verified' AND t.is_active AND ($3::boolean OR q.source_kind <> 'demo')
            ORDER BY array_position($2::text[], q.external_id)`, [section.subject, ids, demoAllowed(definition)]);
        rows.push(...fixed.rows);
        continue;
      }
      const picked = await client.query(
        `SELECT q.id, q.content_version, q.source_kind, s.id AS subject_id
           FROM questions q JOIN topics t ON t.id = q.topic_id JOIN subjects s ON s.id = t.subject_id
           LEFT JOIN LATERAL (SELECT COUNT(*)::int AS seen FROM mock_attempt_questions maq JOIN mock_attempts ma ON ma.id = maq.attempt_id
                               WHERE ma.user_id = $1 AND maq.question_id = q.id) seen ON TRUE
          WHERE s.code = $2 AND q.review_status = 'verified' AND t.is_active AND ($3::boolean OR q.source_kind <> 'demo')
          ORDER BY seen.seen ASC, random() LIMIT $4`, [userId, section.subject, demoAllowed(definition), section.questions]);
      rows.push(...picked.rows);
    }
    const startedAt = new Date();
    const policy = { title: definition.title, code: definition.code, durationMinutes: definition.duration_minutes, marksCorrect: Number(definition.marks_correct), marksIncorrect: Number(definition.marks_incorrect), sections: definition.sections, policyVersion: SCORING_POLICY_VERSION, isOfficialPattern: definition.is_official_pattern };
    const created = await client.query(
      `INSERT INTO mock_attempts(user_id, definition_id, policy, includes_demo, started_at, deadline_at, total_questions) VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7) RETURNING id`,
      [userId, definition.id, JSON.stringify(policy), rows.some((r) => r.source_kind === 'demo'), startedAt, deadlineFor(startedAt, definition.duration_minutes), rows.length]);
    for (const [i, r] of rows.entries()) {
      await client.query('INSERT INTO mock_attempt_questions(attempt_id, position, subject_id, question_id, content_version) VALUES ($1,$2,$3,$4,$5)', [created.rows[0].id, i + 1, r.subject_id, r.id, r.content_version]);
    }
    return { id: created.rows[0].id, resumed: false };
  });
  return { ...(await getAttempt(userId, attemptId.id)), resumed: attemptId.resumed };
}

/** Grades once, inside the caller's transaction. Repeating it is harmless: a submitted attempt is left as it is. */
async function finalize(client, attemptId, { auto }) {
  const a = (await client.query('SELECT * FROM mock_attempts WHERE id = $1 FOR UPDATE', [attemptId])).rows[0];
  if (!a || a.status === 'submitted') return false;
  const rows = (await client.query(
    `SELECT maq.position, s.code AS subject, maq.selected_position AS selected, k.correct_position
       FROM mock_attempt_questions maq JOIN subjects s ON s.id = maq.subject_id JOIN question_answer_keys k ON k.question_id = maq.question_id
      WHERE maq.attempt_id = $1`, [attemptId])).rows;
  const result = scoreAttempt(rows.map((r) => ({ subject: r.subject, selected: r.selected, correctPosition: r.correct_position })), a.policy);
  await client.query(
    `UPDATE mock_attempt_questions maq SET is_correct = (maq.selected_position IS NOT NULL AND maq.selected_position = k.correct_position)
       FROM question_answer_keys k WHERE maq.attempt_id = $1 AND k.question_id = maq.question_id`, [attemptId]);
  const submittedAt = auto ? new Date(a.deadline_at) : new Date();
  const elapsed = Math.max(0, Math.min(Math.round((submittedAt.getTime() - new Date(a.started_at).getTime()) / 1000), a.policy.durationMinutes * 60));
  const answered = result.correct + result.incorrect;
  const xp = mockXp({ answered, correct: result.correct });
  await client.query(
    `UPDATE mock_attempts SET status='submitted', submitted_at=$2, auto_submitted=$3, correct_count=$4, incorrect_count=$5, unanswered_count=$6, score=$7, max_score=$8, time_spent_sec=$9, xp_awarded=$10 WHERE id=$1`,
    [attemptId, submittedAt, auto, result.correct, result.incorrect, result.unanswered, result.score, result.maxScore, elapsed, xp]);
  if (xp > 0) await client.query(`INSERT INTO xp_events(user_id, kind, ref, xp) VALUES ($1,'mock',$2,$3) ON CONFLICT (user_id, kind, ref) DO NOTHING`, [a.user_id, attemptId, xp]);
  if (answered > 0) {
    await client.query(
      `INSERT INTO study_activity(user_id, activity_date, minutes, questions) VALUES ($1, ($4::timestamptz AT TIME ZONE $5)::date, $2, $3)
       ON CONFLICT (user_id, activity_date) DO UPDATE SET minutes = study_activity.minutes + EXCLUDED.minutes, questions = study_activity.questions + EXCLUDED.questions, updated_at = NOW()`,
      [a.user_id, Math.min(Math.round(elapsed / 60), 240), answered, submittedAt, STUDY_TIMEZONE]);
  }
  return true;
}

async function finalizeNow(attemptId, { auto }) { await withTransaction((client) => finalize(client, attemptId, { auto })); }

/** Loads one of the student's attempts. If its time has run out it is closed first, so a late visit always sees the final result. */
export async function getAttempt(userId, attemptId) {
  if (!UUID.test(String(attemptId))) throw notFound();
  let head = (await pool.query('SELECT * FROM mock_attempts WHERE id = $1 AND user_id = $2', [attemptId, userId])).rows[0];
  if (!head) throw notFound();
  if (head.status === 'in_progress' && Date.now() >= new Date(head.deadline_at).getTime()) {
    await finalizeNow(attemptId, { auto: true });
    head = (await pool.query('SELECT * FROM mock_attempts WHERE id = $1 AND user_id = $2', [attemptId, userId])).rows[0];
  }
  const submitted = head.status === 'submitted';
  const items = (await pool.query(
    `SELECT maq.position, maq.question_id, maq.selected_position, maq.marked_for_review, maq.visited, maq.is_correct, s.code AS subject, s.name AS subject_name, q.stem, q.source_kind,
            ${submitted ? 'k.correct_position, k.explanation' : 'NULL::smallint AS correct_position, NULL::text AS explanation'}
       FROM mock_attempt_questions maq JOIN questions q ON q.id = maq.question_id JOIN subjects s ON s.id = maq.subject_id
       ${submitted ? 'LEFT JOIN question_answer_keys k ON k.question_id = q.id' : ''}
      WHERE maq.attempt_id = $1 ORDER BY maq.position`, [attemptId])).rows;
  const options = (await pool.query(
    `SELECT maq.position AS qpos, o.position, o.body FROM mock_attempt_questions maq JOIN question_options o ON o.question_id = maq.question_id
      WHERE maq.attempt_id = $1 ORDER BY maq.position, o.position`, [attemptId])).rows;
  const byPos = new Map(); for (const o of options) { (byPos.get(o.qpos) ?? byPos.set(o.qpos, []).get(o.qpos)).push({ position: o.position, body: o.body }); }

  const sections = []; for (const it of items) {
    const last = sections[sections.length - 1];
    if (last && last.subject === it.subject) last.to = it.position; else sections.push({ subject: it.subject, name: it.subject_name, from: it.position, to: it.position });
  }
  const attempt = {
    id: head.id, status: head.status, title: head.policy.title, testCode: head.policy.code, durationMinutes: head.policy.durationMinutes, totalQuestions: head.total_questions,
    startedAt: head.started_at, deadlineAt: head.deadline_at, serverNow: new Date().toISOString(), submittedAt: head.submitted_at, autoSubmitted: head.auto_submitted,
    includesDemo: head.includes_demo, isOfficialPattern: head.policy.isOfficialPattern, sections,
    windowEvents: (await pool.query('SELECT COUNT(*)::int AS n FROM mock_attempt_events WHERE attempt_id = $1', [attemptId])).rows[0].n,
  };
  const questions = items.map((it) => ({
    position: it.position, questionId: Number(it.question_id), subject: it.subject, stem: it.stem, isDemo: it.source_kind === 'demo', options: byPos.get(it.position) ?? [],
    selectedPosition: it.selected_position, markedForReview: it.marked_for_review, visited: it.visited,
    ...(submitted ? { isCorrect: it.is_correct, correctPosition: it.correct_position, explanation: it.explanation } : {}),
  }));
  if (!submitted) return { attempt, questions };
  const scored = scoreAttempt(items.map((it) => ({ subject: it.subject, selected: it.selected_position, correctPosition: it.correct_position })), head.policy);
  return {
    attempt, questions,
    result: { score: Number(head.score), maxScore: Number(head.max_score), correct: head.correct_count, incorrect: head.incorrect_count, unanswered: head.unanswered_count, timeSpentSec: head.time_spent_sec, xpAwarded: head.xp_awarded, subjects: scored.subjects },
  };
}

export async function saveAnswer(userId, attemptId, body = {}) {
  const { position, selectedPosition, markedForReview, visited } = body;
  const errors = {};
  if (!Number.isInteger(position) || position < 1) errors.position = 'Unknown question.';
  if (selectedPosition !== undefined && selectedPosition !== null && !(Number.isInteger(selectedPosition) && selectedPosition >= 1)) errors.selectedPosition = 'Choose one of the options.';
  if (markedForReview !== undefined && typeof markedForReview !== 'boolean') errors.markedForReview = 'Must be true or false.';
  if (visited !== undefined && typeof visited !== 'boolean') errors.visited = 'Must be true or false.';
  if (selectedPosition === undefined && markedForReview === undefined && visited === undefined) errors.selectedPosition = 'Send an answer, a review mark or a visit.';
  if (Object.keys(errors).length) throw requestError(422, 'VALIDATION_FAILED', 'Check the answer and try again.', errors);
  if (!UUID.test(String(attemptId))) throw notFound();

  const head = (await pool.query('SELECT status, deadline_at FROM mock_attempts WHERE id = $1 AND user_id = $2', [attemptId, userId])).rows[0];
  if (!head) throw notFound();
  if (head.status !== 'in_progress') throw requestError(409, 'ATTEMPT_ALREADY_SUBMITTED', 'This mock test has already been submitted.');
  if (isPastDeadline(head.deadline_at)) { await finalizeNow(attemptId, { auto: true }); throw requestError(409, 'TIME_UP', 'Time is up. Your attempt was submitted automatically.'); }

  const updated = await pool.query(
    `UPDATE mock_attempt_questions maq SET
        selected_position = CASE WHEN $3::boolean THEN $4::smallint ELSE maq.selected_position END,
        answered_at = CASE WHEN NOT $3::boolean THEN maq.answered_at WHEN $4::smallint IS NULL THEN NULL ELSE NOW() END,
        marked_for_review = COALESCE($5::boolean, maq.marked_for_review),
        visited = maq.visited OR $6::boolean OR $3::boolean OR COALESCE($5::boolean, FALSE)
      WHERE maq.attempt_id = $1 AND maq.position = $2
        AND (NOT $3::boolean OR $4::smallint IS NULL OR EXISTS (SELECT 1 FROM question_options o WHERE o.question_id = maq.question_id AND o.position = $4))
      RETURNING maq.position, maq.selected_position, maq.marked_for_review, maq.visited`,
    [attemptId, position, selectedPosition !== undefined, selectedPosition ?? null, markedForReview ?? null, visited === true]);
  if (!updated.rowCount) throw requestError(422, 'VALIDATION_FAILED', 'That option does not belong to this question.', { selectedPosition: 'That option does not belong to this question.' });
  const r = updated.rows[0];
  return { position: r.position, selectedPosition: r.selected_position, markedForReview: r.marked_for_review, visited: r.visited };
}

const EVENT_KINDS = ['tab_hidden', 'window_blur', 'fullscreen_exit'];
/** Records that the student left the exam window. Only counted and shown back to them; it never changes the score or submits the test. */
export async function recordWindowEvent(userId, attemptId, kind) {
  if (!EVENT_KINDS.includes(kind)) throw requestError(422, 'VALIDATION_FAILED', 'Unknown event.', { kind: 'Unknown event.' });
  if (!UUID.test(String(attemptId))) throw notFound();
  const head = (await pool.query('SELECT status FROM mock_attempts WHERE id = $1 AND user_id = $2', [attemptId, userId])).rows[0];
  if (!head) throw notFound();
  if (head.status === 'in_progress') {
    await pool.query(`INSERT INTO mock_attempt_events(attempt_id, kind) SELECT $1, $2 WHERE (SELECT COUNT(*) FROM mock_attempt_events WHERE attempt_id = $1) < 500`, [attemptId, kind]);
  }
  return { windowEvents: (await pool.query('SELECT COUNT(*)::int AS n FROM mock_attempt_events WHERE attempt_id = $1', [attemptId])).rows[0].n };
}

export async function submitAttempt(userId, attemptId) {
  if (!UUID.test(String(attemptId))) throw notFound();
  const head = (await pool.query('SELECT status, deadline_at FROM mock_attempts WHERE id = $1 AND user_id = $2', [attemptId, userId])).rows[0];
  if (!head) throw notFound();
  if (head.status === 'in_progress') await finalizeNow(attemptId, { auto: isPastDeadline(head.deadline_at, Date.now() - 5_000) && Date.now() >= new Date(head.deadline_at).getTime() });
  return getAttempt(userId, attemptId);
}

export async function listAttempts(userId, { page = 1, limit = 20 } = {}) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1); const l = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
  const [rows, total] = await Promise.all([
    pool.query(`SELECT id, status, policy, started_at, deadline_at, submitted_at, auto_submitted, score, max_score, correct_count, total_questions, includes_demo FROM mock_attempts WHERE user_id = $1 ORDER BY started_at DESC LIMIT $2 OFFSET $3`, [userId, l, (p - 1) * l]),
    pool.query('SELECT COUNT(*)::int AS n FROM mock_attempts WHERE user_id = $1', [userId]),
  ]);
  return { page: p, limit: l, total: total.rows[0].n, attempts: rows.rows.map((r) => ({
    id: r.id, status: r.status, title: r.policy.title, testCode: r.policy.code, startedAt: r.started_at, deadlineAt: r.deadline_at, submittedAt: r.submitted_at, autoSubmitted: r.auto_submitted,
    score: r.score === null ? null : Number(r.score), maxScore: r.max_score === null ? null : Number(r.max_score), correct: r.correct_count, totalQuestions: r.total_questions, includesDemo: r.includes_demo })) };
}

/** Closes every attempt whose time has run out, for students who never came back. Safe to run repeatedly and from several servers. */
export async function sweepExpiredAttempts(limit = 200) {
  const due = (await pool.query(`SELECT id FROM mock_attempts WHERE status = 'in_progress' AND deadline_at < NOW() - INTERVAL '10 seconds' ORDER BY deadline_at LIMIT $1`, [limit])).rows;
  for (const { id } of due) await finalizeNow(id, { auto: true });
  return due.length;
}
