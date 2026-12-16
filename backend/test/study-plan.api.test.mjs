// Integration tests: need a migrated PostgreSQL. Run with TEST_DATABASE_URL=postgres://... npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
let server, base, pool, sha256, userA, userB;
const csrf = 'test-csrf-token';

async function makeUser(label) {
  const raw = `session-${label}-${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [`Test ${label}`, `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const call = (user, method, path, body) => fetch(`${base}/api/v1/study-plan${path}`, {
  method, headers: { 'content-type': 'application/json', cookie: user.cookie, 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined,
});

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs'));
  ({ sha256 } = await import('../src/utils/security.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  userA = await makeUser('a'); userB = await makeUser('b');
});
after(async () => { if (skip) return; await new Promise((r) => server.close(r)); await pool.end(); });

test('requires a session', { skip }, async () => {
  const res = await fetch(`${base}/api/v1/study-plan`);
  assert.equal(res.status, 401);
});

test('GET creates a default plan with three daily missions', { skip }, async () => {
  const { plan } = await (await call(userA, 'GET', '')).json();
  assert.equal(plan.exam, 'AP');
  assert.deepEqual(plan.goals, { dailyMinutes: 180, dailyQuestions: 60 });
  assert.deepEqual(plan.missions.map((m) => m.subjectCode), ['math', 'physics', 'chemistry']);
  assert.ok(plan.missions.every((m) => m.status === 'pending'));
  assert.equal(plan.xp.total, 0); assert.equal(plan.streak, 0); assert.equal(plan.week.length, 7);
  const again = (await (await call(userA, 'GET', '')).json()).plan;
  assert.deepEqual(again.missions.map((m) => m.id), plan.missions.map((m) => m.id), 'missions are stable within a day');
});

test('concurrent first loads do not duplicate missions', { skip }, async () => {
  const fresh = await makeUser('c');
  const plans = await Promise.all(Array.from({ length: 5 }, () => call(fresh, 'GET', '').then((r) => r.json())));
  assert.ok(plans.every((p) => p.plan.missions.length === 3));
});

test('mutations without a CSRF header are rejected', { skip }, async () => {
  const res = await fetch(`${base}/api/v1/study-plan/goals`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie: userA.cookie }, body: '{}' });
  assert.equal(res.status, 403);
});

test('goals validate and persist', { skip }, async () => {
  assert.equal((await call(userA, 'PUT', '/goals', { dailyMinutes: 5, dailyQuestions: 60 })).status, 422);
  const ok = await (await call(userA, 'PUT', '/goals', { dailyMinutes: 120, dailyQuestions: 40 })).json();
  assert.deepEqual(ok.plan.goals, { dailyMinutes: 120, dailyQuestions: 40 });
});

test('mission flow: complete before start is refused, then start → complete awards XP once', { skip }, async () => {
  const { plan } = await (await call(userA, 'GET', '')).json();
  const m = plan.missions[0];
  assert.equal((await call(userA, 'POST', `/missions/${m.id}/complete`)).status, 409);
  const started = (await (await call(userA, 'POST', `/missions/${m.id}/start`)).json()).plan;
  assert.equal(started.missions[0].status, 'started');
  const done = (await (await call(userA, 'POST', `/missions/${m.id}/complete`)).json()).plan;
  assert.equal(done.missions[0].completed, true);
  assert.equal(done.xp.total, m.xp);
  assert.equal(done.progress.minutes, m.duration); assert.equal(done.progress.questions, m.questions);
  assert.equal(done.streak, 1);
  assert.equal(done.week.find((d) => d.isToday).completed, true);
  assert.equal(done.stages[0].done, 1);
  const retry = (await (await call(userA, 'POST', `/missions/${m.id}/complete`)).json()).plan; // idempotent
  assert.equal(retry.xp.total, m.xp); assert.equal(retry.progress.minutes, m.duration);
});

test('parallel completes award XP once', { skip }, async () => {
  const user = await makeUser('d');
  const m = (await (await call(user, 'GET', '')).json()).plan.missions[1];
  await call(user, 'POST', `/missions/${m.id}/start`);
  await Promise.all(Array.from({ length: 6 }, () => call(user, 'POST', `/missions/${m.id}/complete`)));
  const plan = (await (await call(user, 'GET', '')).json()).plan;
  assert.equal(plan.xp.total, m.xp);
});

test("a user cannot touch another user's mission", { skip }, async () => {
  const m = (await (await call(userA, 'GET', '')).json()).plan.missions[2];
  assert.equal((await call(userB, 'POST', `/missions/${m.id}/start`)).status, 404);
  assert.equal((await call(userB, 'POST', '/missions/abc/start')).status, 404);
});

test('bonus sessions are capped per day', { skip }, async () => {
  const user = await makeUser('e');
  for (let i = 1; i <= 3; i += 1) assert.equal((await call(user, 'POST', '/bonus')).status, 201);
  const blocked = await call(user, 'POST', '/bonus');
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).error.code, 'BONUS_LIMIT_REACHED');
  const plan = (await (await call(user, 'GET', '')).json()).plan;
  assert.equal(plan.xp.total, 60); assert.equal(plan.bonus.completedToday, 3);
});
