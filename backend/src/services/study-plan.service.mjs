import { pool } from '../db/pool.mjs';
import { withTransaction } from '../db/transaction.mjs';
import { requestError } from '../utils/http-error.mjs';
import { ensureProfile } from './profile.service.mjs';
import { BONUS, STUDY_TIMEZONE, WEEKLY_RHYTHM, addDays, buildWeek, computeLevel, computeStages, computeStreak } from './study-plan.logic.mjs';

async function today(db) {
  const result = await db.query('SELECT (NOW() AT TIME ZONE $1)::date::text AS today', [STUDY_TIMEZONE]);
  return result.rows[0].today;
}

/** Creates today's one-mission-per-subject plan (idempotent and safe under concurrent requests). */
async function ensureDailyMissions(db, userId, planDate) {
  const subjects = (await db.query('SELECT id FROM subjects ORDER BY position')).rows;
  const existing = await db.query(`SELECT COUNT(*)::int AS n FROM study_missions WHERE user_id = $1 AND plan_date = $2::date AND kind = 'daily'`, [userId, planDate]);
  if (existing.rows[0].n >= subjects.length) return;
  for (const subject of subjects) {
    await db.query(
      `INSERT INTO study_missions(user_id, plan_date, kind, subject_id, topic_id, title, description, duration_min, question_target, xp)
       SELECT $1::uuid, $2::date, 'daily', t.subject_id, t.id, t.mission_title, t.mission_description, t.minutes, t.questions, t.xp
       FROM topics t WHERE t.subject_id = $3 AND t.is_active
       ORDER BY (SELECT COUNT(*) FROM study_missions m WHERE m.user_id = $1::uuid AND m.topic_id = t.id AND m.status = 'completed') ASC, t.position ASC
       LIMIT 1
       ON CONFLICT (user_id, plan_date, subject_id) WHERE kind = 'daily' DO NOTHING`,
      [userId, planDate, subject.id],
    );
  }
}

const toMission = (row) => ({
  id: Number(row.id), kind: row.kind, subjectCode: row.subject_code ?? 'bonus', subject: row.subject_name ?? 'Bonus',
  title: row.title, description: row.description, duration: row.duration_min, questions: row.question_target, xp: row.xp,
  status: row.status, completed: row.status === 'completed',
});

export async function loadPlan(userId, db = pool) {
  const todayIso = await today(db);
  const profile = await ensureProfile(db, userId);
  await ensureDailyMissions(db, userId, todayIso);
  const [missionRows, xpRow, activityToday, activeRows, completedRow, bonusRow] = await Promise.all([
    db.query(`SELECT m.*, s.code AS subject_code, s.name AS subject_name FROM study_missions m LEFT JOIN subjects s ON s.id = m.subject_id
              WHERE m.user_id = $1 AND m.plan_date = $2::date ORDER BY m.kind ASC, s.position ASC NULLS LAST, m.id ASC`, [userId, todayIso]),
    db.query('SELECT COALESCE(SUM(xp), 0)::int AS total FROM xp_events WHERE user_id = $1', [userId]),
    db.query('SELECT minutes, questions FROM study_activity WHERE user_id = $1 AND activity_date = $2::date', [userId, todayIso]),
    db.query(`SELECT activity_date::text AS d FROM study_activity WHERE user_id = $1 AND activity_date >= $2::date - 400 AND (minutes > 0 OR questions > 0)`, [userId, todayIso]),
    db.query(`SELECT COUNT(*)::int AS n FROM study_missions WHERE user_id = $1 AND status = 'completed'`, [userId]),
    db.query(`SELECT COUNT(*)::int AS n FROM study_missions WHERE user_id = $1 AND plan_date = $2::date AND kind = 'bonus'`, [userId, todayIso]),
  ]);
  const activeDates = new Set(activeRows.rows.map((row) => row.d));
  const todayActivity = activityToday.rows[0] ?? { minutes: 0, questions: 0 };
  return {
    exam: profile.exam,
    targetYear: profile.target_year,
    today: todayIso,
    goals: { dailyMinutes: profile.daily_minutes_goal, dailyQuestions: profile.daily_questions_goal },
    progress: { minutes: todayActivity.minutes, questions: todayActivity.questions },
    xp: computeLevel(xpRow.rows[0].total),
    streak: computeStreak(activeDates, todayIso),
    missions: missionRows.rows.filter((row) => row.kind === 'daily').map(toMission),
    bonus: { completedToday: bonusRow.rows[0].n, maxPerDay: BONUS.maxPerDay, xp: BONUS.xp, minutes: BONUS.minutes, questions: BONUS.questions },
    week: buildWeek(activeDates, todayIso),
    stages: computeStages(completedRow.rows[0].n),
    weeklyRhythm: WEEKLY_RHYTHM,
  };
}

export async function saveGoals(userId, { dailyMinutes, dailyQuestions }) {
  await ensureProfile(pool, userId);
  await pool.query('UPDATE user_profiles SET daily_minutes_goal = $2, daily_questions_goal = $3, updated_at = NOW() WHERE user_id = $1', [userId, dailyMinutes, dailyQuestions]);
  return loadPlan(userId);
}

async function creditActivity(client, userId, planDate, minutes, questions) {
  await client.query(
    `INSERT INTO study_activity(user_id, activity_date, minutes, questions) VALUES ($1, $2::date, $3, $4)
     ON CONFLICT (user_id, activity_date) DO UPDATE SET minutes = study_activity.minutes + EXCLUDED.minutes, questions = study_activity.questions + EXCLUDED.questions, updated_at = NOW()`,
    [userId, planDate, minutes, questions],
  );
}

async function loadOwnedMission(client, userId, missionId, { lock = false } = {}) {
  const result = await client.query(`SELECT *, plan_date::text AS plan_date_text FROM study_missions WHERE id = $1 AND user_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [missionId, userId]);
  if (!result.rowCount) throw requestError(404, 'MISSION_NOT_FOUND', 'Mission not found.');
  return result.rows[0];
}

export async function startMission(userId, missionId) {
  await withTransaction(async (client) => {
    const mission = await loadOwnedMission(client, userId, missionId, { lock: true });
    if (mission.plan_date_text !== await today(client)) throw requestError(409, 'MISSION_EXPIRED', 'This mission belongs to an earlier day.');
    if (mission.status !== 'pending') return; // already started or completed: idempotent
    await client.query(`UPDATE study_missions SET status = 'started', started_at = NOW() WHERE id = $1`, [missionId]);
  });
  return loadPlan(userId);
}

/**
 * Completion credits the mission's planned minutes/questions and XP exactly once.
 * NOTE: until practice sessions exist there is no measured evidence, so completion is self-reported;
 * abuse is bounded by one start→complete per daily mission and the daily bonus cap.
 */
export async function completeMission(userId, missionId) {
  await withTransaction(async (client) => {
    const mission = await loadOwnedMission(client, userId, missionId, { lock: true });
    if (mission.status === 'completed') return; // idempotent
    if (mission.plan_date_text !== await today(client)) throw requestError(409, 'MISSION_EXPIRED', 'This mission belongs to an earlier day.');
    if (mission.status !== 'started') throw requestError(409, 'MISSION_NOT_STARTED', 'Start the mission before completing it.');
    await client.query(`UPDATE study_missions SET status = 'completed', completed_at = NOW() WHERE id = $1`, [missionId]);
    const award = await client.query(`INSERT INTO xp_events(user_id, kind, ref, xp) VALUES ($1, 'mission', $2, $3) ON CONFLICT (user_id, kind, ref) DO NOTHING RETURNING id`, [userId, String(missionId), mission.xp]);
    if (award.rowCount) await creditActivity(client, userId, mission.plan_date_text, mission.duration_min, mission.question_target);
    if (mission.topic_id) await client.query(`INSERT INTO topic_progress(user_id, topic_id, status) VALUES ($1, $2, 'completed') ON CONFLICT (user_id, topic_id) DO UPDATE SET status = 'completed', updated_at = NOW()`, [userId, mission.topic_id]);
  });
  return loadPlan(userId);
}

export async function completeBonusSession(userId) {
  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [`bonus:${userId}`]);
    const planDate = await today(client);
    const count = await client.query(`SELECT COUNT(*)::int AS n FROM study_missions WHERE user_id = $1 AND plan_date = $2::date AND kind = 'bonus'`, [userId, planDate]);
    if (count.rows[0].n >= BONUS.maxPerDay) throw requestError(409, 'BONUS_LIMIT_REACHED', `You can claim up to ${BONUS.maxPerDay} bonus sessions per day.`);
    const inserted = await client.query(
      `INSERT INTO study_missions(user_id, plan_date, kind, title, description, duration_min, question_target, xp, status, started_at, completed_at)
       VALUES ($1, $2::date, 'bonus', 'Bonus study session', 'An extra focused session.', $3, $4, $5, 'completed', NOW(), NOW()) RETURNING id`,
      [userId, planDate, BONUS.minutes, BONUS.questions, BONUS.xp],
    );
    await client.query(`INSERT INTO xp_events(user_id, kind, ref, xp) VALUES ($1, 'bonus', $2, $3)`, [userId, String(inserted.rows[0].id), BONUS.xp]);
    await creditActivity(client, userId, planDate, BONUS.minutes, BONUS.questions);
  });
  return loadPlan(userId);
}

export { addDays };
