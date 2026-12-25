import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { getPracticeOverview } from '../services/practice.service.mjs';
import { addBookmark, listBookmarks, removeBookmark } from '../services/bookmark.service.mjs';
import { getSession, listHistory, saveAnswer, startSession, submitSession } from '../services/practice-session.service.mjs';

export const practiceRouter = Router();
practiceRouter.use(optionalSession, requireSession, createRateLimiter({ max: 120, windowMs: 60_000, keyPrefix: 'practice' }));

practiceRouter.get('/overview', async (_req, res) => res.json(await getPracticeOverview()));

practiceRouter.post('/sessions', async (req, res, next) => {
  try { res.status(201).json(await startSession(req.user.id, req.body ?? {})); } catch (error) { next(error); }
});
practiceRouter.get('/history', async (req, res, next) => {
  try { res.json(await listHistory(req.user.id, req.query)); } catch (error) { next(error); }
});
practiceRouter.get('/sessions/:sessionId', async (req, res, next) => {
  try { res.json(await getSession(req.user.id, req.params.sessionId)); } catch (error) { next(error); }
});
practiceRouter.post('/sessions/:sessionId/answers', async (req, res, next) => {
  try { res.json(await saveAnswer(req.user.id, req.params.sessionId, req.body ?? {})); } catch (error) { next(error); }
});
practiceRouter.post('/sessions/:sessionId/submit', async (req, res, next) => {
  try { res.json(await submitSession(req.user.id, req.params.sessionId)); } catch (error) { next(error); }
});

practiceRouter.get('/bookmarks', async (req, res, next) => {
  try { res.json(await listBookmarks(req.user.id, req.query)); } catch (error) { next(error); }
});
practiceRouter.post('/bookmarks', async (req, res, next) => {
  try { res.status(201).json(await addBookmark(req.user.id, req.body?.questionId)); } catch (error) { next(error); }
});
practiceRouter.delete('/bookmarks/:questionId', async (req, res, next) => {
  try { res.json(await removeBookmark(req.user.id, req.params.questionId)); } catch (error) { next(error); }
});
