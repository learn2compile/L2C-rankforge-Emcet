import { withTransaction } from '../db/transaction.mjs';

/**
 * Writes validated questions (from validateQuestionFile) in one transaction: all or nothing.
 * Re-importing an unchanged question does nothing. A changed stem, option, key or explanation updates the row and
 * bumps content_version, so an attempt can always tell which version of a question it was shown.
 * Returns { created, updated, unchanged }. With dryRun the transaction is rolled back after counting.
 */
export async function importQuestions(questions, { dryRun = false, db = null } = {}) {
  // With a caller-supplied client the caller owns the transaction (and any dry-run rollback).
  if (db) return upsertQuestions(db, questions);
  let outcome = { created: 0, updated: 0, unchanged: 0 };
  const rollback = new Error('dry run');
  try {
    await withTransaction(async (client) => {
      outcome = await upsertQuestions(client, questions);
      if (dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return outcome;
}

const META = (q) => [q.title ?? null, q.contentRelease ?? null, q.chapterCode ?? null, q.verificationStatus ?? null, q.contentStatus ?? null, q.questionOrigin ?? null, JSON.stringify(q.tags ?? [])];

export async function upsertQuestions(db, questions) {
  const outcome = { created: 0, updated: 0, unchanged: 0 };
  for (const q of questions) {
    const topic = await db.query(
      `SELECT t.id FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE s.code = $1 AND t.name = $2`, [q.subject, q.topicName]);
    if (topic.rowCount !== 1) throw Object.assign(new Error(`${q.externalId}: topic "${q.topicName}" not found in subject "${q.subject}".`), { code: 'IMPORT_TOPIC_NOT_FOUND' });
    const existing = await db.query(
      `SELECT q.id, q.stem, q.topic_id, q.difficulty, q.review_status, q.source_kind, q.source_exam, q.source_year, q.source_note,
              q.title, q.content_release, q.chapter_code, q.verification_status, q.content_status, q.question_origin, q.tags,
              k.correct_position, k.explanation,
              COALESCE((SELECT json_agg(o.body ORDER BY o.position) FROM question_options o WHERE o.question_id = q.id), '[]'::json) AS options
       FROM questions q LEFT JOIN question_answer_keys k ON k.question_id = q.id WHERE q.external_id = $1 FOR UPDATE OF q`, [q.externalId]);
    const meta = META(q);
    if (!existing.rowCount) {
      const inserted = await db.query(
        `INSERT INTO questions(external_id, topic_id, stem, difficulty, source_kind, source_exam, source_year, source_note, review_status,
                               title, content_release, chapter_code, verification_status, content_status, question_origin, tags)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb) RETURNING id`,
        [q.externalId, topic.rows[0].id, q.stem, q.difficulty, q.sourceKind, q.sourceExam, q.sourceYear, q.sourceNote, q.reviewStatus, ...meta]);
      await writeOptionsAndKey(db, inserted.rows[0].id, q);
      outcome.created += 1;
      continue;
    }
    const row = existing.rows[0];
    const contentChanged = row.stem !== q.stem || JSON.stringify(row.options) !== JSON.stringify(q.options)
      || row.correct_position !== q.correctOption || (row.explanation ?? null) !== q.explanation;
    const metaChanged = row.topic_id !== topic.rows[0].id || row.difficulty !== q.difficulty || row.review_status !== q.reviewStatus
      || row.source_kind !== q.sourceKind || row.source_exam !== q.sourceExam || row.source_year !== q.sourceYear || row.source_note !== q.sourceNote
      || (row.title ?? null) !== meta[0] || (row.content_release ?? null) !== meta[1] || (row.chapter_code ?? null) !== meta[2]
      || (row.verification_status ?? null) !== meta[3] || (row.content_status ?? null) !== meta[4] || (row.question_origin ?? null) !== meta[5]
      || JSON.stringify(row.tags ?? []) !== meta[6];
    if (!contentChanged && !metaChanged) { outcome.unchanged += 1; continue; }
    await db.query(
      `UPDATE questions SET topic_id=$2, stem=$3, difficulty=$4, source_kind=$5, source_exam=$6, source_year=$7, source_note=$8, review_status=$9,
              title=$11, content_release=$12, chapter_code=$13, verification_status=$14, content_status=$15, question_origin=$16, tags=$17::jsonb,
              content_version = content_version + $10, updated_at = NOW() WHERE id = $1`,
      [row.id, topic.rows[0].id, q.stem, q.difficulty, q.sourceKind, q.sourceExam, q.sourceYear, q.sourceNote, q.reviewStatus, contentChanged ? 1 : 0, ...meta]);
    if (contentChanged) {
      await db.query('DELETE FROM question_answer_keys WHERE question_id = $1', [row.id]);
      await db.query('DELETE FROM question_options WHERE question_id = $1', [row.id]);
      await writeOptionsAndKey(db, row.id, q);
    }
    outcome.updated += 1;
  }
  return outcome;
}

async function writeOptionsAndKey(db, questionId, q) {
  for (const [index, body] of q.options.entries()) {
    await db.query('INSERT INTO question_options(question_id, position, body) VALUES ($1,$2,$3)', [questionId, index + 1, body]);
  }
  await db.query('INSERT INTO question_answer_keys(question_id, correct_position, explanation) VALUES ($1,$2,$3)', [questionId, q.correctOption, q.explanation]);
}

/** Deletes every demo question (and, through cascades, its options and key). Returns how many were removed. */
export async function removeDemoQuestions() {
  const { pool } = await import('../db/pool.mjs');
  const result = await pool.query(`DELETE FROM questions WHERE source_kind = 'demo'`);
  return result.rowCount;
}
