# RankForge threat model and security gap analysis

Based on the real code (migrations 001 to 007, 71 backend tests) and your security specification. Nothing here is a claim that the system is secure; it lists what exists, what is missing and what must be tested.

## 1. Assets and actors

Assets: student accounts and sessions, practice and exam history, answer keys, payment records, Premium entitlements, payment-provider secrets, the database, admin accounts.
Actors: student, malicious student (tries to read others' data, get Premium free, read answer keys), anonymous attacker (credential stuffing, injection, forged webhooks), compromised frontend or browser, insider or compromised admin, payment provider outage or error.

## 2. Gap analysis: your spec against the current backend

| Area | Spec asks | Today | Action |
|---|---|---|---|
| SQL injection | Parameterised queries everywhere, allow-listed sort fields | All queries use `$n` parameters. The only string-built SQL fragments are fixed constants (practice session query). No user-chosen sort fields exist yet. | Keep. Add an injection test suite (login, ids, filters, history paging) and a check that fails on template-interpolated user values. |
| Object ownership | Every owned row scoped to user | Done for practice sessions, sessions, study plan; tested | Repeat for every new module; payments must follow. |
| Mass assignment | Explicit allowed fields | Handlers pick named fields | Keep; add tests for payment and profile. |
| CSRF | Token plus origin check | Double-submit cookie plus origin guard on all non-GET under `/api/v1` | Webhook route must be exempt and verified by signature instead. |
| Password hashing | Argon2id | scrypt with N=16384, r=8, p=1 and a 64 MB limit. As I recall, OWASP's cheat sheet lists stronger minimums for scrypt (N=2^17, r=8, p=1), but I have not re-checked it today. | Decision needed: move to Argon2id with rehash-on-login, or raise scrypt parameters (needs a higher `maxmem`). The hash string is versioned, so this is a safe upgrade. |
| Rate limiting | Per endpoint, shared store | In-memory per process, keyed by IP only. Resets on restart and does not work across several servers. | Fine for one instance. Before scaling out, move to a Postgres-backed or Redis limiter, and add per-account limits for login and OTP. |
| Login monitoring | Failed-attempt tracking, alerts | None | Add a login-events table and counters (without permanent lockout, as your spec says). |
| Sessions | Opaque token, hashed, revoke, rotate | Hashed, revocable, device list, logout-all (migration 006). Password reset revokes all. | Add rotation after password change and email change when those features exist. |
| Roles and admin | RBAC, MFA, step-up, short sessions | `requireRole` and `user_roles` exist. No admin endpoints, no MFA. | Admin MFA (TOTP) before any admin route is exposed. |
| Audit log | Admins cannot edit or delete | `audit_logs` exists but the app role can update or delete rows | Immutability trigger and restricted role (migration 012). |
| DB least privilege | Separate roles, no superuser | One `DATABASE_URL`; the role is whatever you configured | Create the three roles; verify the app role in a test. |
| Query and request timeouts | Required | Pool has a connect timeout only. No `statement_timeout`, no HTTP request timeout. | Add both. |
| Request limits | Body, pagination | JSON 16 KB, history capped at 50, practice count capped at 30 | Add a URL length check and a raw-body limit for the webhook. |
| Security headers | Helmet, CSP | Hand-set headers (nosniff, frame deny, referrer, permissions, HSTS in production). No CSP on the API. | The API returns JSON so a CSP matters on the frontend host; it must allow Razorpay checkout. Add Helmet only if you want its defaults; the present headers cover the same ground. |
| CORS | Allowlist, credentials | Strict allowlist, credentials true, no wildcard | Keep. |
| Logging | Structured, no secrets | JSON logger redacts passwords, tokens, secrets, codes, cookies; query strings never logged | Extend with event types and an alert sink. |
| Secrets | Secret manager | `.env` only. Your original ZIP contained a `.env`. | Rotate anything real that was in it. Use the host's secret manager in production. |
| Google linking | n/a in spec | An existing email account can be linked by a Google login with the same email. As noted earlier, this carries a pre-hijacking risk if email is not verified first. | Require a verified email on the existing account before linking. |
| OTP | Rate limits, expiry, attempts | Per-IP limiter, expiry and attempt counter exist | Add a per-phone limit and cooldown. |
| Dependencies | Scanning, lockfile, CI | Two runtime dependencies, lockfile present, no CI | Add `npm audit`, secret scanning and CI before launch. |
| Backups and restore | Tested restore, RPO and RTO | Not set up | Part of production readiness. |
| Container | Non-root, pinned | Dockerfile exists, not reviewed for this | Review in P7. |

## 3. Payment threats and controls

| Threat | Control | Status |
|---|---|---|
| Student changes the amount | Amount read from `subscription_plans`; request body amount ignored; amount re-checked against the Razorpay payment | Planned P2 and P3 |
| Student claims payment succeeded | Browser callback is not proof; server fetches the payment with the secret key | Planned P3 |
| Forged webhook | HMAC-SHA256 of the raw body, constant-time compare | Planned P4 |
| Replayed or duplicate webhook | Unique `(provider, provider_event_id)` | Planned P4 |
| Out-of-order or late event | Fetch current state; guarded transitions; reconciliation queue | Planned P4, P6 |
| Double fulfilment (race) | Row lock plus unique `subscriptions.payment_order_id` | Planned P5 |
| Double charge by repeated clicks | Idempotency key plus open-order reuse | Planned P2 |
| Wrong order or currency | Verify provider order id, amount and currency before fulfilment | Planned P3 |
| Reading another student's payment | `WHERE id AND user_id` on every query; 404 for others | Planned P2 |
| Admin alters history | Append-only ledger, immutability triggers, second approver for refunds | Planned P6, P7 |
| Refund exceeds balance | Order row lock and balance check in one transaction | Planned P6 |
| Secrets leak | Env only; startup refuses missing or mismatched keys; logger redaction | Planned P3 |
| Provider outage | Timeouts, no fake success, order stays pending, reconciliation | Planned P3, P6 |
| Compromised frontend | Server owns price, status, entitlements and score | Design rule, already followed for XP and scoring |

## 4. Exam integrity threats (already in scope)

| Threat | Control | Status |
|---|---|---|
| Reading answer keys | Keys in a separate table, returned only after submit; tested that open sessions contain no key material | Done for practice; must be repeated for mock tests |
| Client-supplied score | Server grades at submit | Done for practice |
| Duplicate XP | Unique `(user_id, kind, ref)` on the ledger; row-locked submit; tested with parallel requests | Done for practice |
| Changing answers after submit | Rejected with 409 | Done for practice |
| Frontend timer as deadline | Mock tests must store the server deadline | Planned |

## 5. Security test plan (what each phase adds)

1. Injection strings in every string and id input of every route, asserting unchanged behaviour.
2. Cross-student access tests for every owned resource (the pattern already used for practice and sessions).
3. Role tests: student calling admin routes gets 403.
4. Payment matrix from spec 21.3 against a fake provider adapter, then Razorpay sandbox by hand.
5. Webhook tests: invalid signature, duplicate, delayed, out of order, raw body preserved byte for byte.
6. App-role privilege test: cannot alter schema, cannot update the ledger.
7. Dependency audit, secret scan, ZAP scan on staging, then an external penetration test before live payments. Never test fraud against real accounts or live transactions.

Automated tests passing does not make the platform secure. The external review and the staging scans are separate gates.

## Status update: security quick wins (migration 009)
Closed and tested: password hashing raised to scrypt N=2^17, r=8, p=1 (OWASP minimum when Argon2id is not used), with automatic upgrade of older hashes on the next successful login and a cap of 3 hashes at once to protect memory; a `login_events` table for every sign-in attempt (unknown accounts stored only as a hash); a per-phone OTP limit (one per 30 s, five per hour) on top of the per-address limit; Google linking refuses a different Google identity, and drops a password planted on an unverified account; 15 s database statement timeout (scripts opt out) and HTTP request, header and keep-alive timeouts.
Still open: Argon2id (needs your decision), MFA for admins, a shared rate-limit store for more than one server, DB roles, immutability of `audit_logs`.
