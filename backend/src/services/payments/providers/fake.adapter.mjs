import { ProviderNotFoundError, ProviderUnavailableError } from '../provider.errors.mjs';
import { signCheckout, signWebhook, verifyCheckout, verifyWebhook } from './signatures.mjs';

const KEY_SECRET = 'fake_key_secret_for_development_only';
const WEBHOOK_SECRET = 'fake_webhook_secret_for_development_only';

/**
 * A built-in payment simulator for development and automated tests. It behaves like a gateway
 * (orders, payments, signatures, signed webhooks, outages) but moves no money.
 * config.mjs refuses to start with it in production.
 */
export function createFakeGateway() {
  // The run id keeps provider ids unique across restarts, because the database outlives this in-memory simulator.
  const run = Math.random().toString(36).slice(2, 8);
  let counter = 0; let orders = new Map(); let payments = new Map(); let failures = {}; let calls = {};

  const maybeFail = (op) => {
    calls[op] = (calls[op] ?? 0) + 1;
    if ((failures[op] ?? 0) > 0) { failures[op] -= 1; throw new ProviderUnavailableError(`Simulated outage during ${op}.`); }
  };
  const view = (p) => ({ providerPaymentId: p.id, providerOrderId: p.orderId, amountMinor: p.amount, currency: p.currency, status: p.status, providerStatus: p.providerStatus, method: p.method, failureCode: p.failureCode ?? null, failureMessage: p.failureMessage ?? null });

  const adapter = {
    name: 'fake',
    publicKeyId: 'fake_key_id',
    async createOrder({ amountMinor, currency, receipt }) {
      maybeFail('createOrder');
      counter += 1; const id = `order_fake_${run}_${counter}`;
      orders.set(id, { id, amount: amountMinor, currency, receipt, status: 'created' });
      return { providerOrderId: id, amountMinor, currency, status: 'created' };
    },
    async fetchPayment(id) {
      maybeFail('fetchPayment');
      const p = payments.get(id); if (!p) throw new ProviderNotFoundError();
      return view(p);
    },
    async fetchOrderPayments(orderId) {
      maybeFail('fetchOrderPayments');
      if (!orders.has(orderId)) throw new ProviderNotFoundError();
      return [...payments.values()].filter((p) => p.orderId === orderId).map(view);
    },
    async capturePayment(id, amountMinor, currency) {
      maybeFail('capturePayment');
      const p = payments.get(id); if (!p) throw new ProviderNotFoundError();
      if (p.status === 'AUTHORIZED' && p.amount === amountMinor && p.currency === currency) { p.status = 'CAPTURED'; p.providerStatus = 'captured'; }
      return view(p);
    },
    verifyCheckoutSignature: (input) => verifyCheckout(KEY_SECRET, input),
    verifyWebhookSignature: (rawBody, signature) => verifyWebhook(WEBHOOK_SECRET, rawBody, signature),

    // ---- simulator controls (used by tests and by the development-only simulate endpoint) ----
    sim: {
      KEY_SECRET, WEBHOOK_SECRET,
      /** Clears simulated outages and call counters. Orders and payments are kept so ids never repeat. */
      reset() { failures = {}; calls = {}; },
      calls: (op) => calls[op] ?? 0,
      failNext(op, times = 1) { failures[op] = times; },
      /** Creates a payment attempt on an existing order. outcome: captured | authorized | failed | pending */
      pay(orderId, { outcome = 'captured', amount, currency } = {}) {
        const order = orders.get(orderId); if (!order) throw new ProviderNotFoundError();
        counter += 1; const id = `pay_fake_${run}_${counter}`;
        const map = { captured: 'CAPTURED', authorized: 'AUTHORIZED', failed: 'FAILED', pending: 'PENDING' };
        const status = map[outcome];
        payments.set(id, { id, orderId, amount: amount ?? order.amount, currency: currency ?? order.currency, status, providerStatus: outcome === 'pending' ? 'created' : outcome, method: 'upi', failureCode: outcome === 'failed' ? 'BAD_REQUEST_ERROR' : null, failureMessage: outcome === 'failed' ? 'Payment failed at the bank.' : null });
        if (status === 'CAPTURED') order.status = 'paid'; else order.status = 'attempted';
        return id;
      },
      settle(paymentId, outcome) { const p = payments.get(paymentId); p.status = { captured: 'CAPTURED', failed: 'FAILED', authorized: 'AUTHORIZED' }[outcome]; p.providerStatus = outcome; },
      signCheckout: (orderId, paymentId) => signCheckout(KEY_SECRET, orderId, paymentId),
      /** A signed webhook exactly as the gateway would send it: raw bytes, signature, event id. */
      webhook(event, paymentId, eventId = `evt_fake_${run}_${++counter}`) {
        const p = payments.get(paymentId);
        const body = JSON.stringify({ entity: 'event', event, payload: { payment: { entity: { id: p.id, order_id: p.orderId, status: p.providerStatus } } } });
        const rawBody = Buffer.from(body);
        return { rawBody, signature: signWebhook(WEBHOOK_SECRET, rawBody), eventId };
      },
      orderIdFor: (paymentId) => payments.get(paymentId)?.orderId,
    },
  };
  return adapter;
}

export const fakeGateway = createFakeGateway();
