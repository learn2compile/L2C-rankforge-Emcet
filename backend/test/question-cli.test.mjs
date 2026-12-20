// Runs the real command line against temporary files. The validate-only path needs no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const cli = new URL('../src/scripts/import-questions.mjs', import.meta.url).pathname;
const q = (id, over = {}) => ({ externalId: id, topic: { subject: 'math', name: 'Integration' }, stem: `Stem ${id}`, options: ['a', 'b'], correctOption: 1, source: { kind: 'rankforge_original' }, reviewStatus: 'draft', ...over });
const exec = (args, env = {}) => run(process.execPath, [cli, ...args], { env: { ...process.env, ...env }, cwd: process.cwd() }).then((r) => ({ code: 0, out: r.stdout + r.stderr }), (e) => ({ code: e.code, out: (e.stdout ?? '') + (e.stderr ?? '') }));

test('validate-only checks every file in a folder, including duplicates across files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qcli-'));
  try {
    await writeFile(join(dir, 'a.json'), JSON.stringify({ version: 1, questions: [q('cli-a-1'), q('shared-id')] }));
    await writeFile(join(dir, 'b.json'), JSON.stringify({ version: 1, questions: [q('cli-b-1')] }));
    const ok = await exec([dir, '--validate-only']);
    assert.equal(ok.code, 0); assert.match(ok.out, /3 question\(s\) in 2 file\(s\) are valid/);
    await writeFile(join(dir, 'c.json'), JSON.stringify({ version: 1, questions: [q('shared-id')] }));
    const dup = await exec([dir, '--validate-only']);
    assert.equal(dup.code, 1); assert.match(dup.out, /already used in/);
    await writeFile(join(dir, 'd.json'), '{ not json');
    const broken = await exec([dir, '--validate-only']);
    assert.match(broken.out, /not valid JSON/); assert.match(broken.out, /Nothing was imported/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('demo files are refused in production unless --allow-demo is given', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qcli-'));
  try {
    await writeFile(join(dir, 'demo.json'), JSON.stringify({ version: 1, questions: [q('cli-demo-1', { source: { kind: 'demo' } })] }));
    const refused = await exec([dir, '--validate-only'], { NODE_ENV: 'production' });
    assert.equal(refused.code, 1); assert.match(refused.out, /demo questions are not allowed/);
    assert.equal((await exec([dir, '--validate-only', '--allow-demo'], { NODE_ENV: 'production' })).code, 0);
    assert.equal((await exec([dir, '--validate-only'], { NODE_ENV: 'development' })).code, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the shipped content folder validates and bad usage exits with code 2', async () => {
  const shipped = await exec(['content/questions', '--validate-only']);
  assert.equal(shipped.code, 0); assert.match(shipped.out, /30 question\(s\)/);
  assert.equal((await exec([])).code, 2);
  assert.equal((await exec(['x.json', '--nonsense'])).code, 2);
});
