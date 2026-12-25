import { pool } from '../db/pool.mjs';
import { loadPlan } from './study-plan.service.mjs';
import { listSubjects } from './syllabus.service.mjs';
import { MIN_ANSWERS_FOR_ACCURACY, buildMilestones, percent, pickNextAction, pickRecommendation } from './dashboard.logic.mjs';
import { addDays, mondayOf } from './study-plan.logic.mjs';

/**
 * One read-only call that gives the home screen everything it shows. All numbers come from the student's own records.
 * Accuracy counts only submitted practice sessions, and is null until there are enough answers to mean something.
 */
export async function loadDashboard(userId) {
  const plan = await loadPlan(userId);
  const monday = mondayOf(plan.today);
  const [syllabus, perSubject, totals, week, recent, user] = await Promise.all([
    listSubjects(userId),
    pool.query(
      `SELECT s.code, COUNT(*) FILTER (WHERE psq.selected_position IS NOT NULL)::int AS answered,
              COUNT(*) FILTER (WHERE psq.is_correct)::int AS correct
         FROM practice_session_questions psq
         JOIN practice_sessions ps ON ps.id = psq.session_id AND ps.user_id = $1 AND ps.status = 'submitted'
         JOIN questions q ON q.id = psq.question_id JOIN topics t ON t.id = q.topic_id JOIN subjects s ON s.id = t.subject_id
        GROUP BY s.code`, [userId]),
    pool.query(`SELECT COUNT(*)::int AS sessions, COALESCE(SUM(correct_count + incorrect_count), 0)::int AS answered, COALESCE(SUM(correct_count), 0)::int AS correct
                  FROM practice_sessions WHERE user_id = $1 AND status = 'submitted'`, [userId]),
    pool.query(`SELECT COALESCE(SUM(minutes), 0)::int AS minutes, COALESCE(SUM(questions), 0)::int AS questions FROM study_activity
                 WHERE user_id = $1 AND activity_date BETWEEN $2::date AND $3::date`, [userId, monday, addDays(monday, 6)]),
    pool.query(`SELECT id, submitted_at, correct_count, total_questions, score_percent, subject_id FROM practice_sessions
                 WHERE user_id = $1 AND status = 'submitted' ORDER BY submitted_at DESC LIMIT 1`, [userId]),
    pool.query('SELECT name FROM users WHERE id = $1', [userId]),
  ]);

  const stats = new Map(perSubject.rows.map((r) => [r.code, r]));
  const subjects = syllabus.subjects.map((s) => {
    const row = stats.get(s.code) ?? { answered: 0, correct: 0 };
    return { ...s, answered: row.answered, accuracyPercent: percent(row.correct, row.answered) };
  });
  const total = totals.rows[0];
  const accuracyPercent = percent(total.correct, total.answered);
  const missionsPending = plan.missions.filter((m) => !m.completed).length;
  const continueSubject = subjects.find((s) => s.nextTopic && s.topicsInProgress > 0) ?? null;
  const continueTopic = continueSubject ? { ...continueSubject.nextTopic, subjectCode: continueSubject.code, subjectName: continueSubject.name } : null;
  const last = recent.rows[0];

  return {
    student: { firstName: (user.rows[0]?.name ?? '').trim().split(/\s+/)[0] || null },
    exam: plan.exam, targetYear: plan.targetYear, today: plan.today,
    xp: plan.xp, streak: plan.streak, week: plan.week,
    goals: plan.goals, todayProgress: plan.progress,
    missions: { items: plan.missions, pending: missionsPending, completed: plan.missions.length - missionsPending },
    stats: {
      questionsAnswered: total.answered, practiceSessions: total.sessions, accuracyPercent,
      accuracyNeedsAnswers: MIN_ANSWERS_FOR_ACCURACY, minutesThisWeek: week.rows[0].minutes, questionsThisWeek: week.rows[0].questions,
      topicsCompleted: syllabus.overall.topicsCompleted, topicsTotal: syllabus.overall.topicsTotal,
    },
    subjects: subjects.map((s) => ({
      code: s.code, name: s.name, topicsCompleted: s.topicsCompleted, topicsTotal: s.topicsTotal, progressPercent: s.progressPercent,
      answered: s.answered, accuracyPercent: s.accuracyPercent, nextTopic: s.nextTopic,
    })),
    continueLearning: continueTopic,
    recommendation: pickRecommendation(subjects),
    lastPractice: last ? { attemptId: last.id, submittedAt: last.submitted_at, correct: last.correct_count, total: last.total_questions, scorePercent: Number(last.score_percent) } : null,
    milestones: buildMilestones({ streak: plan.streak, accuracyPercent, topicsCompleted: syllabus.overall.topicsCompleted }),
    nextAction: pickNextAction({ missionsPending, practiceAnswered: total.answered, continueTopic }),
    // Mock tests have no backend yet; the app shows an honest "coming soon" state instead of sample scores.
    mockTests: { available: false },
  };
}
