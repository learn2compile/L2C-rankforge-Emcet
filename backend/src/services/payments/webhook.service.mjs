import { createHash } from 'node:crypto';
import { pool } from '../../db/pool.mjs';
import { requestError } from '../../utils/http-error.mjs';
import { logger } from '../../utils/logger.mjs';
import { applyProviderPayment } from './fulfilment.service.mjs';
import { getProvider } from './providers/index.mjs';

const MAX_ATTEMPTS = 8;
const PAYMENT_EVENTS = new Set(['payment.authorized', 'payment.captured', 'payment.failed', 'order.paid']);

/**
 * Receives one webhook. The signature is checked on the exact bytes that arrived, the event is stored durably,
 * and only then does the provider get its "received". Duplicates are accepted and ignored. Processing happens later.
 */
export async function receiveWebhook(providerName, rawBody, signature, eventIdHeader) {
  const provider = getProvider();
  if (providerName !== provider.name) throw requestError(404, 'NOT_FOUND', 'Unknown provider.');
  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    logger.warn('webhook_invalid_signature', { provider: providerName, bytes: rawBody?.length ?? 0 });
    throw requestError(401, 'INVALID_SIGNATURE', 'Invalid signature.');
  }
  let payload;
  try { payload = JSON.parse(rawBody.toString('utf8')); } catch { throw requestError(400, 'INVALID_PAYLOAD', 'Unreadable payload.'); }
  if (!payload || typeof payload !== 'object' || typeof payload.event !== 'string') throw requestError(400, 'INVALID_PAYLOAD', 'Unreadable payload.');
  const eventId = typeof eventIdHeader === 'string' && /^[A-Za-z0-9_.-]{6,80}$/.test(eventIdHeader) ? eventIdHeader : `sha256_${createHash('sha256').update(rawBody).digest('hex')}`;
  let inserted;
  try {
    inserted = await pool.query(
      `INSERT INTO payment_webhook_events(provider, provider_event_id, event_type, payload) VALUES ($1,$2,$3,$4) ON CONFLICT (provider, provider_event_id) DO NOTHING RETURNING id`,
      [providerName, eventId, payload.event.slice(0, 60), JSON.stringify(payload)]);
  } catch (error) {
    // Could not store it durably, so do not acknowledge: the provider will retry.
    logger.error('webhook_store_failed', { message: error.message });
    throw requestError(503, 'WEBHOOK_STORE_UNAVAILABLE', 'Temporarily unavailable.');
  }
  return { duplicate: inserted.rowCount === 0 };
}

async function handleEvent(row) {
  if (!PAYMENT_EVENTS.has(row.event_type)) return 'IGNORED';
  const entity = row.payload?.payload?.payment?.entity;
  const providerPaymentId = entity?.id; const providerOrderId = entity?.order_id;
  if (typeof providerPaymentId !== 'string' || typeof providerOrderId !== 'string') return 'IGNORED';
  const order = (await pool.query('SELECT id FROM payment_orders WHERE provider = $1 AND provider_order_id = $2', [row.provider, providerOrderId])).rows[0];
  if (!order) { logger.warn('webhook_unmatched_order', { eventId: row.provider_event_id, providerOrderId }); return 'IGNORED'; }
  await applyProviderPayment(order.id, { providerPaymentId }, 'webhook', row.provider_event_id);
  return 'PROCESSED';
}

/** Worker step: claims due events (safe across several servers), applies them, and backs off on failure. */
export async function processWebhookEvents({ limit = 10 } = {}) {
  const claimed = await pool.query(
    `UPDATE payment_webhook_events SET processing_status = 'PROCESSING', claimed_at = NOW(), attempt_count = attempt_count + 1
      WHERE id IN (SELECT id FROM payment_webhook_events
                    WHERE (processing_status IN ('RECEIVED','RETRY') AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
                       OR (processing_status = 'PROCESSING' AND claimed_at < NOW() - INTERVAL '5 minutes')
                    ORDER BY received_at LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING *`, [limit]);
  const summary = { processed: 0, ignored: 0, retried: 0, deadLettered: 0 };
  for (const row of claimed.rows) {
    try {
      const result = await handleEvent(row);
      await pool.query(`UPDATE payment_webhook_events SET processing_status = $2, processed_at = NOW(), last_error_code = NULL WHERE id = $1`, [row.id, result]);
      summary[result === 'PROCESSED' ? 'processed' : 'ignored'] += 1;
    } catch (error) {
      const dead = row.attempt_count >= MAX_ATTEMPTS;
      const delaySeconds = Math.min(2 ** row.attempt_count * 30, 3600);
      await pool.query(
        `UPDATE payment_webhook_events SET processing_status = $2::text, last_error_code = $3, next_retry_at = CASE WHEN $2::text = 'RETRY' THEN NOW() + make_interval(secs => $4) END WHERE id = $1`,
        [row.id, dead ? 'DEAD_LETTER' : 'RETRY', String(error.code ?? error.name ?? 'ERROR').slice(0, 60), delaySeconds]);
      if (dead) { logger.error('webhook_dead_letter', { eventId: row.provider_event_id, eventType: row.event_type }); summary.deadLettered += 1; } else summary.retried += 1;
    }
  }
  return summary;
}
