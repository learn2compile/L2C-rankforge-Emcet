# Import guide

From the RankForge backend folder (Node 22, PostgreSQL running, migrations applied):

```
npm run content:validate                 # checks the files only, touches nothing
npm run content:import -- --dry-run      # shows what would change, writes nothing
npm run content:import                   # imports inside one transaction
```
Default folder: `content/rankforge-content`. Use another folder with `CONTENT_DIR=/path` or `-- --dir /path`.

## Replacing the content with a newer release
1. Copy the new files over `backend/content/rankforge-content/` (same layout).
2. Run `npm run content:validate`. Fix anything it reports; nothing is imported while errors exist.
3. Run `npm run content:import -- --dry-run`, then `npm run content:import`.

What the importer does
* Matches questions by `id`. Changed text, options, answer, explanation or difficulty updates the question in place (its content version increases).
* New ids are added. Ids missing from the new release are **retired**, not deleted, so past attempts and history keep working.
* Chapters are matched by id, topics by name within the subject. Chapters or topics missing from the new `chapters.json` are hidden from learners.
* All or nothing: a failure rolls back and leaves the previous content intact.
* DEVELOPMENT content is shown only when "Include demo questions" is on, and the importer refuses it in production unless `--allow-development` is given. Only APPROVED questions of a PRODUCTION release are offered to everyone.

Answer keys are read only by the backend and never sent with a question.

## Adding more mock tests
Add `mock-tests/<id>.json` and `mock-tests/<id>-answer-key.json` (same shape as `demo-mock-test-001`). The validator checks that every referenced question exists, is in the right subject section, appears once, and that totals match. `status` DEVELOPMENT or PUBLISHED tests are shown to students; DRAFT or RETIRED are hidden. No code change is needed.
