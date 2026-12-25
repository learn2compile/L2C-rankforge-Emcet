import { ProviderNotFoundError, ProviderRejectedError, ProviderUnavailableError } from '../provider.errors.mjs';
import { verifyCheckout, verifyWebhook } from './signatures.mjs';

const STATUS = { created: 'PENDING', authorized: 'AUTHORIZED', captured: 'CAPTURED', failed: 'FAILED', refunded: 'REFUNDED' };

function mapPayment(raw) {
  if (!raw || typeof raw.id !== 'string' || !Number.isSafeInteger(raw.amount) || typeof raw.currency !== 'string') throw new ProviderRejectedError('MALFORMED_PROVIDER_RESPONSE');
  return {
    providerPaymentId: raw.id,
    providerOrderId: typeof raw.order_id === 'string' ? raw.order_id : null,
    amountMinor: raw.amount,
    currency: raw.currency,
    status: STATUS[raw.status] ?? 'PENDING',
    providerStatus: String(raw.status ?? '').slice(0, 30),
    method: typeof raw.method === 'string' ? raw.method.slice(0, 20) : null,
    failureCode: typeof raw.error_code === 'string' ? raw.error_code.slice(0, 60) : null,
    failureMessage: typeof raw.error_description === 'string' ? raw.error_description.slice(0, 200) : null,
  };
}

/**
 * Razorpay REST adapter. Uses plain fetch with Basic auth, so no extra dependency is needed.
 * Network faults and 5xx/429 become ProviderUnavailableError; the caller decides whether to retry.
 */
export function createRazorpayAdapter({ keyId, keySecret, webhookSecret, fetchImpl = fetch, baseUrl = 'https://api.razorpay.com/v1', timeoutMs = 10_000 }) {
  const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  async function request(method, path, body) {
    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method, headers: { authorization: auth, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new ProviderUnavailableError(); }
    if (response.status === 404) throw new ProviderNotFoundError();
    if (response.status >= 500 || response.status === 429) throw new ProviderUnavailableError();
    let json = null;
    try { json = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new ProviderRejectedError(typeof json?.error?.code === 'string' ? json.error.code.slice(0, 60) : 'PROVIDER_REJECTED');
    if (!json || typeof json !== 'object') throw new ProviderUnavailableError('The payment provider returned an unreadable response.');
    return json;
  }

  return {
    name: 'razorpay',
    publicKeyId: keyId,
    async createOrder({ amountMinor, currency, receipt, notes }) {
      const order = await request('POST', '/orders', { amount: amountMinor, currency, receipt, notes });
      if (typeof order.id !== 'string') throw new ProviderRejectedError('MALFORMED_PROVIDER_RESPONSE');
      return { providerOrderId: order.id, amountMinor: order.amount, currency: order.currency, status: order.status };
    },
    async fetchPayment(providerPaymentId) { return mapPayment(await request('GET', `/payments/${encodeURIComponent(providerPaymentId)}`)); },
    async fetchOrderPayments(providerOrderId) {
      const list = await request('GET', `/orders/${encodeURIComponent(providerOrderId)}/payments`);
      return Array.isArray(list.items) ? list.items.map(mapPayment) : [];
    },
    async capturePayment(providerPaymentId, amountMinor, currency) {
      return mapPayment(await request('POST', `/payments/${encodeURIComponent(providerPaymentId)}/capture`, { amount: amountMinor, currency }));
    },
    verifyCheckoutSignature: (input) => verifyCheckout(keySecret, input),
    verifyWebhookSignature: (rawBody, signature) => verifyWebhook(webhookSecret, rawBody, signature),
  };
}
