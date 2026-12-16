// Pure study-plan rules (no database access) so they can be unit-tested.
export const STUDY_TIMEZONE = 'Asia/Kolkata';
export const XP_PER_LEVEL = 500;
export const BONUS = { xp: 20, minutes: 15, questions: 5, maxPerDay: 3 };
export const GOAL_LIMITS = { minutes: { min: 15, max: 600 }, questions: { min: 5, max: 300 } };

export const STAGES = [
  { key: 'foundation', title: 'Build Your Foundation', description: 'Strengthen fundamental concepts across Mathematics, Physics and Chemistry.', tasks: 18 },
  { key: 'core', title: 'Complete Core Concepts', description: 'Work through important chapters and understand the concepts behind each question.', tasks: 24 },
  { key: 'practice', title: 'Practice Like a Pro', description: 'Improve speed and accuracy with chapter-wise practice and timed questions.', tasks: 30 },
  { key: 'mock', title: 'Mock Test Champion', description: 'Attempt full-length mock tests and analyze your performance.', tasks: 15 },
  { key: 'ready', title: 'Exam Ready!', description: 'Complete revision and prepare confidently for your EAPCET exam.', tasks: 10 },
];

export const WEEKLY_RHYTHM = [
  { day: 'MON', subjectCode: 'math', subject: 'Maths', focus: 'Calculus' },
  { day: 'TUE', subjectCode: 'physics', subject: 'Physics', focus: 'Mechanics' },
  { day: 'WED', subjectCode: 'chemistry', subject: 'Chemistry', focus: 'Organic' },
  { day: 'THU', subjectCode: 'math', subject: 'Maths', focus: 'Algebra' },
  { day: 'FRI', subjectCode: 'physics', subject: 'Physics', focus: 'Electricity' },
  { day: 'SAT', subjectCode: 'chemistry', subject: 'Chemistry', focus: 'Physical' },
  { day: 'SUN', subjectCode: 'revision', subject: 'Revision', focus: 'Weekly recap' },
];

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const parse = (iso) => new Date(`${iso}T00:00:00Z`);

export function addDays(iso, days) {
  const date = parse(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function mondayOf(iso) {
  const dow = parse(iso).getUTCDay(); // 0 = Sunday
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

export function computeLevel(totalXp) {
  const total = Math.max(0, Math.floor(totalXp));
  const xpIntoLevel = total % XP_PER_LEVEL;
  return { total, level: Math.floor(total / XP_PER_LEVEL) + 1, xpPerLevel: XP_PER_LEVEL, xpIntoLevel, xpToNextLevel: XP_PER_LEVEL - xpIntoLevel };
}

/** Consecutive active days ending today; if today has no activity yet, the streak is still alive through yesterday. */
export function computeStreak(activeDates, today) {
  const active = activeDates instanceof Set ? activeDates : new Set(activeDates);
  let cursor = active.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (active.has(cursor)) { streak += 1; cursor = addDays(cursor, -1); }
  return streak;
}

export function buildWeek(activeDates, today) {
  const active = activeDates instanceof Set ? activeDates : new Set(activeDates);
  const monday = mondayOf(today);
  return DAY_NAMES.map((name, index) => {
    const iso = addDays(monday, index);
    return { name, iso, date: Number(iso.slice(8, 10)), completed: active.has(iso), isToday: iso === today };
  });
}

/** Stages fill in order; a "learning task" is one completed mission. */
export function computeStages(completedTotal) {
  let remaining = Math.max(0, completedTotal);
  let currentAssigned = false;
  return STAGES.map((stage) => {
    const done = Math.min(stage.tasks, remaining);
    remaining -= done;
    let status = 'locked';
    if (done >= stage.tasks) status = 'completed';
    else if (!currentAssigned) { status = 'current'; currentAssigned = true; }
    return { key: stage.key, title: stage.title, description: stage.description, tasks: stage.tasks, done, status };
  });
}

export function validateGoals(body) {
  const fieldErrors = {};
  const read = (value, { min, max }, key, label) => {
    const number = Number(value);
    if (value === undefined || value === null || value === '' || !Number.isInteger(number) || number < min || number > max) {
      fieldErrors[key] = `${label} must be a whole number between ${min} and ${max}.`;
      return null;
    }
    return number;
  };
  const dailyMinutes = read(body?.dailyMinutes, GOAL_LIMITS.minutes, 'dailyMinutes', 'Study time');
  const dailyQuestions = read(body?.dailyQuestions, GOAL_LIMITS.questions, 'dailyQuestions', 'Question target');
  return { value: { dailyMinutes, dailyQuestions }, fieldErrors };
}
