import { pool } from '../db/pool.mjs';

export const listActiveSessions = async (userId, currentSessionId) => {
  const { rows } = await pool.query(
    `SELECT id, created_at, last_seen_at, expires_at, user_agent
       FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
      ORDER BY last_seen_at DESC LIMIT 50`,
    [userId],
  );
  return rows.map((row) => ({ id: row.id, createdAt: row.created_at, lastSeenAt: row.last_seen_at, expiresAt: row.expires_at, device: row.user_agent || 'Unknown device', current: row.id === currentSessionId }));
};

// The user id is part of the WHERE clause, so one student can never revoke another student's session.
export const revokeSession = async (userId, sessionId) => {
  const { rowCount } = await pool.query('UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL', [sessionId, userId]);
  return rowCount > 0;
};

export const revokeAllSessions = async (userId, db = pool) => {
  const { rowCount } = await db.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  return rowCount;
};

// Removes sessions that expired or were revoked more than 30 days ago, plus spent auth tokens and OTPs.
export const cleanupExpired = async () => {
  const sessions = await pool.query(`DELETE FROM sessions WHERE expires_at < NOW() - INTERVAL '1 day' OR revoked_at < NOW() - INTERVAL '30 days'`);
  const tokens = await pool.query(`DELETE FROM auth_tokens WHERE expires_at < NOW() - INTERVAL '7 days'`);
  const otps = await pool.query(`DELETE FROM phone_otps WHERE expires_at < NOW() - INTERVAL '1 day'`);
  await pool.query(`DELETE FROM login_events WHERE created_at < NOW() - INTERVAL '180 days'`);
  const states = await pool.query(`DELETE FROM oauth_states WHERE expires_at < NOW() - INTERVAL '1 day'`);
  return { sessions: sessions.rowCount, authTokens: tokens.rowCount, phoneOtps: otps.rowCount, oauthStates: states.rowCount };
};
