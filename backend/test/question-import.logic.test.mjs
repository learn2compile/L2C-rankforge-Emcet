import test from 'node:test';
import assert from 'node:assert/strict';
import { validateQuestionFile } from '../src/services/question-import.logic.mjs';

const good = (over = {}) => ({
  externalId: 'math-matrices-0001', topic: { subject: 'math', name: 'Matrices' }, stem: 'Which is true?',
  options: ['a', 'b', 'c', 'd'], correctOption: 2, explanation: 'Because.', difficulty: 'easy',
  source: { kind: 'rankforge_original' }, reviewStatus: 'verified', ...over,
});
const file = (...questions) => ({ version: 1, questions });
const errorsFor = (over) => validateQuestionFile(file(good(over)), { currentYear: 2026 }).errors;

test('a valid file passes and is normalised', () => {
  const r = validateQuestionFile(file(good({ stem: '  Which is true?  ' })));
  assert.deepEqual(r.errors, []);
  assert.equal(r.questions[0].stem, 'Which is true?');
  assert.equal(r.questions[0].correctOption, 2);
  assert.equal(r.questions[0].sourceExam, null);
});

test('structural problems are reported', () => {
  assert.match(validateQuestionFile(null).errors[0], /version/);
  assert.match(validateQuestionFile({ version: 2, questions: [] }).errors[0], /version/);
  assert.match(validateQuestionFile({ version: 1, questions: [] }).errors[0], /non-empty/);
});

test('options and the answer key are checked', () => {
  assert.ok(errorsFor({ options: ['a'] }).some((e) => /options must be 2-6/.test(e)));
  assert.ok(errorsFor({ options: ['a', 'a'] }).some((e) => /different/.test(e)));
  assert.ok(errorsFor({ options: ['a', ' '] }).some((e) => /options must be 2-6/.test(e)));
  assert.ok(errorsFor({ correctOption: 0 }).some((e) => /correctOption/.test(e)));
  assert.ok(errorsFor({ correctOption: 5 }).some((e) => /correctOption/.test(e)));
  assert.ok(errorsFor({ correctOption: '2' }).some((e) => /correctOption/.test(e)));
});

test('previous-year questions must say exactly where they come from', () => {
  assert.ok(errorsFor({ source: { kind: 'previous_year' } }).some((e) => /need source.exam and source.year/.test(e)));
  assert.ok(errorsFor({ source: { kind: 'previous_year', exam: 'KA', year: 2022 } }).some((e) => /AP or TS/.test(e)));
  assert.ok(errorsFor({ source: { kind: 'previous_year', exam: 'AP', year: 1900 } }).some((e) => /out of range/.test(e)));
  assert.deepEqual(errorsFor({ source: { kind: 'previous_year', exam: 'TS', year: 2023, note: 'Shift 1' } }), []);
});

test('verified questions need an explanation; drafts do not', () => {
  assert.ok(errorsFor({ explanation: undefined }).some((e) => /verified questions need an explanation/.test(e)));
  assert.deepEqual(errorsFor({ explanation: undefined, reviewStatus: 'draft' }), []);
});

test('identifiers and subjects are checked, and duplicates are rejected', () => {
  assert.ok(errorsFor({ externalId: 'a b' }).some((e) => /externalId/.test(e)));
  assert.ok(errorsFor({ topic: { subject: 'biology', name: 'x' } }).some((e) => /topic.subject/.test(e)));
  const dup = validateQuestionFile(file(good(), good()));
  assert.ok(dup.errors.some((e) => /duplicate/.test(e)));
  assert.deepEqual(dup.questions, []); // nothing is returned when anything is wrong
});

test('demo questions are accepted by default and refused when allowDemo is false', () => {
  const demo = good({ source: { kind: 'demo', note: 'dev only' } });
  assert.deepEqual(validateQuestionFile(file(demo)).errors, []);
  const refused = validateQuestionFile(file(demo), { allowDemo: false });
  assert.ok(refused.errors.some((e) => /demo questions are not allowed/.test(e)));
  assert.deepEqual(refused.questions, []);
});
