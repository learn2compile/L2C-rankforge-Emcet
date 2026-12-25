# Mock-Test Engine (P4a, backend)

Status: backend implemented and tested (12 tests, real PostgreSQL). **No frontend screens yet (P4b).** Nothing here has been used by a real student.

## Exam pattern used
Full-length blueprints: 160 questions, 180 minutes, +1 per correct answer, no negative marking; Mathematics 80, Physics 40, Chemistry 40 (engineering/MPC). Source: several coaching and news sites (Careers360, Collegedunia, PW, Aakash) for AP and TS EAPCET 2026/2027. **Not checked against an official 2027 notification (none issued yet).** The pattern lives in `content/mocks/mocks.json`, so correcting it is a data change, then `npm run mocks:sync`. Scoring supports a negative-marking value if the rules change.

## Rules the server enforces
- The server chooses the questions once at start (least-seen first, random among them) and stores them; they never change.
- The server owns the clock: `deadline_at = started_at + duration`. The client timer is display only; `serverNow` is returned so the screen can correct for clock drift.
- Answers saved after the deadline (+5 s network grace) are refused with `409 TIME_UP`, and the attempt is auto-submitted. Opening an expired attempt also closes it. A background sweep (hourly) closes attempts of students who never return.
- One open attempt per student per test (partial unique index + advisory lock). Starting again resumes it.
- Answer keys and explanations are returned only after submission. Grading happens in one locked transaction; repeat submits return the stored result; XP is awarded once (`xp_events` unique key).
- An attempt snapshots title, duration, marks and blueprint (`policy`), so later changes never alter past results.
- A test is startable only if the bank has enough verified questions per subject; otherwise the API says exactly how many are missing. Demo questions are used only by definitions marked `allowDemo`, never in production, and attempts using them are flagged `includesDemo`.

## API (all need a session; writes need CSRF)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/mock-tests` | Active tests with availability, open attempt, last result |
| GET | `/api/v1/mock-tests/:code` | Test details and rules |
| POST | `/api/v1/mock-tests/:code/attempts` | Start (201) or resume (200) |
| GET | `/api/v1/mock-tests/attempts/:id` | Attempt (in progress: no keys; submitted: result + review) |
| PUT | `/api/v1/mock-tests/attempts/:id/answers` | `{position, selectedPosition?, markedForReview?}` |
| POST | `/api/v1/mock-tests/attempts/:id/submit` | Submit |
| GET | `/api/v1/mock-tests/attempts` | History |

## Tables (migration 012)
`mock_test_definitions`, `mock_attempts`, `mock_attempt_questions`.

## Commands
`npm run mocks:validate`, `npm run mocks:sync` (after `db:migrate`).

## Not built / not verified
- Frontend (home, instructions, attempt with timer and palette, results, review) — P4b.
- Dashboard still says "mock tests are not open yet" until P4b.
- Full-length papers cannot start until the bank holds 80/40/40 verified non-demo questions (it holds 30 demo questions). Only the 14-question sample mini mock runs today.
- Rank prediction is deliberately not built: no data to support it.
- Load behaviour of 160-question attempts under many concurrent students is untested.
