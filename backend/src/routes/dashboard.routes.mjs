import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { loadDashboard } from '../services/dashboard.service.mjs';

export const dashboardRouter = Router();
dashboardRouter.use(optionalSession, requireSession, createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'dashboard', keyBy: (req) => req.user?.id }));
dashboardRouter.get('/', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ dashboard: await loadDashboard(req.user.id) });
});
