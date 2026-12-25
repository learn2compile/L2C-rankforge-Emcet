import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const csrf = 'test-csrf-token';
const tag = `bk${Date.now().toString(36)}`;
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
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]); // bookmarks and sessions cascade
  await pool.query(`DELETE FROM questions WHERE external_id LIKE $1`, [`${tag}-%`]);
  await pool.query('DELETE FROM subjects WHERE code = $1', [subjectCode]);
  await new Promise((r) => server.close(r)); await pool.end();
});


const start = async (u, body = { count: 3, topicId }) => (await json(await call(u, 'POST', '/sessions', body)));
const qid = (session, i = 0) => session.questions[i].questionId;

test('bookmark endpoints need a session', { skip }, async () => {
  assert.equal((await fetch(`${base}/api/v1/practice/bookmarks`)).status, 401);
});

test('a student can save and remove a question they have seen, and saving twice is harmless', { skip }, async () => {
  const u = await makeUser('basic'); const s = await start(u); const id = qid(s);
  assert.equal(s.questions[0].bookmarked, false);
  const first = await call(u, 'POST', '/bookmarks', { questionId: id }); assert.equal(first.status, 201);
  assert.equal((await call(u, 'POST', '/bookmarks', { questionId: id })).status, 201);
  const list = await json(await call(u, 'GET', '/bookmarks'));
  assert.equal(list.total, 1); assert.equal(list.bookmarks[0].questionId, id); assert.ok(list.bookmarks[0].stem.startsWith('Stem'));
  const reloaded = await json(await call(u, 'GET', `/sessions/${s.session.id}`));
  assert.equal(reloaded.questions.find((q) => q.questionId === id).bookmarked, true);
  assert.deepEqual(await json(await call(u, 'DELETE', `/bookmarks/${id}`)), { questionId: id, bookmarked: false });
  assert.equal((await json(await call(u, 'GET', '/bookmarks'))).total, 0);
  assert.equal((await call(u, 'DELETE', `/bookmarks/${id}`)).status, 200, 'removing something not saved is harmless');
});

test('the bookmark list never carries options, answer keys or explanations', { skip }, async () => {
  const u = await makeUser('nokeys'); const s = await start(u);
  await call(u, 'POST', '/bookmarks', { questionId: qid(s) });
  const body = JSON.stringify(await json(await call(u, 'GET', '/bookmarks')));
  assert.ok(!/correct|explanation|options|Because/i.test(body), body);
});

test('a student cannot save a question they have never been shown, or one that does not exist', { skip }, async () => {
  const a = await makeUser('seen'); const b = await makeUser('unseen');
  const s = await start(a, { count: 3, topicId });
  const draftId = (await pool.query(`SELECT id FROM questions WHERE external_id = $1`, [`${tag}-draft`])).rows[0].id;
  assert.equal((await call(b, 'POST', '/bookmarks', { questionId: qid(s) })).status, 404, 'unseen question');
  assert.equal((await call(a, 'POST', '/bookmarks', { questionId: Number(draftId) })).status, 404, 'a draft was never shown');
  assert.equal((await call(a, 'POST', '/bookmarks', { questionId: 999999999 })).status, 404);
});

test('bad question ids are rejected, including injection strings', { skip }, async () => {
  const u = await makeUser('badid');
  for (const bad of ['abc', -1, 0, 1.5, null, undefined, "1; DROP TABLE users", {}, []]) assert.equal((await call(u, 'POST', '/bookmarks', { questionId: bad })).status, 422, JSON.stringify(bad));
  assert.equal((await call(u, 'DELETE', '/bookmarks/abc')).status, 422);
  assert.equal((await pool.query('SELECT to_regclass($1) AS t', ['users'])).rows[0].t, 'users');
});

test('bookmarks are private to each student', { skip }, async () => {
  const a = await makeUser('own-a'); const b = await makeUser('own-b');
  const sa = await start(a); const sb = await start(b, { count: 3, topicId });
  await call(a, 'POST', '/bookmarks', { questionId: qid(sa) });
  assert.equal((await json(await call(b, 'GET', '/bookmarks'))).total, 0);
  const shared = sb.questions.find((q) => q.questionId === qid(sa));
  if (shared) { await call(b, 'DELETE', `/bookmarks/${shared.questionId}`); assert.equal((await json(await call(a, 'GET', '/bookmarks'))).total, 1, "B cannot remove A's bookmark"); }
});

test('the bookmark list pages newest first', { skip }, async () => {
  const u = await makeUser('paging'); const s = await start(u, { count: 5, topicId });
  for (let i = 0; i < 5; i++) await call(u, 'POST', '/bookmarks', { questionId: qid(s, i) });
  const p1 = await json(await call(u, 'GET', '/bookmarks?limit=2&page=1')); const p3 = await json(await call(u, 'GET', '/bookmarks?limit=2&page=3'));
  assert.equal(p1.total, 5); assert.equal(p1.bookmarks.length, 2); assert.equal(p3.bookmarks.length, 1);
  assert.equal(p1.bookmarks[0].questionId, qid(s, 4));
});

test('saved questions are marked in a submitted review too', { skip }, async () => {
  const u = await makeUser('review'); const s = await start(u);
  await call(u, 'POST', '/bookmarks', { questionId: qid(s, 1) });
  const done = await json(await call(u, 'POST', `/sessions/${s.session.id}/submit`));
  assert.equal(done.questions[1].bookmarked, true); assert.equal(done.questions[0].bookmarked, false);
});

test('there is a cap on saved questions: a new one is refused at the cap, an already-saved one is not', { skip }, async () => {
  const u = await makeUser('cap'); const s = await start(u, { count: 5, topicId });
  const { addBookmark } = await import('../src/services/bookmark.service.mjs');
  for (let i = 0; i < 3; i++) await addBookmark(u.id, qid(s, i), 3);
  await assert.rejects(addBookmark(u.id, qid(s, 3), 3), (e) => e.status === 409 && e.code === 'BOOKMARK_LIMIT');
  assert.deepEqual(await addBookmark(u.id, qid(s, 0), 3), { questionId: qid(s, 0), bookmarked: true });
  assert.equal((await json(await call(u, 'GET', '/bookmarks'))).total, 3);
});
