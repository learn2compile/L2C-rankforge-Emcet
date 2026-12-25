import { createHmac, timingSafeEqual } from 'node:crypto';

const hmacHex = (secret, message) => createHmac('sha256', secret).update(message).digest('hex');

export function safeHexEqual(expected, received) {
  if (typeof received !== 'string' || !/^[0-9a-f]{64}$/i.test(received)) return false;
  const a = Buffer.from(expected, 'hex'); const b = Buffer.from(received.toLowerCase(), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checkout callback signature: HMAC-SHA256 of "order_id|payment_id" with the API key secret. */
export const signCheckout = (keySecret, providerOrderId, providerPaymentId) => hmacHex(keySecret, `${providerOrderId}|${providerPaymentId}`);
export const verifyCheckout = (keySecret, { providerOrderId, providerPaymentId, signature }) => safeHexEqual(signCheckout(keySecret, providerOrderId, providerPaymentId), signature);

/** Webhook signature: HMAC-SHA256 of the raw request bytes with the webhook secret. Never re-serialise the body first. */
export const signWebhook = (webhookSecret, rawBody) => hmacHex(webhookSecret, rawBody);
export const verifyWebhook = (webhookSecret, rawBody, signature) => Buffer.isBuffer(rawBody) && rawBody.length > 0 && safeHexEqual(signWebhook(webhookSecret, rawBody), signature);
