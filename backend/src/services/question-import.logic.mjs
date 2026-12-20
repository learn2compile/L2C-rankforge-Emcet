// Pure validation of a question content file. No database access, so every rule is unit-testable.
//
// File shape (version 1):
// { "version": 1, "questions": [ {
//     "externalId": "math-matrices-0001",
//     "topic": { "subject": "math", "name": "Matrices" },
//     "stem": "…", "options": ["…", "…", "…", "…"], "correctOption": 2, "explanation": "…",
//     "difficulty": "easy|medium|hard",
//     "source": { "kind": "previous_year|rankforge_original|demo", "exam": "AP|TS", "year": 2023, "note": "…" },
//     "reviewStatus": "draft|verified" } ] }
// correctOption is the 1-based position of the correct option.

export const MAX_QUESTIONS_PER_FILE = 5000;
const SUBJECTS = ['math', 'physics', 'chemistry'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const SOURCE_KINDS = ['previous_year', 'rankforge_original', 'demo'];
const EXAMS = ['AP', 'TS'];
const REVIEW = ['draft', 'verified'];
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

export function validateQuestionFile(file, { currentYear = new Date().getFullYear(), allowDemo = true } = {}) {
  const errors = [];
  if (!file || typeof file !== 'object' || file.version !== 1) return { questions: [], errors: ['File must be an object with "version": 1.'] };
  if (!Array.isArray(file.questions) || !file.questions.length) return { questions: [], errors: ['"questions" must be a non-empty array.'] };
  if (file.questions.length > MAX_QUESTIONS_PER_FILE) return { questions: [], errors: [`At most ${MAX_QUESTIONS_PER_FILE} questions per file.`] };

  const seen = new Set();
  const questions = [];
  file.questions.forEach((q, i) => {
    const at = `questions[${i}]${q && typeof q.externalId === 'string' ? ` (${q.externalId})` : ''}`;
    const bad = (msg) => errors.push(`${at}: ${msg}`);
    if (!q || typeof q !== 'object') return bad('must be an object.');
    if (typeof q.externalId !== 'string' || !/^[A-Za-z0-9_.-]{3,64}$/.test(q.externalId)) bad('externalId must be 3-64 letters, digits, "_", "." or "-".');
    else if (seen.has(q.externalId)) bad('duplicate externalId in this file.');
    else seen.add(q.externalId);
    if (!SUBJECTS.includes(q.topic?.subject)) bad(`topic.subject must be one of ${SUBJECTS.join(', ')}.`);
    if (!text(q.topic?.name, 120)) bad('topic.name is required.');
    if (!text(q.stem, 5000)) bad('stem is required (max 5000 characters).');
    const options = q.options;
    if (!Array.isArray(options) || options.length < 2 || options.length > 6 || !options.every((o) => text(o, 1000))) bad('options must be 2-6 non-empty strings.');
    else if (new Set(options.map((o) => o.trim())).size !== options.length) bad('options must all be different.');
    if (!Number.isInteger(q.correctOption) || !Array.isArray(options) || q.correctOption < 1 || q.correctOption > options.length) bad('correctOption must be the 1-based position of an option.');
    if (q.explanation !== undefined && !text(q.explanation, 5000)) bad('explanation, when given, must be non-empty text (max 5000 characters).');
    if (q.difficulty !== undefined && !DIFFICULTIES.includes(q.difficulty)) bad(`difficulty must be one of ${DIFFICULTIES.join(', ')}.`);
    if (!REVIEW.includes(q.reviewStatus)) bad('reviewStatus must be "draft" or "verified".');
    const s = q.source;
    if (s?.kind === 'demo' && !allowDemo) bad('demo questions are not allowed here (use --allow-demo to load them on purpose).');
    else if (!s || !SOURCE_KINDS.includes(s.kind)) bad(`source.kind must be one of ${SOURCE_KINDS.join(', ')}.`);
    else {
      if (s.exam !== undefined && !EXAMS.includes(s.exam)) bad('source.exam must be AP or TS.');
      if (s.year !== undefined && (!Number.isInteger(s.year) || s.year < 1990 || s.year > currentYear + 1)) bad('source.year is out of range.');
      if (s.kind === 'previous_year' && (!s.exam || s.year === undefined)) bad('previous_year questions need source.exam and source.year.');
      if (s.note !== undefined && !text(s.note, 500)) bad('source.note, when given, must be non-empty text (max 500 characters).');
    }
    if (q.reviewStatus === 'verified' && !text(q.explanation, 5000)) bad('verified questions need an explanation.');
    questions.push({
      externalId: q.externalId, subject: q.topic?.subject, topicName: q.topic?.name?.trim(), stem: q.stem?.trim(),
      options: Array.isArray(options) ? options.map((o) => (typeof o === 'string' ? o.trim() : o)) : [], correctOption: q.correctOption,
      explanation: q.explanation?.trim() ?? null, difficulty: q.difficulty ?? null,
      sourceKind: s?.kind, sourceExam: s?.exam ?? null, sourceYear: s?.year ?? null, sourceNote: s?.note?.trim() ?? null, reviewStatus: q.reviewStatus,
    });
  });
  return { questions: errors.length ? [] : questions, errors };
}
