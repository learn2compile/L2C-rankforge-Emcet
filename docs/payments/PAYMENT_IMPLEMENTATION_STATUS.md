# Payment implementation status

Built and tested: server-owned pricing, Razorpay adapter (tested with mocked HTTP only), a built-in fake provider for development, signed webhook intake, fulfilment in one locked transaction, polling, reconciliation, expiry, cancel, history, entitlements, and the Angular screens.
NOT verified: any call to the real Razorpay API, the real checkout window, and a CSP that allows `checkout.razorpay.com` on your frontend host. Test these with Razorpay test keys before launch.

## Endpoints (all under /api/v1, signed-in only unless noted)
| Method | Path | Purpose |
|---|---|---|
| GET | /subscriptions/plans, /me, /entitlements | Active plans (server prices), Premium state |
| POST | /payments/checkout | Body `{planCode}` + header `Idempotency-Key`. Creates or reuses an order |
| GET | /payments/orders/:id, /orders/:id/status | Order state. `/status` asks the provider at most once per 8 s |
| POST | /payments/orders/:id/verify | Signed browser return. A hint only; the server re-fetches the payment |
| POST | /payments/orders/:id/cancel | Unpaid orders only; checks the provider first |
| GET | /payments/history | Own orders |
| POST | /webhooks/payments/:provider | Public. HMAC over raw bytes. Stored first, processed later |
| POST | /payments/dev/simulate | Only with the fake provider outside production |

## State transitions
| Transition | Started by | Evidence | Records changed | Transaction | Retry / duplicate |
|---|---|---|---|---|---|
| CREATED to PENDING | student checkout | provider returned an order id | payment_orders, ledger | provider call outside, update guarded by `provider_order_id IS NULL` | same key returns same order; provider down leaves CREATED, retry attaches |
| PENDING to PAID | webhook, verify, poll or reconcile | provider-fetched payment, captured, amount, currency and order match | payment_transactions, subscriptions, subscription_entitlements, payment_orders, ledger, audit | one transaction, order row locked | unique `subscriptions.payment_order_id` stops a second grant |
| PENDING to EXPIRED / FAILED | reconcile job | age over 24 h with no in-flight payment | payment_orders, ledger | single update | safe to repeat |
| PENDING to CANCELLED | student | provider shows no payment in flight | payment_orders, ledger | single update | refused with 409 if a payment may be settling |
| Capture on a closed order | provider | webhook or poll | order flagged `needs_reconciliation`; nothing granted | one transaction | a person decides; never auto-granted |
| Mismatched amount, currency or order | provider data | comparison fails | flagged `needs_reconciliation`, ledger | one transaction | never fulfilled |

Webhook rows: RECEIVED, then PROCESSING, then PROCESSED / IGNORED; failures go RETRY with backoff `min(2^n*30s, 1h)`, DEAD_LETTER after 8 attempts. A row stuck in PROCESSING for 5 minutes is reclaimed.

## Runbook
- Apply: `npm run db:migrate`, then `npm run plans:validate` and `npm run plans:sync` after you set real plans in `content/plans/plans.json` (it ships inactive).
- Env: `PAYMENT_PROVIDER`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Live keys are refused outside production; test keys are refused in production; the fake provider is refused in production.
- Webhook URL to register in Razorpay: `https://<api-host>/api/v1/webhooks/payments/razorpay`, events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`.
- Orders with `needs_reconciliation = true` need a person. Never delete financial rows; `payment_events` is append-only by trigger.
- The `.env` that shipped in an earlier ZIP means any real secret in it must be rotated.

## Not built yet
Refunds, disputes, invoices and GST, admin payment screens, MFA for admins, Premium gating of mock tests and analytics (needs your free-versus-Premium decision), autopay subscriptions.
