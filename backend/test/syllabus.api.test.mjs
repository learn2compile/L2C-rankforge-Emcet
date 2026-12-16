// Integration tests: need a migrated PostgreSQL. Run with TEST_DATABASE_URL=postgres://... npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
let server, base, pool, sha256, user, other;
const csrf = 'test-csrf-token';
async function makeUser(label) {
  const raw = `session-${label}-${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [`T ${label}`, `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const call = (u, method, path, body) => fetch(`${base}/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie: u.cookie, 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined });

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  user = await makeUser('s1'); other = await makeUser('s2');
});
after(async () => { if (skip) return; await new Promise((r) => server.close(r)); await pool.end(); });

test('syllabus requires a session', { skip }, async () => {
  assert.equal((await fetch(`${base}/api/v1/syllabus/subjects`)).status, 401);
});

test('subject list starts at zero progress with a next topic', { skip }, async () => {
  const body = await (await call(user, 'GET', '/syllabus/subjects')).json();
  assert.deepEqual(body.subjects.map((s) => s.code), ['math', 'physics', 'chemistry']);
  assert.ok(body.subjects.every((s) => s.topicsTotal >= 5 && s.topicsCompleted === 0 && s.progressPercent === 0 && s.nextTopic));
  assert.equal(body.overall.progressPercent, 0);
});

test('subject detail groups topics by chapter', { skip }, async () => {
  const { subject } = await (await call(user, 'GET', '/syllabus/subjects/math')).json();
  assert.ok(subject.chapters.length >= 3);
  assert.ok(subject.chapters.every((c) => c.topics.length >= 1 && c.topics.every((t) => t.status === 'not_started')));
  assert.equal((await call(user, 'GET', '/syllabus/subjects/biology')).status, 404);
  assert.equal((await call(user, 'GET', '/syllabus/subjects/..%2Fx')).status, 404);
});

test('topic status updates progress, per user, without granting XP', { skip }, async () => {
  const { subject } = await (await call(user, 'GET', '/syllabus/subjects/physics')).json();
  const topic = subject.chapters[0].topics[0];
  assert.equal((await call(user, 'PUT', `/syllabus/topics/${topic.id}/progress`, { status: 'bogus' })).status, 422);
  const done = (await (await call(user, 'PUT', `/syllabus/topics/${topic.id}/progress`, { status: 'completed' })).json()).subject;
  assert.equal(done.topicsCompleted, 1); assert.ok(done.progressPercent > 0);
  assert.notEqual(done.nextTopic?.id, topic.id);
  const mine = await (await call(user, 'GET', '/syllabus/subjects')).json();
  assert.equal(mine.subjects.find((s) => s.code === 'physics').topicsCompleted, 1);
  const theirs = await (await call(other, 'GET', '/syllabus/subjects')).json();
  assert.equal(theirs.overall.topicsCompleted, 0);
  const plan = (await (await call(user, 'GET', '/study-plan')).json()).plan;
  assert.equal(plan.xp.total, 0);
  const undone = (await (await call(user, 'PUT', `/syllabus/topics/${topic.id}/progress`, { status: 'not_started' })).json()).subject;
  assert.equal(undone.topicsCompleted, 0);
  assert.equal((await call(user, 'PUT', '/syllabus/topics/999999/progress', { status: 'completed' })).status, 404);
});

test('completing a study-plan mission marks its topic completed', { skip }, async () => {
  const plan = (await (await call(other, 'GET', '/study-plan')).json()).plan;
  const m = plan.missions[0];
  await call(other, 'POST', `/study-plan/missions/${m.id}/start`);
  await call(other, 'POST', `/study-plan/missions/${m.id}/complete`);
  const subjects = await (await call(other, 'GET', '/syllabus/subjects')).json();
  assert.equal(subjects.overall.topicsCompleted, 1);
});

test('topic details include subject, chapter, neighbours and this student\'s status only', { skip }, async () => {
  const subject = (await (await call(user, 'GET', '/syllabus/subjects/math')).json()).subject;
  const first = subject.chapters[0].topics[0];
  const second = subject.chapters[0].topics[1];
  const res = await call(user, 'GET', `/syllabus/topics/${first.id}`);
  assert.equal(res.status, 200);
  const { topic } = await res.json();
  assert.equal(topic.name, first.name);
  assert.equal(topic.subject.code, 'math');
  assert.equal(topic.chapter.name, subject.chapters[0].name);
  assert.equal(topic.previousTopic, null);
  assert.equal(topic.nextTopic.id, second.id);
  assert.equal(topic.position.index, 1);
  assert.equal(topic.status, 'not_started');
  assert.equal((await call(user, 'PUT', `/syllabus/topics/${first.id}/progress`, { status: 'in_progress' })).status, 200);
  assert.equal((await (await call(user, 'GET', `/syllabus/topics/${first.id}`)).json()).topic.status, 'in_progress');
  // The other student's status comes from their own progress (earlier tests may have changed it), never from `user`.
  const otherView = (await (await call(other, 'GET', '/syllabus/subjects/math')).json()).subject.chapters[0].topics[0].status;
  assert.equal((await (await call(other, 'GET', `/syllabus/topics/${first.id}`)).json()).topic.status, otherView);
  assert.notEqual(otherView, 'in_progress');
});

test('topic details: unknown or malformed ids are 404', { skip }, async () => {
  assert.equal((await call(user, 'GET', '/syllabus/topics/99999999')).status, 404);
  assert.equal((await call(user, 'GET', '/syllabus/topics/abc')).status, 404);
});
