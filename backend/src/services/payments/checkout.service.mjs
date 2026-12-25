import { createHash } from 'node:crypto';
import { config } from '../../config.mjs';
import { pool } from '../../db/pool.mjs';
import { withTransaction } from '../../db/transaction.mjs';
import { requestError, publicError } from '../../utils/http-error.mjs';
import { logger } from '../../utils/logger.mjs';
import { ProviderRejectedError, ProviderUnavailableError } from './provider.errors.mjs';
import { getProvider } from './providers/index.mjs';
import { recordEvent } from './ledger.mjs';

const PLAN_CODE = /^[A-Z0-9_]{3,40}$/;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,80}$/;

/** The client may only name a plan. Any amount, status or premium flag in the body is ignored. */
export function parseCheckoutRequest(body, idempotencyKey) {
  const fieldErrors = {};
  if (typeof body?.planCode !== 'string' || !PLAN_CODE.test(body.planCode)) fieldErrors.planCode = 'Choose a plan.';
  if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(idempotencyKey)) fieldErrors.idempotencyKey = 'A valid Idempotency-Key header is required.';
  if (Object.keys(fieldErrors).length) throw requestError(422, 'VALIDATION_FAILED', fieldErrors.planCode ?? fieldErrors.idempotencyKey, fieldErrors);
  return { planCode: body.planCode, idempotencyKey };
}

export function orderView(order, extras = {}) {
  return {
    id: order.id, orderNumber: order.order_number, status: order.status,
    amountMinor: Number(order.final_amount_minor), currency: order.currency,
    plan: { code: order.plan_snapshot.code, name: order.plan_snapshot.name, durationDays: order.plan_snapshot.durationDays },
    createdAt: order.created_at, expiresAt: order.expires_at, ...extras,
  };
}

/** Only an order that can still be paid carries the details needed to open the provider's checkout. */
export function checkoutInfo(order) {
  if (!order.provider_order_id || !['CREATED', 'PENDING'].includes(order.status) || new Date(order.expires_at) <= new Date()) return null;
  const provider = getProvider();
  return { provider: provider.name, keyId: provider.publicKeyId, providerOrderId: order.provider_order_id };
}

async function attachProviderOrder(order, requestId) {
  if (order.provider_order_id || order.status !== 'CREATED') return order;
  const provider = getProvider();
  let created;
  try {
    created = await provider.createOrder({ amountMinor: Number(order.final_amount_minor), currency: order.currency, receipt: order.order_number, notes: { orderId: order.id } });
  } catch (error) {
    if (error instanceof ProviderUnavailableError) throw publicError(503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'The payment service is busy right now. Nothing was charged. Please try again in a minute.');
    if (error instanceof ProviderRejectedError) { logger.error('provider_rejected_order', { orderId: order.id, code: error.code, requestId }); throw publicError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not start the payment. Nothing was charged.'); }
    throw error;
  }
  // If a parallel retry already attached an order, ours is an unpaid orphan at the provider and is simply ignored.
  const updated = await pool.query(
    `UPDATE payment_orders SET provider_order_id = $2, status = 'PENDING', updated_at = NOW() WHERE id = $1 AND provider_order_id IS NULL AND status = 'CREATED' RETURNING *`,
    [order.id, created.providerOrderId]);
  if (updated.rowCount) { await recordEvent(pool, { type: 'order_created', orderId: order.id, userId: order.user_id, amountMinor: Number(order.final_amount_minor), currency: order.currency, providerReference: created.providerOrderId, source: 'checkout', correlationId: requestId }); return updated.rows[0]; }
  return (await pool.query('SELECT * FROM payment_orders WHERE id = $1', [order.id])).rows[0];
}

export async function createCheckout(user, body, idempotencyKey, { requestId = null } = {}) {
  const { planCode } = parseCheckoutRequest(body, idempotencyKey);
  getProvider(); // fails fast with PAYMENTS_NOT_CONFIGURED
  const requestHash = createHash('sha256').update(planCode).digest('hex');

  const order = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`pay:${user.id}`]);
    const same = await client.query('SELECT * FROM payment_orders WHERE user_id = $1 AND idempotency_key = $2', [user.id, idempotencyKey]);
    if (same.rowCount) {
      if (same.rows[0].request_hash !== requestHash) throw requestError(409, 'IDEMPOTENCY_KEY_REUSED', 'This request key was already used for a different plan. Please start again.');
      return same.rows[0];
    }
    // A student who already has an unfinished order for the same plan gets that order back instead of a second one.
    const open = await client.query(
      `SELECT * FROM payment_orders WHERE user_id = $1 AND status IN ('CREATED','PENDING') AND expires_at > NOW() AND plan_snapshot->>'code' = $2 ORDER BY created_at DESC LIMIT 1`, [user.id, planCode]);
    if (open.rowCount) return open.rows[0];

    const contact = await client.query('SELECT email_verified_at, phone_verified_at FROM users WHERE id = $1', [user.id]);
    if (!contact.rows[0]?.email_verified_at && !contact.rows[0]?.phone_verified_at) throw requestError(403, 'VERIFICATION_REQUIRED', 'Please verify your email or phone number before buying Premium.');

    const plan = (await client.query(
      `SELECT p.*, COALESCE(array_agg(e.entitlement_code ORDER BY e.entitlement_code) FILTER (WHERE e.entitlement_code IS NOT NULL), '{}') AS entitlements
         FROM subscription_plans p LEFT JOIN plan_entitlements e ON e.plan_id = p.id WHERE p.code = $1 AND p.is_active GROUP BY p.id`, [planCode])).rows[0];
    if (!plan) throw requestError(404, 'PLAN_NOT_FOUND', 'That plan is not available.');
    const amount = Number(plan.amount_minor);
    const snapshot = { code: plan.code, name: plan.name, amountMinor: amount, currency: plan.currency, durationDays: plan.duration_days, priceVersion: plan.price_version, entitlements: plan.entitlements };
    const inserted = await client.query(
      `INSERT INTO payment_orders(user_id, plan_id, provider, amount_minor, final_amount_minor, currency, status, idempotency_key, request_hash, plan_snapshot, expires_at)
       VALUES ($1,$2,$3,$4,$4,$5,'CREATED',$6,$7,$8, NOW() + make_interval(hours => $9)) RETURNING *`,
      [user.id, plan.id, getProvider().name, amount, plan.currency, idempotencyKey, requestHash, JSON.stringify(snapshot), config.paymentOrderWindowHours]);
    await recordEvent(client, { type: 'order_requested', orderId: inserted.rows[0].id, userId: user.id, amountMinor: amount, currency: plan.currency, source: 'checkout', correlationId: requestId });
    return inserted.rows[0];
  });

  const ready = await attachProviderOrder(order, requestId);
  return { order: orderView(ready), checkout: checkoutInfo(ready) };
}
