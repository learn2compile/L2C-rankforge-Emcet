# RankForge Premium: payment architecture (Razorpay)

Phase P0 deliverable (design only). No payment code exists yet and nothing here has been run against Razorpay.
It reconciles your payment specification with the real backend (Express 5, plain JS, PostgreSQL, cookie sessions, CSRF, migrations 001 to 007) and the real Angular app.

## 1. Decisions

| Topic | Decision | Why |
|---|---|---|
| Gateway | Razorpay, behind a provider interface | Your choice. The interface keeps a second gateway possible without touching business code. |
| Checkout | Razorpay Standard Checkout (hosted modal) with an Orders API order created by our server | Card and UPI details are entered in Razorpay's UI and never reach our servers. Razorpay documents that an order should be created server-side for every payment. |
| Launch product | One-time, fixed-duration Premium passes, not auto-renewing | Exam preparation is seasonal, so "Premium until the exam" fits better than monthly renewal. It also avoids the e-mandate and RBI work in your spec section 8 for launch. The schema is built so Razorpay Subscriptions can be added later. |
| Money | Integer paise in `BIGINT`. No floats anywhere in money code. | Spec section 3.1. |
| Price source | `subscription_plans` table. The client sends only `planCode`. | Spec section 3.2. Any `amount`, `isPremium` or `paymentStatus` in a request is ignored. |
| Proof of payment | Only server-to-server evidence: a signed webhook, or a payment fetched from Razorpay with our secret key. The browser callback is never proof. | Spec sections 6.4 and 22. |
| Language | JavaScript, like the rest of the backend | Same deviation as before (your spec assumes TypeScript). The adapter and services are small and fully tested. |
| HTTP client | Node `fetch` with Basic auth against Razorpay's REST API, not the `razorpay` npm package | We need four calls (create order, fetch payment, fetch order, create refund). The backend has two dependencies today and I'd rather not add a third for this. The adapter hides it either way. |

Needed from you before P3: approved plans and prices, what is free versus Premium, refund policy, GST position (section 10), and the state of your Razorpay merchant account.

## 2. What Razorpay documents (checked today)

- Orders API: server-side `POST /v1/orders` with `amount` in the smallest unit, `currency` and a `receipt`. The returned `order_id` is passed to Checkout.
- Two different signatures exist, keyed with two different secrets:
  1. **Checkout callback** returns `razorpay_payment_id`, `razorpay_order_id`, `razorpay_signature`. The signature is HMAC-SHA256 of `order_id|payment_id` using the API **key secret**. The `order_id` must come from our database, not from the browser.
  2. **Webhook** header `X-Razorpay-Signature` is HMAC-SHA256 of the **raw request body** using the **webhook secret**. Razorpay says not to parse or cast the body before verifying.
- Events seen in the docs: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`; subscriptions add `subscription.charged`, `subscription.halted` and others. Razorpay's own docs warn that delivery order is not guaranteed, so we fetch the payment before acting.
- Idempotency: Razorpay documents idempotency headers for specific operations (for example `X-Refund-Idempotency` for refunds), not a universal header for order creation. So order idempotency is our job (section 4).
- Webhook dedupe: Razorpay sends an event id header (`X-Razorpay-Event-Id`). We store it under a unique constraint.
- Subscriptions (later): Plans then Subscriptions, with cards, UPI AutoPay and eMandate; states include `authenticated`, `active`, `halted`, `cancelled`.

Not verified: which payment methods are enabled on your merchant account, whether payments auto-capture (you must confirm this setting in the Razorpay dashboard; the design handles both), and exact rate limits. Do not promise a method to students until Razorpay confirms it is enabled (spec 2.1).

## 3. Components

```
Angular (features/subscription)         Backend (src/modules/payments, JS)                 Razorpay
 plans page ----------------------> POST /payments/checkout
                                      PaymentCheckoutService  --createOrder-->  POST /v1/orders
        <---- {orderId, keyId, providerOrderId, amount, currency}
 Checkout modal (checkout.js) -----------------------------------------------> card / UPI / netbanking
 success callback ---------------> POST /payments/orders/:id/verify
                                      PaymentVerificationService --fetchPayment--> GET /v1/payments/:id
                                              |
 Razorpay ------ signed webhook ---> POST /webhooks/payments/razorpay  (raw body, no session, no CSRF)
                                      WebhookInbox (durable, deduped) -> background processor
                                              |
                                      PaymentFulfillmentService  (one DB transaction, row lock)
                                              | payment_orders, payment_transactions, subscriptions,
                                              | subscription_entitlements, payment_events, audit_logs, outbox
 status page <---- GET /payments/orders/:id/status (polling)    EntitlementService.hasAccess(user, code)
```

Services, kept separate as your spec section 24 asks: `PaymentCheckoutService`, `PaymentVerificationService`, `PaymentFulfillmentService`, `WebhookProcessingService`, `PaymentReconciliationService`, `RefundService`, `SubscriptionService`, `EntitlementService`, `PaymentAuditService`. Files follow the existing style (`routes/`, `services/`) plus a `providers/razorpay.adapter.mjs` implementing the provider interface.

Provider interface (JS, same shape as your spec 2.3): `createOrder`, `fetchOrder`, `fetchPayment`, `verifyCheckoutSignature`, `verifyWebhookSignature`, `createRefund`, `fetchRefund`. The adapter maps Razorpay statuses to ours and keeps the raw provider status in its own column.

## 4. Checkout and idempotency

1. `POST /api/v1/payments/checkout` `{ planCode }` with `Idempotency-Key` and the existing CSRF header. Needs a signed-in student with a verified email.
2. Load the active plan from the database. Compute `final_amount_minor` there.
3. Idempotency: unique `(user_id, operation, idempotency_key)` plus a stored hash of the request. Same key and same body returns the existing order. Same key with a different body is rejected with 409.
4. Reuse policy (your spec 7.4): if the student already has an open order (CREATED or PENDING, not expired) for the same plan, return it instead of creating another. A different plan creates a new order.
5. Insert the internal order (status CREATED, `order_number` such as `RF-000123`, used as Razorpay `receipt`), call `createOrder`, then save `provider_order_id` and set PENDING. If the Razorpay call fails, the internal order stays CREATED and the student gets a temporary-error message. No fake success is ever produced.
6. Response contains only: internal order id, provider name, Razorpay **key id** (public by design), provider order id, amount, currency, plan name. Never the key secret, webhook secret or internal fields.
7. Open sessions, payment creation and verify calls get their own rate limits.

## 5. Confirming a payment (two paths, one fulfilment)

Both paths call the same `fulfilOrder(orderId, evidence)`.

- **Client return** `POST /payments/orders/:id/verify` `{ razorpay_payment_id, razorpay_signature }`: recompute the HMAC with our stored `provider_order_id`, then fetch the payment from Razorpay and check it. This only speeds up the UI. It cannot mark anything paid by itself.
- **Webhook** `payment.captured` or `order.paid`: stored first, processed by a worker, which also fetches the payment from Razorpay before acting.
- **Reconciliation job** (section 8) as the safety net when both fail.

`fulfilOrder` checks, in this order: payment belongs to our `provider_order_id`; amount equals the order's stored `final_amount_minor`; currency matches; status is captured (or authorised, then we capture via API if auto-capture is off). Then, in one transaction: lock the order row (`FOR UPDATE`), return if already PAID, insert/update the transaction, set the order PAID, create or extend the subscription, insert entitlements, append a ledger event and an audit row, insert an outbox row. A unique constraint on `subscriptions.payment_order_id` makes a second fulfilment impossible even if the lock were bypassed.

If the evidence does not match (wrong amount, currency or order), nothing is fulfilled and the order goes to the reconciliation queue with a safe error code. The student is never charged twice by us, and is never asked to pay again while the earlier attempt may still succeed.

## 6. Webhook endpoint

`POST /api/v1/webhooks/payments/razorpay`

- Mounted in `app.mjs` **before** `express.json`, with `express.raw({ type: '*/*', limit: '256kb' })`, and outside the CSRF and cookie guards. Today `csrfGuard` covers all of `/api/v1`, so this needs an explicit exemption, covered by a test.
- Verify HMAC-SHA256 over the raw bytes with the webhook secret, constant-time compare. Invalid signature gives 401 and a log line with safe metadata only.
- Insert into `payment_webhook_events` with `UNIQUE (provider, provider_event_id)`. A duplicate returns 200 and does nothing. Respond 200 only after the insert commits; if the database is down return 503 so Razorpay retries.
- A worker (an interval in `server.mjs`, like the existing cleanup timer) claims rows with `FOR UPDATE SKIP LOCKED`, processes them, and retries failures with exponential backoff up to a maximum, then marks `dead_letter` with an alert. Manual replay is an admin action with audit.
- Out-of-order events never regress state: a `payment.failed` after a PAID order is recorded and sent to reconciliation, not applied.

## 7. State machines

Order: `CREATED -> PENDING -> PAID | FAILED | EXPIRED | CANCELLED`. `PAID` is terminal. Refunds are separate records and do not change the order to a new payment; the order keeps `PAID` plus `refunded_minor`. Transaction statuses: `CREATED, PENDING, AUTHORIZED, CAPTURED, FAILED, CANCELLED, EXPIRED, REFUND_PENDING, PARTIALLY_REFUNDED, REFUNDED, DISPUTED`. The allowed transitions live in one table in code and in a database trigger or `CHECK`, and a test walks every pair.

| Transition | Who starts it | Evidence | Records changed (one transaction) | Retry or duplicate | Timeout | Audit and recovery |
|---|---|---|---|---|---|---|
| CREATED to PENDING | Backend after Razorpay accepted the order | Razorpay order response | order | Idempotent by status check | If Razorpay fails, stays CREATED; the student may retry with the same key | Ledger `order_created`; reconciliation retries stale CREATED |
| PENDING to PAID | Backend only | Captured payment fetched from Razorpay with matching order, amount, currency | order, transaction, subscription, entitlements, ledger, audit, outbox | Row lock plus unique constraint; second call returns the existing result | Webhook retries and reconciliation job | Ledger `payment_captured`; reconciliation repairs a missed one |
| PENDING to FAILED | Backend | Razorpay failure status, confirmed by fetch | order, transaction, ledger | Safe to repeat | Not inferred from a browser timeout | Student may start a new order |
| PENDING to EXPIRED | Job | Our `expires_at` passed and Razorpay shows no captured payment | order, ledger | Safe to repeat | n/a | A capture after expiry goes to the reconciliation queue, not auto-fulfilled |
| PAID to anything else | Nobody | n/a | n/a | n/a | n/a | Conflicts are escalated, never overwritten |

## 8. Reconciliation and recovery

A job (every few minutes, plus a daily full pass) finds: orders PENDING too long, captured Razorpay payments with no matching internal order, internal PAID orders whose Razorpay status disagrees, refunds stuck pending, dead-letter events. It fetches Razorpay state, then repairs safely (provider paid and internal pending: run `fulfilOrder`), or escalates. Every correction writes a ledger event and an audit row. Nothing is silently overwritten.

## 9. Refunds, disputes, subscriptions

- **Refunds:** admin-initiated only, with `X-Refund-Idempotency`, a row lock on the order, and a check that `refunded + pending + requested <= captured`. A timed-out refund call stays PENDING and is verified by fetch, never re-sent blindly. Cancelling Premium and refunding are separate actions. Large refunds need a second approver (thresholds are your business policy).
- **Disputes:** recorded from provider events with deadline and status; an admin list view. A dispute never auto-deletes an account.
- **Recurring (later):** Razorpay Plans and Subscriptions, with `subscription.charged` and `subscription.halted` handled through the same inbox. Needs a review against current RBI e-mandate rules and Razorpay's mandate flow first. No homemade stored-card mechanism, ever.

## 10. Entitlements and the Premium boundary

`EntitlementService.hasAccess(userId, code)` reads `subscription_entitlements` where the period is current. No `isPremium` boolean anywhere. Enforcement is on the server in the mock-test start, analytics and practice-limit code, and the Angular app only reads `GET /subscriptions/entitlements` to decide what to show.

Proposed codes (confirm what is free versus paid): `PREMIUM_MOCK_TESTS`, `PREMIUM_ANALYTICS`, `PREMIUM_UNLIMITED_PRACTICE`, `PREMIUM_REVISION`. I have not decided this for you; it changes the product.

GST and invoices: the invoice and tax fields are placeholders until your accountant confirms the business entity, GST registration and invoice format. No invoice is generated before that.

## 11. Frontend integration

New feature `features/subscription` (lazy route `/subscription`, replacing the current "not available yet" notice):

- `SubscriptionService` with `AsyncResource` and `AsyncAction`, like the other features.
- Plans page showing server prices; a button that calls checkout, loads Razorpay's `checkout.js` from Razorpay's domain, opens the modal with the values from our response only.
- On the modal's success callback, call `/verify`, then go to a status page. The status page polls `/payments/orders/:id/status` with backoff and shows pending, paid or failed from the backend only. Copy for "payment is being checked, do not pay again".
- Payment history, current plan with expiry, entitlements, cancel (stops renewal where applicable and explains that access continues until the period ends).
- `EntitlementsService` signal used to show locks; server errors with code `SUBSCRIPTION_REQUIRED` render the upgrade notice. Existing shared components (`app-error-state`, `app-notice`, `ToastService`) are reused.
- The frontend hosting needs a Content-Security-Policy that allows Razorpay's checkout script and frames, tested against the real modal. A CSP that breaks checkout is a launch blocker (spec 14.5).

## 12. Environment and secrets

`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, separate for test and live. `config.mjs` refuses to start in production without them, refuses test keys in production and the reverse, and none of them is ever logged (the logger already redacts names containing `secret` or `token`). Only the key id is sent to the browser. Live secrets belong in the hosting provider's secret manager, never in a repository or ZIP.

## 13. Build order (spec section 25, mapped to this repo)

| Phase | Content | Needs from you |
|---|---|---|
| P1 | Security foundation gaps from the threat model | Decisions on hashing and rate-limit store |
| P2 | Migrations 008 to 010, plans, orders, transactions, ledger, history API, entitlement service, all with a fake provider adapter | Plans and prices |
| P3 | Razorpay adapter on test keys, checkout, verify, status page | Razorpay test keys |
| P4 | Webhook inbox, signature, dedupe, worker, retries | Test webhook secret and a public HTTPS URL for testing |
| P5 | Subscription and entitlement fulfilment, expiry job, cancel | Free versus Premium rules |
| P6 | Refunds, disputes, reconciliation, admin views | Refund policy, approver roles |
| P7 | Alerts, admin MFA, fraud signals, restore test, scans, external pen test | Hosting choice |
| P8 | Live keys, live webhook, legal, tax, support, go-live checklist | Merchant approval, legal and accountant sign-off |

Test matrix: every row of your spec section 21.3 becomes an automated test against a fake adapter (P2 to P6) and then a manual sandbox pass (P3, P4).
