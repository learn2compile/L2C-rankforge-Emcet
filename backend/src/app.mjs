import express from 'express';
import { config } from './config.mjs';
import { pool } from './db/pool.mjs';
import { authRouter } from './routes/auth.routes.mjs';
import { studyPlanRouter } from './routes/study-plan.routes.mjs';
import { syllabusRouter } from './routes/syllabus.routes.mjs';
import { profileRouter } from './routes/profile.routes.mjs';
import { mockTestsRouter } from './routes/mock-tests.routes.mjs';
import { dashboardRouter } from './routes/dashboard.routes.mjs';
import { practiceRouter } from './routes/practice.routes.mjs';
import { paymentsRouter } from './routes/payments.routes.mjs';
import { subscriptionsRouter } from './routes/subscriptions.routes.mjs';
import { webhooksRouter } from './routes/webhooks.routes.mjs';
import { corsPolicy, csrfGuard, errorHandler, originGuard, requestContext } from './middleware/security.mjs';
import { parseCookies } from './middleware/session.mjs';
import { getMigrationStatus } from './db/migration-status.mjs';

export const app = express();
app.disable('x-powered-by');
if (config.isProduction) app.set('trust proxy', 1);
app.use(requestContext);
app.use(corsPolicy);
// Provider webhooks need the raw request bytes, so they are mounted before JSON parsing, cookies and CSRF.
app.use('/api/v1/webhooks/payments', webhooksRouter);
app.use(express.json({ limit: '16kb', strict: true }));
app.use(parseCookies);
app.use(originGuard);
app.use('/api/v1', csrfGuard);

app.get('/api/v1/health/live', (req, res) => res.json({ status: 'ok', service: 'rankforge-api', timestamp: new Date().toISOString() }));
app.get('/api/v1/health/ready', async (req, res, next) => {
  try {
    await pool.query('SELECT 1');
    const migrations = await getMigrationStatus();
    if (migrations.pending.length) {
      return res.status(503).json({ status: 'not_ready', database: 'connected', migrations, message: 'Run "npm run db:migrate" before starting the API.' });
    }
    res.json({ status: 'ready', database: 'connected', migrations: { total: migrations.total, applied: migrations.applied, pending: [] } });
  } catch (error) { next(Object.assign(error, { status: 503, code: 'DATABASE_UNAVAILABLE' })); }
});
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/study-plan', studyPlanRouter);
app.use('/api/v1/syllabus', syllabusRouter);
app.use('/api/v1/profile', profileRouter);
app.use('/api/v1/practice', practiceRouter);
app.use('/api/v1/dashboard', dashboardRouter);
app.use('/api/v1/mock-tests', mockTestsRouter);
app.use('/api/v1/payments', paymentsRouter);
app.use('/api/v1/subscriptions', subscriptionsRouter);
app.get('/api/v1/*splat', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.', requestId: req.requestId } }));
app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.', requestId: req.requestId } }));
app.use(errorHandler);
