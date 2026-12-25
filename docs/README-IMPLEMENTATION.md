# RankForge – implementation notes (state at 2026-12-20, all screens on the shared layer)

## Contents of this ZIP
- `frontend/src/`  – complete Angular `src` folder (replace your `src/`)
- `backend/`       – complete backend without `node_modules` and without `.env` (run `npm install`, create your own `.env` from `.env.example`, then `npm run db:migrate`)
- `docs/`          – this file

## Route map (frontend)
| Path | Screen | Data |
|---|---|---|
| `/`, `/auth/*` | Landing, auth | public, prerendered |
| `/home` | Dashboard | **sample data**, banner shown |
| `/learn` | Learning home | live (study-plan + syllabus APIs) |
| `/learn/study-plan` | Study plan | live |
| `/learn/subjects`, `/learn/subjects/:code` | Subjects, Subject details | live |
| `/learn/topics/:id` | Topic details | live; notes/practice shown as "not available yet" |
| `/practice` | Practice home | live syllabus + verified question counts; sessions not built |
| `/mock-tests` | Mock tests home | live syllabus progress; tests not built |
| `/profile` | Profile | real signed-in account (name, email, phone, verification) + exam |
| `/settings` | Settings | real: change exam (AP/TS) via profile API |
| `/help` | Help | static guidance with real links |
| revision, analytics, achievements, notifications, subscription, feedback | Honest "not available yet" pages | no sample numbers, no do-nothing buttons |
| `/study-plan`, `/subjects` | redirect to `/learn/...` | legacy |
| anything else | 404 page | |

## Shared layer (`src/app/shared`, `src/app/core`)
- Shell: `shared/layouts/authenticated-layout` (header, desktop sidebar, 4-tab bottom nav, drawer, toast host, offline banner)
- Components: notice, page-header, status-pill, subject-badge, icon, progress-bar, feedback-states (loading / error / empty), toast host
- Helpers: `core/utils/async-resource.ts` (`AsyncResource`, `AsyncAction`), `core/services/api-client.ts` (CSRF + typed calls), `core/errors/global-error-handler.ts`, `core/services/network-status.service.ts`, `shared/components/toast/toast.service.ts`
- Rule of thumb: whole-screen load failure -> `<app-error-state>` with retry; inline problem -> `<app-notice>`; short confirmation -> `ToastService`.

## Backend API
- Auth (existing) `/api/v1/auth/*`
- `GET /api/v1/study-plan`, `PUT /goals`, `POST /missions/:id/start|complete`, `POST /bonus`
- `GET /api/v1/syllabus/subjects`, `GET /subjects/:code`, `GET /topics/:id`, `PUT /topics/:id/progress`
- `GET /api/v1/profile`, `PUT /profile/exam`
- `GET /api/v1/practice/overview` (counts only; verified questions and demo questions are counted separately; never content or keys)
- Question files live in `backend/content/questions/` (format, rules and commands in its README). `npm run questions:validate`, `npm run questions:import [-- --dry-run]`, `npm run questions:remove-demo`. `demo-questions.json` holds 30 clearly labelled DEMO questions (10 per subject, `source.kind: demo`); they are refused in production unless `--allow-demo`, and are never counted as verified content.
- Migrations 002 study plan, 003 syllabus, 004 question bank, 005 demo question kind; `npm run db:migrate` applies new ones once each.

## Verification that was actually run
- Backend `npm test` on PostgreSQL 16: 48/48 pass (migrations applied twice, idempotent).
- Frontend `ng test`: 51/51 pass. Production `ng build`: success, 8 routes prerendered, no budget warnings.
- Live Chromium run against the real backend: all 18 routes (dashboard, learn x5, topic, practice, mock tests, 9 placeholders/account pages, 404) at 320, 390, 768 and 1280 px: no horizontal overflow, exactly one h1 per page, shell present, no stuck loading or error states, no console/page errors (Google Fonts requests were blocked by the sandbox network only). Offline banner and 404 page checked. Screenshots at 390 px were reviewed by eye for Subject details, Learn home, Settings.
- Not done: Firefox/Safari, real devices, Lighthouse/accessibility audit, load testing.
- Build check used a harness with font inlining off (sandbox has no internet); your `angular.json` is unchanged.

## Known limitations / deviations
- Kept the existing orange identity tokens rather than the spec's purple suggestion.
- Backend is plain JavaScript (as your original), not TypeScript as the spec says.
- Syllabus chapters/topics are a **starter seed**, not the official AP/TS syllabus. Replace before launch.
- Only 30 demo questions exist (simple, written for development; not exam material and not reviewed by a subject teacher). No real questions are loaded. Practice sessions, mock tests, results, revision, analytics, achievements, notifications, profile, subscription, settings, help and feedback are not built (placeholders say so).
- Mission completion is self-reported until practice sessions exist (bounded: 3 per day, bonus cap 3 per day).
- Dashboard still shows hardcoded sample numbers (labelled "Preview data"). Study plan and Dashboard use the shared notice but keep their older internal layout; the Study plan stylesheet (~1,500 lines) still contains unused rules from its former standalone page.
- Profile cannot edit name/email/phone; settings has only the exam choice; feedback cannot be sent (no endpoint). The old placeholder pages showed sample analytics numbers and buttons that did nothing; those were removed.
- Toasts exist only inside the signed-in shell.
- One test (`theme is not a function`) failed only in full runs earlier; making `theme` a prototype method fixed it, root cause unidentified.

## Security findings in the backend you shared
- A `.env` was inside your ZIP (not included here). Rotate any real secrets it held.
- Google sign-in linking can take over an unverified password account (pre-hijacking). Link only when the email is verified on both sides.
- OTP rate limit is per IP only; add a per-phone limit.
- `.env.example` DATABASE_URL has an unescaped `@` in the password; README mentions a `docker-compose.yml` that does not exist.
