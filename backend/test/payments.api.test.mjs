import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const csrf = 'test-csrf-token';
const tag = `pay${Date.now().toString(36)}`;
let server, base, pool, sha256, gw, svc;
const userIds = []; const planCodes = [];
let counter = 0;

const uid = () => `${tag}-key-${(counter += 1)}-${Math.random().toString(36).slice(2, 10)}`;

async function makeUser(label, { verified = true } = {}) {
  const raw = `sess-${label}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,$3) RETURNING id`, [label, `${tag}-${label}-${counter += 1}@example.com`, verified ? new Date() : null]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  userIds.push(u.rows[0].id);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
async function makePlan(suffix, { amount = 49900, days = 30, active = true, entitlements = ['PREMIUM_MOCK_TESTS', 'PREMIUM_ANALYTICS'] } = {}) {
  const code = `T${tag.toUpperCase()}_${suffix}`.slice(0, 40);
  const p = await pool.query(`INSERT INTO subscription_plans(code,name,amount_minor,duration_days,is_active) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [code, `Plan ${suffix}`, amount, days, active]);
  for (const e of entitlements) await pool.query('INSERT INTO plan_entitlements(plan_id, entitlement_code) VALUES ($1,$2)', [p.rows[0].id, e]);
  planCodes.push(code);
  return { id: p.rows[0].id, code };
}
const api = (u, method, path, { body, key, csrfHeader = true } = {}) => fetch(`${base}/api/v1${path}`, {
  method, headers: { 'content-type': 'application/json', cookie: u.cookie, ...(csrfHeader ? { 'x-csrf-token': csrf } : {}), ...(key ? { 'idempotency-key': key } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const j = (res) => res.json();
async function checkout(u, plan, key = uid()) {
  const res = await api(u, 'POST', '/payments/checkout', { body: { planCode: plan.code }, key });
  return { res, body: await res.json(), key };
}
const row = async (sql, params) => (await pool.query(sql, params)).rows[0];
const providerOrderOf = async (orderId) => (await row('SELECT provider_order_id FROM payment_orders WHERE id = $1', [orderId])).provider_order_id;
const subs = async (userId) => (await pool.query('SELECT * FROM subscriptions WHERE user_id = $1 ORDER BY created_at', [userId])).rows;
const events = async (orderId, type) => (await pool.query('SELECT * FROM payment_events WHERE payment_order_id = $1 AND event_type = $2', [orderId, type])).rowCount;
const verify = (u, orderId, providerPaymentId, providerOrderId) => api(u, 'POST', `/payments/orders/${orderId}/verify`, { body: { providerPaymentId, signature: gw.sim.signCheckout(providerOrderId, providerPaymentId) } });
async function deliver(event, paymentId, eventId) {
  const hook = gw.sim.webhook(event, paymentId, eventId);
  const res = await fetch(`${base}/api/v1/webhooks/payments/fake`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hook.signature, 'x-razorpay-event-id': hook.eventId }, body: hook.rawBody });
  return { res, hook, body: await res.json() };
}
const age = (orderId, minutes) => pool.query(`UPDATE payment_orders SET created_at = NOW() - make_interval(mins => $2), last_checked_at = NULL WHERE id = $1`, [orderId, minutes]);

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test'; delete process.env.PAYMENT_PROVIDER; delete process.env.RAZORPAY_KEY_ID;
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  gw = (await import('../src/services/payments/providers/fake.adapter.mjs')).fakeGateway;
  svc = { ...(await import('../src/services/payments/webhook.service.mjs')), ...(await import('../src/services/payments/reconcile.service.mjs')), ...(await import('../src/services/payments/entitlement.service.mjs')) };
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => { if (!skip) gw.sim.reset(); });
after(async () => {
  if (skip) return;
  // Financial history is append-only, so the guard trigger is lifted just for this test's own rows.
  const c = await pool.connect();
  try {
    await c.query('ALTER TABLE payment_events DISABLE TRIGGER payment_events_no_update');
    const orders = `(SELECT id FROM payment_orders WHERE user_id = ANY($1))`;
    await c.query(`DELETE FROM payment_events WHERE payment_order_id IN ${orders} OR user_id = ANY($1)`, [userIds]);
    await c.query(`DELETE FROM subscription_entitlements WHERE user_id = ANY($1)`, [userIds]);
    await c.query(`DELETE FROM subscriptions WHERE user_id = ANY($1)`, [userIds]);
    await c.query(`DELETE FROM payment_transactions WHERE user_id = ANY($1)`, [userIds]);
    await c.query(`DELETE FROM payment_orders WHERE user_id = ANY($1)`, [userIds]);
    await c.query(`DELETE FROM payment_webhook_events WHERE provider_event_id LIKE 'evt_fake_%' AND received_at > NOW() - INTERVAL '2 hours'`);
    await c.query('DELETE FROM subscription_plans WHERE code = ANY($1)', [planCodes]);
    await c.query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
  } finally { await c.query('ALTER TABLE payment_events ENABLE TRIGGER payment_events_no_update').catch(() => {}); c.release(); }
  await new Promise((r) => server.close(r)); await pool.end();
});

// ───────────────────────── plans and checkout ─────────────────────────

test('plans are listed only when active, and only to signed-in students', { skip }, async () => {
  const u = await makeUser('plans'); const on = await makePlan('LISTED'); const off = await makePlan('HIDDEN', { active: false });
  assert.equal((await fetch(`${base}/api/v1/subscriptions/plans`)).status, 401);
  const { plans } = await j(await api(u, 'GET', '/subscriptions/plans'));
  assert.ok(plans.some((p) => p.code === on.code && p.amountMinor === 49900 && p.durationDays === 30));
  assert.ok(!plans.some((p) => p.code === off.code));
});

test('checkout takes the price from the database and ignores money fields sent by the browser', { skip }, async () => {
  const u = await makeUser('price'); const plan = await makePlan('PRICE', { amount: 70000 });
  const res = await api(u, 'POST', '/payments/checkout', { body: { planCode: plan.code, amount: 1, amountMinor: 1, isPremium: true, paymentStatus: 'SUCCESS', status: 'PAID' }, key: uid() });
  assert.equal(res.status, 201);
  const body = await j(res);
  assert.equal(body.order.amountMinor, 70000); assert.equal(body.order.status, 'PENDING'); assert.equal(body.order.currency, 'INR');
  assert.equal(body.checkout.provider, 'fake'); assert.ok(body.checkout.providerOrderId);
  const stored = await row('SELECT * FROM payment_orders WHERE id = $1', [body.order.id]);
  assert.equal(Number(stored.final_amount_minor), 70000); assert.equal(stored.status, 'PENDING');
  assert.deepEqual(await subs(u.id), [], 'nothing is unlocked by creating an order');
  assert.ok(!JSON.stringify(body).match(/secret|key_secret|webhook/i), 'no secrets in the response');
});

test('checkout input is validated and gated', { skip }, async () => {
  const u = await makeUser('gate'); const plan = await makePlan('GATE'); const off = await makePlan('GATEOFF', { active: false });
  assert.equal((await fetch(`${base}/api/v1/payments/history`)).status, 401, 'signed-out reads are refused');
  assert.equal((await fetch(`${base}/api/v1/payments/checkout`, { method: 'POST' })).status, 403, 'a signed-out POST has no CSRF token, so it is refused before anything else');
  assert.equal((await api(u, 'POST', '/payments/checkout', { body: { planCode: plan.code }, key: uid(), csrfHeader: false })).status, 403, 'CSRF still applies to checkout');
  assert.equal((await api(u, 'POST', '/payments/checkout', { body: { planCode: plan.code } })).status, 422, 'idempotency key required');
  assert.equal((await api(u, 'POST', '/payments/checkout', { body: { planCode: "A'; DROP TABLE users;--" }, key: uid() })).status, 422);
  assert.equal((await api(u, 'POST', '/payments/checkout', { body: { planCode: 'NO_SUCH_PLAN' }, key: uid() })).status, 404);
  assert.equal((await api(u, 'POST', '/payments/checkout', { body: { planCode: off.code }, key: uid() })).status, 404, 'inactive plans cannot be bought');
  const unverified = await makeUser('unverified', { verified: false });
  const res = await api(unverified, 'POST', '/payments/checkout', { body: { planCode: plan.code }, key: uid() });
  assert.equal(res.status, 403); assert.equal((await j(res)).error.code, 'VERIFICATION_REQUIRED');
});

test('retrying the same checkout request returns the same order; a different plan with the same key is refused', { skip }, async () => {
  const u = await makeUser('idem'); const a = await makePlan('IDEMA'); const b = await makePlan('IDEMB');
  const first = await checkout(u, a); const again = await checkout(u, a, first.key);
  assert.equal(again.res.status, 201); assert.equal(again.body.order.id, first.body.order.id);
  assert.equal(again.body.checkout.providerOrderId, first.body.checkout.providerOrderId);
  const clash = await api(u, 'POST', '/payments/checkout', { body: { planCode: b.code }, key: first.key });
  assert.equal(clash.status, 409); assert.equal((await j(clash)).error.code, 'IDEMPOTENCY_KEY_REUSED');
});

test('double clicks and parallel requests create one order and one provider order', { skip }, async () => {
  const u = await makeUser('double'); const plan = await makePlan('DOUBLE');
  const same = await Promise.all(Array.from({ length: 6 }, () => api(u, 'POST', '/payments/checkout', { body: { planCode: plan.code }, key: 'fixedkey-' + tag + '-aaaaaaaa' })));
  const bodies = await Promise.all(same.map(j));
  assert.ok(same.every((r) => r.status === 201));
  assert.equal(new Set(bodies.map((b) => b.order.id)).size, 1);
  assert.equal(new Set(bodies.map((b) => b.checkout.providerOrderId)).size, 1, 'all callers got the same provider order');
  // Different keys for the same plan while an order is still open (a second tab, a fresh page load) reuse the open order.
  const other = await Promise.all(Array.from({ length: 4 }, () => checkout(u, plan)));
  assert.equal(new Set(other.map((o) => o.body.order.id)).size, 1);
  assert.equal(other[0].body.order.id, bodies[0].order.id);
  assert.equal((await row('SELECT COUNT(*)::int AS n FROM payment_orders WHERE user_id = $1', [u.id])).n, 1);
});

test('a payment provider outage at checkout fails safely and can be retried with the same key', { skip }, async () => {
  const u = await makeUser('outage'); const plan = await makePlan('OUTAGE');
  gw.sim.failNext('createOrder', 1);
  const key = uid();
  const failed = await checkout(u, plan, key);
  assert.equal(failed.res.status, 503); assert.equal(failed.body.error.code, 'PAYMENT_PROVIDER_UNAVAILABLE');
  assert.match(failed.body.error.message, /Nothing was charged/);
  const stuck = await row('SELECT * FROM payment_orders WHERE user_id = $1', [u.id]);
  assert.equal(stuck.status, 'CREATED'); assert.equal(stuck.provider_order_id, null);
  const retry = await checkout(u, plan, key);
  assert.equal(retry.res.status, 201); assert.equal(retry.body.order.id, stuck.id); assert.equal(retry.body.order.status, 'PENDING');
  assert.equal((await row('SELECT COUNT(*)::int AS n FROM payment_orders WHERE user_id = $1', [u.id])).n, 1);
});

test('a price change never alters an order that already exists', { skip }, async () => {
  const u = await makeUser('snapshot'); const plan = await makePlan('SNAP', { amount: 30000 });
  const first = await checkout(u, plan);
  await pool.query('UPDATE subscription_plans SET amount_minor = 99900, price_version = 2 WHERE id = $1', [plan.id]);
  const status = await j(await api(u, 'GET', `/payments/orders/${first.body.order.id}/status`));
  assert.equal(status.order.amountMinor, 30000);
  const providerOrderId = await providerOrderOf(first.body.order.id);
  const payId = gw.sim.pay(providerOrderId, { outcome: 'captured' });
  assert.equal((await j(await verify(u, first.body.order.id, payId, providerOrderId))).state, 'paid', 'the old price is honoured');
  await pool.query(`UPDATE payment_orders SET status = 'EXPIRED' WHERE id = $1 AND status <> 'PAID'`, [first.body.order.id]);
  const next = await checkout(u, plan);
  assert.equal(next.body.order.amountMinor, 99900, 'a new order uses the new price');
});

// ───────────────────────── success paths ─────────────────────────

test('successful payment: signed return plus provider check unlocks Premium', { skip }, async () => {
  const u = await makeUser('success'); const plan = await makePlan('OK', { days: 30 });
  const { body } = await checkout(u, plan); const orderId = body.order.id; const providerOrderId = body.checkout.providerOrderId;
  assert.deepEqual((await j(await api(u, 'GET', '/subscriptions/entitlements'))).entitlements, []);
  const payId = gw.sim.pay(providerOrderId, { outcome: 'captured' });
  const res = await verify(u, orderId, payId, providerOrderId);
  assert.equal(res.status, 200);
  const status = await j(res);
  assert.equal(status.state, 'paid'); assert.equal(status.order.status, 'PAID'); assert.equal(status.premium.active, true);
  assert.deepEqual((await j(await api(u, 'GET', '/subscriptions/entitlements'))).entitlements.map((e) => e.code), ['PREMIUM_ANALYTICS', 'PREMIUM_MOCK_TESTS']);
  const [sub] = await subs(u.id); assert.equal(sub.status, 'ACTIVE');
  const days = (new Date(sub.current_period_end) - new Date(sub.current_period_start)) / 86_400_000;
  assert.equal(Math.round(days), 30);
  assert.equal(await events(orderId, 'payment_captured'), 1); assert.equal(await events(orderId, 'subscription_activated'), 1);
  assert.equal((await row(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE actor_user_id = $1 AND action = 'payment.fulfilled'`, [u.id])).n, 1);
  const me = await j(await api(u, 'GET', '/subscriptions/me'));
  assert.equal(me.active, true); assert.equal(me.plan.code, plan.code);
});

test('verifying twice, or after a webhook, unlocks exactly once', { skip }, async () => {
  const u = await makeUser('twice'); const plan = await makePlan('TWICE');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const payId = gw.sim.pay(po, { outcome: 'captured' });
  await verify(u, body.order.id, payId, po); await verify(u, body.order.id, payId, po);
  await deliver('payment.captured', payId); await svc.processWebhookEvents();
  assert.equal((await subs(u.id)).length, 1);
  assert.equal((await pool.query('SELECT 1 FROM subscription_entitlements WHERE user_id = $1', [u.id])).rowCount, 2);
  assert.equal(await events(body.order.id, 'payment_captured'), 1);
});

test('verify, webhook and status poll racing each other still unlock exactly once', { skip }, async () => {
  const u = await makeUser('race'); const plan = await makePlan('RACE');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const payId = gw.sim.pay(po, { outcome: 'captured' });
  const hook = await deliver('payment.captured', payId);
  assert.equal(hook.res.status, 200);
  await Promise.all([
    verify(u, body.order.id, payId, po), verify(u, body.order.id, payId, po),
    api(u, 'GET', `/payments/orders/${body.order.id}/status`), svc.processWebhookEvents(), svc.processWebhookEvents(), svc.reconcileOrders({ minAgeSeconds: 0 }),
  ]);
  assert.equal((await subs(u.id)).length, 1);
  assert.equal(await events(body.order.id, 'payment_captured'), 1);
  assert.equal((await row('SELECT status FROM payment_orders WHERE id = $1', [body.order.id])).status, 'PAID');
});

test('stacking: buying again while Premium is active extends it from the current end date', { skip }, async () => {
  const u = await makeUser('stack'); const plan = await makePlan('STACK', { days: 30 });
  for (let i = 0; i < 2; i += 1) {
    const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
    const payId = gw.sim.pay(po, { outcome: 'captured' });
    assert.equal((await j(await verify(u, body.order.id, payId, po))).state, 'paid');
  }
  const [first, second] = await subs(u.id);
  assert.equal(new Date(second.current_period_start).getTime(), new Date(first.current_period_end).getTime());
  const me = await j(await api(u, 'GET', '/subscriptions/me'));
  assert.equal(new Date(me.endsAt).getTime(), new Date(second.current_period_end).getTime());
});

// ───────────────────────── tampering ─────────────────────────

test('a forged or mismatched checkout signature unlocks nothing', { skip }, async () => {
  const u = await makeUser('forge'); const plan = await makePlan('FORGE');
  const a = await checkout(u, plan); const po = a.body.checkout.providerOrderId;
  const payId = gw.sim.pay(po, { outcome: 'captured' });
  for (const signature of ['0'.repeat(64), 'f'.repeat(64), gw.sim.signCheckout('order_other', payId), gw.sim.signCheckout(po, 'pay_other')]) {
    const res = await api(u, 'POST', `/payments/orders/${a.body.order.id}/verify`, { body: { providerPaymentId: payId, signature } });
    assert.equal(res.status, 400); assert.equal((await j(res)).error.code, 'INVALID_PAYMENT_SIGNATURE');
  }
  for (const body of [{}, { providerPaymentId: payId }, { providerPaymentId: payId, signature: 'short' }, { providerPaymentId: "x'; --", signature: '0'.repeat(64) }]) {
    assert.equal((await api(u, 'POST', `/payments/orders/${a.body.order.id}/verify`, { body })).status, 422);
  }
  assert.deepEqual(await subs(u.id), []);
  assert.ok(await events(a.body.order.id, 'signature_invalid') >= 4);
  // The genuine proof still works afterwards.
  assert.equal((await j(await verify(u, a.body.order.id, payId, po))).state, 'paid');
});

test('a student cannot use another student\'s paid order or signature to unlock Premium', { skip }, async () => {
  const victim = await makeUser('victim'); const thief = await makeUser('thief'); const plan = await makePlan('THIEF');
  const v = await checkout(victim, plan); const vpo = v.body.checkout.providerOrderId;
  const vPay = gw.sim.pay(vpo, { outcome: 'captured' });
  const t = await checkout(thief, plan);
  // The thief replays the victim's genuine payment id and signature against the thief's own order.
  const stolen = await api(thief, 'POST', `/payments/orders/${t.body.order.id}/verify`, { body: { providerPaymentId: vPay, signature: gw.sim.signCheckout(vpo, vPay) } });
  assert.equal(stolen.status, 400);
  assert.deepEqual(await subs(thief.id), []);
  // And cannot touch the victim's order at all.
  assert.equal((await api(thief, 'POST', `/payments/orders/${v.body.order.id}/verify`, { body: { providerPaymentId: vPay, signature: gw.sim.signCheckout(vpo, vPay) } })).status, 404);
});

test('a payment with the wrong amount, currency or order is never fulfilled and is queued for review', { skip }, async () => {
  const plan = await makePlan('WRONG', { amount: 50000 });
  for (const [label, opts] of [['amount', { amount: 100 }], ['currency', { currency: 'USD' }]]) {
    const u = await makeUser(`wrong${label}`);
    const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
    const payId = gw.sim.pay(po, { outcome: 'captured', ...opts });
    const status = await j(await verify(u, body.order.id, payId, po));
    assert.equal(status.state, 'needs_review', label); assert.equal(status.premium.active, false, label);
    assert.deepEqual(await subs(u.id), []);
    assert.equal((await row('SELECT reconciliation_reason FROM payment_orders WHERE id = $1', [body.order.id])).reconciliation_reason, label === 'amount' ? 'AMOUNT_MISMATCH' : 'CURRENCY_MISMATCH');
    assert.equal(await events(body.order.id, 'payment_mismatch'), 1);
  }
  // A payment that belongs to a different provider order is not linked to ours at all.
  const u = await makeUser('wrongorder'); const other = await makeUser('wrongorder2');
  const a = await checkout(u, plan); const b = await checkout(other, plan);
  const foreign = gw.sim.pay(b.body.checkout.providerOrderId, { outcome: 'captured' });
  const { applyProviderPayment } = await import('../src/services/payments/fulfilment.service.mjs');
  assert.equal((await applyProviderPayment(a.body.order.id, { providerPaymentId: foreign }, 'webhook')).outcome, 'mismatch');
  assert.deepEqual(await subs(u.id), []);
  assert.equal((await pool.query('SELECT 1 FROM payment_transactions WHERE payment_order_id = $1', [a.body.order.id])).rowCount, 0);
});

// ───────────────────────── webhooks ─────────────────────────

test('browser closed: the signed webhook alone unlocks Premium', { skip }, async () => {
  const u = await makeUser('closed'); const plan = await makePlan('CLOSED');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  const hook = await deliver('payment.captured', payId);
  assert.equal(hook.res.status, 200); assert.equal(hook.body.duplicate, false);
  assert.deepEqual(await svc.processWebhookEvents(), { processed: 1, ignored: 0, retried: 0, deadLettered: 0 });
  assert.equal((await j(await api(u, 'GET', '/subscriptions/me'))).active, true);
  assert.equal(await events(body.order.id, 'payment_captured'), 1);
});

test('webhook requires a valid signature over the raw body and stores nothing otherwise', { skip }, async () => {
  const u = await makeUser('badhook'); const plan = await makePlan('BADHOOK');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  const hook = gw.sim.webhook('payment.captured', payId, `evt_bad_${tag}`);
  const send = (raw, sig, path = 'fake') => fetch(`${base}/api/v1/webhooks/payments/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig, 'x-razorpay-event-id': `evt_bad_${tag}` }, body: raw });
  assert.equal((await send(hook.rawBody, '0'.repeat(64))).status, 401);
  assert.equal((await send(hook.rawBody, '')).status, 401);
  assert.equal((await send(Buffer.from(hook.rawBody.toString().replace('captured', 'authorized')), hook.signature)).status, 401, 'a body edited after signing');
  assert.equal((await send(Buffer.from(JSON.stringify(JSON.parse(hook.rawBody.toString()), null, 2)), hook.signature)).status, 401, 're-serialised JSON');
  assert.equal((await send(hook.rawBody, hook.signature, 'razorpay')).status, 404, 'only the configured provider is accepted');
  assert.equal((await send(Buffer.alloc(0), hook.signature)).status, 401);
  assert.equal((await pool.query(`SELECT 1 FROM payment_webhook_events WHERE provider_event_id = $1`, [`evt_bad_${tag}`])).rowCount, 0);
  assert.deepEqual(await subs(u.id), []);
  assert.equal((await send(hook.rawBody, hook.signature)).status, 200);
});

test('webhooks need no cookie or CSRF token, but browser routes still do', { skip }, async () => {
  const u = await makeUser('nocookie'); const plan = await makePlan('NOCOOKIE');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  assert.equal((await deliver('payment.captured', payId)).res.status, 200);
  assert.equal((await fetch(`${base}/api/v1/payments/checkout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
});

test('a duplicate webhook is acknowledged and changes nothing; several event types for one payment unlock once', { skip }, async () => {
  const u = await makeUser('dupe'); const plan = await makePlan('DUPE');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  const first = await deliver('payment.captured', payId, `evt_dupe_${tag}`);
  const second = await deliver('payment.captured', payId, `evt_dupe_${tag}`);
  assert.equal(first.body.duplicate, false); assert.equal(second.body.duplicate, true); assert.equal(second.res.status, 200);
  await deliver('order.paid', payId, `evt_dupe2_${tag}`); await deliver('payment.authorized', payId, `evt_dupe3_${tag}`);
  await svc.processWebhookEvents();
  assert.equal((await pool.query(`SELECT 1 FROM payment_webhook_events WHERE provider_event_id LIKE $1`, [`evt_dupe%_${tag}`])).rowCount, 3);
  assert.equal((await subs(u.id)).length, 1);
  assert.equal(await events(body.order.id, 'payment_captured'), 1);
});

test('out-of-order and stale webhooks cannot move a paid order backwards', { skip }, async () => {
  const u = await makeUser('ooo'); const plan = await makePlan('OOO');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const payId = gw.sim.pay(po, { outcome: 'captured' });
  await deliver('payment.captured', payId); await svc.processWebhookEvents();
  // A late "failed" and "authorized" notification for a payment the provider now reports as captured.
  await deliver('payment.failed', payId); await deliver('payment.authorized', payId); await svc.processWebhookEvents();
  assert.equal((await row('SELECT status FROM payment_orders WHERE id = $1', [body.order.id])).status, 'PAID');
  assert.equal((await row('SELECT status FROM payment_transactions WHERE provider_payment_id = $1', [payId])).status, 'CAPTURED');
  assert.equal((await j(await api(u, 'GET', '/subscriptions/me'))).active, true);
  // And the opposite order: authorized arrives first, captured later.
  const u2 = await makeUser('ooo2');
  const b = await checkout(u2, plan);
  const p2 = gw.sim.pay(b.body.checkout.providerOrderId, { outcome: 'authorized' });
  await deliver('payment.authorized', p2); gw.sim.failNext('capturePayment', 1); await svc.processWebhookEvents();
  assert.equal((await j(await api(u2, 'GET', `/payments/orders/${b.body.order.id}`))).state, 'processing');
  gw.sim.settle(p2, 'captured'); await deliver('payment.captured', p2); await svc.processWebhookEvents();
  assert.equal((await j(await api(u2, 'GET', `/payments/orders/${b.body.order.id}`))).state, 'paid');
});

test('a webhook that arrives after the status poll already unlocked Premium does nothing extra', { skip }, async () => {
  const u = await makeUser('late'); const plan = await makePlan('LATE');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  assert.equal((await j(await api(u, 'GET', `/payments/orders/${body.order.id}/status`))).state, 'paid');
  await deliver('payment.captured', payId); await svc.processWebhookEvents();
  assert.equal((await subs(u.id)).length, 1);
});

test('webhook processing retries with backoff when the provider is down, then completes', { skip }, async () => {
  const u = await makeUser('retry'); const plan = await makePlan('RETRY');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  const { hook } = await deliver('payment.captured', payId, `evt_retry_${tag}`);
  gw.sim.failNext('fetchPayment', 1);
  assert.deepEqual(await svc.processWebhookEvents(), { processed: 0, ignored: 0, retried: 1, deadLettered: 0 });
  const stored = await row('SELECT * FROM payment_webhook_events WHERE provider_event_id = $1', [hook.eventId]);
  assert.equal(stored.processing_status, 'RETRY'); assert.equal(stored.attempt_count, 1); assert.equal(stored.last_error_code, 'PROVIDER_UNAVAILABLE'); assert.ok(new Date(stored.next_retry_at) > new Date());
  assert.deepEqual(await subs(u.id), []);
  assert.equal((await svc.processWebhookEvents()).processed, 0, 'not due yet');
  await pool.query(`UPDATE payment_webhook_events SET next_retry_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [stored.id]);
  assert.equal((await svc.processWebhookEvents()).processed, 1);
  assert.equal((await subs(u.id)).length, 1);
});

test('an event that keeps failing is dead-lettered, and reconciliation still repairs the order', { skip }, async () => {
  const u = await makeUser('dead'); const plan = await makePlan('DEAD');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  const { hook } = await deliver('payment.captured', payId, `evt_dead_${tag}`);
  await pool.query(`UPDATE payment_webhook_events SET attempt_count = 7 WHERE provider_event_id = $1`, [hook.eventId]);
  gw.sim.failNext('fetchPayment', 1);
  assert.equal((await svc.processWebhookEvents()).deadLettered, 1);
  assert.equal((await row('SELECT processing_status FROM payment_webhook_events WHERE provider_event_id = $1', [hook.eventId])).processing_status, 'DEAD_LETTER');
  await age(body.order.id, 10);
  await svc.reconcileOrders({ minAgeSeconds: 0 });
  assert.equal((await row('SELECT status FROM payment_orders WHERE id = $1', [body.order.id])).status, 'PAID');
});

test('an event whose worker crashed mid-processing is picked up again', { skip }, async () => {
  const u = await makeUser('crash'); const plan = await makePlan('CRASH');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  const { hook } = await deliver('payment.captured', payId, `evt_crash_${tag}`);
  await pool.query(`UPDATE payment_webhook_events SET processing_status = 'PROCESSING', claimed_at = NOW() - INTERVAL '10 minutes', attempt_count = 1 WHERE provider_event_id = $1`, [hook.eventId]);
  assert.equal((await svc.processWebhookEvents()).processed, 1);
  assert.equal((await subs(u.id)).length, 1);
});

test('webhooks for unknown orders or unrelated events are kept but ignored', { skip }, async () => {
  const u = await makeUser('unk'); const plan = await makePlan('UNK');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  await pool.query(`UPDATE payment_orders SET provider_order_id = 'order_renamed_${tag}' WHERE id = $1`, [body.order.id]);
  await deliver('payment.captured', payId);
  const raw = Buffer.from(JSON.stringify({ event: 'refund.processed', payload: {} }));
  const { signWebhook } = await import('../src/services/payments/providers/signatures.mjs');
  const refundRes = await fetch(`${base}/api/v1/webhooks/payments/fake`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': signWebhook(gw.sim.WEBHOOK_SECRET, raw), 'x-razorpay-event-id': `evt_refund_${tag}` }, body: raw });
  assert.equal(refundRes.status, 200, 'unrelated events are still acknowledged');
  const out = await svc.processWebhookEvents();
  assert.equal(out.ignored, 2, JSON.stringify(out)); assert.deepEqual(await subs(u.id), []);
});

// ───────────────────────── slow network, closed tabs, retries ─────────────────────────

test('provider slow during verify: the student sees "processing", then Premium appears on the next check', { skip }, async () => {
  const u = await makeUser('slow'); const plan = await makePlan('SLOW');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const payId = gw.sim.pay(po, { outcome: 'captured' });
  gw.sim.failNext('fetchPayment', 1);
  const res = await verify(u, body.order.id, payId, po);
  assert.equal(res.status, 200, 'a slow provider is not an error for the student');
  const first = await j(res);
  assert.equal(first.state, 'awaiting_payment'); assert.equal(first.checkedFresh, false); assert.equal(first.premium.active, false);
  assert.equal(first.order.status, 'PENDING');
  const next = await j(await api(u, 'GET', `/payments/orders/${body.order.id}/status`));
  assert.equal(next.state, 'paid'); assert.equal(next.premium.active, true);
});

test('status polling asks the provider at most once per throttle window', { skip }, async () => {
  const u = await makeUser('throttle'); const plan = await makePlan('THROTTLE');
  const { body } = await checkout(u, plan);
  gw.sim.reset();
  await Promise.all(Array.from({ length: 8 }, () => api(u, 'GET', `/payments/orders/${body.order.id}/status`)));
  assert.equal(gw.sim.calls('fetchOrderPayments'), 1);
});

test('status polling unlocks Premium even when no webhook ever arrives', { skip }, async () => {
  const u = await makeUser('nohook'); const plan = await makePlan('NOHOOK');
  const { body } = await checkout(u, plan);
  const before = await j(await api(u, 'GET', `/payments/orders/${body.order.id}/status`));
  assert.equal(before.state, 'awaiting_payment'); assert.ok(before.checkout?.providerOrderId, 'the open order can be resumed');
  gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  await pool.query('UPDATE payment_orders SET last_checked_at = NULL WHERE id = $1', [body.order.id]);
  const after = await j(await api(u, 'GET', `/payments/orders/${body.order.id}/status`));
  assert.equal(after.state, 'paid'); assert.equal(after.checkout, null);
});

test('provider unreachable while polling: the state stays pending and nothing is lost', { skip }, async () => {
  const u = await makeUser('pollout'); const plan = await makePlan('POLLOUT');
  const { body } = await checkout(u, plan);
  gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  gw.sim.failNext('fetchOrderPayments', 1);
  const res = await api(u, 'GET', `/payments/orders/${body.order.id}/status`);
  assert.equal(res.status, 200);
  const s = await j(res);
  assert.equal(s.checkedFresh, false); assert.equal(s.order.status, 'PENDING'); assert.equal(s.premium.active, false);
  await pool.query('UPDATE payment_orders SET last_checked_at = NULL WHERE id = $1', [body.order.id]);
  assert.equal((await j(await api(u, 'GET', `/payments/orders/${body.order.id}/status`))).state, 'paid');
});

test('closing the checkout window or pressing back leaves a resumable order, not a failure', { skip }, async () => {
  const u = await makeUser('back'); const plan = await makePlan('BACK');
  const a = await checkout(u, plan);
  // The student closed the modal: no payment exists. Coming back reuses the same order and the same provider order.
  const again = await checkout(u, plan);
  assert.equal(again.body.order.id, a.body.order.id); assert.equal(again.body.checkout.providerOrderId, a.body.checkout.providerOrderId);
  const s = await j(await api(u, 'GET', `/payments/orders/${a.body.order.id}/status`));
  assert.equal(s.state, 'awaiting_payment'); assert.equal(s.order.status, 'PENDING');
});

test('a failed attempt keeps the order open for another try; a later success unlocks it', { skip }, async () => {
  const u = await makeUser('fail'); const plan = await makePlan('FAIL');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const bad = gw.sim.pay(po, { outcome: 'failed' });
  const s1 = await j(await verify(u, body.order.id, bad, po));
  assert.equal(s1.state, 'attempt_failed'); assert.equal(s1.lastAttempt.status, 'FAILED'); assert.ok(s1.checkout, 'the student can try again on the same order');
  assert.equal(s1.premium.active, false); assert.equal(s1.order.status, 'PENDING');
  assert.equal(await events(body.order.id, 'payment_failed'), 1);
  const retry = await checkout(u, plan);
  assert.equal(retry.body.order.id, body.order.id);
  const good = gw.sim.pay(po, { outcome: 'captured' });
  assert.equal((await j(await verify(u, body.order.id, good, po))).state, 'paid');
  assert.equal((await pool.query('SELECT 1 FROM payment_transactions WHERE payment_order_id = $1', [body.order.id])).rowCount, 2);
});

test('a pending payment unlocks nothing and is reported as processing', { skip }, async () => {
  const u = await makeUser('pending'); const plan = await makePlan('PENDING');
  const { body } = await checkout(u, plan);
  const payId = gw.sim.pay(body.checkout.providerOrderId, { outcome: 'pending' });
  await deliver('payment.authorized', payId); await svc.processWebhookEvents();
  const s = await j(await api(u, 'GET', `/payments/orders/${body.order.id}/status`));
  assert.equal(s.state, 'processing'); assert.equal(s.premium.active, false); assert.deepEqual(await subs(u.id), []);
});

test('an authorised payment is captured by the server before anything unlocks', { skip }, async () => {
  const u = await makeUser('auth'); const plan = await makePlan('AUTH');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const payId = gw.sim.pay(po, { outcome: 'authorized' });
  assert.equal((await j(await verify(u, body.order.id, payId, po))).state, 'paid');
  assert.equal(gw.sim.calls('capturePayment'), 1);
  const u2 = await makeUser('auth2'); const b = await checkout(u2, plan);
  const p2 = gw.sim.pay(b.body.checkout.providerOrderId, { outcome: 'authorized' });
  gw.sim.failNext('capturePayment', 1);
  const stuck = await j(await verify(u2, b.body.order.id, p2, b.body.checkout.providerOrderId));
  assert.equal(stuck.state, 'processing'); assert.equal(stuck.premium.active, false);
  await pool.query('UPDATE payment_orders SET last_checked_at = NULL WHERE id = $1', [b.body.order.id]);
  assert.equal((await j(await api(u2, 'GET', `/payments/orders/${b.body.order.id}/status`))).state, 'paid');
});

// ───────────────────────── reconciliation and expiry ─────────────────────────

test('reconciliation repairs a paid order that no webhook or poll ever reported', { skip }, async () => {
  const u = await makeUser('recon'); const plan = await makePlan('RECON');
  const { body } = await checkout(u, plan);
  gw.sim.pay(body.checkout.providerOrderId, { outcome: 'captured' });
  assert.equal((await svc.reconcileOrders({ minAgeSeconds: 120 })).checked >= 0, true);
  assert.deepEqual(await subs(u.id), [], 'too young to be checked yet');
  await age(body.order.id, 10);
  await svc.reconcileOrders({ minAgeSeconds: 120 });
  assert.equal((await subs(u.id)).length, 1);
  assert.equal((await row('SELECT status FROM payment_orders WHERE id = $1', [body.order.id])).status, 'PAID');
  assert.equal(await events(body.order.id, 'payment_captured'), 1);
});

test('abandoned orders expire, orders with only failed attempts become failed, and in-flight payments are left alone', { skip }, async () => {
  const plan = await makePlan('EXPIRE');
  const make = async (label) => { const u = await makeUser(label); const o = await checkout(u, plan); await pool.query(`UPDATE payment_orders SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [o.body.order.id]); await age(o.body.order.id, 30); await pool.query(`UPDATE payment_orders SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [o.body.order.id]); return { u, o }; };
  const idle = await make('idle'); const failed = await make('failedonly'); const inflight = await make('inflight');
  gw.sim.pay(failed.o.body.checkout.providerOrderId, { outcome: 'failed' });
  gw.sim.pay(inflight.o.body.checkout.providerOrderId, { outcome: 'authorized' }); gw.sim.failNext('capturePayment', 5);
  await svc.reconcileOrders({ minAgeSeconds: 0 });
  const st = async (x) => (await row('SELECT status FROM payment_orders WHERE id = $1', [x.o.body.order.id])).status;
  assert.equal(await st(idle), 'EXPIRED'); assert.equal(await st(failed), 'FAILED'); assert.equal(await st(inflight), 'PENDING');
  // Expired orders cannot be reused: the next checkout makes a fresh one.
  const fresh = await checkout(idle.u, plan);
  assert.notEqual(fresh.body.order.id, idle.o.body.order.id); assert.equal(fresh.body.order.status, 'PENDING');
});

test('an order that never reached the provider is closed by reconciliation', { skip }, async () => {
  const u = await makeUser('neverreached'); const plan = await makePlan('NEVER');
  gw.sim.failNext('createOrder', 1);
  await checkout(u, plan);
  const o = await row('SELECT id FROM payment_orders WHERE user_id = $1', [u.id]);
  await age(o.id, 30);
  await svc.reconcileOrders({ minAgeSeconds: 0 });
  assert.equal((await row('SELECT status FROM payment_orders WHERE id = $1', [o.id])).status, 'EXPIRED');
});

test('money captured for an order we had cancelled is never granted silently; it is queued for a person', { skip }, async () => {
  const u = await makeUser('lateprem'); const plan = await makePlan('LATEPREM');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  const cancelled = await j(await api(u, 'POST', `/payments/orders/${body.order.id}/cancel`));
  assert.equal(cancelled.state, 'cancelled');
  const payId = gw.sim.pay(po, { outcome: 'captured' });
  const s = await j(await verify(u, body.order.id, payId, po));
  assert.equal(s.state, 'needs_review'); assert.equal(s.premium.active, false);
  assert.equal(await events(body.order.id, 'late_capture'), 1);
  assert.equal((await row('SELECT reconciliation_reason FROM payment_orders WHERE id = $1', [body.order.id])).reconciliation_reason, 'LATE_CAPTURE');
  assert.deepEqual(await subs(u.id), []);
});

// ───────────────────────── cancel, ownership, history ─────────────────────────

test('cancel works for unpaid orders only, and checks the provider first', { skip }, async () => {
  const u = await makeUser('cancel'); const plan = await makePlan('CANCEL');
  const a = await checkout(u, plan);
  assert.equal((await j(await api(u, 'POST', `/payments/orders/${a.body.order.id}/cancel`))).state, 'cancelled');
  assert.equal((await j(await api(u, 'POST', `/payments/orders/${a.body.order.id}/cancel`))).state, 'cancelled', 'cancelling twice is harmless');
  const b = await checkout(u, plan); assert.notEqual(b.body.order.id, a.body.order.id);
  // Paid while the student was deciding: cancel must notice and refuse.
  gw.sim.pay(b.body.checkout.providerOrderId, { outcome: 'captured' });
  const res = await api(u, 'POST', `/payments/orders/${b.body.order.id}/cancel`);
  assert.equal(res.status, 409); assert.equal((await j(res)).error.code, 'ORDER_ALREADY_PAID');
  assert.equal((await subs(u.id)).length, 1, 'the check inside cancel completed the payment');
  // A payment still settling blocks cancel.
  const c = await checkout(u, plan);
  gw.sim.pay(c.body.checkout.providerOrderId, { outcome: 'authorized' }); gw.sim.failNext('capturePayment', 3);
  assert.equal((await api(u, 'POST', `/payments/orders/${c.body.order.id}/cancel`)).status, 409);
  // Provider unreachable: refuse rather than guess.
  const d = await makeUser('cancel2'); const e = await checkout(d, plan);
  gw.sim.failNext('fetchOrderPayments', 1);
  assert.equal((await api(d, 'POST', `/payments/orders/${e.body.order.id}/cancel`)).status, 503);
  assert.equal((await row('SELECT status FROM payment_orders WHERE id = $1', [e.body.order.id])).status, 'PENDING');
});

test('students can only see and act on their own orders', { skip }, async () => {
  const a = await makeUser('own-a'); const b = await makeUser('own-b'); const plan = await makePlan('OWN');
  const mine = await checkout(a, plan);
  for (const [method, path] of [['GET', ''], ['GET', '/status'], ['POST', '/cancel'], ['POST', '/verify']]) {
    const res = await api(b, method, `/payments/orders/${mine.body.order.id}${path}`, { body: method === 'POST' ? { providerPaymentId: 'pay_x1234567', signature: '0'.repeat(64) } : undefined });
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  assert.equal((await api(b, 'GET', '/payments/orders/not-a-uuid')).status, 404);
  assert.equal((await j(await api(b, 'GET', '/payments/history'))).total, 0);
  const history = await j(await api(a, 'GET', '/payments/history'));
  assert.equal(history.total, 1); assert.equal(history.orders[0].id, mine.body.order.id); assert.equal(history.orders[0].state, 'awaiting_payment');
  assert.equal((await api(a, 'GET', '/payments/history?limit=9999&page=-3')).status, 200);
});

test('history is paginated newest first', { skip }, async () => {
  const u = await makeUser('hist'); const plan = await makePlan('HIST');
  for (let i = 0; i < 3; i += 1) { const o = await checkout(u, plan); await pool.query(`UPDATE payment_orders SET status = 'CANCELLED' WHERE id = $1`, [o.body.order.id]); }
  const p1 = await j(await api(u, 'GET', '/payments/history?limit=2')); const p2 = await j(await api(u, 'GET', '/payments/history?limit=2&page=2'));
  assert.equal(p1.total, 3); assert.equal(p1.orders.length, 2); assert.equal(p2.orders.length, 1);
  assert.ok(new Date(p1.orders[0].createdAt) >= new Date(p1.orders[1].createdAt));
});

// ───────────────────────── entitlements and database guarantees ─────────────────────────

test('access ends by date, the stored status is tidied, and the middleware enforces it', { skip }, async () => {
  const u = await makeUser('expiry'); const plan = await makePlan('EXPIRY');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  assert.equal(await svc.hasAccess(u.id, 'PREMIUM_MOCK_TESTS'), false);
  await verify(u, body.order.id, gw.sim.pay(po, { outcome: 'captured' }), po);
  assert.equal(await svc.hasAccess(u.id, 'PREMIUM_MOCK_TESTS'), true);
  assert.equal(await svc.hasAccess(u.id, 'SOMETHING_ELSE'), false);
  const run = (user) => new Promise((resolve) => svc.requireEntitlement('PREMIUM_MOCK_TESTS')({ user }, {}, (err) => resolve(err?.code ?? 'next')));
  assert.equal(await run({ id: u.id }), 'next'); assert.equal(await run(undefined), 'UNAUTHENTICATED');
  assert.equal(await run({ id: (await makeUser('free')).id }), 'SUBSCRIPTION_REQUIRED');
  await pool.query(`UPDATE subscription_entitlements SET starts_at = NOW() - INTERVAL '40 days', ends_at = NOW() - INTERVAL '1 second' WHERE user_id = $1`, [u.id]);
  await pool.query(`UPDATE subscriptions SET current_period_start = NOW() - INTERVAL '40 days', current_period_end = NOW() - INTERVAL '1 second' WHERE user_id = $1`, [u.id]);
  assert.equal(await svc.hasAccess(u.id, 'PREMIUM_MOCK_TESTS'), false, 'expired by date, before any job runs');
  assert.equal((await j(await api(u, 'GET', '/subscriptions/me'))).active, false);
  await svc.reconcileOrders({ minAgeSeconds: 999999 });
  assert.equal((await row('SELECT status FROM subscriptions WHERE user_id = $1', [u.id])).status, 'EXPIRED');
});

test('the database itself refuses double fulfilment, bad money and history edits', { skip }, async () => {
  const u = await makeUser('dbrules'); const plan = await makePlan('DBRULES');
  const { body } = await checkout(u, plan); const po = body.checkout.providerOrderId;
  await verify(u, body.order.id, gw.sim.pay(po, { outcome: 'captured' }), po);
  const sub = (await subs(u.id))[0];
  await assert.rejects(pool.query(`INSERT INTO subscriptions(user_id, plan_id, payment_order_id, status, current_period_start, current_period_end) VALUES ($1,$2,$3,'ACTIVE',NOW(),NOW() + INTERVAL '1 day')`, [u.id, plan.id, body.order.id]), /unique|duplicate/i);
  await assert.rejects(pool.query('UPDATE payment_orders SET final_amount_minor = 1 WHERE id = $1', [body.order.id]), /payment_orders_amount_consistent/);
  await assert.rejects(pool.query('UPDATE payment_orders SET amount_minor = -5, final_amount_minor = -5 WHERE id = $1', [body.order.id]), /check/i);
  await assert.rejects(pool.query(`UPDATE payment_orders SET status = 'PAID', fulfilled_at = NULL WHERE id = $1`, [(await checkout(await makeUser('dbrules2'), plan)).body.order.id]), /payment_orders_paid_has_fulfilled/);
  await assert.rejects(pool.query(`INSERT INTO payment_orders(user_id, plan_id, provider, amount_minor, final_amount_minor, currency, status, idempotency_key, request_hash, plan_snapshot, expires_at) VALUES ($1,$2,'fake',1,1,'USD','CREATED','k','h','{}',NOW())`, [u.id, plan.id]), /check/i);
  await assert.rejects(pool.query('UPDATE payment_events SET event_type = $1 WHERE payment_order_id = $2', ['edited', body.order.id]), /append-only/);
  await assert.rejects(pool.query('DELETE FROM payment_events WHERE payment_order_id = $1', [body.order.id]), /append-only/);
  assert.ok(sub);
});

test('payment API inputs are safe against injection strings', { skip }, async () => {
  const u = await makeUser('inject'); const plan = await makePlan('INJECT');
  const evil = ["' OR '1'='1", "1; DROP TABLE payment_orders;--", '../../etc/passwd', '%00', '${7*7}'];
  for (const s of evil) {
    assert.ok([404, 422].includes((await api(u, 'GET', `/payments/orders/${encodeURIComponent(s)}/status`)).status));
    assert.ok([404, 422].includes((await api(u, 'POST', `/payments/orders/${encodeURIComponent(s)}/verify`, { body: { providerPaymentId: s, signature: s } })).status));
    assert.equal((await api(u, 'GET', `/payments/history?page=${encodeURIComponent(s)}&limit=${encodeURIComponent(s)}`)).status, 200);
    assert.equal((await api(u, 'POST', '/payments/checkout', { body: { planCode: s }, key: uid() })).status, 422);
  }
  assert.equal((await pool.query('SELECT 1 FROM payment_orders LIMIT 1')).rowCount >= 0, true, 'tables still exist');
  assert.ok(plan);
});

// ───────────────────────── development simulator ─────────────────────────

test('the development simulator drives both the browser path and the webhook-only path', { skip }, async () => {
  const u = await makeUser('sim'); const plan = await makePlan('SIM');
  const a = await checkout(u, plan);
  const sim = await j(await api(u, 'POST', '/payments/dev/simulate', { body: { orderId: a.body.order.id, outcome: 'captured' } }));
  assert.ok(sim.providerPaymentId && sim.signature);
  const status = await j(await api(u, 'POST', `/payments/orders/${a.body.order.id}/verify`, { body: { providerPaymentId: sim.providerPaymentId, signature: sim.signature } }));
  assert.equal(status.state, 'paid');
  await pool.query(`UPDATE payment_orders SET status = 'CANCELLED' WHERE id = $1 AND status <> 'PAID'`, [a.body.order.id]);
  const other = await makeUser('sim2'); const b = await checkout(other, plan);
  assert.equal((await j(await api(other, 'POST', '/payments/dev/simulate', { body: { orderId: b.body.order.id, outcome: 'captured', webhookOnly: true } }))).delivered, 'webhook');
  assert.equal((await j(await api(other, 'GET', `/payments/orders/${b.body.order.id}`))).state, 'paid');
  assert.equal((await api(other, 'POST', '/payments/dev/simulate', { body: { orderId: a.body.order.id, outcome: 'captured' } })).status, 404, "another student's order");
  assert.equal((await api(u, 'POST', '/payments/dev/simulate', { body: { orderId: a.body.order.id, outcome: 'bogus' } })).status, 422);
});
