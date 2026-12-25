# RankForge: implementation roadmap to launch

Combines the backend master plan, the payment and security specification, the existing Angular app and the existing backend (migrations 001 to 007, 71 backend tests, 51 frontend tests).
Planning date: 21 Dec 2026. Target launch: April 2027, which is about 14 weeks away. The week numbers below are my planning estimates, not commitments, and they assume the inputs in section 5 arrive on time.

## 1. Where the product stands

| Area | Backend | Frontend | Data |
|---|---|---|---|
| Accounts and sessions | Done (email, phone OTP, Google, device list, logout-all) | Done | Real |
| Exam choice (AP or TS) | Done | Done | Real |
| Study plan, XP, streak | Done | Done | Real |
| Syllabus | Done (starter seed) | Done | **Starter seed, not the official syllabus** |
| Question bank | Import, validation, answer keys | Counts only | **30 developer-written demo questions** |
| Practice | Done and tested (sessions, grading, history) | **Not built** | Needs real questions |
| Mock tests | Not started | Placeholder | Needs real tests |
| Dashboard | No API | Sample numbers | Fake |
| Revision, analytics, achievements, notifications | Not started | "Not available yet" notices | n/a |
| Premium and payments | Not started | "Not available yet" notice | n/a |
| Admin, support, feedback | Roles and audit log only | Static help page | n/a |

## 2. Product architecture, end to end

```
Angular (feature-owned lazy routes, shared shell, shared UI layer)
   | cookie session + CSRF header; the server owns scores, XP, prices, entitlements
Express API  (routes -> services -> SQL; no business logic in routes)
   |-- auth, profile, syllabus, study-plan, practice            (built)
   |-- dashboard, onboarding, mock-tests, revision, analytics   (to build)
   |-- gamification, notifications, support, admin              (to build)
   |-- payments, subscriptions, entitlements, webhooks          (designed, see docs/payments)
PostgreSQL 16  (migrations only; one shared student identity; answer keys in their own table)
Content: validated JSON files -> import script -> questions tables
External: Razorpay (checkout, webhooks), email and SMS providers, Google OAuth
```

Everything shares one student id, one set of academic ids (subject, topic, question), one activity record and one authorization model, as your master plan requires. Example: a practice submit already updates the XP ledger and today's study activity, so the study plan, dashboard and (later) analytics all read the same rows.

## 3. Build order

Migration numbers are assigned in build order. The numbers shown in the payment schema document (008 to 012) are provisional and will shift if something else ships first.

| # | Block | Backend and DB | Frontend | Tests and acceptance |
|---|---|---|---|---|
| 1 | **Security quick wins** | Password hash upgrade with rehash on login; login-events table; `statement_timeout` and HTTP timeouts; per-phone OTP limit; Google linking requires a verified email | none | Tests per fix; threat-model gap rows closed |
| 2 | **Practice screens** | Bookmarks (`question_bookmarks`) and `GET/POST/DELETE /practice/bookmarks` | Start-session form on Practice home, question screen, result and review, history, bookmarks | Session survives refresh; keys never shown before submit; works at 320 px |
| 3 | **Onboarding and preferences** | Onboarding status, timezone and preferences; name, phone and email edit with re-verification | First-run flow, real Profile and Settings editing | New student completes onboarding; timezone stored |
| 4 | **Dashboard API** | One aggregated endpoint: today's plan, subject progress, recent practice, XP and streak | Replace the sample numbers; remove the "Preview data" notice | Numbers equal the underlying tables |
| 5 | **Real content pipeline** | Official AP and TS syllabus import (exam-specific topic mapping), content releases (immutable, versioned), PYQ source fields, validation gates | Subjects and Topic screens show the real syllabus | Invalid content cannot be published |
| 6 | **Mock-test engine** | Tests, sections, attempts, question snapshot, scoring snapshot, **server-side deadlines**, auto-submit and expiry, results, review, history | Test list and instructions, attempt screen with palette and timer display, result and review | Your 10 critical exam tests (plan section 18.4), including concurrent submit and expired attempts |
| 7 | **Payments P2 to P5** | Plans, orders, transactions, ledger, idempotency, fake adapter, then Razorpay test adapter, webhook inbox, fulfilment, entitlements | `features/subscription`: plans, checkout, status polling, history, cancel | Spec 21.3 matrix against the fake adapter, then a sandbox pass |
| 8 | **Premium gating** | `EntitlementService` checks inside mock-test start, analytics and any practice limits | Lock states and upgrade notices | A free account is refused by the server, not just the UI |
| 9 | **Revision and analytics** | Revision vault with due dates; per-topic and per-subject stats derived from practice and mock attempts | Revision, Analytics screens | Totals reproducible from raw attempts |
| 10 | **Gamification and notifications** | Achievements, streak using the student's timezone, in-app notifications and preferences | Achievements, Notifications screens | XP never duplicates; notifications belong to the right student |
| 11 | **Payments P6** | Refunds, disputes, reconciliation job, admin views | Admin screens | Refund cannot exceed the balance under concurrency |
| 12 | **Admin, support, feedback** | Admin API with MFA, support tickets, feedback, content publishing controls, audit views | Admin area (separate guarded route) and Help and Feedback forms | Student cannot reach any admin route |
| 13 | **Hardening and launch gate** | DB roles, backups and a tested restore, monitoring and alerts, dependency and secret scans, ZAP on staging, external penetration test, CSP that allows Razorpay | none | Payments P7 and P8 checklists; no known critical issue |

Rough sequencing on the calendar (estimates): blocks 1 to 3 in weeks 1 to 3; blocks 4 and 5 in weeks 3 to 5; block 6 in weeks 5 to 8; block 7 in weeks 7 to 10; blocks 8 to 10 in weeks 9 to 11; blocks 11 and 12 in weeks 11 to 13; block 13 in weeks 12 to 14. Blocks 6 and 7 are the largest and can overlap only if two streams of work run in parallel. Anything that slips pushes the launch; the content and legal items below are the most likely to.

## 4. The critical path is not code

1. **Real content.** The platform is only as good as the questions. You need to supply reviewed questions, the official syllabus for both exams, and mock-test papers. I will not write exam content. Today's 30 questions are demo material and the UI labels them that way.
2. **Razorpay merchant activation.** Live keys normally depend on business verification on Razorpay's side, which can take time. Start it now and confirm which payment methods are enabled and whether capture is automatic. Test keys are enough for blocks 7 to 11.
3. **Legal, tax and policy.** Terms, privacy policy, refund policy, GST treatment and the invoice format need your accountant and a lawyer. The payment design leaves these fields open and generates no invoice until they are settled.
4. **Hosting.** A production database that is not public, HTTPS, a secret manager and automated backups. The choice affects the DB roles, the rate-limit store and the monitoring setup.

## 5. What I need from you (in this order)

1. Premium plans: names, prices in rupees, duration (my suggestion: fixed "until exam" passes first, subscriptions later), and which features are free versus Premium.
2. Razorpay: whether you have an account, and test keys when you want block 7 started.
3. Decision on the password hash (Argon2id or stronger scrypt) and on staying with JavaScript (my recommendation) versus moving to TypeScript.
4. Hosting provider and region.
5. Questions, syllabus and mock-test content, in the JSON format documented in `backend/content/questions/README.md`.
6. Refund policy and who may approve refunds.

## 6. Documents

| Document | State |
|---|---|
| `docs/BACKEND_AUDIT_AND_ROADMAP.md` | Written, current |
| `docs/IMPLEMENTATION_ROADMAP.md` (this file) | Written |
| `docs/payments/PAYMENT_ARCHITECTURE.md`, `PAYMENT_DATABASE_SCHEMA.md` | Written (design only) |
| `docs/security/THREAT_MODEL.md` | Written, includes the gap analysis |
| `PAYMENT_STATE_MACHINE`, `WEBHOOK_PROCESSING`, `PAYMENT_RECONCILIATION`, `REFUND_AND_DISPUTE_FLOW`, `PAYMENT_TEST_MATRIX`, runbook, compliance checklists, incident response, ER and sequence diagrams | Not yet written. The state machine and webhook flow are summarised in the architecture document. I will split them out when each part is implemented, so they describe real code. |
| `MOCK_TEST_ENGINE.md`, `AUTHENTICATION_FLOW.md`, `DEPLOYMENT_GUIDE.md` and the remaining files from your master plan part 23 | Written when the matching block ships |

## 7. Risks

- Exam content volume and review time (largest risk).
- Mock-test engine correctness: deadlines, concurrency and scoring need the most testing.
- Razorpay approval and checkout CSP surprises on the real frontend host.
- A single-process rate limiter and in-process job timers are fine for one server only. Scaling out needs a shared store and a job lock.
- Test coverage: everything so far was checked on a scratch PostgreSQL and in Chromium only. No Safari or Firefox, no real devices, no load test, no external security review.
