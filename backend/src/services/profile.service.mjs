import { pool } from '../db/pool.mjs';
import { requestError } from '../utils/http-error.mjs';

export const EXAM_CODES = ['AP', 'TS'];

export async function ensureProfile(db, userId) {
  await db.query('INSERT INTO user_profiles(user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
  return (await db.query('SELECT * FROM user_profiles WHERE user_id = $1', [userId])).rows[0];
}

const toDto = (row) => ({ exam: row.exam, targetYear: row.target_year });

export async function getProfile(userId) {
  return toDto(await ensureProfile(pool, userId));
}

export async function saveExam(userId, exam) {
  if (!EXAM_CODES.includes(exam)) throw requestError(422, 'VALIDATION_FAILED', 'Choose AP or TS.', { exam: 'Choose AP or TS.' });
  await ensureProfile(pool, userId);
  const result = await pool.query('UPDATE user_profiles SET exam = $2, updated_at = NOW() WHERE user_id = $1 RETURNING *', [userId, exam]);
  return toDto(result.rows[0]);
}
