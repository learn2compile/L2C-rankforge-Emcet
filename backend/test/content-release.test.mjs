// Content release tests. The importer deactivates the starter syllabus, so the database tests run in a throw-away database
// created next to TEST_DATABASE_URL and dropped afterwards. Validator tests need no database.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateReleaseDir } from '../src/content/release-validator.mjs';

const SOURCE = new URL('../content/rankforge-content', import.meta.url).pathname;
const url = process.env.TEST_DATABASE_URL;
const csrf = 'test-csrf-token';
const copies = [];
const readJ = async (p) => JSON.parse(await readFile(p, 'utf8'));
const writeJ = (p, o) => writeFile(p, `${JSON.stringify(o, null, 2)}\n`);
async function copyRelease() { const dir = await mkdtemp(join(tmpdir(), 'rfrel-')); await cp(SOURCE, dir, { recursive: true }); copies.push(dir); return dir; }
after(async () => { for (const d of copies) await rm(d, { recursive: true, force: true }); });

test('the shipped release passes technical validation with the expected counts', async () => {
  const r = await validateReleaseDir(SOURCE);
  assert.deepEqual(r.errors, []);
  assert.equal(r.stats.questions, 240); assert.equal(r.stats.activeChapters, 12); assert.equal(r.stats.mockTests, 3);
  assert.deepEqual(r.stats.bySubject, { MATHEMATICS: 80, PHYSICS: 80, CHEMISTRY: 80 });
});

test('public question files never contain answers or explanations', async () => {
  const q = await readJ(join(SOURCE, 'questions/mathematics/m04.json'));
  for (const item of q.questions) { assert.ok(!('correctIndex' in item)); assert.ok(!('explanation' in item)); assert.equal(item.options.length, 4); }
});

const breakers = {
  'missing answer key': async (d) => { const f = join(d, 'answer-keys/physics/p02.json'); const j = await readJ(f); j.answerKeys.pop(); await writeJ(f, j); return /missing answer key/; },
  'orphan answer key': async (d) => { const f = join(d, 'answer-keys/physics/p02.json'); const j = await readJ(f); j.answerKeys.push({ questionId: 'rf-physics-p02-q999', correctIndex: 0, explanation: 'x' }); await writeJ(f, j); return /orphan answer key/; },
  'correctIndex out of range': async (d) => { const f = join(d, 'answer-keys/physics/p02.json'); const j = await readJ(f); j.answerKeys[0].correctIndex = 4; await writeJ(f, j); return /correctIndex must be 0, 1, 2 or 3/; },
  'duplicate options': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.questions[0].options[1] = j.questions[0].options[0]; await writeJ(f, j); return /options must all be different/; },
  'three options': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.questions[0].options.pop(); await writeJ(f, j); return /exactly four options/; },
  'duplicate id': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.questions[1].id = j.questions[0].id; await writeJ(f, j); return /duplicate question id/; },
  'empty statement': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.questions[0].text = '  '; await writeJ(f, j); return /question text is empty/; },
  'empty explanation': async (d) => { const f = join(d, 'answer-keys/physics/p02.json'); const j = await readJ(f); j.answerKeys[0].explanation = ''; await writeJ(f, j); return /explanation is empty/; },
  'invalid difficulty': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.questions[0].difficulty = 'EXTREME'; await writeJ(f, j); return /difficulty must be/; },
  'unknown chapter': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.chapter.id = 'P99'; await writeJ(f, j); return /not listed in chapters.json/; },
  'answer leaked into a public file': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.questions[0].correctIndex = 1; await writeJ(f, j); return /must not appear in a public question file/; },
  'release id mismatch': async (d) => { const f = join(d, 'questions/physics/p02.json'); const j = await readJ(f); j.contentRelease = 'other'; await writeJ(f, j); return /does not match the release/; },
  'mock references a missing question': async (d) => { const f = join(d, 'mock-tests/demo-mock-test-001.json'); const j = await readJ(f); j.sections[0].questionIds[0] = 'nope-123'; await writeJ(f, j); return /references unknown question/; },
  'mock lists a question twice': async (d) => { const f = join(d, 'mock-tests/demo-mock-test-001.json'); const j = await readJ(f); j.sections[0].questionIds[1] = j.sections[0].questionIds[0]; await writeJ(f, j); return /listed more than once/; },
  'mock total is wrong': async (d) => { const f = join(d, 'mock-tests/demo-mock-test-001.json'); const j = await readJ(f); j.totalQuestions = 31; await writeJ(f, j); return /totalQuestions is 31/; },
  'mock question in the wrong subject section': async (d) => { const f = join(d, 'mock-tests/demo-mock-test-001.json'); const j = await readJ(f); const a = j.sections[0].questionIds; j.sections[0].questionIds = [j.sections[1].questionIds[0], ...a.slice(1)]; await writeJ(f, j); return /question placed in the MATHEMATICS section/; },
  'approved release with an unapproved question': async (d) => { const f = join(d, 'metadata/content-manifest.json'); const j = await readJ(f); j.academicApprovalStatus = 'APPROVED'; await writeJ(f, j); return /not APPROVED but the release is marked APPROVED/; },
  'invalid JSON': async (d) => { await writeFile(join(d, 'questions/physics/p02.json'), '{ nope'); return /not valid JSON/; },
  'manifest count wrong': async (d) => { const f = join(d, 'metadata/content-manifest.json'); const j = await readJ(f); j.questionCount = 241; await writeJ(f, j); return /questionCount 241/; },
  'editorial wording': async (d) => { const f = join(d, 'answer-keys/physics/p02.json'); const j = await readJ(f); j.answerKeys[0].explanation = 'Wait, that is wrong.'; await writeJ(f, j); return /editorial wording/; },
};
for (const [name, breakIt] of Object.entries(breakers)) {
  test(`validator catches: ${name}`, async () => {
    const dir = await copyRelease(); const pattern = await breakIt(dir);
    const r = await validateReleaseDir(dir);
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => pattern.test(e)), `expected ${pattern}, got ${r.errors.slice(0, 3).join(' | ')}`);
  });
}

// ---- database tests -------------------------------------------------------------------------------------------------
const skip = url ? false : 'TEST_DATABASE_URL not set';
let admin, pool, app, server, base, importRelease, ContentError, sha256, mapQuestion, dbName;
const tag = `ct${Date.now().toString(36)}`;
const cookieFor = async (label) => {
  const raw = `sess-${label}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [label, `${tag}-${label}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  return `rf_session=${raw}; rf_csrf=${csrf}`;
};
const api = (cookie, method, path, body) => fetch(`${base}/api/v1${path}`, { method, headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf }, body: body ? JSON.stringify(body) : undefined });

before(async () => {
  if (skip) return;
  const pg = (await import('pg')).default;
  const target = new URL(url); dbName = `rf_ct_${Date.now().toString(36)}`;
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  target.pathname = `/${dbName}`;
  const migrate = spawnSync(process.execPath, [new URL('../src/db/migrate.mjs', import.meta.url).pathname], { env: { ...process.env, DATABASE_URL: target.toString(), NODE_ENV: 'test' }, encoding: 'utf8' });
  assert.equal(migrate.status, 0, migrate.stderr);
  process.env.DATABASE_URL = target.toString(); process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs')); ({ sha256 } = await import('../src/utils/security.mjs'));
  ({ importRelease, ContentError, mapQuestion } = await import('../src/services/content-release.service.mjs'));
  ({ app } = await import('../src/app.mjs'));
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r)); await pool.end();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`); await admin.end();
});

test('status mapping: development content is demo, unreviewed production content stays draft, key is 1-based', { skip }, () => {
  const base = { id: 'x-1', text: 't', options: ['a', 'b', 'c', 'd'], topic: 'T', difficulty: 'EASY', questionOrigin: 'GENERATED', tags: [] };
  const ch = { id: 'M04', subject: 'MATHEMATICS' }; const key = { correctIndex: 2, explanation: 'e' };
  const dev = mapQuestion({ ...base, name: 'n', verificationStatus: 'UNVERIFIED', contentStatus: 'DEVELOPMENT' }, { chapter: ch, key, releaseId: 'r' });
  assert.equal(dev.sourceKind, 'demo'); assert.equal(dev.reviewStatus, 'verified'); assert.equal(dev.correctOption, 3);
  const prod = mapQuestion({ ...base, name: 'n', verificationStatus: 'UNVERIFIED', contentStatus: 'PRODUCTION' }, { chapter: ch, key, releaseId: 'r' });
  assert.equal(prod.sourceKind, 'rankforge_original'); assert.equal(prod.reviewStatus, 'draft');
  assert.equal(mapQuestion({ ...base, name: 'n', verificationStatus: 'APPROVED', contentStatus: 'PRODUCTION' }, { chapter: ch, key, releaseId: 'r' }).reviewStatus, 'verified');
  assert.equal(mapQuestion({ ...base, name: 'n', verificationStatus: 'REJECTED', contentStatus: 'PRODUCTION' }, { chapter: ch, key, releaseId: 'r' }).reviewStatus, 'retired');
});

test('import, dry run, re-import and replacement keep the data consistent', { skip }, async () => {
  // a legacy demo question on the starter syllabus must be retired by the first release
  const topic = (await pool.query(`SELECT t.id FROM topics t JOIN subjects s ON s.id=t.subject_id WHERE s.code='math' ORDER BY t.id LIMIT 1`)).rows[0].id;
  await pool.query(`INSERT INTO questions(external_id, topic_id, stem, difficulty, source_kind, review_status) VALUES ('legacy-demo-1',$1,'old','easy','demo','verified')`, [topic]);

  const dry = await importRelease(SOURCE, { dryRun: true });
  assert.equal(dry.summary.created, 240);
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM questions WHERE content_release IS NOT NULL`)).rows[0].n, 0, 'dry run must write nothing');

  const first = (await importRelease(SOURCE)).summary;
  assert.deepEqual([first.created, first.updated, first.unchanged], [240, 0, 0]);
  assert.equal(first.retired, 1);
  assert.equal((await pool.query(`SELECT review_status FROM questions WHERE external_id='legacy-demo-1'`)).rows[0].review_status, 'retired');
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM chapters WHERE is_active`)).rows[0].n, 12);

  const again = (await importRelease(SOURCE)).summary;
  assert.deepEqual([again.created, again.updated, again.unchanged, again.retired], [0, 0, 240, 0]);

  // replacement: change one question, remove one, add one
  const dir = await copyRelease();
  const qf = join(dir, 'questions/physics/p02.json'); const kf = join(dir, 'answer-keys/physics/p02.json');
  const q = await readJ(qf); const k = await readJ(kf);
  const changedId = q.questions[2].id; const removedId = q.questions[19].id;
  q.questions[2].text = `${q.questions[2].text} (reworded)`;
  const removed = q.questions.pop(); k.answerKeys = k.answerKeys.filter((a) => a.questionId !== removed.id);
  const added = { ...q.questions[0], id: 'rf-physics-p02-q021', name: 'Added later', text: 'A new question added in a later release', options: ['one', 'two', 'three', 'four'], difficulty: 'MEDIUM' };
  q.questions.push(added); k.answerKeys.push({ questionId: added.id, correctIndex: 3, explanation: 'Because four.' });
  await writeJ(qf, q); await writeJ(kf, k);
  const mf = join(dir, 'metadata/content-manifest.json'); const m = await readJ(mf); m.releaseId = 'rankforge-development-002'; await writeJ(mf, m);
  // release id must be consistent everywhere
  const { readdir } = await import('node:fs/promises');
  // the new release drops the two full-length mocks (every question is used by one of them, so a question can only disappear with them)
  for (const f of await readdir(join(dir, 'mock-tests'))) if (f.startsWith('rf-demo-full-mock-')) await rm(join(dir, 'mock-tests', f));
  for (const p of ['metadata/chapters.json', 'metadata/subjects.json', 'metadata/syllabus.json', 'mock-tests/demo-mock-test-001.json', 'mock-tests/demo-mock-test-001-answer-key.json']) {
    const j = await readJ(join(dir, p)); if ('contentRelease' in j) { j.contentRelease = 'rankforge-development-002'; await writeJ(join(dir, p), j); }
  }
  for (const sub of ['questions', 'answer-keys']) for (const subj of ['mathematics', 'physics', 'chemistry']) {
    for (const f of await readdir(join(dir, sub, subj))) { const p = join(dir, sub, subj, f); const j = await readJ(p); j.contentRelease = 'rankforge-development-002'; await writeJ(p, j); }
  }
  const swap = await validateReleaseDir(dir);
  assert.deepEqual(swap.errors.filter((e) => !/mock/i.test(e)), []);
  // the removed question was part of nothing in the mock? make sure the mock stays valid by checking; if it referenced it, the validator says so
  const second = await importRelease(dir).then((r) => r.summary, (e) => e);
  if (second instanceof ContentError) assert.fail(second.problems.join('\n'));
  assert.equal(second.created, 1); assert.equal(second.retired, 1);
  assert.equal((await pool.query(`SELECT is_active FROM mock_test_definitions WHERE code='rf-demo-full-mock-001'`)).rows[0].is_active, false, 'a mock missing from the new release is switched off');
  assert.ok(second.updated >= 1);
  const row = async (id) => (await pool.query(`SELECT review_status, content_version, content_release, stem FROM questions WHERE external_id=$1`, [id])).rows[0];
  assert.match((await row(changedId)).stem, /reworded/); assert.equal((await row(changedId)).content_version, 2);
  assert.equal((await row(removedId)).review_status, 'retired');
  assert.equal((await row(added.id)).review_status, 'verified');
  assert.equal((await pool.query(`SELECT COUNT(*)::int n FROM content_releases`)).rows[0].n, 3);
  // restoring the original release brings the retired question and the full mocks back
  await importRelease(SOURCE);
  assert.equal((await pool.query(`SELECT is_active FROM mock_test_definitions WHERE code='rf-demo-full-mock-001'`)).rows[0].is_active, true);
  assert.equal((await row(removedId)).review_status, 'verified');
});

test('a broken release changes nothing', { skip }, async () => {
  const before = (await pool.query(`SELECT COUNT(*)::int n, COALESCE(SUM(content_version),0)::int v FROM questions`)).rows[0];
  const dir = await copyRelease();
  const f = join(dir, 'answer-keys/chemistry/c01.json'); const j = await readJ(f); j.answerKeys[0].correctIndex = 9; await writeJ(f, j);
  await assert.rejects(importRelease(dir), (e) => e instanceof ContentError && e.problems.some((p) => /correctIndex/.test(p)));
  const after = (await pool.query(`SELECT COUNT(*)::int n, COALESCE(SUM(content_version),0)::int v FROM questions`)).rows[0];
  assert.deepEqual(after, before);
});

test('practice serves the imported questions, by chapter, without answers; production never shows development content', { skip }, async () => {
  const cookie = await cookieFor('learner');
  const overview = await (await api(cookie, 'GET', '/practice/overview')).json();
  const math = overview.subjects.find((s) => s.code === 'math');
  assert.equal(math.demoQuestionsAvailable, 80); assert.equal(math.questionsAvailable, 0);
  assert.equal(math.chapters.length, 4); assert.equal(math.chapters[0].code, 'M04'); assert.equal(math.chapters[0].demoQuestionsAvailable, 20);
  assert.ok(!JSON.stringify(overview).includes('correct'));
  // development content needs the demo switch
  assert.equal((await api(cookie, 'POST', '/practice/sessions', { count: 5, chapterId: math.chapters[0].id })).status, 409);
  const res = await api(cookie, 'POST', '/practice/sessions', { count: 10, chapterId: math.chapters[0].id, includeDemo: true });
  assert.equal(res.status, 201);
  const session = await res.json(); const text = JSON.stringify(session);
  assert.ok(!/correctPosition|correctIndex|explanation/.test(text), 'answers must not be sent while practising');
  const items = session.questions ?? session.session?.questions;
  assert.equal(items.length, 10);
  assert.ok(items.every((x) => x.options.length === 4));
  assert.ok(items.every((x) => /Complex|Modulus|Roots|Locus|Algebra/.test(x.topic)), 'questions must come from chapter M04');
  // starter topics are hidden now
  const syllabus = (await (await api(cookie, 'GET', '/syllabus/subjects/math')).json()).subject;
  assert.deepEqual(syllabus.chapters.map((c) => c.name).sort(), ['Complex Numbers', 'Differentiation', 'Permutations and Combinations', 'Quadratic Expressions and Theory of Equations']);
});

test('the demo mock test uses exactly its 30 listed questions and grades them on the server', { skip }, async () => {
  const cookie = await cookieFor('mocker');
  const list = await (await api(cookie, 'GET', '/mock-tests')).json();
  const t = list.tests.find((x) => x.code === 'rf-demo-mock-001');
  assert.ok(t); assert.equal(t.totalQuestions, 30); assert.equal(t.startable, true); assert.equal(t.isOfficialPattern, false);
  const started = await api(cookie, 'POST', '/mock-tests/rf-demo-mock-001/attempts');
  assert.equal(started.status, 201, await started.clone().text());
  const attempt = await started.json(); const text = JSON.stringify(attempt);
  assert.ok(!/correctPosition|correctIndex|explanation/.test(text));
  const spec = await readJ(join(SOURCE, 'mock-tests/demo-mock-test-001.json'));
  const listed = new Set(spec.sections.flatMap((s) => s.questionIds));
  const picked = (await pool.query(`SELECT q.external_id FROM mock_attempt_questions maq JOIN questions q ON q.id=maq.question_id WHERE maq.attempt_id=$1`, [(attempt.attempt ?? attempt).id])).rows.map((r) => r.external_id);
  assert.equal(picked.length, 30); assert.deepEqual(new Set(picked), listed);
});

test('if a fixed mock question is retired the mock reports it is unavailable instead of failing', { skip }, async () => {
  const id = (await readJ(join(SOURCE, 'mock-tests/demo-mock-test-001.json'))).sections[0].questionIds[0];
  await pool.query(`UPDATE questions SET review_status='retired' WHERE external_id=$1`, [id]);
  const cookie = await cookieFor('mocker2');
  const t = (await (await api(cookie, 'GET', '/mock-tests')).json()).tests.find((x) => x.code === 'rf-demo-mock-001');
  assert.equal(t.startable, false); assert.match(t.unavailableReason, /of this paper|available/);
  const res = await api(cookie, 'POST', '/mock-tests/rf-demo-mock-001/attempts');
  assert.equal(res.status, 409);
  await pool.query(`UPDATE questions SET review_status='verified' WHERE external_id=$1`, [id]);
});

test('a later mock test file is imported, listed, started and graded without code changes', { skip }, async () => {
  const dir = await copyRelease();
  const pick = async (sub, chapter, n) => (await readJ(join(dir, 'questions', sub, `${chapter}.json`))).questions.slice(0, n).map((q) => q.id);
  const sections = [
    { id: 'MATHEMATICS', name: 'Mathematics', questionCount: 4, questionIds: await pick('mathematics', 'm05', 4) },
    { id: 'PHYSICS', name: 'Physics', questionCount: 4, questionIds: await pick('physics', 'p04', 4) },
    { id: 'CHEMISTRY', name: 'Chemistry', questionCount: 4, questionIds: await pick('chemistry', 'c05', 4) },
  ];
  const mock = { schemaVersion: '1.0', contentRelease: 'rankforge-development-001', id: 'rf-demo-mock-002', title: 'Second test with negative marking', description: 'Added in a later file.', testType: 'DEVELOPMENT_DEMO', status: 'DEVELOPMENT', exam: ['AP_EAPCET'], durationMinutes: 20, totalQuestions: 12, totalMarks: 12, markingScheme: { correct: 1, incorrect: 0.25, unanswered: 0 }, instructions: ['Read each question carefully.'], sections };
  const keys = [];
  for (const s of sections) for (const id of s.questionIds) {
    const chapter = id.split('-')[2]; const f = await readJ(join(dir, 'answer-keys', s.id.toLowerCase(), `${chapter}.json`));
    keys.push(f.answerKeys.find((k) => k.questionId === id));
  }
  await writeJ(join(dir, 'mock-tests/demo-mock-test-002.json'), mock);
  await writeJ(join(dir, 'mock-tests/demo-mock-test-002-answer-key.json'), { schemaVersion: '1.0', contentRelease: 'rankforge-development-001', mockId: 'rf-demo-mock-002', answerKeys: keys });
  const r = await importRelease(dir); assert.equal(r.summary.mockTests, 4);

  const cookie = await cookieFor('mocker3');
  const list = (await (await api(cookie, 'GET', '/mock-tests')).json()).tests;
  const t = list.find((x) => x.code === 'rf-demo-mock-002'); assert.ok(t); assert.equal(t.exam, 'AP'); assert.equal(t.marksIncorrect, 0.25); assert.equal(t.totalQuestions, 12); assert.equal(t.startable, true);
  const detail = await (await api(cookie, 'GET', '/mock-tests/rf-demo-mock-002')).json();
  assert.deepEqual(detail.instructions, ['Read each question carefully.']);

  const started = await (await api(cookie, 'POST', '/mock-tests/rf-demo-mock-002/attempts')).json();
  const id = started.attempt.id; assert.equal(started.questions.length, 12);
  // answer 3 correctly, 2 wrongly (the keys are read from the files, never from the API)
  const keyById = new Map(keys.map((k) => [k.questionId, k.correctIndex + 1]));
  const rows = (await pool.query(`SELECT maq.position, q.external_id FROM mock_attempt_questions maq JOIN questions q ON q.id=maq.question_id WHERE maq.attempt_id=$1 ORDER BY maq.position`, [id])).rows;
  let n = 0;
  for (const row of rows.slice(0, 5)) {
    const correct = keyById.get(row.external_id); const pickPos = n < 3 ? correct : (correct % 4) + 1; n += 1;
    assert.equal((await api(cookie, 'PUT', `/mock-tests/attempts/${id}/answers`, { position: row.position, selectedPosition: pickPos })).status, 200);
  }
  const done = await (await api(cookie, 'POST', `/mock-tests/attempts/${id}/submit`)).json();
  assert.equal(done.result.correct, 3); assert.equal(done.result.incorrect, 2); assert.equal(done.result.unanswered, 7);
  assert.equal(done.result.score, 2.5); assert.equal(done.result.maxScore, 12);
  assert.ok(done.questions.every((q) => q.correctPosition >= 1 && typeof q.explanation === 'string'));
  // a release that drops the second test switches it off instead of breaking
  await importRelease(SOURCE);
  const after = (await (await api(cookie, 'GET', '/mock-tests')).json()).tests.map((x) => x.code);
  assert.ok(!after.includes('rf-demo-mock-002')); assert.ok(after.includes('rf-demo-mock-001'));
  assert.equal((await api(cookie, 'GET', `/mock-tests/attempts/${id}`)).status, 200, 'past attempts stay readable');
});

test('the full-length mock follows the EAPCET pattern: 160 questions, 80/40/40, 180 minutes, +1 and no negative marking', { skip }, async () => {
  const cookie = await cookieFor('examinee');
  const t = (await (await api(cookie, 'GET', '/mock-tests')).json()).tests.find((x) => x.code === 'rf-demo-full-mock-001');
  assert.ok(t); assert.equal(t.totalQuestions, 160); assert.equal(t.durationMinutes, 180); assert.equal(t.marksCorrect, 1); assert.equal(t.marksIncorrect, 0);
  assert.equal(t.isOfficialPattern, true); assert.equal(t.usesDemoQuestions, true); assert.deepEqual(t.sections.map((s) => s.questions), [80, 40, 40]);
  const started = await (await api(cookie, 'POST', '/mock-tests/rf-demo-full-mock-001/attempts')).json();
  const id = started.attempt.id;
  assert.equal(started.questions.length, 160); assert.deepEqual(started.attempt.sections.map((s) => [s.name, s.to - s.from + 1]), [['Mathematics', 80], ['Physics', 40], ['Chemistry', 40]]);
  assert.ok(started.questions.every((q) => q.visited === false && q.selectedPosition === null));
  assert.equal(new Set(started.questions.map((q) => q.questionId)).size, 160);

  // visiting a question changes only "visited"
  const v = await (await api(cookie, 'PUT', `/mock-tests/attempts/${id}/answers`, { position: 5, visited: true })).json();
  assert.deepEqual(v, { position: 5, selectedPosition: null, markedForReview: false, visited: true });
  // answering or flagging also counts as a visit
  const a = await (await api(cookie, 'PUT', `/mock-tests/attempts/${id}/answers`, { position: 6, selectedPosition: 2, markedForReview: true })).json();
  assert.equal(a.visited, true); assert.equal(a.markedForReview, true);
  assert.equal((await api(cookie, 'PUT', `/mock-tests/attempts/${id}/answers`, { position: 7, visited: 'yes' })).status, 422);

  // leaving the window is recorded and shown back, but never changes the attempt
  for (const kind of ['tab_hidden', 'fullscreen_exit']) assert.equal((await api(cookie, 'POST', `/mock-tests/attempts/${id}/events`, { kind })).status, 200);
  assert.equal((await api(cookie, 'POST', `/mock-tests/attempts/${id}/events`, { kind: 'bogus' })).status, 422);
  const resumed = await (await api(cookie, 'GET', `/mock-tests/attempts/${id}`)).json();
  assert.equal(resumed.attempt.windowEvents, 2); assert.equal(resumed.attempt.status, 'in_progress');
  assert.equal(resumed.questions[4].visited, true); assert.equal(resumed.questions[5].selectedPosition, 2);
  // starting again resumes the same attempt
  assert.equal((await api(cookie, 'POST', '/mock-tests/rf-demo-full-mock-001/attempts')).status, 200);
  // another student cannot touch it
  const other = await cookieFor('intruder');
  assert.equal((await api(other, 'POST', `/mock-tests/attempts/${id}/events`, { kind: 'tab_hidden' })).status, 404);

  // submit with 1 answer: 1 mark, no negative marking even for a wrong answer
  const keyFile = await readJ(join(SOURCE, 'answer-keys', 'mathematics', 'm04.json'));
  const done = await (await api(cookie, 'POST', `/mock-tests/attempts/${id}/submit`)).json();
  assert.equal(done.result.maxScore, 160); assert.equal(done.result.score, done.result.correct); assert.ok(done.result.score <= 1);
  assert.equal(done.result.incorrect + done.result.correct, 1); assert.equal(done.attempt.windowEvents, 2); assert.ok(keyFile.answerKeys.length > 0);
  assert.equal((await api(cookie, 'POST', `/mock-tests/attempts/${id}/events`, { kind: 'tab_hidden' })).status, 200);
  assert.equal((await (await api(cookie, 'GET', `/mock-tests/attempts/${id}`)).json()).attempt.windowEvents, 2, 'events after submission are ignored');
});
