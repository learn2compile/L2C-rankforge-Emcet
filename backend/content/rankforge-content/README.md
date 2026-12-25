# RankForge development content, release `rankforge-development-001`

AI-generated **development** content for the RankForge AP/TS EAPCET platform.

| Item | Status |
|---|---|
| Questions | 240 (20 per chapter, 5 easy / 10 medium / 5 hard) |
| Chapters with questions | 12 of 76 planned (4 per subject) |
| Demo mock test | `rf-demo-mock-001`, 30 questions, 10 per subject |
| Technical validation | Passes (`node tools/validate-content.mjs . --write-report`) |
| Academic review | **NOT DONE.** Every question is `UNVERIFIED`. |
| Syllabus mapping | **PROVISIONAL.** No official APSCHE/TSCHE document was verified. |

## What this is not
* It is not complete. 64 planned chapters have no questions yet (`status: PLANNED` in `metadata/chapters.json`).
* It is not reviewed by a subject expert. Technical validation checks structure only. Numeric answers were machine-checked while writing, but that is not a review.
* It is not for production. `contentStatus` is `DEVELOPMENT`; the application refuses to import it in production unless explicitly forced.

## Layout
```
metadata/       content-manifest.json, subjects.json, chapters.json, syllabus.json
questions/      <subject>/<chapter>.json   public: no answers, no explanations
answer-keys/    <subject>/<chapter>.json   backend only, never serve these to a browser
mock-tests/     demo-mock-test-001.json and demo-mock-test-001-answer-key.json
validation/     validation-report.json, flagged-questions.json
documentation/  json-schema.md, chapter-mapping.md, import-guide.md
tools/          validate-content.mjs (Node 18+, no dependencies)
```

## Replacing this content later
Put the newer release in the same layout and follow `documentation/import-guide.md`. The importer matches by question id, updates what changed, adds what is new and retires what disappeared, so nothing breaks the screens.

## Full-length mocks
`mock-tests/rf-demo-full-mock-001.json` and `-002.json` are 160-question DEVELOPMENT papers (Mathematics 80, Physics 40, Chemistry 40, 180 minutes, +1 / no negative marking) for the exam room. Generated content, not reviewed by a subject expert.
