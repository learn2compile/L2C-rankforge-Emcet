import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, buildWeek, computeLevel, computeStages, computeStreak, mondayOf, validateGoals, XP_PER_LEVEL } from '../src/services/study-plan.logic.mjs';

test('date helpers work on ISO days', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(mondayOf('2026-12-14'), '2026-12-14'); // Monday
  assert.equal(mondayOf('2026-12-20'), '2026-12-14'); // Sunday belongs to the Monday-based week
});

test('level maths', () => {
  assert.deepEqual(computeLevel(0), { total: 0, level: 1, xpPerLevel: XP_PER_LEVEL, xpIntoLevel: 0, xpToNextLevel: XP_PER_LEVEL });
  const l = computeLevel(XP_PER_LEVEL + 120);
  assert.equal(l.level, 2); assert.equal(l.xpIntoLevel, 120); assert.equal(l.xpToNextLevel, XP_PER_LEVEL - 120);
});

test('streak counts consecutive days and survives an inactive today', () => {
  const days = ['2026-12-11', '2026-12-12', '2026-12-13'];
  assert.equal(computeStreak(days, '2026-12-14'), 3);           // today not studied yet
  assert.equal(computeStreak([...days, '2026-12-14'], '2026-12-14'), 4);
  assert.equal(computeStreak(days, '2026-12-16'), 0);           // missed a day
  assert.equal(computeStreak(['2026-12-10', '2026-12-12', '2026-12-13'], '2026-12-13'), 2); // gap breaks it
  assert.equal(computeStreak([], '2026-12-14'), 0);
});

test('week strip is Monday-based and flags today', () => {
  const week = buildWeek(['2026-12-14', '2026-12-15'], '2026-12-16');
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((d) => d.name), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(week[0].completed, true); assert.equal(week[2].isToday, true); assert.equal(week[3].completed, false);
});

test('stages fill in order with exactly one current stage', () => {
  assert.deepEqual(computeStages(0).map((s) => s.status), ['current', 'locked', 'locked', 'locked', 'locked']);
  const s = computeStages(18 + 5);
  assert.deepEqual(s.map((x) => x.status), ['completed', 'current', 'locked', 'locked', 'locked']);
  assert.equal(s[1].done, 5);
  assert.ok(computeStages(10_000).every((x) => x.status === 'completed'));
});

test('goal validation enforces integer bounds', () => {
  assert.deepEqual(validateGoals({ dailyMinutes: 120, dailyQuestions: 40 }).fieldErrors, {});
  const bad = validateGoals({ dailyMinutes: 5, dailyQuestions: 'abc' });
  assert.ok(bad.fieldErrors.dailyMinutes && bad.fieldErrors.dailyQuestions);
  assert.ok(validateGoals({}).fieldErrors.dailyMinutes);
  assert.ok(validateGoals({ dailyMinutes: 60.5, dailyQuestions: 20 }).fieldErrors.dailyMinutes);
});
