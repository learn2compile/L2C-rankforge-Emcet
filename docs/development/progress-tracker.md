# Progress Tracker

| Date | Item | Result | Verified by |
|---|---|---|---|
| 2026-12-23 | Backend start failure (missing `practice.service.mjs`) | Fixed | 159 backend tests |
| 2026-12-23 | `plans.json` path, test filename, `.env.example` | Fixed | `project-integrity.test.mjs` |
| 2026-12-23 | `.env` removed from archives; `.gitignore`/`.dockerignore` | Done | zip listing |
| 2026-12-23 | Production config validation (`configProblems`) | Done | `config-validation.test.mjs` |
| 2026-12-23 | Dev codes gated on `!isProduction` | Done | auth tests |
| 2026-12-23 | Shared rate limiter, migration 011 | Done | `rate-limit-store.test.mjs`, clean migration run |
| 2026-12-23 | Frontend environments, no localhost in production | Done | spec + bundle grep |
| 2026-12-23 | Docker hardening | Done, **image not built here** (no Docker in sandbox) | — |
| 2026-12-23 | P3 Dashboard API `GET /api/v1/dashboard` (XP, streak, missions, practice accuracy, subject progress, recommendation, milestones) | Done | `dashboard.test.mjs` (8), live browser check at 390px |
| 2026-12-23 | Home screen uses the API; demo data, fake level title and browser-side "claim XP" removed | Done | `dashboard.spec.ts` (5) |
| 2026-12-23 | Removed stray debug `<h3>inside the main body</h3>` from `index.html` (showed on every page) | Done | build |
| 2026-12-23 | P4a Mock-test engine backend (migration 012, definitions JSON, server-side timer, auto-submit, scoring, 7 endpoints) | Done, **no UI yet** | `mock-tests.test.mjs` (12), full suite 179/179, clean migration run |
| — | P4b Mock-test screens; P5 onward | Not started | — |

## Content release 001 (this stage)
- Done and tested: JSON dataset (240 questions, 12 chapters), validator, release importer (replace-safe), chapter practice, KaTeX math display, fixed-question demo mock in the API.
- Verified: backend 207/207, frontend 98/98, live browser check at 390px on imported data.
- Not done: 64 chapters of questions, academic review, official syllabus verification, mock-test screens (P4b).

## P4b Mock-test screens (done)
- Screens: list, instructions, timed attempt (server clock, palette, mark for review, autosave, submit confirmation, auto-submit), results with subject table and review, history.
- Verified: backend 208/208, frontend 119/119, live browser check at 390px on the imported demo mock (answers survive reload, edits after submit refused).
- Not done: subject-wise or chapter tests built from the bank, rank estimates, official-pattern papers.

## P4c EAPCET exam room (done)
- Full-screen exam page `/exam/:attemptId` (outside the shell): 3-hour HH:MM:SS countdown from the server clock, Mathematics 80 / Physics 40 / Chemistry 40 tabs, five-state palette (not visited, not answered, answered, marked, answered and marked), Save & Next, Mark for Review & Next, Clear Response, Back/Next, zoom, instructions panel, test-summary confirmation, auto-submit on expiry. One option per question, +1 per correct answer, no negative marking.
- As in the real CBT, an answer counts only after Save & Next or Mark for Review & Next; an unsaved tick is dropped when the student moves on.
- Resume: every save goes to the backend; reopening continues at the first unanswered question with the server time left. Migrations 014 and 015 are required.
- Window monitoring (best effort): fullscreen gate, fullscreen exit, tab-hidden and window-blur events are recorded (`POST /attempts/:id/events`), shown to the student and on the results page. They never submit the test or change the score. Browsers cannot truly block tab switching; iOS Safari has no Fullscreen API so no gate there.
- Content: `rf-demo-full-mock-001/002` are 160-question DEVELOPMENT papers built from the generated 240-question bank (not reviewed by a subject expert). English only; the real exam also offers Telugu and Urdu.
- Verified: backend 209/209, frontend 134/134, live browser check on the imported 160-question mock at 390px and 1280px (start, timer, sections, save, flag, reload-resume, window event, submit, result).
- Not done: Telugu/Urdu, reviewed official-pattern papers, rank estimates.
