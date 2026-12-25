import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const prefix = `rltest${Date.now().toString(36)}`;
let pool, config, createRateLimiter, cleanupRateLimitBuckets;

function run(limiter, ip = '9.9.9.9') {
  return new Promise((resolve, reject) => {
    const headers = {};
    const res = { setHeader: (k, v) => { headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { resolve({ code: this.code, body, headers }); } };
    limiter({ ip, socket: {}, requestId: 'r' }, res, () => resolve({ code: 200, headers })).catch(reject);
  });
}

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url;
  ({ config } = await import('../src/config.mjs'));
  ({ pool } = await import('../src/db/pool.mjs'));
  ({ createRateLimiter, cleanupRateLimitBuckets } = await import('../src/middleware/security.mjs'));
  config.rateLimitStore = 'database';
  config.databaseUrl = url;
});
after(async () => {
  if (skip) return;
  await pool.query('DELETE FROM rate_limit_buckets WHERE bucket_key LIKE $1', [`${prefix}%`]);
  config.rateLimitStore = 'memory';
  await pool.end();
});

test('the database counter is shared between two limiter instances', { skip }, async () => {
  const a = createRateLimiter({ max: 3, windowMs: 60_000, keyPrefix: prefix });
  const b = createRateLimiter({ max: 3, windowMs: 60_000, keyPrefix: prefix });
  assert.equal((await run(a)).code, 200);
  assert.equal((await run(b)).code, 200);
  assert.equal((await run(a)).code, 200);
  const blocked = await run(b);
  assert.equal(blocked.code, 429);
  assert.ok(Number(blocked.headers['Retry-After']) >= 1);
});

test('different keys are counted separately and concurrent hits are not lost', { skip }, async () => {
  const limiter = createRateLimiter({ max: 5, windowMs: 60_000, keyPrefix: `${prefix}c` });
  const results = await Promise.all(Array.from({ length: 8 }, () => run(limiter, '8.8.8.8')));
  assert.equal(results.filter((r) => r.code === 429).length, 3);
  assert.equal((await run(limiter, '7.7.7.7')).code, 200);
});

test('an expired bucket starts a new window and cleanup removes old rows', { skip }, async () => {
  const limiter = createRateLimiter({ max: 1, windowMs: 60_000, keyPrefix: `${prefix}e` });
  await run(limiter, '6.6.6.6');
  assert.equal((await run(limiter, '6.6.6.6')).code, 429);
  await pool.query(`UPDATE rate_limit_buckets SET reset_at = now() - interval '2 hours' WHERE bucket_key LIKE $1`, [`${prefix}e%`]);
  assert.equal((await run(limiter, '6.6.6.6')).code, 200);
  await pool.query(`UPDATE rate_limit_buckets SET reset_at = now() - interval '2 hours' WHERE bucket_key LIKE $1`, [`${prefix}e%`]);
  assert.ok(await cleanupRateLimitBuckets() >= 1);
});
