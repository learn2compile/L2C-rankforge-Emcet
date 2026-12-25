// Technical validation of a RankForge content release (see content/rankforge-content/documentation/json-schema.md).
// Standalone: uses only Node built-ins, no database, no paid service. A copy of this file ships inside the dataset
// as tools/validate-content.mjs so the content can be checked before it is ever loaded into the application.
//
// IMPORTANT: this proves the files are well formed and consistent. It does NOT prove a question is academically correct.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SUBJECT_IDS = ['MATHEMATICS', 'PHYSICS', 'CHEMISTRY'];
export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];
export const VERIFICATION = ['UNVERIFIED', 'REVIEWED', 'APPROVED', 'REJECTED'];
export const CONTENT_STATUS = ['DEVELOPMENT', 'PRODUCTION'];
export const ORIGINS = ['GENERATED', 'ADAPTED', 'IMPORTED'];
export const QUESTION_TYPES = ['MCQ_SINGLE'];
export const EXAMS = ['AP_EAPCET', 'TS_EAPCET'];
export const CHAPTER_STATUS = ['ACTIVE', 'PLANNED', 'RETIRED'];
export const SCHEMA_VERSION = '1.0';
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,79}$/;
const CHAPTER_ID_RE = /^[A-Z][0-9]{2,3}$/;
const EDITORIAL = /\b(actually|wait,|correction:|recheck|previous answer was wrong|let me re)/i;
const nonEmpty = (v, max = 20000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const SUBJECT_DIR = { MATHEMATICS: 'mathematics', PHYSICS: 'physics', CHEMISTRY: 'chemistry' };

async function readJson(file, problems) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) {
    problems.push(error.code === 'ENOENT' ? `${file}: file is missing.` : `${file}: not valid JSON (${error.message}).`); return null;
  }
}
async function jsonFiles(dir) {
  try { return (await readdir(dir)).filter((n) => n.toLowerCase().endsWith('.json')).sort().map((n) => join(dir, n)); } catch { return []; }
}
const mathBalanced = (s) => (s.match(/\\\(/g) ?? []).length === (s.match(/\\\)/g) ?? []).length && (s.match(/\\\[/g) ?? []).length === (s.match(/\\\]/g) ?? []).length;

/** Reads every file of a release folder. Returns parsed data plus any read/syntax problems. */
export async function loadRelease(dir) {
  const errors = [];
  const data = { dir, manifest: null, subjects: null, chapters: null, syllabus: null, questionFiles: [], keyFiles: [], mock: null, mockKey: null };
  data.manifest = await readJson(join(dir, 'metadata', 'content-manifest.json'), errors);
  data.subjects = await readJson(join(dir, 'metadata', 'subjects.json'), errors);
  data.chapters = await readJson(join(dir, 'metadata', 'chapters.json'), errors);
  data.syllabus = await readJson(join(dir, 'metadata', 'syllabus.json'), errors);
  for (const subject of Object.values(SUBJECT_DIR)) {
    for (const file of await jsonFiles(join(dir, 'questions', subject))) { const json = await readJson(file, errors); if (json) data.questionFiles.push({ file, subjectDir: subject, json }); }
    for (const file of await jsonFiles(join(dir, 'answer-keys', subject))) { const json = await readJson(file, errors); if (json) data.keyFiles.push({ file, subjectDir: subject, json }); }
  }
  const mocks = await jsonFiles(join(dir, 'mock-tests'));
  data.mocks = []; data.mockKeys = [];
  for (const file of mocks) { const json = await readJson(file, errors); if (!json) continue; (file.endsWith('-answer-key.json') ? data.mockKeys : data.mocks).push({ file, json }); }
  return { data, errors };
}

export function validateData({ data, errors: readErrors }) {
  const errors = [...readErrors]; const warnings = [];
  const err = (m) => errors.push(m); const warn = (m) => warnings.push(m);
  const { manifest, chapters, subjects } = data;
  const releaseId = manifest?.releaseId;
  if (!manifest) err('metadata/content-manifest.json is required.');
  else {
    if (!nonEmpty(releaseId, 80)) err('content-manifest.json: releaseId is required.');
    if (manifest.schemaVersion !== SCHEMA_VERSION) err(`content-manifest.json: schemaVersion must be "${SCHEMA_VERSION}".`);
    if (!CONTENT_STATUS.includes(manifest.contentStatus)) err(`content-manifest.json: contentStatus must be one of ${CONTENT_STATUS.join(', ')}.`);
    if (!['NOT_REVIEWED', 'IN_REVIEW', 'APPROVED'].includes(manifest.academicApprovalStatus)) err('content-manifest.json: academicApprovalStatus must be NOT_REVIEWED, IN_REVIEW or APPROVED.');
  }

  // subjects
  const subjectSet = new Set();
  if (!subjects || !Array.isArray(subjects.subjects) || !subjects.subjects.length) err('metadata/subjects.json needs a non-empty "subjects" array.');
  else for (const s of subjects.subjects) {
    if (!SUBJECT_IDS.includes(s?.id)) err(`subjects.json: invalid subject id "${s?.id}". Use ${SUBJECT_IDS.join(', ')}.`); else subjectSet.add(s.id);
    if (!/^[a-z]{3,12}$/.test(s?.code ?? '')) err(`subjects.json: ${s?.id} needs a lowercase "code" (the application subject code).`);
    if (!nonEmpty(s?.name, 80)) err(`subjects.json: ${s?.id} needs a name.`);
  }

  // chapters
  const chapterById = new Map(); const topicOwner = new Map();
  if (!chapters || !Array.isArray(chapters.chapters) || !chapters.chapters.length) err('metadata/chapters.json needs a non-empty "chapters" array.');
  else {
    if (chapters.contentRelease !== releaseId) err(`chapters.json: contentRelease "${chapters.contentRelease}" does not match the manifest release "${releaseId}".`);
    for (const c of chapters.chapters) {
      const at = `chapters.json (${c?.id ?? '?'})`;
      if (!CHAPTER_ID_RE.test(c?.id ?? '')) { err(`${at}: id must look like M01, P12 or C03.`); continue; }
      if (chapterById.has(c.id)) { err(`${at}: duplicate chapter id.`); continue; }
      chapterById.set(c.id, c);
      if (!subjectSet.has(c.subject)) err(`${at}: unknown subject "${c.subject}".`);
      else if (c.subject[0] !== c.id[0] && !(c.subject === 'MATHEMATICS' && c.id[0] === 'M')) err(`${at}: id prefix does not match subject ${c.subject}.`);
      if (c.code !== c.id) err(`${at}: code must equal id.`);
      if (!nonEmpty(c.name, 160)) err(`${at}: name is required.`);
      if (!Array.isArray(c.exam) || !c.exam.length || !c.exam.every((e) => EXAMS.includes(e))) err(`${at}: exam must list AP_EAPCET and/or TS_EAPCET.`);
      if (!nonEmpty(c.syllabusVersion, 80)) err(`${at}: syllabusVersion is required.`);
      if (!Number.isInteger(c.displayOrder) || c.displayOrder < 1) err(`${at}: displayOrder must be a positive integer.`);
      if (!CHAPTER_STATUS.includes(c.status)) err(`${at}: status must be one of ${CHAPTER_STATUS.join(', ')}.`);
      if (!Array.isArray(c.topics) || !c.topics.length || !c.topics.every((t) => nonEmpty(t, 120))) err(`${at}: topics must be a non-empty list of names.`);
      else {
        if (new Set(c.topics).size !== c.topics.length) err(`${at}: topic names repeat inside the chapter.`);
        if (c.status === 'ACTIVE') for (const t of c.topics) {
          const key = `${c.subject}|${t}`;
          if (topicOwner.has(key) && topicOwner.get(key) !== c.id) err(`${at}: topic "${t}" is already used by chapter ${topicOwner.get(key)}; topic names must be unique within a subject.`);
          topicOwner.set(key, c.id);
        }
      }
    }
    const orders = chapters.chapters.filter((c) => c?.subject).map((c) => `${c.subject}|${c.displayOrder}`);
    if (new Set(orders).size !== orders.length) err('chapters.json: displayOrder repeats inside a subject.');
  }

  // questions
  const questions = new Map(); const perChapter = new Map(); const ids = new Set();
  const countsByChapterFile = new Set();
  for (const { file, subjectDir, json } of data.questionFiles) {
    const at = basename(file);
    if (json.schemaVersion !== SCHEMA_VERSION) err(`${at}: schemaVersion must be "${SCHEMA_VERSION}".`);
    if (json.contentRelease !== releaseId) err(`${at}: contentRelease "${json.contentRelease}" does not match the release "${releaseId}".`);
    if (!SUBJECT_IDS.includes(json.subject)) { err(`${at}: invalid subject "${json.subject}".`); continue; }
    if (SUBJECT_DIR[json.subject] !== subjectDir) err(`${at}: file is in the ${subjectDir} folder but declares subject ${json.subject}.`);
    const chapterId = json.chapter?.id; const chapter = chapterById.get(chapterId);
    if (!chapter) { err(`${at}: chapter "${chapterId}" is not listed in chapters.json.`); continue; }
    if (chapter.subject !== json.subject) err(`${at}: chapter ${chapterId} belongs to ${chapter.subject}, not ${json.subject}.`);
    if (basename(file).toLowerCase() !== `${chapterId.toLowerCase()}.json`) err(`${at}: file name must be ${chapterId.toLowerCase()}.json.`);
    if (countsByChapterFile.has(chapterId)) err(`${at}: a second file exists for chapter ${chapterId}.`); countsByChapterFile.add(chapterId);
    if (chapter.status !== 'ACTIVE') err(`${at}: chapter ${chapterId} is ${chapter.status} in chapters.json but has a question file.`);
    if (!Array.isArray(json.questions) || !json.questions.length) { err(`${at}: "questions" must be a non-empty array.`); continue; }
    const list = []; perChapter.set(chapterId, list);
    json.questions.forEach((q, i) => {
      const where = `${at} question ${i + 1}${q?.id ? ` (${q.id})` : ''}`;
      if (!q || typeof q !== 'object') return err(`${where}: must be an object.`);
      if (!ID_RE.test(q.id ?? '')) err(`${where}: id is missing or malformed.`);
      else if (ids.has(q.id)) err(`${where}: duplicate question id.`); else ids.add(q.id);
      if (q.sourceId !== null && q.sourceId !== undefined && !nonEmpty(q.sourceId, 120)) err(`${where}: sourceId must be null or text.`);
      if (!QUESTION_TYPES.includes(q.type)) err(`${where}: type must be ${QUESTION_TYPES.join(' / ')} (other types are not supported yet).`);
      if (!nonEmpty(q.name, 200)) err(`${where}: name is required.`);
      if (!nonEmpty(q.text, 5000)) err(`${where}: question text is empty or too long.`);
      else { if (!mathBalanced(q.text)) err(`${where}: unbalanced \\( \\) or \\[ \\] in the question text.`); if (EDITORIAL.test(q.text)) err(`${where}: editorial wording in the question text.`); }
      if (!Array.isArray(q.options) || q.options.length !== 4) err(`${where}: exactly four options are required.`);
      else {
        if (!q.options.every((o) => nonEmpty(o, 1000))) err(`${where}: every option must be non-empty text.`);
        else {
          if (new Set(q.options.map((o) => o.trim())).size !== 4) err(`${where}: options must all be different.`);
          if (!q.options.every(mathBalanced)) err(`${where}: unbalanced math delimiters in an option.`);
        }
      }
      if (!nonEmpty(q.topic, 120)) err(`${where}: topic is required.`);
      else if (chapter.topics && !chapter.topics.includes(q.topic)) err(`${where}: topic "${q.topic}" is not one of the topics of chapter ${chapterId}.`);
      if (!DIFFICULTIES.includes(q.difficulty)) err(`${where}: difficulty must be ${DIFFICULTIES.join(', ')}.`);
      if (!ORIGINS.includes(q.questionOrigin)) err(`${where}: questionOrigin must be ${ORIGINS.join(', ')}.`);
      if (!VERIFICATION.includes(q.verificationStatus)) err(`${where}: verificationStatus must be ${VERIFICATION.join(', ')}.`);
      if (!CONTENT_STATUS.includes(q.contentStatus)) err(`${where}: contentStatus must be ${CONTENT_STATUS.join(', ')}.`);
      if (!Array.isArray(q.tags) || !q.tags.every((t) => nonEmpty(t, 40))) err(`${where}: tags must be a list of short text.`);
      if ('correctIndex' in q || 'explanation' in q) err(`${where}: answers and explanations must not appear in a public question file; they belong in answer-keys/.`);
      if (q.exam !== undefined && !(Array.isArray(q.exam) && q.exam.every((e) => EXAMS.includes(e)))) err(`${where}: exam must list AP_EAPCET and/or TS_EAPCET.`);
      if (releaseId && manifest?.contentStatus === 'DEVELOPMENT' && q.contentStatus === 'PRODUCTION') err(`${where}: production content inside a DEVELOPMENT release.`);
      if (manifest?.academicApprovalStatus === 'APPROVED' && q.verificationStatus !== 'APPROVED') err(`${where}: not APPROVED but the release is marked APPROVED.`);
      if (q.questionOrigin === 'GENERATED' && q.verificationStatus === 'APPROVED' && manifest?.academicApprovalStatus !== 'APPROVED') warn(`${where}: a generated question is marked APPROVED; confirm a subject expert signed it off.`);
      list.push(q); questions.set(q.id, { q, chapterId, subject: json.subject });
    });
    const mix = { EASY: 0, MEDIUM: 0, HARD: 0 }; for (const q of list) if (q?.difficulty in mix) mix[q.difficulty] += 1;
    if (list.length === 20 && !(mix.EASY === 5 && mix.MEDIUM === 10 && mix.HARD === 5)) warn(`${at}: difficulty mix is ${mix.EASY}/${mix.MEDIUM}/${mix.HARD}, expected 5/10/5.`);
    if (list.length !== 20) warn(`${at}: has ${list.length} questions (the target is 20 per chapter).`);
  }

  // chapters that claim to be ACTIVE need a question file
  for (const c of chapterById.values()) if (c.status === 'ACTIVE' && !perChapter.has(c.id)) err(`chapters.json: chapter ${c.id} is ACTIVE but has no question file.`);

  // answer keys
  const keyed = new Set(); const keyFor = new Map();
  for (const { file, json } of data.keyFiles) {
    const at = basename(file);
    if (json.schemaVersion !== SCHEMA_VERSION) err(`${at}: schemaVersion must be "${SCHEMA_VERSION}".`);
    if (json.contentRelease !== releaseId) err(`${at}: contentRelease "${json.contentRelease}" does not match the release "${releaseId}".`);
    if (!chapterById.has(json.chapterId)) err(`${at}: chapterId "${json.chapterId}" is not listed in chapters.json.`);
    if (basename(file).toLowerCase() !== `${String(json.chapterId).toLowerCase()}.json`) err(`${at}: file name must match its chapterId.`);
    if (!Array.isArray(json.answerKeys)) { err(`${at}: "answerKeys" must be an array.`); continue; }
    for (const k of json.answerKeys) {
      const where = `${at} key ${k?.questionId ?? '?'}`;
      const owner = questions.get(k?.questionId);
      if (!owner) { err(`${where}: orphan answer key (no such question).`); continue; }
      if (owner.chapterId !== json.chapterId) err(`${where}: belongs to chapter ${owner.chapterId}, not ${json.chapterId}.`);
      if (keyed.has(k.questionId)) err(`${where}: duplicate answer key.`); keyed.add(k.questionId);
      if (!Number.isInteger(k.correctIndex) || k.correctIndex < 0 || k.correctIndex > 3) err(`${where}: correctIndex must be 0, 1, 2 or 3.`);
      if (!nonEmpty(k.explanation, 8000)) err(`${where}: explanation is empty.`);
      else { if (EDITORIAL.test(k.explanation)) err(`${where}: editorial wording in the explanation.`); if (!mathBalanced(k.explanation)) err(`${where}: unbalanced math delimiters in the explanation.`); }
      keyFor.set(k.questionId, k.correctIndex);
    }
  }
  for (const id of questions.keys()) if (!keyed.has(id)) err(`${id}: missing answer key.`);

  // mock tests
  const mockIds = new Set();
  for (const { file, json } of data.mocks) {
    const at = basename(file);
    if (!ID_RE.test(json.id ?? '')) err(`${at}: id is missing or malformed.`); else if (mockIds.has(json.id)) err(`${at}: duplicate mock id.`); else mockIds.add(json.id);
    if (json.schemaVersion !== SCHEMA_VERSION) err(`${at}: schemaVersion must be "${SCHEMA_VERSION}".`);
    if (json.contentRelease !== releaseId) err(`${at}: contentRelease "${json.contentRelease}" does not match the release "${releaseId}".`);
    if (!nonEmpty(json.title, 200)) err(`${at}: title is required.`);
    if (!Number.isInteger(json.durationMinutes) || json.durationMinutes < 5 || json.durationMinutes > 300) err(`${at}: durationMinutes must be 5-300.`);
    const ms = json.markingScheme;
    if (!ms || !(ms.correct > 0) || !(ms.incorrect >= 0) || ms.unanswered !== 0 && !(ms.unanswered >= 0)) err(`${at}: markingScheme needs correct > 0, incorrect >= 0 (amount subtracted) and unanswered >= 0.`);
    if (!Array.isArray(json.instructions) || !json.instructions.every((i) => nonEmpty(i, 500))) err(`${at}: instructions must be a list of text.`);
    if (!Array.isArray(json.sections) || !json.sections.length) { err(`${at}: sections are required.`); continue; }
    const seen = new Set(); let total = 0;
    for (const s of json.sections) {
      if (!SUBJECT_IDS.includes(s?.id)) { err(`${at}: section id "${s?.id}" is not a valid subject.`); continue; }
      if (!Array.isArray(s.questionIds)) { err(`${at}: section ${s.id} needs questionIds.`); continue; }
      if (s.questionCount !== s.questionIds.length) err(`${at}: section ${s.id} says ${s.questionCount} questions but lists ${s.questionIds.length}.`);
      total += s.questionIds.length;
      for (const qid of s.questionIds) {
        const owner = questions.get(qid);
        if (!owner) err(`${at}: references unknown question ${qid}.`);
        else if (owner.subject !== s.id) err(`${at}: ${qid} is a ${owner.subject} question placed in the ${s.id} section.`);
        if (seen.has(qid)) err(`${at}: question ${qid} is listed more than once.`); seen.add(qid);
      }
    }
    if (json.totalQuestions !== total) err(`${at}: totalQuestions is ${json.totalQuestions} but the sections hold ${total}.`);
    if (ms && json.totalMarks !== Math.round(total * ms.correct * 100) / 100) err(`${at}: totalMarks ${json.totalMarks} does not equal questions x marks for a correct answer.`);
    if (!nonEmpty(json.testType, 40)) err(`${at}: testType is required.`);
    if (!['DEVELOPMENT', 'DRAFT', 'PUBLISHED', 'RETIRED'].includes(json.status)) err(`${at}: status must be DEVELOPMENT, DRAFT, PUBLISHED or RETIRED.`);
    if (json.exam !== undefined && !(Array.isArray(json.exam) && json.exam.every((e) => EXAMS.includes(e)))) err(`${at}: exam must list AP_EAPCET and/or TS_EAPCET.`);
    if (!data.mockKeys.some((k) => k.json.mockId === json.id)) err(`${at}: no answer key file (mockId "${json.id}") was found.`);
    if (json.followsOfficialPattern !== undefined && typeof json.followsOfficialPattern !== 'boolean') err(`${at}: followsOfficialPattern must be true or false.`);
    if (json.followsOfficialPattern === true) {
      const by = Object.fromEntries((json.sections ?? []).map((s) => [s.id, s.questionIds?.length]));
      if (json.durationMinutes !== 180 || json.markingScheme?.correct !== 1 || json.markingScheme?.incorrect !== 0 || by.MATHEMATICS !== 80 || by.PHYSICS !== 40 || by.CHEMISTRY !== 40 || json.sections.length !== 3) err(`${at}: followsOfficialPattern needs 180 minutes, +1 / no negative marking and Mathematics 80, Physics 40, Chemistry 40.`);
    }
    if (json.testType === 'DEVELOPMENT_DEMO' && json.status !== 'DEVELOPMENT') err(`${at}: a DEVELOPMENT_DEMO test must have status DEVELOPMENT.`);
    const chaptersUsed = new Set([...seen].map((q) => questions.get(q)?.chapterId));
    if (chaptersUsed.size < 2) warn(`${at}: questions come from fewer than two chapters.`);
  }
  for (const { file, json } of data.mockKeys) {
    const at = basename(file);
    if (json.contentRelease !== releaseId) err(`${at}: contentRelease does not match the release "${releaseId}".`);
    const mock = data.mocks.find((m) => m.json.id === json.mockId);
    if (!mock) { err(`${at}: mockId "${json.mockId}" has no mock test.`); continue; }
    const wanted = mock.json.sections.flatMap((s) => s.questionIds ?? []);
    const have = (json.answerKeys ?? []).map((k) => k.questionId);
    for (const q of wanted) if (!have.includes(q)) err(`${at}: missing answer for ${q}.`);
    for (const k of json.answerKeys ?? []) {
      if (!wanted.includes(k.questionId)) err(`${at}: orphan answer for ${k.questionId}.`);
      else if (keyFor.has(k.questionId) && keyFor.get(k.questionId) !== k.correctIndex) err(`${at}: ${k.questionId} disagrees with the chapter answer key.`);
    }
  }

  // manifest counts
  if (manifest) {
    if (manifest.questionCount !== questions.size) err(`content-manifest.json: questionCount ${manifest.questionCount} does not match the ${questions.size} questions found.`);
    const active = [...chapterById.values()].filter((c) => c.status === 'ACTIVE').length;
    if (manifest.activeChapterCount !== undefined && manifest.activeChapterCount !== active) err(`content-manifest.json: activeChapterCount ${manifest.activeChapterCount} does not match ${active}.`);
  }
  const skew = [0, 0, 0, 0]; for (const k of keyFor.values()) skew[k] += 1;
  if (keyFor.size >= 40 && Math.max(...skew) / keyFor.size > 0.4) warn(`Answer positions are unbalanced (${skew.join('/')}).`);

  const bySubject = {}; for (const { subject } of questions.values()) bySubject[subject] = (bySubject[subject] ?? 0) + 1;
  return { ok: errors.length === 0, errors, warnings, stats: { questions: questions.size, answerKeys: keyed.size, activeChapters: perChapter.size, chapters: chapterById.size, mockTests: data.mocks.length, bySubject, answerPositions: skew } };
}

export async function validateReleaseDir(dir) {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) return { ok: false, errors: [`${dir} is not a folder.`], warnings: [], stats: {}, data: null };
  const loaded = await loadRelease(dir);
  return { ...validateData(loaded), data: loaded.data };
}

// Command line: node validate-content.mjs [folder] [--write-report]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--')) ?? '.';
  const result = await validateReleaseDir(dir);
  if (args.includes('--write-report') && result.data) {
    const { writeFile, mkdir } = await import('node:fs/promises');
    await mkdir(join(dir, 'validation'), { recursive: true });
    const report = {
      releaseId: result.data.manifest?.releaseId ?? null, generatedAt: new Date().toISOString(),
      technicalValidation: { passed: result.ok, errorCount: result.errors.length, warningCount: result.warnings.length, errors: result.errors, warnings: result.warnings },
      statistics: result.stats,
      academicValidation: { status: result.data.manifest?.academicApprovalStatus ?? 'NOT_REVIEWED', note: 'Technical validation checks structure and consistency only. It cannot confirm that any question or answer is academically correct. Generated questions stay UNVERIFIED until a subject expert reviews them.' },
    };
    await writeFile(join(dir, 'validation', 'validation-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  }
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  if (!result.ok) { console.error(`${result.errors.length} problem(s) found:`); result.errors.forEach((e) => console.error(` - ${e}`)); process.exitCode = 1; }
  else console.log(`OK: ${result.stats.questions} questions, ${result.stats.activeChapters} chapters with questions, ${result.stats.mockTests} mock test(s). Technical checks passed; this is not an academic review.`);
}
