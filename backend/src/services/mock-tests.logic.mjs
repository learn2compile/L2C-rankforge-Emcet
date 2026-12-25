// Pure rules for mock tests: validation of definitions, scoring and deadlines. No database access.

export const SCORING_POLICY_VERSION = 1;
export const SUBMIT_GRACE_MS = 5_000; // network delay allowance for the last answer sent just before time runs out

export function validateMocks(file) {
  const errors = []; const mocks = [];
  const seen = new Set();
  if (!file || !Array.isArray(file.mocks)) return { errors: ['The file needs a "mocks" array.'], mocks };
  for (const [i, m] of file.mocks.entries()) {
    const at = `mocks[${i}]${m?.code ? ` (${m.code})` : ''}`;
    if (!/^[a-z0-9-]{3,60}$/.test(m?.code ?? '')) errors.push(`${at}: code must be 3-60 lowercase letters, digits or dashes.`);
    if (seen.has(m?.code)) errors.push(`${at}: duplicate code.`); seen.add(m?.code);
    if (!m?.title || m.title.length > 160) errors.push(`${at}: title is required (max 160).`);
    if (!['AP', 'TS', 'ANY'].includes(m?.exam)) errors.push(`${at}: exam must be AP, TS or ANY.`);
    if (!Number.isInteger(m?.durationMinutes) || m.durationMinutes < 5 || m.durationMinutes > 300) errors.push(`${at}: durationMinutes must be 5-300.`);
    if (!(m?.marksCorrect > 0)) errors.push(`${at}: marksCorrect must be above 0.`);
    if (!(m?.marksIncorrect >= 0)) errors.push(`${at}: marksIncorrect must be 0 or more (it is subtracted).`);
    if (!Array.isArray(m?.sections) || !m.sections.length) errors.push(`${at}: sections are required.`);
    else {
      const subjects = new Set();
      for (const s of m.sections) {
        if (!/^[a-z0-9_-]{2,20}$/.test(s?.subject ?? '') || !Number.isInteger(s?.questions) || s.questions < 1 || s.questions > 100) errors.push(`${at}: each section needs a subject code and 1-100 questions.`);
        if (subjects.has(s?.subject)) errors.push(`${at}: subject ${s.subject} appears twice.`); subjects.add(s?.subject);
      }
    }
    if (m?.isOfficialPattern && m.allowDemo) errors.push(`${at}: an official-pattern paper must not allow demo questions.`);
    if (!errors.some((e) => e.startsWith(at))) mocks.push(m);
  }
  return { errors, mocks };
}

/** Scores answers. `rows` are { subject, selected, correctPosition }. Unanswered earns and loses nothing. */
export function scoreAttempt(rows, policy) {
  const bySubject = new Map();
  let correct = 0; let incorrect = 0; let unanswered = 0;
  for (const r of rows) {
    const bucket = bySubject.get(r.subject) ?? { subject: r.subject, total: 0, correct: 0, incorrect: 0, unanswered: 0 };
    bucket.total += 1;
    if (r.selected === null || r.selected === undefined) { unanswered += 1; bucket.unanswered += 1; }
    else if (r.selected === r.correctPosition) { correct += 1; bucket.correct += 1; }
    else { incorrect += 1; bucket.incorrect += 1; }
    bySubject.set(r.subject, bucket);
  }
  const marks = (c, w) => Math.round((c * policy.marksCorrect - w * policy.marksIncorrect) * 100) / 100;
  return {
    correct, incorrect, unanswered, score: marks(correct, incorrect), maxScore: Math.round(rows.length * policy.marksCorrect * 100) / 100,
    subjects: [...bySubject.values()].map((b) => ({ ...b, score: marks(b.correct, b.incorrect), maxScore: Math.round(b.total * policy.marksCorrect * 100) / 100 })),
  };
}

export const deadlineFor = (startedAt, durationMinutes) => new Date(new Date(startedAt).getTime() + durationMinutes * 60_000);
export const isPastDeadline = (deadlineAt, now = Date.now()) => now > new Date(deadlineAt).getTime() + SUBMIT_GRACE_MS;

/** Experience for a finished mock: a base for completing it plus a point per correct answer, capped. */
export const mockXp = ({ answered, correct }) => (answered > 0 ? Math.min(10 + correct, 200) : 0);
