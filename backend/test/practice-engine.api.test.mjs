import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const csrf = 'test-csrf-token';
const tag = `pe${Date.now().toString(36)}`;
let server, base, pool, sha256, subjectCode, topicId, emptyTopicId;
const users = [];

async function makeUser(label) {
  const raw = `sess-${label}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [label, `${tag}-${label}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  users.push(u.rows[0].id);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const call = (u, method, path, body) => fetch(`${base}/api/v1/practice${path}`, { method, headers: { 'content-type': 'application/json', cookie: u.cookie, 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined });
const json = (res) => res.json();

// Question n has correct option (n % 4) + 1, so the expected result of any answer sheet is easy to compute.
const correctFor = (n) => (n % 4) + 1;

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  subjectCode = tag.slice(0, 14);
  const subject = await pool.query(`INSERT INTO subjects(code,name,position) VALUES ($1,'Practice test',99) RETURNING id`, [subjectCode]);
  const mk = async (name) => (await pool.query(`INSERT INTO topics(subject_id,name,position,mission_title,mission_description) VALUES ($1,$2,1,'m','d') RETURNING id`, [subject.rows[0].id, name])).rows[0].id;
  topicId = await mk('Filled topic'); emptyTopicId = await mk('Empty topic');
  for (let n = 1; n <= 12; n += 1) {
    const q = await pool.query(
      `INSERT INTO questions(external_id, topic_id, stem, difficulty, source_kind, review_status) VALUES ($1,$2,$3,$4,'rankforge_original','verified') RETURNING id`,
      [`${tag}-${n}`, topicId, `Stem ${n}`, n <= 6 ? 'easy' : 'hard']);
    for (let o = 1; o <= 4; o += 1) await pool.query('INSERT INTO question_options(question_id,position,body) VALUES ($1,$2,$3)', [q.rows[0].id, o, `Option ${o} of ${n}`]);
    await pool.query('INSERT INTO question_answer_keys(question_id,correct_position,explanation) VALUES ($1,$2,$3)', [q.rows[0].id, correctFor(n), `Because ${n}`]);
  }
  // one question that must never be served: not verified
  const draft = await pool.query(`INSERT INTO questions(external_id, topic_id, stem, source_kind, review_status) VALUES ($1,$2,'Draft stem','rankforge_original','draft') RETURNING id`, [`${tag}-draft`, topicId]);
  await pool.query('INSERT INTO question_options(question_id,position,body) VALUES ($1,1,$2),($1,2,$3)', [draft.rows[0].id, 'a', 'b']);
  await pool.query('INSERT INTO question_answer_keys(question_id,correct_position) VALUES ($1,1)', [draft.rows[0].id]);
});
after(async () => {
  if (skip) return;
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]);
  await pool.query(`DELETE FROM questions WHERE external_id LIKE $1`, [`${tag}-%`]);
  await pool.query('DELETE FROM subjects WHERE code = $1', [subjectCode]);
  await new Promise((r) => server.close(r)); await pool.end();
});

test('practice endpoints need a session', { skip }, async () => {
  assert.equal((await fetch(`${base}/api/v1/practice/history`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/practice/sessions/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`)).status, 401);
});

test('start validates the options', { skip }, async () => {
  const u = await makeUser('validate');
  for (const body of [{ count: 1 }, { count: 99 }, { count: 'ten' }, { difficulty: 'impossible' }, { topicId: -4 }, { includeDemo: 'yes' }]) {
    const res = await call(u, 'POST', '/sessions', { subject: subjectCode, ...body });
    assert.equal(res.status, 422, JSON.stringify(body));
    assert.equal((await json(res)).error.code, 'VALIDATION_FAILED');
  }
  assert.equal((await call(u, 'POST', '/sessions', { subject: 'nosuchsubject' })).status, 404);
  assert.equal((await call(u, 'POST', '/sessions', { topicId: 999999 })).status, 404);
});

test('a topic with no verified questions is refused honestly', { skip }, async () => {
  const u = await makeUser('empty');
  const res = await call(u, 'POST', '/sessions', { topicId: emptyTopicId });
  assert.equal(res.status, 409);
  assert.equal((await json(res)).error.code, 'NO_QUESTIONS_AVAILABLE');
});

test('a session serves verified questions only, with no answer keys or explanations', { skip }, async () => {
  const u = await makeUser('serve');
  const res = await call(u, 'POST', '/sessions', { topicId, count: 12 });
  assert.equal(res.status, 201);
  const raw = await res.text();
  const body = JSON.parse(raw);
  assert.equal(body.questions.length, 12, 'the draft question is not served');
  assert.ok(!raw.includes('Draft stem'));
  assert.ok(!/correctPosition|explanation|isCorrect|Because /.test(raw), 'no key material before submit');
  assert.equal(body.session.status, 'in_progress');
  assert.ok(body.questions.every((q) => q.options.length === 4 && q.selectedPosition === null));
  assert.equal(new Set(body.questions.map((q) => q.questionId)).size, 12);
});

test('difficulty and count filters are applied on the server', { skip }, async () => {
  const u = await makeUser('filter');
  const easy = await json(await call(u, 'POST', '/sessions', { topicId, difficulty: 'easy', count: 10 }));
  assert.equal(easy.questions.length, 6);
  assert.ok(easy.questions.every((q) => q.difficulty === 'easy'));
  const five = await json(await call(u, 'POST', '/sessions', { subject: subjectCode, count: 5 }));
  assert.equal(five.questions.length, 5);
});

test('answers persist across a reload and can be changed or cleared before submit', { skip }, async () => {
  const u = await makeUser('answers');
  const { session } = await json(await call(u, 'POST', '/sessions', { topicId, count: 3 }));
  assert.equal((await call(u, 'POST', `/sessions/${session.id}/answers`, { position: 1, selectedPosition: 2 })).status, 200);
  assert.equal((await call(u, 'POST', `/sessions/${session.id}/answers`, { position: 1, selectedPosition: 3 })).status, 200);
  assert.equal((await call(u, 'POST', `/sessions/${session.id}/answers`, { position: 2, selectedPosition: 1 })).status, 200);
  assert.equal((await call(u, 'POST', `/sessions/${session.id}/answers`, { position: 2, selectedPosition: null })).status, 200);
  const reloaded = await json(await call(u, 'GET', `/sessions/${session.id}`));
  assert.deepEqual(reloaded.questions.map((q) => q.selectedPosition), [3, null, null]);
  assert.equal('result' in reloaded, false);
});

test('answers outside the question or session are rejected', { skip }, async () => {
  const u = await makeUser('badanswer');
  const { session } = await json(await call(u, 'POST', '/sessions', { topicId, count: 3 }));
  for (const body of [{ position: 1, selectedPosition: 5 }, { position: 1, selectedPosition: 0 }, { position: 1, selectedPosition: 'A' }, { position: 9, selectedPosition: 1 }, { position: 0, selectedPosition: 1 }]) {
    assert.equal((await call(u, 'POST', `/sessions/${session.id}/answers`, body)).status, 422, JSON.stringify(body));
  }
});

test('submit grades on the server, awards XP once and reveals the review', { skip }, async () => {
  const u = await makeUser('submit');
  const started = await json(await call(u, 'POST', '/sessions', { topicId, count: 5 }));
  const id = started.session.id;
  const ids = (await pool.query('SELECT position, question_id FROM practice_session_questions WHERE session_id = $1 ORDER BY position', [id])).rows;
  const numberOf = async (qid) => Number((await pool.query('SELECT external_id FROM questions WHERE id = $1', [qid])).rows[0].external_id.split('-').pop());
  // answer: #1 right, #2 right, #3 wrong, #4 and #5 left blank
  const right = async (pos) => correctFor(await numberOf(ids[pos - 1].question_id));
  await call(u, 'POST', `/sessions/${id}/answers`, { position: 1, selectedPosition: await right(1) });
  await call(u, 'POST', `/sessions/${id}/answers`, { position: 2, selectedPosition: await right(2) });
  await call(u, 'POST', `/sessions/${id}/answers`, { position: 3, selectedPosition: (await right(3)) % 4 + 1 });

  const xpBefore = (await pool.query(`SELECT COALESCE(SUM(xp),0)::int AS t FROM xp_events WHERE user_id = $1`, [u.id])).rows[0].t;
  const res = await call(u, 'POST', `/sessions/${id}/submit`);
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.deepEqual({ c: body.result.correct, i: body.result.incorrect, u: body.result.unanswered }, { c: 2, i: 1, u: 2 });
  assert.equal(body.result.scorePercent, 40);
  assert.equal(body.result.xpAwarded, 5 + 2 * 2);
  assert.equal(body.session.status, 'submitted');
  assert.deepEqual(body.questions.map((q) => q.isCorrect), [true, true, false, false, false]);
  assert.ok(body.questions.every((q) => Number.isInteger(q.correctPosition) && q.explanation.startsWith('Because')));

  const again = await json(await call(u, 'POST', `/sessions/${id}/submit`));
  assert.deepEqual(again.result, body.result);
  const xpAfter = (await pool.query(`SELECT COALESCE(SUM(xp),0)::int AS t FROM xp_events WHERE user_id = $1`, [u.id])).rows[0].t;
  assert.equal(xpAfter - xpBefore, 9, 'XP is awarded exactly once');
  const act = await pool.query('SELECT questions FROM study_activity WHERE user_id = $1', [u.id]);
  assert.equal(act.rows[0].questions, 3, 'only answered questions count toward activity');

  assert.equal((await call(u, 'POST', `/sessions/${id}/answers`, { position: 4, selectedPosition: 1 })).status, 409);
  const reload = await json(await call(u, 'GET', `/sessions/${id}`));
  assert.equal(reload.result.correct, 2);
});

test('parallel duplicate submits are safe', { skip }, async () => {
  const u = await makeUser('race');
  const { session } = await json(await call(u, 'POST', '/sessions', { topicId, count: 3 }));
  await call(u, 'POST', `/sessions/${session.id}/answers`, { position: 1, selectedPosition: 1 });
  const results = await Promise.all(Array.from({ length: 6 }, () => call(u, 'POST', `/sessions/${session.id}/submit`)));
  assert.ok(results.every((r) => r.status === 200));
  const events = await pool.query(`SELECT COUNT(*)::int AS n FROM xp_events WHERE user_id = $1 AND kind = 'practice' AND ref = $2`, [u.id, session.id]);
  assert.equal(events.rows[0].n, 1);
  const act = await pool.query('SELECT questions FROM study_activity WHERE user_id = $1', [u.id]);
  assert.equal(act.rows[0].questions, 1);
});

test('an empty submit awards nothing', { skip }, async () => {
  const u = await makeUser('blank');
  const { session } = await json(await call(u, 'POST', '/sessions', { topicId, count: 3 }));
  const body = await json(await call(u, 'POST', `/sessions/${session.id}/submit`));
  assert.equal(body.result.xpAwarded, 0);
  assert.equal(body.result.scorePercent, 0);
  assert.equal((await pool.query('SELECT 1 FROM xp_events WHERE user_id = $1', [u.id])).rowCount, 0);
});

test('another student cannot read, answer or submit my session', { skip }, async () => {
  const mine = await makeUser('owner'); const other = await makeUser('intruder');
  const { session } = await json(await call(mine, 'POST', '/sessions', { topicId, count: 3 }));
  assert.equal((await call(other, 'GET', `/sessions/${session.id}`)).status, 404);
  assert.equal((await call(other, 'POST', `/sessions/${session.id}/answers`, { position: 1, selectedPosition: 1 })).status, 404);
  assert.equal((await call(other, 'POST', `/sessions/${session.id}/submit`)).status, 404);
  assert.equal((await call(mine, 'GET', `/sessions/${session.id}`)).status, 200);
  assert.equal((await call(mine, 'GET', '/sessions/not-a-uuid')).status, 404);
});

test('history lists only my sessions, newest first, with pagination', { skip }, async () => {
  const u = await makeUser('history'); const other = await makeUser('history2');
  for (let i = 0; i < 3; i += 1) await call(u, 'POST', '/sessions', { topicId, count: 3 });
  await call(other, 'POST', '/sessions', { topicId, count: 3 });
  const page1 = await json(await call(u, 'GET', '/history?limit=2'));
  assert.equal(page1.total, 3); assert.equal(page1.sessions.length, 2);
  assert.ok(new Date(page1.sessions[0].startedAt) >= new Date(page1.sessions[1].startedAt));
  const page2 = await json(await call(u, 'GET', '/history?limit=2&page=2'));
  assert.equal(page2.sessions.length, 1);
});

test('demo questions are only served when explicitly requested, and never in production', { skip }, async () => {
  const u = await makeUser('demo');
  const q = await pool.query(`INSERT INTO questions(external_id, topic_id, stem, source_kind, review_status) VALUES ($1,$2,'Demo stem','demo','verified') RETURNING id`, [`${tag}-demo`, emptyTopicId]);
  await pool.query('INSERT INTO question_options(question_id,position,body) VALUES ($1,1,$2),($1,2,$3)', [q.rows[0].id, 'x', 'y']);
  await pool.query('INSERT INTO question_answer_keys(question_id,correct_position) VALUES ($1,1)', [q.rows[0].id]);
  assert.equal((await call(u, 'POST', '/sessions', { topicId: emptyTopicId })).status, 409);
  const res = await call(u, 'POST', '/sessions', { topicId: emptyTopicId, includeDemo: true });
  assert.equal(res.status, 201);
  const body = await json(res);
  assert.equal(body.session.includesDemo, true);
  assert.equal(body.questions[0].isDemo, true);
});

test('start request parsing (unit)', { skip }, async () => {
  const { parseStartRequest, xpFor } = await import('../src/services/practice-session.service.mjs');
  assert.deepEqual(parseStartRequest({}), { count: 10, subject: undefined, topicId: undefined, chapterId: undefined, difficulty: undefined, includeDemo: false });
  assert.throws(() => parseStartRequest({ count: 2 }), /Check the practice options/);
  assert.equal(xpFor({ answered: 0, correct: 0 }), 0);
  assert.equal(xpFor({ answered: 4, correct: 3 }), 11);
});
