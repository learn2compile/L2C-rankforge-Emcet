// Integration tests: need a migrated PostgreSQL. Run with TEST_DATABASE_URL=postgres://... npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
let server, base, pool, sha256, user, importQuestions, validateQuestionFile, mathTopic;
const csrf = 'test-csrf-token';
const tag = `qb${Date.now().toString(36)}`;

async function makeUser(label) {
  const raw = `session-${label}-${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [`T ${label}`, `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const get = (u, path) => fetch(`${base}/api/v1${path}`, { headers: { cookie: u.cookie } });
const q = (n, over = {}) => ({
  externalId: `${tag}-${n}`, topic: { subject: 'math', name: mathTopic }, stem: `Test question ${n}`, options: ['one', 'two', 'three', 'four'],
  correctOption: 3, explanation: 'Because.', source: { kind: 'rankforge_original' }, reviewStatus: 'verified', ...over,
});
const load = (...questions) => {
  const { questions: ok, errors } = validateQuestionFile({ version: 1, questions });
  assert.deepEqual(errors, []);
  return ok;
};
const overview = async () => (await (await get(user, '/practice/overview')).json());
const mathCount = (o) => o.subjects.find((s) => s.code === 'math').questionsAvailable;

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  ({ importQuestions } = await import('../src/services/question-import.service.mjs'));
  ({ validateQuestionFile } = await import('../src/services/question-import.logic.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
  user = await makeUser('qb');
  mathTopic = (await pool.query(`SELECT t.name FROM topics t JOIN subjects s ON s.id = t.subject_id WHERE s.code = 'math' ORDER BY t.position LIMIT 1`)).rows[0].name;
});
after(async () => {
  if (skip) return;
  await pool.query(`DELETE FROM questions WHERE external_id LIKE $1`, [`${tag}-%`]);
  await new Promise((r) => server.close(r)); await pool.end();
});

test('practice overview requires a session', { skip }, async () => {
  assert.equal((await fetch(`${base}/api/v1/practice/overview`)).status, 401);
});

test('only verified questions are counted, and nothing but counts is returned', { skip }, async () => {
  const before = mathCount(await overview());
  const r = await importQuestions(load(q(1), q(2), q(3, { reviewStatus: 'draft', explanation: undefined })));
  assert.deepEqual(r, { created: 3, updated: 0, unchanged: 0 });
  const o = await overview();
  assert.equal(mathCount(o), before + 2);                       // the draft is not counted
  const raw = JSON.stringify(o);
  assert.ok(!/Test question|correct|explanation|options|stem/i.test(raw), 'overview must not expose question content or keys');
  assert.deepEqual(Object.keys(o.subjects[0]).sort(), ['chapters', 'code', 'demoQuestionsAvailable', 'name', 'questionsAvailable', 'topicsWithQuestions']);
});

test('re-importing is idempotent; a change updates the row and bumps content_version', { skip }, async () => {
  assert.deepEqual(await importQuestions(load(q(1))), { created: 0, updated: 0, unchanged: 1 });
  const version = async () => (await pool.query('SELECT content_version v FROM questions WHERE external_id = $1', [`${tag}-1`])).rows[0].v;
  assert.equal(await version(), 1);
  assert.deepEqual(await importQuestions(load(q(1, { correctOption: 4 }))), { created: 0, updated: 1, unchanged: 0 });
  assert.equal(await version(), 2);
  const key = await pool.query(`SELECT k.correct_position FROM question_answer_keys k JOIN questions x ON x.id = k.question_id WHERE x.external_id = $1`, [`${tag}-1`]);
  assert.equal(key.rows[0].correct_position, 4);
  // a status-only change does not count as a content change
  await importQuestions(load(q(1, { correctOption: 4, reviewStatus: 'draft', explanation: 'Because.' })));
  assert.equal(await version(), 2);
});

test('retiring a question removes it from the counts', { skip }, async () => {
  const before = mathCount(await overview());
  await pool.query(`UPDATE questions SET review_status = 'retired' WHERE external_id = $1`, [`${tag}-2`]);
  assert.equal(mathCount(await overview()), before - 1);
});

test('an unknown topic fails the whole import and writes nothing', { skip }, async () => {
  await assert.rejects(importQuestions(load(q(10), q(11, { topic: { subject: 'math', name: 'No such topic' } }))), /not found/);
  const left = await pool.query(`SELECT COUNT(*)::int n FROM questions WHERE external_id IN ($1,$2)`, [`${tag}-10`, `${tag}-11`]);
  assert.equal(left.rows[0].n, 0);
});

test('dry run reports counts but saves nothing', { skip }, async () => {
  assert.deepEqual(await importQuestions(load(q(20)), { dryRun: true }), { created: 1, updated: 0, unchanged: 0 });
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM questions WHERE external_id = $1`, [`${tag}-20`])).rows[0].n, 0);
});

test('the database itself rejects a previous-year question with no source', { skip }, async () => {
  const topic = (await pool.query(`SELECT t.id FROM topics t JOIN subjects s ON s.id=t.subject_id WHERE s.code='math' LIMIT 1`)).rows[0].id;
  await assert.rejects(pool.query(`INSERT INTO questions(external_id, topic_id, stem, source_kind) VALUES ($1,$2,'x','previous_year')`, [`${tag}-db`, topic]), /previous_year_has_source/);
});

test('demo questions are counted separately and never as real content', { skip }, async () => {
  const demo = (o) => o.subjects.find((x) => x.code === 'math').demoQuestionsAvailable;
  const before = await overview();
  await importQuestions(load(q(30, { source: { kind: 'demo' } })));
  const after = await overview();
  assert.equal(demo(after), demo(before) + 1);
  assert.equal(mathCount(after), mathCount(before));
  assert.equal(after.questionBank.demoQuestionsAvailable, before.questionBank.demoQuestionsAvailable + 1);
});

test('the shipped demo file is valid and every topic it names exists in the syllabus', { skip }, async () => {
  const { readFile } = await import('node:fs/promises');
  const file = JSON.parse(await readFile(new URL('../content/questions/demo-questions.json', import.meta.url), 'utf8'));
  const { questions, errors } = validateQuestionFile(file);
  assert.deepEqual(errors, []);
  assert.equal(questions.length, 30);
  assert.ok(questions.every((x) => x.sourceKind === 'demo' && x.reviewStatus === 'verified'));
  const topics = await pool.query(`SELECT s.code, t.name FROM topics t JOIN subjects s ON s.id = t.subject_id`);
  const known = new Set(topics.rows.map((r) => `${r.code}|${r.name}`));
  for (const x of questions) assert.ok(known.has(`${x.subject}|${x.topicName}`), `${x.externalId}: unknown topic ${x.topicName}`);
  const perSubject = Object.groupBy(questions, (x) => x.subject);
  assert.deepEqual(Object.keys(perSubject).sort(), ['chemistry', 'math', 'physics']);
});
