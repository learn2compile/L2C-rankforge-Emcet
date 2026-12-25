import { randomUUID } from 'node:crypto';
import { config } from '../config.mjs';
import { safeEqual } from '../utils/security.mjs';
import { logger } from '../utils/logger.mjs';

export function requestContext(req, res, next) {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (config.isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    if (process.env.NODE_ENV === 'test' || req.path.startsWith('/health/live')) return;
    // The query string is never logged because it can carry one-time tokens.
    logger.info('http_request', { requestId: req.requestId, method: req.method, path: (req.baseUrl + req.path).slice(0, 200), status: res.statusCode, durationMs: Math.round(Number(process.hrtime.bigint() - started) / 1e6), userId: req.user?.id });
  });
  next();
}

export function corsPolicy(req, res, next) {
  const origin = req.headers.origin;
  if (origin && !config.allowedOrigins.includes(origin)) return res.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This origin is not allowed.', requestId: req.requestId } });
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token,X-Request-Id,Idempotency-Key');
    res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id,Retry-After');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}

export function originGuard(req, res, next) {
  const origin = req.headers.origin;
  if (origin && !config.allowedOrigins.includes(origin)) return res.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This origin is not allowed.', requestId: req.requestId } });
  next();
}

export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookie = req.cookies?.rf_csrf;
  const header = req.get('X-CSRF-Token');
  if (!cookie || !header || !safeEqual(cookie, header)) {
    return res.status(403).json({ error: { code: 'CSRF_VALIDATION_FAILED', message: 'Your security token expired. Refresh the page and try again.', requestId: req.requestId } });
  }
  next();
}

// Counts one hit atomically in PostgreSQL so every server instance shares the same counter.
async function hitDatabaseBucket(key, windowMs) {
  const { pool } = await import('../db/pool.mjs');
  const { rows } = await pool.query(
    `INSERT INTO rate_limit_buckets (bucket_key, hits, reset_at)
     VALUES ($1, 1, now() + ($2::int * interval '1 millisecond'))
     ON CONFLICT (bucket_key) DO UPDATE SET
       hits = CASE WHEN rate_limit_buckets.reset_at <= now() THEN 1 ELSE rate_limit_buckets.hits + 1 END,
       reset_at = CASE WHEN rate_limit_buckets.reset_at <= now() THEN now() + ($2::int * interval '1 millisecond') ELSE rate_limit_buckets.reset_at END
     RETURNING hits, (extract(epoch FROM reset_at) * 1000)::bigint AS reset_ms`,
    [key, windowMs]
  );
  return { count: rows[0].hits, resetAt: Number(rows[0].reset_ms) };
}

export async function cleanupRateLimitBuckets() {
  const { pool } = await import('../db/pool.mjs');
  const result = await pool.query('DELETE FROM rate_limit_buckets WHERE reset_at < now() - interval \'1 hour\'');
  return result.rowCount;
}

// keyBy lets signed-in routes limit per student instead of per IP, so a shared campus or hostel network is not locked out together.
// With RATE_LIMIT_STORE=database the count is shared between instances. If the database is briefly unreachable the limiter
// falls back to this instance's own memory counter (and logs it) rather than blocking every student.
export function createRateLimiter({ windowMs = 15 * 60_000, max = 20, keyPrefix = 'auth', keyBy = null } = {}) {
  const buckets = new Map();
  const memoryHit = (key, now) => {
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + windowMs };
    bucket.count += 1;
    buckets.set(key, bucket);
    if (buckets.size > 10_000) {
      for (const [bucketKey, value] of buckets) if (value.resetAt <= now) buckets.delete(bucketKey);
    }
    return bucket;
  };
  return async (req, res, next) => {
    try {
      const now = Date.now();
      const key = `${keyPrefix}:${(keyBy && keyBy(req)) || req.ip || req.socket.remoteAddress || 'unknown'}`;
      let bucket;
      if (config.rateLimitStore === 'database' && config.databaseUrl) {
        try {
          bucket = await hitDatabaseBucket(key, windowMs);
        } catch (error) {
          logger.warn('rate_limit_store_unavailable', { message: error.message });
          bucket = memoryHit(key, now);
        }
      } else {
        bucket = memoryHit(key, now);
      }
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
      res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
      if (bucket.count > max) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
        return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait and try again.', requestId: req.requestId } });
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) logger.error('request_failed', { requestId: req.requestId, method: req.method, path: req.path, message: error.message });
  const message = status >= 500 && !error.expose ? 'Something went wrong. Please try again.' : error.message;
  res.status(status).json({ error: { code: error.code || (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'), message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}), requestId: req.requestId } });
}
