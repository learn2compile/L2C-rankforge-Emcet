import { app } from './app.mjs';
import { config } from './config.mjs';
import { pool } from './db/pool.mjs';
import { logger } from './utils/logger.mjs';
import { cleanupExpired } from './services/session.service.mjs';
import { cleanupRateLimitBuckets } from './middleware/security.mjs';
import { sweepExpiredAttempts } from './services/mock-tests.service.mjs';
import { processWebhookEvents } from './services/payments/webhook.service.mjs';
import { reconcileOrders } from './services/payments/reconcile.service.mjs';

const server = app.listen(config.port, () => {
  console.log(JSON.stringify({ level: 'info', event: 'server_started', port: config.port, environment: config.nodeEnv }));
  if (!config.databaseUrl) console.warn('DATABASE_URL is not configured. Configure PostgreSQL and run npm run db:migrate.');
});

// Slow or stalled clients must not hold sockets open forever (slowloris-style).
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;

// Hourly housekeeping for expired sessions and one-time tokens. Failures are logged, never fatal.
const cleanupTimer = config.databaseUrl ? setInterval(() => Promise.all([cleanupExpired(), cleanupRateLimitBuckets(), sweepExpiredAttempts()]).then(([removed, rateLimitRows, mocksClosed]) => logger.info('cleanup_done', { ...removed, rateLimitRows, mocksClosed })).catch((error) => logger.warn('cleanup_failed', { message: error.message })), 60 * 60_000) : null;
cleanupTimer?.unref();

// Payment worker: processes stored webhooks and re-checks unresolved orders with the provider.
// Several servers can run it at once; claims use row locks. Overlapping runs on one server are skipped.
let paymentWorkerBusy = false;
const paymentWorkerTimer = config.databaseUrl && config.paymentProvider !== 'none' ? setInterval(async () => {
  if (paymentWorkerBusy) return;
  paymentWorkerBusy = true;
  try {
    const hooks = await processWebhookEvents();
    const orders = await reconcileOrders();
    if (hooks.processed || hooks.retried || hooks.deadLettered || orders.checked || orders.closed) logger.info('payment_worker_run', { ...hooks, ...orders });
  } catch (error) { logger.error('payment_worker_failed', { message: error.message }); } finally { paymentWorkerBusy = false; }
}, 30_000) : null;
paymentWorkerTimer?.unref();

async function shutdown(signal) {
  if (cleanupTimer) clearInterval(cleanupTimer);
  if (paymentWorkerTimer) clearInterval(paymentWorkerTimer);
  console.log(JSON.stringify({ level: 'info', event: 'shutdown', signal }));
  server.close(async () => {
    await pool.end().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
