import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { completeBonusSession, completeMission, loadPlan, saveGoals, startMission } from '../services/study-plan.service.mjs';
import { validateGoals } from '../services/study-plan.logic.mjs';
import { requestError } from '../utils/http-error.mjs';

export const studyPlanRouter = Router();
studyPlanRouter.use(optionalSession, requireSession, createRateLimiter({ max: 240, windowMs: 60_000, keyPrefix: 'study-plan' }));

const missionId = (req) => {
  if (!/^\d{1,15}$/.test(req.params.id)) throw requestError(404, 'MISSION_NOT_FOUND', 'Mission not found.');
  return Number(req.params.id);
};

studyPlanRouter.get('/', async (req, res) => res.json({ plan: await loadPlan(req.user.id) }));

studyPlanRouter.put('/goals', async (req, res) => {
  const { value, fieldErrors } = validateGoals(req.body);
  if (Object.keys(fieldErrors).length) throw requestError(422, 'VALIDATION_FAILED', 'Check the highlighted fields and try again.', fieldErrors);
  res.json({ plan: await saveGoals(req.user.id, value) });
});

studyPlanRouter.post('/missions/:id/start', async (req, res) => res.json({ plan: await startMission(req.user.id, missionId(req)) }));
studyPlanRouter.post('/missions/:id/complete', async (req, res) => res.json({ plan: await completeMission(req.user.id, missionId(req)) }));
studyPlanRouter.post('/bonus', async (req, res) => res.status(201).json({ plan: await completeBonusSession(req.user.id) }));
