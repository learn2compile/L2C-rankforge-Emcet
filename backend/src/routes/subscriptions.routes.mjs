import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { getPremiumSummary, listEntitlements } from '../services/payments/entitlement.service.mjs';
import { listActivePlans } from '../services/payments/plans.service.mjs';

export const subscriptionsRouter = Router();
subscriptionsRouter.use(optionalSession, requireSession, createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'subs', keyBy: (req) => req.user?.id }));

subscriptionsRouter.get('/plans', async (_req, res, next) => { try { res.json({ plans: await listActivePlans() }); } catch (error) { next(error); } });
subscriptionsRouter.get('/me', async (req, res, next) => { try { res.json(await getPremiumSummary(req.user.id)); } catch (error) { next(error); } });
subscriptionsRouter.get('/entitlements', async (req, res, next) => { try { res.json({ entitlements: await listEntitlements(req.user.id) }); } catch (error) { next(error); } });
