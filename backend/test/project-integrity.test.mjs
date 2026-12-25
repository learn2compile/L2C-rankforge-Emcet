import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

test('every file path referenced by an npm script exists', () => {
  const missing = [];
  for (const [name, command] of Object.entries(pkg.scripts)) {
    for (const match of command.matchAll(/(?:^|\s)((?:src|scripts|content|migrations|test)\/[\w./-]+\.(?:mjs|json|js))/g)) {
      if (!existsSync(resolve(root, match[1]))) missing.push(`${name}: ${match[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the shipped plans file is valid JSON at the path the scripts expect', () => {
  assert.ok(existsSync(resolve(root, 'content/plans/plans.json')));
  assert.ok(!existsSync(resolve(root, 'content/plans.json')), 'stray content/plans.json would be ignored by the scripts');
  JSON.parse(readFileSync(resolve(root, 'content/plans/plans.json'), 'utf8'));
});

test('migrations are numbered without gaps or duplicates', () => {
  const numbers = readdirSync(resolve(root, 'migrations')).filter((f) => f.endsWith('.sql')).map((f) => Number(f.slice(0, 3)));
  numbers.forEach((n, i) => assert.equal(n, i + 1));
});

test('.env.example documents every variable the config reads and holds no real secrets', () => {
  const example = readFileSync(resolve(root, '.env.example'), 'utf8');
  for (const name of ['PAYMENT_PROVIDER', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RATE_LIMIT_STORE', 'OAUTH_STATE_SECRET']) assert.match(example, new RegExp(`^${name}=`, 'm'));
  assert.doesNotMatch(example, /rzp_(live|test)_[A-Za-z0-9]{6,}/);
});

test('the real .env file is never part of the source tree being tested for shipping', () => {
  const ignore = readFileSync(resolve(root, '.gitignore'), 'utf8');
  assert.match(ignore, /^\.env$/m);
  assert.match(readFileSync(resolve(root, '.dockerignore'), 'utf8'), /^\.env$/m);
});
