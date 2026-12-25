# RankForge backend: audit, decisions and roadmap

Status as of this document: migrations 001 to 007, 71 backend tests passing on PostgreSQL 16.
This is the Phase 0 deliverable of the master plan, reconciled with the code that actually exists.

## 1. What exists today

Node 22, Express 5, plain JavaScript (`.mjs`), PostgreSQL through `pg`, `node:test`.

| Area | Files | State |
|---|---|---|
| App and middleware | `app.mjs`, `middleware/security.mjs`, `session.mjs`, `authorize.mjs` | Request id, security headers, CORS allowlist, CSRF double-submit, rate limiter, request log, error handler |
| Auth | `routes/auth.routes.mjs` | Register, login, logout, logout-all, session list and revoke, email verify and resend, forgot and reset password, phone OTP, Google OAuth, `me`, `session`, `csrf`, `providers` |
| Study plan | `study-plan.*` | Goals, missions, bonus, XP ledger (idempotent), streak |
| Syllabus | `syllabus.service.mjs` | Subjects, chapters, topics, topic progress (starter seed only) |
| Profile | `profile.service.mjs` | Exam (AP or TS) and target year |
| Question bank | `question-import.*`, `practice.service.mjs` | JSON validation and import, answer keys in a separate table, counts-only overview |
| Housekeeping | `session.service.mjs`, `audit.service.mjs`, `utils/logger.mjs` | Cleanup of stale sessions and tokens, audit log, structured logs with redaction |

## 2. Differences from the master plan, and why

These need your confirmation. I kept the existing choice in each case because the plan itself says to retain a working compatible implementation.

| Plan says | Actual | Decision and reason |
|---|---|---|
| TypeScript | JavaScript | Keep. The audit found a working, tested JS codebase. A rewrite adds risk and no features. JSDoc plus the existing tests cover the gap for now. Moving to TypeScript later is possible module by module. |
| Argon2id | scrypt (Node built-in) | Keep for now. The stored hash is versioned (`scrypt$...`), so a later move to Argon2id can re-hash at login without a migration. Argon2id needs a native package, which is a Windows install risk. Tell me if you want it now. |
| Zod, Pino, Helmet | Hand-written validation, `utils/logger.mjs`, hand-set headers | Keep. Same effect, fewer dependencies. The logger redacts passwords, tokens, codes and cookies. |
| Response envelope `{success, data, meta}` | Plain bodies, errors as `{error:{code,message,fieldErrors,requestId}}` | Keep. The Angular `ApiClient`, all screens and 51 frontend tests depend on this shape. Changing it touches every screen for no user benefit. |
| Error codes such as `AUTHENTICATION_REQUIRED` | `UNAUTHENTICATED`, `RATE_LIMITED`, `NOT_FOUND`, ... | Keep for the same reason. The mapping is one table if you want it later. |
| UUID keys everywhere | UUID for users and sessions, integer ids for syllabus and questions | Keep. Syllabus ids are already in frontend URLs (`/learn/topics/:id`). |
| `exams`, `exam_years`, `syllabus_versions` tables | Exam is a column on `user_profiles`; syllabus is shared by AP and TS | Gap. Phase 4 adds exam-specific syllabus differences. |
| Table names (`study_plan_items`, `xp_transactions`, `student_topic_progress`) | `study_missions`, `xp_events`, `topic_progress` | Keep. Applied migrations are never renamed. |
| Docker Compose for PostgreSQL | Not in the repo | Gap, added in Phase 12. |

## 3. Phase status

| Phase | Plan | Status |
|---|---|---|
| 0 Audit | Audit and roadmap | Done (this file) |
| 1 Foundation | Express, env, pool, migrations, errors, logging, health | Done in JS. Health now reports migrations. Env validation is production-only checks, not a full schema. |
| 2 Authentication | Register, login, sessions, OTP, verify, reset, Google, role middleware | Built and tested except the parts needing real providers (see section 6). Sessions now have revocation and device info. |
| 3 Student and onboarding | Profile, preferences, onboarding | Partial: exam choice only. Missing: onboarding flow, name and phone edit, timezone, preferences. |
| 4 Academic content | Exams, syllabus, JSON content, validation | Partial: DB syllabus (starter seed), question JSON validation and import. Missing: official AP/TS syllabus, content releases. |
| 5 Dashboard and study plan | Aggregation, missions, goals | Study plan done. Dashboard API missing; the dashboard screen still shows sample numbers. |
| 6 Practice engine | Sessions, answers, scoring, bookmarks | Backend done and tested: start, load, save answer, submit, history. Missing: bookmarks, and the Angular session screens (the Practice page does not start sessions yet). |
| 7 Mock tests | Attempts, deadlines, scoring, review | Not started |
| 8 Revision and analytics | | Not started |
| 9 Gamification and notifications | | XP ledger and streak exist for study plan only. Notifications not started. |
| 10 Premium and payments | | Not started. A payment provider must be chosen first. |
| 11 Admin and support | | Role middleware and audit log exist. Nothing else. |
| 12 Production readiness | | Not started |

## 4. What this step added (Phase 1 and 2 hardening)

- Migration `006_security_foundation.sql`: `sessions.revoked_at`, `user_agent`, `ip_address`; `user_roles` (admin, content_editor, support; everyone is a student implicitly); `audit_logs`. Additive, so existing data and code keep working.
- Logout, logout-all and password reset now revoke sessions instead of deleting them. A revoked session is rejected at once.
- `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/logout-all`. Every query is scoped to the signed-in user.
- `requireRole(...)` middleware, with roles loaded server-side.
- One structured log line per request (method, path without query string, status, duration, request id). Query strings are never logged because they can carry one-time tokens.
- `GET /health/ready` returns 503 with the list of pending migrations instead of failing later in a query.
- Hourly cleanup of expired sessions, tokens and OTPs.
- 9 new tests, all passing.

## 4b. Practice engine (migration 007)

- Tables `practice_sessions` and `practice_session_questions`. The answer key stays in `question_answer_keys` and is read only after submit.
- `POST /practice/sessions` picks 3 to 30 verified questions on the server (by subject or topic, optional difficulty), preferring questions the student has seen least. It refuses with 409 `NO_QUESTIONS_AVAILABLE` when nothing matches. Demo questions are served only when `includeDemo` is true, are flagged `isDemo` in the payload, and are refused in production.
- `GET /practice/sessions/:id` returns the questions and saved choices. While the session is open there is no key, explanation or grading in the response. After submit it returns the review.
- `POST /practice/sessions/:id/answers` saves or clears a choice `{position, selectedPosition}`. The option must belong to that question.
- `POST /practice/sessions/:id/submit` grades on the server inside one transaction with a row lock. A repeated or parallel submit returns the stored result. XP is `5 + 2 per correct answer` (0 if nothing was answered), written once to the existing XP ledger; answered questions are added to today's study activity.
- `GET /practice/history?page&limit` lists only the signed-in student's sessions.
- A session is visible only to its owner; anyone else gets 404. At most 20 open sessions per student.
- The XP formula and the 20-session cap are my choices, not from your plan. Change them in `practice-session.service.mjs` if you want different values.
- `npm test` now runs with `--test-concurrency=1` because the test files share one database.

## 5. Roadmap for the next phases

1. **Phase 6, practice engine: finish.** Backend is built (section 4b). Next: the Angular session, result and review screens, then bookmarks. Original scope: Tables: `practice_sessions`, `practice_session_questions`, `practice_answers`, `question_bookmarks`. Endpoints from plan section 9.10. The server picks questions, returns them without keys, checks each answer, stores the attempt, and reveals the explanation only after the answer or submit. Progress and XP are awarded once per session through the existing ledger. Frontend: Practice home gets real filters and a session screen.
2. **Phase 5 remainder, dashboard API**, so the dashboard shows real data instead of sample numbers.
3. **Phase 3, onboarding and preferences**, including timezone, which streaks need.
4. **Phase 4, content releases and the real syllabus**. This needs your official AP/TS syllabus source.
5. **Phase 7, mock tests**, then **8**, **9**, **10** (after you choose a payment provider), **11**, **12**.

## 6. Not verified here

- Google sign-in, email delivery and SMS delivery were not run against real providers. The code paths are tested only up to the provider boundary.
- No load test, no backup and restore test, no external security review.
- All 30 questions in `content/questions` are developer-written demo content, not reviewed by a teacher.

## 7. Migration inventory

| File | Adds |
|---|---|
| 001_auth_foundation | users, sessions, auth_tokens, phone_otps, oauth_states, schema_migrations |
| 002_study_plan | user_profiles, subjects, topics, study_missions, xp_events, study_activity |
| 003_syllabus | chapters, topic_progress, starter syllabus seed |
| 004_question_bank | questions, question_options, question_answer_keys |
| 005_demo_questions | allows `demo` as a question source |
| 006_security_foundation | session revocation and device info, user_roles, audit_logs |
| 007_practice_engine | practice_sessions, practice_session_questions |

## 8. Endpoint inventory (all under `/api/v1`)

Health: `GET /health/live`, `GET /health/ready`.
Auth: `GET /auth/csrf`, `/auth/providers`, `/auth/session`, `/auth/me`, `/auth/sessions`; `POST /auth/register`, `/login`, `/logout`, `/logout-all`, `/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password`, `/otp/start`, `/otp/verify`; `DELETE /auth/sessions/:id`; `GET /auth/google`, `/auth/google/callback`.
Profile: `GET /profile`, `PUT /profile/exam`.
Syllabus: `GET /syllabus/subjects`, `/syllabus/subjects/:code`, `/syllabus/topics/:id`; `PUT /syllabus/topics/:id/progress`.
Study plan: `GET /study-plan`, `PUT /study-plan/goals`, `POST /study-plan/bonus`, `POST /study-plan/missions/:id/start`, `POST /study-plan/missions/:id/complete`.
Practice: `GET /practice/overview`, `GET /practice/history`, `GET /practice/sessions/:id`; `POST /practice/sessions`, `/practice/sessions/:id/answers`, `/practice/sessions/:id/submit`.

## 9. Frontend to backend map

| Screen | Calls |
|---|---|
| Sign in, register, verify, reset | `/auth/*` |
| Learn home, Subjects, Subject details, Topic | `/syllabus/*`, `/study-plan` |
| Study plan | `/study-plan/*` |
| Practice home | `/practice/overview` (session screens not built yet) |
| Settings and Profile | `/profile`, `/profile/exam`, `/auth/session` |
| Mock tests home | `/syllabus/subjects` (coverage only) |
| Dashboard | none yet (sample data) |
| Revision, Analytics, Achievements, Notifications, Subscription, Feedback | none yet ("not available yet" notices) |
