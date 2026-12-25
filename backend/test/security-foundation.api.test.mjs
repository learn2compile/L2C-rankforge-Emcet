import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
let server, base, pool, sha256, cleanupExpired;
const csrf = 'test-csrf-token';

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  ({ cleanupExpired } = await import('../src/services/session.service.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (skip) return; await new Promise((r) => server.close(r)); await pool.end(); });

async function makeUser(label) {
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [label, `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`]);
  return u.rows[0].id;
}
async function makeSession(userId) {
  const raw = `sess-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const s = await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at,user_agent) VALUES ($1,$2,NOW() + INTERVAL '1 day','TestBrowser/1.0') RETURNING id`, [userId, sha256(raw)]);
  return { id: s.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const call = (s, method, path) => fetch(`${base}/api/v1/auth${path}`, { method, headers: { cookie: s.cookie, 'x-csrf-token': csrf } });

test('health/ready reports the migration inventory', { skip }, async () => {
  const body = await (await fetch(`${base}/api/v1/health/ready`)).json();
  assert.equal(body.status, 'ready');
  assert.ok(body.migrations.total >= 6);
  assert.deepEqual(body.migrations.pending, []);
});

test('sessions are listed with the current one marked, and need sign-in', { skip }, async () => {
  assert.equal((await fetch(`${base}/api/v1/auth/sessions`)).status, 401);
  const user = await makeUser('list');
  const a = await makeSession(user); await makeSession(user);
  const { sessions } = await (await call(a, 'GET', '/sessions')).json();
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter((s) => s.current).length, 1);
  assert.equal(sessions.find((s) => s.current).id, a.id);
  assert.equal(sessions[0].device, 'TestBrowser/1.0');
});

test('a revoked session stops working immediately', { skip }, async () => {
  const user = await makeUser('revoke');
  const a = await makeSession(user); const b = await makeSession(user);
  assert.equal((await call(b, 'GET', '/me')).status, 200);
  assert.equal((await call(a, 'DELETE', `/sessions/${b.id}`)).status, 204);
  assert.equal((await call(b, 'GET', '/me')).status, 401);
  assert.equal((await call(a, 'GET', '/me')).status, 200);
});

test('a student cannot revoke or discover another student\'s session', { skip }, async () => {
  const mine = await makeSession(await makeUser('mine'));
  const theirs = await makeSession(await makeUser('theirs'));
  assert.equal((await call(mine, 'DELETE', `/sessions/${theirs.id}`)).status, 404);
  assert.equal((await call(mine, 'DELETE', '/sessions/not-a-uuid')).status, 404);
  assert.equal((await call(theirs, 'GET', '/me')).status, 200);
});

test('logout-all revokes every device and writes an audit record', { skip }, async () => {
  const user = await makeUser('all');
  const a = await makeSession(user); const b = await makeSession(user);
  const res = await call(a, 'POST', '/logout-all');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).revoked, 2);
  assert.equal((await call(a, 'GET', '/me')).status, 401);
  assert.equal((await call(b, 'GET', '/me')).status, 401);
  const audit = await pool.query(`SELECT metadata FROM audit_logs WHERE actor_user_id = $1 AND action = 'auth.logout_all'`, [user]);
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].metadata.revoked, 2);
});

test('logout revokes the session instead of leaving it usable', { skip }, async () => {
  const s = await makeSession(await makeUser('out'));
  assert.equal((await call(s, 'POST', '/logout')).status, 204);
  assert.equal((await call(s, 'GET', '/me')).status, 401);
});

test('requireRole blocks students and allows granted roles', { skip }, async () => {
  const { requireRole } = await import('../src/middleware/authorize.mjs');
  const run = (user, ...roles) => { let out = 'next'; requireRole(...roles)({ user, requestId: 'r' }, { status(code) { out = code; return { json() {} }; } }, () => {}); return out; };
  assert.equal(run(null, 'admin'), 401);
  assert.equal(run({ roles: ['student'] }, 'admin'), 403);
  assert.equal(run({ roles: ['student', 'admin'] }, 'admin'), 'next');
});

test('roles are loaded from user_roles for the signed-in user', { skip }, async () => {
  const user = await makeUser('role');
  const s = await makeSession(user);
  await pool.query(`INSERT INTO user_roles(user_id, role) VALUES ($1,'support')`, [user]);
  const { optionalSession } = await import('../src/middleware/session.mjs');
  const req = { cookies: { rf_session: s.cookie.split(';')[0].split('=')[1] } };
  await new Promise((resolve) => optionalSession(req, {}, resolve));
  assert.deepEqual(req.user.roles, ['student', 'support']);
  await assert.rejects(pool.query(`INSERT INTO user_roles(user_id, role) VALUES ($1,'superuser')`, [user]));
});

test('cleanup removes only stale rows', { skip }, async () => {
  const user = await makeUser('clean');
  const live = await makeSession(user);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() - INTERVAL '3 days')`, [user, sha256('stale-expired')]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at,revoked_at) VALUES ($1,$2,NOW() + INTERVAL '1 day',NOW() - INTERVAL '40 days')`, [user, sha256('stale-revoked')]);
  const removed = await cleanupExpired();
  assert.ok(removed.sessions >= 2);
  assert.equal((await call(live, 'GET', '/me')).status, 200);
  const left = await pool.query('SELECT COUNT(*)::int AS n FROM sessions WHERE token_hash = ANY($1)', [[sha256('stale-expired'), sha256('stale-revoked')]]);
  assert.equal(left.rows[0].n, 0);
});
