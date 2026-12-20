import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { getPracticeOverview } from '../services/practice.service.mjs';

export const practiceRouter = Router();
practiceRouter.use(optionalSession, requireSession, createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'practice' }));

practiceRouter.get('/overview', async (_req, res) => res.json(await getPracticeOverview()));
