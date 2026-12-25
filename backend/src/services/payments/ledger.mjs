import { pool } from '../../db/pool.mjs';

/** Appends one row to the financial history. Always call it inside the same transaction as the change it describes. */
export async function recordEvent(db, { type, orderId = null, transactionId = null, userId = null, amountMinor = null, currency = null, providerReference = null, source, correlationId = null, metadata = {} }) {
  await (db ?? pool).query(
    `INSERT INTO payment_events(event_type, payment_order_id, payment_transaction_id, user_id, amount_minor, currency, provider_reference, source, correlation_id, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [type, orderId, transactionId, userId, amountMinor, currency, providerReference, source, correlationId, JSON.stringify(metadata)]);
}
