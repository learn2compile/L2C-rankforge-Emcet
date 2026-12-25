# JSON schema (schemaVersion 1.0)

All files are UTF-8 JSON. Math is LaTeX inside `\( ... \)` (inline) or `\[ ... \]` (display); in JSON the backslash is written `\\`.

## metadata/content-manifest.json
`schemaVersion`, `releaseId`, `createdAt`, `contentStatus` (DEVELOPMENT | PRODUCTION), `academicApprovalStatus` (NOT_REVIEWED | IN_REVIEW | APPROVED), `syllabusVersion`, `questionCount` (must equal the questions found), `activeChapterCount`, plus informational counts.

## metadata/subjects.json
`subjects[]`: `id` (MATHEMATICS | PHYSICS | CHEMISTRY), `code` (application subject code: math | physics | chemistry), `name`, `displayOrder`.

## metadata/chapters.json
`contentRelease`, `chapters[]`: `id` (M01, P12, C03...), `subject`, `code` (= id), `name`, `exam[]`, `syllabusVersion`, `displayOrder`, `status` (ACTIVE | PLANNED | RETIRED), `topics[]`.
Rules: ACTIVE chapters must have a question file; topic names are unique within a subject; displayOrder is unique within a subject.

## questions/<subject>/<chapter-id-lowercase>.json
```json
{ "schemaVersion": "1.0", "contentRelease": "...", "exam": ["AP_EAPCET","TS_EAPCET"],
  "subject": "MATHEMATICS", "chapter": {"id": "M04", "name": "Complex Numbers"},
  "questions": [ {
    "id": "rf-mathematics-m04-q001", "sourceId": null, "type": "MCQ_SINGLE",
    "name": "Powers of i", "text": "The value of \\(i^{25}\\) is",
    "options": ["...","...","...","..."], "topic": "Algebra of Complex Numbers",
    "difficulty": "EASY", "questionOrigin": "GENERATED",
    "verificationStatus": "UNVERIFIED", "contentStatus": "DEVELOPMENT", "tags": ["formula-based"] } ] }
```
`correctIndex` and `explanation` must NOT appear here. `topic` must be one of the chapter's topics. Exactly four different options. `id` must be unique across the release and should stay the same when a question is edited (the importer matches on it).
Optional: `sourceId`, and for real previous-year questions `source: {"exam","year","note"}` with `questionOrigin: "IMPORTED"`.

## answer-keys/<subject>/<chapter>.json
`contentRelease`, `chapterId`, `answerKeys[]`: `questionId`, `correctIndex` (0-based: 0 = first option), `explanation` (student-facing).

## mock-tests/<id>.json
`id`, `title`, `description`, `testType`, `status`, `durationMinutes`, `totalQuestions`, `totalMarks`, `markingScheme {correct, incorrect, unanswered}` (`incorrect` is the amount subtracted), `instructions[]`, `sections[] {id (subject), name, questionCount, questionIds[]}`.
`<id>-answer-key.json` holds `mockId` and `answerKeys[]` and must agree with the chapter answer keys.

## Status vocabulary
verificationStatus: UNVERIFIED, REVIEWED, APPROVED, REJECTED. contentStatus: DEVELOPMENT, PRODUCTION. questionOrigin: GENERATED, ADAPTED, IMPORTED. Generated content is never APPROVED without a named expert review.
