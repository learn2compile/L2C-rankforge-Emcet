# RankForge API

Node 22 (20.11+), Express 5, PostgreSQL 16. Plain JavaScript modules.

## Run locally
```bash
cp .env.example .env        # then edit DATABASE_URL
npm install
npm run db:migrate          # applies migrations/001..011, safe to re-run
npm run dev
npm test                    # set TEST_DATABASE_URL to also run the database tests
```
`npm run plans:validate` checks `content/plans/plans.json`; `npm run questions:validate` checks `content/questions`.

## Capabilities (all tested against PostgreSQL)
Email/phone/Google sign-in, server sessions, CSRF, login events, profile, syllabus, study plan, question bank import, practice engine with bookmarks, Razorpay payments (tested with mocked HTTP only) with webhooks and reconciliation, PostgreSQL-backed rate limiting.

Mock tests: server-timed attempts, 160-question EAPCET-pattern exam mode (visited state, window-event log), results with answer keys only after submit. Run `npm run db:migrate` (migrations 014 and 015).

## Production
The server refuses to start if configuration is unsafe (it lists every problem, never secret values): https frontend/origins, live Razorpay keys, no dev codes, no fake payments, `RATE_LIMIT_STORE=database`, SSL database. Never commit `.env`. Do not share archives containing it.
See `docs/development/` for the audit, roadmap and known issues.

## Content releases
`npm run content:validate`, then `npm run content:import` (add `-- --dry-run` first). Folder: `content/rankforge-content` (override with `CONTENT_DIR`). Details: `docs/development/content-release.md`. The shipped release is DEVELOPMENT content and is refused in production.
