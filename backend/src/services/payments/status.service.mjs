import { pool } from '../../db/pool.mjs';
import { requestError } from '../../utils/http-error.mjs';
import { recordAudit } from '../audit.service.mjs';
import { applyProviderPayment } from './fulfilment.service.mjs';
import { checkoutInfo, orderView } from './checkout.service.mjs';
import { getPremiumSummary } from './entitlement.service.mjs';
import { checkOrderWithProvider, claimProviderCheck } from './reconcile.service.mjs';
import { getProvider } from './providers/index.mjs';
import { recordEvent } from './ledger.mjs';

const UUID = /^[0-9a-f-]{36}$/i;
const POLL_THROTTLE_SECONDS = 8;

async function loadOwnedOrder(userId, orderId) {
  if (!UUID.test(String(orderId))) throw requestError(404, 'NOT_FOUND', 'Order not found.');
  const order = (await pool.query('SELECT * FROM payment_orders WHERE id = $1 AND user_id = $2', [orderId, userId])).rows[0];
  if (!order) throw requestError(404, 'NOT_FOUND', 'Order not found.');
  return order;
}

/**
 * What the screen should show. The words live in the frontend; the server only reports the state.
 *   paid | processing | attempt_failed | awaiting_payment | needs_review | expired | failed | cancelled
 */
export function deriveState(order, latestTransaction) {
  if (order.status === 'PAID') return 'paid';
  if (order.needs_reconciliation) return 'needs_review'; // money may have moved: a person must look, even if the order was cancelled or expired
  if (order.status === 'CANCELLED') return 'cancelled';
  if (order.status === 'EXPIRED') return 'expired';
  if (order.status === 'FAILED') return 'failed';
  if (!latestTransaction) return 'awaiting_payment';
  if (latestTransaction.status === 'FAILED') return 'attempt_failed';
  return 'processing';
}

async function buildStatus(userId, order, { checkedFresh }) {
  const tx = (await pool.query('SELECT status, failure_code, failure_message_safe, payment_method, updated_at FROM payment_transactions WHERE payment_order_id = $1 ORDER BY created_at DESC LIMIT 1', [order.id])).rows[0] ?? null;
  const state = deriveState(order, tx);
  return {
    order: orderView(order),
    state,
    lastAttempt: tx ? { status: tx.status, method: tx.payment_method, failureCode: tx.failure_code, message: tx.failure_message_safe, at: tx.updated_at } : null,
    checkout: ['awaiting_payment', 'attempt_failed', 'processing'].includes(state) ? checkoutInfo(order) : null,
    premium: await getPremiumSummary(userId),
    providerCheckedAt: order.last_checked_at,
    checkedFresh,
  };
}

export async function getOrder(userId, orderId) {
  return buildStatus(userId, await loadOwnedOrder(userId, orderId), { checkedFresh: false });
}

/**
 * Status for the "checking your payment" screen. While the order is unresolved, and at most every few seconds, it asks
 * the provider directly. This is what unlocks Premium quickly when a webhook is slow, late or never arrives.
 */
export async function getOrderStatus(userId, orderId, { refresh = true, requestId = null } = {}) {
  let order = await loadOwnedOrder(userId, orderId);
  let checkedFresh = false;
  if (refresh && ['CREATED', 'PENDING'].includes(order.status) && order.provider_order_id && await claimProviderCheck(order.id, POLL_THROTTLE_SECONDS)) {
    checkedFresh = await checkOrderWithProvider(order, 'status_poll', requestId);
    order = await loadOwnedOrder(userId, orderId);
  }
  return buildStatus(userId, order, { checkedFresh });
}

/**
 * Called when the checkout window returns with signed proof from the browser. The signature is checked against the
 * provider order id WE stored (never the one the browser claims), and the payment is then fetched from the provider.
 * The browser can speed things up but can never mark an order paid by itself.
 */
export async function verifyCheckoutReturn(userId, orderId, { providerPaymentId, signature }, { requestId = null } = {}) {
  const order = await loadOwnedOrder(userId, orderId);
  const fieldErrors = {};
  if (typeof providerPaymentId !== 'string' || !/^[A-Za-z0-9_]{6,64}$/.test(providerPaymentId)) fieldErrors.providerPaymentId = 'Invalid payment reference.';
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) fieldErrors.signature = 'Invalid signature.';
  if (Object.keys(fieldErrors).length) throw requestError(422, 'VALIDATION_FAILED', 'Invalid payment confirmation.', fieldErrors);
  if (!order.provider_order_id || !getProvider().verifyCheckoutSignature({ providerOrderId: order.provider_order_id, providerPaymentId, signature })) {
    await recordEvent(pool, { type: 'signature_invalid', orderId: order.id, userId, providerReference: providerPaymentId, source: 'checkout', correlationId: requestId });
    await recordAudit({ actorId: userId, action: 'payment.signature_invalid', targetType: 'payment_order', targetId: order.id, requestId });
    throw requestError(400, 'INVALID_PAYMENT_SIGNATURE', 'We could not confirm that payment. If money was deducted it will be checked automatically.');
  }
  let checkedFresh = true;
  try { await applyProviderPayment(order.id, { providerPaymentId }, 'checkout', requestId); }
  catch (error) { if (error.retryable) checkedFresh = false; else throw error; } // provider slow: stay pending, polling and webhooks will finish it
  return buildStatus(userId, await loadOwnedOrder(userId, orderId), { checkedFresh });
}

/** The student abandons an unpaid order. Refused while any payment could still be settling, and checked with the provider first. */
export async function cancelOrder(userId, orderId, { requestId = null } = {}) {
  let order = await loadOwnedOrder(userId, orderId);
  if (['CREATED', 'PENDING'].includes(order.status) && order.provider_order_id) {
    const reachable = await checkOrderWithProvider(order, 'status_poll', requestId);
    if (!reachable) throw requestError(503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'We cannot confirm this payment right now, so it cannot be cancelled yet. Please try again shortly.');
    order = await loadOwnedOrder(userId, orderId);
  }
  if (order.status === 'PAID') throw requestError(409, 'ORDER_ALREADY_PAID', 'This order was paid, so it cannot be cancelled.');
  if (!['CREATED', 'PENDING'].includes(order.status)) return buildStatus(userId, order, { checkedFresh: true });
  const inFlight = (await pool.query(`SELECT 1 FROM payment_transactions WHERE payment_order_id = $1 AND status IN ('PENDING','AUTHORIZED','CAPTURED') LIMIT 1`, [order.id])).rowCount;
  if (inFlight) throw requestError(409, 'PAYMENT_IN_PROGRESS', 'A payment for this order is still being processed, so it cannot be cancelled.');
  const updated = await pool.query(`UPDATE payment_orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 AND status IN ('CREATED','PENDING') RETURNING *`, [order.id]);
  if (updated.rowCount) await recordEvent(pool, { type: 'order_cancelled', orderId: order.id, userId, source: 'checkout', correlationId: requestId });
  return buildStatus(userId, (await loadOwnedOrder(userId, orderId)), { checkedFresh: true });
}

export async function listPaymentHistory(userId, { page = 1, limit = 20 } = {}) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const l = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
  const [rows, total] = await Promise.all([
    pool.query(
      `SELECT po.*, (SELECT status FROM payment_transactions t WHERE t.payment_order_id = po.id ORDER BY t.created_at DESC LIMIT 1) AS tx_status
         FROM payment_orders po WHERE po.user_id = $1 ORDER BY po.created_at DESC LIMIT $2 OFFSET $3`, [userId, l, (p - 1) * l]),
    pool.query('SELECT COUNT(*)::int AS n FROM payment_orders WHERE user_id = $1', [userId]),
  ]);
  return { page: p, limit: l, total: total.rows[0].n, orders: rows.rows.map((o) => ({ ...orderView(o), state: deriveState(o, o.tx_status ? { status: o.tx_status } : null) })) };
}
