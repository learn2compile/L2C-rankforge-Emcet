import { pool } from '../../db/pool.mjs';
import { requestError } from '../../utils/http-error.mjs';

/** Premium access is decided only here, from entitlement rows the server created after a verified payment. */
export async function hasAccess(userId, code, db = pool) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM subscription_entitlements WHERE user_id = $1 AND entitlement_code = $2 AND status = 'ACTIVE' AND starts_at <= NOW() AND ends_at > NOW() LIMIT 1`,
    [userId, code]);
  return rowCount > 0;
}

export async function listEntitlements(userId, db = pool) {
  const { rows } = await db.query(
    `SELECT entitlement_code, MAX(ends_at) AS ends_at FROM subscription_entitlements
      WHERE user_id = $1 AND status = 'ACTIVE' AND starts_at <= NOW() AND ends_at > NOW() GROUP BY entitlement_code ORDER BY entitlement_code`, [userId]);
  return rows.map((row) => ({ code: row.entitlement_code, endsAt: row.ends_at }));
}

export async function getPremiumSummary(userId, db = pool) {
  const entitlements = await listEntitlements(userId, db);
  const latest = await db.query(
    `SELECT s.status, s.current_period_start, s.current_period_end, p.code, p.name FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.user_id = $1 ORDER BY s.current_period_end DESC LIMIT 1`, [userId]);
  const row = latest.rows[0];
  return {
    active: entitlements.length > 0,
    endsAt: entitlements.length ? entitlements.reduce((max, e) => (e.endsAt > max ? e.endsAt : max), entitlements[0].endsAt) : null,
    entitlements,
    plan: row ? { code: row.code, name: row.name } : null,
    lastPeriodEnd: row?.current_period_end ?? null,
  };
}

/** Express middleware: refuses the request unless the signed-in student holds the entitlement. */
export const requireEntitlement = (code) => async (req, res, next) => {
  try {
    if (!req.user) throw requestError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
    if (!(await hasAccess(req.user.id, code))) throw requestError(403, 'SUBSCRIPTION_REQUIRED', 'This needs a Premium plan.');
    next();
  } catch (error) { next(error); }
};

/** Marks finished periods as expired. Access already ends by date; this only keeps the stored status tidy. */
export async function expireFinishedSubscriptions() {
  const entitlements = await pool.query(`UPDATE subscription_entitlements SET status = 'EXPIRED' WHERE status = 'ACTIVE' AND ends_at <= NOW()`);
  const subscriptions = await pool.query(`UPDATE subscriptions SET status = 'EXPIRED', updated_at = NOW() WHERE status = 'ACTIVE' AND current_period_end <= NOW()`);
  return { entitlements: entitlements.rowCount, subscriptions: subscriptions.rowCount };
}
