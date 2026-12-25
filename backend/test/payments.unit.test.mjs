import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRazorpayAdapter } from '../src/services/payments/providers/razorpay.adapter.mjs';
import { signCheckout, signWebhook, verifyCheckout, verifyWebhook } from '../src/services/payments/providers/signatures.mjs';
import { ProviderNotFoundError, ProviderRejectedError, ProviderUnavailableError } from '../src/services/payments/provider.errors.mjs';
import { validatePlans } from '../src/services/payments/plans.logic.mjs';
import { parseCheckoutRequest } from '../src/services/payments/checkout.service.mjs';
import { deriveState } from '../src/services/payments/status.service.mjs';

const hex = (secret, message) => createHmac('sha256', secret).update(message).digest('hex');

test('checkout signature is HMAC-SHA256 of "order|payment" with the key secret', () => {
  const sig = hex('key_secret', 'order_A|pay_B');
  assert.equal(signCheckout('key_secret', 'order_A', 'pay_B'), sig);
  assert.equal(verifyCheckout('key_secret', { providerOrderId: 'order_A', providerPaymentId: 'pay_B', signature: sig }), true);
  assert.equal(verifyCheckout('key_secret', { providerOrderId: 'order_X', providerPaymentId: 'pay_B', signature: sig }), false);
  assert.equal(verifyCheckout('other_secret', { providerOrderId: 'order_A', providerPaymentId: 'pay_B', signature: sig }), false);
  for (const bad of [undefined, '', 'zz', sig.slice(1), sig.toUpperCase().slice(0, 63), 123]) assert.equal(verifyCheckout('key_secret', { providerOrderId: 'order_A', providerPaymentId: 'pay_B', signature: bad }), false);
});

test('webhook signature is computed over the exact raw bytes', () => {
  const raw = Buffer.from('{"event":"payment.captured","payload":{}}');
  const sig = hex('whsec', raw);
  assert.equal(signWebhook('whsec', raw), sig);
  assert.equal(verifyWebhook('whsec', raw, sig), true);
  const reserialised = Buffer.from(JSON.stringify(JSON.parse(raw.toString()), null, 2));
  assert.equal(verifyWebhook('whsec', reserialised, sig), false, 'a re-serialised body must not verify');
  assert.equal(verifyWebhook('whsec', Buffer.alloc(0), sig), false);
  assert.equal(verifyWebhook('whsec', raw.toString(), sig), false, 'only a Buffer is accepted');
  assert.equal(verifyWebhook('wrong', raw, sig), false);
});

function adapterWith(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return handler(url, init); };
  const adapter = createRazorpayAdapter({ keyId: 'rzp_test_abc', keySecret: 'sekret', webhookSecret: 'whsec', fetchImpl });
  return { adapter, calls };
}
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

test('razorpay adapter creates an order with integer paise and basic auth', async () => {
  const { adapter, calls } = adapterWith(() => reply(200, { id: 'order_123', amount: 49900, currency: 'INR', status: 'created' }));
  const order = await adapter.createOrder({ amountMinor: 49900, currency: 'INR', receipt: 'RF-000001', notes: { orderId: 'x' } });
  assert.deepEqual(order, { providerOrderId: 'order_123', amountMinor: 49900, currency: 'INR', status: 'created' });
  assert.equal(calls[0].url, 'https://api.razorpay.com/v1/orders');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, `Basic ${Buffer.from('rzp_test_abc:sekret').toString('base64')}`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { amount: 49900, currency: 'INR', receipt: 'RF-000001', notes: { orderId: 'x' } });
});

test('razorpay adapter maps payment statuses and keeps the raw provider status', async () => {
  const cases = { created: 'PENDING', authorized: 'AUTHORIZED', captured: 'CAPTURED', failed: 'FAILED', refunded: 'REFUNDED', somethingnew: 'PENDING' };
  for (const [raw, expected] of Object.entries(cases)) {
    const { adapter } = adapterWith(() => reply(200, { id: 'pay_1', order_id: 'order_1', amount: 100, currency: 'INR', status: raw, method: 'upi', error_code: raw === 'failed' ? 'BAD_REQUEST_ERROR' : null }));
    const p = await adapter.fetchPayment('pay_1');
    assert.equal(p.status, expected, raw); assert.equal(p.providerStatus, raw); assert.equal(p.providerOrderId, 'order_1'); assert.equal(p.amountMinor, 100);
  }
});

test('razorpay adapter treats outages and rate limits as retryable, 404 as not found, 4xx as rejected', async () => {
  for (const status of [500, 502, 503, 429]) await assert.rejects(adapterWith(() => reply(status, {})).adapter.fetchPayment('pay_1'), ProviderUnavailableError, String(status));
  await assert.rejects(adapterWith(() => { throw new TypeError('fetch failed'); }).adapter.fetchPayment('pay_1'), ProviderUnavailableError);
  await assert.rejects(adapterWith(() => reply(404, {})).adapter.fetchPayment('pay_1'), ProviderNotFoundError);
  const rejected = await adapterWith(() => reply(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'secret details' } })).adapter.createOrder({ amountMinor: 1, currency: 'INR', receipt: 'r' }).catch((e) => e);
  assert.ok(rejected instanceof ProviderRejectedError); assert.equal(rejected.code, 'BAD_REQUEST_ERROR'); assert.ok(!rejected.message.includes('secret details'));
});

test('razorpay adapter rejects malformed provider data instead of trusting it', async () => {
  for (const body of [{}, { id: 'pay_1', amount: '100', currency: 'INR' }, { id: 'pay_1', amount: 10.5, currency: 'INR' }, { id: 5, amount: 100, currency: 'INR' }]) {
    await assert.rejects(adapterWith(() => reply(200, body)).adapter.fetchPayment('pay_1'), ProviderRejectedError);
  }
  await assert.rejects(adapterWith(() => ({ status: 200, ok: true, json: async () => { throw new Error('not json'); } })).adapter.fetchPayment('pay_1'), ProviderUnavailableError);
});

test('razorpay adapter lists order payments, captures, and verifies signatures with its own secrets', async () => {
  const { adapter, calls } = adapterWith((url) => url.endsWith('/capture') ? reply(200, { id: 'pay_1', order_id: 'o', amount: 100, currency: 'INR', status: 'captured' }) : reply(200, { items: [{ id: 'pay_1', order_id: 'o', amount: 100, currency: 'INR', status: 'failed' }] }));
  assert.equal((await adapter.fetchOrderPayments('o'))[0].status, 'FAILED');
  assert.equal((await adapter.capturePayment('pay_1', 100, 'INR')).status, 'CAPTURED');
  assert.deepEqual(JSON.parse(calls[1].init.body), { amount: 100, currency: 'INR' });
  assert.equal(adapter.verifyCheckoutSignature({ providerOrderId: 'o', providerPaymentId: 'p', signature: hex('sekret', 'o|p') }), true);
  assert.equal(adapter.verifyWebhookSignature(Buffer.from('{}'), hex('whsec', '{}')), true);
  assert.equal(adapter.verifyWebhookSignature(Buffer.from('{}'), hex('sekret', '{}')), false, 'webhook secret and key secret are not interchangeable');
});

test('checkout request parsing ignores client-supplied money fields and demands a key', () => {
  const key = 'abcdefghijklmnop1234';
  assert.deepEqual(parseCheckoutRequest({ planCode: 'PREMIUM_PASS', amount: 1, isPremium: true, paymentStatus: 'SUCCESS' }, key), { planCode: 'PREMIUM_PASS', idempotencyKey: key });
  for (const [body, k] of [[{}, key], [{ planCode: 'premium' }, key], [{ planCode: "X'; DROP TABLE users;--" }, key], [{ planCode: 'PREMIUM_PASS' }, undefined], [{ planCode: 'PREMIUM_PASS' }, 'short'], [{ planCode: 'PREMIUM_PASS' }, 'has spaces in the key!!']]) {
    assert.throws(() => parseCheckoutRequest(body, k), (e) => e.status === 422 && e.code === 'VALIDATION_FAILED');
  }
});

test('order state derivation covers every combination', () => {
  const o = (status, extra = {}) => ({ status, needs_reconciliation: false, ...extra });
  assert.equal(deriveState(o('PAID'), null), 'paid');
  assert.equal(deriveState(o('PENDING'), null), 'awaiting_payment');
  assert.equal(deriveState(o('PENDING'), { status: 'PENDING' }), 'processing');
  assert.equal(deriveState(o('PENDING'), { status: 'AUTHORIZED' }), 'processing');
  assert.equal(deriveState(o('PENDING'), { status: 'FAILED' }), 'attempt_failed');
  assert.equal(deriveState(o('PENDING', { needs_reconciliation: true }), null), 'needs_review');
  assert.equal(deriveState(o('EXPIRED'), null), 'expired');
  assert.equal(deriveState(o('FAILED'), null), 'failed');
  assert.equal(deriveState(o('CANCELLED'), null), 'cancelled');
  assert.equal(deriveState(o('PAID', { needs_reconciliation: true }), null), 'paid');
});

test('plan file validation', () => {
  const good = { code: 'PREMIUM_PASS', name: 'Pass', amountMinor: 49900, durationDays: 120, isActive: true, entitlements: ['PREMIUM_MOCK_TESTS'] };
  assert.equal(validatePlans({ plans: [good] }).errors.length, 0);
  const cases = {
    'rupees as a decimal': { ...good, amountMinor: 499.5 },
    'negative price': { ...good, amountMinor: -1 },
    'text price': { ...good, amountMinor: '49900' },
    'active but free': { ...good, amountMinor: 0 },
    'no duration': { ...good, durationDays: 0 },
    'bad code': { ...good, code: 'premium pass' },
    'no entitlements': { ...good, entitlements: [] },
    'missing isActive': { ...good, isActive: undefined },
  };
  for (const [label, plan] of Object.entries(cases)) assert.ok(validatePlans({ plans: [plan] }).errors.length > 0, label);
  assert.ok(validatePlans({ plans: [good, good] }).errors.some((e) => e.includes('duplicate')));
  assert.equal(validatePlans({ plans: [{ ...good, amountMinor: 0, isActive: false }] }).errors.length, 0, 'an inactive placeholder may be free');
  assert.ok(validatePlans({}).errors.length > 0);
});

test('the shipped plan file is valid and every plan in it is inactive until someone approves a price', async () => {
  const { readFile } = await import('node:fs/promises');
  const file = JSON.parse(await readFile(new URL('../content/plans/plans.json', import.meta.url), 'utf8'));
  assert.deepEqual(validatePlans(file).errors, []);
  assert.ok(file.plans.every((p) => p.isActive === false), 'no plan may ship active');
});

function configRun(env) {
  const base = { PATH: process.env.PATH, NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@localhost/db', DATABASE_SSL: 'true', EMAIL_DELIVERY_URL: 'https://mail.example', FRONTEND_URL: 'https://app.example.com', ALLOWED_ORIGINS: 'https://app.example.com', OAUTH_STATE_SECRET: 'x'.repeat(40) };
  return spawnSync(process.execPath, ['-e', "import('./src/config.mjs').then((m)=>console.log('provider='+m.config.paymentProvider))"], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...base, ...env }, encoding: 'utf8' });
}

test('configuration refuses unsafe payment setups', () => {
  assert.notEqual(configRun({ PAYMENT_PROVIDER: 'fake' }).status, 0, 'fake provider in production');
  assert.notEqual(configRun({ PAYMENT_PROVIDER: 'bogus' }).status, 0, 'unknown provider');
  assert.notEqual(configRun({ PAYMENT_PROVIDER: 'razorpay', RAZORPAY_KEY_ID: 'rzp_live_abc', RAZORPAY_KEY_SECRET: 's' }).status, 0, 'missing webhook secret');
  assert.notEqual(configRun({ PAYMENT_PROVIDER: 'razorpay', RAZORPAY_KEY_ID: 'rzp_test_abc', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' }).status, 0, 'test keys in production');
  assert.notEqual(configRun({ NODE_ENV: 'development', RAZORPAY_KEY_ID: 'rzp_live_abc', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' }).status, 0, 'live keys outside production');
  const ok = configRun({ RAZORPAY_KEY_ID: 'rzp_live_abc', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' });
  assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /provider=razorpay/);
  assert.match(configRun({}).stdout, /provider=none/, 'production without keys leaves payments off');
  assert.match(configRun({ NODE_ENV: 'development', DATABASE_URL: '', DATABASE_SSL: 'false', FRONTEND_URL: '', ALLOWED_ORIGINS: '' }).stdout, /provider=fake/, 'development defaults to the simulator');
});
