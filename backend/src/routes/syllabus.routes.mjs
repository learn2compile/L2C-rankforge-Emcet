import { Router } from 'express';
import { createRateLimiter } from '../middleware/security.mjs';
import { optionalSession, requireSession } from '../middleware/session.mjs';
import { getSubject, getTopic, listSubjects, setTopicStatus } from '../services/syllabus.service.mjs';
import { requestError } from '../utils/http-error.mjs';

export const syllabusRouter = Router();
syllabusRouter.use(optionalSession, requireSession, createRateLimiter({ max: 240, windowMs: 60_000, keyPrefix: 'syllabus' }));

syllabusRouter.get('/subjects', async (req, res) => res.json(await listSubjects(req.user.id)));

syllabusRouter.get('/subjects/:code', async (req, res) => {
  if (!/^[a-z]{2,16}$/.test(req.params.code)) throw requestError(404, 'SUBJECT_NOT_FOUND', 'Subject not found.');
  res.json({ subject: await getSubject(req.user.id, req.params.code) });
});

syllabusRouter.get('/topics/:id', async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) throw requestError(404, 'TOPIC_NOT_FOUND', 'Topic not found.');
  res.json({ topic: await getTopic(req.user.id, Number(req.params.id)) });
});

syllabusRouter.put('/topics/:id/progress', async (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) throw requestError(404, 'TOPIC_NOT_FOUND', 'Topic not found.');
  res.json({ subject: await setTopicStatus(req.user.id, Number(req.params.id), req.body?.status) });
});
