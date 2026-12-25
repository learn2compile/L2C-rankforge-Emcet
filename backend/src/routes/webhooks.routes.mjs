import express, { Router } from 'express';
import { processWebhookEvents, receiveWebhook } from '../services/payments/webhook.service.mjs';
import { logger } from '../utils/logger.mjs';

// Mounted BEFORE the JSON parser, the cookie parser and the CSRF check. Webhooks have no browser session:
// they are trusted only if the signature over the raw bytes verifies.
export const webhooksRouter = Router();

webhooksRouter.post('/:provider', express.raw({ type: '*/*', limit: '256kb' }), async (req, res, next) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const result = await receiveWebhook(req.params.provider, rawBody, req.get('x-razorpay-signature'), req.get('x-razorpay-event-id'));
    res.status(200).json({ received: true, duplicate: result.duplicate });
    if (!result.duplicate && process.env.NODE_ENV !== 'test') setImmediate(() => processWebhookEvents().catch((error) => logger.error('webhook_worker_failed', { message: error.message })));
  } catch (error) { next(error); }
});
