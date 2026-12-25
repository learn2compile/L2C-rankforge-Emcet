import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deadlineFor, isPastDeadline, mockXp, scoreAttempt, validateMocks } from '../src/services/mock-tests.logic.mjs';

const shipped = JSON.parse(readFileSync(new URL('../content/mocks/mocks.json', import.meta.url), 'utf8'));
const policy = { marksCorrect: 1, marksIncorrect: 0 };

test('the shipped mock file is valid and official-pattern papers never allow demo questions', () => {
  const { errors, mocks } = validateMocks(shipped);
  assert.deepEqual(errors, []);
  assert.ok(mocks.filter((m) => m.isOfficialPattern).every((m) => !m.allowDemo));
  const full = mocks.find((m) => m.code === 'ap-eapcet-full-mpc');
  assert.equal(full.sections.reduce((n, s) => n + s.questions, 0), 160);
  assert.equal(full.durationMinutes, 180);
});
test('validation rejects bad definitions', () => {
  const bad = { mocks: [{ code: 'X', title: '', exam: 'ZZ', durationMinutes: 1, marksCorrect: 0, marksIncorrect: -1, sections: [{ subject: 'math', questions: 0 }, { subject: 'math', questions: 5 }] }, { code: 'ok-one', title: 't', exam: 'AP', durationMinutes: 60, marksCorrect: 1, marksIncorrect: 0, isOfficialPattern: true, allowDemo: true, sections: [{ subject: 'math', questions: 5 }] }] };
  const { errors, mocks } = validateMocks(bad);
  assert.equal(mocks.length, 0);
  for (const part of ['code must', 'title is required', 'exam must', 'durationMinutes', 'marksCorrect', 'marksIncorrect', 'appears twice', 'must not allow demo']) assert.ok(errors.some((e) => e.includes(part)), part);
});
test('scoring: unanswered scores nothing, wrong answers cost only when the policy says so', () => {
  const rows = [{ subject: 'math', selected: 1, correctPosition: 1 }, { subject: 'math', selected: 2, correctPosition: 1 }, { subject: 'physics', selected: null, correctPosition: 3 }, { subject: 'physics', selected: 3, correctPosition: 3 }];
  const flat = scoreAttempt(rows, policy);
  assert.deepEqual([flat.correct, flat.incorrect, flat.unanswered, flat.score, flat.maxScore], [2, 1, 1, 2, 4]);
  const neg = scoreAttempt(rows, { marksCorrect: 4, marksIncorrect: 1 });
  assert.equal(neg.score, 7); assert.equal(neg.maxScore, 16);
  assert.deepEqual(neg.subjects.map((s) => [s.subject, s.score]), [['math', 3], ['physics', 4]]);
});
test('deadline helpers and xp', () => {
  const start = new Date('2026-01-01T10:00:00Z');
  assert.equal(deadlineFor(start, 20).toISOString(), '2026-01-01T10:20:00.000Z');
  assert.equal(isPastDeadline('2026-01-01T10:20:00Z', Date.parse('2026-01-01T10:20:03Z')), false, 'grace period');
  assert.equal(isPastDeadline('2026-01-01T10:20:00Z', Date.parse('2026-01-01T10:20:06Z')), true);
  assert.equal(mockXp({ answered: 0, correct: 0 }), 0); assert.equal(mockXp({ answered: 5, correct: 3 }), 13); assert.equal(mockXp({ answered: 160, correct: 160 }), 170);
});

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const csrf = 'test-csrf-token';
let server, base, pool, sha256;

async function makeUser(label) {
  const raw = `sess-${label}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [`Mock ${label}`, `mock-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const call = (u, method, path, body) => fetch(`${base}/api/v1/mock-tests${path}`, { method, headers: { ...(u ? { cookie: u.cookie } : {}), 'x-csrf-token': csrf, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
const json = async (res) => res.json();

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs'));
  ({ sha256 } = await import('../src/utils/security.mjs'));
  const { syncMocks } = await import('../src/services/mock-tests.sync.mjs');
  await syncMocks(validateMocks(shipped).mocks);
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (skip) return; await new Promise((r) => server.close(r)); await pool.end(); });

test('requires a session', { skip }, async () => assert.equal((await call(null, 'GET', '/')).status, 401));

test('lists tests honestly: the sample is startable, full papers say what is missing', { skip }, async () => {
  const u = await makeUser('list');
  const { tests } = await json(await call(u, 'GET', '/'));
  const sample = tests.find((t) => t.code === 'sample-mini-mock');
  assert.equal(sample.startable, true); assert.equal(sample.totalQuestions, 14); assert.equal(sample.usesDemoQuestions, true);
  const full = tests.find((t) => t.code === 'ap-eapcet-full-mpc');
  assert.equal(full.startable, false); assert.equal(full.totalQuestions, 160); assert.equal(full.usesDemoQuestions, false);
  assert.match(full.unavailableReason, /verified questions/);
  const blocked = await call(u, 'POST', '/ap-eapcet-full-mpc/attempts');
  assert.equal(blocked.status, 409); assert.equal((await json(blocked)).error.code, 'NOT_ENOUGH_QUESTIONS');
  assert.equal((await call(u, 'GET', '/no-such-test')).status, 404);
});

test('start, resume, answer, mark, submit: full flow with no leaked answers', { skip }, async () => {
  const u = await makeUser('flow');
  const startRes = await call(u, 'POST', '/sample-mini-mock/attempts');
  assert.equal(startRes.status, 201);
  const started = await json(startRes);
  assert.equal(started.attempt.status, 'in_progress');
  assert.equal(started.questions.length, 14);
  assert.deepEqual(started.attempt.sections.map((s) => [s.subject, s.to - s.from + 1]), [['math', 6], ['physics', 4], ['chemistry', 4]]);
  assert.doesNotMatch(JSON.stringify(started), /correctPosition|explanation|isCorrect/);
  const left = new Date(started.attempt.deadlineAt) - new Date(started.attempt.serverNow);
  assert.ok(left > 19 * 60_000 && left <= 20 * 60_000, 'server deadline is 20 minutes away');

  const again = await call(u, 'POST', '/sample-mini-mock/attempts');
  assert.equal(again.status, 200);
  const resumed = await json(again);
  assert.equal(resumed.attempt.id, started.attempt.id); assert.equal(resumed.resumed, true);

  const id = started.attempt.id;
  assert.equal((await call(u, 'PUT', `/attempts/${id}/answers`, { position: 1, selectedPosition: 1 })).status, 200);
  assert.equal((await call(u, 'PUT', `/attempts/${id}/answers`, { position: 2, markedForReview: true })).status, 200);
  assert.equal((await call(u, 'PUT', `/attempts/${id}/answers`, { position: 1, selectedPosition: 99 })).status, 422);
  assert.equal((await call(u, 'PUT', `/attempts/${id}/answers`, { position: 500, selectedPosition: 1 })).status, 422);
  assert.equal((await call(u, 'PUT', `/attempts/${id}/answers`, {})).status, 422);
  const reread = await json(await call(u, 'GET', `/attempts/${id}`));
  assert.equal(reread.questions[0].selectedPosition, 1); assert.equal(reread.questions[1].markedForReview, true);
  assert.equal(reread.questions[1].selectedPosition, null);

  // Answer every question with its first option, then compare with a score computed independently from the keys.
  for (let p = 1; p <= 14; p += 1) await call(u, 'PUT', `/attempts/${id}/answers`, { position: p, selectedPosition: 1 });
  await call(u, 'PUT', `/attempts/${id}/answers`, { position: 14, selectedPosition: null });
  const done = await call(u, 'POST', `/attempts/${id}/submit`);
  assert.equal(done.status, 200);
  const final = await json(done);
  const keys = (await pool.query(`SELECT maq.position, k.correct_position FROM mock_attempt_questions maq JOIN question_answer_keys k ON k.question_id = maq.question_id WHERE maq.attempt_id = $1`, [id])).rows;
  const expected = keys.filter((k) => k.position <= 13 && k.correct_position === 1).length;
  assert.equal(final.result.correct, expected); assert.equal(final.result.score, expected);
  assert.equal(final.result.maxScore, 14); assert.equal(final.result.unanswered, 1);
  assert.equal(final.result.subjects.reduce((n, s) => n + s.total, 0), 14);
  assert.equal(final.attempt.autoSubmitted, false);
  assert.ok(final.questions.every((q) => q.correctPosition >= 1 && typeof q.explanation === 'string'));

  const xpBefore = (await pool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(xp),0)::int AS xp FROM xp_events WHERE user_id = $1 AND kind = 'mock'`, [u.id])).rows[0];
  assert.equal(xpBefore.n, 1); assert.equal(xpBefore.xp, final.result.xpAwarded);
  const second = await json(await call(u, 'POST', `/attempts/${id}/submit`));
  assert.equal(second.result.score, final.result.score);
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM xp_events WHERE user_id = $1 AND kind = 'mock'`, [u.id])).rows[0].n, 1, 'XP awarded once');
  assert.equal((await call(u, 'PUT', `/attempts/${id}/answers`, { position: 1, selectedPosition: 2 })).status, 409);

  const history = await json(await call(u, 'GET', '/attempts'));
  assert.equal(history.total, 1); assert.equal(history.attempts[0].score, final.result.score);
  const nextStart = await call(u, 'POST', '/sample-mini-mock/attempts');
  assert.equal(nextStart.status, 201, 'a new attempt can start after submitting');
});

test('another student cannot read or change an attempt', { skip }, async () => {
  const a = await makeUser('own'); const b = await makeUser('other');
  const { attempt } = await json(await call(a, 'POST', '/sample-mini-mock/attempts'));
  assert.equal((await call(b, 'GET', `/attempts/${attempt.id}`)).status, 404);
  assert.equal((await call(b, 'PUT', `/attempts/${attempt.id}/answers`, { position: 1, selectedPosition: 1 })).status, 404);
  assert.equal((await call(b, 'POST', `/attempts/${attempt.id}/submit`)).status, 404);
  assert.equal((await call(a, 'GET', '/attempts/not-a-uuid')).status, 404);
});

test('parallel starts create one attempt', { skip }, async () => {
  const u = await makeUser('race');
  const results = await Promise.all(Array.from({ length: 4 }, () => call(u, 'POST', '/sample-mini-mock/attempts').then(json)));
  assert.equal(new Set(results.map((r) => r.attempt.id)).size, 1);
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM mock_attempts WHERE user_id = $1`, [u.id])).rows[0].n, 1);
});

test('the server closes an attempt when time runs out, and refuses late answers', { skip }, async () => {
  const u = await makeUser('late');
  const { attempt } = await json(await call(u, 'POST', '/sample-mini-mock/attempts'));
  await call(u, 'PUT', `/attempts/${attempt.id}/answers`, { position: 1, selectedPosition: 1 });
  await pool.query(`UPDATE mock_attempts SET started_at = NOW() - INTERVAL '25 minutes', deadline_at = NOW() - INTERVAL '5 minutes' WHERE id = $1`, [attempt.id]);
  const late = await call(u, 'PUT', `/attempts/${attempt.id}/answers`, { position: 2, selectedPosition: 1 });
  assert.equal(late.status, 409); assert.equal((await json(late)).error.code, 'TIME_UP');
  const view = await json(await call(u, 'GET', `/attempts/${attempt.id}`));
  assert.equal(view.attempt.status, 'submitted'); assert.equal(view.attempt.autoSubmitted, true);
  assert.equal(view.questions[1].selectedPosition, null, 'the late answer was not stored');
  assert.equal(view.result.timeSpentSec, 20 * 60);
});

test('a student who never returns is closed by the sweep and a stale open attempt does not block a new one', { skip }, async () => {
  const { sweepExpiredAttempts } = await import('../src/services/mock-tests.service.mjs');
  const u = await makeUser('sweep');
  const { attempt } = await json(await call(u, 'POST', '/sample-mini-mock/attempts'));
  await pool.query(`UPDATE mock_attempts SET started_at = NOW() - INTERVAL '2 hours', deadline_at = NOW() - INTERVAL '100 minutes' WHERE id = $1`, [attempt.id]);
  assert.ok(await sweepExpiredAttempts() >= 1);
  assert.equal((await pool.query('SELECT status FROM mock_attempts WHERE id = $1', [attempt.id])).rows[0].status, 'submitted');
  assert.equal((await call(u, 'POST', '/sample-mini-mock/attempts')).status, 201);
});

test('writes without a CSRF token are refused', { skip }, async () => {
  const u = await makeUser('csrf');
  const res = await fetch(`${base}/api/v1/mock-tests/sample-mini-mock/attempts`, { method: 'POST', headers: { cookie: u.cookie } });
  assert.equal(res.status, 403);
});
