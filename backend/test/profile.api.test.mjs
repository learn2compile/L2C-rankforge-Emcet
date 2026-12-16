import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
let server, base, pool, sha256, user;
const csrf = 'test-csrf-token';
before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  const raw = `session-p-${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ('P',$1,NOW()) RETURNING id`, [`p-${Date.now()}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  user = { cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
});
after(async () => { if (skip) return; await new Promise((r) => server.close(r)); await pool.end(); });
const call = (method, path, body) => fetch(`${base}/api/v1/profile${path}`, { method, headers: { 'content-type': 'application/json', cookie: user.cookie, 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined });

test('profile requires a session', { skip }, async () => assert.equal((await fetch(`${base}/api/v1/profile`)).status, 401));
test('profile defaults to AP and the exam choice persists', { skip }, async () => {
  assert.deepEqual((await (await call('GET', '')).json()).profile, { exam: 'AP', targetYear: 2027 });
  assert.equal((await call('PUT', '/exam', { exam: 'KA' })).status, 422);
  assert.equal((await (await call('PUT', '/exam', { exam: 'TS' })).json()).profile.exam, 'TS');
  assert.equal((await (await call('GET', '')).json()).profile.exam, 'TS');
});
