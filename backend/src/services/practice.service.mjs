import { pool } from '../db/pool.mjs';

/**
 * What practice content exists. Only verified questions count (demo questions are counted separately, never as real
 * content), and only counts leave the server here:
 * no stems, options, answer keys or explanations.
 */
export async function getPracticeOverview() {
  const rows = (await pool.query(
    `SELECT s.code, s.name,
            COUNT(q.id) FILTER (WHERE q.source_kind <> 'demo')::int AS questions_available,
            COUNT(q.id) FILTER (WHERE q.source_kind = 'demo')::int AS demo_questions_available,
            COUNT(DISTINCT q.topic_id) FILTER (WHERE q.source_kind <> 'demo')::int AS topics_with_questions
     FROM subjects s
     LEFT JOIN topics t ON t.subject_id = s.id AND t.is_active
     LEFT JOIN questions q ON q.topic_id = t.id AND q.review_status = 'verified'
     GROUP BY s.id ORDER BY s.position`)).rows;
  const chapterRows = (await pool.query(
    `SELECT s.code AS subject_code, c.id, c.code, c.name,
            COUNT(q.id) FILTER (WHERE q.source_kind <> 'demo')::int AS questions_available,
            COUNT(q.id) FILTER (WHERE q.source_kind = 'demo')::int AS demo_questions_available
     FROM chapters c JOIN subjects s ON s.id = c.subject_id
     LEFT JOIN topics t ON t.chapter_id = c.id AND t.is_active
     LEFT JOIN questions q ON q.topic_id = t.id AND q.review_status = 'verified'
     WHERE c.is_active GROUP BY s.id, s.position, c.id ORDER BY s.position, c.position`)).rows;
  const subjects = rows.map((r) => ({
    code: r.code, name: r.name, questionsAvailable: r.questions_available, demoQuestionsAvailable: r.demo_questions_available, topicsWithQuestions: r.topics_with_questions,
    // Only chapters that have at least one question are listed, so the practice screen never offers an empty choice.
    chapters: chapterRows.filter((c) => c.subject_code === r.code && (c.questions_available + c.demo_questions_available) > 0)
      .map((c) => ({ id: c.id, code: c.code, name: c.name, questionsAvailable: c.questions_available, demoQuestionsAvailable: c.demo_questions_available })),
  }));
  const total = (key) => subjects.reduce((sum, s) => sum + s[key], 0);
  return { questionBank: { questionsAvailable: total('questionsAvailable'), demoQuestionsAvailable: total('demoQuestionsAvailable') }, subjects };
}
