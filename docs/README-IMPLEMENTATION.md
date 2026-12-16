# RankForge – Study Plan + Subjects & Syllabus + App Shell (implementation notes)

## What changed
Backend (plain JS, Express 5, Postgres): migrations 002/003, study-plan, syllabus and profile APIs, generic migration runner, 27 tests.
Frontend (Angular 21): one authenticated shell (header, desktop sidebar, 4-tab bottom nav, hamburger drawer), `/learn` feature (Study plan, Subjects, Subject details), exam context (AP/TS), API client with CSRF + 401 handling, dashboard/workspace stripped of duplicate chrome.

## Route map
| Path | Component | Notes |
|---|---|---|
| `/`, `/auth/*` | landing, auth | public, prerendered |
| `/home` | Dashboard | **sample data**, banner shown |
| `/learn` | LearnHomePage | live data from study-plan + syllabus APIs; sections load/fail independently |
| `/learn/study-plan` | StudyPlanComponent | live API |
| `/learn/subjects` | SubjectsPage | live API |
| `/learn/subjects/:code` | SubjectDetailsPage | live API |
| `/learn/topics/:id` | TopicDetailsPage | live API; status + prev/next; lesson notes/practice shown as "not available yet" |
| practice, mock-tests, revision, analytics, achievements, notifications, profile, subscription, settings, help, feedback | WorkspacePage | honest placeholders |
| `/study-plan`, `/subjects` | redirects to `/learn/...` | legacy |

## API
`GET /api/v1/study-plan`, `PUT /goals`, `POST /missions/:id/start|complete`, `POST /bonus`;
`GET /api/v1/syllabus/subjects`, `GET /subjects/:code`, `GET /topics/:id`, `PUT /topics/:id/progress`;
`GET /api/v1/profile`, `PUT /profile/exam`. Server owns XP/level/streak; XP awards are idempotent.

## Verification actually run
- Backend `npm test` vs Postgres 16: 29/29 pass; migrations idempotent.
- `ng build` production: success, 8 routes prerendered, no budget warnings.
- `ng test`: 27/27 pass (includes Learning Home and Topic details specs).
- Live browser (Chromium) with real backend at 320/390/768/1280: no horizontal overflow on /home, /learn/study-plan, /learn/subjects, /learn/subjects/math; drawer opens as dialog and closes on Escape; topic start→complete persists after reload. Only console errors: Google Fonts blocked by sandbox network.
- Not done: Lighthouse/a11y audit, real-device testing, cross-browser (Firefox/Safari).

## Deviations / limitations
- Kept existing orange identity tokens, not the spec's purple suggestion.
- Backend is JS, spec says TypeScript.
- Syllabus/topics/chapters are a **starter seed**, not the official AP/TS syllabus. Replace before launch.
- Mission completion is self-reported until practice sessions exist (bounded: 3/day, bonus cap 3/day).
- Dashboard numbers are still hardcoded samples.
- Cause of an intermittent `ctx.theme is not a function` in the full test run was not identified; making `theme` a prototype method fixed it.
- Build check used a harness with font inlining disabled (sandbox has no internet); your own config is unchanged.
- Run `npm run migrate` before starting the backend.

## Security notes found in the backend you shared
- A `.env` was inside the ZIP (removed from my copy). Rotate anything real in it.
- Google sign-in linking can take over an unverified password account (pre-hijacking); only link when the email is verified on both sides.
- OTP rate limit is per-IP only; add a per-phone limit.
- `.env.example` DATABASE_URL has an unescaped `@` in the password; README mentions a missing docker-compose.yml.
