import { pool } from '../../db/pool.mjs';
import { withTransaction } from '../../db/transaction.mjs';
import { logger } from '../../utils/logger.mjs';
import { recordAudit } from '../audit.service.mjs';
import { ProviderUnavailableError } from './provider.errors.mjs';
import { getProvider } from './providers/index.mjs';
import { recordEvent } from './ledger.mjs';

/** Never move a transaction backwards: a captured or refunded payment cannot become pending, authorised or failed again. */
async function upsertTransaction(client, order, payment) {
  const { rows } = await client.query(
    `INSERT INTO payment_transactions(payment_order_id, user_id, provider, provider_payment_id, payment_method, status, provider_status, amount_minor, currency, failure_code, failure_message_safe, authorized_at, captured_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, CASE WHEN $12::text IN ('AUTHORIZED','CAPTURED') THEN NOW() END, CASE WHEN $12::text = 'CAPTURED' THEN NOW() END)
     ON CONFLICT (provider, provider_payment_id) DO UPDATE SET
       status = CASE WHEN payment_transactions.status IN ('CAPTURED','REFUNDED') AND EXCLUDED.status IN ('PENDING','AUTHORIZED','FAILED') THEN payment_transactions.status ELSE EXCLUDED.status END,
       provider_status = CASE WHEN payment_transactions.status IN ('CAPTURED','REFUNDED') AND EXCLUDED.status IN ('PENDING','AUTHORIZED','FAILED') THEN payment_transactions.provider_status ELSE EXCLUDED.provider_status END,
       failure_code = EXCLUDED.failure_code, failure_message_safe = EXCLUDED.failure_message_safe,
       authorized_at = COALESCE(payment_transactions.authorized_at, EXCLUDED.authorized_at),
       captured_at = COALESCE(payment_transactions.captured_at, EXCLUDED.captured_at), updated_at = NOW()
     RETURNING id, status, (xmax = 0) AS inserted`,
    [order.id, order.user_id, order.provider, payment.providerPaymentId, payment.method, payment.status, payment.providerStatus, payment.amountMinor, payment.currency, payment.failureCode, payment.failureMessage, payment.status]);
  return rows[0];
}

async function flagForReview(order, reason, payment, source, correlationId) {
  await withTransaction(async (client) => {
    await client.query('UPDATE payment_orders SET needs_reconciliation = TRUE, reconciliation_reason = COALESCE(reconciliation_reason, $2), updated_at = NOW() WHERE id = $1', [order.id, reason]);
    let transactionId = null;
    if (payment.providerOrderId === order.provider_order_id) transactionId = (await upsertTransaction(client, order, payment)).id;
    await recordEvent(client, { type: 'payment_mismatch', orderId: order.id, transactionId, userId: order.user_id, amountMinor: payment.amountMinor, currency: payment.currency, providerReference: payment.providerPaymentId, source, correlationId, metadata: { reason } });
  });
  logger.warn('payment_needs_review', { orderId: order.id, reason, providerPaymentId: payment.providerPaymentId });
  await recordAudit({ actorId: null, action: 'payment.needs_review', targetType: 'payment_order', targetId: order.id, metadata: { reason } });
}

/**
 * The only place that turns a verified provider payment into Premium access.
 * Everything happens in one transaction, with the order row locked, so a second call (a duplicate webhook,
 * a double click, the status poll racing a webhook) finds the order already PAID and changes nothing.
 */
async function fulfil(order, payment, source, correlationId) {
  try {
    return await withTransaction(async (client) => {
      const locked = (await client.query('SELECT * FROM payment_orders WHERE id = $1 FOR UPDATE', [order.id])).rows[0];
      const tx = await upsertTransaction(client, locked, payment);
      if (locked.status === 'PAID') return { fulfilled: false, alreadyPaid: true };
      if (locked.status === 'CANCELLED' || locked.status === 'EXPIRED' || locked.status === 'FAILED') {
        // Money was captured for an order we had given up on. Never auto-grant or silently ignore it: queue it for a person.
        await client.query(`UPDATE payment_orders SET needs_reconciliation = TRUE, reconciliation_reason = COALESCE(reconciliation_reason, 'LATE_CAPTURE'), updated_at = NOW() WHERE id = $1`, [locked.id]);
        await recordEvent(client, { type: 'late_capture', orderId: locked.id, transactionId: tx.id, userId: locked.user_id, amountMinor: payment.amountMinor, currency: payment.currency, providerReference: payment.providerPaymentId, source, correlationId, metadata: { orderStatus: locked.status } });
        return { fulfilled: false, needsReview: true };
      }
      const snapshot = locked.plan_snapshot;
      const period = (await client.query(
        `SELECT GREATEST(NOW(), COALESCE(MAX(current_period_end), NOW())) AS period_start FROM subscriptions WHERE user_id = $1 AND status = 'ACTIVE'`, [locked.user_id])).rows[0];
      const sub = (await client.query(
        `INSERT INTO subscriptions(user_id, plan_id, payment_order_id, status, current_period_start, current_period_end)
         VALUES ($1,$2,$3,'ACTIVE',$4, $4::timestamptz + make_interval(days => $5)) RETURNING id, current_period_end`,
        [locked.user_id, locked.plan_id, locked.id, period.period_start, snapshot.durationDays])).rows[0];
      for (const code of snapshot.entitlements) {
        await client.query(`INSERT INTO subscription_entitlements(subscription_id, user_id, entitlement_code, starts_at, ends_at) VALUES ($1,$2,$3,NOW(),$4)`, [sub.id, locked.user_id, code, sub.current_period_end]);
      }
      await client.query(`UPDATE payment_orders SET status = 'PAID', fulfilled_at = NOW(), updated_at = NOW() WHERE id = $1`, [locked.id]);
      await recordEvent(client, { type: 'payment_captured', orderId: locked.id, transactionId: tx.id, userId: locked.user_id, amountMinor: payment.amountMinor, currency: payment.currency, providerReference: payment.providerPaymentId, source, correlationId });
      await recordEvent(client, { type: 'subscription_activated', orderId: locked.id, userId: locked.user_id, source, correlationId, metadata: { subscriptionId: sub.id, plan: snapshot.code, periodEnd: sub.current_period_end } });
      await recordAudit({ actorId: locked.user_id, action: 'payment.fulfilled', targetType: 'payment_order', targetId: locked.id, requestId: correlationId, metadata: { orderNumber: locked.order_number, plan: snapshot.code } }, client);
      return { fulfilled: true };
    });
  } catch (error) {
    // Two racing fulfilments: the unique constraint on subscriptions.payment_order_id stopped the second one.
    if (error.code === '23505') return { fulfilled: false, alreadyPaid: true };
    throw error;
  }
}

/**
 * Looks at one provider payment for one of our orders and moves our records forward, if and only if the provider's
 * own data (fetched with our secret key, or supplied by an authenticated listing call) proves it.
 * Throws ProviderUnavailableError when the provider cannot be reached; callers keep the order pending and retry later.
 */
export async function applyProviderPayment(orderId, { providerPaymentId, payment = null }, source, correlationId = null) {
  const provider = getProvider();
  const order = (await pool.query('SELECT * FROM payment_orders WHERE id = $1', [orderId])).rows[0];
  if (!order) return { outcome: 'unknown_order' };
  const live = payment ?? await provider.fetchPayment(providerPaymentId);

  if (live.providerOrderId !== order.provider_order_id) { await flagForReview(order, 'ORDER_MISMATCH', live, source, correlationId); return { outcome: 'mismatch' }; }
  if (live.currency !== order.currency) { await flagForReview(order, 'CURRENCY_MISMATCH', live, source, correlationId); return { outcome: 'mismatch' }; }
  if (live.amountMinor !== Number(order.final_amount_minor)) { await flagForReview(order, 'AMOUNT_MISMATCH', live, source, correlationId); return { outcome: 'mismatch' }; }

  let current = live;
  if (live.status === 'AUTHORIZED') {
    // Authorised is not paid. Capture it ourselves if the account is not on automatic capture.
    try { current = await provider.capturePayment(live.providerPaymentId, live.amountMinor, live.currency); }
    catch (error) { if (!(error instanceof ProviderUnavailableError)) throw error; }
  }

  if (current.status === 'CAPTURED') { const result = await fulfil(order, current, source, correlationId); return { outcome: result.needsReview ? 'needs_review' : 'paid', ...result }; }

  await withTransaction(async (client) => {
    const tx = await upsertTransaction(client, order, current);
    if (tx.inserted || current.status === 'FAILED') {
      await recordEvent(client, { type: current.status === 'FAILED' ? 'payment_failed' : 'payment_attempt', orderId: order.id, transactionId: tx.id, userId: order.user_id, amountMinor: current.amountMinor, currency: current.currency, providerReference: current.providerPaymentId, source, correlationId, metadata: { status: current.status, failureCode: current.failureCode } });
    }
  });
  return { outcome: current.status.toLowerCase() };
}
