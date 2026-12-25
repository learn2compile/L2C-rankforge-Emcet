import { pool } from '../db/pool.mjs';

export async function syncMocks(mocks) {
  let created = 0; let updated = 0;
  for (const m of mocks) {
    const result = await pool.query(
      `INSERT INTO mock_test_definitions(code, title, exam, duration_minutes, marks_correct, marks_incorrect, sections, is_official_pattern, allow_demo, description, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)
       ON CONFLICT (code) DO UPDATE SET title=EXCLUDED.title, exam=EXCLUDED.exam, duration_minutes=EXCLUDED.duration_minutes, marks_correct=EXCLUDED.marks_correct,
         marks_incorrect=EXCLUDED.marks_incorrect, sections=EXCLUDED.sections, is_official_pattern=EXCLUDED.is_official_pattern, allow_demo=EXCLUDED.allow_demo,
         description=EXCLUDED.description, is_active=EXCLUDED.is_active, updated_at=NOW()
       RETURNING (xmax = 0) AS inserted`,
      [m.code, m.title, m.exam, m.durationMinutes, m.marksCorrect, m.marksIncorrect, JSON.stringify(m.sections), m.isOfficialPattern === true, m.allowDemo === true, m.description ?? null, m.isActive === true]);
    if (result.rows[0].inserted) created += 1; else updated += 1;
  }
  return { created, updated };
}
