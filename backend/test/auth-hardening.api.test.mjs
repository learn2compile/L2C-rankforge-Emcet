import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL not set';
const scrypt = promisify(scryptCb);
const csrf = 'test-csrf-token';
let server, base, pool, sec, resolveGoogleUser;
const created = { users: [], phones: [] };

before(async () => {
  sec = await import('../src/utils/security.mjs');
  if (skip) return;
  process.env.DATABASE_URL = url; process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db/pool.mjs'));
  ({ resolveGoogleUser } = await import('../src/services/google-link.service.mjs'));
  const { app } = await import('../src/app.mjs');
  server = app.listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (skip) return;
  await pool.query('DELETE FROM login_events WHERE user_id = ANY($1::uuid[]) OR user_id IS NULL', [created.users]);
  await pool.query('DELETE FROM sessions WHERE user_id = ANY($1::uuid[])', [created.users]);
  await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [created.users]);
  await pool.query('DELETE FROM phone_otps WHERE phone = ANY($1::text[])', [created.phones]);
  await new Promise((r) => server.close(r)); await pool.end();
});

const post = (path, body, ip = '10.0.0.1') => fetch(`${base}/api/v1/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `rf_csrf=${csrf}`, 'x-csrf-token': csrf, 'x-forwarded-for': ip }, body: JSON.stringify(body) });
const uniq = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
async function legacyHash(password) { // exactly what the app stored before this change: N=16384
  const salt = randomBytes(16).toString('hex');
  return `scrypt$16384$8$1$${salt}$${Buffer.from(await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 })).toString('hex')}`;
}
async function makeUser({ hash, verified = true, label = 'hard' }) {
  const email = `${label}-${uniq()}@example.com`;
  const r = await pool.query('INSERT INTO users(name,email,email_verified_at,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [label, email, verified ? new Date() : null, hash]);
  created.users.push(r.rows[0].id); return { id: r.rows[0].id, email };
}

test('new password hashes use the OWASP minimum, and older weaker hashes are recognised', async () => {
  const fresh = await sec.hashPassword('Correct-horse-9');
  assert.match(fresh, /^scrypt\$131072\$8\$1\$/);
  assert.equal(sec.passwordNeedsRehash(fresh), false);
  const old = await legacyHash('Correct-horse-9');
  assert.equal(sec.passwordNeedsRehash(old), true);
  assert.equal(await sec.verifyPassword('Correct-horse-9', old), true, 'old hashes must still verify');
  assert.equal(await sec.verifyPassword('wrong', old), false);
  assert.equal(sec.passwordNeedsRehash('garbage'), true);
});

test('hash work is capped to a few at a time but all of them finish', async () => {
  const hashes = await Promise.all(Array.from({ length: 6 }, (_, i) => sec.hashPassword(`pw-${i}-long-enough`)));
  assert.equal(new Set(hashes).size, 6);
});

test('signing in with an old hash works, upgrades the stored hash, and the new hash works too', { skip }, async () => {
  const pw = 'Passw0rd!long';
  const user = await makeUser({ hash: await legacyHash(pw) });
  const res = await post('/login', { email: user.email, password: pw });
  assert.equal(res.status, 200);
  const stored = (await pool.query('SELECT password_hash FROM users WHERE id=$1', [user.id])).rows[0].password_hash;
  assert.match(stored, /^scrypt\$131072\$/);
  assert.equal((await post('/login', { email: user.email, password: pw })).status, 200);
  assert.equal((await post('/login', { email: user.email, password: 'nope-nope-nope' })).status, 401);
  assert.equal((await pool.query('SELECT password_hash FROM users WHERE id=$1', [user.id])).rows[0].password_hash, stored, 'a wrong password changes nothing');
});

test('every sign-in attempt is logged, and unknown accounts leave only a hash', { skip }, async () => {
  const user = await makeUser({ hash: await sec.hashPassword('Passw0rd!long') });
  await post('/login', { email: user.email, password: 'Passw0rd!long' });
  await post('/login', { email: user.email, password: 'bad-password-1' });
  const ghost = `ghost-${uniq()}@example.com`;
  await post('/login', { email: ghost, password: 'bad-password-1' });
  const rows = (await pool.query('SELECT outcome, method, ip_address FROM login_events WHERE user_id=$1 ORDER BY id', [user.id])).rows;
  assert.deepEqual(rows.map((r) => r.outcome), ['success', 'invalid_credentials']);
  assert.equal(rows[0].method, 'password');
  const unknown = await pool.query('SELECT * FROM login_events WHERE identifier_hash=$1', [sec.sha256(`login:${ghost}`)]);
  assert.equal(unknown.rowCount, 1); assert.equal(unknown.rows[0].user_id, null);
  const dump = JSON.stringify((await pool.query('SELECT * FROM login_events ORDER BY id DESC LIMIT 20')).rows);
  assert.ok(!dump.includes(ghost) && !dump.includes('bad-password-1'), 'no raw email or password in the log');
});

test('an unverified email is logged as such and cannot sign in', { skip }, async () => {
  const user = await makeUser({ hash: await sec.hashPassword('Passw0rd!long'), verified: false });
  assert.equal((await post('/login', { email: user.email, password: 'Passw0rd!long' })).status, 403);
  assert.equal((await pool.query(`SELECT 1 FROM login_events WHERE user_id=$1 AND outcome='email_not_verified'`, [user.id])).rowCount, 1);
});

test('codes are limited per phone number, not just per address', { skip }, async () => {
  const phone = `98${String(Date.now()).slice(-8)}`; const e164 = `+91${phone}`; created.phones.push(e164);
  assert.equal((await post('/otp/start', { phone }, '10.1.0.1')).status, 202);
  const tooSoon = await post('/otp/start', { phone }, '10.1.0.2'); // a different address, same number
  assert.equal(tooSoon.status, 429); assert.equal((await tooSoon.json()).error.code, 'OTP_TOO_SOON');
  await pool.query(`UPDATE phone_otps SET created_at = NOW() - INTERVAL '10 minutes' WHERE phone=$1`, [e164]);
  for (let i = 0; i < 4; i++) await pool.query(`INSERT INTO phone_otps(phone, code_hash, expires_at, created_at) VALUES ($1,'x',NOW() + INTERVAL '5 minutes', NOW() - INTERVAL '20 minutes')`, [e164]);
  const capped = await post('/otp/start', { phone }, '10.1.0.3');
  assert.equal(capped.status, 429); assert.equal((await capped.json()).error.code, 'OTP_LIMIT_REACHED');
});

test('Google sign-in cannot inherit a password planted on an unverified account (pre-hijack)', { skip }, async () => {
  const victim = await makeUser({ hash: await sec.hashPassword('Attacker-chosen-1'), verified: false, label: 'prehijack' });
  const attackerSession = await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,NOW() + INTERVAL '1 day') RETURNING id`, [victim.id, sec.sha256(`atk-${uniq()}`)]);
  const user = await resolveGoogleUser({ sub: `sub-${uniq()}`, email: victim.email, name: 'Victim' });
  assert.equal(user.id, victim.id); assert.ok(user.email_verified_at); assert.equal(user.password_hash, null, "the attacker's password is gone");
  assert.ok((await pool.query('SELECT revoked_at FROM sessions WHERE id=$1', [attackerSession.rows[0].id])).rows[0].revoked_at, "the attacker's session is ended");
});

test('Google sign-in keeps the password of an account whose email was already verified', { skip }, async () => {
  const owner = await makeUser({ hash: await sec.hashPassword('Real-owner-pw-1'), verified: true });
  const user = await resolveGoogleUser({ sub: `sub-${uniq()}`, email: owner.email, name: 'Owner' });
  assert.equal(user.id, owner.id); assert.ok(user.password_hash);
});

test('a different Google identity with the same email is refused, and disabled accounts too', { skip }, async () => {
  const sub = `sub-${uniq()}`;
  const u = await makeUser({ hash: null }); await pool.query('UPDATE users SET google_sub=$1 WHERE id=$2', [sub, u.id]);
  assert.ok(await resolveGoogleUser({ sub, email: u.email, name: 'x' }));
  assert.equal(await resolveGoogleUser({ sub: `other-${uniq()}`, email: u.email, name: 'x' }), null);
  await pool.query(`UPDATE users SET status='disabled' WHERE id=$1`, [u.id]);
  assert.equal(await resolveGoogleUser({ sub, email: u.email, name: 'x' }), null);
});

test('a brand-new Google user is created verified', { skip }, async () => {
  const email = `newg-${uniq()}@example.com`;
  const user = await resolveGoogleUser({ sub: `sub-${uniq()}`, email, name: 'New G' });
  created.users.push(user.id); assert.ok(user.email_verified_at); assert.equal(user.password_hash, null);
});

test('the database connection has a statement timeout so runaway queries are cut off', { skip }, async () => {
  const { rows } = await pool.query('SHOW statement_timeout');
  assert.equal(rows[0].statement_timeout, '15s');
});
