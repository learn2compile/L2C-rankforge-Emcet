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
     LEFT JOIN topics t ON t.subject_id = s.id
     LEFT JOIN questions q ON q.topic_id = t.id AND q.review_status = 'verified'
     GROUP BY s.id ORDER BY s.position`)).rows;
  const subjects = rows.map((r) => ({ code: r.code, name: r.name, questionsAvailable: r.questions_available, demoQuestionsAvailable: r.demo_questions_available, topicsWithQuestions: r.topics_with_questions }));
  const total = (key) => subjects.reduce((sum, s) => sum + s[key], 0);
  return { questionBank: { questionsAvailable: total('questionsAvailable'), demoQuestionsAvailable: total('demoQuestionsAvailable') }, subjects };
}
