# RankForge — Current State Audit (Priority 0 baseline)

Audit date: 2026-12-23. Scope: the uploaded backend and frontend ZIPs, compared line by line with the tested working tree.
Nothing here is claimed to work unless it was run. "Verified" means a command was executed and its result seen.

## 1. What was checked and how

| Check | Result |
|---|---|
| Backend unit + API tests (real PostgreSQL 16) | 159 / 159 pass |
| Frontend unit tests (vitest) | 85 / 85 pass |
| Frontend production build with SSR prerender | Succeeds (8 routes prerendered) |
| Migrations 001–011 on an empty database, then re-run | 11 applied, then 11 skipped (idempotent) |
| `npm run plans:validate`, `npm run questions:validate` | Pass |
| `npm audit --omit=dev` (backend) | 0 vulnerabilities |
| Production bundle contains `localhost:4000` | No |

## 2. Baseline findings (Priority 0)

| # | Finding in the uploaded files | Status |
|---|---|---|
| 1 | `plans:validate` / `plans:sync` point at `content/plans/plans.json`; the uploaded file sat at `content/plans.json` | **Confirmed, fixed.** File is at the expected path; a test now fails if a script references a missing path or the stray file returns |
| 2 | Frontend API URL hardcoded to `http://localhost:4000/api/v1`, no environments | **Confirmed, fixed.** `src/environments/` added; production build replaces it with same-origin `/api/v1`; a spec forbids localhost/http in production |
| 3 | Frontend ZIP had only `src/`; no `angular.json`, `package.json`, tsconfigs | **Confirmed, fixed with a caveat.** Root files are supplied, but they are a **reconstruction** (I never saw your originals). If you still have your originals, keep them and only copy the `fileReplacements` block and `src/environments/` |
| 4 | Backend ZIP contained a real `.env` | **Confirmed.** Excluded from the new ZIPs. **You must rotate every secret that was in it** (Google client secret, email/SMS tokens, Razorpay keys, OAuth state secret) because the file left your machine. Values were never printed in this audit |
| 5 | Dev OTP/verification codes exposed | Production already refused to boot with them enabled; the two response sites in `auth.routes.mjs` now also check `!isProduction` (defence in depth), with tests |
| 6 | Dashboard uses demo/local XP and missions | **Confirmed** (`dashboard.ts`: `xp = signal(680)`, local mission list). Not changed: needs a dashboard API first (see roadmap P3) |
| 7 | Workspace is a catch-all for unfinished features | Confirmed for the remaining placeholders; subscription and practice were moved to real feature routes earlier |
| 8 | No mock-test backend | **Confirmed.** Not built (large; roadmap P4) |
| 9 | No dashboard, analytics, notification, revision or admin API | **Confirmed** |
| 10 | In-memory rate limiter | **Fixed.** Counters are shared through PostgreSQL (`rate_limit_buckets`, migration 011, atomic upsert). If the database is briefly unavailable a limiter falls back to its own memory counter and logs it. Production refuses to start unless `RATE_LIMIT_STORE=database`. Memory remains the default for development |
| 11 | No refund, invoice, dispute or admin payment workflow | **Confirmed.** Needs your refund policy decision first |
| 12 | Content-production / review pipeline incomplete | **Confirmed.** Import + validation CLI exists (30 demo questions); no PDF extraction, OCR, review queue or publishing workflow |

## 3. Additional defects found in the uploaded backend (not in the baseline list)

1. **The uploaded backend would not start.** `practice.routes.mjs` imported `getPracticeOverview` from `practice-session.service.mjs`, which does not export it; `practice.service.mjs` was missing from the upload. Fixed by shipping the complete tree.
2. Misspelled test file `oractice-engine.api.test.mjs`; replaced by `practice-engine.api.test.mjs`.
3. `.env.example` lacked all payment variables and now also documents `RATE_LIMIT_STORE`.
4. Dockerfile ran as root, used `npm install`, had no health check and no `.dockerignore`. Now: non-root `node` user, `npm ci`, HEALTHCHECK on `/api/v1/health/live`, `.dockerignore`.
5. `.gitignore` ignored only `.env`; now also `.env.*` (except the example).
6. `README.md` described an earlier stage (said rate limits are in-memory, no payments). Rewritten.
7. Production config checks were partial. `configProblems()` now also requires https `FRONTEND_URL`, https-only non-localhost `ALLOWED_ORIGINS`, a complete Google config when a client id is set, and the database rate-limit store. It reports every problem at once and never prints secret values.

## 4. Module status

| Module | State | Evidence |
|---|---|---|
| Auth (email, phone OTP, Google), sessions, CSRF, login events | Implemented, tested against PostgreSQL | auth-hardening, security-foundation tests |
| Profile, syllabus, study plan | Implemented, tested | api tests |
| Question bank + import CLI | Implemented; **only 30 demo questions** | question-bank tests |
| Practice engine, bookmarks | Implemented, tested; live Chromium run done earlier | practice tests |
| Payments (Razorpay Orders, webhooks, reconciliation, subscription UI) | Implemented; Razorpay adapter tested **only against mocked HTTP** | payments tests |
| Dashboard, mock tests, revision, analytics, achievements, notifications, admin | Not built / frontend demo only | — |
| Content pipeline (PDF → review → publish) | Not built | — |

## 5. What is NOT verified

- Any call to the real Razorpay API, a real Checkout window, or a real signed webhook from Razorpay. Needs your test-mode keys and a public HTTPS URL.
- Content-Security-Policy / reverse-proxy setup for `checkout.razorpay.com` (no hosting decided).
- Real email/SMS delivery.
- Load or concurrency behaviour beyond the unit/API tests.
- The reconstructed Angular root config against your original toolchain versions.
- Security is **not** claimed complete: passing tests do not replace a penetration test or provider review.

## 6. Security and data-integrity risks still open

- Secrets from the uploaded `.env` must be rotated (see finding 4).
- Password hashing is scrypt N=2^17 (meets OWASP minimum); Argon2id decision pending.
- No refund / chargeback handling: a refunded payment does not yet revoke Premium.
- No admin tooling to inspect `needs_reconciliation` payments.
- Plan prices and the free/Premium split are undecided; the shipped plan is inactive.
- No backups/restore procedure documented (depends on hosting).
