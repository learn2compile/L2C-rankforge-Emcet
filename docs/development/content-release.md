# Question content releases

The question bank, syllabus chapters and the demo mock test now come from a **content release**: a folder of JSON files in
`backend/content/rankforge-content/` (layout and schema: `documentation/json-schema.md` inside that folder).

## Current release: `rankforge-development-001`
* 240 AI-generated questions, 20 each for 12 chapters (4 per subject). 5 easy, 10 medium, 5 hard per chapter.
* 64 more chapters are listed as PLANNED in `metadata/chapters.json` and have **no questions yet**.
* Every question is `UNVERIFIED` / `DEVELOPMENT`. No subject expert has reviewed them. Numeric answers were machine-checked while writing; that is not a review.
* The chapter list is **provisional**; no official APSCHE/TSCHE syllabus was verified (see `metadata/syllabus.json`).
* `validation/flagged-questions.json` lists the questions most likely to be disputed (for example molar volume at STP).

## How it reaches the screens
`npm run content:validate` -> `npm run content:import` (dry run: `-- --dry-run`) loads chapters, topics, questions, answer keys and the demo mock in one transaction.
Practice and the study plan read only the imported database rows. Answer keys never leave the backend before a session is submitted.
Development content is stored as demo questions: visible only outside production and only when "Include demo questions" is ticked. The importer refuses it in production.

## Replacing the files later
Copy the new release over `backend/content/rankforge-content/`, validate, dry-run, import. Questions match by `id`; changed ones update (version bumps), new ones are added, ones that disappeared are retired (history is kept), and chapters/topics not listed are hidden. A failed validation or import changes nothing. Covered by `backend/test/content-release.test.mjs`.

Rules to keep when producing a newer release: keep question ids stable, keep topic names unique per subject, keep the chapter id/file name pairing (`M04` -> `m04.json`), put answers only in `answer-keys/`.

## Not done
No question has been academically approved. Production approval flow (reviewers, APPROVED status) is not built.

## Adding more mock tests
Drop `mock-tests/<id>.json` and `mock-tests/<id>-answer-key.json` into the release folder (same schema as `demo-mock-test-001`), validate and import. No code change is needed.
* Every question id must exist in the release, sit in the section of its own subject, and appear once. Totals and marks are checked.
* `status`: DEVELOPMENT or PUBLISHED tests are offered to students; DRAFT or RETIRED are stored but hidden. A test missing from a newer release is switched off, and students' past attempts stay readable.
* `exam`: both exams (or omitted) means any; one exam limits it to that exam.
* `markingScheme.incorrect` is the amount subtracted per wrong answer (for example 0.25). The server scores with the rules that were in force when the student started.
* If one of a test's questions is later retired, the test shows "not ready" with the reason instead of failing.

## Full-length mocks and the exam room
A mock whose JSON has `followsOfficialPattern: true` must have `durationMinutes` 180, marking `{correct:1, wrong:0}` and sections Mathematics 80, Physics 40, Chemistry 40 (160 questions); the validator rejects anything else. Such mocks show an "EAPCET paper pattern" label and open in the exam room (`/exam/:attemptId`). Each mock needs its own answer-key file (`mockId`). `rf-demo-full-mock-001` and `-002` are DEVELOPMENT papers; replacing the release with files that drop their questions deactivates them. Apply migrations 014 and 015 before importing.
