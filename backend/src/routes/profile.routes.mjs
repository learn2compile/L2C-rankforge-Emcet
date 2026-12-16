import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { getProfile, saveExam } from '../services/profile.service.mjs';

export const profileRouter = Router();
profileRouter.use(optionalSession, requireSession, createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'profile' }));

profileRouter.get('/', async (req, res) => res.json({ profile: await getProfile(req.user.id) }));
profileRouter.put('/exam', async (req, res) => res.json({ profile: await saveExam(req.user.id, req.body?.exam) }));
