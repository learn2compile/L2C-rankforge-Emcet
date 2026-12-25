import { Router } from 'express';
import { config } from '../config.mjs';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { createCheckout } from '../services/payments/checkout.service.mjs';
import { cancelOrder, getOrder, getOrderStatus, listPaymentHistory, verifyCheckoutReturn } from '../services/payments/status.service.mjs';
import { fakeGateway } from '../services/payments/providers/fake.adapter.mjs';
import { pool } from '../db/pool.mjs';
import { processWebhookEvents, receiveWebhook } from '../services/payments/webhook.service.mjs';
import { requestError } from '../utils/http-error.mjs';

export const paymentsRouter = Router();
paymentsRouter.use(optionalSession, requireSession);

const readLimit = createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'pay-read', keyBy: (req) => req.user?.id });
const writeLimit = createRateLimiter({ max: 20, windowMs: 60_000, keyPrefix: 'pay-write', keyBy: (req) => req.user?.id });
const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (error) { next(error); } };

paymentsRouter.post('/checkout', writeLimit, wrap(async (req, res) => {
  res.status(201).json(await createCheckout(req.user, req.body ?? {}, req.get('Idempotency-Key'), { requestId: req.requestId }));
}));
paymentsRouter.get('/history', readLimit, wrap(async (req, res) => res.json(await listPaymentHistory(req.user.id, req.query))));
paymentsRouter.get('/orders/:orderId', readLimit, wrap(async (req, res) => res.json(await getOrder(req.user.id, req.params.orderId))));
paymentsRouter.get('/orders/:orderId/status', readLimit, wrap(async (req, res) => res.json(await getOrderStatus(req.user.id, req.params.orderId, { requestId: req.requestId }))));
paymentsRouter.post('/orders/:orderId/verify', writeLimit, wrap(async (req, res) => res.json(await verifyCheckoutReturn(req.user.id, req.params.orderId, req.body ?? {}, { requestId: req.requestId }))));
paymentsRouter.post('/orders/:orderId/cancel', writeLimit, wrap(async (req, res) => res.json(await cancelOrder(req.user.id, req.params.orderId, { requestId: req.requestId }))));

// Development-only simulator for the built-in fake provider. It does not exist when a real provider is configured,
// and config.mjs refuses to start with the fake provider in production.
if (config.paymentProvider === 'fake' && !config.isProduction) {
  paymentsRouter.post('/dev/simulate', writeLimit, wrap(async (req, res) => {
    const { orderId, outcome, webhookOnly } = req.body ?? {};
    if (!['captured', 'authorized', 'failed', 'pending'].includes(outcome)) throw requestError(422, 'VALIDATION_FAILED', 'Unknown outcome.');
    await getOrder(req.user.id, String(orderId)); // 404 unless the order belongs to this student
    const providerOrderId = (await pool.query('SELECT provider_order_id FROM payment_orders WHERE id = $1 AND user_id = $2', [orderId, req.user.id])).rows[0]?.provider_order_id;
    if (!providerOrderId) throw requestError(409, 'ORDER_NOT_READY', 'This order has no provider order yet.');
    const providerPaymentId = fakeGateway.sim.pay(providerOrderId, { outcome });
    if (webhookOnly) {
      // Simulates "the student closed the browser": only the signed webhook reaches the server.
      const hook = fakeGateway.sim.webhook(outcome === 'captured' ? 'payment.captured' : outcome === 'failed' ? 'payment.failed' : 'payment.authorized', providerPaymentId);
      await receiveWebhook('fake', hook.rawBody, hook.signature, hook.eventId);
      await processWebhookEvents();
      return res.json({ simulated: true, delivered: 'webhook' });
    }
    res.json({ simulated: true, providerPaymentId, signature: fakeGateway.sim.signCheckout(providerOrderId, providerPaymentId) });
  }));
}
