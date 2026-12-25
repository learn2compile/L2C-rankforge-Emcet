import { pool } from '../../db/pool.mjs';
import { withTransaction } from '../../db/transaction.mjs';
import { logger } from '../../utils/logger.mjs';
import { ProviderNotFoundError, ProviderUnavailableError } from './provider.errors.mjs';
import { applyProviderPayment } from './fulfilment.service.mjs';
import { getProvider } from './providers/index.mjs';
import { recordEvent } from './ledger.mjs';
import { expireFinishedSubscriptions } from './entitlement.service.mjs';

/** Atomically claims the right to ask the provider about an order, so parallel pollers and workers do not stampede it. */
export async function claimProviderCheck(orderId, minSeconds) {
  const { rowCount } = await pool.query(
    `UPDATE payment_orders SET last_checked_at = NOW() WHERE id = $1 AND (last_checked_at IS NULL OR last_checked_at < NOW() - make_interval(secs => $2))`, [orderId, minSeconds]);
  return rowCount > 0;
}

/** Asks the provider which payments exist for the order and applies each one. Returns false if the provider could not be reached. */
export async function checkOrderWithProvider(order, source, correlationId = null) {
  if (!order.provider_order_id) return true;
  try {
    const payments = await getProvider().fetchOrderPayments(order.provider_order_id);
    for (const payment of payments) await applyProviderPayment(order.id, { providerPaymentId: payment.providerPaymentId, payment }, source, correlationId);
    return true;
  } catch (error) {
    if (error instanceof ProviderUnavailableError || error instanceof ProviderNotFoundError) { logger.warn('order_check_failed', { orderId: order.id, code: error.code }); return false; }
    throw error;
  }
}

/** Gives up on an unpaid order only after the provider has been asked and nothing is still in flight. */
async function closeIfAbandoned(orderId) {
  await withTransaction(async (client) => {
    const order = (await client.query('SELECT * FROM payment_orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
    if (!order || !['CREATED', 'PENDING'].includes(order.status)) return;
    const txs = (await client.query('SELECT status FROM payment_transactions WHERE payment_order_id = $1', [orderId])).rows.map((r) => r.status);
    if (txs.some((s) => s === 'AUTHORIZED' || s === 'PENDING' || s === 'CAPTURED')) return; // a payment may still settle
    const next = txs.includes('FAILED') ? 'FAILED' : 'EXPIRED';
    await client.query('UPDATE payment_orders SET status = $2, updated_at = NOW() WHERE id = $1', [orderId, next]);
    await recordEvent(client, { type: next === 'FAILED' ? 'order_failed' : 'order_expired', orderId, userId: order.user_id, source: 'reconciliation' });
  });
}

/**
 * Safety net behind the webhooks. Re-checks unresolved orders with the provider, repairs missed fulfilments,
 * and closes orders that really were abandoned. Safe to run on several servers at once.
 */
export async function reconcileOrders({ limit = 25, minAgeSeconds = 120 } = {}) {
  const summary = { checked: 0, unreachable: 0, closed: 0 };
  const { rows } = await pool.query(
    `SELECT * FROM payment_orders WHERE status IN ('CREATED','PENDING') AND created_at < NOW() - make_interval(secs => $2)
        AND created_at > NOW() - INTERVAL '14 days' AND (last_checked_at IS NULL OR last_checked_at < NOW() - make_interval(secs => $2))
      ORDER BY created_at LIMIT $1`, [limit, minAgeSeconds]);
  for (const order of rows) {
    if (!(await claimProviderCheck(order.id, minAgeSeconds))) continue;
    summary.checked += 1;
    if (!order.provider_order_id) {
      // Never reached the provider (for example it was down when the student clicked pay).
      if (new Date(order.created_at) < new Date(Date.now() - 15 * 60_000)) { await closeIfAbandoned(order.id); summary.closed += 1; }
      continue;
    }
    if (!(await checkOrderWithProvider(order, 'reconciliation'))) { summary.unreachable += 1; continue; }
    if (new Date(order.expires_at) <= new Date()) { await closeIfAbandoned(order.id); summary.closed += 1; }
  }
  const expired = await expireFinishedSubscriptions();
  return { ...summary, expired };
}
