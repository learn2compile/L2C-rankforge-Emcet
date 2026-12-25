# RankForge — Implementation Roadmap

Rules: one phase at a time, migrations only (never edit an applied migration), backend owns XP/scores/entitlements, no fake integrations, review before large structural changes. Items marked **Needs you** wait for a decision.

| Phase | Scope | Size | Depends on | Status |
|---|---|---|---|---|
| P0 | Baseline fixes, audit, shared rate limiter, env separation | S | — | **Done (this delivery)** |
| P1 | Auth/security hardening | M | P0 | Done earlier; Argon2id **Needs you** |
| P2 | Practice engine + bookmarks | M | P1 | Done |
| P3 | Dashboard API: server-owned XP, streaks, daily missions (replaces demo signals) | M | P2 | **Done** |
| P4a | Mock-test engine backend: timed attempts, sections, server-side timer, scoring (no rank prediction) | L | P2 | **Done** |
| P4b | Mock-test screens: list, instructions, attempt (timer, palette, mark for review, resume), results, review; dashboard link | L | P4a | Next |
| P5 | Revision (spaced repetition on wrong answers/bookmarks) | M | P2 | Planned |
| P6 | Analytics: accuracy by subject/topic, time, trends | M | P3, P4 | Planned |
| P7 | Notifications (in-app first; email/SMS later) | M | P3 | Planned |
| P8 | Payments, remaining: refunds, invoices, disputes, admin reconciliation view | M | **Needs you:** refund policy, plan prices, Razorpay account | Partly done |
| P9 | Admin + content review UI, roles and permissions | L | P1 | Planned |
| P10 | Content pipeline: PDF → text/OCR → draft questions → human review → publish. Free tools only (PyMuPDF, Tesseract, PaddleOCR, Marker); no accuracy guarantee, every question human-reviewed | L | P9 | Planned |
| P11 | Real Razorpay test-mode run, CSP, hosting, backups, monitoring | M | **Needs you:** hosting, Razorpay keys | Blocked |
| P12 | Performance, accessibility, load test, security review before April 2027 launch | M | all | Planned |

## Decisions needed from you
1. Plan names, prices, durations, free vs Premium split.
2. Refund policy.
3. Hosting provider and region (decides reverse proxy, backups, CSP).
4. Razorpay account status and test keys.
5. Argon2id migration (adds a native dependency) or stay on scrypt.
6. Approve the P3 dashboard-API plan before I start it.
