import { pool } from '../db/pool.mjs';
import { logger } from '../utils/logger.mjs';

// Audit failures must never break the user's request, but they must be visible in the logs.
export async function recordAudit({ actorId = null, action, targetType = null, targetId = null, requestId = null, metadata = {} }, db = pool) {
  try {
    await db.query(
      'INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, request_id, metadata) VALUES ($1,$2,$3,$4,$5,$6)',
      [actorId, action, targetType, targetId ? String(targetId) : null, requestId, JSON.stringify(metadata)],
    );
  } catch (error) {
    logger.error('audit_write_failed', { action, message: error.message });
  }
}
