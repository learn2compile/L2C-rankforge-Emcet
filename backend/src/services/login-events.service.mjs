import { pool } from '../db/pool.mjs';
import { logger } from '../utils/logger.mjs';
import { sha256 } from '../utils/security.mjs';

/**
 * Records one sign-in attempt. Never throws: a logging failure must not block or break a sign-in.
 * Unknown accounts are recorded by a hash of the identifier only, so the table never holds passwords or raw guesses.
 */
export async function recordLoginEvent({ userId = null, identifier = null, method, outcome, req = null }) {
  try {
    await pool.query(
      'INSERT INTO login_events(user_id, identifier_hash, method, outcome, ip_address, user_agent) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, identifier ? sha256(`login:${String(identifier).toLowerCase()}`) : null, method, outcome,
        String(req?.ip || '').slice(0, 64) || null, String(req?.get?.('user-agent') || '').slice(0, 255) || null],
    );
  } catch (error) { logger.warn('login_event_failed', { message: error.message }); }
}
