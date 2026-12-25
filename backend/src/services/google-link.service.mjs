import { pool } from '../db/pool.mjs';

/**
 * Finds or creates the account for a Google identity whose email Google reports as verified.
 * Returns the user row, or null when sign-in must be refused (disabled account, or the email belongs to a different Google identity).
 */
export async function resolveGoogleUser({ sub, email, name }, db = pool) {
  const found = await db.query('SELECT * FROM users WHERE google_sub = $1 OR email = $2 LIMIT 1', [sub, email]);
  if (!found.rowCount) {
    const inserted = await db.query('INSERT INTO users(name,email,email_verified_at,google_sub) VALUES ($1,$2,NOW(),$3) RETURNING *', [name, email, sub]);
    return inserted.rows[0];
  }
  const user = found.rows[0];
  if (user.status !== 'active' || (user.google_sub && user.google_sub !== sub)) return null;
  // Pre-hijack defence: if someone registered this address with a password but never proved they own it, that password must not
  // survive the real owner arriving through Google. Drop it and end any sessions made with it.
  const takeOver = !user.email_verified_at && Boolean(user.password_hash);
  const updated = await db.query(
    `UPDATE users SET google_sub = COALESCE(google_sub,$1), email_verified_at = COALESCE(email_verified_at,NOW()),
       password_hash = CASE WHEN $3::boolean THEN NULL ELSE password_hash END, updated_at = NOW() WHERE id = $2 RETURNING *`,
    [sub, user.id, takeOver]);
  if (takeOver) await db.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
  return updated.rows[0];
}
