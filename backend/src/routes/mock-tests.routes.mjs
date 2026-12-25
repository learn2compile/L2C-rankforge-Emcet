import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { getAttempt, getMockTest, listAttempts, listMockTests, recordWindowEvent, saveAnswer, startAttempt, submitAttempt } from '../services/mock-tests.service.mjs';

export const mockTestsRouter = Router();
mockTestsRouter.use(optionalSession, requireSession);
// Answers are saved often during a 3-hour paper, so the answer route gets a higher limit than the rest.
const general = createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'mock', keyBy: (req) => req.user?.id });
const answers = createRateLimiter({ max: 300, windowMs: 60_000, keyPrefix: 'mock-answer', keyBy: (req) => req.user?.id });
const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (error) { next(error); } };

mockTestsRouter.get('/', general, wrap(async (req, res) => res.json(await listMockTests(req.user.id))));
mockTestsRouter.get('/attempts', general, wrap(async (req, res) => res.json(await listAttempts(req.user.id, req.query))));
mockTestsRouter.get('/attempts/:attemptId', general, wrap(async (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(await getAttempt(req.user.id, req.params.attemptId)); }));
mockTestsRouter.put('/attempts/:attemptId/answers', answers, wrap(async (req, res) => res.json(await saveAnswer(req.user.id, req.params.attemptId, req.body ?? {}))));
mockTestsRouter.post('/attempts/:attemptId/events', answers, wrap(async (req, res) => res.json(await recordWindowEvent(req.user.id, req.params.attemptId, req.body?.kind))));
mockTestsRouter.post('/attempts/:attemptId/submit', general, wrap(async (req, res) => res.json(await submitAttempt(req.user.id, req.params.attemptId))));
mockTestsRouter.get('/:code', general, wrap(async (req, res) => res.json(await getMockTest(req.user.id, req.params.code))));
mockTestsRouter.post('/:code/attempts', general, wrap(async (req, res) => { const out = await startAttempt(req.user.id, req.params.code); res.status(out.resumed ? 200 : 201).json(out); }));
