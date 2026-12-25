import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildMilestones, percent, pickNextAction, pickRecommendation } from '../src/services/dashboard.logic.mjs';

test('accuracy is null until there are enough answers', () => {
  assert.equal(percent(4, 9), null);
  assert.equal(percent(8, 10), 80);
  assert.equal(percent(0, 0), null);
});
test('recommendation picks the weakest judged subject and is null without history', () => {
  assert.equal(pickRecommendation([{ code: 'math', name: 'Mathematics', accuracyPercent: null, answered: 3 }]), null);
  const r = pickRecommendation([{ code: 'math', name: 'Mathematics', accuracyPercent: 80, answered: 20 }, { code: 'physics', name: 'Physics', accuracyPercent: 55, answered: 12 }]);
  assert.equal(r.subjectCode, 'physics');
  assert.match(r.reason, /55%/);
});
test('milestones cap progress and mark reached ones', () => {
  const m = buildMilestones({ streak: 7, accuracyPercent: null, topicsCompleted: 3 });
  assert.equal(m[0].reached, true); assert.equal(m[0].current, 5);
  assert.equal(m[1].current, 0); assert.equal(m[1].reached, false);
  assert.equal(m[2].current, 3);
});
test('next action prefers missions, then a topic in progress, then practice', () => {
  assert.equal(pickNextAction({ missionsPending: 2, practiceAnswered: 0, continueTopic: { id: 1, name: 'x' } }).kind, 'missions');
  assert.equal(pickNextAction({ missionsPending: 0, practiceAnswered: 0, continueTopic: { id: 4, name: 'Limits' } }).route, '/learn/topics/4');
  assert.equal(pickNextAction({ missionsPending: 0, practiceAnswered: 0, continueTopic: null }).label, 'Try your first practice set');
});

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const csrf = 'test-csrf-token';
let server, base, pool, sha256;

async function makeUser(label) {
  const raw = `sess-${label}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const u = await pool.query(`INSERT INTO users(name,email,email_verified_at) VALUES ($1,$2,NOW()) RETURNING id`, [`Asha Rao ${label}`, `dash-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`]);
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day')`, [u.rows[0].id, sha256(raw)]);
  return { id: u.rows[0].id, cookie: `rf_session=${raw}; rf_csrf=${csrf}` };
}
const get = (u) => fetch(`${base}/api/v1/dashboard`, { headers: u ? { cookie: u.cookie } : {} });

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs'));
  ({ sha256 } = await import('../src/utils/security.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (skip) return; await new Promise((r) => server.close(r)); await pool.end(); });

test('dashboard needs a session', { skip }, async () => assert.equal((await get(null)).status, 401));

test('a brand-new student sees zeros and no invented analytics', { skip }, async () => {
  const u = await makeUser('new');
  const res = await get(u);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const { dashboard: d } = await res.json();
  assert.equal(d.student.firstName, 'Asha');
  assert.equal(d.xp.total, 0); assert.equal(d.streak, 0);
  assert.equal(d.stats.questionsAnswered, 0); assert.equal(d.stats.accuracyPercent, null);
  assert.equal(d.stats.topicsCompleted, 0);
  assert.equal(d.missions.items.length, 3); assert.equal(d.missions.pending, 3);
  assert.equal(d.subjects.length, 3);
  assert.ok(d.subjects.every((s) => s.accuracyPercent === null && s.progressPercent === 0));
  assert.equal(d.recommendation, null); assert.equal(d.lastPractice, null); assert.equal(d.continueLearning, null);
  assert.equal(d.mockTests.available, false);
  assert.equal(d.nextAction.kind, 'missions');
  assert.doesNotMatch(JSON.stringify(d), /answerKey|correctOption|correct_option|explanation/i, 'no answer data in the dashboard');
});

test('real activity shows up: completed mission XP, topic progress and per-student isolation', { skip }, async () => {
  const a = await makeUser('a'); const b = await makeUser('b');
  const { dashboard: before } = await (await get(a)).json();
  const mission = before.missions.items[0];
  const hdr = { cookie: a.cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' };
  await fetch(`${base}/api/v1/study-plan/missions/${mission.id}/start`, { method: 'POST', headers: hdr });
  const done = await fetch(`${base}/api/v1/study-plan/missions/${mission.id}/complete`, { method: 'POST', headers: { cookie: a.cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' } });
  assert.equal(done.status, 200);
  const topic = (await pool.query('SELECT id FROM topics ORDER BY id LIMIT 1')).rows[0].id;
  await pool.query(`INSERT INTO topic_progress(user_id, topic_id, status) VALUES ($1,$2,'in_progress')`, [a.id, topic]);
  const { dashboard: d } = await (await get(a)).json();
  assert.equal(d.xp.total, mission.xp);
  assert.equal(d.missions.completed, 1);
  assert.ok(d.streak >= 1);
  assert.ok(d.continueLearning, 'an in-progress topic becomes the continue card');
  const { dashboard: other } = await (await get(b)).json();
  assert.equal(other.xp.total, 0, 'another student is unaffected');
});

test('submitted practice gives accuracy only once there are enough answers', { skip }, async () => {
  const u = await makeUser('p');
  const topic = (await pool.query(`SELECT t.id, s.code FROM topics t JOIN subjects s ON s.id = t.subject_id ORDER BY t.id LIMIT 1`)).rows[0];
  const qs = (await pool.query(`SELECT id, content_version FROM questions WHERE topic_id = $1 ORDER BY id LIMIT 10`, [topic.id])).rows;
  if (qs.length < 3) return; // not enough seeded questions in this database
  const session = (await pool.query(
    `INSERT INTO practice_sessions(user_id, topic_id, total_questions, status, submitted_at, correct_count, incorrect_count, unanswered_count, score_percent)
     VALUES ($1,$2,$3,'submitted',NOW(),$3,0,0,100) RETURNING id`, [u.id, topic.id, qs.length])).rows[0].id;
  for (const [i, q] of qs.entries()) await pool.query(`INSERT INTO practice_session_questions(session_id, position, question_id, content_version, selected_position, is_correct) VALUES ($1,$2,$3,$4,1,true)`, [session, i + 1, q.id, q.content_version]);
  const { dashboard: d } = await (await get(u)).json();
  assert.equal(d.stats.questionsAnswered, qs.length);
  assert.equal(d.stats.practiceSessions, 1);
  assert.equal(d.lastPractice.total, qs.length);
  assert.equal(d.stats.accuracyPercent, qs.length >= 10 ? 100 : null);
});
