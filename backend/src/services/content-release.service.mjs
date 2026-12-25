import { withTransaction } from '../db/transaction.mjs';
import { config } from '../config.mjs';
import { validateReleaseDir } from '../content/release-validator.mjs';
import { upsertQuestions } from './question-import.service.mjs';

const SUBJECT_CODE = { MATHEMATICS: 'math', PHYSICS: 'physics', CHEMISTRY: 'chemistry' };
const DIFFICULTY = { EASY: 'easy', MEDIUM: 'medium', HARD: 'hard' };
const EXAM_CODE = { AP_EAPCET: 'AP', TS_EAPCET: 'TS' };

export class ContentError extends Error {
  constructor(message, problems = []) { super(message); this.code = 'CONTENT_INVALID'; this.problems = problems; }
}

/**
 * How a release question becomes a database question.
 * - DEVELOPMENT content is stored as "demo" (usable only outside production, only when demo questions are requested).
 * - PRODUCTION content counts as real only when it is APPROVED. Unreviewed production content stays draft.
 * correctIndex is 0-based in the files and 1-based in the database.
 */
export function mapQuestion(q, { chapter, key, releaseId, examFallback }) {
  const development = q.contentStatus === 'DEVELOPMENT';
  const rejected = q.verificationStatus === 'REJECTED';
  const exams = (q.exam ?? examFallback ?? []).map((e) => EXAM_CODE[e]).filter(Boolean);
  const pastYear = q.source?.exam && q.source?.year;
  let sourceKind = 'rankforge_original'; let reviewStatus;
  if (development) { sourceKind = 'demo'; reviewStatus = rejected ? 'retired' : 'verified'; }
  else {
    if (pastYear) sourceKind = 'previous_year';
    reviewStatus = rejected ? 'retired' : q.verificationStatus === 'APPROVED' ? 'verified' : 'draft';
  }
  return {
    externalId: q.id, subject: SUBJECT_CODE[chapter.subject], topicName: q.topic.trim(), stem: q.text.trim(), options: q.options.map((o) => o.trim()),
    correctOption: key.correctIndex + 1, explanation: key.explanation.trim(), difficulty: DIFFICULTY[q.difficulty],
    sourceKind, sourceExam: sourceKind === 'previous_year' ? EXAM_CODE[q.source.exam] ?? q.source.exam : null, sourceYear: sourceKind === 'previous_year' ? q.source.year : null,
    sourceNote: development ? `RankForge development content, release ${releaseId}. Not reviewed by a subject expert.` : (q.source?.note ?? null),
    reviewStatus, title: q.name, contentRelease: releaseId, chapterCode: chapter.id, verificationStatus: q.verificationStatus,
    contentStatus: q.contentStatus, questionOrigin: q.questionOrigin, tags: q.tags, exams,
  };
}

/** Validates a release folder and imports it in ONE transaction. Any failure leaves the database as it was. */
export async function importRelease(dir, { dryRun = false, allowDevelopment = false } = {}) {
  const result = await validateReleaseDir(dir);
  if (!result.ok) throw new ContentError(`The release in ${dir} is not valid. Nothing was imported.`, result.errors);
  const { data } = result;
  const releaseId = data.manifest.releaseId;
  if (config.isProduction && data.manifest.contentStatus === 'DEVELOPMENT' && !allowDevelopment) {
    throw new ContentError('This release is DEVELOPMENT content and must not be loaded in production. Nothing was imported.', ['Pass --allow-development only if you really intend this.']);
  }

  const keys = new Map(data.keyFiles.flatMap((f) => f.json.answerKeys.map((k) => [k.questionId, k])));
  const activeChapters = data.chapters.chapters.filter((c) => c.status === 'ACTIVE');
  const chapterById = new Map(activeChapters.map((c) => [c.id, c]));
  const mapped = [];
  for (const f of data.questionFiles) {
    const chapter = chapterById.get(f.json.chapter.id);
    for (const q of f.json.questions) mapped.push(mapQuestion(q, { chapter, key: keys.get(q.id), releaseId, examFallback: f.json.exam }));
  }

  const summary = { releaseId, chapters: activeChapters.length, questions: mapped.length, created: 0, updated: 0, unchanged: 0, retired: 0, chaptersHidden: 0, topicsHidden: 0, mockTests: 0, dryRun };
  const rollback = new Error('dry run');
  try {
    await withTransaction(async (db) => {
      const subjects = new Map((await db.query('SELECT id, code FROM subjects')).rows.map((r) => [r.code, r.id]));
      const keepChapters = new Map(); const keepTopics = new Set();
      for (const c of activeChapters) {
        const subjectId = subjects.get(SUBJECT_CODE[c.subject]);
        if (!subjectId) throw new ContentError(`Subject ${c.subject} does not exist in the database.`);
        // Match by code; adopt an older chapter of the same name once (the starter seed), otherwise create.
        let row = (await db.query('SELECT id FROM chapters WHERE subject_id = $1 AND code = $2', [subjectId, c.id])).rows[0]
          ?? (await db.query('SELECT id FROM chapters WHERE subject_id = $1 AND name = $2 AND code IS NULL', [subjectId, c.name])).rows[0];
        if (row) await db.query('UPDATE chapters SET code=$2, name=$3, position=$4, is_active=TRUE WHERE id=$1', [row.id, c.id, c.name, c.displayOrder]);
        else row = (await db.query('INSERT INTO chapters(subject_id, name, position, code, is_active) VALUES ($1,$2,$3,$4,TRUE) RETURNING id', [subjectId, c.name, c.displayOrder, c.id])).rows[0];
        keepChapters.set(c.id, row.id);
        for (const [i, name] of c.topics.entries()) {
          await db.query(
            `INSERT INTO topics(subject_id, name, position, mission_title, mission_description, chapter_id, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,TRUE)
             ON CONFLICT (subject_id, name) DO UPDATE SET position=EXCLUDED.position, chapter_id=EXCLUDED.chapter_id, mission_title=EXCLUDED.mission_title,
               mission_description=EXCLUDED.mission_description, is_active=TRUE`,
            [subjectId, name, c.displayOrder * 20 + i, `Practise ${name}`.slice(0, 160), `Practise questions on ${name} from ${c.name}.`.slice(0, 400), row.id]);
          keepTopics.add(`${subjectId}|${name}`);
        }
      }
      // Hide (never delete) chapters and topics that this release no longer lists.
      const chapterIds = [...keepChapters.values()];
      summary.chaptersHidden = (await db.query('UPDATE chapters SET is_active = FALSE WHERE is_active AND NOT (id = ANY($1::int[]))', [chapterIds])).rowCount;
      const topicRows = (await db.query('SELECT id, subject_id, name FROM topics WHERE is_active')).rows;
      const hide = topicRows.filter((t) => !keepTopics.has(`${t.subject_id}|${t.name}`)).map((t) => t.id);
      if (hide.length) summary.topicsHidden = (await db.query('UPDATE topics SET is_active = FALSE WHERE id = ANY($1::int[])', [hide])).rowCount;

      const counts = await upsertQuestions(db, mapped);
      Object.assign(summary, { created: counts.created, updated: counts.updated, unchanged: counts.unchanged });

      // Retire questions that came from an earlier release but are gone now, and any question on a hidden topic.
      // Retired questions keep their history; they are simply never offered again.
      summary.retired = (await db.query(
        `UPDATE questions q SET review_status = 'retired', content_version = content_version + 1, updated_at = NOW()
          WHERE q.review_status <> 'retired'
            AND ((q.content_release IS NOT NULL AND NOT (q.external_id = ANY($1::text[])))
                 OR q.topic_id IN (SELECT id FROM topics WHERE NOT is_active))`, [mapped.map((m) => m.externalId)])).rowCount;

      for (const { json: mock } of data.mocks) {
        const fixed = {}; const sections = [];
        for (const s of mock.sections) { fixed[SUBJECT_CODE[s.id]] = s.questionIds; sections.push({ subject: SUBJECT_CODE[s.id], questions: s.questionIds.length }); }
        // Exam: both exams (or none named) means ANY; one exam means that exam.
        const exams = (mock.exam ?? []).map((e) => EXAM_CODE[e]).filter(Boolean);
        const exam = exams.length === 1 ? exams[0] : 'ANY';
        // Only DEVELOPMENT and PUBLISHED tests are offered. DRAFT and RETIRED tests are stored but switched off.
        const active = ['DEVELOPMENT', 'PUBLISHED'].includes(mock.status ?? 'PUBLISHED');
        await db.query(
          `INSERT INTO mock_test_definitions(code, title, exam, duration_minutes, marks_correct, marks_incorrect, sections, is_official_pattern, allow_demo, description, is_active, fixed_questions, instructions, test_type, content_release)
           VALUES ($1,$2,$10,$3,$4,$5,$6::jsonb,$15,$7,$8,$11,$9::jsonb,$12::jsonb,$13,$14)
           ON CONFLICT (code) DO UPDATE SET title=EXCLUDED.title, exam=EXCLUDED.exam, duration_minutes=EXCLUDED.duration_minutes, marks_correct=EXCLUDED.marks_correct, marks_incorrect=EXCLUDED.marks_incorrect,
             sections=EXCLUDED.sections, allow_demo=EXCLUDED.allow_demo, description=EXCLUDED.description, is_active=EXCLUDED.is_active, fixed_questions=EXCLUDED.fixed_questions,
             instructions=EXCLUDED.instructions, test_type=EXCLUDED.test_type, content_release=EXCLUDED.content_release, is_official_pattern=EXCLUDED.is_official_pattern, updated_at=NOW()`,
          [mock.id, mock.title, mock.durationMinutes, mock.markingScheme.correct, mock.markingScheme.incorrect, JSON.stringify(sections),
           mock.testType === 'DEVELOPMENT_DEMO' || mock.status === 'DEVELOPMENT' || data.manifest.contentStatus === 'DEVELOPMENT', mock.description ?? null, JSON.stringify(fixed),
           exam, active, JSON.stringify(mock.instructions ?? []), mock.testType ?? null, releaseId, mock.followsOfficialPattern === true]);
        summary.mockTests += 1;
      }
      // A mock that earlier releases defined but this one dropped is switched off, not deleted.
      await db.query(`UPDATE mock_test_definitions SET is_active = FALSE WHERE fixed_questions IS NOT NULL AND is_active AND NOT (code = ANY($1::text[]))`, [data.mocks.map((m) => m.json.id)]);

      await db.query(
        `INSERT INTO content_releases(release_id, content_status, academic_approval_status, syllabus_version, question_count, chapter_count, created_count, updated_count, retired_count)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [releaseId, data.manifest.contentStatus, data.manifest.academicApprovalStatus, data.manifest.syllabusVersion ?? null, mapped.length, activeChapters.length, summary.created, summary.updated, summary.retired]);
      if (dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return { summary, warnings: result.warnings };
}
